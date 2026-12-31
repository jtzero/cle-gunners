import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pRetry from "p-retry";
import { expect, test } from "vitest";
import { z } from "zod";

import { manualFixturesSchema, type ManualFixturesType } from "@/content.types";

const isIsoDate = (value: string): boolean =>
  z.iso.date().safeParse(value).success;

const fixturesDir = fileURLToPath(
  new URL("./manual-fixtures", import.meta.url),
);

const fixtureFileNames = async (): Promise<string[]> => {
  const files = (await readdir(fixturesDir, { recursive: true })).filter(
    (name) => name.endsWith(".json"),
  );
  return files.sort();
};

const loadManualFixtures = async (): Promise<ManualFixturesType[]> => {
  const fixtures: ManualFixturesType[] = [];

  for (const file of await fixtureFileNames()) {
    const raw = await readFile(`${fixturesDir}/${file}`, "utf8");
    fixtures.push(manualFixturesSchema.parse(JSON.parse(raw)));
  }

  return fixtures;
};

const referencedImageUrls = (fixture: ManualFixturesType): string[] => {
  const urls: string[] = [];

  for (const match of fixture.matches) {
    urls.push(match.area.flag, match.competition.emblem);
    urls.push(match.homeTeam.crest, match.awayTeam.crest);
  }

  return urls;
};

const knownBrokenImageUrls = new Set([
  "https://crests.football-data.org/FAC.png",
  "https://crests.football-data.org/CARABAO_CUP.png",
]);

type RetryableResponse = {
  response: Response;
  waitMs: number;
};

const isRetryableResponse = (error: unknown): error is RetryableResponse =>
  typeof error === "object" &&
  error !== null &&
  "response" in error &&
  "waitMs" in error &&
  error.response instanceof Response &&
  typeof error.waitMs === "number";

const retryAfterMs = (value: string | null): number => {
  if (!value) return 1_000;

  const seconds = Number(value);
  if (!Number.isNaN(seconds)) return Math.max(0, seconds * 1_000);

  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());

  return 1_000;
};

const checkUrlReachability = async (
  url: string,
): Promise<{ url: string; reachable: boolean; detail: string }> => {
  try {
    await pRetry(
      async () => {
        const response = await fetch(url, {
          headers: {
            "User-Agent": "ImageReachabilityTest/1.0 (Automated Test Suite)",
          },
          signal: AbortSignal.timeout(15_000),
        });

        if (
          (response.status === 429 || response.status === 503) &&
          response.headers.has("retry-after")
        ) {
          return Promise.reject<never>({
            response,
            waitMs: retryAfterMs(response.headers.get("retry-after")),
          });
        }

        if (!response.ok) {
          return Promise.reject<never>(
            new Error(`HTTP ${response.status} ${response.statusText}`),
          );
        }
      },
      {
        retries: 4,
        minTimeout: 1_000,
        maxTimeout: 15_000,
        factor: 1,
        shouldRetry: ({ error }) => isRetryableResponse(error),
        onFailedAttempt: async ({ error }) => {
          if (isRetryableResponse(error)) {
            console.log("!!!!!!!!!!!!!!Retry Response", url, error);
            await new Promise((resolve) => setTimeout(resolve, error.waitMs));
          }
        },
      },
    );

    return { url, reachable: true, detail: "Success" };
  } catch (error) {
    const detail = isRetryableResponse(error)
      ? `HTTP ${error.response.status}; retries exhausted`
      : error instanceof Error
        ? error.toString()
        : String(error);

    return { url, reachable: false, detail };
  }
};

test("each manual fixture file is a valid, parseable JSON document", async () => {
  const files = await fixtureFileNames();

  expect(files.length).toBeGreaterThan(0);

  for (const file of files) {
    const raw = await readFile(`${fixturesDir}/${file}`, "utf8");
    expect(() => JSON.parse(raw), `${file} must be valid JSON`).not.toThrow();
  }
});

test("each manual fixture filename is a valid date that ids the API route", async () => {
  const files = await fixtureFileNames();

  for (const file of files) {
    const date = file.replace(/\.json$/, "");
    expect(isIsoDate(date), `${file} must be named by a valid date`).toBe(true);
    expect(date.length).toBe(10);
  }
});

test("each manual fixture conforms to the content collection schema", async () => {
  const fixtures = await loadManualFixtures();

  expect(fixtures.length).toBeGreaterThan(0);
});

test("each manual fixture's match count agrees with its declared result set", async () => {
  const files = await fixtureFileNames();

  for (const file of files) {
    const raw = await readFile(`${fixturesDir}/${file}`, "utf8");
    const fixture = JSON.parse(raw) as {
      resultSet: { count?: number };
      matches?: unknown[];
    };

    if (typeof fixture.resultSet?.count === "number") {
      expect(
        fixture.matches?.length,
        `${file}: resultSet.count must match the matches array length`,
      ).toBe(fixture.resultSet.count);
    }
  }
});

test("every referenced image URL is reachable", async () => {
  const fixtures = await loadManualFixtures();

  const urls = new Set(
    fixtures
      .flatMap(referencedImageUrls)
      .filter((url) => !knownBrokenImageUrls.has(url)),
  );

  expect(urls.size).toBeGreaterThan(0);

  const results = await Promise.all(
    [...urls].map((url) => checkUrlReachability(url)),
  );

  const unreachableReport = results
    .filter((result) => !result.reachable)
    .map((result) => `${result.url} (${result.detail})`);

  expect(unreachableReport).toEqual([]);
});
