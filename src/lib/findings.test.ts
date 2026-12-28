import assert from "node:assert/strict";
import { test } from "node:test";
import { figuresOf, RECORDED } from "./findings";
import { createInitialState } from "./sim/seed";

test("the opening figures come from the seed", () => {
  const figures = figuresOf(createInitialState());
  assert.equal(figures.cash, 393);
  assert.equal(figures.openingCash, 393);
  assert.equal(figures.openingTreasury, 600);
  assert.equal(figures.openingDebt, 54);
});

test("the recorded figures add up", () => {
  const figures = figuresOf(RECORDED);
  assert.equal(figures.people.length, 10);
  assert.equal(figures.completeDays, Math.floor(RECORDED.tick / 4));
  assert.ok(Math.abs(figures.cash - RECORDED.agents.reduce((total, agent) => total + agent.pounds, 0)) < 1e-6);
  assert.ok(figures.millShare > 0 && figures.millShare < 1);
  assert.equal(figures.alliances.length + figures.rivalries.length, RECORDED.bonds.length);
  assert.ok(figures.byWorth[0]!.worth >= figures.byWorth[1]!.worth);
});
