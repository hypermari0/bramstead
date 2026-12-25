import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setUpDatabase } from "../db/setup";
import { dateLabel, dayOfTick, isTavernNight, phaseOfTick, TICKS_PER_DAY } from "./calendar";
import { applyAction, checkInvariants, netWorth, TickLog, totalDebt } from "./engine";
import { formatMoney } from "./money";
import { createInitialState } from "./seed";
import { buildSeedSql } from "./seed-sql";
import { runTick } from "./simulate";
import { FileStore, databaseStoreFromEnv, type Store } from "./store";
import { RESOURCES, type Resource, type TownState } from "./types";
import { isMerchant, practises, tradesOf } from "./world";
import { advanceTown, notifySite, readSimMode, type TickReport } from "./worker";

const SEED_PATH = resolve("db/seed.sql");

function loadEnv(): void {
  // Earlier files win, and variables already in the shell win over both.
  for (const file of [".env.local", ".env"]) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

function openStore(): Store {
  return databaseStoreFromEnv(process.env) ?? new FileStore(resolve(".sim/town.json"));
}

async function tellSite(): Promise<void> {
  const problem = await notifySite(process.env);
  if (problem) console.warn(`  the site was not told: ${problem}`);
}

function printReport(report: TickReport): void {
  const refused = report.refused > 0 ? `, ${report.refused} refused` : "";
  console.log(
    `[tick ${report.tick}] ${report.dateLabel}, ${report.phase} | ${report.events} events${refused} | minds: ${report.mind}`,
  );
  for (const problem of report.problems) console.warn(`  model problem: ${problem}`);
  if (report.gazette) console.log(`  The Bramstead Gazette: ${report.gazette}`);
}

async function tick(): Promise<void> {
  const store = openStore();
  const mode = readSimMode(process.env);
  console.log(`Store: ${store.name}. Minds: ${mode.kind === "llm" ? mode.config.model : "mock"}.`);
  const { report, result } = await advanceTown(store, mode);
  printReport(report);
  await tellSite();
  for (const event of result.events) console.log(`  - ${event.summary}`);
}

async function loop(): Promise<void> {
  const flag = process.argv.indexOf("--interval");
  const seconds = Number(flag > -1 ? process.argv[flag + 1] : (process.env.SIM_INTERVAL_SECONDS || 3600));
  if (!Number.isFinite(seconds) || seconds < 1) throw new Error("The interval must be at least 1 second");

  const store = openStore();
  const mode = readSimMode(process.env);
  console.log(
    `Store: ${store.name}. Minds: ${mode.kind === "llm" ? mode.config.model : "mock"}. One tick every ${seconds}s. Press Ctrl+C to stop.`,
  );

  let stopping = false;
  let wake = () => {};
  const stop = () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log("Finishing the current tick, then stopping.");
    wake();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  while (!stopping) {
    const started = Date.now();
    try {
      printReport((await advanceTown(store, mode)).report);
      await tellSite();
    } catch (error) {
      // The town is only saved whole, so a failed tick can simply be tried again.
      console.error(`Tick failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const wait = Math.max(0, seconds * 1000 - (Date.now() - started));
    if (!stopping) {
      await new Promise<void>((done) => {
        const timer = setTimeout(done, wait);
        wake = () => {
          clearTimeout(timer);
          done();
        };
      });
    }
  }
}

/** Exercises the whole simulation without a network, a database or any stored state. */
async function dryRun(): Promise<void> {
  const days = 30;
  const failures: string[] = [];
  const check = (label: string, passed: boolean, detail = "") => {
    console.log(`${passed ? "  ok  " : " FAIL "} ${label}${detail ? ` (${detail})` : ""}`);
    if (!passed) failures.push(label);
  };

  const play = async () => {
    let state: TownState = createInitialState();
    const counts = new Map<string, number>();
    const broken: string[] = [];
    let refused = 0;
    let editions = 0;
    const night = { gathered: 0, closedBusiness: 0, talk: 0, settled: 0, confrontations: 0 };
    const trades = { outside: 0, crossDeals: 0, makers: new Set<string>() };
    for (let i = 0; i < days * TICKS_PER_DAY; i++) {
      const result = await runTick(state);
      state = result.state;
      refused += result.refused;
      if (result.gazette) editions += 1;
      for (const event of result.events) {
        counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
        const agent = state.agents.find((a) => a.id === event.agentId);
        if (isTavernNight(event.tick)) {
          if (event.type === "move" && event.data.night === true) night.gathered += 1;
          // Deliveries to households at the close of the night are not market business.
          if (["produce", "trade", "loan", "repayment"].includes(event.type) && event.data.delivered !== true) night.closedBusiness += 1;
          if (event.type === "talk" || event.type === "rumour") night.talk += 1;
          if (event.type === "matter" || (event.type === "deal" && event.data.accepted === true)) night.settled += 1;
          if (event.data.confront === true) night.confrontations += 1;
        }
        if (event.type === "produce" && agent) {
          if (!practises(agent, event.data.resource as Resource)) trades.outside += 1;
          trades.makers.add(agent.id);
        }
        const other = state.agents.find((a) => a.id === event.targetId);
        if (event.type === "deal" && event.data.accepted === true && agent && other && tradesOf(agent).join() !== tradesOf(other).join()) {
          trades.crossDeals += 1;
        }
      }
      broken.push(...checkInvariants(state));
    }
    return { state, counts, broken, refused, editions, night, trades };
  };

  console.log(`Playing ${days} days of Bramstead with the mock policy.\n`);
  const first = await play();
  const second = await play();
  const { state, counts } = first;

  console.log(`${dateLabel(dayOfTick(state.tick))}, ${phaseOfTick(state.tick)}`);
  console.log(`Treasury ${formatMoney(state.treasury)}, town debt ${formatMoney(totalDebt(state))}`);
  console.log(RESOURCES.map((r) => `${r} ${formatMoney(state.market[r].price)}`).join("  "));
  for (const agent of [...state.agents].sort((a, b) => netWorth(b, state) - netWorth(a, state))) {
    const note = agent.bankruptcies > 0 ? `  bankruptcies: ${agent.bankruptcies}` : "";
    console.log(`  ${agent.name.padEnd(21)} ${agent.profession.padEnd(17)} ${formatMoney(netWorth(agent, state)).padStart(9)}${note}`);
  }
  console.log(`Events: ${[...counts].sort((a, b) => b[1] - a[1]).map(([type, n]) => `${type} ${n}`).join(", ")}`);
  console.log(`Last headline: ${state.gazettes.at(-1)?.headline}`);
  const { night, trades } = first;
  console.log(
    `Nights: ${night.gathered} arrivals at the Red Lion, ${night.talk} remarks, ${night.settled} bargains and matters, ${night.confrontations} confrontations`,
  );
  console.log(`Trades: ${trades.crossDeals} bargains between different trades, ${trades.outside} spells of work outside a trade\n`);

  check("two runs from the same seed are identical", JSON.stringify(first.state) === JSON.stringify(second.state));
  check("no rule was broken on any tick", first.broken.length === 0, first.broken[0]);
  check("the mock policy only proposed lawful actions", first.refused === 0, `${first.refused} refused`);
  check("one Gazette was printed each day", first.editions === days, `${first.editions} editions`);
  check("prices moved", RESOURCES.every((r) => new Set(state.market[r].history).size > 1));
  check("the town gathered at the Red Lion every night", night.gathered >= days * 5, `${night.gathered} arrivals`);
  check("nothing was made, bought or lent at night", night.closedBusiness === 0, `${night.closedBusiness}`);
  check("the nights were spent talking and settling matters", night.talk >= days * 2 && night.settled >= days, `${night.talk} remarks, ${night.settled} settled`);
  check("nobody worked outside their trade", trades.outside === 0, `${trades.outside}`);
  check(
    "every tradesman worked at their trade",
    state.agents.filter((a) => !isMerchant(a)).every((a) => trades.makers.has(a.id)),
  );
  check("the trades depended on one another", trades.crossDeals >= days, `${trades.crossDeals} bargains`);
  check("no wave of ruin", (counts.get("bankruptcy") ?? 0) <= 2, `${counts.get("bankruptcy") ?? 0} bankruptcies`);
  for (const type of ["move", "produce", "trade", "deal", "matter", "loan", "repayment", "talk", "rumour", "rest"]) {
    check(`the town saw "${type}"`, (counts.get(type) ?? 0) > 0, `${counts.get(type) ?? 0}`);
  }

  const cheat = createInitialState();
  const untouched = JSON.stringify(cheat);
  const log = new TickLog(1);
  const attempts: unknown[] = [
    null,
    { type: "grant", pounds: 1000 },
    // Far places are reached leg by leg, so only a place that does not exist, or
    // the one already reached, is refused.
    { type: "move", to: "london" },
    { type: "move", to: "colliery" },
    { type: "buy", resource: "coal", quantity: -5 },
    { type: "sell", resource: "coal", quantity: 9999 },
    { type: "borrow", amount: 50 },
    { type: "negotiate", withAgentId: "josiah-thackeray", side: "buy", resource: "coal", quantity: 1, unitPrice: 0 },
  ];
  const accepted = attempts.filter((action) => applyAction(cheat, "nathaniel-birch", action, log).ok);
  check("unlawful actions are refused and change nothing", accepted.length === 0 && JSON.stringify(cheat) === untouched);

  const sql = existsSync(SEED_PATH) ? await readFile(SEED_PATH, "utf8") : "";
  check("db/seed.sql matches the simulation's opening state", sql === buildSeedSql());

  if (failures.length > 0) {
    console.error(`\nDry run failed: ${failures.length} check(s).`);
    process.exitCode = 1;
  } else {
    console.log("\nDry run passed.");
  }
}

async function main(): Promise<void> {
  const command = process.argv[2];
  switch (command) {
    case "tick":
      loadEnv();
      return tick();
    case "loop":
      loadEnv();
      return loop();
    case "dry-run":
      return dryRun();
    case "db-setup": {
      loadEnv();
      const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
      if (!url) throw new Error("DATABASE_URL is not set");
      for (const step of await setUpDatabase(url)) console.log(step);
      return;
    }
    case "write-seed":
      await writeFile(SEED_PATH, buildSeedSql());
      console.log(`Wrote ${SEED_PATH}`);
      return;
    default:
      throw new Error("Usage: cli.ts tick | loop [--interval seconds] | dry-run | db-setup | write-seed");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
