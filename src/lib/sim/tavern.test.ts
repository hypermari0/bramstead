import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { applyAction, applyDecision, beginTick, findAgent, parseSpeech, resolvePerson, TickLog } from "./engine";
import { situation, systemPrompt } from "./llm";
import { createInitialState } from "./seed";
import { runMockTick, simulateMock } from "./simulate";
import { remember } from "./social";
import { gossipHooks, grievances, TAVERN, townTopics } from "./tavern";
import type { TownEvent, TownState } from "./types";

const SILAS = "silas-crowther";
const MARTHA = "martha-pellbrook";
const TOBIAS = "tobias-grindley";
const ELIZA = "eliza-marlowe";
const REUBEN = "reuben-hartshorne";

/** The taproom on the night of day 2, with everyone in it and nobody rich, indebted or at odds. */
function taproom(): { state: TownState; log: TickLog } {
  const state = createInitialState();
  state.tick = 7;
  for (const agent of state.agents) {
    Object.assign(agent, { pounds: 30, debt: 0, relationships: {}, inventory: { coal: 1, iron: 1, cotton: 1, beer: 1 } });
  }
  const log = new TickLog(8);
  beginTick(state, log);
  return { state, log };
}

const event = (type: TownEvent["type"], agentId: string, targetId: string | null, data: TownEvent["data"]): TownEvent => ({
  id: `6-${agentId}-${targetId}`, tick: 6, seq: 0, day: 2, type, agentId, targetId, locationId: null, summary: "", data,
});

const about = (state: TownState, listener: string, subject: string) =>
  gossipHooks(state, findAgent(state, listener)!).filter((h) => h.aboutId === subject).map((h) => h.text).join(" ");

describe("naming the person spoken of", () => {
  test("an id, a full name, a first name or a surname with a title all find the person", () => {
    const { state } = taproom();
    for (const name of [SILAS, "Silas Crowther", " silas ", "Mr. Crowther", "Crowther", "Silas Crowther, the ironmaster"]) {
      assert.equal(resolvePerson(state, name), SILAS, name);
    }
    for (const name of ["", "null", "Mr", "somebody", "Silas Crowther and Martha Pellbrook"]) {
      assert.equal(resolvePerson(state, name), null, name);
    }
    findAgent(state, REUBEN)!.name = "Reuben Crowther";
    assert.equal(resolvePerson(state, "Crowther"), null, "a shared surname names nobody");
  });

  test("gossip by name, in speech or as an action, is recorded about the right person", () => {
    const { state, log } = taproom();
    const remark = { withAgentId: "Tobias", aboutAgentId: "Mr Crowther", tone: "Hostile", message: "He has not paid a carter since Easter." };
    assert.ok(applyDecision(state, MARTHA, { action: { type: "rest" }, speech: parseSpeech(remark).ok ? remark : null }, log).speech?.ok);
    assert.ok(applyAction(state, ELIZA, { type: "converse", ...remark }, log).ok);
    for (const said of log.conversations) {
      assert.deepEqual([said.listenerId, said.aboutId, said.tone], [TOBIAS, SILAS, "hostile"]);
    }
    assert.equal(log.conversations.length, 2);
    assert.equal(log.events.filter((e) => e.type === "rumour" && e.data.aboutId === SILAS).length, 2);
    assert.ok(findAgent(state, TOBIAS)!.relationships[SILAS]! < 0, "the listener thinks the worse of him");
  });

  test("a subject who is unknown, the listener or the speaker is dropped, and the words still said", () => {
    for (const subject of ["nobody-at-all", "Tobias Grindley", MARTHA]) {
      const { state, log } = taproom();
      const remark = { withAgentId: TOBIAS, aboutAgentId: subject, tone: "neutral", message: "Well, well." };
      assert.ok(applyDecision(state, MARTHA, { action: { type: "rest" }, speech: remark }, log).speech?.ok, subject);
      assert.ok(applyAction(state, MARTHA, { type: "converse", ...remark }, log).ok, subject);
      assert.deepEqual(log.conversations.map((c) => c.aboutId), [null, null]);
    }
  });
});

