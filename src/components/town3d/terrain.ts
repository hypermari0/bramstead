import * as THREE from "three";
import { seeded, smoothstep, type Kit } from "./kit";
import {
  CANAL_HALF_WIDTH,
  distanceToPolyline,
  ROAD_HALF_WIDTH,
  toWorld,
  type Point,
  type Route,
  type Water,
} from "./layout";

export const WATER_LEVEL = -0.3;
const CANAL_BED = -0.95;
const ROAD_LEVEL = 0.04;
/** The modelled land; beyond it the ground runs flat and dark into the fog. */
const HALF_X = 88;
const HALF_Z = 68;
const CELL = 0.5;
const SKIRT = -0.6;
/** Where trees grow. */
const WILD_X = 64;
const WILD_Z = 48;

/** The same hills the survey sheet hachures, rounded off into the land. */
const HILLS = [
  { at: toWorld(60, 60), radius: 13, height: 4.6 },
  { at: toWorld(330, 55), radius: 8.5, height: 3.0 },
  { at: toWorld(350, 565), radius: 11, height: 3.4 },
  { at: toWorld(670, 60), radius: 7.5, height: 2.6 },
  { at: { x: -52, z: 32 }, radius: 14, height: 5 },
  { at: { x: 50, z: 30 }, radius: 13, height: 4.4 },
  { at: { x: 52, z: -32 }, radius: 15, height: 5.2 },
  { at: { x: -4, z: -40 }, radius: 16, height: 4.2 },
  { at: { x: 8, z: 40 }, radius: 14, height: 3.2 },
];

/** Woodland copses from the 2D sheet. */
const WOODS = [
  [350, 240], [660, 250], [60, 330], [615, 560], [950, 330], [40, 590], [960, 70], [470, 600],
].map(([x, y]) => toWorld(x!, y!));

export interface Land {
  group: THREE.Group;
  heightAt: (x: number, z: number) => number;
  /** Sets the canals flowing. */
  update: (dt: number) => void;
}

export function buildLand(k: Kit, routes: Route[], water: Water[], centers: Point[], maxAnisotropy: number): Land {
  const group = new THREE.Group();
  const roads = routes.filter((route) => route.kind === "road");
  const near = (p: Point, points: Point[], box: Box, reach: number) =>
    p.x < box.minX - reach || p.x > box.maxX + reach || p.z < box.minZ - reach || p.z > box.maxZ + reach
      ? Infinity
      : distanceToPolyline(p, points);
  const roadBoxes = roads.map((road) => boxOf(road.points));
  const waterBoxes = water.map((shape) => boxOf(shape.points));

  const distanceToRoad = (p: Point) =>
    roads.reduce((best, road, i) => Math.min(best, near(p, road.points, roadBoxes[i]!, 5)), Infinity);
  const distanceToCut = (p: Point) =>
    water.reduce((best, shape, i) => Math.min(best, near(p, shape.points, waterBoxes[i]!, 6) - shape.radius), Infinity);
  const distanceToBuilding = (p: Point) =>
    centers.reduce((best, c) => Math.min(best, Math.hypot(c.x - p.x, c.z - p.z)), Infinity);

  const heightAt = (x: number, z: number): number => {
    const p = { x, z };
    const cut = distanceToCut(p);
    const lie =
      smoothstep(8.5, 15, distanceToBuilding(p)) * smoothstep(1.4, 3.6, distanceToRoad(p)) * smoothstep(0.6, 3.5, cut);
    let rise = 0;
    for (const hill of HILLS) {
      const d = Math.hypot(x - hill.at.x, z - hill.at.z) / hill.radius;
      rise += hill.height * Math.exp(-d * d * 1.6);
    }
    const roll = Math.sin(x * 0.21 + 1.3) * Math.cos(z * 0.17 + 0.4) * 0.35 + Math.sin(x * 0.07 - z * 0.11) * 0.5;
    const edge = smoothstep(0, 16, Math.min(HALF_X - Math.abs(x), HALF_Z - Math.abs(z)));
    const ground = (rise + roll) * lie * edge + SKIRT * (1 - edge);
    if (cut < 0.15) return CANAL_BED;
    if (cut < 0.5) return CANAL_BED + (ground - CANAL_BED) * smoothstep(0.15, 0.5, cut);
    return ground;
  };

  const waterMat = waterMaterial(k, maxAnisotropy);
  const roadMat = roadMaterial(k, maxAnisotropy);
  group.add(terrain(k, heightAt, distanceToBuilding, distanceToCut));
  const skirt = k.mesh(new THREE.CircleGeometry(500, 32), k.standard("#212629", { roughness: 1 }), 0, SKIRT - 0.02, 0);
  skirt.rotation.x = -Math.PI / 2;
  skirt.castShadow = false;
  group.add(skirt);
  for (const shape of water) group.add(canal(k, shape, waterMat));
  for (const road of roads) group.add(roadway(k, road, roadMat));
  group.add(trees(k, heightAt, (p) => distanceToBuilding(p) > 12.8 && distanceToRoad(p) > 2.8 && distanceToCut(p) > 1.8));

  const waterTexture = waterMat.map!;
  return {
    group,
    heightAt,
    update: (dt) => {
      waterTexture.offset.y -= dt * 0.03;
      waterTexture.offset.x = Math.sin(performance.now() / 4000) * 0.02;
    },
  };
}

interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function boxOf(points: Point[]): Box {
  return {
    minX: Math.min(...points.map((p) => p.x)),
    maxX: Math.max(...points.map((p) => p.x)),
    minZ: Math.min(...points.map((p) => p.z)),
    maxZ: Math.max(...points.map((p) => p.z)),
  };
}

/** Charcoal ground, terraced in faint contour bands, with trodden yards round each building. */
function terrain(
  k: Kit,
  heightAt: (x: number, z: number) => number,
  distanceToBuilding: (p: Point) => number,
  distanceToCut: (p: Point) => number,
): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2, (HALF_X * 2) / CELL, (HALF_Z * 2) / CELL);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(position.count * 3);
  const low = new THREE.Color("#23282c");
  const high = new THREE.Color("#363d38");
  const contour = new THREE.Color("#454a42");
  const yard = new THREE.Color("#3a342c");
  const bed = new THREE.Color("#151b1e");
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const y = heightAt(x, z);
    position.setY(i, y);
    const p = { x, z };
    color.copy(low).lerp(high, smoothstep(-0.3, 4.5, y));
    const band = (((y + 10) / 0.7) % 1 + 1) % 1;
    if (y > 0.5 && band < 0.12) color.lerp(contour, 0.55);
    color.lerp(yard, 1 - smoothstep(6.5, 8.5, distanceToBuilding(p)));
    if (distanceToCut(p) < 0.5) color.copy(bed);
    // A little grain, so the flat shading reads as worked ground.
    const grain = (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
    color.offsetHSL(0, 0, grain * 0.012);
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = k.mesh(geometry, k.standard("#ffffff", { vertexColors: true, roughness: 0.97 }));
  mesh.castShadow = false;
  return mesh;
}

