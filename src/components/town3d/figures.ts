import * as THREE from "three";
import type { Agent } from "../../lib/sim/types";
import { characterFor, type Character } from "./characters";
import type { Kit } from "./kit";
import { hashId } from "./layout";

/** World units per figure unit. A figure stands about 1.45 units tall before scaling. */
const FIGURE_SCALE = 1.75;
const HIP = 0.66;
const WIDTH: Record<Character["build"], number> = { slight: 0.9, average: 1, stout: 1.2, broad: 1.26 };

export interface Figure {
  group: THREE.Group;
  /** Leans and sways; holds the whole body. */
  pose: THREE.Group;
  /** Rises and falls with breath. */
  torso: THREE.Group;
  head: THREE.Group;
  arms: THREE.Group[];
  legs: THREE.Group[];
  tail: THREE.Object3D | null;
  /** Invisible, generous column used for picking. */
  hit: THREE.Mesh;
  ring: THREE.Mesh;
  marker: THREE.Mesh;
  /** Every painted part and its own colour, so the bankrupt can be greyed and restored. */
  painted: { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial }[];
  /** Where the figure is walking to. */
  target: THREE.Vector3;
  facing: number;
  /** Offsets each person's idle motion so the town does not breathe in step. */
  phase: number;
}

interface Paint {
  /** Self-light, so faces and linen stay legible at dusk. */
  glow?: number;
  metal?: boolean;
  double?: boolean;
}

/** Shapes and paints for every townsperson, shared between figures and owned by the kit. */
export class Wardrobe {
  private geometries = new Map<string, THREE.BufferGeometry>();
  private paints = new Map<string, THREE.MeshStandardMaterial>();
  private ashen = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  private ringGeometry: THREE.BufferGeometry;
  private hitGeometry: THREE.BufferGeometry;
  private markerGeometry: THREE.BufferGeometry;
  private brassRing: THREE.MeshStandardMaterial;
  private chosenRing: THREE.MeshStandardMaterial;
  private brokenRing: THREE.MeshStandardMaterial;
  private markerMaterial: THREE.MeshStandardMaterial;
  private hidden: THREE.MeshBasicMaterial;

  constructor(private kit: Kit) {
    this.ringGeometry = kit.own(new THREE.TorusGeometry(0.42, 0.045, 6, 30).rotateX(Math.PI / 2));
    this.hitGeometry = kit.own(new THREE.CylinderGeometry(0.4, 0.4, 1.6, 8).translate(0, 0.8, 0));
    this.markerGeometry = kit.own(new THREE.OctahedronGeometry(0.1, 0));
    this.brassRing = kit.standard("#d3a24a", { metalness: 0.6, roughness: 0.35, emissive: "#6b4a14", emissiveIntensity: 0.6 });
    this.chosenRing = kit.standard("#f0b95e", { emissive: "#f0b95e", emissiveIntensity: 1.6, roughness: 0.4 });
    this.brokenRing = kit.standard("#e08663", { emissive: "#5c2414", emissiveIntensity: 0.5 });
    this.markerMaterial = kit.standard("#f0b95e", { emissive: "#f0b95e", emissiveIntensity: 1.4 });
    this.hidden = kit.own(new THREE.MeshBasicMaterial({ visible: false }));
  }

