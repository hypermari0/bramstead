import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildDigest, DIGEST_TICKS, digestFirstTick, isNotable, notableCount, type DigestSource } from "./digest";
import { createInitialState } from "./seed";
import { simulateMock } from "./simulate";
import type { EventType, GazetteEdition, TownEvent } from "./types";

const NAMES = { ada: "Ada Ames", ben: "Ben Birch", cat: "Cat Crowe", dan: "Dan Dyer" };
const AGENTS = Object.entries(NAMES).map(([id, name]) => ({ id, name }));

let serial = 0;
function event(tick: number, type: EventType, fields: Partial<TownEvent> = {}): TownEvent {
  serial += 1;
  return {
    id: `${tick}-e${serial}`,
    tick,
    seq: serial,
    day: Math.ceil(tick / 4),
    type,
    locationId: null,
    agentId: null,
    targetId: null,
    summary: `${type} ${serial}`,
    data: {},
    ...fields,
  };
}

const trade = (tick: number, agentId: string, side: "buy" | "sell", total: number) =>
  event(tick, "trade", { agentId, data: { side, resource: "coal", quantity: 1, total } });

const deal = (tick: number, agentId: string, targetId: string, side: "buy" | "sell", total: number, accepted = true) =>
  event(tick, "deal", { agentId, targetId, data: { accepted, side, resource: "iron", quantity: 1, total } });

const speech = (tick: number, agentId: string, message: string, extra: Record<string, string | null> = {}) =>
  event(tick, extra.aboutId ? "rumour" : "talk", {
    agentId,
    targetId: "ben",
    data: { tone: "friendly", aboutId: null, message, ...extra },
  });

function edition(day: number, tick: number, headline: string): GazetteEdition {
  return { day, tick, dateLabel: `Day ${day}`, headline, lead: `${headline}, said the lead.`, articles: [], prices: [], notices: [] };
}

/** A town at `tick` with the given records and, unless told otherwise, flat prices. */
function town(tick: number, events: TownEvent[], gazettes: GazetteEdition[] = []): DigestSource {
  const { market } = createInitialState();
  return { tick, agents: AGENTS, market, events, gazettes };
}

describe("the window", () => {
  test("a digest covers 24 ticks, which is six days of four", () => {
    assert.equal(DIGEST_TICKS, 24);
    assert.equal(digestFirstTick(100), 77);
    const digest = buildDigest(town(100, []));
    assert.equal(digest.firstTick, 77);
    assert.equal(digest.lastDay - digest.firstDay, 5);
    assert.equal(digest.partial, false);
  });

  test("a young town is covered from its first tick, and says so", () => {
    const digest = buildDigest(town(9, []));
    assert.equal(digest.firstTick, 1);
    assert.equal(digest.firstDay, 1);
    assert.equal(digest.partial, true);
  });

  test("older events and the opening before tick 1 are left out", () => {
    const digest = buildDigest(
      town(100, [
        trade(76, "ada", "sell", 50),
        trade(77, "ada", "sell", 10),
        trade(100, "ada", "sell", 5),
        event(0, "town", { summary: "The opening bell." }),
      ]),
    );
    assert.equal(digest.totals.trades, 2);
    assert.equal(digest.totals.turnover, 15);
  });

  test("only editions printed in the window make the headlines, newest first", () => {
    const digest = buildDigest(
      town(
        100,
        [],
        [
          edition(19, 76, "Too old"),
          edition(20, 80, "Early"),
          edition(24, 96, "Late"),
          edition(22, 88, "Middle"),
          edition(25, 100, "Latest"),
        ],
      ),
    );
    assert.deepEqual(
      digest.headlines.map((entry) => entry.headline),
      ["Latest", "Late", "Middle", "Early"],
    );
  });

  test("a quiet day gives an empty but valid digest", () => {
    const digest = buildDigest(town(50, []));
    assert.deepEqual(digest.headlines, []);
    assert.deepEqual(digest.moments, []);
    assert.deepEqual(digest.quotes, []);
    assert.deepEqual(digest.gainers, []);
    assert.deepEqual(digest.losers, []);
    assert.equal(digest.totals.trades, 0);
    assert.equal(digest.prices.length, 4);
  });
});

