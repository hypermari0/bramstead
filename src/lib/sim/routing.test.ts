import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { applyAction, checkInvariants, findAgent, TickLog } from "./engine";
import { createLlmDecider } from "./llm";
import { createInitialState } from "./seed";
import { LOCATION_IDS, type LocationId, type TownState } from "./types";
import { getLocation, linkBetween, LOCATIONS, nextStep, routeBetween } from "./world";

function move(state: TownState, agentId: string, from: LocationId, to: LocationId) {
  const agent = findAgent(state, agentId)!;
  agent.locationId = from;
  const log = new TickLog(state.tick + 1);
  const result = applyAction(state, agentId, { type: "move", to }, log);
  return { agent, result, log };
}

describe("route planning", () => {
  test("a place next door is a route of one leg", () => {
    assert.deepEqual(routeBetween("colliery", "foundry"), ["foundry"]);
    assert.deepEqual(routeBetween("mill", "wharf"), ["wharf"]);
  });

  test("the Colliery reaches the Cotton Mill in three legs, the Foundry in two", () => {
    assert.deepEqual(routeBetween("colliery", "mill"), ["foundry", "wharf", "mill"]);
    assert.deepEqual(routeBetween("foundry", "mill"), ["wharf", "mill"]);
    assert.equal(nextStep("colliery", "mill"), "foundry");
    assert.equal(nextStep("foundry", "mill"), "wharf");
  });

  test("staying put is an empty route, and an unknown place has none", () => {
    assert.deepEqual(routeBetween("mill", "mill"), []);
    assert.equal(nextStep("mill", "mill"), null);
    assert.equal(routeBetween("mill", "london" as LocationId), null);
  });

  test("every route is the shortest and runs only along real links", () => {
    for (const from of LOCATION_IDS) {
      for (const to of LOCATION_IDS) {
        const route = routeBetween(from, to);
        assert.ok(route, `${from} to ${to}`);
        let at = from;
        for (const step of route) {
          assert.ok(linkBetween(at, step), `${at} has no link to ${step}`);
          at = step;
        }
        assert.equal(at, to);
        // No shortcut exists: every other place is at least as far.
        for (const link of getLocation(from).links) {
          const rest = routeBetween(link.to, to)!;
          assert.ok(route.length <= 1 + rest.length);
        }
      }
    }
  });

  test("links run both ways with the same kind", () => {
    for (const from of LOCATIONS) {
      for (const link of from.links) assert.equal(linkBetween(link.to, from.id), link.kind);
    }
  });
});

describe("travelling to a place that is not next door", () => {
  const cases: [string, string, LocationId, LocationId][] = [
    ["Reuben Hartshorne", "reuben-hartshorne", "colliery", "foundry"],
    ["Nathaniel Birch", "nathaniel-birch", "colliery", "foundry"],
    ["Abigail Stokes", "abigail-stokes", "foundry", "wharf"],
    ["Tobias Grindley", "tobias-grindley", "foundry", "wharf"],
  ];

  for (const [name, id, start, firstLeg] of cases) {
    test(`${name} sets out from the ${start} for the Cotton Mill`, () => {
      const state = createInitialState();
      const { agent, result, log } = move(state, id, start, "mill");
      assert.ok(result.ok, "the move is no longer refused");
      assert.equal(agent.locationId, firstLeg, "one leg is travelled this tick");
      assert.equal(log.events.length, 1);
      assert.equal(log.events[0]!.type, "move");
      assert.equal(log.events[0]!.data.destination, "mill");
      assert.match(log.events[0]!.summary, /bound for The Cotton Mill/);
      assert.deepEqual(checkInvariants(state), []);
    });

    test(`${name} reaches the Cotton Mill by naming it each turn`, () => {
      const state = createInitialState();
      const agent = findAgent(state, id)!;
      agent.locationId = start;
      let turns = 0;
      while (agent.locationId !== "mill" && turns < 10) {
        agent.energy = 100;
        const log = new TickLog(state.tick + 1 + turns);
        assert.ok(applyAction(state, id, { type: "move", to: "mill" }, log).ok);
        turns += 1;
      }
      assert.equal(agent.locationId, "mill");
      assert.equal(turns, routeBetween(start, "mill")!.length);
    });
  }

  test("the last leg is described plainly, without a destination", () => {
    const state = createInitialState();
    const { log } = move(state, "tobias-grindley", "wharf", "mill");
    assert.doesNotMatch(log.events[0]!.summary, /bound for/);
    assert.match(log.events[0]!.summary, /took the canal from The Canal Wharf to The Cotton Mill\./);
  });

  test("only the first leg is paid for: its energy and, on a canal, its toll", () => {
    const state = createInitialState();
    const before = findAgent(state, "reuben-hartshorne")!;
    before.locationId = "colliery";
    before.energy = 50;
    const pounds = before.pounds;
    const treasury = state.treasury;
    const log = new TickLog(state.tick + 1);
    assert.ok(applyAction(state, before.id, { type: "move", to: "mill" }, log).ok);
    assert.equal(before.energy, 46, "a canal leg costs 4 energy");
    assert.ok(Math.abs(pounds - before.pounds - (state.treasury - treasury)) < 1e-9);
  });

  test("a traveller too weary for the first leg is refused, and stays put", () => {
    const state = createInitialState();
    const agent = findAgent(state, "nathaniel-birch")!;
    agent.locationId = "wharf";
    agent.energy = 2;
    const log = new TickLog(state.tick + 1);
    const result = applyAction(state, agent.id, { type: "move", to: "mill" }, log);
    assert.ok(!result.ok);
    assert.equal(agent.locationId, "wharf");
    assert.equal(log.events[0]!.type, "refused");
  });

  test("an unknown place and the present place are still refused", () => {
    const state = createInitialState();
    assert.ok(!move(state, "reuben-hartshorne", "colliery", "london" as LocationId).result.ok);
    assert.ok(!move(state, "reuben-hartshorne", "colliery", "colliery").result.ok);
  });
});

describe("the prompt shows the map", () => {
  let server: Server;
  let baseUrl = "";
  let report = "";
  let system = "";

  before(async () => {
    server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk) => (text += chunk));
      request.on("end", () => {
        const body = JSON.parse(text) as { messages: { content: string }[] };
        system = body.messages[0]?.content ?? "";
        report = body.messages.at(-1)?.content ?? "";
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ choices: [{ message: { content: '{"thought": "", "action": {"type": "rest"}}' } }] }));
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  after(() => void server.close());

  test("every place is listed with a route, and the links are shown", async () => {
    const state = createInitialState();
    const agent = findAgent(state, "reuben-hartshorne")!;
    agent.locationId = "colliery";
    const { decide } = createLlmDecider({ baseUrl, apiKey: null, model: "test", reasoningEffort: "low", timeoutMs: 5000 });
    await decide(state, agent.id);
    assert.match(report, /Roads and canals: .*Cotton Mill to Canal Wharf \(canal\), Exchange \(road\)/);
    assert.match(report, /Routes from here: .*"mill" via "foundry" then "wharf" \(3 legs\)/);
    assert.match(report, /"foundry" is next door/);
    assert.match(system, /one leg per turn/);

    agent.locationId = "foundry";
    await decide(state, agent.id);
    assert.match(report, /"mill" via "wharf" \(2 legs\)/);
  });
});
