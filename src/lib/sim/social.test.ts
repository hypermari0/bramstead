import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { SOCIAL_MIGRATION } from "../db/migrate";
import { agentRow, tickPayload, toAgent, worldRow } from "../db/rows";
import { applyDecision, checkInvariants, endTick, findAgent, TickLog } from "./engine";
import { createLlmDecider, describeTemperament, situation, systemPrompt } from "./llm";
import { answerMatters } from "./mock";
import { createInitialState } from "./seed";
import { runMockTick, runTick } from "./simulate";
import {
  applyIntention,
  coolToward,
  normalizeSocial,
  parseAnswer,
  parseIntention,
  parseProposal,
  regardAnchor,
  remember,
  SOCIAL,
} from "./social";
import type { Agent, Decision, TownState } from "./types";

/** Two colliers at the pit, with known purses and stores, and nothing open between anyone. */
function town() {
  const state = createInitialState();
  const nathaniel = findAgent(state, "nathaniel-birch")!;
  const josiah = findAgent(state, "josiah-thackeray")!;
  const eliza = findAgent(state, "eliza-marlowe")!;
  nathaniel.inventory = { coal: 10, iron: 0, cotton: 0, beer: 2 };
  josiah.inventory = { coal: 0, iron: 0, cotton: 0, beer: 2 };
  nathaniel.pounds = 20;
  josiah.pounds = 50;
  nathaniel.relationships = {};
  josiah.relationships = {};
  return { state, nathaniel, josiah, eliza };
}

/** Plays one decision as if on the next tick. */
function turn(state: TownState, agentId: string, decision: Partial<Parameters<typeof applyDecision>[2]>, tick = state.tick + 1) {
  const log = new TickLog(tick);
  const outcome = applyDecision(state, agentId, { action: { type: "rest" }, ...decision }, log);
  return { outcome, log };
}

/** The outcome recorded for the matter a turn dealt with. */
const outcomeOf = (log: TickLog) => log.events.find((event) => event.data.matterId)?.data.outcome;

const coalOffer = (to: string, unitPrice = 1.5, quantity = 4) => ({
  kind: "offer",
  toAgentId: to,
  side: "sell",
  resource: "coal",
  quantity,
  unitPrice,
});

