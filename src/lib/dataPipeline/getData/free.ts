import { Effect } from "effect";
import { format } from "date-fns";

import type { PipelineState } from "./_pipeline";
import { PipelineConfigService, type PipelineConfig } from "./_pipeline";

import {
  fetchCompetitionStep,
  setSeasonYear,
  getSeasonStep,
  fetchArsenalIDStep,
  buildRequestURL,
  fetchFirstRoundStep,
  setSecondRoundSeasonYear,
  buildSecondRoundRequestURL,
  fetchSecondRoundStep,
  writeDataToFileStep,
} from "./football-data";

import {
  fetchPageStep,
  fetchWikiRowsStep,
  toFixturesStep,
  sortByUTCDateStep,
  buildWeekPayload,
  defaultConfig,
  type EFLPipelineState,
} from "./eflCup";

// ---------------------------------------------------------------------------
// Free monad over PipelineF
// ---------------------------------------------------------------------------

export type Free<A> =
  | { tag: "Pure"; value: A }
  | { tag: "Impure"; fx: PipelineF<Free<A>> };

export type PipelineFree<A> = Free<A>;

export const pure = <A>(value: A): PipelineFree<A> => ({ tag: "Pure", value });
export const impure = <A>(fx: PipelineF<PipelineFree<A>>): PipelineFree<A> => ({
  tag: "Impure",
  fx,
});

// ---------------------------------------------------------------------------
// PipelineF — the instruction functor. Every variant carries a `next`
// continuation receiving the (possibly updated) PipelineState.
// ---------------------------------------------------------------------------

export type PipelineF<Next> =
  | { tag: "Get"; next: (state: PipelineState) => Next }
  | { tag: "Put"; state: PipelineState; next: () => Next }
  | {
      tag: "Log";
      message: string;
      ref?: (s: PipelineState) => unknown;
      next: (state: PipelineState) => Next;
    }
  | {
      tag: "FetchCompetition";
      filePath: string;
      fetchFn: CallableFunction;
      next: (state: PipelineState) => Next;
    }
  | { tag: "SetSeasonYear"; next: (state: PipelineState) => Next }
  | { tag: "GetSeason"; next: (state: PipelineState) => Next }
  | { tag: "FetchArsenalID"; next: (state: PipelineState) => Next }
  | { tag: "BuildRequestURL"; next: (state: PipelineState) => Next }
  | { tag: "FetchFirstRound"; next: (state: PipelineState) => Next }
  | { tag: "SetSecondRoundSeasonYear"; next: (state: PipelineState) => Next }
  | { tag: "BuildSecondRoundRequestURL"; next: (state: PipelineState) => Next }
  | { tag: "FetchSecondRound"; next: (state: PipelineState) => Next }
  | { tag: "WriteDataToFile"; next: (state: PipelineState) => Next }
  | { tag: "FetchPage"; next: (state: PipelineState) => Next }
  | { tag: "FetchWikiRows"; next: (state: PipelineState) => Next }
  | { tag: "ToFixtures"; next: (state: PipelineState) => Next }
  | { tag: "SortByUTCDate"; next: (state: PipelineState) => Next }
  | { tag: "WriteWeeklyFixtures"; next: (state: PipelineState) => Next }
  | { tag: "Fail"; state: PipelineState };

// ---------------------------------------------------------------------------
// Functor map + monadic flatMap (curried for use in `pipe(...)`).
// ---------------------------------------------------------------------------

