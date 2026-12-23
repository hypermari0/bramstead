import { dayOfTick } from "./calendar";
import { toShilling } from "./money";
import { RESOURCES, type Agent, type GazetteEdition, type Market, type Resource, type TownEvent } from "./types";

/**
 * The digest covers one real day. The worker plays a tick an hour, so that is
 * 24 ticks, or six days in the town.
 */
export const DIGEST_TICKS = 24;

/** The most items shown under each heading. */
const MOMENTS = 7;
const QUOTES = 3;
const FORTUNES = 3;

export type MomentKind = "ruin" | "credit" | "price" | "trade" | "bond" | "news";

export interface DigestMoment {
  id: string;
  tick: number;
  kind: MomentKind;
  text: string;
  /** Who it happened to, for the portrait. */
  agentId: string | null;
}

/** The kinds of moment that are news in themselves, as against the day's ordinary business. */
const NOTABLE: readonly MomentKind[] = ["ruin", "news", "bond", "price"];

export function isNotable(kind: MomentKind): boolean {
  return NOTABLE.includes(kind);
}

/** How many of the digest's moments are notable: ruin, news, quarrels and friendships, and sharp prices. */
export function notableCount(digest: Pick<Digest, "moments">): number {
  return digest.moments.filter((moment) => isNotable(moment.kind)).length;
}

export interface DigestQuote {
  id: string;
  tick: number;
  speakerId: string | null;
  speaker: string;
  listener: string | null;
  about: string | null;
  hostile: boolean;
  message: string;
}

export interface DigestPrice {
  resource: Resource;
  from: number;
  to: number;
  /** Fractional change: 0.1 is a rise of ten in the hundred. */
  change: number;
  low: number;
  high: number;
}

export interface DigestFortune {
  agentId: string;
  name: string;
  /** Cash taken from selling, less cash spent buying, in pounds. */
  net: number;
}

export interface Digest {
  /** The tick the digest was made at. */
  tick: number;
  firstTick: number;
  firstDay: number;
  lastDay: number;
  /** True while the town is younger than the window. */
  partial: boolean;
  /** Newest first. */
  headlines: { day: number; dateLabel: string; headline: string; lead: string }[];
  /** Newest first. */
  moments: DigestMoment[];
  /** Newest first. */
  quotes: DigestQuote[];
  prices: DigestPrice[];
  gainers: DigestFortune[];
  losers: DigestFortune[];
  totals: {
    trades: number;
    turnover: number;
    loans: number;
    borrowed: number;
    bankruptcies: number;
    remarks: number;
  };
}

