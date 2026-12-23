import * as THREE from "three";

interface Disposable {
  dispose(): void;
}

/** The diorama's palette: soot, slate, brick and brass, lit by lanterns and furnaces. */
const COLORS = {
  brick: "#5c3427",
  darkBrick: "#3f2a24",
  stone: "#5a5750",
  portland: "#8a8170",
  timber: "#5d4632",
  darkTimber: "#2e231b",
  slate: "#2b3237",
  thatch: "#3b3029",
  plaster: "#8f8570",
  iron: "#2a2c2e",
  coal: "#121314",
  verdigris: "#4f6f63",
  red: "#7e2620",
  cream: "#a99a7c",
  boat: "#2c4636",
} as const;

export type MaterialName = keyof typeof COLORS;

/**
 * Builds and owns every geometry, material and texture of the scene,
 * so that a single call can return all of it to the GPU.
 */
export class Kit {
  private owned = new Set<Disposable>();
  readonly materials: Record<MaterialName, THREE.MeshStandardMaterial>;
  /** Window glass. Its glow follows the time of day. */
  readonly window: THREE.MeshStandardMaterial;
  readonly windowWarm: THREE.MeshStandardMaterial;
  /** Street lanterns and door lamps. */
  readonly lamp: THREE.MeshStandardMaterial;
  readonly furnace: THREE.MeshStandardMaterial;
  readonly brass: THREE.MeshStandardMaterial;

  constructor() {
    this.materials = Object.fromEntries(
      Object.entries(COLORS).map(([name, color]) => [name, this.standard(color)]),
    ) as Record<MaterialName, THREE.MeshStandardMaterial>;
    this.window = this.glow("#2f3840", "#f0b95e", 0.3);
    this.windowWarm = this.glow("#3a3328", "#e8a04a", 0.35);
    this.lamp = this.glow("#4a3a20", "#ffbf66", 1.2);
    this.furnace = this.glow("#5a2a10", "#ff6a1f", 2.4);
    this.brass = this.own(
      new THREE.MeshStandardMaterial({ color: "#d3a24a", metalness: 0.65, roughness: 0.38, flatShading: true }),
    );
  }

  own<T extends Disposable>(thing: T): T {
    this.owned.add(thing);
    return thing;
  }

  standard(color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) {
    return this.own(new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0.04, flatShading: true, ...extra }));
  }

  glow(color: THREE.ColorRepresentation, emissive: THREE.ColorRepresentation, intensity: number) {
    return this.standard(color, { emissive, emissiveIntensity: intensity, roughness: 0.5 });
  }

  m(name: MaterialName): THREE.MeshStandardMaterial {
    return this.materials[name];
  }

  mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
    const mesh = new THREE.Mesh(this.own(geometry), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
    return this.mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }

  cylinder(top: number, bottom: number, h: number, segments: number, material: THREE.Material, x = 0, y = 0, z = 0) {
    return this.mesh(new THREE.CylinderGeometry(top, bottom, h, segments), material, x, y, z);
  }

  cone(radius: number, h: number, segments: number, material: THREE.Material, x = 0, y = 0, z = 0) {
    return this.mesh(new THREE.ConeGeometry(radius, h, segments), material, x, y, z);
  }

  /** A gable roof or pediment: a triangle of the given width and height, extruded `depth` along z. */
  prism(width: number, height: number, depth: number, material: THREE.Material, x = 0, y = 0, z = 0, turn = 0) {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, 0);
    shape.lineTo(width / 2, 0);
    shape.lineTo(0, height);
    shape.closePath();
    const mesh = this.extrude(shape, depth, material);
    mesh.geometry.translate(0, 0, -depth / 2);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    return mesh;
  }

  extrude(shape: THREE.Shape, depth: number, material: THREE.Material): THREE.Mesh {
    return this.mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 }), material);
  }

  /** A square timber or iron bar running from one point to another. */
  beam(from: THREE.Vector3, to: THREE.Vector3, thickness: number, material: THREE.Material): THREE.Mesh {
    const length = from.distanceTo(to);
    const mesh = this.box(thickness, length, thickness, material);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    return mesh;
  }

  /** A pane of glass set into a wall facing +z (or turned to face another way). */
  pane(w: number, h: number, x: number, y: number, z: number, turn = 0, material = this.window): THREE.Mesh {
    const mesh = this.box(w, h, 0.06, material, x, y, z);
    mesh.rotation.y = turn;
    mesh.castShadow = false;
    return mesh;
  }

  canvasTexture(size: number, paint: (context: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (context) paint(context, size);
    const texture = this.own(new THREE.CanvasTexture(canvas));
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  dispose(): void {
    for (const thing of this.owned) thing.dispose();
    this.owned.clear();
  }
}

/** A small seeded random source, so the trees grow in the same places on every visit. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
