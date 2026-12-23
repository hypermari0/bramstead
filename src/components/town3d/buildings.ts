import * as THREE from "three";
import type { LocationId } from "../../lib/sim/types";
import type { Kit } from "./kit";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface Lantern {
  light: THREE.PointLight;
  /** Brightness at dusk; the scene dims it by day. */
  base: number;
  /** How much the flame wavers, from 0 to 1. */
  flicker: number;
  /** A furnace burns the same day and night. */
  always?: boolean;
}

export interface Built {
  group: THREE.Group;
  /** Height at which the building's name floats. */
  labelHeight: number;
  /** Chimney tops, in the building's frame, with how big their smoke is. */
  chimneys: { at: THREE.Vector3; size: number }[];
  lanterns: Lantern[];
  update?: (time: number, dt: number) => void;
}

function lantern(group: THREE.Group, color: THREE.ColorRepresentation, base: number, at: THREE.Vector3, flicker = 0.12, range = 12) {
  const light = new THREE.PointLight(color, base, range, 2);
  light.position.copy(at);
  group.add(light);
  return { light, base, flicker };
}

/** A round-headed opening: the furnace mouth and the colliery's engine-house window. */
function archShape(width: number, height: number): THREE.Shape {
  const shape = new THREE.Shape();
  const spring = height - width / 2;
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(width / 2, spring);
  shape.absarc(0, spring, width / 2, 0, Math.PI, false);
  shape.lineTo(-width / 2, 0);
  return shape;
}

/** A spoked wheel in the xy plane, turning about z. */
function wheel(k: Kit, radius: number, spokes: number, width: number, paddles: boolean): THREE.Group {
  const wheel = new THREE.Group();
  const timber = k.m("timber");
  for (const side of paddles ? [-width / 2, width / 2] : [0]) {
    const rim = k.mesh(new THREE.TorusGeometry(radius, 0.08, 5, 22), paddles ? timber : k.m("iron"), 0, 0, side);
    wheel.add(rim);
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2;
      wheel.add(k.beam(V(0, 0, side), V(Math.cos(angle) * radius, Math.sin(angle) * radius, side), 0.07, paddles ? timber : k.m("iron")));
    }
  }
  if (paddles) {
    const count = 14;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const paddle = k.box(0.5, 0.08, width + 0.1, timber, Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      paddle.rotation.z = angle;
      wheel.add(paddle);
    }
  }
  const hub = k.cylinder(0.16, 0.16, width + 0.4, 8, k.m("iron"));
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  return wheel;
}

function colliery(k: Kit): Built {
  const g = new THREE.Group();
  const timber = k.m("timber");
  // Engine house, gable to the front, with its tall arched window.
  g.add(k.box(3.6, 2.8, 3.2, k.m("brick"), 2.4, 1.4, -0.6));
  g.add(k.prism(3.9, 1.3, 3.5, k.m("slate"), 2.4, 2.8, -0.6));
  const window = k.extrude(archShape(0.7, 1.4), 0.05, k.window);
  window.position.set(2.4, 0.8, 1.0);
  g.add(window);
  g.add(k.cylinder(0.32, 0.46, 6.5, 8, k.m("brick"), 3.6, 3.25, -1.6));
  g.add(k.cylinder(0.42, 0.42, 0.25, 8, k.m("stone"), 3.6, 6.5, -1.6));

  // The winding tower: four raking legs, braced, with the sheave wheel on top.
  const hx = -1.6;
  const leg = (sx: number, sz: number, t: number) => V(hx + sx * (1.3 - 0.85 * t), 6.4 * t, sz * (1.1 - 0.75 * t));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(k.beam(leg(sx, sz, 0), leg(sx, sz, 1), 0.22, timber));
  for (const t of [0.33, 0.66]) {
    for (const sz of [-1, 1]) g.add(k.beam(leg(-1, sz, t), leg(1, sz, t), 0.14, timber));
    for (const sx of [-1, 1]) g.add(k.beam(leg(sx, -1, t), leg(sx, 1, t), 0.14, timber));
  }
  for (const sz of [-1, 1]) {
    g.add(k.beam(leg(-1, sz, 0), leg(1, sz, 0.33), 0.1, timber));
    g.add(k.beam(V(hx + 0.45, 6.3, sz * 0.35), V(0.6, 2.6, sz * 0.9), 0.2, timber));
  }
  g.add(k.box(1.4, 0.15, 1.2, timber, hx, 6.45, 0));
  const sheave = wheel(k, 1.05, 8, 0.1, false);
  sheave.position.set(hx, 7.25, 0);
  g.add(sheave);
  g.add(k.box(0.04, 6.4, 0.04, k.m("iron"), hx - 1.05, 4.05, 0));
  g.add(k.box(0.7, 0.9, 0.7, k.m("iron"), hx - 1.05, 0.45, 0));

  // Coal heaped in the yard and a tub waiting to be filled.
  g.add(k.cone(1.9, 1.5, 7, k.m("coal"), -2.6, 0.75, 3.1));
  g.add(k.cone(1.1, 0.9, 6, k.m("coal"), -0.5, 0.45, 3.7));
  g.add(k.box(0.9, 0.5, 0.6, k.m("iron"), 1.4, 0.4, 2.7));
  g.add(k.box(0.8, 0.12, 0.5, k.m("coal"), 1.4, 0.7, 2.7));

  return {
    group: g,
    labelHeight: 9.6,
    chimneys: [{ at: V(3.6, 6.8, -1.6), size: 1 }],
    lanterns: [lantern(g, "#ffb35c", 14, V(0.2, 2.4, 2.6))],
    update: (_time, dt) => {
      sheave.rotation.z -= dt * 1.4;
    },
  };
}

