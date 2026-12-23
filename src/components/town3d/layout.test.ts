import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createInitialState } from "../../lib/sim/seed";
import { LOCATIONS } from "../../lib/sim/world";
import { CHARACTERS, characterFor } from "./characters";
import {
  buildRoutes,
  centerOf,
  distanceToPolyline,
  distanceToWater,
  ROAD_HALF_WIDTH,
  SLOT_SPACING,
  standingSlots,
  toWorld,
  waterOf,
} from "./layout";

describe("3D town layout", () => {
  const routes = buildRoutes(LOCATIONS);
  const water = waterOf(LOCATIONS, routes);
  const centers = LOCATIONS.map(centerOf);

  test("the sheet's centre is the world's origin", () => {
    assert.deepEqual(toWorld(500, 320), { x: 0, z: 0 });
    const east = toWorld(1000, 320);
    assert.ok(east.x > 0 && east.z === 0);
  });

  test("every link in the world becomes exactly one route of the same kind", () => {
    const links = new Set(
      LOCATIONS.flatMap((from) => from.links.map((link) => `${[from.id, link.to].sort().join("-")}:${link.kind}`)),
    );
    assert.equal(routes.length, links.size);
    for (const route of routes) {
      assert.ok(links.has(`${[route.from, route.to].sort().join("-")}:${route.kind}`), route.key);
    }
  });

  test("no road runs through the water", () => {
    for (const route of routes.filter((r) => r.kind === "road")) {
      for (const point of route.points) {
        assert.ok(distanceToWater(point, water) > ROAD_HALF_WIDTH, `${route.key} at ${point.x},${point.z}`);
      }
    }
  });

  test("routes keep clear of the buildings they do not serve", () => {
    for (const route of routes) {
      LOCATIONS.forEach((location, i) => {
        if (location.id === route.from || location.id === route.to) return;
        assert.ok(distanceToPolyline(centers[i]!, route.points) > 7, `${route.key} near ${location.id}`);
      });
    }
  });

  test("the whole town can gather at one building without crowding or wading", () => {
    LOCATIONS.forEach((location, i) => {
      const others = centers.filter((_, j) => j !== i);
      const slots = standingSlots(centers[i]!, water, others, 40);
      assert.equal(slots.length, 40, location.id);
      for (const [a, slot] of slots.entries()) {
        assert.ok(distanceToWater(slot, water) > 0.5, `${location.id} slot ${a} is in the water`);
        for (const other of slots.slice(a + 1)) {
          assert.ok(Math.hypot(slot.x - other.x, slot.z - other.z) >= SLOT_SPACING - 0.05, `${location.id} slots overlap`);
        }
      }
      // The first places taken are in front of the building, facing the viewer.
      assert.ok(slots[0]!.z > centers[i]!.z, `${location.id} fills from the front`);
    });
  });

  test("every townsperson is modelled on their own portrait", () => {
    const { agents } = createInitialState();
    assert.equal(agents.length, 10);
    for (const agent of agents) assert.ok(CHARACTERS[agent.id], `${agent.id} has no character`);
    // No two people share a silhouette: headwear, hair, coat and what they carry.
    const silhouettes = new Set(
      agents.map((agent) => {
        const c = CHARACTERS[agent.id]!;
        return `${c.headwear}/${c.hair.style}/${c.coat}/${c.prop}`;
      }),
    );
    assert.equal(silhouettes.size, agents.length);
  });

  test("a newcomer without a portrait is still dressed for their trade", () => {
    const master = characterFor({ id: "new-arrival", profession: "Glass master" });
    assert.equal(master.headwear, "topHat");
    assert.equal(characterFor({ id: "another", profession: "Puddler" }).headwear, "flatCap");
  });
});
