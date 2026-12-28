import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { applyAction, applyDecision, checkInvariants, cleanThought, endTick, findAgent, parseAction, parseSpeech, TickLog } from "./engine";
import { createLlmDecider, extractJson, readLlmConfig } from "./llm";
import { quoteBuy, quoteSell, unitPrice } from "./market";
import { formatMoney } from "./money";
import { createInitialState } from "./seed";
import { runMockTick, runTick } from "./simulate";
import { RESOURCES, type TownState } from "./types";
import { LOCATIONS, nextStep, RULES } from "./world";
import { readSimMode } from "./worker";

function act(state: TownState, agentId: string, action: unknown) {
  const log = new TickLog(state.tick + 1);
  return { result: applyAction(state, agentId, action, log), log };
}

describe("market", () => {
  test("scarcity raises prices and surplus lowers them", () => {
    const { coal } = createInitialState().market;
    assert.ok(unitPrice(coal, 5) > unitPrice(coal, coal.targetStock));
    assert.ok(unitPrice(coal, coal.targetStock * 2) < unitPrice(coal, coal.targetStock));
  });

  test("buying and selling back on the same spot never pays", () => {
    for (const location of LOCATIONS) {
      for (const resource of location.marketGoods) {
        for (const quantity of [1, 5, 20]) {
          const { market } = createInitialState();
          const cost = quoteBuy(market, resource, quantity, location.id);
          market[resource].stock -= quantity;
          assert.ok(quoteSell(market, resource, quantity, location.id) <= cost, `${resource} at ${location.id}`);
        }
      }
    }
  });

  test("money is written in pounds and shillings", () => {
    assert.equal(formatMoney(12.5), "£12\u00a010s");
    assert.equal(formatMoney(0.75), "15s");
    assert.equal(formatMoney(-3), "-£3");
    assert.equal(formatMoney(1234), "£1,234");
  });
});

