import { describe, expect, test } from "vitest";
import { Effect, Exit, pipe } from "effect";

import type { PipelineConfig, PipelineState } from "./_pipeline";
import * as cl from "./championsLeague";
import * as pl from "./premierLeague";
import * as efl from "./eflCup";
import {
  failF,
  flatMap,
  getF,
  logStepF,
  pure,
  putF,
  runPipeline,
  type PipelineF,
  type PipelineFree,
} from "./free";

const makeInitialState = (
  overrides: Partial<PipelineState> = {},
): PipelineState => ({
  startDate: new Date("2023-10-18T00:00:00.000Z"),
  endDate: new Date("2023-10-25T00:00:00.000Z"),
  secondRoundStartDate: new Date("2023-10-25T00:00:00.000Z"),
  secondRoundEndDate: new Date("2023-11-01T00:00:00.000Z"),
  competitionDatum: null,
  leagueID: null,
  teamID: null,
  seasonYear: null,
  secondRoundSeasonYear: null,
  isFutureSeason: false,
  firstRoundRequestURL: null,
  secondRoundRequestURL: null,
  filePath: null,
  fixtures: null,
  wikiTitle: null,
  ...overrides,
});

interface PureTrace<A> {
  value: A;
  state: PipelineState;
  tags: PipelineF<unknown>["tag"][];
  logs: Array<{ message: string; refValue: unknown }>;
  failed: boolean;
}

/**
 * Pure in-memory interpreter — executes any PipelineFree program without
 * PipelineConfigService, network, or filesystem I/O.
 */
function runPure<A>(
  program: PipelineFree<A>,
  initialState: PipelineState,
): PureTrace<A | null> {
  const tags: PipelineF<unknown>["tag"][] = [];
  const logs: Array<{ message: string; refValue: unknown }> = [];
  let state = initialState;
  let cursor: PipelineFree<A> = program;

  while (cursor.tag === "Impure") {
    const fx = cursor.fx;
    tags.push(fx.tag);

    switch (fx.tag) {
      case "Get":
        cursor = fx.next(state);
        break;
      case "Put":
        state = fx.state;
        cursor = fx.next();
        break;
      case "Log":
        logs.push({
          message: fx.message,
          refValue: fx.ref ? fx.ref(state) : undefined,
        });
        cursor = fx.next(state);
        break;
      case "FetchCompetition":
        state = { ...state, leagueID: "2001" };
        cursor = fx.next(state);
        break;
      case "SetSeasonYear":
        state = { ...state, seasonYear: 2023 };
        cursor = fx.next(state);
        break;
      case "GetSeason":
        cursor = fx.next(state);
        break;
      case "FetchArsenalID":
        state = { ...state, teamID: "57" };
        cursor = fx.next(state);
        break;
      case "BuildRequestURL":
        state = {
          ...state,
          firstRoundRequestURL: "https://example.test/round1",
        };
        cursor = fx.next(state);
        break;
      case "FetchFirstRound":
        state = { ...state, fixtures: [{ utcDate: "2023-10-24T19:00:00Z" }] };
        cursor = fx.next(state);
        break;
      case "SetSecondRoundSeasonYear":
        state = { ...state, secondRoundSeasonYear: 2023 };
        cursor = fx.next(state);
        break;
      case "BuildSecondRoundRequestURL":
        state = {
          ...state,
          secondRoundRequestURL: "https://example.test/round2",
        };
        cursor = fx.next(state);
        break;
      case "FetchSecondRound":
        state = {
          ...state,
          fixtures: [
            { utcDate: "2023-10-24T19:00:00Z" },
            { utcDate: "2023-10-28T14:00:00Z" },
          ],
        };
        cursor = fx.next(state);
        break;
      case "WriteDataToFile":
        cursor = fx.next(state);
        break;
      case "FetchPage":
        cursor = fx.next(state);
        break;
      case "FetchWikiRows":
        cursor = fx.next(state);
        break;
      case "ToFixtures":
        state = {
          ...state,
          fixtures: [
            { utcDate: "2025-10-29T19:45:00.000Z" },
            { utcDate: "2025-09-24T19:00:00.000Z" },
          ],
        };
        cursor = fx.next(state);
        break;
      case "SortByUTCDate":
        state = {
          ...state,
          fixtures: [...state.fixtures].sort((a, b) =>
            a.utcDate.localeCompare(b.utcDate),
          ),
        };
        cursor = fx.next(state);
        break;
      case "WriteWeeklyFixtures":
        cursor = fx.next(state);
        break;
      case "Fail":
        return { value: null, state: fx.state, tags, logs, failed: true };
    }
  }

  return { value: cursor.value, state, tags, logs, failed: false };
}

