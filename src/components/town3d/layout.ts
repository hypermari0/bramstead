/**
 * Plain geometry for the 3D diorama: where things stand on the ground plane.
 * Nothing here touches three.js, so it can be tested without a browser.
 */
import type { LinkKind, Location, LocationId } from "../../lib/sim/types";

/** A point on the ground. x runs east, z runs south, as on the survey sheet. */
export interface Point {
  x: number;
  z: number;
}

/** World units per survey-sheet pixel. The sheet is 1000 x 640. */
export const MAP_SCALE = 1 / 13;

export function toWorld(mapX: number, mapY: number): Point {
  return { x: (mapX - 500) * MAP_SCALE, z: (mapY - 320) * MAP_SCALE };
}

export function centerOf(location: Location): Point {
  return toWorld(location.mapX, location.mapY);
}

/** Where the cut reaches each building, in the building's own frame. */
export const CANAL_PORTS: Record<LocationId, Point> = {
  colliery: { x: 5.8, z: 1.2 },
  foundry: { x: -1.8, z: 4.6 },
  mill: { x: -4.75, z: 0.4 },
  wharf: { x: 4.6, z: 0.6 },
  tavern: { x: 0, z: 5 },
  exchange: { x: 0, z: 5 },
};

/** The wharf's turning basin, where both of its canals meet. */
export const BASIN = { locationId: "wharf" as LocationId, radius: 2.1 };

/** How far from a building's centre its roads begin. */
export const ROAD_REACH = 5.2;
export const CANAL_HALF_WIDTH = 1.15;
export const ROAD_HALF_WIDTH = 0.85;

export interface Route {
  key: string;
  kind: LinkKind;
  from: LocationId;
  to: LocationId;
  points: Point[];
}

/** Canals bend gently with the land, roads take a slightly straighter line: the same curves as the 2D sheet. */
const BEND: Record<LinkKind, number> = { canal: 0.14, road: -0.08 };

export function buildRoutes(locations: Location[], samples = 48): Route[] {
  const byId = new Map(locations.map((location) => [location.id, location]));
  const routes: Route[] = [];
  for (const from of locations) {
    for (const link of from.links) {
      if (from.id >= link.to) continue;
      const to = byId.get(link.to);
      if (!to) continue;
      const a = endpoint(from, to, link.kind);
      const b = endpoint(to, from, link.kind);
      const bend = BEND[link.kind];
      const control = {
        x: (a.x + b.x) / 2 - (b.z - a.z) * bend,
        z: (a.z + b.z) / 2 + (b.x - a.x) * bend,
      };
      routes.push({
        key: `${from.id}-${to.id}`,
        kind: link.kind,
        from: from.id,
        to: to.id,
        points: sampleQuadratic(a, control, b, samples),
      });
    }
  }
  return routes;
}

function endpoint(at: Location, toward: Location, kind: LinkKind): Point {
  const center = centerOf(at);
  if (kind === "canal") {
    const port = CANAL_PORTS[at.id];
    return { x: center.x + port.x, z: center.z + port.z };
  }
  const other = centerOf(toward);
  const dx = other.x - center.x;
  const dz = other.z - center.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: center.x + (dx / length) * ROAD_REACH, z: center.z + (dz / length) * ROAD_REACH };
}

export function sampleQuadratic(a: Point, c: Point, b: Point, samples: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const u = 1 - t;
    points.push({
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      z: u * u * a.z + 2 * u * t * c.z + t * t * b.z,
    });
  }
  return points;
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

export function distanceToPolyline(p: Point, points: Point[]): number {
  if (points.length === 1) return Math.hypot(p.x - points[0]!.x, p.z - points[0]!.z);
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    best = Math.min(best, distanceToSegment(p, points[i - 1]!, points[i]!));
  }
  return best;
}

/** Open water: each canal, and the basin at the wharf. */
export interface Water {
  points: Point[];
  radius: number;
}

export function waterOf(locations: Location[], routes: Route[]): Water[] {
  const water: Water[] = routes
    .filter((route) => route.kind === "canal")
    .map((route) => ({ points: route.points, radius: CANAL_HALF_WIDTH }));
  const wharf = locations.find((location) => location.id === BASIN.locationId);
  if (wharf) {
    const center = centerOf(wharf);
    const port = CANAL_PORTS[wharf.id];
    water.push({ points: [{ x: center.x + port.x, z: center.z + port.z }], radius: BASIN.radius });
  }
  return water;
}

export function distanceToWater(p: Point, water: Water[]): number {
  let best = Infinity;
  for (const shape of water) best = Math.min(best, distanceToPolyline(p, shape.points) - shape.radius);
  return best;
}

/** Room each person needs, and the first ring they stand on around a building. */
export const SLOT_SPACING = 1.7;
const FIRST_RING = 6.4;
const RING_GAP = 1.7;
const RINGS = 7;
/** Clearance between a person and the water's edge. */
const DRY = 0.55;
/** Nobody stands this close to another building's centre. */
const OTHER_BUILDING = 6.2;

/**
 * Places for people to stand around a building, best first: in front of it,
 * facing the viewer, then working round the sides and outward, never in the water.
 */
export function standingSlots(center: Point, water: Water[], others: Point[], count: number): Point[] {
  const candidates: { point: Point; score: number }[] = [];
  for (let ring = 0; ring < RINGS; ring++) {
    const radius = FIRST_RING + ring * RING_GAP;
    const around = Math.floor((2 * Math.PI * radius) / SLOT_SPACING);
    const step = (2 * Math.PI) / around;
    for (let k = 0; k < around; k++) {
      // Fan out from the front (+z) alternately left and right.
      const offset = k === 0 ? 0 : k % 2 === 1 ? Math.ceil(k / 2) : -k / 2;
      const angle = Math.PI / 2 + offset * step;
      const point = { x: center.x + Math.cos(angle) * radius, z: center.z + Math.sin(angle) * radius };
      if (distanceToWater(point, water) < DRY) continue;
      if (others.some((other) => Math.hypot(other.x - point.x, other.z - point.z) < OTHER_BUILDING)) continue;
      candidates.push({ point, score: Math.abs(offset * step) + ring * 0.9 });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  return candidates.slice(0, count).map((candidate) => candidate.point);
}

/** A stable colour index for a person, so their coat never changes between ticks. */
export function hashId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export type HatStyle = "topHat" | "cap" | "tricorne" | "bonnet" | "brim";

/** A silhouette for each trade: masters in top hats, colliers in caps, and so on. */
export function hatFor(profession: string): HatStyle {
  const p = profession.toLowerCase();
  if (/(master|owner|broker|factor|banker|merchant|clerk)/.test(p)) return "topHat";
  if (/(collier|wright|smith|miner|labour|hand|puddler)/.test(p)) return "cap";
  if (/(weaver|spinner|maid|wife|widow)/.test(p)) return "bonnet";
  if (/(boat|carter|bargee|drover)/.test(p)) return "brim";
  return "tricorne";
}