function foundry(k: Kit): Built {
  const g = new THREE.Group();
  g.add(k.box(8.4, 3.2, 5, k.m("darkBrick"), 0, 1.6, 0));
  // Sawtooth roof: each tooth's upright face is glazed and lit from within.
  for (let i = 0; i < 4; i++) {
    const x0 = -4.2 + i * 2.1;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(2.1, 0);
    shape.lineTo(2.1, 1.3);
    shape.closePath();
    const tooth = k.extrude(shape, 5, k.m("slate"));
    tooth.position.set(x0, 3.2, -2.5);
    g.add(tooth);
    g.add(k.pane(4.6, 0.9, x0 + 2.08, 3.75, 0, Math.PI / 2, k.windowWarm));
  }
  // The furnace mouth, glowing through a stone arch.
  const surround = k.extrude(archShape(2.6, 2.7), 0.3, k.m("stone"));
  surround.position.set(0, 0, 2.5);
  g.add(surround);
  const fire = k.extrude(archShape(1.8, 2.0), 0.08, k.furnace);
  fire.position.set(0, 0, 2.78);
  g.add(fire);
  // Twin stacks rising from behind the hall.
  for (const x of [-2.8, 2.8]) {
    g.add(k.cylinder(0.38, 0.62, 9.6, 8, k.m("brick"), x, 4.8, -1.7));
    g.add(k.cylinder(0.5, 0.5, 0.3, 8, k.m("stone"), x, 9.6, -1.7));
    g.add(k.cylinder(0.47, 0.47, 0.18, 8, k.m("stone"), x, 6.2, -1.7));
  }
  // A lean-to and a stack of pig iron in the yard.
  g.add(k.box(2.2, 2.1, 3.2, k.m("timber"), 5.3, 1.05, 0.4));
  const lean = k.box(2.6, 0.12, 3.6, k.m("slate"), 5.3, 2.3, 0.4);
  lean.rotation.z = -0.25;
  g.add(lean);
  for (let i = 0; i < 3; i++) g.add(k.box(1.4, 0.16, 0.3, k.m("iron"), 3.4, 0.1 + i * 0.17, 3.4 - i * 0.05));

  const fireLight = lantern(g, "#ff7a2a", 40, V(0, 1.3, 3.8), 0.35, 16);
  return {
    group: g,
    labelHeight: 11.2,
    chimneys: [
      { at: V(-2.8, 9.9, -1.7), size: 1.2 },
      { at: V(2.8, 9.9, -1.7), size: 1.2 },
    ],
    lanterns: [{ ...fireLight, always: true }],
  };
}

