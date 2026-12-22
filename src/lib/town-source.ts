import "server-only";
import { connection } from "next/server";
import { simulateMock } from "./sim/simulate";
import { LOCATIONS } from "./sim/world";
import { createPublicClient, isSupabaseConfigured } from "./supabase/public";
import { loadTown, type TownSnapshot } from "./supabase/town";

export type Source =
  | { kind: "live" }
  /** `problem` is set when Supabase is configured but could not be read. */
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

export async function getInitialTown(): Promise<InitialTown> {
  if (!isSupabaseConfigured) return { snapshot: demoTown(), source: { kind: "demo", problem: false } };

  await connection();
  try {
    return { snapshot: await loadTown(createPublicClient()), source: { kind: "live" } };
  } catch (error) {
    console.error("Could not load the live town, showing the demo instead", error);
    return { snapshot: demoTown(), source: { kind: "demo", problem: true } };
  }
}
