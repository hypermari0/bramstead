import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { EXPERIMENT_PAUSED } from "./pause";

test("the hourly schedule exists only while the experiment runs", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as { schedules?: object; crons?: unknown[] };
  assert.equal(Object.keys(config.schedules ?? {}).length > 0, !EXPERIMENT_PAUSED);
  assert.equal(config.crons, undefined);
});

test("GitHub plays a tick only when asked", () => {
  for (const file of readdirSync(".github/workflows")) {
    assert.doesNotMatch(readFileSync(`.github/workflows/${file}`, "utf8"), /^\s*(schedule|- cron):/m, file);
  }
  assert.match(readFileSync(".github/workflows/sim-tick.yml", "utf8"), /^\s*workflow_dispatch:/m);
});