function exchange(k: Kit): Built {
  const g = new THREE.Group();
  const stone = k.m("stone");
  const portland = k.m("portland");
  for (let i = 0; i < 3; i++) g.add(k.box(9.2 - i * 0.4, 0.18, 6.6 - i * 0.4, stone, 0, 0.09 + i * 0.18, 0.4));
  g.add(k.box(8, 3.6, 4.6, portland, 0, 2.34, -0.4));
  g.add(k.box(8.3, 0.25, 4.9, stone, 0, 4.2, -0.4));
  g.add(k.prism(4.9, 1.0, 8.2, k.m("slate"), 0, 4.32, -0.4, Math.PI / 2));

  // A portico of six columns under an entablature and pediment.
  for (let i = 0; i < 6; i++) {
    const x = -2.5 + i;
    g.add(k.cylinder(0.17, 0.19, 2.9, 10, portland, x, 1.99, 2.6));
    g.add(k.box(0.44, 0.14, 0.44, stone, x, 3.47, 2.6));
    g.add(k.box(0.44, 0.14, 0.44, stone, x, 0.61, 2.6));
  }
  g.add(k.box(6.3, 0.45, 1.7, portland, 0, 3.77, 2.35));
  g.add(k.prism(6.5, 1.15, 1.7, portland, 0, 4.0, 2.35));
  const clock = k.cylinder(0.3, 0.3, 0.06, 16, k.brass, 0, 4.45, 3.22);
  clock.rotation.x = Math.PI / 2;
  g.add(clock);

  // Tall sash windows and a dark door under a brass fanlight.
  for (const y of [1.6, 3.05]) {
    for (const x of [-3.4, -2.3, 2.3, 3.4]) g.add(k.pane(0.5, 0.9, x, y, 1.92));
    for (const z of [-2.0, -0.4, 1.2]) {
      g.add(k.pane(0.5, 0.9, -4.02, y, z, Math.PI / 2));
      g.add(k.pane(0.5, 0.9, 4.02, y, z, Math.PI / 2));
    }
  }
  g.add(k.box(1.0, 1.9, 0.06, k.m("darkTimber"), 0, 1.49, 1.93));
  const fan = k.cylinder(0.5, 0.5, 0.05, 12, k.brass, 0, 2.44, 1.93);
  fan.rotation.x = Math.PI / 2;
  fan.scale.set(1, 1, 0.5);
  g.add(fan);

  // The bell cupola on the ridge.
  g.add(k.box(1.3, 0.8, 1.3, portland, 0, 5.3, -0.4));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(k.cylinder(0.06, 0.06, 0.9, 6, portland, sx * 0.5, 6.15, -0.4 + sz * 0.5));
  g.add(k.box(1.45, 0.1, 1.45, stone, 0, 6.62, -0.4));
  const dome = k.mesh(new THREE.SphereGeometry(0.66, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), k.m("verdigris"), 0, 6.66, -0.4);
  g.add(dome);
  g.add(k.cone(0.07, 0.55, 6, k.brass, 0, 7.55, -0.4));
  const bell = new THREE.Group();
  bell.position.set(0, 6.5, -0.4);
  bell.add(k.cylinder(0.12, 0.3, 0.42, 12, k.brass, 0, -0.3, 0));
  g.add(bell);

  return {
    group: g,
    labelHeight: 8.8,
    chimneys: [],
    lanterns: [lantern(g, "#ffc070", 12, V(0, 2.6, 3.6))],
    update: (time) => {
      bell.rotation.z = Math.sin(time * 1.4) * 0.1;
    },
  };
}