  dress(agent: Agent): Figure {
    const c = characterFor(agent);
    const w = WIDTH[c.build];
    const painted: Figure["painted"] = [];
    const put = (
      parent: THREE.Object3D,
      key: string,
      make: () => THREE.BufferGeometry,
      color: string | THREE.MeshStandardMaterial,
      at: [number, number, number] = [0, 0, 0],
      paint: Paint = {},
    ): THREE.Mesh => {
      const material = typeof color === "string" ? this.paint(color, paint) : color;
      const mesh = new THREE.Mesh(this.shape(key, make), material);
      mesh.position.set(...at);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      if (typeof color === "string") painted.push({ mesh, material });
      return mesh;
    };
    const skin = { glow: 0.16 };

    const group = new THREE.Group();
    const pose = new THREE.Group();
    pose.scale.set(FIGURE_SCALE, FIGURE_SCALE * c.height, FIGURE_SCALE);
    group.add(pose);

    // ------------------------------------------------------------ legs or skirts
    const legs: THREE.Group[] = [];
    if (c.dress === "breeches") {
      for (const side of [-1, 1]) {
        const leg = new THREE.Group();
        leg.position.set(side * 0.085 * w, HIP, 0);
        put(leg, `thigh${w}`, () => new THREE.CylinderGeometry(0.07 * w, 0.056, 0.32, 8), c.legs, [0, -0.15, 0]);
        put(leg, "shin", () => new THREE.CylinderGeometry(0.055, 0.047, 0.3, 8), c.lower, [0, -0.44, 0]);
        put(leg, "shoe", () => new THREE.BoxGeometry(0.09, 0.07, 0.19), c.shoes, [0, -0.625, 0.03]);
        pose.add(leg);
        legs.push(leg);
      }
    } else {
      const skirt = c.coat === "frock" ? c.coatColor! : c.legs;
      put(pose, `skirt${w}`, () => new THREE.CylinderGeometry(0.14 * w, 0.3 * w, 0.66, 16), skirt, [0, 0.35, 0]);
      for (const side of [-1, 1]) {
        put(pose, "toe", () => new THREE.SphereGeometry(0.045, 8, 5).scale(1, 0.6, 1.5), c.shoes, [side * 0.07, 0.025, 0.27 * w]);
      }
      if (c.apron) {
        put(pose, `gownApron${w}`, () => new THREE.CylinderGeometry(0.147 * w, 0.31 * w, 0.56, 12, 1, true, -0.75, 1.5), c.apron.color, [0, 0.38, 0], { double: true });
      }
    }

    // ------------------------------------------------------------ body
    const torso = new THREE.Group();
    torso.position.y = HIP;
    pose.add(torso);
    const gown = c.dress === "gown";
    const coated = c.coat !== "none" && !gown;
    const chest = coated ? c.coatColor! : c.body;
    const front = 0.115 * w;
    put(torso, `chest${w}${gown}`, () => new THREE.CylinderGeometry(0.165 * w, (gown ? 0.125 : 0.14) * w, 0.41, 12).scale(1, 1, 0.72), chest, [0, 0.2, 0]);
    put(torso, `shoulders${w}`, () => new THREE.SphereGeometry(0.17 * w, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.34, 0.72), chest, [0, 0.39, 0]);
    if (coated) {
      // The open coat shows the waistcoat beneath.
      put(torso, `vest${w}`, () => new THREE.BoxGeometry(0.13 * w, 0.36, 0.03), c.body, [0, 0.19, front]);
      if (c.coat === "frock") {
        put(torso, `frock${w}`, () => new THREE.CylinderGeometry(0.15 * w, 0.21 * w, 0.4, 14, 1, true, 0.45, Math.PI * 2 - 0.9), c.coatColor!, [0, -0.16, 0], { double: true });
      } else if (c.coat === "tail") {
        put(torso, `tails${w}`, () => new THREE.CylinderGeometry(0.15 * w, 0.18 * w, 0.44, 12, 1, true, Math.PI - 0.8, 1.6), c.coatColor!, [0, -0.18, 0], { double: true });
      } else {
        put(torso, `jacket${w}`, () => new THREE.CylinderGeometry(0.15 * w, 0.17 * w, 0.14, 14, 1, true, 0.5, Math.PI * 2 - 1), c.coatColor!, [0, -0.05, 0], { double: true });
      }
      if (c.coat !== "jacket") {
        put(torso, "collar", () => new THREE.CylinderGeometry(0.085, 0.11, 0.09, 12, 1, true, 0.7, Math.PI * 2 - 1.4), c.coatColor!, [0, 0.43, -0.005], { double: true });
      }
      // Brass buttons down a gentleman's waistcoat.
      if (c.coat === "tail") for (const y of [0.08, 0.16, 0.24]) put(torso, "button", () => new THREE.SphereGeometry(0.011, 5, 4), this.kit.brass, [0, y, front + 0.018]);
    } else if (c.shirt !== c.body && !gown) {
      put(torso, "shirtV", () => new THREE.BoxGeometry(0.07, 0.12, 0.02), c.shirt, [0, 0.33, front + 0.005], { glow: 0.12 });
    }
    if (gown && c.coat === "frock") {
      put(torso, "pelisseCollar", () => new THREE.CylinderGeometry(0.09, 0.15 * w, 0.1, 12, 1, true, 0.6, Math.PI * 2 - 1.2), c.coatColor!, [0, 0.4, 0], { double: true });
    }
    if (gown && c.shirt !== c.body && c.neckwear === "none") {
      put(torso, "chemisette", () => new THREE.BoxGeometry(0.11, 0.1, 0.02), c.shirt, [0, 0.33, front]);
    }
    if (c.apron && !gown) {
      const leather = c.apron.leather ? { glow: 0.02 } : {};
      put(torso, `bib${w}`, () => new THREE.BoxGeometry(0.2 * w, 0.2, 0.02), c.apron.color, [0, 0.2, front + 0.01], leather);
      const skirtPart = put(torso, `apron${w}`, () => new THREE.BoxGeometry(0.26 * w, 0.46, 0.02), c.apron.color, [0, -0.18, front + 0.012], leather);
      skirtPart.rotation.x = 0.06;
    }
    if (gown && c.body !== c.shirt && c.neckwear === "fichu") {
      // A laced bodice.
      for (const y of [0.08, 0.15, 0.22]) put(torso, "lace", () => new THREE.BoxGeometry(0.06, 0.008, 0.01), "#2a1d14", [0, y, front + 0.012]);
    }
    if (c.shawl) {
      put(torso, `shawl${w}`, () => new THREE.SphereGeometry(0.2 * w, 12, 6, 0, Math.PI * 2, 0, 1.15).scale(1, 0.85, 0.78), c.shawl, [0, 0.32, 0]);
      for (const side of [-1, 1]) {
        const end = put(torso, "shawlEnd", () => new THREE.BoxGeometry(0.06, 0.22, 0.02), c.shawl, [side * 0.06, 0.2, front + 0.01]);
        end.rotation.z = side * -0.25;
      }
    }

    // Neck and what is tied round it.
    put(torso, "neck", () => new THREE.CylinderGeometry(0.042, 0.048, 0.09, 8), c.skin, [0, 0.44, 0], skin);
    const linen = { glow: 0.14 };
    if (c.neckwear === "cravat") {
      put(torso, "cravat", () => new THREE.CylinderGeometry(0.06, 0.068, 0.09, 10), c.neckColor!, [0, 0.46, 0.004], linen);
      put(torso, "cravatFall", () => new THREE.BoxGeometry(0.065, 0.12, 0.035), c.neckColor!, [0, 0.36, front + 0.012], linen);
      put(torso, "cravatKnot", () => new THREE.SphereGeometry(0.03, 6, 5), c.neckColor!, [0, 0.43, 0.075], linen);
    } else if (c.neckwear === "neckerchief") {
      put(torso, "kerchief", () => new THREE.TorusGeometry(0.058, 0.024, 6, 14).rotateX(Math.PI / 2), c.neckColor!, [0, 0.455, 0], linen);
      put(torso, "kerchiefKnot", () => new THREE.SphereGeometry(0.032, 6, 5), c.neckColor!, [0, 0.42, 0.085], linen);
      for (const side of [-1, 1]) {
        const tail = put(torso, "kerchiefTail", () => new THREE.BoxGeometry(0.034, 0.1, 0.014), c.neckColor!, [side * 0.022, 0.36, front + 0.012], linen);
        tail.rotation.z = side * 0.3;
      }
    } else if (c.neckwear === "fichu") {
      put(torso, `fichu${w}`, () => new THREE.CylinderGeometry(0.07, 0.19 * w, 0.13, 14, 1, true), c.neckColor!, [0, 0.36, 0], { ...linen, double: true });
      put(torso, "fichuV", () => new THREE.BoxGeometry(0.08, 0.11, 0.02), c.neckColor!, [0, 0.3, front + 0.008], linen);
    }

    // ------------------------------------------------------------ head
    const head = new THREE.Group();
    head.position.y = 0.44;
    torso.add(head);
    put(head, "skull", () => new THREE.SphereGeometry(0.115, 14, 10).scale(0.92, 1.08, 0.96), c.skin, [0, 0.11, 0], skin);
    for (const side of [-1, 1]) put(head, "ear", () => new THREE.SphereGeometry(0.024, 6, 5).scale(0.5, 1, 0.8), c.skin, [side * 0.104, 0.11, 0], skin);
    const nose = put(head, "nose", () => new THREE.ConeGeometry(0.019, 0.055, 5), c.skin, [0, 0.1, 0.112], skin);
    nose.rotation.x = Math.PI / 2;
    const brow = shade(c.hair.color, c.hair.style === "wig" ? 0.45 : 0.85);
    for (const side of [-1, 1]) {
      put(head, "eye", () => new THREE.SphereGeometry(0.0135, 6, 5), "#1b1411", [side * 0.038, 0.126, 0.1]);
      const b = put(head, "brow", () => new THREE.BoxGeometry(0.046, 0.011, 0.012), brow, [side * 0.038, 0.154, 0.103]);
      b.rotation.z = side * (c.smile ? -0.08 : 0.14);
    }
    if (c.smile) {
      put(head, "smile", () => new THREE.TorusGeometry(0.03, 0.0065, 4, 10, Math.PI).rotateZ(Math.PI), "#7d3f33", [0, 0.078, 0.1]);
    } else {
      put(head, "mouth", () => new THREE.BoxGeometry(0.045, 0.009, 0.01), "#7a4136", [0, 0.064, 0.102]);
    }
    if (c.blush) for (const side of [-1, 1]) put(head, "blush", () => new THREE.SphereGeometry(0.026, 6, 5).scale(1, 0.7, 0.4), "#d47f6a", [side * 0.06, 0.087, 0.088]);
    if (c.stubble) put(head, "stubble", () => new THREE.SphereGeometry(0.05, 8, 5).scale(1.45, 0.7, 0.95), mix(c.skin, c.hair.color, 0.38), [0, 0.042, 0.058]);
    if (c.soot) put(head, "soot", () => new THREE.SphereGeometry(0.03, 6, 5).scale(1, 0.75, 0.3), "#2b2522", [0.056, 0.097, 0.088]);
    if (c.sideburns) {
      for (const side of [-1, 1]) put(head, "sideburn", () => new THREE.BoxGeometry(0.04, 0.13, 0.085), shade(c.hair.color, 0.8), [side * 0.098, 0.065, 0.045]);
    }
    if (c.spectacles) {
      for (const side of [-1, 1]) put(head, "lens", () => new THREE.TorusGeometry(0.027, 0.0045, 4, 14), "#8c7a52", [side * 0.038, 0.126, 0.113], { metal: true });
      put(head, "bridge", () => new THREE.BoxGeometry(0.024, 0.004, 0.004), "#8c7a52", [0, 0.13, 0.114], { metal: true });
    }
    this.hair(c, head, put);
    this.headwear(c, head, put);

    // ------------------------------------------------------------ arms and what they carry
    const sleeve = coated ? c.coatColor! : gown ? c.body : c.shirt;
    const arms: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * (0.165 * w + 0.035), 0.36, 0);
      put(arm, `sleeve${w}`, () => new THREE.CylinderGeometry(0.05 * Math.min(w, 1.1), 0.042, 0.44, 8), sleeve, [0, -0.22, 0], sleeve === c.shirt ? { glow: 0.08 } : {});
      if (coated && c.coat !== "jacket") put(arm, "cuff", () => new THREE.CylinderGeometry(0.046, 0.05, 0.04, 8), c.shirt, [0, -0.42, 0], linen);
      put(arm, "hand", () => new THREE.SphereGeometry(0.043, 8, 6), c.skin, [0, -0.465, 0], skin);
      arm.rotation.z = side * (0.09 + (w - 1) * 0.5);
      torso.add(arm);
      arms.push(arm);
    }
    this.props(c, arms, pose, put);
    for (const arm of arms) arm.userData.rest = { x: arm.rotation.x, z: arm.rotation.z };

    const tail = c.dog ? this.dog(pose, put) : null;

    // ------------------------------------------------------------ base ring, marker, picking
    const ring = new THREE.Mesh(this.ringGeometry, this.brassRing);
    ring.position.y = 0.03;
    ring.scale.setScalar(FIGURE_SCALE);
    const marker = new THREE.Mesh(this.markerGeometry, this.markerMaterial);
    marker.scale.setScalar(FIGURE_SCALE);
    marker.visible = false;
    const hit = new THREE.Mesh(this.hitGeometry, this.hidden);
    hit.scale.setScalar(FIGURE_SCALE);
    hit.userData.agentId = agent.id;
    group.add(ring, marker, hit);

    return {
      group,
      pose,
      torso,
      head,
      arms,
      legs,
      tail,
      hit,
      ring,
      marker,
      painted,
      target: new THREE.Vector3(),
      facing: 0,
      phase: (hashId(agent.id) % 1000) / 37,
    };
  }

  /** Brass ring for the living, ember when chosen; the bankrupt fade to ash and stoop. */
  look(figure: Figure, agent: Agent, selected: boolean): void {
    const broke = agent.status === "bankrupt";
    for (const { mesh, material } of figure.painted) mesh.material = broke ? this.ash(material) : material;
    figure.ring.material = selected ? this.chosenRing : broke ? this.brokenRing : this.brassRing;
    figure.ring.scale.setScalar(FIGURE_SCALE * (selected ? 1.18 : 1));
    figure.marker.visible = selected;
    figure.pose.rotation.x = broke ? 0.1 : 0;
    figure.head.rotation.x = broke ? 0.3 : 0;
    figure.head.userData.stoop = broke ? 0.3 : 0;
  }

  /**
   * Breathing, a slow sway, the odd glance about; arms and legs swing when walking.
   * `time` stands still when the reader prefers reduced motion.
   */
  animate(figure: Figure, time: number, walking: boolean): void {
    const t = time + figure.phase;
    figure.torso.scale.y = 1 + Math.sin(t * 1.7) * 0.016;
    figure.pose.rotation.z = Math.sin(t * 0.55) * 0.02;
    const glance = Math.sin(t * 0.23);
    figure.head.rotation.y = glance * glance * glance * 0.6;
    figure.head.rotation.x = (figure.head.userData.stoop ?? 0) + Math.sin(t * 0.43) * 0.04;
    const stride = walking ? Math.sin(time * 9 + figure.phase) * 0.5 : 0;
    figure.arms.forEach((arm, i) => {
      const rest = arm.userData.rest as { x: number; z: number };
      const side = i === 0 ? 1 : -1;
      const free = arm.userData.holding ? 0.25 : 1;
      arm.rotation.x = rest.x + (stride * side + Math.sin(t * 1.7 + i) * 0.03) * free;
    });
    figure.legs.forEach((leg, i) => {
      leg.rotation.x = stride * (i === 0 ? -0.8 : 0.8);
    });
    if (figure.tail) figure.tail.rotation.y = Math.sin(time * 8 + figure.phase) * 0.6;
    if (figure.marker.visible) {
      figure.marker.rotation.y = time * 1.8;
      figure.marker.position.y = 1.5 * FIGURE_SCALE + 0.35 + Math.sin(time * 2.4) * 0.08;
    }
  }

  // ---------------------------------------------------------------- parts

  private hair(c: Character, head: THREE.Group, put: Put): void {
    const color = c.hair.color;
    const hatted = c.headwear !== "none";
    switch (c.hair.style) {
      case "swept":
        put(head, "hairSwept", () => new THREE.SphereGeometry(0.124, 12, 8).scale(0.98, 1, 1), color, [0, 0.145, -0.028]);
        for (const side of [-1, 1]) put(head, "hairPuff", () => new THREE.SphereGeometry(0.05, 7, 5), color, [side * 0.097, 0.12, -0.035]);
        put(head, "hairNape", () => new THREE.SphereGeometry(0.075, 8, 6), color, [0, 0.07, -0.07]);
        break;
      case "wavy":
        put(head, "hairWavy", () => new THREE.SphereGeometry(0.13, 12, 8), color, [0, 0.14, -0.03]);
        for (const side of [-1, 1]) put(head, "hairWave", () => new THREE.SphereGeometry(0.058, 7, 5), color, [side * 0.1, 0.15, -0.005]);
        put(head, "hairNape", () => new THREE.SphereGeometry(0.075, 8, 6), color, [0, 0.07, -0.07]);
        break;
      case "wig":
        put(head, "wig", () => new THREE.SphereGeometry(0.125, 12, 8), color, [0, 0.135, -0.03], { glow: 0.12 });
        for (const side of [-1, 1]) {
          for (const y of [0.115, 0.06]) {
            put(head, "wigRoll", () => new THREE.CylinderGeometry(0.027, 0.027, 0.1, 8).rotateX(Math.PI / 2), color, [side * 0.113, y, -0.015], { glow: 0.12 });
          }
        }
        put(head, "queueBow", () => new THREE.BoxGeometry(0.07, 0.03, 0.016), "#121214", [0, 0.05, -0.128]);
        put(head, "queue", () => new THREE.CylinderGeometry(0.016, 0.01, 0.1, 6), color, [0, -0.005, -0.128], { glow: 0.12 });
        break;
      case "tucked":
        put(head, "hairTucked", () => new THREE.SphereGeometry(0.12, 12, 8), color, [0, 0.13, -0.03]);
        break;
      case "curls": {
        if (!hatted) put(head, "hairCap", () => new THREE.SphereGeometry(0.122, 12, 8), color, [0, 0.14, -0.025]);
        else put(head, "hairTucked", () => new THREE.SphereGeometry(0.12, 12, 8), color, [0, 0.13, -0.03]);
        // Curls tumble about the brow and ears, and out from under a cap.
        const curls: [number, number, number][] = c.headwear === "flatCap"
          ? [[-0.112, 0.12, 0.0], [0.112, 0.12, 0.0], [-0.105, 0.065, -0.03], [0.105, 0.065, -0.03], [-0.08, 0.12, -0.08], [0.08, 0.12, -0.08], [0, 0.09, -0.11]]
          : hatted
          ? [[-0.085, 0.195, 0.05], [0.085, 0.195, 0.05], [-0.112, 0.13, 0.0], [0.112, 0.13, 0.0], [-0.04, 0.215, 0.065], [0.04, 0.215, 0.065], [-0.105, 0.07, -0.03], [0.105, 0.07, -0.03]]
          : [
              [-0.08, 0.21, 0.06], [0, 0.23, 0.07], [0.08, 0.21, 0.06], [-0.11, 0.16, 0.02], [0.11, 0.16, 0.02],
              [-0.06, 0.25, -0.02], [0.06, 0.25, -0.02], [-0.12, 0.1, -0.03], [0.12, 0.1, -0.03], [0, 0.2, -0.1],
              [-0.08, 0.12, -0.1], [0.08, 0.12, -0.1],
            ];
        for (const at of curls) put(head, "curl", () => new THREE.IcosahedronGeometry(0.038, 0), color, at);
        break;
      }
    }
  }

  private headwear(c: Character, head: THREE.Group, put: Put): void {
    const color = c.headwearColor ?? "#1a1a1c";
    const linen = { glow: 0.14 };
    switch (c.headwear) {
      case "flatCap": {
        put(head, "capCrown", () => new THREE.SphereGeometry(0.14, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.06, 0.55, 1.14), color, [0, 0.17, -0.005]);
        put(head, "capBand", () => new THREE.CylinderGeometry(0.125, 0.125, 0.035, 12), color, [0, 0.165, 0]);
        const brim = put(head, "capBrim", () => new THREE.BoxGeometry(0.17, 0.014, 0.085), shade(color, 0.85), [0, 0.168, 0.125]);
        brim.rotation.x = 0.22;
        break;
      }
      case "mobCap": {
        put(head, "mobCrown", () => new THREE.SphereGeometry(0.14, 12, 8).scale(1.08, 0.78, 1.02), color, [0, 0.215, -0.05], linen);
        const frill = put(head, "mobFrill", () => new THREE.TorusGeometry(0.125, 0.03, 5, 22, Math.PI * 1.25), color, [0, 0.12, 0.0], linen);
        frill.rotation.set(-0.35, 0, -Math.PI * 0.125);
        put(head, "mobBand", () => new THREE.TorusGeometry(0.128, 0.01, 4, 20).rotateX(Math.PI / 2), "#b9ad94", [0, 0.2, -0.04]);
        break;
      }
      case "headscarf": {
        put(head, "scarf", () => new THREE.SphereGeometry(0.132, 12, 8).scale(1.02, 0.88, 1.04), color, [0, 0.185, -0.045], linen);
        put(head, "scarfKnot", () => new THREE.SphereGeometry(0.036, 6, 5), color, [0, 0.07, -0.125], linen);
        for (const side of [-1, 1]) {
          const end = put(head, "scarfEnd", () => new THREE.BoxGeometry(0.03, 0.08, 0.015), color, [side * 0.02, 0.025, -0.13], linen);
          end.rotation.z = side * 0.35;
        }
        break;
      }
      case "bonnet": {
        put(head, "bonnetCrown", () => new THREE.SphereGeometry(0.132, 12, 8), color, [0, 0.15, -0.05]);
        put(head, "bonnetBrim", () => new THREE.CylinderGeometry(0.15, 0.185, 0.15, 18, 1, true).rotateX(Math.PI / 2), color, [0, 0.125, 0.05], { double: true });
        put(head, "bonnetRuffle", () => new THREE.TorusGeometry(0.18, 0.02, 5, 22), shade(color, 1.25), [0, 0.125, 0.125]);
        put(head, "bonnetTie", () => new THREE.BoxGeometry(0.12, 0.016, 0.016), shade(color, 1.2), [0, 0.005, 0.06]);
        for (const side of [-1, 1]) {
          const bow = put(head, "bonnetBow", () => new THREE.BoxGeometry(0.05, 0.035, 0.02), shade(color, 1.2), [side * 0.14, 0.03, 0.0]);
          bow.rotation.z = side * 0.5;
        }
        break;
      }
      case "tricorne":
        put(head, "tricorne", () => new THREE.CylinderGeometry(0.2, 0.17, 0.07, 3), color, [0, 0.235, 0]);
        break;
      case "topHat":
        put(head, "hatBrim", () => new THREE.CylinderGeometry(0.17, 0.17, 0.015, 14), color, [0, 0.215, 0]);
        put(head, "hatCrown", () => new THREE.CylinderGeometry(0.1, 0.095, 0.2, 12), color, [0, 0.32, 0]);
        break;
      case "none":
        break;
    }
  }

  private props(c: Character, [left, right]: THREE.Group[], pose: THREE.Group, put: Put): void {
    const hand = -0.465;
    const wood = "#6a4a2c";
    const iron = "#3a3c3f";
    right!.userData.holding = true;
    switch (c.prop) {
      case "lantern": {
        right!.rotation.x = -0.12;
        put(right!, "bail", () => new THREE.TorusGeometry(0.03, 0.006, 4, 10, Math.PI), iron, [0, hand - 0.03, 0], { metal: true });
        put(right!, "lanternFrame", () => new THREE.BoxGeometry(0.08, 0.12, 0.08), iron, [0, hand - 0.11, 0], { metal: true });
        put(right!, "lanternGlow", () => new THREE.BoxGeometry(0.062, 0.09, 0.09), this.kit.lamp, [0, hand - 0.11, 0]);
        put(right!, "lanternGlowSide", () => new THREE.BoxGeometry(0.09, 0.09, 0.062), this.kit.lamp, [0, hand - 0.11, 0]);
        put(right!, "lanternCap", () => new THREE.ConeGeometry(0.06, 0.05, 4).rotateY(Math.PI / 4), iron, [0, hand - 0.035, 0], { metal: true });
        break;
      }
      case "pick":
        put(right!, "pickHandle", () => new THREE.CylinderGeometry(0.02, 0.022, 0.46, 6), wood, [0, hand - 0.21, 0.01]);
        put(right!, "pickHead", () => new THREE.BoxGeometry(0.36, 0.045, 0.045), iron, [0, hand - 0.44, 0.01], { metal: true });
        for (const side of [-1, 1]) {
          const point = put(right!, "pickPoint", () => new THREE.ConeGeometry(0.023, 0.08, 4), iron, [side * 0.21, hand - 0.44, 0.01], { metal: true });
          point.rotation.z = side * -Math.PI / 2;
        }
        break;
      case "hammer":
        put(right!, "hammerHandle", () => new THREE.CylinderGeometry(0.014, 0.016, 0.34, 6), wood, [0, hand - 0.15, 0.01]);
        put(right!, "hammerHead", () => new THREE.BoxGeometry(0.13, 0.06, 0.06), iron, [0, hand - 0.31, 0.01], { metal: true });
        break;
      case "plans": {
        right!.rotation.x = -0.45;
        const roll = put(right!, "plans", () => new THREE.CylinderGeometry(0.03, 0.03, 0.32, 8).rotateZ(Math.PI / 2), "#e2d6b8", [-0.05, hand, 0.03], { glow: 0.14 });
        roll.rotation.y = 0.4;
        put(roll, "plansTie", () => new THREE.CylinderGeometry(0.032, 0.032, 0.02, 8).rotateZ(Math.PI / 2), "#7a2b22", [0, 0, 0]);
        break;
      }
      case "newspaper": {
        right!.rotation.x = -0.85;
        left!.rotation.x = -0.85;
        left!.userData.holding = true;
        const paper = put(right!, "paper", () => new THREE.BoxGeometry(0.26, 0.2, 0.008), "#ddd3bc", [-0.12, hand + 0.02, 0.06], { glow: 0.16 });
        paper.rotation.set(0.75, 0, 0);
        for (const y of [-0.05, 0, 0.05]) put(paper, "print", () => new THREE.BoxGeometry(0.2, 0.012, 0.002), "#4a4236", [0, y, 0.005]);
        break;
      }
      case "shuttle": {
        right!.rotation.x = -0.35;
        const shuttle = put(right!, "shuttle", () => new THREE.CylinderGeometry(0.02, 0.02, 0.14, 6).rotateZ(Math.PI / 2), "#9a6a3a", [0, hand - 0.02, 0.03]);
        for (const side of [-1, 1]) {
          const tip = put(shuttle, "shuttleTip", () => new THREE.ConeGeometry(0.02, 0.05, 6), "#9a6a3a", [side * 0.095, 0, 0]);
          tip.rotation.z = side * -Math.PI / 2;
        }
        break;
      }
      case "boathook": {
        right!.rotation.set(-0.2, 0, 0.32);
        const x = 0.165 * WIDTH[c.build] + 0.2;
        put(pose, "pole", () => new THREE.CylinderGeometry(0.016, 0.016, 1.78, 6), wood, [x, 0.89, 0.06]);
        put(pose, "hook", () => new THREE.TorusGeometry(0.04, 0.011, 4, 10, Math.PI * 1.2), iron, [x + 0.04, 1.79, 0.06], { metal: true });
        put(pose, "spike", () => new THREE.ConeGeometry(0.014, 0.08, 4), iron, [x, 1.82, 0.06], { metal: true });
        break;
      }
      case "cloth": {
        right!.rotation.set(-0.35, 0, 0.18);
        const bolt = put(right!, "bolt", () => new THREE.CylinderGeometry(0.07, 0.07, 0.36, 12).rotateX(Math.PI / 2), "#e4dbc6", [-0.04, hand + 0.16, 0.05], { glow: 0.14 });
        put(bolt, "boltStripe", () => new THREE.CylinderGeometry(0.072, 0.072, 0.05, 12).rotateX(Math.PI / 2), "#3e5a78", [0, 0, 0.08]);
        put(bolt, "boltStripe", () => new THREE.CylinderGeometry(0.072, 0.072, 0.05, 12).rotateX(Math.PI / 2), "#3e5a78", [0, 0, -0.08]);
        break;
      }
      case "tankard": {
        right!.rotation.x = -0.75;
        const tankard = put(right!, "tankard", () => new THREE.CylinderGeometry(0.042, 0.047, 0.1, 10), "#8d9297", [0, hand - 0.02, 0.04], { metal: true });
        tankard.rotation.x = 0.75;
        put(tankard, "froth", () => new THREE.CylinderGeometry(0.039, 0.039, 0.014, 10), "#eadfc3", [0, 0.054, 0], { glow: 0.12 });
        put(tankard, "tankardHandle", () => new THREE.TorusGeometry(0.03, 0.008, 4, 8, Math.PI).rotateZ(-Math.PI / 2), "#8d9297", [0.045, 0, 0], { metal: true });
        break;
      }
      case "cane": {
        right!.rotation.set(-0.15, 0, 0.2);
        const cane = new THREE.Group();
        cane.position.set(0, hand, 0.02);
        cane.rotation.set(0.15, 0, -0.2);
        right!.add(cane);
        put(cane, "cane", () => new THREE.CylinderGeometry(0.011, 0.011, 0.6, 6), "#1c1410", [0, -0.29, 0]);
        put(cane, "caneKnob", () => new THREE.SphereGeometry(0.024, 8, 6), this.kit.brass, [0, 0.01, 0]);
        break;
      }
    }
    if (c.second === "ledger") {
      left!.rotation.z = -0.32;
      left!.userData.holding = true;
      put(left!, "ledger", () => new THREE.BoxGeometry(0.04, 0.2, 0.16), "#6a2420", [0.055, -0.26, 0.02]);
      put(left!, "ledgerPages", () => new THREE.BoxGeometry(0.03, 0.18, 0.165), "#d8cdb2", [0.055, -0.26, 0.02], { glow: 0.1 });
    } else if (c.second === "bobbin") {
      put(left!, "bobbin", () => new THREE.CylinderGeometry(0.03, 0.03, 0.07, 10), "#ece4d2", [0, -0.5, 0.01], { glow: 0.14 });
      for (const y of [-0.465, -0.535]) put(left!, "bobbinEnd", () => new THREE.CylinderGeometry(0.035, 0.035, 0.01, 10), "#8a5e34", [0, y, 0.01]);
    }
  }

  /** Tobias's dog, a brown-and-white terrier with a busy tail. */
  private dog(pose: THREE.Group, put: Put): THREE.Object3D {
    const dog = new THREE.Group();
    dog.position.set(-0.42, 0, 0.2);
    dog.rotation.y = -Math.PI / 2 + 0.5;
    pose.add(dog);
    const coat = "#7a5534";
    put(dog, "dogBody", () => new THREE.SphereGeometry(0.09, 10, 7).scale(1.7, 0.9, 0.85), coat, [0, 0.2, 0]);
    put(dog, "dogPatch", () => new THREE.SphereGeometry(0.06, 8, 6).scale(1.2, 0.8, 0.9), "#e2d6bf", [0.07, 0.19, 0.035], { glow: 0.1 });
    put(dog, "dogHead", () => new THREE.SphereGeometry(0.07, 9, 7), coat, [0.17, 0.3, 0]);
    put(dog, "dogMuzzle", () => new THREE.BoxGeometry(0.075, 0.045, 0.055), "#e2d6bf", [0.235, 0.28, 0], { glow: 0.1 });
    put(dog, "dogNose", () => new THREE.SphereGeometry(0.014, 6, 5), "#111", [0.275, 0.29, 0]);
    for (const side of [-1, 1]) {
      put(dog, "dogEye", () => new THREE.SphereGeometry(0.01, 5, 4), "#111", [0.22, 0.32, side * 0.03]);
      const ear = put(dog, "dogEar", () => new THREE.BoxGeometry(0.03, 0.05, 0.018), "#3e2a1a", [0.15, 0.36, side * 0.045]);
      ear.rotation.x = side * 0.4;
      for (const end of [-1, 1]) put(dog, "dogLeg", () => new THREE.CylinderGeometry(0.02, 0.018, 0.16, 6), coat, [end * 0.09, 0.08, side * 0.042]);
    }
    const tail = new THREE.Group();
    tail.position.set(-0.15, 0.25, 0);
    const stub = put(tail, "dogTail", () => new THREE.CylinderGeometry(0.014, 0.008, 0.12, 5), coat, [-0.03, 0.05, 0]);
    stub.rotation.z = 0.6;
    dog.add(tail);
    return tail;
  }

  // ---------------------------------------------------------------- resources

  private shape(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let geometry = this.geometries.get(key);
    if (!geometry) this.geometries.set(key, (geometry = this.kit.own(make())));
    return geometry;
  }

  private paint(color: string, { glow, metal = false, double = false }: Paint): THREE.MeshStandardMaterial {
    const lightness = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l;
    const intensity = glow ?? 0.06 + lightness * 0.06;
    const key = `${color}|${intensity.toFixed(3)}|${metal}|${double}`;
    let material = this.paints.get(key);
    if (!material) {
      material = this.kit.standard(color, {
        roughness: metal ? 0.4 : 0.82,
        metalness: metal ? 0.6 : 0.02,
        emissive: color,
        emissiveIntensity: intensity,
        side: double ? THREE.DoubleSide : THREE.FrontSide,
      });
      this.paints.set(key, material);
    }
    return material;
  }

  private ash(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    let grey = this.ashen.get(material);
    if (!grey) {
      const hsl = material.color.getHSL({ h: 0, s: 0, l: 0 });
      grey = material.clone();
      this.kit.own(grey);
      grey.color.setHSL(hsl.h, hsl.s * 0.12, hsl.l * 0.75);
      grey.emissive.copy(grey.color);
      this.ashen.set(material, grey);
    }
    return grey;
  }
}

type Put = (
  parent: THREE.Object3D,
  key: string,
  make: () => THREE.BufferGeometry,
  color: string | THREE.MeshStandardMaterial,
  at?: [number, number, number],
  paint?: Paint,
) => THREE.Mesh;

function shade(color: string, factor: number): string {
  const c = new THREE.Color(color);
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

function mix(a: string, b: string, amount: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), amount).getHexString()}`;
}