export const mapPipelineF = <A, B>(
  fx: PipelineF<A>,
  f: (a: A) => B,
): PipelineF<B> => {
  switch (fx.tag) {
    case "Get":
      return { tag: "Get", next: (s) => f(fx.next(s)) };
    case "Put":
      return { tag: "Put", state: fx.state, next: () => f(fx.next()) };
    case "Log":
      return {
        tag: "Log",
        message: fx.message,
        ref: fx.ref,
        next: (s) => f(fx.next(s)),
      };
    case "FetchCompetition":
      return {
        tag: "FetchCompetition",
        filePath: fx.filePath,
        fetchFn: fx.fetchFn,
        next: (s) => f(fx.next(s)),
      };
    case "SetSeasonYear":
      return { tag: "SetSeasonYear", next: (s) => f(fx.next(s)) };
    case "GetSeason":
      return { tag: "GetSeason", next: (s) => f(fx.next(s)) };
    case "FetchArsenalID":
      return { tag: "FetchArsenalID", next: (s) => f(fx.next(s)) };
    case "BuildRequestURL":
      return { tag: "BuildRequestURL", next: (s) => f(fx.next(s)) };
    case "FetchFirstRound":
      return { tag: "FetchFirstRound", next: (s) => f(fx.next(s)) };
    case "SetSecondRoundSeasonYear":
      return { tag: "SetSecondRoundSeasonYear", next: (s) => f(fx.next(s)) };
    case "BuildSecondRoundRequestURL":
      return { tag: "BuildSecondRoundRequestURL", next: (s) => f(fx.next(s)) };
    case "FetchSecondRound":
      return { tag: "FetchSecondRound", next: (s) => f(fx.next(s)) };
    case "WriteDataToFile":
      return { tag: "WriteDataToFile", next: (s) => f(fx.next(s)) };
    case "FetchPage":
      return { tag: "FetchPage", next: (s) => f(fx.next(s)) };
    case "FetchWikiRows":
      return { tag: "FetchWikiRows", next: (s) => f(fx.next(s)) };
    case "ToFixtures":
      return { tag: "ToFixtures", next: (s) => f(fx.next(s)) };
    case "SortByUTCDate":
      return { tag: "SortByUTCDate", next: (s) => f(fx.next(s)) };
    case "WriteWeeklyFixtures":
      return { tag: "WriteWeeklyFixtures", next: (s) => f(fx.next(s)) };
    case "Fail":
      return { tag: "Fail", state: fx.state };
  }
};

export const flatMap =
  <A, B>(f: (a: A) => PipelineFree<B>) =>
  (fa: PipelineFree<A>): PipelineFree<B> => {
    if (fa.tag === "Pure") return f(fa.value);
    return impure(mapPipelineF(fa.fx, flatMap(f)));
  };

// ---------------------------------------------------------------------------
// Smart constructors — each returns a PipelineFree<PipelineState>.
// ---------------------------------------------------------------------------

export const getF = (): PipelineFree<PipelineState> =>
  impure({ tag: "Get", next: pure });

export const putF = (state: PipelineState): PipelineFree<PipelineState> =>
  impure({ tag: "Put", state, next: () => pure(state) });

export const failF = (state: PipelineState): PipelineFree<never> =>
  impure({ tag: "Fail", state });

export const fetchCompetitionF = (
  filePath: string,
  fetchFn: CallableFunction,
): PipelineFree<PipelineState> =>
  impure({ tag: "FetchCompetition", filePath, fetchFn, next: pure });

export const setSeasonYearF = (): PipelineFree<PipelineState> =>
  impure({ tag: "SetSeasonYear", next: pure });

export const getSeasonF = (): PipelineFree<PipelineState> =>
  impure({ tag: "GetSeason", next: pure });

export const logStepF = (
  message: string,
  ref?: (s: PipelineState) => unknown,
): PipelineFree<PipelineState> =>
  impure({ tag: "Log", message, ref, next: pure });

export const fetchArsenalIDF = (): PipelineFree<PipelineState> =>
  impure({ tag: "FetchArsenalID", next: pure });

export const buildRequestURLF = (): PipelineFree<PipelineState> =>
  impure({ tag: "BuildRequestURL", next: pure });

export const fetchFirstRoundF = (): PipelineFree<PipelineState> =>
  impure({ tag: "FetchFirstRound", next: pure });

export const setSecondRoundSeasonYearF = (): PipelineFree<PipelineState> =>
  impure({ tag: "SetSecondRoundSeasonYear", next: pure });

export const buildSecondRoundRequestURLF = (): PipelineFree<PipelineState> =>
  impure({ tag: "BuildSecondRoundRequestURL", next: pure });

export const fetchSecondRoundF = (): PipelineFree<PipelineState> =>
  impure({ tag: "FetchSecondRound", next: pure });

export const writeDataToFileF = (): PipelineFree<PipelineState> =>
  impure({ tag: "WriteDataToFile", next: pure });

export const fetchPageF = (): PipelineFree<PipelineState> =>
  impure({ tag: "FetchPage", next: pure });

