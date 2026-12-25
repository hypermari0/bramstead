import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isFirstLight, isTavernNight } from "./calendar";
import { buildDigest, bestExchange, notableCount } from "./digest";
import { applyAction, applyDecision, beginTick, checkInvariants, endTick, findAgent, NIGHT_ACTIONS, TickLog } from "./engine";
import { composeGazette, consequences, editionText, freshPick } from "./gazette";
import { situation, systemPrompt } from "./llm";
import { quoteSell } from "./market";
import { decideMock } from "./mock";
import { createRng } from "./rng";
import { createInitialState } from "./seed";
import { runMockTick, simulateMock } from "./simulate";
import { RESOURCES, type Resource, type TownEvent, type TownState } from "./types";
import { isMerchant, practises, RULES, tradesOf } from "./world";

/** The town as it stands just before the night of day 1 (tick 4). */
function eveOfNight(): TownState {
  const state = createInitialState();
  state.tick = 3;
  return state;
}

/** Opens tick `state.tick + 1` and returns its log, as the tick runner does before anyone acts. */
function open(state: TownState): TickLog {
  const log = new TickLog(state.tick + 1);
  beginTick(state, log);
  return log;
}

describe("the night at the Red Lion", () => {
  test("only the last tick of each day is a tavern night, and the next is first light", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 8, 9].map(isTavernNight), [false, false, false, true, false, true, false]);
    assert.deepEqual([1, 4, 5, 9].map(isFirstLight), [false, false, true, true]);
  });

  test("at nightfall everyone with the energy for it is at the tavern, without spending their turn", () => {
    const state = eveOfNight();
    const silas = findAgent(state, "silas-crowther")!;
    silas.energy = RULES.nightOutEnergy - 1;
    const before = new Map(state.agents.map((agent) => [agent.id, agent.energy]));
    const log = open(state);

    for (const agent of state.agents) {
      if (agent.id === "silas-crowther") assert.equal(agent.locationId, "foundry", "too tired to go out");
      else assert.equal(agent.locationId, "tavern", agent.id);
      assert.equal(agent.energy, before.get(agent.id), "walking down costs no energy");
    }
    const gathered = log.events.filter((event) => event.type === "move" && event.data.night === true);
    assert.equal(gathered.length, 8, "Hannah was already there and Silas stayed abed");
    assert.ok(gathered.every((event) => event.locationId === "tavern" && typeof event.data.from === "string"));
    assert.deepEqual(checkInvariants(state), []);
  });

  test("at night nobody works, travels, trades at market or goes to the bank", () => {
    const state = eveOfNight();
    const hannah = findAgent(state, "hannah-winterbourne")!;
    hannah.inventory = { coal: 3, iron: 0, cotton: 3, beer: 4 };
    const log = new TickLog(4);
    const refused = [
      { type: "produce" },
      { type: "buy", resource: "beer", quantity: 1 },
      { type: "sell", resource: "beer", quantity: 1 },
      { type: "move", to: "wharf" },
      { type: "borrow", amount: 5 },
      { type: "repay", amount: 1 },
    ];
    for (const action of refused) {
      const result = applyAction(state, "hannah-winterbourne", action, log);
      assert.equal(result.ok, false, action.type);
    }
    assert.ok(log.events.every((event) => event.type === "refused"));
    assert.deepEqual([...NIGHT_ACTIONS].sort(), ["converse", "negotiate", "rest"]);

    // The same brew by day is lawful.
    state.tick = 0;
    assert.equal(applyAction(state, "hannah-winterbourne", { type: "produce" }, new TickLog(1)).ok, true);
  });

  test("talk, face-to-face bargains and a pint by the fire are open at night", () => {
    const state = eveOfNight();
    open(state);
    const log = new TickLog(4);
    const josiah = findAgent(state, "josiah-thackeray")!;
    const hannah = findAgent(state, "hannah-winterbourne")!;
    hannah.pounds = 30;
    josiah.pounds = 40;
    josiah.relationships["hannah-winterbourne"] = 40;

    const talk = applyAction(state, "josiah-thackeray", { type: "converse", withAgentId: "hannah-winterbourne", tone: "friendly", message: "Two barrels on Friday?" }, log);
    assert.ok(talk.ok);
    const bargain = applyAction(
      state,
      "josiah-thackeray",
      { type: "negotiate", withAgentId: "hannah-winterbourne", side: "buy", resource: "beer", quantity: 2, unitPrice: state.market.beer.price * 1.1 },
      log,
    );
    assert.ok(bargain.ok);
    assert.ok(log.events.some((event) => event.type === "deal" && event.data.accepted === true));

    const purse = hannah.pounds;
    const rest = applyAction(state, "nathaniel-birch", { type: "rest" }, log);
    assert.ok(rest.ok);
    assert.equal(findAgent(state, "hannah-winterbourne")!.pounds, purse + RULES.pint, "the keeper is paid for the pint");
    assert.match(log.events.at(-1)!.summary, /took a pint by the fire at the Red Lion/);
  });

  test("hard words to a rival's face at night are a confrontation, and remembered as one", () => {
    const state = eveOfNight();
    open(state);
    state.bonds.push({ a: "martha-pellbrook", b: "silas-crowther", kind: "rivalry", sinceTick: 1 });
    const log = new TickLog(4);
    applyDecision(state, "martha-pellbrook", {
      action: { type: "converse", withAgentId: "silas-crowther", tone: "hostile", message: "You overcharge for loom iron, and everyone here knows it." },
    }, log);
    const words = log.events.find((event) => event.type === "talk")!;
    assert.equal(words.data.confront, true);
    assert.equal(words.data.night, true);
    assert.match(words.summary, /confronted Silas Crowther at the Red Lion/);
    const silas = findAgent(state, "silas-crowther")!;
    assert.ok(silas.memories.some((m) => m.agentId === "martha-pellbrook" && /before the whole taproom/.test(m.summary)));
  });

  test("a scripted night has no work and no market, and later speakers answer earlier ones", () => {
    let state = createInitialState();
    for (let i = 0; i < 3; i++) state = runMockTick(state).state;
    const night = runMockTick(state);
    // Deliveries to households at the close of the night are the only trade allowed.
    const types = new Set(night.events.filter((event) => event.data.delivered !== true).map((event) => event.type));
    for (const banned of ["produce", "trade", "loan", "repayment", "refused"] as const) {
      assert.ok(!types.has(banned), `no ${banned} at night`);
    }
    const awake = night.state.agents.filter((agent) => agent.locationId !== "tavern");
    assert.ok(awake.length <= 2, "nearly everyone is at the Red Lion");
    const talk = night.events.filter((event) => event.type === "talk" || event.type === "rumour");
    assert.ok(talk.length >= 3, `the taproom talks (${talk.length})`);
    assert.ok(talk.some((event) => event.data.reply === true), "someone answers what was said to them");
    assert.ok(night.events.some((event) => event.type === "rest" && event.data.night === true) || talk.length >= 5);
  });

  test("whoever acts later at night is told what was just said to them", () => {
    const state = eveOfNight();
    const log = open(state);
    applyDecision(state, "nathaniel-birch", {
      action: { type: "converse", withAgentId: "hannah-winterbourne", tone: "friendly", message: "Put it on the slate, Hannah. Friday, I swear it." },
    }, log);
    state.conversations = [...state.conversations, ...log.conversations];
    const report = situation(state, "hannah-winterbourne");
    assert.match(report, /night: the town has gathered at the Red Lion/);
    assert.match(report, /Just said to you here:\n- Nathaniel Birch \("nathaniel-birch"\), just now: "Put it on the slate/);
    assert.match(report, /not work, travel, go to market or go to the bank/);
    assert.doesNotMatch(report, /- produce /);
    assert.doesNotMatch(report, /- buy /);

    // The scripted keeper answers him.
    const decision = decideMock(state, "hannah-winterbourne");
    const said = decision.action as { type: string; withAgentId?: string };
    const answered =
      (said.type === "converse" && said.withAgentId === "nathaniel-birch") || decision.speech?.withAgentId === "nathaniel-birch";
    assert.ok(answered, "the keeper answers whoever spoke to her");
  });

  test("at first light everyone goes back to where they spent the afternoon", () => {
    let state = createInitialState();
    for (let i = 0; i < 4; i++) state = runMockTick(state).state;
    const went = state.events.filter((event) => event.tick === 4 && event.type === "move" && event.data.night === true);
    assert.ok(went.length > 0);
    const morning = runMockTick(state);
    for (const event of went) {
      const homeward = morning.events.find((e) => e.agentId === event.agentId && e.data.homeward === true);
      assert.ok(homeward, `${event.agentId} walked home`);
      assert.equal(homeward!.data.to, event.data.from);
    }
  });
});

