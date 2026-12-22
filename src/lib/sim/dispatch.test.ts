import assert from "node:assert/strict";
import { test } from "node:test";
import { dispatchTick, isStale } from "./dispatch";

test("a tick is dispatched on main with the token", async () => {
  let sent: RequestInit | undefined;
  await dispatchTick("secret", async (_url, init) => {
    sent = init;
    return new Response(null, { status: 204 });
  });
  assert.equal(new Headers(sent?.headers).get("authorization"), "Bearer secret");
  assert.deepEqual(JSON.parse(String(sent?.body)), { ref: "main" });
});

test("a missing token or a refusal from GitHub is an error", async () => {
  await assert.rejects(dispatchTick(undefined), /not set/);
  await assert.rejects(
    dispatchTick("expired", async () => new Response("Bad credentials", { status: 401 })),
    /401 Bad credentials/,
  );
});

test("runs delayed by jitter are played, a backlog is not", () => {
  const due = new Date("2026-12-22T12:00:00Z");
  assert.equal(isStale(due, new Date("2026-12-22T12:16:00Z")), false);
  assert.equal(isStale(due, new Date("2026-12-22T12:31:00Z")), true);
});