describe("who gained and who lost", () => {
  test("selling brings cash in and buying sends it out", () => {
    const digest = buildDigest(
      town(30, [
        trade(25, "ada", "sell", 40),
        trade(26, "ada", "buy", 15),
        trade(27, "ben", "buy", 30),
        trade(28, "cat", "sell", 5),
      ]),
    );
    assert.deepEqual(
      digest.gainers.map(({ name, net }) => [name, net]),
      [
        ["Ada Ames", 25],
        ["Cat Crowe", 5],
      ],
    );
    assert.deepEqual(
      digest.losers.map(({ name, net }) => [name, net]),
      [["Ben Birch", -30]],
    );
  });

  test("an accepted deal moves cash between both parties, from the side of whoever proposed it", () => {
    const digest = buildDigest(
      town(30, [
        deal(25, "ada", "ben", "sell", 20), // Ada sells to Ben
        deal(26, "cat", "dan", "buy", 12), // Cat buys from Dan
      ]),
    );
    const net = Object.fromEntries([...digest.gainers, ...digest.losers].map((entry) => [entry.agentId, entry.net]));
    assert.deepEqual(net, { ada: 20, ben: -20, cat: -12, dan: 12 });
    assert.equal(digest.totals.trades, 2);
    assert.equal(digest.totals.turnover, 32);
  });

  test("a refused deal changes no one's fortune", () => {
    const digest = buildDigest(town(30, [deal(25, "ada", "ben", "sell", 20, false)]));
    assert.deepEqual(digest.gainers, []);
    assert.deepEqual(digest.losers, []);
    assert.equal(digest.totals.trades, 0);
  });

  test("a person who broke even is in neither list, and each list holds the top three", () => {
    const events = [
      trade(20, "ada", "sell", 10),
      trade(21, "ada", "buy", 10),
      deal(22, "ben", "cat", "sell", 30),
      trade(23, "dan", "sell", 7),
      trade(24, "dan", "sell", 3),
    ];
    const digest = buildDigest(town(30, events));
    assert.deepEqual(
      digest.gainers.map((entry) => entry.agentId),
      ["ben", "dan"],
    );
    assert.deepEqual(
      digest.losers.map((entry) => entry.agentId),
      ["cat"],
    );

    const crowd = ["a", "b", "c", "d", "e"].map((id, i) => trade(20 + i, id, "sell", 10 * (i + 1)));
    const many = buildDigest(town(30, crowd));
    assert.deepEqual(
      many.gainers.map((entry) => entry.agentId),
      ["e", "d", "c"],
    );
  });
});

describe("notable events", () => {
  test("ruin and tidings are always told, however much else happened", () => {
    const events = [
      ...Array.from({ length: 30 }, (_, i) => event(40 + (i % 8), "alliance", { agentId: "ada", targetId: "ben" })),
      event(41, "bankruptcy", { agentId: "dan", summary: "Dan Dyer was declared bankrupt." }),
    ];
    const digest = buildDigest(town(48, events));
    assert.ok(digest.moments.length <= 7);
    assert.ok(digest.moments.some((moment) => moment.kind === "ruin" && moment.agentId === "dan"));
    assert.equal(digest.totals.bankruptcies, 1);
  });

  test("of many loans and trades only the largest two of each are weighed", () => {
    const loans = [5, 50, 20, 80, 10].map((amount, i) =>
      event(40 + i, "loan", { agentId: "ada", summary: `Loan of ${amount}`, data: { amount, debt: amount } }),
    );
    const trades = [3, 90, 60, 7].map((total, i) => trade(40 + i, "ben", "sell", total));
    const digest = buildDigest(town(48, [...loans, ...trades]));
    const credit = digest.moments.filter((moment) => moment.kind === "credit").map((moment) => moment.text);
    assert.deepEqual(credit.sort(), ["Loan of 50", "Loan of 80"]);
    assert.equal(digest.moments.filter((moment) => moment.kind === "trade").length, 2);
    assert.equal(digest.totals.loans, 5);
    assert.equal(digest.totals.borrowed, 165);
  });

  test("moments are listed newest first, and refused deals and quiet moves are not moments", () => {
    const digest = buildDigest(
      town(48, [
        event(30, "price_swing", { summary: "Coal rose." }),
        event(44, "rivalry", { agentId: "ada", targetId: "ben", summary: "Ada and Ben fell out." }),
        event(37, "town", { summary: "A new canal was proposed.", data: { headline: "Canal" } }),
        deal(45, "ada", "ben", "sell", 99, false),
        event(46, "move"),
        event(47, "rest"),
      ]),
    );
    assert.deepEqual(
      digest.moments.map((moment) => moment.tick),
      [44, 37, 30],
    );
  });
});

