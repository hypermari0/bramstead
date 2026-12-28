import snapshot from "./findings-snapshot.json";
import { TICKS_PER_DAY } from "./sim/calendar";
import { netWorth, totalDebt } from "./sim/engine";
import { createInitialState } from "./sim/seed";
import type { Agent, MarketPrice, Resource, TownState } from "./sim/types";

/** The parts of a town that the findings are worked out from. */
export interface FindingsSource extends Pick<TownState, "tick" | "treasury" | "bonds"> {
  agents: Pick<Agent, "id" | "name" | "profession" | "status" | "pounds" | "debt" | "bankruptcies" | "inventory">[];
  market: Record<Resource, Pick<MarketPrice, "price" | "basePrice" | "stock" | "targetStock" | "history">>;
}

/**
 * The real town as /api/town gave it at the tick named inside. It stands in when
 * the database cannot be read, so the findings never quote the scripted demo.
 */
export const RECORDED = snapshot as unknown as FindingsSource;

const MILL = ["martha-pellbrook", "abigail-stokes"];

const opening = createInitialState();
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The headline figures, from whichever tick the town stands at. */
export function figuresOf(town: FindingsSource) {
  const people = town.agents
    .map((agent) => ({
      agent,
      opening: opening.agents.find(({ id }) => id === agent.id)?.pounds ?? 0,
      cash: agent.pounds,
      worth: netWorth(agent, town),
    }))
    .sort((a, b) => b.cash - a.cash);
  const cash = sum(people.map((person) => person.cash));
  const millCash = sum(people.filter(({ agent }) => MILL.includes(agent.id)).map((person) => person.cash));
  return {
    tick: town.tick,
    completeDays: Math.floor(town.tick / TICKS_PER_DAY),
    people,
    byWorth: [...people].sort((a, b) => b.worth - a.worth),
    cash,
    openingCash: sum(opening.agents.map((agent) => agent.pounds)),
    millCash,
    millShare: cash > 0 ? millCash / cash : 0,
    treasury: town.treasury,
    openingTreasury: opening.treasury,
    debt: totalDebt(town),
    openingDebt: totalDebt(opening),
    bankruptcies: sum(town.agents.map((agent) => agent.bankruptcies)),
    alliances: town.bonds.filter((bond) => bond.kind === "alliance"),
    rivalries: town.bonds.filter((bond) => bond.kind === "rivalry"),
  };
}