describe("engine", () => {
  test("every place can be reached from every other", () => {
    for (const from of LOCATIONS) {
      for (const to of LOCATIONS) {
        if (from.id !== to.id) assert.ok(nextStep(from.id, to.id));
      }
    }
  });

  test("a trade moves money, goods, stock and price together", () => {
    const state = createInitialState();
    const eliza = findAgent(state, "eliza-marlowe")!;
    const total = eliza.pounds + state.treasury;
    const price = state.market.coal.price;
    const { result } = act(state, eliza.id, { type: "buy", resource: "coal", quantity: 10 });
    assert.ok(result.ok);
    assert.equal(eliza.inventory.coal, 10);
    assert.equal(state.market.coal.stock, 34);
    assert.ok(state.market.coal.price > price);
    assert.ok(Math.abs(eliza.pounds + state.treasury - total) < 1e-9);
  });

  test("work needs materials", () => {
    const state = createInitialState();
    const abigail = findAgent(state, "abigail-stokes")!;
    assert.ok(act(state, abigail.id, { type: "produce" }).result.ok);
    assert.equal(abigail.inventory.iron, 0);
    const second = act(state, abigail.id, { type: "produce" }).result;
    assert.deepEqual(second, { ok: false, reason: "the work needs 1 ton of coal" });
  });

  test("the bank lends only at the Exchange and only up to the limit", () => {
    const state = createInitialState();
    assert.ok(!act(state, "silas-crowther", { type: "borrow", amount: 5 }).result.ok);
    assert.ok(!act(state, "edmund-fairleigh", { type: "borrow", amount: 121 }).result.ok);
    assert.ok(act(state, "edmund-fairleigh", { type: "borrow", amount: 120 }).result.ok);
    assert.equal(findAgent(state, "edmund-fairleigh")!.debt, 120);
    assert.equal(state.treasury, 480);
  });

  test("a bargain far from the listed price is refused and resented", () => {
    const state = createInitialState();
    const josiah = findAgent(state, "josiah-thackeray")!;
    const regard = josiah.relationships["nathaniel-birch"]!;
    const { log } = act(state, "nathaniel-birch", {
      type: "negotiate", withAgentId: josiah.id, side: "buy", resource: "coal", quantity: 2, unitPrice: 0.05,
    });
    assert.equal(log.events[0]?.data.accepted, false);
    assert.equal(josiah.inventory.coal, 8);
    assert.ok(josiah.relationships["nathaniel-birch"]! < regard);
  });

  test("malformed and unlawful actions change nothing", () => {
    const state = createInitialState();
    const snapshot = JSON.stringify(state);
    const attempts: unknown[] = [
      undefined, "produce", [], {}, { type: "mint", pounds: 5 },
      { type: "move", to: "london" }, { type: "move", to: "colliery" },
      { type: "buy", resource: "gold", quantity: 1 },
      { type: "buy", resource: "coal", quantity: 1.5 },
      { type: "buy", resource: "coal", quantity: Number.NaN },
      { type: "sell", resource: "coal", quantity: -3 },
      { type: "repay", amount: Number.POSITIVE_INFINITY },
      { type: "converse", withAgentId: "eliza-marlowe", message: "Hello" },
      { type: "converse", withAgentId: "josiah-thackeray", message: "   " },
      { type: "negotiate", withAgentId: "nathaniel-birch", side: "buy", resource: "coal", quantity: 1, unitPrice: 1 },
    ];
    for (const attempt of attempts) {
      const { result, log } = act(state, "nathaniel-birch", attempt);
      assert.ok(!result.ok, JSON.stringify(attempt));
      assert.equal(log.events[0]?.type, "refused");
    }
    assert.equal(JSON.stringify(state), snapshot);
  });

  test("debt beyond the limit ends in bankruptcy, then discharge", () => {
    let state = createInitialState();
    const nathaniel = findAgent(state, "nathaniel-birch")!;
    Object.assign(nathaniel, { pounds: 0, debt: nathaniel.creditLimit });
    const log = new TickLog(4);
    endTick(state, log);
    state.tick = 4;
    assert.equal(nathaniel.status, "bankrupt");
    assert.equal(nathaniel.debt, 0);
    assert.equal(nathaniel.inventory.coal, 0);
    assert.ok(log.events.some((event) => event.type === "bankruptcy"));
    assert.ok(!act(state, nathaniel.id, { type: "produce" }).result.ok);

    while (state.tick < 13) state = runMockTick(state).state;
    assert.equal(findAgent(state, nathaniel.id)!.status, "active");
  });

  test("a tick leaves the state it was given untouched", () => {
    const state = createInitialState();
    const snapshot = JSON.stringify(state);
    runMockTick(state);
    assert.equal(JSON.stringify(state), snapshot);
  });

  test("a year of any seed keeps every promise", () => {
    for (const seed of [3, 1790]) {
      let state = createInitialState(seed);
      for (let i = 0; i < 1460; i++) {
        state = runMockTick(state).state;
        assert.deepEqual(checkInvariants(state), [], `seed ${seed}, tick ${state.tick}`);
      }
    }
  });
});

