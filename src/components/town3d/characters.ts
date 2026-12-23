/**
 * How each townsperson looks, taken from their portrait in public/portraits
 * and their trade. Plain data, so it can be tested without a browser.
 */
import { hashId } from "./layout";

export type Build = "slight" | "average" | "stout" | "broad";
export type HairStyle = "swept" | "curls" | "wavy" | "wig" | "tucked";
export type Headwear = "none" | "flatCap" | "mobCap" | "headscarf" | "bonnet" | "tricorne" | "topHat";
/** A frock coat reaches the knee, a tailcoat is cut away in front, a jacket stops at the hip. */
export type Coat = "frock" | "tail" | "jacket" | "none";
export type Neckwear = "cravat" | "neckerchief" | "fichu" | "none";
export type Prop = "lantern" | "pick" | "hammer" | "plans" | "newspaper" | "shuttle" | "boathook" | "cloth" | "tankard" | "cane";

export interface Character {
  /** Women wear a gown and skirts; men wear breeches or trousers. */
  dress: "gown" | "breeches";
  build: Build;
  /** Overall height, where 1 is ordinary. */
  height: number;
  skin: string;
  /** Rosy cheeks. */
  blush?: boolean;
  smile?: boolean;
  hair: { style: HairStyle; color: string };
  sideburns?: boolean;
  stubble?: boolean;
  spectacles?: boolean;
  /** Coal dust on the face. */
  soot?: boolean;
  headwear: Headwear;
  headwearColor?: string;
  coat: Coat;
  coatColor?: string;
  /** The garment over the chest: waistcoat for men, bodice for women. */
  body: string;
  shirt: string;
  neckwear: Neckwear;
  neckColor?: string;
  /** Breeches or trousers, or the skirt for a gown. */
  legs: string;
  /** Stockings, boots or trousers below the knee. */
  lower: string;
  shoes: string;
  apron?: { color: string; leather?: boolean };
  shawl?: string;
  prop: Prop;
  /** Something carried in the other hand. */
  second?: "ledger" | "bobbin";
  dog?: boolean;
}

