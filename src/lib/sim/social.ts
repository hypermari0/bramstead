/**
 * What people carry from one day to the next besides money and goods: lasting
 * notes about one another, a purpose of their own, and the offers and
 * promises still open between them.
 *
 * Everything here is pure bookkeeping. The engine decides when a note is made
 * or a matter changes hands; this module only keeps the records tidy.
 */
import { dayOfTick, TICKS_PER_DAY } from "./calendar";
import {
  MEMORY_KINDS,
  RESOURCES,
  type Agent,
  type Intention,
  type Matter,
  type MatterKind,
  type MemoryKind,
  type Resource,
  type SocialMemory,
  type TownState,
} from "./types";

export const SOCIAL = {
  /** Lasting notes kept per person. */
  memoryLimit: 8,
  /** Days after which a note is forgotten. */
  memoryDays: 10,
  /** Strongest pull a single note can have on regard. */
  memoryWeight: 30,
  /** How far notes can hold regard away from nought, either way. */
  anchorLimit: 60,
  /** Each point of note weight holds regard this many points from nought. */
  anchorScale: 2,
  /** An offer stays open for a day, a promise for two. */
  offerTicks: TICKS_PER_DAY,
  promiseTicks: TICKS_PER_DAY * 2,
  /** A matter can be countered this many times before it must be taken or left. */
  maxRounds: 2,
  /** Open matters one person may have made at once. */
  maxOpenPerProposer: 3,
  goalLength: 160,
  noteLength: 160,
  summaryLength: 180,
} as const;

function clean(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// State written before these fields existed
// ---------------------------------------------------------------------------

function isMemory(value: unknown): value is SocialMemory {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.agentId === "string" &&
    typeof m.summary === "string" &&
    typeof m.tick === "number" &&
    typeof m.weight === "number" &&
    MEMORY_KINDS.includes(m.kind as MemoryKind)
  );
}

function isIntention(value: unknown): value is Intention {
  if (typeof value !== "object" || value === null) return false;
  const i = value as Record<string, unknown>;
  return typeof i.goal === "string" && i.goal.length > 0 && typeof i.setTick === "number";
}

function isMatter(value: unknown): value is Matter {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    (m.kind === "offer" || m.kind === "promise") &&
    typeof m.fromId === "string" &&
    typeof m.toId === "string" &&
    (m.side === "buy" || m.side === "sell") &&
    RESOURCES.includes(m.resource as Resource) &&
    typeof m.quantity === "number" &&
    typeof m.unitPrice === "number" &&
    typeof m.expiresTick === "number"
  );
}

export function normalizeMemories(value: unknown): SocialMemory[] {
  return Array.isArray(value) ? value.filter(isMemory) : [];
}

export function normalizeIntention(value: unknown): Intention | null {
  if (!isIntention(value)) return null;
  return { goal: value.goal, setTick: value.setTick, updatedTick: Number(value.updatedTick) || value.setTick };
}

export function normalizeMatters(value: unknown): Matter[] {
  return Array.isArray(value)
    ? value.filter(isMatter).map((m) => ({
        ...m,
        kind: termsKind(m.kind, m.unitPrice),
        note: typeof m.note === "string" ? m.note : "",
        round: Number(m.round) || 0,
      }))
    : [];
}

/**
 * Only a gift can be promised, because keeping a promise asks nothing of the
 * one who receives it. Goods named at a price are an offer, whatever they were
 * called, and no money moves until the other person accepts.
 */
function termsKind(kind: MatterKind, unitPrice: number): MatterKind {
  return kind === "promise" && unitPrice > 0 ? "offer" : kind;
}

/**
 * Fills in the social fields on a town saved before they existed, in place.
 * Towns from older saves, older database rows and older local files all pass
 * through here, so nothing downstream needs to check.
 */
export function normalizeSocial(state: TownState): TownState {
  const ids = new Set(state.agents.map((agent) => agent.id));
  state.matters = normalizeMatters((state as Partial<TownState>).matters).filter(
    (m) => ids.has(m.fromId) && ids.has(m.toId),
  );
  for (const agent of state.agents) {
    agent.memories = normalizeMemories((agent as Partial<Agent>).memories).filter((m) => ids.has(m.agentId));
    agent.intention = normalizeIntention((agent as Partial<Agent>).intention);
  }
  return state;
}

// ---------------------------------------------------------------------------
// Social memory
// ---------------------------------------------------------------------------

export interface MemoryInput {
  agentId: string;
  kind: MemoryKind;
  summary: string;
  weight: number;
  fromId?: string | null;
  matterId?: string | null;
}