describe("speech alongside an action", () => {
  const speechFor = (withAgentId: string, extra: Record<string, unknown> = {}) => ({
    withAgentId,
    message: "Fine weather for it, Mr Thackeray.",
    tone: "friendly",
    ...extra,
  });

  // Nathaniel and Josiah both start at the colliery.
  const setup = () => {
    const state = createInitialState();
    const nathaniel = findAgent(state, "nathaniel-birch")!;
    const josiah = findAgent(state, "josiah-thackeray")!;
    assert.equal(nathaniel.locationId, josiah.locationId);
    return { state, nathaniel, josiah };
  };

  test("a remark with a trade or a day's work: the action runs and the remark is recorded", () => {
    const { state, nathaniel, josiah } = setup();
    const regard = nathaniel.relationships[josiah.id] ?? 0;
    const log = new TickLog(state.tick + 1);

    const produced = applyDecision(state, josiah.id, { action: { type: "produce" }, speech: speechFor(nathaniel.id) }, log);
    assert.ok(produced.action.ok);
    assert.ok(produced.speech?.ok);
    assert.deepEqual(log.events.map((event) => event.type), ["produce", "talk"]);
    assert.equal(log.conversations.length, 1);
    assert.equal(log.conversations[0]!.speakerId, josiah.id);
    assert.equal(log.conversations[0]!.listenerId, nathaniel.id);
    assert.equal(log.conversations[0]!.tone, "friendly");
    assert.equal(log.events[1]!.targetId, nathaniel.id);
    assert.ok((nathaniel.relationships[josiah.id] ?? 0) > regard);

    const coal = nathaniel.inventory.coal;
    const traded = applyDecision(
      state,
      nathaniel.id,
      { action: { type: "buy", resource: "coal", quantity: 1 }, speech: speechFor(josiah.id, { aboutAgentId: "eliza-marlowe", tone: "hostile" }) },
      log,
    );
    assert.ok(traded.action.ok);
    assert.equal(nathaniel.inventory.coal, coal + 1);
    assert.deepEqual(log.events.slice(2).map((event) => event.type), ["trade", "rumour"]);
    assert.equal(log.conversations.at(-1)!.aboutId, "eliza-marlowe");
    assert.deepEqual(checkInvariants(state), []);
  });

  test("a remark made before a move is heard at the place the speaker left", () => {
    const { state, nathaniel, josiah } = setup();
    const from = nathaniel.locationId;
    const to = "tavern";
    assert.equal(from, "colliery");
    const log = new TickLog(state.tick + 1);
    const outcome = applyDecision(state, nathaniel.id, { action: { type: "move", to }, speech: speechFor(josiah.id) }, log);
    assert.ok(outcome.action.ok);
    assert.ok(outcome.speech?.ok);
    assert.equal(nathaniel.locationId, to);
    assert.equal(log.events[0]!.type, "move");
    assert.equal(log.events[1]!.type, "talk");
    assert.equal(log.events[1]!.locationId, from);
    assert.equal(log.conversations[0]!.locationId, from);
  });

  test("a remark to no one present is ignored and the action still runs", () => {
    const { state, nathaniel, josiah } = setup();
    const elsewhere = state.agents.find((agent) => agent.locationId !== nathaniel.locationId)!;
    const bad: unknown[] = [
      speechFor(elsewhere.id),
      speechFor("nobody-at-all"),
      speechFor(nathaniel.id),
      speechFor(josiah.id, { message: "   " }),
      { withAgentId: josiah.id },
      "hello",
      [],
    ];
    for (const speech of bad) {
      const fresh = structuredClone(state);
      const log = new TickLog(fresh.tick + 1);
      const outcome = applyDecision(fresh, nathaniel.id, { action: { type: "rest" }, speech }, log);
      assert.ok(outcome.action.ok, JSON.stringify(speech));
      assert.equal(outcome.speech?.ok, false, JSON.stringify(speech));
      assert.deepEqual(log.events.map((event) => event.type), ["rest"]);
      assert.equal(log.conversations.length, 0);
      assert.equal(JSON.stringify(fresh.agents.map((a) => a.relationships)), JSON.stringify(state.agents.map((a) => a.relationships)));
    }
  });

  test("the converse action with a remark attached is not logged twice", () => {
    const { state, nathaniel, josiah } = setup();
    const log = new TickLog(state.tick + 1);
    const outcome = applyDecision(
      state,
      nathaniel.id,
      { action: { type: "converse", withAgentId: josiah.id, message: "Good morning.", tone: "neutral" }, speech: speechFor(josiah.id) },
      log,
    );
    assert.ok(outcome.action.ok);
    assert.equal(outcome.speech?.ok, false);
    assert.equal(log.conversations.length, 1);
    assert.equal(log.conversations[0]!.message, "Good morning.");
    assert.equal(log.events.filter((event) => event.type === "talk").length, 1);
  });

  test("the model's optional speech is read, and a reply without it still works", async () => {
    const { state, nathaniel, josiah } = setup();
    const log = new TickLog(state.tick + 1);
    const reply = extractJson(
      JSON.stringify({ thought: "", action: { type: "rest" }, speech: speechFor(josiah.id) }),
    );
    const outcome = applyDecision(state, nathaniel.id, { action: reply.action, speech: reply.speech }, log);
    assert.ok(outcome.speech?.ok);
    assert.equal(log.conversations.length, 1);
    const plain = applyDecision(state, nathaniel.id, { action: { type: "rest" }, speech: null }, new TickLog(state.tick + 1));
    assert.equal(plain.speech, null);
  });
});