/** What a digest is built from. A `TownState` has all of it. */
export interface DigestSource {
  tick: number;
  agents: Pick<Agent, "id" | "name">[];
  market: Market;
  events: TownEvent[];
  gazettes: GazetteEdition[];
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** A completed sale of goods: a market trade, or a deal the other party accepted. */
function isSale(event: TownEvent): boolean {
  return event.type === "trade" || (event.type === "deal" && event.data.accepted === true);
}

/** The earliest tick a digest made at `tick` covers. */
export function digestFirstTick(tick: number, window = DIGEST_TICKS): number {
  return Math.max(1, tick - window + 1);
}

/**
 * Sums up the last day of the town from what was recorded. Everything in it
 * comes from stored events, gazettes and prices, so it is the same on the
 * server and in the browser and needs no model.
 */
export function buildDigest(source: DigestSource, window = DIGEST_TICKS): Digest {
  const { tick } = source;
  const firstTick = digestFirstTick(tick, window);
  const events = source.events.filter((event) => event.tick >= firstTick && event.tick <= tick);
  const nameOf = (id: string | null) => source.agents.find((agent) => agent.id === id)?.name ?? "A stranger";
  const named = (id: string | null) => (id === null ? null : nameOf(id));

  // Headlines
  const headlines = source.gazettes
    .filter((edition) => edition.tick >= firstTick && edition.tick <= tick)
    .sort((a, b) => b.day - a.day)
    .map(({ day, dateLabel, headline, lead }) => ({ day, dateLabel, headline, lead }));

  // Cash from trade, per person
  const cash = new Map<string, number>();
  const credit = (id: string | null, amount: number) => {
    if (id !== null) cash.set(id, (cash.get(id) ?? 0) + amount);
  };
  let trades = 0;
  let turnover = 0;
  for (const event of events) {
    if (!isSale(event)) continue;
    const total = num(event.data.total);
    trades += 1;
    turnover += total;
    // `side` is the point of view of whoever acted. A deal has another party on the other side.
    const sign = event.data.side === "sell" ? 1 : -1;
    credit(event.agentId, sign * total);
    if (event.type === "deal") credit(event.targetId, -sign * total);
  }
  const fortunes: DigestFortune[] = [...cash]
    .map(([agentId, net]) => ({ agentId, name: nameOf(agentId), net: toShilling(net) }))
    .filter((fortune) => fortune.net !== 0);
  const gainers = fortunes
    .filter((fortune) => fortune.net > 0)
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name))
    .slice(0, FORTUNES);
  const losers = fortunes
    .filter((fortune) => fortune.net < 0)
    .sort((a, b) => a.net - b.net || a.name.localeCompare(b.name))
    .slice(0, FORTUNES);

  // Notable events. Loans and trades are plentiful, so only the largest of each compete.
  const ofType = (...types: TownEvent["type"][]) => events.filter((event) => types.includes(event.type));
  const largest = (list: TownEvent[], field: "amount" | "total", count: number) =>
    [...list].sort((a, b) => num(b.data[field]) - num(a.data[field]) || a.tick - b.tick).slice(0, count);

  const candidates: (DigestMoment & { weight: number })[] = [];
  const consider = (event: TownEvent, kind: MomentKind, weight: number) =>
    candidates.push({ id: event.id, tick: event.tick, kind, text: event.summary, agentId: event.agentId, weight });

  for (const event of ofType("bankruptcy")) consider(event, "ruin", 1000);
  for (const event of ofType("discharge")) consider(event, "ruin", 40);
  for (const event of ofType("town")) consider(event, "news", 70);
  for (const event of ofType("rivalry")) consider(event, "bond", 62);
  for (const event of ofType("alliance")) consider(event, "bond", 58);
  for (const event of ofType("price_swing")) consider(event, "price", 52);
  for (const event of largest(ofType("loan"), "amount", 2)) consider(event, "credit", 30 + num(event.data.amount) / 2);
  for (const event of largest(events.filter(isSale), "total", 2)) consider(event, "trade", 24 + num(event.data.total) / 2);

  const moments = candidates
    .sort((a, b) => b.weight - a.weight || b.tick - a.tick)
    .slice(0, MOMENTS)
    .sort((a, b) => b.tick - a.tick || a.id.localeCompare(b.id))
    .map(({ weight: _weight, ...moment }) => moment);

  // Speech: the sharpest words, one speaker at a time
  const spoken = ofType("talk", "rumour")
    .filter((event) => typeof event.data.message === "string" && event.data.message.trim() !== "")
    .map((event) => {
      const hostile = event.data.tone === "hostile";
      const about = typeof event.data.aboutId === "string" ? event.data.aboutId : null;
      const message = String(event.data.message).trim();
      const weight = (hostile ? 30 : 0) + (event.type === "rumour" ? 20 : 0) + (about ? 10 : 0) + Math.min(message.length, 160) / 16;
      return { event, hostile, about, message, weight };
    })
    .sort((a, b) => b.weight - a.weight || b.event.tick - a.event.tick);
  const speakers = new Set<string | null>();
  const quotes: DigestQuote[] = [];
  for (const { event, hostile, about, message } of spoken) {
    if (quotes.length >= QUOTES) break;
    if (speakers.has(event.agentId)) continue;
    speakers.add(event.agentId);
    quotes.push({
      id: event.id,
      tick: event.tick,
      speakerId: event.agentId,
      speaker: nameOf(event.agentId),
      listener: named(event.targetId),
      about: named(about),
      hostile,
      message,
    });
  }
  quotes.sort((a, b) => b.tick - a.tick || a.id.localeCompare(b.id));

  // Prices: each tick's close is kept, so the price a day ago is in the history.
  const prices = RESOURCES.map((resource): DigestPrice => {
    const { history, price } = source.market[resource];
    const series = history.length > 0 ? history : [price];
    const start = Math.max(0, series.length - 1 - (tick - firstTick + 1));
    const within = series.slice(start);
    const from = series[start]!;
    return {
      resource,
      from,
      to: price,
      change: from > 0 ? price / from - 1 : 0,
      low: Math.min(...within),
      high: Math.max(...within),
    };
  });

  return {
    tick,
    firstTick,
    firstDay: dayOfTick(firstTick),
    lastDay: dayOfTick(Math.max(1, tick)),
    partial: tick < window,
    headlines,
    moments,
    quotes,
    prices,
    gainers,
    losers,
    totals: {
      trades,
      turnover: toShilling(turnover),
      loans: ofType("loan").length,
      borrowed: toShilling(ofType("loan").reduce((sum, event) => sum + num(event.data.amount), 0)),
      bankruptcies: ofType("bankruptcy").length,
      remarks: ofType("talk", "rumour").length,
    },
  };
}