/** A flat strip following a polyline, `offset` to one side, with u across it and v along it. */
function ribbon(points: Point[], offset: number, halfWidth: number, y: number, tile: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let travelled = 0;
  points.forEach((point, i) => {
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(points.length - 1, i + 1)]!;
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const length = Math.hypot(tx, tz) || 1;
    const nx = -tz / length;
    const nz = tx / length;
    if (i > 0) travelled += Math.hypot(point.x - points[i - 1]!.x, point.z - points[i - 1]!.z);
    for (const side of [-1, 1]) {
      const d = offset + side * halfWidth;
      positions.push(point.x + nx * d, y, point.z + nz * d);
      uvs.push(side < 0 ? 0 : 1, travelled / tile);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Strips wind the other way depending on the route's direction: make them face up.
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  if (normal.count > 0 && normal.getY(0) < 0) {
    const flipped = indices.map((_, j) => indices[j - (j % 3) + [0, 2, 1][j % 3]!]!);
    geometry.setIndex(flipped);
    geometry.computeVertexNormals();
  }
  return geometry;
}

function waterMaterial(k: Kit, anisotropy: number): THREE.MeshStandardMaterial {
  const texture = k.canvasTexture(128, (c, size) => {
    c.fillStyle = "#3e6470";
    c.fillRect(0, 0, size, size);
    const random = seeded(7);
    for (let i = 0; i < 70; i++) {
      c.strokeStyle = `rgba(150, 190, 200, ${0.08 + random() * 0.18})`;
      c.lineWidth = 1 + random() * 1.5;
      const x = random() * size;
      const y = random() * size;
      c.beginPath();
      c.moveTo(x - 6 - random() * 8, y);
      c.quadraticCurveTo(x, y - 2, x + 6 + random() * 8, y);
      c.stroke();
    }
  });
  texture.anisotropy = anisotropy;
  return k.standard("#6f9aa6", {
    map: texture,
    roughness: 0.22,
    metalness: 0.25,
    emissive: "#10262c",
    flatShading: false,
    transparent: true,
    opacity: 0.94,
  });
}

function roadMaterial(k: Kit, anisotropy: number): THREE.MeshStandardMaterial {
  const texture = k.canvasTexture(128, (c, size) => {
    const random = seeded(11);
    c.fillStyle = "#3d352b";
    c.fillRect(0, 0, size, size);
    // Packed dirt at the verges, setts down the middle.
    for (let i = 0; i < 400; i++) {
      c.fillStyle = `rgba(${90 + random() * 30}, ${78 + random() * 24}, ${60 + random() * 20}, 0.35)`;
      c.fillRect(random() * size, random() * size, 2, 2);
    }
    const rows = 8;
    for (let row = 0; row < rows; row++) {
      const y = (row / rows) * size;
      const shift = row % 2 === 0 ? 0 : 7;
      for (let x = 18 + shift; x < size - 18; x += 14) {
        const shade = 92 + random() * 34;
        c.fillStyle = `rgb(${shade}, ${shade * 0.92}, ${shade * 0.8})`;
        c.beginPath();
        c.roundRect(x - 6, y + 2, 12 + random() * 2, size / rows - 4, 3);
        c.fill();
      }
    }
  });
  texture.anisotropy = anisotropy;
  return k.standard("#ffffff", {
    map: texture,
    roughness: 0.95,
    flatShading: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** A sunken cut: water below stone copings. A single point is the basin at the wharf. */
function canal(k: Kit, shape: Water, waterMat: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const coping = k.m("stone");
  if (shape.points.length === 1) {
    const at = shape.points[0]!;
    const pool = k.mesh(new THREE.CircleGeometry(shape.radius + 0.25, 28), waterMat, at.x, WATER_LEVEL, at.z);
    pool.rotation.x = -Math.PI / 2;
    pool.castShadow = false;
    const ring = k.mesh(new THREE.RingGeometry(shape.radius + 0.12, shape.radius + 0.5, 28), coping, at.x, 0.06, at.z);
    ring.rotation.x = -Math.PI / 2;
    group.add(pool, ring);
    return group;
  }
  const surface = k.mesh(ribbon(shape.points, 0, CANAL_HALF_WIDTH + 0.25, WATER_LEVEL, 2.8), waterMat);
  surface.castShadow = false;
  group.add(surface);
  for (const side of [-1, 1]) {
    group.add(k.mesh(ribbon(shape.points, side * (CANAL_HALF_WIDTH + 0.31), 0.19, 0.06, 1), coping));
  }
  // Round the ends of the cut where it stops at a building.
  for (const [end, before] of [
    [shape.points[0]!, shape.points[1]!],
    [shape.points[shape.points.length - 1]!, shape.points[shape.points.length - 2]!],
  ] as const) {
    const angle = Math.atan2(-(end.z - before.z), end.x - before.x);
    const cap = k.mesh(
      new THREE.CircleGeometry(CANAL_HALF_WIDTH + 0.25, 16, angle - Math.PI / 2, Math.PI),
      waterMat,
      end.x,
      WATER_LEVEL,
      end.z,
    );
    cap.rotation.x = -Math.PI / 2;
    cap.castShadow = false;
    const lip = k.mesh(
      new THREE.RingGeometry(CANAL_HALF_WIDTH + 0.12, CANAL_HALF_WIDTH + 0.5, 16, 1, angle - Math.PI / 2, Math.PI),
      coping,
      end.x,
      0.06,
      end.z,
    );
    lip.rotation.x = -Math.PI / 2;
    group.add(cap, lip);
  }
  return group;
}

/** Setts and packed dirt, with a lamp post at each third. */
function roadway(k: Kit, route: Route, material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const strip = k.mesh(ribbon(route.points, 0, ROAD_HALF_WIDTH, ROAD_LEVEL, ROAD_HALF_WIDTH * 2), material);
  strip.castShadow = false;
  group.add(strip);
  for (const end of [route.points[0]!, route.points[route.points.length - 1]!]) {
    const cap = k.mesh(new THREE.CircleGeometry(ROAD_HALF_WIDTH, 14), material, end.x, ROAD_LEVEL, end.z);
    cap.rotation.x = -Math.PI / 2;
    cap.castShadow = false;
    group.add(cap);
  }
  for (const t of [1 / 3, 2 / 3]) {
    const i = Math.round(t * (route.points.length - 1));
    const at = route.points[i]!;
    const next = route.points[i + 1] ?? at;
    const length = Math.hypot(next.x - at.x, next.z - at.z) || 1;
    const x = at.x - ((next.z - at.z) / length) * (ROAD_HALF_WIDTH + 0.45);
    const z = at.z + ((next.x - at.x) / length) * (ROAD_HALF_WIDTH + 0.45);
    group.add(k.cylinder(0.05, 0.07, 2.0, 6, k.m("iron"), x, 1.0, z));
    group.add(k.box(0.24, 0.3, 0.24, k.lamp, x, 2.12, z));
    group.add(k.cone(0.2, 0.18, 4, k.m("iron"), x, 2.36, z));
  }
  return group;
}

/** Low-poly copses and scattered trees: dark firs and rounded oaks. */
function trees(k: Kit, heightAt: (x: number, z: number) => number, clear: (p: Point) => boolean): THREE.Group {
  const random = seeded(1790);
  const spots: { x: number; z: number; scale: number; fir: boolean }[] = [];
  const tryPlant = (x: number, z: number) => {
    if (Math.abs(x) > WILD_X || Math.abs(z) > WILD_Z) return;
    if (!clear({ x, z })) return;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 1.5)) return;
    spots.push({ x, z, scale: 0.75 + random() * 0.6, fir: random() < 0.55 });
  };
  for (const wood of WOODS) {
    for (let i = 0; i < 7; i++) tryPlant(wood.x + (random() - 0.5) * 6, wood.z + (random() - 0.5) * 5);
  }
  for (let i = 0; i < 420 && spots.length < 190; i++) {
    tryPlant((random() * 2 - 1) * WILD_X, (random() * 2 - 1) * WILD_Z);
  }

  const firs = spots.filter((s) => s.fir);
  const oaks = spots.filter((s) => !s.fir);
  const greens = ["#26352b", "#2d3b2c", "#34402f", "#29372f", "#3a4432"].map((c) => new THREE.Color(c));
  const leaf = k.standard("#ffffff", { roughness: 0.95 });
  const bark = k.m("darkTimber");
  const group = new THREE.Group();
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  const plant = (list: typeof spots, crown: THREE.BufferGeometry, crownY: number, trunkHeight: number) => {
    const crowns = new THREE.InstancedMesh(k.own(crown), leaf, list.length);
    const trunks = new THREE.InstancedMesh(k.own(new THREE.CylinderGeometry(0.1, 0.15, trunkHeight, 5)), bark, list.length);
    list.forEach((spot, i) => {
      const y = heightAt(spot.x, spot.z);
      quaternion.setFromAxisAngle(up, random() * Math.PI * 2);
      const s = new THREE.Vector3(spot.scale, spot.scale * (0.9 + random() * 0.3), spot.scale);
      matrix.compose(new THREE.Vector3(spot.x, y + crownY * s.y, spot.z), quaternion, s);
      crowns.setMatrixAt(i, matrix);
      crowns.setColorAt(i, greens[Math.floor(random() * greens.length)]!);
      matrix.compose(new THREE.Vector3(spot.x, y + (trunkHeight / 2) * s.y, spot.z), quaternion, s);
      trunks.setMatrixAt(i, matrix);
    });
    for (const mesh of [crowns, trunks]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  };
  plant(firs, new THREE.ConeGeometry(0.95, 2.6, 6), 1.9, 0.7);
  plant(oaks, new THREE.IcosahedronGeometry(1.05, 0), 1.75, 1.0);
  return group;
}