/**
 * Adds a lasting note. When the notebook is full, the faintest note goes
 * first (the oldest of those, on a tie), so strong grudges and debts of
 * gratitude outlast idle talk. A note tied to a matter replaces any earlier
 * note about the same matter.
 */
export function remember(agent: Agent, tick: number, input: MemoryInput): SocialMemory | null {
  if (input.agentId === agent.id) return null;
  const summary = clean(input.summary, SOCIAL.summaryLength);
  if (!summary) return null;
  const weight = Math.max(-SOCIAL.memoryWeight, Math.min(SOCIAL.memoryWeight, Math.round(input.weight)));
  const note: SocialMemory = {
    tick,
    day: dayOfTick(tick),
    agentId: input.agentId,
    kind: input.kind,
    summary,
    weight,
    fromId: input.fromId ?? null,
    matterId: input.matterId ?? null,
  };
  let notes = agent.memories ?? [];
  if (note.matterId) notes = notes.filter((m) => m.matterId !== note.matterId);
  notes = [...notes, note];
  while (notes.length > SOCIAL.memoryLimit) {
    let faintest = 0;
    for (let i = 1; i < notes.length; i++) {
      const a = notes[i]!;
      const b = notes[faintest]!;
      if (Math.abs(a.weight) < Math.abs(b.weight) || (Math.abs(a.weight) === Math.abs(b.weight) && a.tick < b.tick)) {
        faintest = i;
      }
    }
    notes = notes.filter((_, i) => i !== faintest);
  }
  agent.memories = notes;
  return note;
}

/** Drops a note tied to a matter, for an outcome that leaves nothing worth remembering. */
export function forgetMatter(agent: Agent, matterId: string): void {
  agent.memories = (agent.memories ?? []).filter((m) => m.matterId !== matterId);
}

/** Forgets notes older than the memory lasts. Called each evening. */
export function fadeMemories(agent: Agent, tick: number): void {
  const today = dayOfTick(tick);
  agent.memories = (agent.memories ?? []).filter((m) => today - m.day < SOCIAL.memoryDays);
}

/**
 * The regard that `agent`'s notes hold for `otherId`: where nightly cooling
 * comes to rest instead of nought. With no notes it is nought, as before.
 */
export function regardAnchor(agent: Agent, otherId: string): number {
  const sum = (agent.memories ?? []).filter((m) => m.agentId === otherId).reduce((total, m) => total + m.weight, 0);
  return Math.max(-SOCIAL.anchorLimit, Math.min(SOCIAL.anchorLimit, sum * SOCIAL.anchorScale));
}

/** Moves a regard one point toward its anchor, never past it. */
export function coolToward(regard: number, anchor: number): number {
  if (regard === anchor) return regard;
  return regard > anchor ? Math.max(anchor, regard - 1) : Math.min(anchor, regard + 1);
}

// ---------------------------------------------------------------------------
// Intentions
// ---------------------------------------------------------------------------

export type IntentionChange =
  | { kind: "set"; goal: string }
  | { kind: "done" }
  | { kind: "drop" };

/**
 * Reads the optional "intention" field of a turn. Accepts a plain goal, or
 * {"goal": "...", "status": "set" | "done" | "drop"}. Anything else, or a goal
 * that is empty after cleaning, means no change.
 */