function tavern(k: Kit): Built {
  const g = new THREE.Group();
  const plaster = k.m("plaster");
  const frame = k.m("darkTimber");
  g.add(k.box(6.2, 2.7, 3.6, plaster, 0.6, 1.35, 0));
  g.add(k.prism(4.4, 2.2, 6.8, k.m("thatch"), 0.6, 2.7, 0, Math.PI / 2));
  // Black-and-white timber framing across the front.
  for (const y of [0.07, 1.35, 2.63]) g.add(k.box(6.3, 0.14, 0.08, frame, 0.6, y, 1.82));
  for (const x of [-2.5, -1.0, 2.2, 3.7]) g.add(k.box(0.14, 2.7, 0.08, frame, x, 1.35, 1.82));
  g.add(k.beam(V(-2.5, 1.35, 1.83), V(-1.0, 2.63, 1.83), 0.1, frame));
  g.add(k.beam(V(3.7, 1.35, 1.83), V(2.2, 2.63, 1.83), 0.1, frame));

  // The brewhouse wing, gable end to the street.
  g.add(k.box(3, 2.3, 3.4, plaster, -4.1, 1.15, -0.6));
  g.add(k.prism(3.6, 1.9, 3.8, k.m("thatch"), -4.1, 2.3, -0.6));
  for (const x of [-5.55, -2.65]) g.add(k.box(0.14, 2.3, 0.08, frame, x, 1.15, 1.12));
  g.add(k.box(3.0, 0.14, 0.08, frame, -4.1, 2.25, 1.12));
  g.add(k.box(0.6, 2.4, 0.6, k.m("brick"), 3.0, 4.3, -0.4));

  // Warm windows and the door.
  for (const [x, y] of [[-1.75, 0.95], [2.95, 0.95], [-1.75, 2.0], [0.6, 2.0], [2.95, 2.0]] as const) {
    g.add(k.pane(0.85, 0.6, x, y, 1.84, 0, k.windowWarm));
  }
  g.add(k.pane(0.9, 0.6, -4.1, 1.0, 1.12, 0, k.windowWarm));
  g.add(k.box(0.9, 1.6, 0.06, frame, 0.6, 0.8, 1.85));

  // The sign of the Red Lion, swinging from an iron bracket.
  g.add(k.box(1.3, 0.08, 0.08, k.m("iron"), 4.3, 2.35, 1.5));
  const sign = new THREE.Group();
  sign.position.set(4.68, 2.3, 1.5);
  sign.add(k.box(0.04, 0.22, 0.04, k.m("iron"), -0.3, -0.11, 0));
  sign.add(k.box(0.04, 0.22, 0.04, k.m("iron"), 0.3, -0.11, 0));
  sign.add(k.box(0.86, 0.68, 0.05, k.brass, 0, -0.56, 0));
  sign.add(k.box(0.74, 0.56, 0.08, k.m("red"), 0, -0.56, 0));
  g.add(sign);

  g.add(k.box(0.2, 0.3, 0.2, k.lamp, -0.2, 2.0, 2.0));
  g.add(k.cylinder(0.3, 0.3, 0.6, 8, k.m("timber"), -0.7, 0.3, 2.4));
  g.add(k.cylinder(0.3, 0.3, 0.6, 8, k.m("timber"), -1.35, 0.3, 2.55));

  return {
    group: g,
    labelHeight: 6.8,
    chimneys: [{ at: V(3.0, 5.6, -0.4), size: 0.6 }],
    lanterns: [lantern(g, "#ffae55", 16, V(0.6, 2.2, 2.8), 0.18)],
    update: (time) => {
      sign.rotation.x = Math.sin(time * 1.3) * 0.12;
    },
  };
}