describe("social memory", () => {
  test("keeps at most the limit, letting the faintest notes go first", () => {
    const { nathaniel, josiah } = town();
    remember(nathaniel, 1, { agentId: josiah.id, kind: "offence", summary: "Cheated me on the weights.", weight: -20 });
    for (let i = 0; i < SOCIAL.memoryLimit + 6; i++) {
      remember(nathaniel, 2 + i, { agentId: josiah.id, kind: "rumour", summary: `Idle talk ${i}.`, weight: i % 2 === 0 ? 1 : 0 });
    }
    assert.equal(nathaniel.memories.length, SOCIAL.memoryLimit);
    assert.ok(nathaniel.memories.some((m) => m.weight === -20), "the strong grievance outlasts idle talk");
    assert.ok(nathaniel.memories.every((m) => m.weight !== 0), "weightless notes went first");
  });

  test("cleans its text, caps its weight, ignores notes about oneself, and replaces a matter's note", () => {
    const { nathaniel, josiah } = town();
    const note = remember(nathaniel, 5, { agentId: josiah.id, kind: "favour", summary: "  Lent me\n a cart. ".repeat(40), weight: 500 });
    assert.ok(note && note.summary.length <= SOCIAL.summaryLength && !note.summary.includes("\n"));
    assert.equal(note?.weight, SOCIAL.memoryWeight);
    assert.equal(note?.day, 2);
    assert.equal(remember(nathaniel, 5, { agentId: nathaniel.id, kind: "favour", summary: "Me.", weight: 3 }), null);
    remember(nathaniel, 6, { agentId: josiah.id, kind: "promise", summary: "Promised coal.", weight: 3, matterId: "m1" });
    remember(nathaniel, 9, { agentId: josiah.id, kind: "offence", summary: "Broke it.", weight: -12, matterId: "m1" });
    assert.deepEqual(nathaniel.memories.filter((m) => m.matterId === "m1").map((m) => m.kind), ["offence"]);
  });

  test("is saved with the agent and read back, and old rows without it still load", () => {
    const { state, nathaniel, josiah } = town();
    remember(nathaniel, 3, { agentId: josiah.id, kind: "rumour", summary: "Josiah waters his beer.", weight: -6, fromId: "eliza-marlowe" });
    nathaniel.intention = { goal: "Buy my own pony and cart", setTick: 2, updatedTick: 3 };
    const row = JSON.parse(JSON.stringify(agentRow(nathaniel)));
    assert.deepEqual(toAgent(row).memories, nathaniel.memories);
    assert.deepEqual(toAgent(row).intention, nathaniel.intention);

    delete row.memories;
    delete row.intention;
    assert.deepEqual(toAgent(row).memories, []);
    assert.equal(toAgent(row).intention, null);
    assert.deepEqual(toAgent({ ...row, memories: [{ junk: true }, 4], intention: "not an object" }).memories, []);

    const result = runMockTick(state);
    const payload = tickPayload(result, "mock") as { world: Record<string, unknown>; agents: Record<string, unknown>[] };
    assert.ok(Array.isArray(payload.world.matters));
    assert.ok(payload.agents.every((agent) => Array.isArray(agent.memories) && "intention" in agent));
    assert.deepEqual(worldRow(createInitialState(), "mock").matters, []);
  });

  test("a town saved before these fields existed is filled in", () => {
    const old = JSON.parse(JSON.stringify(createInitialState())) as { matters?: unknown; agents: Partial<Agent>[] };
    delete old.matters;
    for (const agent of old.agents) {
      delete agent.memories;
      delete agent.intention;
    }
    const state = normalizeSocial(old as unknown as TownState);
    assert.deepEqual(state.matters, []);
    assert.ok(state.agents.every((agent) => Array.isArray(agent.memories) && agent.intention === null));
    // And a tick can be played from it directly.
    assert.deepEqual(checkInvariants(runMockTick(old as unknown as TownState).state), []);
  });

  test("the migration file holds exactly the statements the worker runs", () => {
    const file = readFileSync("db/migrations/002_social_memory.sql", "utf8");
    for (const statement of SOCIAL_MIGRATION) assert.ok(file.includes(`${statement};`), statement.slice(0, 60));
    assert.ok(SOCIAL_MIGRATION.every((statement) => !/\bdrop\b|\btruncate\b|\bdelete\b/i.test(statement)));
    assert.ok(SOCIAL_MIGRATION.filter((s) => s.startsWith("alter table")).every((s) => s.includes("if not exists")));
  });

  test("hostile words and gossip leave lasting notes", () => {
    const { state, nathaniel, josiah, eliza } = town();
    turn(state, nathaniel.id, { speech: { withAgentId: josiah.id, message: "You are a thief.", tone: "hostile" } });
    assert.equal(josiah.memories.at(-1)?.kind, "offence");
    assert.equal(josiah.memories.at(-1)?.agentId, nathaniel.id);
    turn(state, nathaniel.id, {
      speech: { withAgentId: josiah.id, message: "Eliza sells short weight.", tone: "hostile", aboutAgentId: eliza.id },
    });
    const rumour = josiah.memories.at(-1)!;
    assert.deepEqual([rumour.kind, rumour.agentId, rumour.fromId], ["rumour", eliza.id, nathaniel.id]);
    assert.ok(rumour.weight < 0);
  });
});

describe("opinion cooling", () => {
  const evening = (state: TownState, day: number) => endTick(state, new TickLog(day * 4));

  test("regard with nothing remembered cools toward nought, as before", () => {
    const { state, nathaniel, josiah } = town();
    nathaniel.relationships[josiah.id] = 20;
    josiah.relationships[nathaniel.id] = -20;
    evening(state, 1);
    assert.equal(nathaniel.relationships[josiah.id], 19);
    assert.equal(josiah.relationships[nathaniel.id], -19);
  });

  test("a remembered grievance holds regard where the memory puts it", () => {
    const { state, nathaniel, josiah } = town();
    remember(josiah, 4, { agentId: nathaniel.id, kind: "offence", summary: "Broke his promise.", weight: -12 });
    assert.equal(regardAnchor(josiah, nathaniel.id), -24);
    josiah.relationships[nathaniel.id] = -24;
    for (let day = 1; day <= 5; day++) evening(state, day);
    assert.equal(josiah.relationships[nathaniel.id], -24, "it does not drift back to nought");

    // Warmer than the memory allows, it cools only as far as the grievance.
    josiah.relationships[nathaniel.id] = -22;
    for (let day = 6; day <= 8; day++) evening(state, day);
    assert.equal(josiah.relationships[nathaniel.id], -24);
  });

  test("a remembered favour keeps a friendship warm, until the memory fades", () => {
    const { state, nathaniel, josiah } = town();
    remember(nathaniel, 4, { agentId: josiah.id, kind: "favour", summary: "Kept his word.", weight: 8 });
    nathaniel.relationships[josiah.id] = 20;
    for (let day = 1; day <= 9; day++) evening(state, day);
    assert.equal(nathaniel.relationships[josiah.id], 16);
    evening(state, 1 + SOCIAL.memoryDays);
    assert.equal(nathaniel.memories.length, 0, "old notes are forgotten");
    assert.equal(nathaniel.relationships[josiah.id], 15, "then regard cools toward nought again");
  });

  test("the cooling step never overshoots its anchor", () => {
    assert.equal(coolToward(5, 0), 4);
    assert.equal(coolToward(-5, 0), -4);
    assert.equal(coolToward(0, 0), 0);
    assert.equal(coolToward(-30, -24), -29);
    assert.equal(coolToward(-10, -24), -11);
    assert.equal(coolToward(10, 10), 10);
  });
});