describe("long speech and thoughts", () => {
  /** What is recorded of a message, which must be the same for a remark and for the converse action. */
  const said = (message: string): string => {
    const speech = parseSpeech({ withAgentId: "josiah-thackeray", message });
    const action = parseAction({ type: "converse", withAgentId: "josiah-thackeray", message });
    assert.ok(speech.ok && action.ok && action.value.type === "converse");
    assert.equal(action.value.message, speech.value.message);
    return speech.value.message;
  };
  const words = (length: number) => "coal and iron ".repeat(Math.ceil(length / 14)).slice(0, length).trim();

  test("text within the limit is kept whole, finished or not", () => {
    assert.equal(said("  Good morning.   How is the "), "Good morning. How is the");
    const full = "a".repeat(RULES.messageLength);
    assert.equal(said(full), full);
  });

  test("text over the limit ends at its last complete sentence", () => {
    const kept = "You owe me for the coal. Will you pay?";
    assert.equal(said(`${kept} ${words(RULES.messageLength)}.`), kept);
    const exact = `${"a".repeat(RULES.messageLength - 1)}.`;
    assert.equal(said(`${exact} And more.`), exact);
  });

  test("closing quotes stay with their sentence, and titles and sums do not end one", () => {
    for (const kept of ["He told me “I will not pay!”", 'He told me "I will not pay."']) {
      assert.equal(said(`${kept} So I went to Mr. Thackeray with 2.50 pounds ${words(RULES.messageLength)}`), kept);
    }
  });

  test("text over the limit with no sentence end stops at a whole word with an ellipsis", () => {
    const text = words(RULES.messageLength * 2);
    const message = said(text);
    assert.ok(message.length <= RULES.messageLength && message.length > RULES.messageLength - 10);
    assert.ok(message.endsWith("…"));
    assert.ok(text.startsWith(`${message.slice(0, -1)} `));
    assert.equal(said(`coal, ${"a".repeat(RULES.messageLength)}`), "coal…");
    assert.equal(said("a".repeat(RULES.messageLength + 1)).length, RULES.messageLength);
  });

  test("thoughts are trimmed the same way at their own limit", () => {
    const kept = `${words(RULES.thoughtLength - 20)}.`;
    assert.equal(cleanThought(`${kept} ${words(100)}.`), kept);
    const thought = cleanThought(words(RULES.thoughtLength * 2));
    assert.ok(thought.length <= RULES.thoughtLength);
    assert.match(thought, / (coal|and|iron)…$/);
  });
});