export const CHARACTERS: Record<string, Character> = {
  // Colliery master: lean and stern, grey hair swept back from a high brow, black high-collared frock coat and a cream cravat.
  // He counts every candle that goes underground, so he carries the lantern.
  "josiah-thackeray": {
    dress: "breeches",
    build: "slight",
    height: 1.04,
    skin: "#d8b597",
    hair: { style: "swept", color: "#9d978c" },
    headwear: "none",
    coat: "frock",
    coatColor: "#1d1f22",
    body: "#34353a",
    shirt: "#dcd3bf",
    neckwear: "cravat",
    neckColor: "#e2d8c0",
    legs: "#24252a",
    lower: "#141416",
    shoes: "#111113",
    prop: "lantern",
  },
  // Collier: tousled dark curls, a smudge of coal on the cheek, stubble, open-necked shirt and a dark knotted neckerchief.
  "nathaniel-birch": {
    dress: "breeches",
    build: "average",
    height: 0.98,
    skin: "#c8987a",
    smile: true,
    hair: { style: "curls", color: "#2a1d15" },
    stubble: true,
    soot: true,
    headwear: "none",
    coat: "none",
    body: "#b4a88f",
    shirt: "#b4a88f",
    neckwear: "neckerchief",
    neckColor: "#2e2420",
    legs: "#2e2b28",
    lower: "#26231f",
    shoes: "#17140f",
    prop: "pick",
  },
  // Ironmaster: heavy-set, wavy dark hair and great mutton-chop sideburns, a dark waistcoat over a striped shirt,
  // the forge-man's leather apron and his hammer.
  "silas-crowther": {
    dress: "breeches",
    build: "broad",
    height: 1.02,
    skin: "#cf977a",
    hair: { style: "wavy", color: "#33251b" },
    sideburns: true,
    headwear: "none",
    coat: "none",
    body: "#2f241d",
    shirt: "#cbbd9f",
    neckwear: "none",
    legs: "#2b2622",
    lower: "#2b2622",
    shoes: "#15120f",
    apron: { color: "#6e4527", leather: true },
    prop: "hammer",
  },
  // Engine-wright: a thin journeyman with curly brown hair and round wire spectacles, brown waistcoat over his shirtsleeves,
  // and a roll of engine drawings made on the backs of bills.
  "reuben-hartshorne": {
    dress: "breeches",
    build: "slight",
    height: 1.0,
    skin: "#dcb495",
    hair: { style: "curls", color: "#5b3d25" },
    spectacles: true,
    headwear: "none",
    coat: "none",
    body: "#6c4f34",
    shirt: "#d8d0bd",
    neckwear: "none",
    legs: "#7a6a52",
    lower: "#cfc6b2",
    shoes: "#1d1712",
    apron: { color: "#5c4330", leather: true },
    prop: "plans",
  },
  // Mill owner: older, grey hair under a frilled linen mob cap, a dark gown with a sheer chemisette and a black shawl.
  // She reads the Liverpool prices first, so she carries the newspaper.
  "martha-pellbrook": {
    dress: "gown",
    build: "average",
    height: 0.97,
    skin: "#d6b39b",
    hair: { style: "tucked", color: "#aaa49b" },
    headwear: "mobCap",
    headwearColor: "#ece5d5",
    coat: "none",
    body: "#2a2628",
    shirt: "#9c9282",
    neckwear: "none",
    legs: "#262224",
    lower: "#262224",
    shoes: "#111",
    shawl: "#1b1818",
    prop: "newspaper",
  },
  // Weaver: young, dark curls escaping a cream headscarf, a cream neckerchief knotted at the throat over a green-grey knit bodice,
  // with a shuttle and a bobbin from the frames.
  "abigail-stokes": {
    dress: "gown",
    build: "average",
    height: 0.95,
    skin: "#c9966f",
    smile: true,
    hair: { style: "curls", color: "#22170f" },
    headwear: "headscarf",
    headwearColor: "#ddd1b4",
    coat: "none",
    body: "#58604f",
    shirt: "#58604f",
    neckwear: "neckerchief",
    neckColor: "#e3d8bf",
    legs: "#3d4552",
    lower: "#3d4552",
    shoes: "#18140f",
    apron: { color: "#a99f88" },
    prop: "shuttle",
    second: "bobbin",
  },
  // Boatman: a broad grin, curly dark hair under a tweed flat cap, a worn brown coat and a red-brown neckerchief.
  // He carries a boat hook, and his dog goes everywhere with him.
  "tobias-grindley": {
    dress: "breeches",
    build: "slight",
    height: 0.96,
    skin: "#b98560",
    blush: true,
    smile: true,
    hair: { style: "curls", color: "#2b1f16" },
    stubble: true,
    headwear: "flatCap",
    headwearColor: "#5e574a",
    coat: "jacket",
    coatColor: "#5a4230",
    body: "#3d3328",
    shirt: "#b6a98e",
    neckwear: "neckerchief",
    neckColor: "#7c3d29",
    legs: "#3b3832",
    lower: "#3b3832",
    shoes: "#1a1510",
    prop: "boathook",
    dog: true,
  },
  // Cotton factor: composed, dark hair under a deep ruffled bonnet tied with a bow, a dark brown pelisse to the ground and a dark scarf,
  // with a bolt of cloth under her arm.
  "eliza-marlowe": {
    dress: "gown",
    build: "average",
    height: 0.99,
    skin: "#dab59a",
    hair: { style: "tucked", color: "#2a1d16" },
    headwear: "bonnet",
    headwearColor: "#3a2a20",
    coat: "frock",
    coatColor: "#3a2a21",
    body: "#3a2a21",
    shirt: "#241c1a",
    neckwear: "neckerchief",
    neckColor: "#221a18",
    legs: "#3a2a21",
    lower: "#3a2a21",
    shoes: "#120e0b",
    prop: "cloth",
  },
  // Tavern keeper: round and rosy and smiling, dark curls under a frilled white mob cap, a cream fichu, a brown laced bodice
  // and a white apron, with a tankard.
  "hannah-winterbourne": {
    dress: "gown",
    build: "stout",
    height: 0.95,
    skin: "#dfae90",
    blush: true,
    smile: true,
    hair: { style: "curls", color: "#3a2618" },
    headwear: "mobCap",
    headwearColor: "#f0e9da",
    coat: "none",
    body: "#6b4a32",
    shirt: "#e6dcc6",
    neckwear: "fichu",
    neckColor: "#e8dfcb",
    legs: "#5a2e24",
    lower: "#5a2e24",
    shoes: "#18120d",
    apron: { color: "#e8e1d0" },
    prop: "tankard",
  },
  // Bill broker: a London gentleman, a white powdered wig with side rolls and a black ribbon, a dark tailcoat over a buff waistcoat,
  // a high white cravat, a cane and a ledger of bills.
  "edmund-fairleigh": {
    dress: "breeches",
    build: "slight",
    height: 1.03,
    skin: "#e0c3a9",
    hair: { style: "wig", color: "#dcd6cb" },
    headwear: "none",
    coat: "tail",
    coatColor: "#262a35",
    body: "#b9a47c",
    shirt: "#efe8da",
    neckwear: "cravat",
    neckColor: "#f1ebdd",
    legs: "#a8966f",
    lower: "#141416",
    shoes: "#0f0f10",
    prop: "cane",
    second: "ledger",
  },
};

const COATS = ["#3f4c3b", "#5a2f2a", "#2f3b50", "#4c3b2a", "#3c3f45", "#5b4a2e", "#46324a", "#2f4a48"];

/**
 * Someone without a portrait (a newcomer to a live town) still gets a period figure,
 * dressed by trade and coloured by name.
 */
export function characterFor(agent: { id: string; profession: string }): Character {
  const known = CHARACTERS[agent.id];
  if (known) return known;
  const p = agent.profession.toLowerCase();
  const gentleman = /(master|owner|broker|factor|banker|merchant|clerk)/.test(p);
  const labourer = /(collier|wright|smith|miner|labour|hand|puddler)/.test(p);
  return {
    dress: "breeches",
    build: "average",
    height: 1,
    skin: "#d0a888",
    hair: { style: "swept", color: "#3a2a1e" },
    headwear: gentleman ? "topHat" : labourer ? "flatCap" : "tricorne",
    headwearColor: "#1a1a1c",
    coat: labourer ? "none" : "frock",
    coatColor: COATS[hashId(agent.id) % COATS.length]!,
    body: "#4a3f33",
    shirt: "#d2c8b3",
    neckwear: gentleman ? "cravat" : "neckerchief",
    neckColor: gentleman ? "#e2d8c0" : "#4a3328",
    legs: "#3a352e",
    lower: "#2a2622",
    shoes: "#141210",
    prop: gentleman ? "cane" : labourer ? "hammer" : "lantern",
  };
}