describe("the count of notable events", () => {
  test("ruin, tidings, quarrels and price swings count; loans and trades do not", () => {
    const digest = buildDigest(
      town(48, [
        event(40, "bankruptcy", { agentId: "dan" }),
        event(41, "town", { summary: "A new canal was proposed." }),
        event(42, "rivalry", { agentId: "ada", targetId: "ben" }),
        event(43, "price_swing", { summary: "Coal rose." }),
        event(44, "loan", { agentId: "ada", data: { amount: 40, debt: 40 } }),
        trade(45, "ben", "sell", 30),
      ]),
    );
    assert.equal(digest.moments.length, 6);
    assert.equal(notableCount(digest), 4);
    assert.equal(isNotable("credit"), false);
    assert.equal(isNotable("trade"), false);
    assert.equal(isNotable("ruin"), true);
  });

  test("a quiet day has none", () => {
    assert.equal(notableCount(buildDigest(town(48, []))), 0);
  });
});

describe("speech", () => {
  test("hostile words and gossip about someone are chosen over small talk", () => {
    const digest = buildDigest(
      town(48, [
        speech(40, "ada", "Fine weather."),
        speech(41, "ben", "Cat waters the beer.", { aboutId: "cat", tone: "hostile" }),
        speech(42, "cat", "Dan is good for it.", { aboutId: "dan" }),
        speech(43, "dan", "Coal is dear.", { tone: "hostile" }),
        speech(44, "ada", "Pleasant day."),
      ]),
    );
    assert.deepEqual(
      digest.quotes.map((quote) => quote.speaker),
      ["Dan Dyer", "Cat Crowe", "Ben Birch"],
    );
    const ben = digest.quotes.find((quote) => quote.speakerId === "ben")!;
    assert.equal(ben.hostile, true);
    assert.equal(ben.about, "Cat Crowe");
    assert.equal(ben.listener, "Ben Birch");
  });

  test("no one is quoted twice, and empty remarks are skipped", () => {
    const digest = buildDigest(
      town(48, [
        speech(40, "ada", "First."),
        speech(41, "ada", "Second, sharper.", { aboutId: "ben", tone: "hostile" }),
        speech(42, "ben", "   "),
      ]),
    );
    assert.equal(digest.quotes.length, 1);
    assert.equal(digest.quotes[0]!.message, "Second, sharper.");
    assert.equal(digest.totals.remarks, 3);
  });
});

describe("prices", () => {
  test("each price is compared with its close a day earlier", () => {
    const source = town(100, []);
    // 49 closes, the last being now: a day ago (24 ticks back) coal stood at 10.
    source.market.coal.history = Array.from({ length: 49 }, (_, i) => (i === 24 ? 10 : 20 - Math.abs(i - 24) / 10));
    source.market.coal.price = 12.5;
    const coal = buildDigest(source).prices.find((price) => price.resource === "coal")!;
    assert.equal(coal.from, 10);
    assert.equal(coal.to, 12.5);
    assert.equal(coal.change, 0.25);
    assert.equal(coal.low, 10);
    assert.ok(coal.high > 12.5);
  });

  test("a short history is compared from its first close", () => {
    const source = town(6, []);
    source.market.iron.history = [8, 9, 10];
    source.market.iron.price = 10;
    const iron = buildDigest(source).prices.find((price) => price.resource === "iron")!;
    assert.equal(iron.from, 8);
    assert.equal(iron.change, 0.25);
  });

  test("a price that did not move shows no change", () => {
    const source = town(100, []);
    source.market.beer.history = [4, 4, 4];
    source.market.beer.price = 4;
    assert.equal(buildDigest(source).prices.find((price) => price.resource === "beer")!.change, 0);
  });
});

describe("a played town", () => {
  test("a digest of a simulated week is complete and can be sent as JSON", () => {
    const state = simulateMock(60);
    const digest = buildDigest(state);
    assert.equal(digest.firstTick, 37);
    assert.equal(digest.tick, 60);
    assert.ok(digest.headlines.length > 0, "six evenings should have gone to press");
    assert.ok(digest.headlines.every((entry) => entry.day >= digest.firstDay));
    assert.ok(digest.moments.length <= 7);
    assert.ok(digest.quotes.length <= 3);
    assert.ok(digest.totals.trades > 0);
    for (const moment of digest.moments) assert.ok(moment.tick >= 37 && moment.tick <= 60);
    assert.deepEqual(JSON.parse(JSON.stringify(digest)), digest);
  });
});