describe("intentions", () => {
  test("are read defensively", () => {
    assert.deepEqual(parseIntention("Pay off the bank by Friday"), { kind: "set", goal: "Pay off the bank by Friday" });
    assert.deepEqual(parseIntention({ goal: " Win\u0000 back\n Abigail's custom ", status: "set" }), { kind: "set", goal: "Win back Abigail's custom" });
    assert.deepEqual(parseIntention({ status: "done" }), { kind: "done" });
    assert.deepEqual(parseIntention({ status: "Abandon" }), { kind: "drop" });
    assert.equal(parseIntention({ goal: "ok" }), null);
    assert.equal(parseIntention({ goal: "Rule the town", status: "seize" }), null);
    assert.equal(parseIntention(42), null);
    assert.equal(parseIntention(["Pay off the bank"]), null);
    assert.equal((parseIntention("x".repeat(1000)) as { goal: string }).goal.length, SOCIAL.goalLength);
  });

  test("are set, revised, finished and dropped by the agent alone", () => {
    const { nathaniel } = town();
    assert.equal(applyIntention(nathaniel, { kind: "done" }, 1).outcome, "none");
    assert.equal(applyIntention(nathaniel, { kind: "set", goal: "Save twenty pounds for a cart" }, 2).outcome, "set");
    assert.equal(applyIntention(nathaniel, { kind: "set", goal: "Save twenty pounds for a cart" }, 3).outcome, "unchanged");
    assert.deepEqual(nathaniel.intention, { goal: "Save twenty pounds for a cart", setTick: 2, updatedTick: 3 });
    applyIntention(nathaniel, { kind: "set", goal: "Save thirty pounds for a cart and pony" }, 5);
    assert.equal(nathaniel.intention?.setTick, 2, "a rewording keeps its start");
    applyIntention(nathaniel, { kind: "set", goal: "Get even with Josiah" }, 6);
    assert.equal(nathaniel.intention?.setTick, 6, "a new purpose starts afresh");
    assert.deepEqual(applyIntention(nathaniel, { kind: "done" }, 7), { outcome: "done", goal: "Get even with Josiah" });
    assert.equal(nathaniel.intention, null);
  });

  test("come through the turn's optional field and never touch the action", () => {
    const { state, nathaniel } = town();
    const { outcome } = turn(state, nathaniel.id, { action: { type: "produce" }, intention: { goal: "Raise more coal than Josiah this week" } });
    assert.ok(outcome.action.ok);
    assert.deepEqual(outcome.intention, { ok: true, value: "set" });
    assert.equal(nathaniel.intention?.goal, "Raise more coal than Josiah this week");
    const junk = turn(state, nathaniel.id, { intention: { goal: 7 } });
    assert.equal(junk.outcome.intention?.ok, false);
    assert.equal(nathaniel.intention?.goal, "Raise more coal than Josiah this week");
    assert.equal(turn(state, nathaniel.id, {}).outcome.intention, null);
    turn(state, nathaniel.id, { intention: { status: "done" } });
    assert.equal(nathaniel.intention, null);
  });
});