function wharf(k: Kit): Built {
  const g = new THREE.Group();
  const timber = k.m("timber");
  // The warehouse, with loading doors and a hoist beam over the quay.
  g.add(k.box(4.6, 3.4, 3.8, k.m("brick"), -2.0, 1.7, -0.6));
  g.add(k.prism(4.1, 1.3, 4.9, k.m("slate"), -2.0, 3.4, -0.6, Math.PI / 2));
  g.add(k.box(0.06, 1.3, 1.2, k.m("darkTimber"), 0.32, 2.4, -0.6));
  g.add(k.box(0.06, 1.5, 1.4, k.m("darkTimber"), 0.32, 0.75, -0.6));
  g.add(k.box(1.0, 0.12, 0.12, timber, 0.8, 3.25, -0.6));
  for (const [x, y] of [[-3.4, 1.2], [-0.6, 1.2], [-3.4, 2.5], [-2.0, 2.5], [-0.6, 2.5]] as const) g.add(k.pane(0.5, 0.6, x, y, 1.32));
  g.add(k.box(1.0, 1.6, 0.06, k.m("darkTimber"), -2.0, 0.8, 1.33));

  // A plank quay along the basin, with mooring posts.
  g.add(k.box(2.0, 0.3, 5.6, timber, 1.5, 0.12, 0.6));
  for (let i = 0; i < 10; i++) g.add(k.box(2.0, 0.02, 0.05, k.m("darkTimber"), 1.5, 0.28, -2.0 + i * 0.52));
  for (const z of [-2.0, -0.5, 1.0, 2.5]) g.add(k.cylinder(0.1, 0.1, 1.0, 6, k.m("darkTimber"), 2.45, 0.0, z));

  // The hand crane, its jib swinging out over the water.
  const crane = new THREE.Group();
  crane.position.set(2.0, 0.27, 2.6);
  crane.add(k.cylinder(0.14, 0.18, 3.2, 6, timber, 0, 1.6, 0));
  crane.add(k.beam(V(0, 0.8, 0), V(2.6, 3.4, 0), 0.14, timber));
  crane.add(k.beam(V(0, 2.9, 0), V(1.6, 2.4, 0), 0.08, timber));
  crane.add(k.box(0.03, 1.5, 0.03, k.m("iron"), 2.6, 2.65, 0));
  crane.add(k.box(0.5, 0.4, 0.5, timber, 2.6, 1.7, 0));
  g.add(crane);

  // Goods waiting on the stones.
  g.add(k.box(0.6, 0.6, 0.6, timber, -0.4, 0.3, 2.2));
  g.add(k.box(0.5, 0.5, 0.5, timber, -0.9, 0.25, 2.6));
  g.add(k.cylinder(0.28, 0.28, 0.6, 8, k.m("darkTimber"), 0.2, 0.3, 2.8));
  g.add(k.box(0.18, 0.26, 0.18, k.lamp, 0.4, 2.1, 1.4));

  return {
    group: g,
    labelHeight: 6.4,
    chimneys: [],
    lanterns: [lantern(g, "#ffb35c", 12, V(1.0, 2.2, 3.0))],
    update: (time) => {
      crane.rotation.y = 0.5 + Math.sin(time * 0.25) * 0.25;
    },
  };
}

function mill(k: Kit): Built {
  const g = new THREE.Group();
  const stone = k.m("stone");
  g.add(k.box(9, 6.4, 4.4, k.m("brick"), 0.4, 3.2, 0));
  for (const y of [1.6, 3.2, 4.8]) g.add(k.box(9.1, 0.1, 4.5, stone, 0.4, y, 0));
  g.add(k.box(9.3, 0.25, 4.7, stone, 0.4, 6.45, 0));
  g.add(k.prism(4.6, 1.4, 9.2, k.m("slate"), 0.4, 6.5, 0, Math.PI / 2));

  // Four storeys of lit windows.
  const rows = [0.85, 2.45, 4.05, 5.6];
  rows.forEach((y, row) => {
    for (let col = 0; col < 7; col++) {
      const x = -3.3 + col * 1.15;
      if (row === 0 && col === 3) continue;
      g.add(k.pane(0.6, 0.85, x, y, 2.22, 0, (row + col) % 3 === 0 ? k.window : k.windowWarm));
    }
    for (const z of [-1.2, 0, 1.2]) g.add(k.pane(0.6, 0.85, 4.92, y, z, Math.PI / 2, k.windowWarm));
  });
  g.add(k.box(1.0, 1.4, 0.06, k.m("darkTimber"), 0.15, 0.7, 2.24));

  // Stair tower and the engine chimney.
  g.add(k.box(1.6, 7.6, 1.6, k.m("brick"), 5.6, 3.8, -0.9));
  const cap = k.cone(1.25, 0.9, 4, k.m("slate"), 5.6, 8.05, -0.9);
  cap.rotation.y = Math.PI / 4;
  g.add(cap);
  g.add(k.cylinder(0.4, 0.66, 11, 8, k.m("darkBrick"), 3.6, 5.5, -3.4));
  g.add(k.cylinder(0.52, 0.52, 0.3, 8, stone, 3.6, 11.0, -3.4));

  // The waterwheel on the west wall, turning in the cut.
  const holder = new THREE.Group();
  holder.position.set(-4.75, 1.45, 0.4);
  holder.rotation.y = Math.PI / 2;
  const waterwheel = wheel(k, 1.8, 8, 0.6, true);
  holder.add(waterwheel);
  g.add(holder);
  const axle = k.cylinder(0.12, 0.12, 0.8, 6, k.m("iron"), -4.4, 1.45, 0.4);
  axle.rotation.z = Math.PI / 2;
  g.add(axle);

  return {
    group: g,
    labelHeight: 8.4,
    chimneys: [{ at: V(3.6, 11.3, -3.4), size: 1.1 }],
    lanterns: [lantern(g, "#ffb35c", 18, V(0.4, 2.2, 3.6), 0.08, 14)],
    update: (_time, dt) => {
      waterwheel.rotation.z += dt * 0.7;
    },
  };
}