export function parseIntention(raw: unknown): IntentionChange | null {
  if (typeof raw === "string") {
    const goal = clean(raw, SOCIAL.goalLength);
    return goal.length >= 3 ? { kind: "set", goal } : null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const status = typeof input.status === "string" ? input.status.trim().toLowerCase() : "set";
  if (status === "done" || status === "complete" || status === "completed") return { kind: "done" };
  if (status === "drop" || status === "abandon" || status === "abandoned") return { kind: "drop" };
  if (status !== "set" && status !== "update" && status !== "new" && status !== "keep") return null;
  const goal = clean(input.goal, SOCIAL.goalLength);
  return goal.length >= 3 ? { kind: "set", goal } : null;
}

/**
 * Applies an intention change the agent chose for itself. Returns the goal
 * that was finished or dropped, if any, so the caller may note it.
 */
export function applyIntention(
  agent: Agent,
  change: IntentionChange,
  tick: number,
): { outcome: "set" | "updated" | "unchanged" | "done" | "dropped" | "none"; goal: string | null } {
  const current = agent.intention ?? null;
  if (change.kind === "set") {
    if (current && current.goal === change.goal) {
      agent.intention = { ...current, updatedTick: tick };
      return { outcome: "unchanged", goal: current.goal };
    }
    // A reworded goal keeps its start; a different one is a new purpose.
    const revision = current !== null && similar(current.goal, change.goal);
    agent.intention = { goal: change.goal, setTick: revision ? current.setTick : tick, updatedTick: tick };
    return { outcome: current ? "updated" : "set", goal: change.goal };
  }
  if (!current) return { outcome: "none", goal: null };
  agent.intention = null;
  return { outcome: change.kind === "done" ? "done" : "dropped", goal: current.goal };
}

/** Whether two goals share most of their words, so a rewording keeps its start date. */
function similar(a: string, b: string): boolean {
  const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return false;
  let shared = 0;
  for (const word of x) if (y.has(word)) shared++;
  return shared / Math.min(x.size, y.size) >= 0.5;
}

// ---------------------------------------------------------------------------
// Open matters: parsing what a turn proposes or answers
// ---------------------------------------------------------------------------

export interface ProposalInput {
  kind: "offer" | "promise";
  toAgentId: string;
  side: "buy" | "sell";
  resource: Resource;
  quantity: number;
  unitPrice: number;
  note: string;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

/**
 * Reads the optional "proposal" field of a turn. A promise is always to hand
 * over goods (side "sell") as a gift (unitPrice 0). One that names a price is
 * read as an offer to sell, which the other must accept before they pay. An
 * offer needs a price above nought.
 */
export function parseProposal(raw: unknown): Parsed<ProposalInput> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, reason: "no proposal was made" };
  const input = raw as Record<string, unknown>;
  const kind = input.kind === "promise" ? "promise" : input.kind === "offer" || input.kind === undefined ? "offer" : null;
  if (!kind) return { ok: false, reason: "the proposal was neither an offer nor a promise" };
  const toAgentId = typeof input.toAgentId === "string" ? input.toAgentId : typeof input.withAgentId === "string" ? input.withAgentId : null;
  if (!toAgentId) return { ok: false, reason: "no one was named to receive the proposal" };
  const resource = RESOURCES.find((r) => r === input.resource);
  if (!resource) return { ok: false, reason: "there is no trade in such goods" };
  const quantity = input.quantity;
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity <= 0) {
    return { ok: false, reason: "the quantity must be a whole number above nought" };
  }
  const side = kind === "promise" ? "sell" : input.side === "buy" || input.side === "sell" ? input.side : null;
  if (!side) return { ok: false, reason: "the terms offered were incomplete" };
  const price = input.unitPrice;
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0 || price >= 10_000) {
    return { ok: false, reason: "the price named was not a proper one" };
  }
  const unitPrice = Math.round(price * 20) / 20;
  if (kind === "offer" && unitPrice <= 0) return { ok: false, reason: "an offer must name a price" };
  return { ok: true, value: { kind: termsKind(kind, unitPrice), toAgentId, side, resource, quantity, unitPrice, note: clean(input.note, SOCIAL.noteLength) } };
}

export const REPLIES = ["accept", "refuse", "counter", "keep", "withdraw"] as const;
export type Reply = (typeof REPLIES)[number];

export interface AnswerInput {
  matterId: string;
  reply: Reply;
  unitPrice: number | null;
}

/** Reads the optional "answer" field of a turn. */
export function parseAnswer(raw: unknown): Parsed<AnswerInput> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, reason: "no answer was given" };
  const input = raw as Record<string, unknown>;
  if (typeof input.matterId !== "string" || !input.matterId) return { ok: false, reason: "no matter was named" };
  const word = typeof input.reply === "string" ? input.reply.trim().toLowerCase() : "";
  const reply = REPLIES.find((r) => r === word) ?? (word === "decline" || word === "reject" ? "refuse" : null);
  if (!reply) return { ok: false, reason: "the answer could not be understood" };
  const price = input.unitPrice;
  const unitPrice = typeof price === "number" && Number.isFinite(price) && price > 0 && price < 10_000 ? Math.round(price * 20) / 20 : null;
  if (reply === "counter" && unitPrice === null) return { ok: false, reason: "a counter-offer must name a price" };
  return { ok: true, value: { matterId: input.matterId, reply, unitPrice } };
}

/** Open matters that wait on `agentId`'s answer, or that `agentId` must make good. */
export function mattersFor(state: TownState, agentId: string): { toMe: Matter[]; fromMe: Matter[] } {
  const matters = state.matters ?? [];
  return {
    toMe: matters.filter((m) => m.toId === agentId),
    fromMe: matters.filter((m) => m.fromId === agentId),
  };
}