describe("language model", () => {
  let server: Server;
  let answer: (body: { messages: { content: string }[]; response_format?: unknown; reasoning_effort?: string }) => { status: number; content: string };
  let calls = 0;
  let baseUrl = "";

  before(async () => {
    server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk) => (text += chunk));
      request.on("end", () => {
        calls += 1;
        const { status, content } = answer(JSON.parse(text));
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify({ choices: [{ message: { content } }] }));
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  after(() => void server.close());

  const config = () => ({ baseUrl, apiKey: null, model: "test", reasoningEffort: "low", timeoutMs: 5000 });

  test("replies are read through reasoning blocks and code fences", () => {
    assert.deepEqual(extractJson('<think>{"a": 1}</think>```json\n{"thought": "a } b", "action": {"type": "rest"}}\n```'), {
      thought: "a } b",
      action: { type: "rest" },
    });
    assert.throws(() => extractJson("I would rather not."));
  });

  test("the model's choices are applied through the engine", async () => {
    answer = () => ({ status: 200, content: '{"thought": "I shall sit.", "action": {"type": "rest"}}' });
    const result = await runTick(createInitialState(), createLlmDecider(config()).decide);
    assert.equal(result.sources.llm, 10);
    assert.equal(result.events.filter((event) => event.type === "rest").length, 10);
    assert.ok(result.state.agents.every((agent) => agent.thoughts.at(-1)?.text === "I shall sit."));
  });

  test("the reasoning effort is sent, and full stores are not offered more work", async () => {
    const efforts = new Set<string | undefined>();
    let report = "";
    answer = (body) => {
      efforts.add(body.reasoning_effort);
      report = body.messages.at(-1)?.content ?? "";
      return { status: 200, content: '{"thought": "", "action": {"type": "rest"}}' };
    };
    const state = createInitialState();
    const collier = state.agents.find((agent) => agent.locationId === "colliery")!;
    const { decide } = createLlmDecider(config());
    await decide(state, collier.id);
    assert.match(report, /- produce coal/);
    collier.inventory = { coal: 38, iron: 0, cotton: 0, beer: 2 };
    await decide(state, collier.id);
    assert.match(report, /- not produce, because your stores hold only 40/);
    assert.deepEqual([...efforts], ["low"]);
  });

  test("optional speech is offered in the prompt and read from the reply", async () => {
    let system = "";
    answer = (body) => {
      system = body.messages[0]?.content ?? "";
      return {
        status: 200,
        content:
          '{"thought": "", "action": {"type": "rest"}, "speech": {"withAgentId": "josiah-thackeray", "message": "Morning.", "tone": "friendly"}}',
      };
    };
    const state = createInitialState();
    const { decide } = createLlmDecider(config());
    const decision = await decide(state, "nathaniel-birch");
    assert.match(system, /Speech \(optional\)/);
    assert.match(system, /2 or 3 complete sentences, at most 600 characters/);
    assert.match(system, /private sentences in your own voice, at most 400 characters/);
    assert.deepEqual(decision.speech, { withAgentId: "josiah-thackeray", message: "Morning.", tone: "friendly", aboutAgentId: null });

    answer = () => ({ status: 200, content: '{"thought": "", "action": {"type": "rest"}}' });
    assert.equal((await decide(state, "nathaniel-birch")).speech, null);
  });

  test("a model that grants itself money gets nothing", async () => {
    answer = () => ({ status: 200, content: '{"thought": "Rich!", "action": {"type": "grant", "pounds": 9999}}' });
    const start = createInitialState();
    const result = await runTick(start, createLlmDecider(config()).decide);
    assert.equal(result.refused, 10);
    assert.deepEqual(result.state.agents.map((agent) => agent.pounds), start.agents.map((agent) => agent.pounds));
  });

  test("servers without structured output are asked again plainly", async () => {
    answer = (body) =>
      body.response_format || body.reasoning_effort
        ? { status: 400, content: "" }
        : { status: 200, content: '{"thought": "", "action": {"type": "rest"}}' };
    const result = await runTick(createInitialState(), createLlmDecider(config()).decide);
    assert.equal(result.sources.llm, 10);
  });

  test("a dead endpoint costs two calls, and the mock policy finishes the tick", async () => {
    answer = () => ({ status: 500, content: "" });
    calls = 0;
    const llm = createLlmDecider(config());
    const result = await runTick(createInitialState(), llm.decide);
    assert.equal(calls, 2);
    assert.equal(llm.problems.length, 2);
    assert.equal(result.sources.fallback, 10);
    assert.deepEqual(checkInvariants(result.state), []);
  });

  test("the mode follows the environment", () => {
    const llm = { LLM_BASE_URL: "http://spark.local:8000/v1/", LLM_MODEL: "muse-glimmer" };
    assert.equal(readSimMode({}).kind, "mock");
    assert.equal(readSimMode(llm).kind, "llm");
    assert.equal(readSimMode({ ...llm, SIM_MODE: "mock" }).kind, "mock");
    assert.throws(() => readSimMode({ SIM_MODE: "llm" }));
    assert.throws(() => readSimMode({ SIM_MODE: "lmm" }));
    assert.equal(readLlmConfig(llm)?.baseUrl, "http://spark.local:8000/v1");
  });
});

test("all goods are priced", () => {
  assert.deepEqual(Object.keys(createInitialState().market).sort(), [...RESOURCES].sort());
});