describe("free monad pipeline", () => {
  test("satisfies flatMap left identity and right identity", () => {
    const initial = makeInitialState({ teamID: "57" });
    const f = (s: PipelineState) => logStepF("hi", () => s.teamID);

    const leftId = runPure(flatMap(f)(pure(initial)), initial);
    const direct = runPure(f(initial), initial);
    expect(leftId).toEqual(direct);

    const rightId = runPure(flatMap(pure)(f(initial)), initial);
    expect(rightId).toEqual(direct);
  });

  test("Champions League steps produce expected instruction sequence purely", () => {
    const initial = makeInitialState();
    const trace = runPure(cl.steps(initial), initial);

    expect(trace.failed).toBe(false);
    expect(trace.tags).toEqual([
      "Put",
      "FetchCompetition",
      "SetSeasonYear",
      "GetSeason",
      "Log",
      "FetchArsenalID",
      "Log",
      "BuildRequestURL",
      "Log",
      "FetchFirstRound",
      "Log",
      "SetSecondRoundSeasonYear",
      "Log",
      "BuildSecondRoundRequestURL",
      "Log",
      "FetchSecondRound",
      "Log",
      "WriteDataToFile",
    ]);
    expect(trace.logs).toEqual([
      { message: "Fetching team ID...", refValue: 2023 },
      { message: "ID fetched", refValue: "57" },
      { message: "Using URL:", refValue: "https://example.test/round1" },
      { message: "Fixtures found: ", refValue: 1 },
      { message: "Season:", refValue: 2023 },
      { message: "Using URL:", refValue: "https://example.test/round2" },
      { message: "Fixtures found: ", refValue: 2 },
    ]);
    expect(trace.state.teamID).toBe("57");
  });

  test("Premier League steps produce expected instruction sequence purely", () => {
    const initial = makeInitialState();
    const trace = runPure(pl.steps(initial), initial);

    expect(trace.failed).toBe(false);
    expect(trace.tags[0]).toBe("Put");
    expect(trace.tags[1]).toBe("FetchCompetition");
    expect(trace.tags[trace.tags.length - 1]).toBe("WriteDataToFile");
    expect(trace.state.secondRoundRequestURL).toBe("https://example.test/round2");
  });

  test("EFL Cup steps preserve wikiTitle and produce expected sequence purely", () => {
    const eflInitial: efl.EFLPipelineState = {
      ...makeInitialState({ wikiTitle: "2025–26 EFL Cup" }),
      page: null,
      wikiRows: [],
    };
    const blank = makeInitialState();

    // Even when runPure starts with a blank state, Put carries eflInitial into the program.
    const trace = runPure(efl.steps(eflInitial), blank);

    expect(trace.failed).toBe(false);
    expect(trace.tags).toEqual([
      "Put",
      "Log",
      "FetchPage",
      "FetchWikiRows",
      "ToFixtures",
      "Log",
      "SortByUTCDate",
      "WriteWeeklyFixtures",
    ]);
    expect(trace.logs).toEqual([
      { message: "Starting EFL pipeline...", refValue: "2025–26 EFL Cup" },
      { message: "Found EFL Cup fixtures", refValue: 2 },
    ]);
    expect(trace.state.competitionDatum?.code).toBe(efl.LEAGUE_CODE);
    expect(trace.state.fixtures.map((f: { utcDate: string }) => f.utcDate)).toEqual([
      "2025-09-24T19:00:00.000Z",
      "2025-10-29T19:45:00.000Z",
    ]);
  });

  test("runPipeline threads state through Put, Get, Log, and short-circuits on Fail", async () => {
    const logs: unknown[][] = [];
    const config: PipelineConfig = {
      apiKey: "test",
      competitionCode: "CL",
      startDateArg: "2023-10-18",
      today: new Date("2023-10-18T00:00:00.000Z"),
      fetchFunction: () => {
        throw new Error("should not fetch");
      },
      writeDataToFileFunction: () => {},
      logger: { log: (...args: unknown[]) => logs.push(args) },
    };

    const initial = makeInitialState();
    const updated = makeInitialState({ teamID: "57" });

    const program = pipe(
      putF(updated),
      flatMap(() => getF()),
      flatMap((s) => logStepF("team", () => s.teamID)),
      flatMap((s) => failF(s)),
      flatMap(() => logStepF("unreachable")),
    );

    const exit = await Effect.runPromiseExit(
      runPipeline(program, initial, config),
    );

    expect(Exit.isFailure(exit)).toBe(true);
    expect(logs).toEqual([["team", "57"]]);
  });
});
