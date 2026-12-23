import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { PHASES } from "../../lib/sim/calendar";
import type { Agent, Location, LocationId } from "../../lib/sim/types";
import { BUILDERS, narrowboat, Smoke, type Lantern } from "./buildings";
import { Wardrobe, type Figure } from "./figures";
import { Kit } from "./kit";
import { buildRoutes, centerOf, standingSlots, waterOf, type Point } from "./layout";
import { buildLand, WATER_LEVEL } from "./terrain";

export type Phase = (typeof PHASES)[number];

export interface SceneEvents {
  selectAgent: (id: string) => void;
  selectPlace: (id: LocationId) => void;
  /** WebGL went away: the caller should fall back to the survey sheet. */
  fail: () => void;
}

const BACKGROUND = "#14191e";

interface Light {
  sky: number;
  sun: number;
  sunColor: THREE.Color;
  sunFrom: THREE.Vector3;
  windows: number;
  lamps: number;
  lanterns: number;
}

/** Soft daylight under a smoky sky, then lamplight after dark. */
const DAYLIGHT: Record<Phase, Light> = {
  Morning: light(1.45, 2.3, "#ffd6a6", [-0.7, 0.55, 0.45], 0.3, 0.45, 0.3),
  Midday: light(1.75, 2.9, "#fff0da", [-0.15, 0.9, 0.4], 0.14, 0.25, 0.18),
  Afternoon: light(1.35, 2.3, "#ffc184", [0.7, 0.5, 0.5], 0.55, 0.7, 0.5),
  Evening: light(0.62, 0.85, "#8ea4c8", [0.45, 0.75, -0.5], 1.8, 2.4, 1.0),
};

function light(
  sky: number,
  sun: number,
  color: string,
  from: [number, number, number],
  windows: number,
  lamps: number,
  lanterns: number,
): Light {
  return { sky, sun, sunColor: new THREE.Color(color), sunFrom: new THREE.Vector3(...from).normalize(), windows, lamps, lanterns };
}

const LABEL = {
  idle: "pointer-events-auto w-max rounded-sm bg-slate/90 px-2 py-0.5 text-center leading-tight text-linen shadow-md shadow-black/40 hover:bg-lift",
  chosen: "pointer-events-auto w-max rounded-sm bg-brass px-2 py-0.5 text-center leading-tight text-night shadow-md shadow-black/40",
};

/** Town centre and how far the camera may wander from it. */
const HOME_TARGET = new THREE.Vector3(1, 0, -2.5);
/** Half the town's breadth east to west, and north to south, with room for labels. */
const TOWN = { x: 39, z: 24 };
const BOUNDS = { x: 36, z: 28 };
const POLAR = 0.88;
const FOV = 32;

/**
 * The whole diorama: built once from the town's fixed geography, then fed
 * the moving parts (people, the chosen place, the hour) as they change.
 */