describe("trades", () => {
  test("every good has its own tradesmen, and three townsfolk are merchants", () => {
    const state = createInitialState();
    const trades = Object.fromEntries(state.agents.map((agent) => [agent.id, tradesOf(agent)]));
    assert.deepEqual(trades, {
      "josiah-thackeray": ["coal"],
      "nathaniel-birch": ["coal"],
      "silas-crowther": ["iron"],
      "reuben-hartshorne": ["iron"],
      "martha-pellbrook": ["cotton"],
      "abigail-stokes": ["cotton"],
      "tobias-grindley": [],
      "eliza-marlowe": [],
      "hannah-winterbourne": ["beer"],
      "edmund-fairleigh": [],
    });
    for (const resource of RESOURCES) {
      assert.ok(state.agents.some((agent) => practises(agent, resource)), `${resource} has a maker`);
    }
    assert.deepEqual(state.agents.filter(isMerchant).map((a) => a.id), ["tobias-grindley", "eliza-marlowe", "edmund-fairleigh"]);
  });

  test("nobody may work outside their trade, even with the materials in hand", () => {
    const state = createInitialState();
    const tobias = findAgent(state, "tobias-grindley")!;
    tobias.locationId = "colliery";
    tobias.inventory.beer = 3;
    const outside = applyAction(state, "tobias-grindley", { type: "produce" }, new TickLog(1));
    assert.equal(outside.ok, false);
    assert.match(outside.ok ? "" : outside.reason, /not their trade/);

    const nathaniel = findAgent(state, "nathaniel-birch")!;
    assert.ok(applyAction(state, "nathaniel-birch", { type: "produce" }, new TickLog(1)).ok, "the collier digs");
    assert.ok(nathaniel.inventory.coal > 3);
  });

  test("a knack below a full trade, as saved in older towns, does not count", () => {
    const state = createInitialState();
    const josiah = findAgent(state, "josiah-thackeray")!;
    josiah.skills = { coal: 1.35, iron: 0.7 };
    josiah.locationId = "foundry";
    josiah.inventory.coal = 6;
    assert.equal(applyAction(state, "josiah-thackeray", { type: "produce" }, new TickLog(1)).ok, false);
    assert.deepEqual(tradesOf(josiah), ["coal"]);
  });

  test("merchants sell away from the works without the clerk's toll", () => {
    const { market } = createInitialState();
    const tradesman = quoteSell(market, "iron", 5, "wharf");
    const merchant = quoteSell(market, "iron", 5, "wharf", true);
    assert.ok(merchant > tradesman);
    assert.equal(quoteSell(market, "iron", 5, "foundry", true), quoteSell(market, "iron", 5, "foundry"), "no favour at the works gate");
  });

  test("a household short of beer at night is supplied by a merchant who has it to spare", () => {
    const state = createInitialState();
    const silas = findAgent(state, "silas-crowther")!;
    const eliza = findAgent(state, "eliza-marlowe")!;
    const tobias = findAgent(state, "tobias-grindley")!;
    for (const agent of state.agents) agent.inventory.beer = 1;
    silas.inventory.beer = 0;
    tobias.inventory.beer = 1; // only his own night's need, so nothing to spare
    eliza.inventory.beer = 5;
    const treasury = state.treasury;
    const silasBefore = silas.pounds;
    const unit = Math.round(state.market.beer.price * (1 + RULES.householdMarkup) * 20) / 20;
    const log = new TickLog(4);
    endTick(state, log);

    const delivery = log.events.find((event) => event.type === "trade" && event.data.delivered === true)!;
    assert.equal(delivery.agentId, "eliza-marlowe");
    assert.equal(delivery.data.quantity, 1);
    assert.equal(eliza.inventory.beer, 3, "one for her own hearth, one delivered");
    assert.equal(delivery.data.total, unit, "at the listed price and the usual tenth");
    assert.match(delivery.summary, /Eliza Marlowe brought 1 barrel of beer to the town’s doors/);
    assert.ok(silas.pounds < silasBefore);
    assert.ok(state.treasury > treasury, "lodging still goes to the town");
    assert.deepEqual(checkInvariants(state), []);
  });

  test("the system prompt names the agent's trade, who makes the rest, and the night's rules", () => {
    const state = createInitialState();
    const hannah = systemPrompt(state, "hannah-winterbourne");
    assert.match(hannah, /- beer: YOUR TRADE/);
    assert.match(hannah, /- coal: not your trade, so you may not make it\. .*only by Josiah Thackeray/);
    assert.match(hannah, /Your work needs coal \(from Josiah Thackeray/);
    assert.match(hannah, /Your beer is wanted: .*need it to make coal/);
    assert.match(hannah, /In the evening the works, the market and the bank shut/);
    const tobias = systemPrompt(state, "tobias-grindley");
    assert.match(tobias, /you are a merchant/);
    assert.doesNotMatch(tobias, /YOUR TRADE/);
  });

  test("a month of the scripted town keeps every trade working and every household solvent", () => {
    for (const seed of [1790, 7, 42]) {
      let state = createInitialState(seed);
      const made = new Map<string, Set<Resource>>();
      let crossTrade = 0;
      let bankruptcies = 0;
      for (let i = 0; i < 30 * 4; i++) {
        const result = runMockTick(state);
        state = result.state;
        for (const event of result.events) {
          if (event.type === "produce") {
            const resource = event.data.resource as Resource;
            const maker = findAgent(state, event.agentId!)!;
            assert.ok(practises(maker, resource), `${maker.id} made ${resource} outside their trade`);
            made.set(maker.id, (made.get(maker.id) ?? new Set()).add(resource));
          }
          if (event.type === "deal" && event.data.accepted === true) {
            const a = tradesOf(findAgent(state, event.agentId!)!).join();
            const b = tradesOf(findAgent(state, event.targetId!)!).join();
            if (a !== b) crossTrade += 1;
          }
          if (event.type === "bankruptcy") bankruptcies += 1;
        }
        assert.deepEqual(checkInvariants(state), []);
      }
      for (const agent of state.agents.filter((a) => !isMerchant(a))) {
        assert.ok(made.has(agent.id), `seed ${seed}: ${agent.id} worked at their trade`);
      }
      for (const resource of RESOURCES) {
        assert.ok([...made.values()].some((set) => set.has(resource)), `seed ${seed}: ${resource} was made`);
      }
      assert.ok(crossTrade >= 20, `seed ${seed}: trades dealt with each other (${crossTrade})`);
      assert.ok(bankruptcies <= 2, `seed ${seed}: no wave of ruin (${bankruptcies})`);
      const broke = state.agents.filter((a) => a.status === "bankrupt");
      assert.ok(broke.length <= 1, `seed ${seed}: ${broke.map((a) => a.id).join()} ended bankrupt`);
    }
  });
});

let serial = 0;
function event(tick: number, type: TownEvent["type"], fields: Partial<TownEvent> = {}): TownEvent {
  serial += 1;
  return {
    id: `${tick}-n${serial}`,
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

const said = (tick: number, from: string, to: string, message: string, data: TownEvent["data"] = {}) =>
  event(tick, "talk", { agentId: from, targetId: to, locationId: "tavern", summary: `${from} to ${to}: ${message}`, data: { tone: "neutral", aboutId: null, message, night: true, ...data } });

/** A town that has just finished day 1, with the given events as the day's record. */
function evening(events: TownEvent[], cottonClose?: number): TownState {
  const state = createInitialState();
  state.tick = 4;
  state.events = [...state.events, ...events];
  if (cottonClose) state.market.cotton.price = cottonClose;
  return state;
}

describe("the Gazette", () => {
  test("a broken promise leads over a sharp move in price", () => {
    const state = evening(
      [
        event(4, "matter", {
          agentId: "josiah-thackeray",
          targetId: "silas-crowther",
          summary: "Josiah Thackeray broke their word to Silas Crowther: the 4 tons of coal never came (the time ran out).",
          data: { outcome: "broken", kind: "promise", total: 6 },
        }),
      ],
      9,
    );
    const paper = composeGazette(state);
    assert.match(paper.headline, /Josiah Thackeray|promise|word/);
    assert.match(paper.lead, /broke their word/);
    assert.ok(paper.articles.some((a) => /Cotton|cotton/.test(a.heading + a.body)), "the price still makes the paper");
  });

  test("the paper tells the day's work and the night at the Red Lion apart", () => {
    const state = evening([
      event(2, "produce", { agentId: "silas-crowther", data: { resource: "iron", quantity: 6 }, summary: "Silas Crowther cast 6 bars of iron." }),
      event(4, "deal", {
        agentId: "hannah-winterbourne",
        targetId: "nathaniel-birch",
        locationId: "tavern",
        summary: "Nathaniel Birch and Hannah Winterbourne shook hands on 5 tons of coal for £7.",
        data: { accepted: true, side: "buy", resource: "coal", quantity: 5, total: 7 },
      }),
      said(4, "silas-crowther", "martha-pellbrook", "Your looms eat my iron and your purse forgets it.", { tone: "hostile" }),
      said(4, "martha-pellbrook", "silas-crowther", "Send iron worth paying for and I will pay for it.", { tone: "hostile", reply: true }),
    ]);
    for (const agent of state.agents) agent.locationId = "tavern";
    const paper = composeGazette(state);
    const day = paper.articles.find((a) => a.section === "day")!;
    const night = paper.articles.find((a) => a.section === "night")!;
    assert.match(day.body, /6 bars of iron \(Silas Crowther\)/);
    assert.match(night.body, /10 of the town’s 10 spent the evening at the Red Lion/);
    assert.match(paper.headline + paper.lead + night.body, /shook hands on 5 tons of coal/);
    assert.match(night.body, /Your looms eat my iron.*Send iron worth paying for/);
  });

  test("a phrase printed yesterday is not printed again today", () => {
    const rng = createRng(1, 1, "test");
    const options = consequences("cotton", true);
    const printed = `Some news. ${options[0]} More news.`;
    for (let i = 0; i < 20; i++) assert.notEqual(freshPick(rng, options, printed), options[0]);
    assert.ok(options.includes(freshPick(rng, options, options.join(" "))), "with all used, any will do");
  });

  test("over a month, no stock line about a price appears two evenings running", () => {
    const state = simulateMock(30 * 4);
    const lines = RESOURCES.flatMap((r) => [...consequences(r, true), ...consequences(r, false)]);
    const editions = state.gazettes.filter((g) => g.day > 0);
    for (let i = 1; i < editions.length; i++) {
      const before = editionText(editions[i - 1]);
      const now = editionText(editions[i]);
      for (const line of lines) assert.ok(!(before.includes(line) && now.includes(line)), `day ${editions[i]!.day} repeats “${line}”`);
    }
    assert.ok(editions.every((g) => g.articles.some((a) => a.section === "night")), "every edition has its night");
  });
});

describe("the digest's arc of each day", () => {
  test("the best exchange is a remark and the answer to it, hard words first", () => {
    const events = [
      said(4, "ada", "ben", "Fine weather."),
      said(4, "ben", "ada", "It is.", { reply: true }),
      said(4, "cat", "dan", "You cheated me at the wharf.", { tone: "hostile" }),
      said(4, "dan", "cat", "Prove it, before witnesses.", { tone: "hostile", reply: true }),
    ];
    const best = bestExchange(events)!;
    assert.equal(best.first.agentId, "cat");
    assert.equal(best.answer.agentId, "dan");
    assert.equal(bestExchange(events.filter((e) => e.data.reply !== true)), null, "no answer, no exchange");
  });

  test("each day is told as its work and then its night, newest first, with social outcomes first", () => {
    const { market } = createInitialState();
    const agents = ["ada", "ben", "cat", "dan"].map((id) => ({ id, name: id.toUpperCase() }));
    const events = [
      event(1, "produce", { agentId: "ada", data: { resource: "coal", quantity: 8 } }),
      event(2, "price_swing", { summary: "The price of iron rose 40% in a day." }),
      event(4, "matter", { agentId: "ben", targetId: "cat", summary: "Ben broke his word to Cat.", data: { outcome: "broken", kind: "promise" } }),
      said(4, "cat", "ben", "Never again.", { tone: "hostile", confront: true }),
      said(4, "ben", "cat", "Then go thirsty.", { tone: "hostile", reply: true }),
      event(5, "produce", { agentId: "ada", data: { resource: "coal", quantity: 9 } }),
    ];
    const digest = buildDigest({ tick: 5, agents, market, events, gazettes: [] });
    assert.deepEqual(digest.days.map((d) => d.day), [2, 1]);
    const first = digest.days[1]!;
    assert.match(first.byDay[0]!, /8 tons of coal/);
    assert.ok(first.byDay.some((line) => /iron rose/.test(line)));
    assert.equal(first.atNight[0], "Ben broke his word to Cat.");
    assert.equal(first.exchange?.speaker, "CAT");
    assert.equal(first.exchange?.answer, "Then go thirsty.");
    assert.equal(digest.days[0]!.atNight.length, 0);

    // A broken word and a confrontation outrank a price swing, and both count as notable.
    const kinds = digest.moments.map((m) => m.kind);
    assert.ok(kinds.includes("broken") && kinds.includes("quarrel") && kinds.includes("price"));
    assert.equal(notableCount(digest), 3);
  });
});