describe("open matters", () => {
  test("proposals and answers are read defensively", () => {
    assert.equal(parseProposal(null).ok, false);
    assert.equal(parseProposal({ ...coalOffer("josiah-thackeray"), quantity: 1.5 }).ok, false);
    assert.equal(parseProposal({ ...coalOffer("josiah-thackeray"), resource: "gold" }).ok, false);
    assert.equal(parseProposal({ ...coalOffer("josiah-thackeray"), unitPrice: 0 }).ok, false, "an offer needs a price");
    assert.equal(parseProposal({ ...coalOffer("josiah-thackeray"), unitPrice: Number.NaN }).ok, false);
    const gift = parseProposal({ kind: "promise", toAgentId: "josiah-thackeray", side: "buy", resource: "coal", quantity: 2, unitPrice: 0 });
    assert.ok(gift.ok && gift.value.side === "sell" && gift.value.unitPrice === 0, "a promise is always to hand goods over");
    assert.equal(parseProposal({ kind: "bribe", toAgentId: "josiah-thackeray", resource: "coal", quantity: 1, unitPrice: 1 }).ok, false);

    assert.deepEqual(parseAnswer({ matterId: "m1-0", reply: "Accept" }), { ok: true, value: { matterId: "m1-0", reply: "accept", unitPrice: null } });
    assert.deepEqual(parseAnswer({ matterId: "m1-0", reply: "decline" }), { ok: true, value: { matterId: "m1-0", reply: "refuse", unitPrice: null } });
    assert.equal(parseAnswer({ matterId: "m1-0", reply: "counter" }).ok, false, "a counter needs a price");
    assert.equal(parseAnswer({ matterId: "m1-0", reply: "steal" }).ok, false);
    assert.equal(parseAnswer({ reply: "accept" }).ok, false);
  });

  test("an offer is opened, shown to its recipient, and accepted later", () => {
    const { state, nathaniel, josiah } = town();
    const opened = turn(state, nathaniel.id, { proposal: coalOffer(josiah.id) }, 1);
    assert.ok(opened.outcome.proposal?.ok);
    const matter = state.matters[0]!;
    assert.deepEqual([matter.fromId, matter.toId, matter.expiresTick, matter.round], [nathaniel.id, josiah.id, 1 + SOCIAL.offerTicks, 0]);
    assert.equal(opened.log.events.at(-1)?.type, "matter");
    assert.equal(opened.log.events.at(-1)?.data.outcome, "opened");

    // Josiah answers two ticks later, from wherever he is.
    josiah.locationId = "tavern";
    const before = { coal: josiah.inventory.coal, pounds: josiah.pounds, sellerPounds: nathaniel.pounds };
    const { outcome, log } = turn(state, josiah.id, { answer: { matterId: matter.id, reply: "accept" } }, 3);
    assert.deepEqual(outcome.answer, { ok: true, value: "accepted" });
    assert.equal(state.matters.length, 0);
    assert.equal(josiah.inventory.coal, before.coal + 4);
    assert.equal(josiah.pounds, before.pounds - 6);
    assert.equal(nathaniel.pounds, before.sellerPounds + 6);
    const deal = log.events.find((e) => e.type === "deal")!;
    assert.equal(deal.data.accepted, true);
    assert.equal(deal.data.outcome, "accepted");
    assert.ok((josiah.relationships[nathaniel.id] ?? 0) > 0 && (nathaniel.relationships[josiah.id] ?? 0) > 0);
    assert.ok(nathaniel.memories.some((m) => m.kind === "favour" && m.agentId === josiah.id));
    assert.deepEqual(checkInvariants(state), []);
  });

  test("a counter-offer sends the matter back, and haggling has a limit", () => {
    const { state, nathaniel, josiah } = town();
    turn(state, nathaniel.id, { proposal: coalOffer(josiah.id, 2) }, 1);
    const first = state.matters[0]!;
    const countered = turn(state, josiah.id, { answer: { matterId: first.id, reply: "counter", unitPrice: 1.6 } }, 2);
    assert.deepEqual(countered.outcome.answer, { ok: true, value: "countered" });
    assert.equal(outcomeOf(countered.log), "countered");
    const second = state.matters[0]!;
    assert.deepEqual(
      [state.matters.length, second.fromId, second.toId, second.side, second.unitPrice, second.round],
      [1, josiah.id, nathaniel.id, "buy", 1.6, 1],
    );
    // Nathaniel cannot answer his own matter as if it were put to him.
    assert.equal(turn(state, nathaniel.id, { answer: { matterId: first.id, reply: "accept" } }, 3).outcome.answer?.ok, false);

    turn(state, nathaniel.id, { answer: { matterId: second.id, reply: "counter", unitPrice: 1.8 } }, 3);
    const third = state.matters[0]!;
    assert.equal(third.round, SOCIAL.maxRounds);
    const fourth = turn(state, josiah.id, { answer: { matterId: third.id, reply: "counter", unitPrice: 1.7 } }, 4);
    assert.equal(fourth.outcome.answer?.ok, false, "take it or leave it");
    assert.equal(state.matters.length, 1);
  });

  test("a refused offer is closed and remembered by the one refused", () => {
    const { state, nathaniel, josiah } = town();
    turn(state, nathaniel.id, { proposal: coalOffer(josiah.id) }, 1);
    const { outcome, log } = turn(state, josiah.id, { answer: { matterId: state.matters[0]!.id, reply: "refuse" } }, 2);
    assert.deepEqual(outcome.answer, { ok: true, value: "refused" });
    assert.equal(state.matters.length, 0);
    assert.equal(outcomeOf(log), "refused");
    assert.ok(nathaniel.memories.some((m) => m.kind === "offence" && m.agentId === josiah.id));
    assert.ok((nathaniel.relationships[josiah.id] ?? 0) < 0);
  });

  test("an unanswered offer lapses when its day is out", () => {
    const { state, nathaniel, josiah } = town();
    turn(state, nathaniel.id, { proposal: coalOffer(josiah.id) }, 1);
    const { expiresTick } = state.matters[0]!;
    const early = new TickLog(expiresTick - 1);
    endTick(state, early);
    assert.equal(state.matters.length, 1, "still open the turn before");
    const log = new TickLog(expiresTick);
    endTick(state, log);
    assert.equal(state.matters.length, 0);
    const lapse = log.events.find((e) => e.type === "matter")!;
    assert.equal(lapse.data.outcome, "expired");
    assert.ok(nathaniel.memories.some((m) => m.kind === "offence" && /never answered/.test(m.summary)));
  });

  test("a kept promise is a favour long remembered", () => {
    const { state, nathaniel, josiah } = town();
    turn(state, nathaniel.id, { proposal: { kind: "promise", toAgentId: josiah.id, resource: "coal", quantity: 3, unitPrice: 0, note: "for the boiler" } }, 1);
    const promise = state.matters[0]!;
    assert.equal(promise.expiresTick, 1 + SOCIAL.promiseTicks);
    assert.ok(josiah.memories.some((m) => m.kind === "promise" && m.matterId === promise.id));
    assert.equal(turn(state, josiah.id, { answer: { matterId: promise.id, reply: "keep" } }, 2).outcome.answer?.ok, false, "only the promiser keeps it");

    const { outcome, log } = turn(state, nathaniel.id, { answer: { matterId: promise.id, reply: "keep" } }, 5);
    assert.deepEqual(outcome.answer, { ok: true, value: "kept" });
    assert.equal(josiah.inventory.coal, 3);
    assert.equal(nathaniel.inventory.coal, 7);
    assert.equal(outcomeOf(log), "kept");
    const notes = josiah.memories.filter((m) => m.matterId === promise.id);
    assert.deepEqual(notes.map((m) => m.kind), ["favour"], "the promise note became a favour");
    assert.ok(regardAnchor(josiah, nathaniel.id) > 0);
  });

  test("a promise with a price takes no money until the other accepts", () => {
    const { state, eliza } = town();
    const martha = findAgent(state, "martha-pellbrook")!;
    state.market.coal.price = 1.1;
    eliza.inventory.coal = 10;
    martha.inventory.coal = 0;
    eliza.pounds = 20;
    martha.pounds = 100;
    martha.relationships = {};
    martha.memories = [];

    turn(state, eliza.id, { proposal: { kind: "promise", toAgentId: martha.id, side: "sell", resource: "coal", quantity: 10, unitPrice: 5 } }, 1);
    const matter = state.matters[0]!;
    assert.equal(matter.kind, "offer", "it waits on her answer");
    assert.deepEqual(martha.memories, [], "and is no favour to remember");

    for (const reply of ["keep", "accept"]) {
      assert.equal(turn(state, eliza.id, { answer: { matterId: matter.id, reply } }, 2).outcome.answer?.ok, false, `${reply} is not Eliza's to say`);
    }
    assert.equal(martha.pounds, 100);
    assert.equal(eliza.pounds, 20);
    assert.equal(eliza.inventory.coal, 10);
    assert.equal(martha.relationships[eliza.id] ?? 0, 0);

    // Even a priced promise that reached the state some other way cannot be collected on.
    matter.kind = "promise";
    assert.ok(checkInvariants(state).some((problem) => /promise with a price/.test(problem)));
    assert.equal(turn(state, eliza.id, { answer: { matterId: matter.id, reply: "keep" } }, 2).outcome.answer?.ok, false);
    assert.equal(martha.pounds, 100);
    assert.equal(martha.relationships[eliza.id] ?? 0, 0);

    // One saved by an older version is read back as an offer, which Martha may take if she likes.
    normalizeSocial(state);
    assert.equal(state.matters[0]!.kind, "offer");
    assert.ok(turn(state, martha.id, { answer: { matterId: matter.id, reply: "accept" } }, 3).outcome.answer?.ok);
    assert.equal(martha.pounds, 50);
    assert.equal(eliza.pounds, 70);
    assert.equal(martha.inventory.coal, 10);
  });

  test("an unkept promise is broken when its time runs out, and so is one withdrawn", () => {
    const { state, nathaniel, josiah } = town();
    turn(state, nathaniel.id, { proposal: { kind: "promise", toAgentId: josiah.id, resource: "coal", quantity: 3, unitPrice: 0 } }, 1);
    const promise = state.matters[0]!;
    const log = new TickLog(promise.expiresTick);
    endTick(state, log);
    assert.equal(state.matters.length, 0);
    assert.equal(log.events.find((e) => e.type === "matter")?.data.outcome, "broken");
    assert.deepEqual(josiah.memories.filter((m) => m.matterId === promise.id).map((m) => m.kind), ["offence"]);
    assert.ok((josiah.relationships[nathaniel.id] ?? 0) <= -10);

    turn(state, nathaniel.id, { proposal: { kind: "promise", toAgentId: josiah.id, resource: "coal", quantity: 1, unitPrice: 0 } }, 20);
    const withdrawn = turn(state, nathaniel.id, { answer: { matterId: state.matters[0]!.id, reply: "withdraw" } }, 21);
    assert.deepEqual(withdrawn.outcome.answer, { ok: true, value: "broken" });
  });

  test("an offer that can no longer be honoured counts as broken word, but a buyer short of money only fails", () => {
    const { state, nathaniel, josiah } = town();
    turn(state, nathaniel.id, { proposal: coalOffer(josiah.id) }, 1);
    const offer = state.matters[0]!;
    josiah.pounds = 1;
    assert.equal(turn(state, josiah.id, { answer: { matterId: offer.id, reply: "accept" } }, 2).outcome.answer?.ok, false);
    assert.equal(state.matters.length, 1, "still open for when he has the money");

    josiah.pounds = 50;
    nathaniel.inventory.coal = 1;
    const { outcome, log } = turn(state, josiah.id, { answer: { matterId: offer.id, reply: "accept" } }, 3);
    assert.deepEqual(outcome.answer, { ok: true, value: "broken" });
    assert.equal(outcomeOf(log), "broken");
    assert.ok(josiah.memories.some((m) => m.kind === "offence" && m.agentId === nathaniel.id));
    assert.equal(josiah.inventory.coal, 0);
  });

  test("proposals are checked: no strangers, no empty promises of goods one lacks, no flood of offers", () => {
    const { state, nathaniel, josiah } = town();
    assert.equal(turn(state, nathaniel.id, { proposal: coalOffer(nathaniel.id) }).outcome.proposal?.ok, false);
    assert.equal(turn(state, nathaniel.id, { proposal: coalOffer("mr-nobody") }).outcome.proposal?.ok, false);
    assert.equal(turn(state, nathaniel.id, { proposal: coalOffer(josiah.id, 1.5, 11) }).outcome.proposal?.ok, false, "he has only 10 coal");
    assert.equal(turn(state, nathaniel.id, { proposal: coalOffer(josiah.id, 400) }).outcome.proposal?.ok, false, "beyond all reason");
    assert.ok(turn(state, nathaniel.id, { proposal: coalOffer(josiah.id) }).outcome.proposal?.ok);
    assert.equal(turn(state, nathaniel.id, { proposal: coalOffer(josiah.id) }).outcome.proposal?.ok, false, "one matter per pair");
    const others = state.agents.filter((a) => a.id !== nathaniel.id && a.id !== josiah.id);
    for (const other of others) turn(state, nathaniel.id, { proposal: coalOffer(other.id, 1.5, 1) });
    assert.equal(state.matters.filter((m) => m.fromId === nathaniel.id).length, SOCIAL.maxOpenPerProposer);
    nathaniel.status = "bankrupt";
    assert.equal(turn(state, nathaniel.id, { proposal: { kind: "promise", toAgentId: josiah.id, resource: "coal", quantity: 1, unitPrice: 0 } }).outcome.proposal?.ok, false);
  });

  test("a fair face-to-face offer that falls short stays open instead of being refused", () => {
    const { state, nathaniel, josiah } = town();
    const listed = state.market.coal.price;
    const { outcome, log } = turn(state, nathaniel.id, {
      action: { type: "negotiate", withAgentId: josiah.id, side: "sell", resource: "coal", quantity: 4, unitPrice: Math.round(listed * 1.3 * 20) / 20 },
    });
    assert.ok(outcome.action.ok);
    const deal = log.events[0]!;
    assert.equal(deal.type, "deal");
    assert.equal(deal.data.accepted, false);
    assert.equal(deal.data.pending, true);
    assert.equal(state.matters[0]?.id, deal.data.matterId);
    assert.equal(state.matters[0]?.toId, josiah.id);

    // An insulting offer is still thrown back at once, and remembered.
    const { state: s2, nathaniel: n2, josiah: j2 } = town();
    const insult = turn(s2, n2.id, { action: { type: "negotiate", withAgentId: j2.id, side: "sell", resource: "coal", quantity: 4, unitPrice: listed * 3 } });
    assert.equal(insult.log.events[0]?.data.pending, undefined);
    assert.equal(s2.matters.length, 0);
    assert.ok(j2.memories.some((m) => m.kind === "offence"));
  });

  test("the scripted policy answers what is put to it", () => {
    const { state, nathaniel, josiah } = town();
    turn(state, nathaniel.id, { proposal: coalOffer(josiah.id, state.market.coal.price * 0.8) }, 1);
    assert.deepEqual(answerMatters(state, josiah), { matterId: state.matters[0]!.id, reply: "accept" });
    state.matters = [];
    turn(state, nathaniel.id, { proposal: { kind: "promise", toAgentId: josiah.id, resource: "coal", quantity: 2, unitPrice: 0 } }, 1);
    assert.equal(answerMatters(state, nathaniel)?.reply, "keep");
  });

  test("the mock town opens and closes matters over a month without breaking a rule", () => {
    let state = createInitialState();
    const outcomes = new Set<unknown>();
    for (let i = 0; i < 120; i++) {
      const result = runMockTick(state);
      for (const event of result.events) if (event.data.matterId) outcomes.add(event.data.outcome ?? (event.data.pending ? "opened" : null));
      state = result.state;
      assert.deepEqual(checkInvariants(state), []);
    }
    assert.ok(outcomes.has("opened"));
    assert.ok([...outcomes].some((o) => o === "accepted" || o === "countered" || o === "refused"));
    assert.ok(state.agents.some((agent) => agent.memories.length > 0));
  });
});