export const BUILDERS: Record<LocationId, (kit: Kit) => Built> = {
  colliery,
  foundry,
  exchange,
  tavern,
  wharf,
  mill,
};

/** A narrowboat with a painted cabin and a hold of coal. */
export function narrowboat(k: Kit): THREE.Group {
  const boat = new THREE.Group();
  const outline = new THREE.Shape();
  outline.moveTo(-2.4, -0.42);
  outline.lineTo(1.7, -0.42);
  outline.quadraticCurveTo(2.5, -0.32, 2.65, 0);
  outline.quadraticCurveTo(2.5, 0.32, 1.7, 0.42);
  outline.lineTo(-2.4, 0.42);
  outline.lineTo(-2.5, 0);
  outline.closePath();
  const hull = k.extrude(outline, 0.45, k.m("boat"));
  hull.geometry.rotateX(-Math.PI / 2);
  boat.add(hull);
  boat.add(k.box(4.9, 0.08, 0.86, k.m("red"), -0.2, 0.42, 0));
  boat.add(k.box(2.2, 0.5, 0.7, k.m("cream"), -1.1, 0.7, 0));
  boat.add(k.box(2.3, 0.07, 0.78, k.m("red"), -1.1, 0.98, 0));
  boat.add(k.pane(0.3, 0.2, -0.6, 0.72, 0.36, 0, k.windowWarm));
  boat.add(k.pane(0.3, 0.2, -1.5, 0.72, 0.36, 0, k.windowWarm));
  boat.add(k.cylinder(0.05, 0.05, 0.4, 6, k.m("iron"), -1.8, 1.18, 0.15));
  const cargo = k.cone(0.75, 0.45, 6, k.m("coal"), 1.0, 0.55, 0);
  cargo.scale.set(1.5, 1, 0.5);
  boat.add(cargo);
  return boat;
}

/** Soft puffs that rise from a chimney, swell and fade, then start again. */
export class Smoke {
  private puffs: { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; age: number }[] = [];
  private static LIFE = 5.5;

  constructor(
    k: Kit,
    parent: THREE.Object3D,
    private origin: THREE.Vector3,
    private size: number,
  ) {
    const geometry = k.own(new THREE.IcosahedronGeometry(0.45, 0));
    const count = 8;
    for (let i = 0; i < count; i++) {
      const material = k.standard("#b3ada2", { transparent: true, opacity: 0, depthWrite: false, roughness: 1, emissive: "#2a2622" });
      const mesh = new THREE.Mesh(geometry, material);
      parent.add(mesh);
      this.puffs.push({ mesh, material, age: (i / count) * Smoke.LIFE });
    }
    this.update(0);
  }

  update(dt: number): void {
    for (const puff of this.puffs) {
      puff.age = (puff.age + dt) % Smoke.LIFE;
      const t = puff.age / Smoke.LIFE;
      const scale = this.size * (0.5 + t * 2.1);
      puff.mesh.position.set(
        this.origin.x + t * 1.8 * this.size,
        this.origin.y + t * 4.2 * this.size,
        this.origin.z - t * 0.6 * this.size,
      );
      puff.mesh.scale.setScalar(scale);
      puff.mesh.rotation.set(t * 2, t * 3, 0);
      puff.material.opacity = Math.sin(Math.PI * t) * 0.5;
    }
  }
}
