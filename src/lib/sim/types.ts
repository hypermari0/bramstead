export const RESOURCES = ["coal", "iron", "cotton", "beer"] as const;
export type Resource = (typeof RESOURCES)[number];

export const LOCATION_IDS = [
  "colliery",
  "foundry",
  "mill",
  "wharf",
  "tavern",
  "exchange",
] as const;
export type LocationId = (typeof LOCATION_IDS)[number];

export type LinkKind = "canal" | "road";

export interface Location {
  id: LocationId;
  name: string;
  shortName: string;
  trade: string;
  description: string;
  /** The good made here, if any. */
  produces: Resource | null;
  /** Goods the market will buy or sell here. */
  marketGoods: Resource[];
  /** Position on the 1000 x 620 survey sheet. */
  mapX: number;
  mapY: number;
  links: { to: LocationId; kind: LinkKind }[];
}

export type Inventory = Record<Resource, number>;

export interface Traits {
  /** Each trait runs from 0 to 1. */
  thrift: number;
  boldness: number;
  sociability: number;
  temper: number;
}

export type AgentStatus = "active" | "bankrupt";

export interface Thought {
  tick: number;
  text: string;
}

export interface Agent {
  id: string;
  name: string;
  profession: string;
  bio: string;
  personality: string[];
  traits: Traits;
  /** Output multiplier per good. A missing entry means unskilled (0.6). */
  skills: Partial<Record<Resource, number>>;
  locationId: LocationId;
  status: AgentStatus;
  pounds: number;
  debt: number;
  creditLimit: number;
  energy: number;
  inventory: Inventory;
  /** Regard for other townsfolk, from -100 to 100. */
  relationships: Record<string, number>;
  thoughts: Thought[];
  recentActions: Thought[];
  /** Tick at which a bankrupt agent may trade again. */
  dischargeTick: number | null;
  bankruptcies: number;
}

export interface MarketPrice {
  resource: Resource;
  price: number;
  previousPrice: number;
  dayOpenPrice: number;
  basePrice: number;
  stock: number;
  targetStock: number;
  /** Closing price of recent ticks, oldest first. */
  history: number[];
  /** Day on which the last spike or slump was reported. */
  lastSwingDay: number;
}

export type Market = Record<Resource, MarketPrice>;

export const EVENT_TYPES = [
  "move",
  "produce",
  "trade",
  "deal",
  "loan",
  "repayment",
  "talk",
  "rumour",
  "rest",
  "refused",
  "price_swing",
  "alliance",
  "rivalry",
  "bankruptcy",
  "discharge",
  "town",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface TownEvent {
  id: string;
  tick: number;
  seq: number;
  day: number;
  type: EventType;
  locationId: LocationId | null;
  agentId: string | null;
  targetId: string | null;
  summary: string;
  data: Record<string, string | number | boolean | null>;
}

export interface Conversation {
  id: string;
  tick: number;
  day: number;
  locationId: LocationId;
  speakerId: string;
  listenerId: string;
  aboutId: string | null;
  tone: Tone;
  message: string;
}

export interface GazetteArticle {
  heading: string;
  body: string;
}

export interface GazettePrice {
  resource: Resource;
  open: number;
  close: number;
}

export interface GazetteEdition {
  day: number;
  tick: number;
  dateLabel: string;
  headline: string;
  lead: string;
  articles: GazetteArticle[];
  prices: GazettePrice[];
  notices: string[];
}

export interface Bond {
  a: string;
  b: string;
  kind: "alliance" | "rivalry";
  sinceTick: number;
}

export interface TownState {
  seed: number;
  tick: number;
  treasury: number;
  bonds: Bond[];
  agents: Agent[];
  market: Market;
  /** Newest last. Trimmed in memory; the database keeps everything. */
  events: TownEvent[];
  conversations: Conversation[];
  gazettes: GazetteEdition[];
}

export const TONES = ["friendly", "neutral", "hostile"] as const;
export type Tone = (typeof TONES)[number];

export type Action =
  | { type: "move"; to: LocationId }
  | { type: "produce" }
  | { type: "buy"; resource: Resource; quantity: number }
  | { type: "sell"; resource: Resource; quantity: number }
  | {
      type: "negotiate";
      withAgentId: string;
      side: "buy" | "sell";
      resource: Resource;
      quantity: number;
      unitPrice: number;
    }
  | { type: "borrow"; amount: number }
  | { type: "repay"; amount: number }
  | {
      type: "converse";
      withAgentId: string;
      message: string;
      tone: Tone;
      aboutAgentId?: string;
    }
  | { type: "rest" };

export type ActionType = Action["type"];

/**
 * A short remark made to someone at the same place, alongside the turn's main
 * action. Unlike the "converse" action it costs no energy and no turn.
 */
export interface Speech {
  withAgentId: string;
  message: string;
  tone: Tone;
  aboutAgentId?: string | null;
}

export interface Decision {
  thought: string;
  /** Untrusted until the engine has parsed and validated it. */
  action: unknown;
  /** Optional remark made alongside the action. Also re-validated by the engine. */
  speech?: Speech | null;
  source: "mock" | "llm" | "fallback";
}

export type Decider = (state: TownState, agentId: string) => Decision | Promise<Decision>;
