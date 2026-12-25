import { dateLabel, dayOfTick, isTavernNight } from "./calendar";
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

export type MomentKind = "ruin" | "credit" | "price" | "trade" | "bond" | "news" | "quarrel" | "broken" | "pact";

export interface DigestMoment {
  id: string;
  tick: number;
  kind: MomentKind;
  text: string;
  /** Who it happened to, for the portrait. */
  agentId: string | null;
}

/** The kinds of moment that are news in themselves, as against the day's ordinary business. */
const NOTABLE: readonly MomentKind[] = ["ruin", "news", "bond", "price", "quarrel", "broken"];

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

/** One line said at the Red Lion, and the answer it got. */
export interface DigestExchange {
  speakerId: string | null;
  speaker: string;
  message: string;
  answererId: string | null;
  answerer: string;
  answer: string;
  hostile: boolean;
}

/**
 * The arc of one day in the town: what happened at work by daylight, and
 * what was settled, or fell apart, at the Red Lion that night.
 */
export interface DigestDay {
  day: number;
  dateLabel: string;
  byDay: string[];
  atNight: string[];
  exchange: DigestExchange | null;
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
  /** Newest first: each day's work, then its night at the Red Lion. */
  days: DigestDay[];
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

  // What passed between people ranks above what happened to prices.
  for (const event of ofType("bankruptcy")) consider(event, "ruin", 1000);
  for (const event of ofType("rivalry")) consider(event, "bond", 80);
  for (const event of ofType("alliance")) consider(event, "bond", 74);
  for (const event of ofType("matter").filter((e) => e.data.outcome === "broken")) consider(event, "broken", 72);
  for (const event of ofType("talk").filter((e) => e.data.confront === true)) consider(event, "quarrel", 68);
  for (const event of ofType("town")) consider(event, "news", 64);
  for (const event of largest(ofType("deal").filter((e) => e.data.outcome === "kept" || e.data.outcome === "accepted"), "total", 2)) {
    consider(event, "pact", 46 + num(event.data.total) / 4);
  }
  for (const event of ofType("discharge")) consider(event, "ruin", 40);
  for (const event of ofType("price_swing")) consider(event, "price", 40);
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
      const weight =
        (hostile ? 30 : 0) +
        (event.data.confront === true ? 20 : 0) +
        (event.type === "rumour" ? 20 : 0) +
        (about ? 10 : 0) +
        (isTavernNight(event.tick) ? 8 : 0) +
        Math.min(message.length, 160) / 16;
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

  const days = dayArcs(events, nameOf);

  return {
    tick,
    firstTick,
    firstDay: dayOfTick(firstTick),
    lastDay: dayOfTick(Math.max(1, tick)),
    partial: tick < window,
    headlines,
    moments,
    quotes,
    days,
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

/** One line spoken, and the answer to it, from the same night. */
export interface Exchange {
  first: TownEvent;
  answer: TownEvent;
  weight: number;
}

export function spokenMessage(event: TownEvent): string {
  return typeof event.data.message === "string" ? event.data.message.trim() : "";
}

/**
 * The best exchange of words in a set of events: a remark and the reply to it
 * by the person it was made to. Hard words, gossip and confrontations make the
 * better story, and so does a longer line.
 */
export function bestExchange(events: TownEvent[]): Exchange | null {
  const spoken = events.filter((e) => (e.type === "talk" || e.type === "rumour") && spokenMessage(e) !== "");
  let best: Exchange | null = null;
  for (const answer of spoken) {
    if (answer.data.reply !== true) continue;
    const first = [...spoken]
      .filter(
        (e) =>
          e.tick === answer.tick &&
          e.seq < answer.seq &&
          e.agentId === answer.targetId &&
          e.targetId === answer.agentId,
      )
      .at(-1);
    if (!first) continue;
    const heat = (e: TownEvent) =>
      (e.data.tone === "hostile" ? 30 : e.data.tone === "friendly" ? 6 : 0) +
      (e.data.confront === true ? 25 : 0) +
      (e.type === "rumour" ? 15 : 0);
    const weight = heat(first) + heat(answer) + Math.min(spokenMessage(first).length + spokenMessage(answer).length, 240) / 24;
    if (!best || weight > best.weight) best = { first, answer, weight };
  }
  return best;
}

/** The most lines told for each half of a day. */
const ARC_LINES = 3;

/** How much an event is worth telling in a day's arc. Social outcomes come before trade. */
function arcWeight(event: TownEvent): number {
  switch (event.type) {
    case "bankruptcy":
      return 1000;
    case "rivalry":
      return 90;
    case "alliance":
      return 75;
    case "town":
      return 70;
    case "price_swing":
      return 45;
    case "talk":
      return event.data.confront === true ? 85 : 0;
    case "matter":
      return event.data.outcome === "broken" ? 80 : event.data.outcome === "opened" && event.data.kind === "promise" ? 50 : event.data.outcome === "refused" ? 35 : 0;
    case "deal":
      if (event.data.outcome === "kept" || event.data.outcome === "accepted") return 60 + num(event.data.total) / 4;
      return event.data.accepted === true ? 40 + num(event.data.total) / 4 : 0;
    case "loan":
      return 25 + num(event.data.amount) / 4;
    case "trade":
      return 10 + num(event.data.total) / 8;
    default:
      return 0;
  }
}

function strongest(events: TownEvent[]): string[] {
  return events
    .map((event) => ({ event, weight: arcWeight(event) }))
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight || a.event.tick - b.event.tick || a.event.seq - b.event.seq)
    .slice(0, ARC_LINES)
    .sort((a, b) => a.event.tick - b.event.tick || a.event.seq - b.event.seq)
    .map(({ event }) => event.summary);
}

const UNITS: Record<Resource, string> = {
  coal: "tons of coal",
  iron: "bars of iron",
  cotton: "bolts of cotton",
  beer: "barrels of beer",
};

/** Each day in the window, newest first, told as its working hours and then its night. */
function dayArcs(events: TownEvent[], nameOf: (id: string | null) => string): DigestDay[] {
  const byDay = new Map<number, TownEvent[]>();
  for (const event of events) byDay.set(event.day, [...(byDay.get(event.day) ?? []), event]);
  return [...byDay]
    .sort((a, b) => b[0] - a[0])
    .map(([day, list]) => {
      const daylight = list.filter((event) => !isTavernNight(event.tick));
      const night = list.filter((event) => isTavernNight(event.tick));

      const made = new Map<Resource, number>();
      for (const event of daylight.filter((e) => e.type === "produce")) {
        const resource = event.data.resource as Resource;
        made.set(resource, (made.get(resource) ?? 0) + num(event.data.quantity));
      }
      const work =
        made.size > 0
          ? [`The works turned out ${[...made].map(([resource, n]) => `${n} ${UNITS[resource]}`).join(", ")}.`]
          : [];

      const exchange = bestExchange(night);
      return {
        day,
        dateLabel: dateLabel(day),
        byDay: [...work, ...strongest(daylight)].slice(0, ARC_LINES + 1),
        atNight: strongest(night),
        exchange: exchange
          ? {
              speakerId: exchange.first.agentId,
              speaker: nameOf(exchange.first.agentId),
              message: String(exchange.first.data.message).trim(),
              answererId: exchange.answer.agentId,
              answerer: nameOf(exchange.answer.agentId),
              answer: String(exchange.answer.data.message).trim(),
              hostile: exchange.first.data.tone === "hostile" || exchange.answer.data.tone === "hostile",
            }
          : null,
      };
    });
}
