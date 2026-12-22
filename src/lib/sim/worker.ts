import type { Mind } from "../db/rows";
import { dateLabel, dayOfTick, phaseOfTick } from "./calendar";
import { checkInvariants } from "./engine";
import { createLlmDecider, polishGazette, readLlmConfig, type LlmConfig } from "./llm";
import { decideMock } from "./mock";
import { runTick, type TickResult } from "./simulate";
import type { Store } from "./store";
import type { Decision } from "./types";

export type SimMode = { kind: "mock" } | { kind: "llm"; config: LlmConfig };

/**
 * SIM_MODE=mock always uses the mock policy and SIM_MODE=llm always uses the
 * model. When it is unset, the model is used if an endpoint is configured.
 */
export function readSimMode(env: Record<string, string | undefined>): SimMode {
  const requested = env.SIM_MODE?.trim().toLowerCase() ?? "";
  if (!["", "mock", "llm"].includes(requested)) {
    throw new Error(`SIM_MODE must be "mock" or "llm", not "${requested}"`);
  }
  if (requested === "mock") return { kind: "mock" };
  const config = readLlmConfig(env);
  if (config) return { kind: "llm", config };
  if (requested === "llm") throw new Error("SIM_MODE=llm needs LLM_BASE_URL and LLM_MODEL");
  return { kind: "mock" };
}

function mindOf(sources: Record<Decision["source"], number>): Mind {
  if (sources.llm === 0) return "mock";
  return sources.fallback > 0 ? "mixed" : "llm";
}

export interface TickReport {
  tick: number;
  day: number;
  dateLabel: string;
  phase: string;
  mind: Mind;
  events: number;
  refused: number;
  gazette: string | null;
  problems: string[];
}

/**
 * Tells the site that the town has changed. The tick is already saved, so a
 * failure only means the site catches up later. Returns what went wrong, if anything.
 */
export async function notifySite(env: Record<string, string | undefined>): Promise<string | null> {
  const site = env.SITE_URL?.trim().replace(/\/+$/, "");
  if (!site) return null;
  try {
    const response = await fetch(`${site}/api/town/refresh`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.SIM_API_SECRET ?? ""}` },
      signal: AbortSignal.timeout(15_000),
    });
    return response.ok ? null : `${site} answered ${response.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Loads the town, plays one tick and saves it. */
export async function advanceTown(
  store: Store,
  mode: SimMode,
): Promise<{ report: TickReport; result: TickResult }> {
  const before = await store.load();
  const llm = mode.kind === "llm" ? createLlmDecider(mode.config) : null;
  const result = await runTick(before, llm?.decide ?? decideMock);
  const mind = mindOf(result.sources);

  if (mode.kind === "llm" && mind !== "mock" && result.gazette) {
    const polished = await polishGazette(mode.config, result.gazette);
    result.gazette = polished;
    result.state.gazettes = [...result.state.gazettes.slice(0, -1), polished];
  }

  const broken = checkInvariants(result.state);
  if (broken.length > 0) {
    throw new Error(`Tick ${result.state.tick} was not saved because it broke the rules: ${broken.join("; ")}`);
  }
  await store.commit(before.tick, result, mind);

  const { tick } = result.state;
  return {
    result,
    report: {
      tick,
      day: dayOfTick(tick),
      dateLabel: dateLabel(dayOfTick(tick)),
      phase: phaseOfTick(tick),
      mind,
      events: result.events.length,
      refused: result.refused,
      gazette: result.gazette?.headline ?? null,
      problems: llm?.problems ?? [],
    },
  };
}