describe("the talk of the town", () => {
  test("refusals, ignored offers, debts, margins, grasping prices and new alliances are told of the right person", () => {
    const { state } = taproom();
    const coal = state.market.coal.price;
    const deal = (side: string, total: number) => ({ accepted: true, side, resource: "cotton", quantity: 2, total });
    findAgent(state, "edmund-fairleigh")!.debt = 100;
    const cases: [() => void, subject: string, RegExp][] = [
      [() => state.events.push(event("matter", SILAS, MARTHA, { outcome: "refused" })), SILAS, /Silas Crowther turned down Martha Pellbrook's offer/],
      [() => state.events.push(event("matter", SILAS, MARTHA, { outcome: "expired" })), MARTHA, /Martha Pellbrook let Silas Crowther's offer lapse/],
      [() => state.events.push(event("matter", SILAS, MARTHA, { outcome: "opened", side: "sell", resource: "coal", quantity: 4, total: coal * 8 })), SILAS, /asked .* for 4 tons of coal, well over the listed price/],
      // Martha offered to buy, and Silas answered with a price of his own.
      [() => state.events.push(event("matter", SILAS, MARTHA, { outcome: "countered", side: "buy", resource: "coal", quantity: 4, total: coal * 4, counterTotal: coal * 8 })), SILAS, /asked .* well over/],
      [() => state.events.push(event("deal", ELIZA, MARTHA, deal("buy", 8)), event("deal", SILAS, ELIZA, deal("buy", 12))), ELIZA, /Eliza Marlowe has been buying cotton at about £4 and selling it at about £6/],
      [() => state.bonds.push({ a: MARTHA, b: SILAS, kind: "alliance", sinceTick: 6 }), MARTHA, /thick as thieves/],
      [() => (findAgent(state, ELIZA)!.pounds = 400), ELIZA, /richest person in town/],
      [() => {}, "edmund-fairleigh", /owes the bank £100/],
    ];
    for (const [arrange, subject, expected] of cases) {
      state.events = [];
      state.bonds = [];
      arrange();
      assert.match(about(state, TOBIAS, subject), expected);
    }
  });

  test("a fair price, old news and one's own doings are not gossip", () => {
    const { state } = taproom();
    const fair = { outcome: "opened", side: "sell", resource: "coal", quantity: 4, total: state.market.coal.price * 4 };
    state.events = [
      event("matter", SILAS, MARTHA, fair),
      event("matter", SILAS, TOBIAS, { outcome: "refused" }),
      { ...event("matter", SILAS, MARTHA, { outcome: "refused" }), tick: 8 - TAVERN.recentTicks },
    ];
    assert.deepEqual(gossipHooks(state, findAgent(state, TOBIAS)!), []);
  });

  test("the list stays short, never dwells on one person, and is the same when asked twice", () => {
    const state = simulateMock(47);
    for (const agent of state.agents) {
      const hooks = gossipHooks(state, agent);
      assert.ok(hooks.length <= TAVERN.hooks);
      assert.ok(hooks.every((h) => h.aboutId !== agent.id));
      for (const h of hooks) assert.ok(hooks.filter((x) => x.aboutId === h.aboutId).length <= TAVERN.hooksPerPerson);
      assert.deepEqual(gossipHooks(state, agent), hooks);
      assert.equal(new Set(townTopics(state, agent)).size, 2);
    }
  });
});

describe("what rankles", () => {
  test("slights, grasping prices, dislike and riches are grievances, heaviest first", () => {
    const { state } = taproom();
    const martha = findAgent(state, MARTHA)!;
    assert.deepEqual(grievances(state, martha), [], "nobody has a quarrel without a cause");

    remember(martha, 6, { agentId: SILAS, kind: "offence", summary: "Silas Crowther turned down my offer of iron.", weight: -3 });
    martha.relationships[SILAS] = -20;
    state.events = [event("deal", TOBIAS, MARTHA, { accepted: false, side: "buy", resource: "cotton", quantity: 2, total: state.market.cotton.price })];
    findAgent(state, ELIZA)!.pounds = 400;
    const found = grievances(state, martha);
    assert.deepEqual(found.map((g) => g.againstId), [SILAS, TOBIAS, ELIZA]);
    assert.match(found[0]!.reasons.join(" "), /turned down my offer.*thought ill of them/);
    assert.match(found[1]!.reasons.join(" "), /offered a mere .* and said it to you/);

    martha.relationships[ELIZA] = 30;
    assert.ok(!grievances(state, martha).some((g) => g.againstId === ELIZA), "a friend's riches are not resented");
  });

  test("hard words to someone who gave offence are a confrontation; without cause, or in retort, they are not", () => {
    const { state, log } = taproom();
    const hostile = (withAgentId: string) => ({ action: { type: "converse", withAgentId, tone: "hostile", message: "You turned me away like a beggar." } });
    const confronted = () => log.events.filter((e) => e.type === "talk").at(-1)!.data.confront;

    applyDecision(state, REUBEN, hostile(TOBIAS), log);
    assert.equal(confronted(), false, "no cause");
    remember(findAgent(state, MARTHA)!, 6, { agentId: SILAS, kind: "offence", summary: "He turned me down.", weight: -3 });
    applyDecision(state, MARTHA, hostile(SILAS), log);
    assert.equal(confronted(), true, "an old offence");
    findAgent(state, SILAS)!.relationships[MARTHA] = 0;
    applyDecision(state, SILAS, hostile(MARTHA), log);
    assert.equal(confronted(), false, "a retort to tonight's words");
  });
});

describe("the night prompt", () => {
  test("at night the model is given gossip, grievances and town life; by day it is not", () => {
    const { state } = taproom();
    state.events.push(event("matter", SILAS, TOBIAS, { outcome: "refused" }));
    remember(findAgent(state, MARTHA)!, 6, { agentId: ELIZA, kind: "offence", summary: "Eliza Marlowe never answered my offer.", weight: -2 });
    const report = situation(state, MARTHA);
    assert.match(report, /The talk of the town.*\n(- .*\n)*- about "silas-crowther": Silas Crowther turned down Tobias/);
    assert.match(report, /What rankles with you:\n- Eliza Marlowe \("eliza-marlowe"\), here tonight: Eliza Marlowe never answered/);
    assert.match(report, /Matters besides trade that are on your mind:\n- .+\n- .+/);
    assert.doesNotMatch(report, /Routes from here/);
    assert.match(situation(state, REUBEN), /You have no quarrel with anyone tonight/);

    const night = systemPrompt(state, MARTHA);
    assert.match(night, /they need not be absent/);
    assert.match(night, /Quarrel only with cause/);
    assert.doesNotMatch(night, /Every remark must do something|Roads and canals/);

    state.tick = 8;
    assert.match(systemPrompt(state, MARTHA), /Every remark must do something/);
    assert.match(situation(state, MARTHA), /Routes from here/);
    assert.doesNotMatch(situation(state, MARTHA), /The talk of the town|What rankles/);
  });

  test("scripted nights hold gossip and quarrels, but not only quarrels", () => {
    let state = createInitialState();
    const talk = [];
    for (let i = 0; i < 80; i++) {
      const result = runMockTick(state);
      state = result.state;
      if (state.tick % 4 === 0) talk.push(...result.conversations);
    }
    const hostile = talk.filter((c) => c.tone === "hostile").length;
    assert.ok(talk.some((c) => c.aboutId !== null));
    assert.ok(hostile > 0 && hostile < talk.length / 2, `${hostile} of ${talk.length} hostile`);
  });
});