export const fetchWikiRowsF = (): PipelineFree<PipelineState> =>
  impure({ tag: "FetchWikiRows", next: pure });

export const toFixturesF = (): PipelineFree<PipelineState> =>
  impure({ tag: "ToFixtures", next: pure });

export const sortByUTCDateF = (): PipelineFree<PipelineState> =>
  impure({ tag: "SortByUTCDate", next: pure });

export const writeWeeklyFixturesF = (): PipelineFree<PipelineState> =>
  impure({ tag: "WriteWeeklyFixtures", next: pure });

// ---------------------------------------------------------------------------
// Interpreter — runs the Free tree into Effect, reading PipelineConfigService
// from the context. This is the only place side effects happen.
// ---------------------------------------------------------------------------

export function runPipeline<A>(
  program: PipelineFree<A>,
  initialState: PipelineState,
  config: PipelineConfig,
): Effect.Effect<A, PipelineState> {
  const go = (
    fa: PipelineFree<A>,
    state: PipelineState,
  ): Effect.Effect<A, PipelineState, PipelineConfigService> => {
    if (fa.tag === "Pure") return Effect.succeed(fa.value);

    return interpretInstr(fa.fx, state).pipe(
      Effect.flatMap(({ nextState, next }) => go(next, nextState)),
    );
  };

  return go(program, initialState).pipe(
    Effect.provideService(PipelineConfigService, config),
  );
}

export function interpretInstr<Next>(
  instr: PipelineF<Next>,
  state: PipelineState,
): Effect.Effect<
  { nextState: PipelineState; next: Next },
  PipelineState,
  PipelineConfigService
> {
  return Effect.gen(function* () {
    const config = yield* PipelineConfigService;

    switch (instr.tag) {
      case "Get":
        return { nextState: state, next: instr.next(state) };

      case "Put":
        return { nextState: instr.state, next: instr.next() };

      case "Log": {
        if (instr.ref) {
          config.logger.log(instr.message, instr.ref(state));
        } else {
          config.logger.log(instr.message);
        }
        return { nextState: state, next: instr.next(state) };
      }

      case "FetchCompetition": {
        const newState = yield* fetchCompetitionStep(
          instr.filePath,
          instr.fetchFn,
        )(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "SetSeasonYear": {
        const newState = yield* setSeasonYear(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "GetSeason": {
        const newState = yield* getSeasonStep(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "FetchArsenalID": {
        const newState = yield* fetchArsenalIDStep(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "BuildRequestURL": {
        const newState = yield* buildRequestURL(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "FetchFirstRound": {
        const newState = yield* fetchFirstRoundStep(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "SetSecondRoundSeasonYear": {
        const newState = yield* setSecondRoundSeasonYear(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "BuildSecondRoundRequestURL": {
        const newState = yield* buildSecondRoundRequestURL(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "FetchSecondRound": {
        const newState = yield* fetchSecondRoundStep(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "WriteDataToFile": {
        const newState = yield* writeDataToFileStep(state);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "FetchPage": {
        const newState = yield* fetchPageStep(state as EFLPipelineState);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "FetchWikiRows": {
        const newState = yield* fetchWikiRowsStep(state as EFLPipelineState);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "ToFixtures": {
        const newState = yield* toFixturesStep(state as EFLPipelineState);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "SortByUTCDate": {
        const newState = yield* sortByUTCDateStep(state as EFLPipelineState);
        return { nextState: newState, next: instr.next(newState) };
      }

      case "WriteWeeklyFixtures": {
        const eflConfig = defaultConfig();
        const fixtures = state.fixtures;
        if (Array.isArray(fixtures)) {
          yield* Effect.forEach(fixtures, (fixture) => {
            const weekKey = format(fixture.utcDate, "yyyy-MM-dd");
            const filePath = `${eflConfig.fixtureDir}/${weekKey}.json`;
            const payload = buildWeekPayload(weekKey, [fixture]);
            return Effect.gen(function* () {
              yield* Effect.promise(() =>
                eflConfig.writeFile(filePath, payload),
              );
              yield* Effect.log(`Wrote EFL fixtures: ${filePath}`);
            });
          });
        }
        return { nextState: state, next: instr.next(state) };
      }

      case "Fail":
        return yield* Effect.fail(instr.state);
    }
  });
}
