import * as THREE from "three";
import type { Agent } from "../../lib/sim/types";
import type { Kit } from "./kit";
import { hashId, hatFor, type HatStyle } from "./layout";

const COATS = ["#3f4c3b", "#5a2f2a", "#2f3b50", "#4c3b2a", "#3c3f45", "#5b4a2e", "#46324a", "#2f4a48"];
const FIGURE_SCALE = 1.7;

export interface Figure {
  group: THREE.Group;
  /** Invisible, generous column used for picking. */
  hit: THREE.Mesh;
  body: THREE.Mesh;
  head: THREE.Mesh;
  hat: THREE.Group;
  ring: THREE.Mesh;
  marker: THREE.Mesh;
  coat: THREE.MeshStandardMaterial;
  /** Where the figure is walking to. */
  target: THREE.Vector3;
  facing: number;
}

/** Shared shapes and paints for every townsperson. */
export class Wardrobe {
  private body: THREE.BufferGeometry;
  private shoulders: THREE.BufferGeometry;
  private head: THREE.BufferGeometry;
  private ringGeometry: THREE.BufferGeometry;
  private hitGeometry: THREE.BufferGeometry;
  private markerGeometry: THREE.BufferGeometry;
  private hats: Record<HatStyle, { geometry: THREE.BufferGeometry; y: number; z?: number; scale?: [number, number, number] }[]>;
  private coats: THREE.MeshStandardMaterial[];
  private skin: THREE.MeshStandardMaterial;
  private felt: THREE.MeshStandardMaterial;
  private ash: THREE.MeshStandardMaterial;
  private ashSkin: THREE.MeshStandardMaterial;
  private brassRing: THREE.MeshStandardMaterial;
  private chosenRing: THREE.MeshStandardMaterial;
  private brokenRing: THREE.MeshStandardMaterial;
  private markerMaterial: THREE.MeshStandardMaterial;
  private hidden: THREE.MeshBasicMaterial;

  constructor(k: Kit) {
    this.body = k.own(new THREE.CylinderGeometry(0.2, 0.36, 0.95, 7).translate(0, 0.5, 0));
    this.shoulders = k.own(new THREE.SphereGeometry(0.22, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.96, 0));
    this.head = k.own(new THREE.IcosahedronGeometry(0.17, 1).translate(0, 1.2, 0));
    this.ringGeometry = k.own(new THREE.TorusGeometry(0.46, 0.055, 6, 28).rotateX(Math.PI / 2));
    this.hitGeometry = k.own(new THREE.CylinderGeometry(0.5, 0.5, 1.8, 8).translate(0, 0.85, 0));
    this.markerGeometry = k.own(new THREE.OctahedronGeometry(0.15, 0));
    const own = (geometry: THREE.BufferGeometry) => k.own(geometry);
    this.hats = {
      topHat: [
        { geometry: own(new THREE.CylinderGeometry(0.25, 0.25, 0.03, 12)), y: 1.33 },
        { geometry: own(new THREE.CylinderGeometry(0.14, 0.13, 0.32, 10)), y: 1.5 },
      ],
      cap: [
        { geometry: own(new THREE.SphereGeometry(0.18, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)), y: 1.28, scale: [1.1, 0.7, 1.1] },
        { geometry: own(new THREE.BoxGeometry(0.22, 0.025, 0.14)), y: 1.29, z: 0.15 },
      ],
      tricorne: [{ geometry: own(new THREE.CylinderGeometry(0.3, 0.26, 0.12, 3)), y: 1.36 }],
      bonnet: [{ geometry: own(new THREE.SphereGeometry(0.21, 8, 5, 0, Math.PI * 2, 0, Math.PI / 1.7)), y: 1.2 }],
      brim: [
        { geometry: own(new THREE.CylinderGeometry(0.32, 0.32, 0.025, 12)), y: 1.32 },
        { geometry: own(new THREE.CylinderGeometry(0.14, 0.17, 0.14, 10)), y: 1.4 },
      ],
    };
    this.coats = COATS.map((color) => k.standard(color, { roughness: 0.92 }));
    this.skin = k.standard("#c39a76", { roughness: 0.8 });
    this.felt = k.standard("#18191b");
    this.ash = k.standard("#3b3a38", { roughness: 1 });
    this.ashSkin = k.standard("#6f6358", { roughness: 1 });
    this.brassRing = k.standard("#d3a24a", { metalness: 0.6, roughness: 0.35, emissive: "#6b4a14", emissiveIntensity: 0.6 });
    this.chosenRing = k.standard("#f0b95e", { emissive: "#f0b95e", emissiveIntensity: 1.6, roughness: 0.4 });
    this.brokenRing = k.standard("#e08663", { emissive: "#5c2414", emissiveIntensity: 0.5 });
    this.markerMaterial = k.standard("#f0b95e", { emissive: "#f0b95e", emissiveIntensity: 1.4 });
    this.hidden = k.own(new THREE.MeshBasicMaterial({ visible: false }));
  }

  dress(agent: Agent): Figure {
    const group = new THREE.Group();
    group.scale.setScalar(FIGURE_SCALE);
    const coat = this.coats[hashId(agent.id) % this.coats.length]!;
    const body = new THREE.Mesh(this.body, coat);
    const shoulders = new THREE.Mesh(this.shoulders, coat);
    body.add(shoulders);
    const head = new THREE.Mesh(this.head, this.skin);
    const hat = new THREE.Group();
    for (const part of this.hats[hatFor(agent.profession)]) {
      const mesh = new THREE.Mesh(part.geometry, this.felt);
      mesh.position.set(0, part.y, part.z ?? 0);
      if (part.scale) mesh.scale.set(...part.scale);
      hat.add(mesh);
    }
    const ring = new THREE.Mesh(this.ringGeometry, this.brassRing);
    ring.position.y = 0.03;
    const marker = new THREE.Mesh(this.markerGeometry, this.markerMaterial);
    marker.position.y = 1.95;
    marker.visible = false;
    const hit = new THREE.Mesh(this.hitGeometry, this.hidden);
    hit.userData.agentId = agent.id;
    for (const mesh of [body, shoulders, head, ...hat.children]) {
      mesh.castShadow = true;
      (mesh as THREE.Mesh).receiveShadow = true;
    }
    group.add(body, head, hat, ring, marker, hit);
    return { group, hit, body, head, hat, ring, marker, coat, target: new THREE.Vector3(), facing: 0 };
  }

  /** Brass ring for the living, ember when chosen, rust and ash for the bankrupt. */
  look(figure: Figure, agent: Agent, selected: boolean): void {
    const broke = agent.status === "bankrupt";
    const coat = broke ? this.ash : figure.coat;
    figure.body.material = coat;
    (figure.body.children[0] as THREE.Mesh).material = coat;
    figure.head.material = broke ? this.ashSkin : this.skin;
    figure.ring.material = selected ? this.chosenRing : broke ? this.brokenRing : this.brassRing;
    figure.ring.scale.setScalar(selected ? 1.15 : 1);
    figure.marker.visible = selected;
    // The bankrupt stoop a little.
    figure.body.scale.y = broke ? 0.9 : 1;
    figure.head.position.y = broke ? -0.09 : 0;
    figure.hat.position.y = broke ? -0.09 : 0;
  }
}
