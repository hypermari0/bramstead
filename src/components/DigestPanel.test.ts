import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildDigest, type Digest } from "@/lib/sim/digest";
import { simulateMock } from "@/lib/sim/simulate";
import { LOCATIONS } from "@/lib/sim/world";
import { DigestBody, DigestPanel } from "./DigestPanel";
import { TownProvider } from "./TownProvider";

const state = simulateMock(30);
const fresh = buildDigest(state);

function render(digest: Digest): string {
  const initial = {
    snapshot: { state, locations: LOCATIONS, mind: "mock" as const, updatedAt: null, digest },
    source: { kind: "live" as const },
  };
  const panel = createElement(DigestPanel);
  const body = createElement(DigestBody, { digest, onPick: () => {} });
  return renderToStaticMarkup(createElement(TownProvider, { initial, children: [panel, body] }));
}

describe("While you were away", () => {
  test("tells each day's arc", () => {
    assert.match(render(fresh), /Day by day/);
  });

  test("a digest cached before days existed still renders, without them", () => {
    const { days: _days, ...stale } = fresh;
    const html = render(stale as Digest);
    assert.match(html, /While you were away|Last days recorded/);
    assert.match(html, /What happened/);
    assert.doesNotMatch(html, /Day by day/);
  });
});