export class TownScene {
  private kit = new Kit();
  private renderer: THREE.WebGLRenderer;
  private labels = new CSS2DRenderer();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 1, 600);
  private controls: OrbitControls;
  private abort = new AbortController();
  private resize: ResizeObserver;
  private visibility: IntersectionObserver;
  private motion: MediaQueryList;
  private tooltip = document.createElement("div");
  private raycaster = new THREE.Raycaster();

  private hemisphere = new THREE.HemisphereLight("#9fb0c0", "#2a2520", 1);
  private sun = new THREE.DirectionalLight("#ffffff", 1);
  private lit: Light = { ...DAYLIGHT.Midday, sunColor: DAYLIGHT.Midday.sunColor.clone(), sunFrom: DAYLIGHT.Midday.sunFrom.clone() };
  private phase: Phase | null = null;

  private buildings = new Map<LocationId, THREE.Group>();
  private rings = new Map<LocationId, THREE.Mesh>();
  private labelButtons = new Map<LocationId, { button: HTMLButtonElement; trade: HTMLSpanElement }>();
  private centers = new Map<LocationId, Point>();
  private slots = new Map<LocationId, Point[]>();
  private water: ReturnType<typeof waterOf>;
  private locations: Location[];
  private updates: ((time: number, dt: number) => void)[] = [];
  private lanterns: Lantern[] = [];
  private smoke: Smoke[] = [];
  private heightAt: (x: number, z: number) => number;
  private ringChosen: THREE.MeshStandardMaterial;
  private ringHover: THREE.MeshStandardMaterial;

  private wardrobe: Wardrobe;
  private figures = new Map<string, Figure>();
  private hitTargets: THREE.Object3D[] = [];
  private agentsById = new Map<string, Agent>();
  private place: LocationId | null = null;
  private hovered: { agentId?: string; placeId?: LocationId } | null = null;

  private frameId: number | null = null;
  private last = 0;
  private time = 0;
  private onScreen = true;
  private home = { position: new THREE.Vector3(), azimuth: 0 };
  private userMoved = false;
  private flight: { from: THREE.Vector3; fromTarget: THREE.Vector3; t: number } | null = null;
  private pointer = { x: 0, y: 0, inside: false, dirty: false, down: null as { x: number; y: number } | null };

  constructor(
    private host: HTMLElement,
    locations: Location[],
    private events: SceneEvents,
  ) {
    this.locations = locations;
    // Throws when WebGL is unavailable; the caller falls back to the 2D sheet.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    const { renderer, scene, camera } = this;
    const signal = this.abort.signal;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.className = "absolute inset-0 block size-full outline-none";
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    const overlay = this.labels.domElement;
    overlay.className = "pointer-events-none absolute inset-0";
    host.appendChild(overlay);
    this.tooltip.className =
      "pointer-events-none absolute top-0 left-0 z-10 hidden w-max max-w-56 rounded-sm border border-seam bg-night/95 px-2 py-1 text-xs shadow-lg shadow-black/50";
    host.appendChild(this.tooltip);

    scene.background = new THREE.Color(BACKGROUND);
    scene.fog = new THREE.Fog(BACKGROUND, 110, 210);
    scene.add(this.hemisphere, this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -58, right: 58, top: 46, bottom: -46, near: 1, far: 260 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;

    // The land, its cuts and roads, then the buildings that stand on it.
    const routes = buildRoutes(locations);
    this.water = waterOf(locations, routes);
    for (const location of locations) this.centers.set(location.id, centerOf(location));
    const centers = [...this.centers.values()];
    const land = buildLand(this.kit, routes, this.water, centers, renderer.capabilities.getMaxAnisotropy());
    this.heightAt = land.heightAt;
    scene.add(land.group);
    this.updates.push((_time, dt) => land.update(dt));

    this.ringChosen = this.kit.standard("#d3a24a", { emissive: "#d3a24a", emissiveIntensity: 0.9, transparent: true, opacity: 0.9 });
    this.ringHover = this.kit.standard("#d3a24a", { emissive: "#d3a24a", emissiveIntensity: 0.4, transparent: true, opacity: 0.35 });
    const ringGeometry = this.kit.own(new THREE.RingGeometry(7.6, 8.0, 48).rotateX(-Math.PI / 2));

    for (const location of locations) {
      const center = this.centers.get(location.id)!;
      const built = BUILDERS[location.id](this.kit);
      built.group.position.set(center.x, 0, center.z);
      built.group.userData.locationId = location.id;
      scene.add(built.group);
      this.buildings.set(location.id, built.group);
      if (built.update) this.updates.push(built.update);
      this.lanterns.push(...built.lanterns);
      for (const chimney of built.chimneys) {
        this.smoke.push(new Smoke(this.kit, scene, chimney.at.clone().add(built.group.position), chimney.size));
      }
      const ring = new THREE.Mesh(ringGeometry, this.ringChosen);
      ring.position.set(center.x, 0.1, center.z);
      ring.visible = false;
      scene.add(ring);
      this.rings.set(location.id, ring);
      this.addLabel(location, center, built.labelHeight);
      const others = centers.filter((other) => other !== center);
      this.slots.set(location.id, standingSlots(center, this.water, others, 40));
    }
    this.mooring(routes);

    this.wardrobe = new Wardrobe(this.kit);

    this.controls = new OrbitControls(camera, renderer.domElement);
    Object.assign(this.controls, {
      enableDamping: true,
      dampingFactor: 0.08,
      minDistance: 14,
      minPolarAngle: 0.2,
      maxPolarAngle: 1.22,
      screenSpacePanning: false,
      zoomSpeed: 0.8,
    });
    // A vertical swipe still scrolls the page on a phone; sideways turns the town and two fingers zoom.
    renderer.domElement.style.touchAction = "pan-y";
    this.controls.addEventListener("start", () => {
      this.userMoved = true;
      this.flight = null;
    });

    // Interaction: hover for names, click (not drag) to choose.
    const canvas = renderer.domElement;
    canvas.addEventListener(
      "pointermove",
      (event) => {
        const rect = host.getBoundingClientRect();
        this.pointer.x = event.clientX - rect.left;
        this.pointer.y = event.clientY - rect.top;
        this.pointer.inside = event.pointerType === "mouse";
        this.pointer.dirty = this.pointer.inside;
      },
      { signal },
    );
    canvas.addEventListener(
      "pointerleave",
      () => {
        this.pointer.inside = false;
        this.setHover(null);
      },
      { signal },
    );
    canvas.addEventListener(
      "pointerdown",
      (event) => {
        this.pointer.down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
      },
      { signal },
    );
    canvas.addEventListener(
      "pointerup",
      (event) => {
        const down = this.pointer.down;
        this.pointer.down = null;
        if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
        const rect = host.getBoundingClientRect();
        const hit = this.pick(event.clientX - rect.left, event.clientY - rect.top);
        if (hit?.agentId) this.events.selectAgent(hit.agentId);
        else if (hit?.placeId) this.events.selectPlace(hit.placeId);
      },
      { signal },
    );
    canvas.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        this.events.fail();
      },
      { signal },
    );

    this.motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.visibility = new IntersectionObserver(([entry]) => {
      this.onScreen = entry?.isIntersecting ?? true;
      if (this.onScreen) this.start();
      else this.stop();
    });
    this.visibility.observe(host);
    this.fit();
    this.start();
  }

  // ---------------------------------------------------------------- updates

  setAgents(agents: Agent[], selectedId: string | null): void {
    this.agentsById = new Map(agents.map((agent) => [agent.id, agent]));
    const byPlace = new Map<LocationId, Agent[]>();
    for (const agent of agents) byPlace.set(agent.locationId, [...(byPlace.get(agent.locationId) ?? []), agent]);

    const present = new Set<string>();
    for (const [placeId, people] of byPlace) {
      const center = this.centers.get(placeId);
      if (!center) continue;
      let slots = this.slots.get(placeId)!;
      if (slots.length < people.length) {
        const others = [...this.centers.values()].filter((other) => other !== center);
        slots = standingSlots(center, this.water, others, people.length);
        this.slots.set(placeId, slots);
      }
      people.forEach((agent, i) => {
        present.add(agent.id);
        const slot = slots[i % slots.length]!;
        let figure = this.figures.get(agent.id);
        const isNew = !figure;
        if (!figure) {
          figure = this.wardrobe.dress(agent);
          this.figures.set(agent.id, figure);
          this.scene.add(figure.group);
        }
        figure.target.set(slot.x, this.heightAt(slot.x, slot.z), slot.z);
        figure.facing = Math.atan2(slot.x - center.x, slot.z - center.z);
        if (isNew) {
          figure.group.position.copy(figure.target);
          figure.group.rotation.y = figure.facing;
        }
        this.wardrobe.look(figure, agent, agent.id === selectedId);
      });
    }
    for (const [id, figure] of this.figures) {
      if (present.has(id)) continue;
      this.scene.remove(figure.group);
      this.figures.delete(id);
    }
    this.hitTargets = [...this.figures.values()].map((figure) => figure.hit);
    this.pointer.dirty = this.pointer.inside;
  }

  setPlace(place: LocationId | null): void {
    this.place = place;
    for (const [id, { button, trade }] of this.labelButtons) {
      const chosen = id === place;
      button.className = chosen ? LABEL.chosen : LABEL.idle;
      button.setAttribute("aria-pressed", String(chosen));
      trade.className = `hidden text-xs md:block ${chosen ? "text-night" : "text-ash"}`;
    }
    this.paintRings();
  }

  setPhase(phase: Phase): void {
    const first = this.phase === null;
    this.phase = phase;
    if (first) {
      const target = DAYLIGHT[phase];
      this.lit = { ...target, sunColor: target.sunColor.clone(), sunFrom: target.sunFrom.clone() };
      this.applyLight(0);
    }
  }

  /** Fly back to the opening view. */
  resetView(): void {
    this.userMoved = false;
    if (this.motion.matches) {
      this.camera.position.copy(this.home.position);
      this.controls.target.copy(HOME_TARGET);
      return;
    }
    this.flight = { from: this.camera.position.clone(), fromTarget: this.controls.target.clone(), t: 0 };
  }

  dispose(): void {
    this.stop();
    this.abort.abort();
    this.resize.disconnect();
    this.visibility.disconnect();
    this.controls.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (object instanceof THREE.Light) object.dispose();
    });
    this.scene.clear();
    this.kit.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
    this.tooltip.remove();
    this.figures.clear();
    this.labelButtons.clear();
  }

  // ---------------------------------------------------------------- setup

  private addLabel(location: Location, center: Point, height: number): void {
    const button = document.createElement("button");
    button.type = "button";
    button.className = LABEL.idle;
    button.setAttribute("aria-pressed", "false");
    const name = document.createElement("span");
    name.className = "block font-serif text-[0.875rem] md:text-base";
    const short = document.createElement("span");
    short.className = "md:hidden";
    short.textContent = location.shortName;
    const full = document.createElement("span");
    full.className = "hidden md:inline";
    full.textContent = location.name;
    name.append(short, full);
    const trade = document.createElement("span");
    trade.className = "hidden text-xs text-ash md:block";
    trade.textContent = location.trade;
    const hint = document.createElement("span");
    hint.className = "sr-only";
    hint.textContent = "Show or hide only its news.";
    button.append(name, trade, hint);
    button.addEventListener("click", () => this.events.selectPlace(location.id), { signal: this.abort.signal });
    button.addEventListener("pointerenter", () => this.setHover({ placeId: location.id }, false), { signal: this.abort.signal });
    button.addEventListener("pointerleave", () => this.setHover(null), { signal: this.abort.signal });

    const label = new CSS2DObject(button);
    label.center.set(0.5, 1);
    label.position.set(center.x, height, center.z);
    this.scene.add(label);
    this.labelButtons.set(location.id, { button, trade });
  }

  /** A narrowboat tied up near the wharf on the cut from the mill. */
  private mooring(routes: ReturnType<typeof buildRoutes>): void {
    const cut = routes.find((route) => route.kind === "canal" && route.from === "mill" && route.to === "wharf");
    if (!cut) return;
    const i = cut.points.length - 10;
    const at = cut.points[i]!;
    const next = cut.points[i + 1]!;
    const dx = next.x - at.x;
    const dz = next.z - at.z;
    const length = Math.hypot(dx, dz) || 1;
    const boat = narrowboat(this.kit);
    boat.position.set(at.x - (dz / length) * 0.25, WATER_LEVEL - 0.18, at.z + (dx / length) * 0.25);
    boat.rotation.y = Math.atan2(-dz, dx);
    this.scene.add(boat);
    const restY = boat.position.y;
    this.updates.push((time) => {
      boat.position.y = restY + Math.sin(time * 1.1) * 0.035;
      boat.rotation.x = Math.sin(time * 0.8) * 0.02;
    });
  }

  // ---------------------------------------------------------------- loop

  private start(): void {
    if (this.frameId !== null || !this.onScreen) return;
    this.last = performance.now();
    this.frameId = requestAnimationFrame(this.frame);
  }

  private stop(): void {
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
  }

  private frame = (now: number): void => {
    this.frameId = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const still = this.motion.matches;
    const step = still ? 0 : dt;
    this.time += step;

    for (const update of this.updates) update(this.time, step);
    for (const smoke of this.smoke) smoke.update(step);
    this.walk(dt, still);
    this.applyLight(dt);
    this.fly(dt);

    this.controls.update(dt);
    const target = this.controls.target;
    target.set(
      THREE.MathUtils.clamp(target.x, -BOUNDS.x, BOUNDS.x),
      0,
      THREE.MathUtils.clamp(target.z, -BOUNDS.z, BOUNDS.z),
    );
    if (this.pointer.dirty && !this.pointer.down) {
      this.pointer.dirty = false;
      this.setHover(this.pick(this.pointer.x, this.pointer.y));
    }
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };

  private walk(dt: number, still: boolean): void {
    const ease = still ? 1 : 1 - Math.exp(-dt * 2.2);
    for (const figure of this.figures.values()) {
      const position = figure.group.position;
      const away = position.distanceTo(figure.target);
      position.lerp(figure.target, ease);
      if (away > 0.15 && !still) position.y += Math.abs(Math.sin(this.time * 9)) * 0.12;
      let turn = figure.facing - figure.group.rotation.y;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      figure.group.rotation.y += turn * ease;
      if (figure.marker.visible) {
        figure.marker.rotation.y = this.time * 1.8;
        figure.marker.position.y = 1.95 + Math.sin(this.time * 2.4) * 0.08;
      }
    }
  }

  private applyLight(dt: number): void {
    if (!this.phase) return;
    const goal = DAYLIGHT[this.phase];
    const lit = this.lit;
    const ease = dt === 0 ? 1 : 1 - Math.exp(-dt * 1.2);
    lit.sky += (goal.sky - lit.sky) * ease;
    lit.sun += (goal.sun - lit.sun) * ease;
    lit.windows += (goal.windows - lit.windows) * ease;
    lit.lamps += (goal.lamps - lit.lamps) * ease;
    lit.lanterns += (goal.lanterns - lit.lanterns) * ease;
    lit.sunColor.lerp(goal.sunColor, ease);
    lit.sunFrom.lerp(goal.sunFrom, ease).normalize();

    this.hemisphere.intensity = lit.sky;
    this.sun.intensity = lit.sun;
    this.sun.color.copy(lit.sunColor);
    this.sun.position.copy(lit.sunFrom).multiplyScalar(110);
    this.sun.target.position.set(0, 0, 0);
    this.kit.window.emissiveIntensity = lit.windows;
    this.kit.windowWarm.emissiveIntensity = lit.windows * 1.15;
    this.kit.lamp.emissiveIntensity = lit.lamps;
    const t = this.time;
    this.kit.furnace.emissiveIntensity = 2.2 + Math.sin(t * 9) * 0.25 + Math.sin(t * 23) * 0.15;
    this.lanterns.forEach((lantern, i) => {
      const waver = 1 + (Math.sin(t * 11 + i * 1.7) + Math.sin(t * 6.3 + i)) * 0.25 * lantern.flicker;
      lantern.light.intensity = lantern.base * (lantern.always ? 1 : lit.lanterns) * waver;
    });
  }

  // ---------------------------------------------------------------- camera

  /** Size the canvas to its box and frame the whole town in it. */
  private fit(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(width, height, false);
    this.labels.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    // On a tall screen, look along the town from the east so that it fills the height, as the 2D sheet folds.
    const portrait = this.camera.aspect < 0.9;
    const across = portrait ? TOWN.z : TOWN.x;
    const along = portrait ? TOWN.x : TOWN.z;
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const elevation = Math.PI / 2 - POLAR;
    const halfTall = (2 * along * Math.sin(elevation) + 11 * Math.cos(elevation)) / 2 + 2;
    const distance = Math.max(across / (tan * this.camera.aspect), halfTall / tan);
    this.home.azimuth = portrait ? Math.PI / 2 : 0;
    this.home.position.setFromSphericalCoords(distance, POLAR, this.home.azimuth).add(HOME_TARGET);
    this.controls.maxDistance = distance * 1.5;
    if (!this.userMoved && !this.flight) {
      this.camera.position.copy(this.home.position);
      this.controls.target.copy(HOME_TARGET);
      this.controls.update();
    }
    if (this.frameId === null && this.onScreen) this.start();
  }

  private fly(dt: number): void {
    const flight = this.flight;
    if (!flight) return;
    flight.t = Math.min(1, flight.t + dt / 0.9);
    const e = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (-2 * flight.t + 2) ** 3 / 2;
    this.camera.position.lerpVectors(flight.from, this.home.position, e);
    this.controls.target.lerpVectors(flight.fromTarget, HOME_TARGET, e);
    if (flight.t >= 1) this.flight = null;
  }

  // ---------------------------------------------------------------- picking

  private pick(x: number, y: number): { agentId?: string; placeId?: LocationId } | null {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (!width || !height) return null;
    this.raycaster.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), this.camera);
    const person = this.raycaster.intersectObjects(this.hitTargets, false)[0];
    const building = this.raycaster.intersectObjects([...this.buildings.values()], true)[0];
    if (person && (!building || person.distance <= building.distance + 1.5)) {
      return { agentId: person.object.userData.agentId as string };
    }
    if (building) {
      let object: THREE.Object3D | null = building.object;
      while (object && !object.userData.locationId) object = object.parent;
      if (object) return { placeId: object.userData.locationId as LocationId };
    }
    return null;
  }

  private setHover(hit: { agentId?: string; placeId?: LocationId } | null, showTip = true): void {
    this.hovered = hit;
    this.renderer.domElement.style.cursor = hit ? "pointer" : "";
    this.paintRings();
    const agent = hit?.agentId ? this.agentsById.get(hit.agentId) : undefined;
    const place = hit?.placeId ? this.locations.find((location) => location.id === hit.placeId) : undefined;
    if (!showTip || (!agent && !place)) {
      this.tooltip.classList.add("hidden");
      return;
    }
    const title = agent?.name ?? place!.name;
    const detail = agent
      ? `${agent.profession}${agent.status === "bankrupt" ? " · bankrupt" : ""}`
      : `${place!.trade} · click to follow its news`;
    this.tooltip.replaceChildren(
      Object.assign(document.createElement("span"), { className: "block font-serif text-sm text-linen", textContent: title }),
      Object.assign(document.createElement("span"), {
        className: `block ${agent?.status === "bankrupt" ? "text-rust" : "text-ash"}`,
        textContent: detail,
      }),
    );
    this.tooltip.classList.remove("hidden");
    const left = Math.min(this.pointer.x + 14, this.host.clientWidth - this.tooltip.offsetWidth - 6);
    const top = Math.min(this.pointer.y + 16, this.host.clientHeight - this.tooltip.offsetHeight - 6);
    this.tooltip.style.transform = `translate(${Math.max(6, left)}px, ${Math.max(6, top)}px)`;
  }

  private paintRings(): void {
    for (const [id, ring] of this.rings) {
      const chosen = id === this.place;
      const hovered = id === this.hovered?.placeId;
      ring.visible = chosen || hovered;
      ring.material = chosen ? this.ringChosen : this.ringHover;
    }
  }
}
