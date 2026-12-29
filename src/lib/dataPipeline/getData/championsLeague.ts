import appRoot from "app-root-path";
import { competition } from "../football-data";
import { pipe } from "effect";

import type { PipelineState } from "./_pipeline";
import {
  putF,
  flatMap,
  fetchCompetitionF,
  setSeasonYearF,
  getSeasonF,
  logStepF,
  fetchArsenalIDF,
  buildRequestURLF,
  fetchFirstRoundF,
  setSecondRoundSeasonYearF,
  buildSecondRoundRequestURLF,
  fetchSecondRoundF,
  writeDataToFileF,
} from "./free";

export const LEAGUE_CODE = "CL";

export const steps = (initialState: PipelineState) => {
  const competitionPath = `${appRoot.path}/src/content/competitions/football-data/cl.json`;
  return pipe(
    putF(initialState),
    flatMap(() => fetchCompetitionF(competitionPath, competition.fetchChampionsLeague)),
    flatMap(() => setSeasonYearF()),
    flatMap(() => getSeasonF()),
    flatMap(() => logStepF("Fetching team ID...", (s: PipelineState) => s.seasonYear)),
    flatMap(() => fetchArsenalIDF()),
    flatMap(() => logStepF("ID fetched", (s: PipelineState): string | null => s.teamID)),
    flatMap(() => buildRequestURLF()),
    flatMap(() => logStepF("Using URL:", (s: PipelineState) => s.firstRoundRequestURL)),
    flatMap(() => fetchFirstRoundF()),
    flatMap(() => logStepF("Fixtures found: ", (s: PipelineState) => s.fixtures.length)),
    flatMap(() => setSecondRoundSeasonYearF()),
    flatMap(() => logStepF("Season:", (s: PipelineState) => s.secondRoundSeasonYear)),
    flatMap(() => buildSecondRoundRequestURLF()),
    flatMap(() => logStepF("Using URL:", (s: PipelineState) => s.secondRoundRequestURL)),
    flatMap(() => fetchSecondRoundF()),
    flatMap(() => logStepF("Fixtures found: ", (s: PipelineState) => s.fixtures.length)),
    flatMap(() => writeDataToFileF()),
  );
};