describe("prompts", () => {
  test("the system prompt describes temperament and how to speak with purpose", () => {
    const state = createInitialState();
    const prompt = systemPrompt(state, "silas-crowther");
    const silas = findAgent(state, "silas-crowther")!;
    assert.ok(prompt.includes(describeTemperament(silas.traits)));
    assert.match(describeTemperament({ sociability: 0.9, temper: 0.9 }), /love company.*quick to anger/);
    assert.match(describeTemperament({ sociability: 0.1, temper: 0.1 }), /keep to yourself.*slow to anger/);
    assert.match(prompt, /Never narrate your own business/);
    assert.match(prompt, /Off to the mill/);
    assert.match(prompt, /answer that person first/);
    assert.match(prompt, /ask for something, answer a question, make or counter an offer, promise, warn or threaten/);
    assert.match(prompt, /set "aboutAgentId" to that person/);
    assert.match(prompt, /"matterId":"<id>","reply":"accept"\|"refuse"\|"counter"\|"keep"\|"withdraw"/);
    assert.match(prompt, /"kind":"offer"\|"promise"/);
    assert.match(prompt, /a promise with a price is treated as an offer, and nobody pays until they accept/);
    assert.match(prompt, /"goal":"<what you mean to bring about>","status":"set"\|"done"\|"drop"/);
  });

  test("the situation carries thoughts, memories, purpose, open matters and what was just said", () => {
    const { state, nathaniel, josiah, eliza } = town();
    nathaniel.thoughts = [1, 2, 3, 4, 5].map((n) => ({ tick: n, text: `Thought number ${n}.` }));
    remember(nathaniel, 3, { agentId: eliza.id, kind: "rumour", summary: "Hannah said Eliza cheats at cards.", weight: -6, fromId: "hannah-winterbourne" });
    nathaniel.intention = { goal: "Buy a share in the new shaft", setTick: 1, updatedTick: 4 };
    turn(state, josiah.id, { proposal: { kind: "offer", toAgentId: nathaniel.id, side: "buy", resource: "coal", quantity: 5, unitPrice: 1.2 } }, 1);
    turn(state, nathaniel.id, { proposal: { kind: "promise", toAgentId: josiah.id, resource: "coal", quantity: 2, unitPrice: 0 } }, 1);
    state.conversations = [
      { id: "1-c0", tick: 1, day: 1, locationId: "colliery", speakerId: josiah.id, listenerId: nathaniel.id, aboutId: null, tone: "hostile", message: "Where is my coal?" },
    ];

    const text = situation(state, nathaniel.id);
    assert.ok(!text.includes("Thought number 1."), "only the last four thoughts");
    for (const n of [2, 3, 4, 5]) assert.ok(text.includes(`Thought number ${n}.`));
    assert.match(text, /What you remember of people:\n- day 1, rumour, about Eliza Marlowe \("eliza-marlowe"\): Hannah said Eliza cheats at cards\./);
    assert.match(text, /Your purpose \(.*your own choice\): "Buy a share in the new shaft"/);
    const offer = state.matters.find((m) => m.fromId === josiah.id)!;
    const promise = state.matters.find((m) => m.fromId === nathaniel.id)!;
    assert.ok(text.includes(`[${offer.id}] Josiah Thackeray offers to buy 5 tons of coal for £6 from you (1.20 pounds each)`));
    assert.ok(text.includes("You may accept, refuse or counter."));
    assert.ok(text.includes(`[${promise.id}] You promised Josiah Thackeray 2 tons of coal as a gift.`));
    assert.match(text, /Just said to you here:\n- Josiah Thackeray \("josiah-thackeray"\), just now: "Where is my coal\?"\nIf you speak, answer them directly\./);

    nathaniel.intention = null;
    assert.match(situation(state, nathaniel.id), /Your purpose: none set/);
  });

  test("the model's optional fields reach the engine, with no extra calls", async () => {
    const { createServer } = await import("node:http");
    let calls = 0;
    const server = createServer((request, response) => {
      request.resume();
      request.on("end", () => {
        calls += 1;
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    thought: "I shall make my own way.",
                    action: { type: "rest" },
                    intention: { goal: "Clear my debts before the quarter day", status: "set" },
                    proposal: { kind: "promise", toAgentId: "hannah-winterbourne", resource: "beer", quantity: 1, unitPrice: 0 },
                    answer: { matterId: "m0-0", reply: "accept" },
                  }),
                },
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const { port } = server.address() as { port: number };
      const llm = createLlmDecider({ baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: null, model: "test", reasoningEffort: null, timeoutMs: 5000 });
      const result = await runTick(createInitialState(), llm.decide);
      assert.equal(calls, 10, "one call per agent, as before");
      assert.equal(result.sources.llm, 10);
      const set = result.state.agents.filter((agent) => agent.intention?.goal === "Clear my debts before the quarter day");
      assert.equal(set.length, 10);
      assert.ok(result.state.matters.some((m) => m.kind === "promise" && m.toId === "hannah-winterbourne"));
      assert.deepEqual(checkInvariants(result.state), []);
    } finally {
      server.close();
    }
  });

  test("later speakers in a tick hear what was said earlier in it", async () => {
    const heard: number[] = [];
    const decide = (state: TownState, agentId: string): Decision => {
      heard.push(state.conversations.filter((c) => c.tick === state.tick + 1).length);
      const agent = findAgent(state, agentId)!;
      const other = state.agents.find((o) => o.id !== agentId && o.locationId === agent.locationId);
      return {
        thought: "",
        action: { type: "rest" },
        speech: other ? { withAgentId: other.id, message: "Did you hear the news?", tone: "neutral" } : null,
        source: "mock",
      };
    };
    const result = await runTick(createInitialState(), decide);
    assert.equal(heard[0], 0);
    assert.ok(heard.at(-1)! > 0, "the last to act heard earlier remarks");
    assert.equal(result.state.conversations.filter((c) => c.tick === 1).length, result.conversations.length, "nothing is recorded twice");
  });
});
