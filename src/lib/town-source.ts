import "server-only";
import { unstable_cache } from "next/cache";
import { loadTown, type TownSnapshot } from "./db/town";
import { simulateMock } from "./sim/simulate";
import { LOCATIONS } from "./sim/world";

export type Source =
  | { kind: "live" }
  /** `problem` is set when a database is configured but could not be read. */
  | { kind: "demo"; problem: boolean };

export interface InitialTown {
  snapshot: TownSnapshot;
  source: Source;
}

/** Enough history for the demo to open on a town with debts, quarrels and a stack of newspapers. */
const DEMO_TICKS = 153;

let demo: TownSnapshot | null = null;

function demoTown(): TownSnapshot {
  demo ??= { state: simulateMock(DEMO_TICKS), locations: LOCATIONS, mind: "mock", updatedAt: null };
  return demo;
}

export const TOWN_TAG = "town";

// The free database sleeps when idle and has a monthly allowance of waking
// hours. The worker clears this cache after every tick, so visitors never wake
// it. The time limit only matters if that call does not get through.
// The cache outlives a deploy: change the second key whenever the snapshot's shape does.
const cachedTown = unstable_cache(() => loadTown(process.env.DATABASE_URL!), ["town", "digest-days"], {
  tags: [TOWN_TAG],
  revalidate: 900,
});

/** The live town, or null when no database is configured. */
export async function getLiveTown(): Promise<TownSnapshot | null> {
  return process.env.DATABASE_URL ? cachedTown() : null;
}

export async function getInitialTown(): Promise<InitialTown> {
  try {
    const live = await getLiveTown();
    if (live) return { snapshot: live, source: { kind: "live" } };
    return { snapshot: demoTown(), source: { kind: "demo", problem: false } };
  } catch (error) {
    console.error("Could not load the live town, showing the demo instead", error);
    return { snapshot: demoTown(), source: { kind: "demo", problem: true } };
  }
}
