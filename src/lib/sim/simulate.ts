import { isDayEnd } from "./calendar";
import { applyDecision, beginTick, cleanThought, endTick, TickLog } from "./engine";
import { composeGazette } from "./gazette";
import { decideMock } from "./mock";
import { createRng } from "./rng";
import { createInitialState } from "./seed";
import { normalizeSocial } from "./social";
import type { Conversation, Decider, Decision, GazetteEdition, TownEvent, TownState } from "./types";

const KEEP = { events: 240, conversations: 80, gazettes: 40, thoughts: 6, actions: 8 };

export interface TickResult {
  state: TownState;
  events: TownEvent[];
  conversations: Conversation[];
  gazette: GazetteEdition | null;
  refused: number;
  /** How many decisions came from each source. */
  sources: Record<Decision["source"], number>;
}

/**
 * Plays one tick and returns the next state, leaving `previous` untouched.
 * Agents act one after another in a shuffled order, each seeing what those
 * before them have done.
 */
export async function runTick(previous: TownState, decide: Decider = decideMock): Promise<TickResult> {
  const steps = playTick(previous);
  let step = steps.next();
  while (!step.done) step = steps.next(await decide(step.value.state, step.value.agentId));
  return step.value;
}

/** The same tick, played synchronously with the mock policy. */
export function runMockTick(previous: TownState): TickResult {
  const steps = playTick(previous);
  let step = steps.next();
  while (!step.done) step = steps.next(decideMock(step.value.state, step.value.agentId));
  return step.value;
}

function* playTick(
  previous: TownState,
): Generator<{ state: TownState; agentId: string }, TickResult, Decision> {
  const state = normalizeSocial(structuredClone(previous));
  const conversationsBefore = state.conversations;
  const log = new TickLog(previous.tick + 1);
  const sources = { mock: 0, llm: 0, fallback: 0 };
  let refused = 0;

  beginTick(state, log);

  const order = createRng(state.seed, log.tick, "order").shuffle(state.agents.map((agent) => agent.id));
  for (const agentId of order) {
    const decision = yield { state, agentId };
    sources[decision.source] += 1;

    const agent = state.agents.find((candidate) => candidate.id === agentId)!;
    const thought = cleanThought(decision.thought);
    if (thought) {
      agent.thoughts = [...agent.thoughts, { tick: log.tick, text: thought }].slice(-KEEP.thoughts);
    }
    const before = log.events.length;
    if (!applyDecision(state, agentId, decision, log).action.ok) refused += 1;
    // Those who act later in the tick hear what was just said, so they can answer it.
    state.conversations = [...conversationsBefore, ...log.conversations];
    const entry = log.events[before];
    if (entry) {
      agent.recentActions = [...agent.recentActions, { tick: log.tick, text: entry.summary }].slice(-KEEP.actions);
    }
  }

  endTick(state, log);
  state.tick = log.tick;
  state.events = [...state.events, ...log.events].slice(-KEEP.events);
  state.conversations = [...conversationsBefore, ...log.conversations].slice(-KEEP.conversations);

  let gazette: GazetteEdition | null = null;
  if (isDayEnd(state.tick)) {
    gazette = composeGazette(state);
    state.gazettes = [...state.gazettes, gazette].slice(-KEEP.gazettes);
  }

  return { state, events: log.events, conversations: log.conversations, gazette, refused, sources };
}

/** Plays the town forward from its opening with the mock policy. */
export function simulateMock(ticks: number, seed?: number): TownState {
  let state = createInitialState(seed);
  for (let i = 0; i < ticks; i++) state = runMockTick(state).state;
  return state;
}
