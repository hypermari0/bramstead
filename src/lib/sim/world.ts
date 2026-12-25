import type { LinkKind, Location, LocationId, Resource } from "./types";

export const LOCATIONS: Location[] = [
  {
    id: "colliery",
    name: "Bramstead Colliery",
    shortName: "Colliery",
    trade: "Coal",
    description:
      "Three shafts and a gin-horse on the north hill. The seam is good, the water is worse, and every fire in the town depends on it.",
    produces: "coal",
    marketGoods: ["coal"],
    mapX: 185,
    mapY: 150,
    links: [
      { to: "foundry", kind: "canal" },
      { to: "tavern", kind: "road" },
    ],
  },
  {
    id: "foundry",
    name: "The Foundry & Ironworks",
    shortName: "Foundry",
    trade: "Iron",
    description:
      "One blast furnace, two forges and a casting floor. It eats coal day and night and turns out rails, pans and loom frames.",
    produces: "iron",
    marketGoods: ["iron"],
    mapX: 520,
    mapY: 120,
    links: [
      { to: "colliery", kind: "canal" },
      { to: "wharf", kind: "canal" },
      { to: "exchange", kind: "road" },
    ],
  },
  {
    id: "mill",
    name: "The Cotton Mill",
    shortName: "Cotton Mill",
    trade: "Cotton cloth",
    description:
      "Four storeys of spinning frames beside the cut. It needs iron for its machinery and coal for its new engine, and it pays the best of any trade in town.",
    produces: "cotton",
    marketGoods: ["cotton"],
    mapX: 835,
    mapY: 455,
    links: [
      { to: "wharf", kind: "canal" },
      { to: "exchange", kind: "road" },
    ],
  },
  {
    id: "wharf",
    name: "The Canal Wharf",
    shortName: "Canal Wharf",
    trade: "Trade and transport",
    description:
      "Narrowboats, a hand crane and a tally clerk. Every good that enters or leaves Bramstead crosses these stones.",
    produces: null,
    marketGoods: ["coal", "iron", "cotton", "beer"],
    mapX: 505,
    mapY: 345,
    links: [
      { to: "foundry", kind: "canal" },
      { to: "mill", kind: "canal" },
      { to: "tavern", kind: "road" },
    ],
  },
  {
    id: "tavern",
    name: "The Red Lion Tavern",
    shortName: "Red Lion",
    trade: "Beer, rumour and deals",
    description:
      "A brewhouse behind and a taproom in front. More of the town’s business is settled at its tables than at the Exchange.",
    produces: "beer",
    marketGoods: ["beer"],
    mapX: 205,
    mapY: 465,
    links: [
      { to: "colliery", kind: "road" },
      { to: "wharf", kind: "road" },
    ],
  },
  {
    id: "exchange",
    name: "Bramstead Exchange & Bank",
    shortName: "Exchange",
    trade: "Market and credit",
    description:
      "Prices are chalked up at the bell, and loans are entered in a ledger that is never lost. Debts grow by the day here.",
    produces: null,
    marketGoods: ["coal", "iron", "cotton", "beer"],
    mapX: 835,
    mapY: 195,
    links: [
      { to: "foundry", kind: "road" },
      { to: "mill", kind: "road" },
    ],
  },
];

const BY_ID = new Map(LOCATIONS.map((location) => [location.id, location]));

export function getLocation(id: LocationId): Location {
  const location = BY_ID.get(id);
  if (!location) throw new Error(`Unknown location: ${id}`);
  return location;
}

export function linkBetween(from: LocationId, to: LocationId): LinkKind | null {
  return getLocation(from).links.find((link) => link.to === to)?.kind ?? null;
}

/**
 * The shortest route from one place to another, as the places passed through
 * and the destination itself (the start is not included). Empty when already
 * there, and null when there is no way at all. Ties go to the first link
 * listed, so the same question always has the same answer.
 */
export function routeBetween(from: LocationId, to: LocationId): LocationId[] | null {
  if (from === to) return [];
  const came = new Map<LocationId, LocationId>();
  const queue: LocationId[] = [from];
  const seen = new Set<LocationId>([from]);
  while (queue.length > 0) {
    const at = queue.shift()!;
    for (const link of getLocation(at).links) {
      if (seen.has(link.to)) continue;
      seen.add(link.to);
      came.set(link.to, at);
      if (link.to === to) {
        const route: LocationId[] = [];
        for (let step: LocationId = to; step !== from; step = came.get(step)!) route.unshift(step);
        return route;
      }
      queue.push(link.to);
    }
  }
  return null;
}

/** First step of the shortest route, or null when already there or unreachable. */
export function nextStep(from: LocationId, to: LocationId): LocationId | null {
  return routeBetween(from, to)?.[0] ?? null;
}

export interface Recipe {
  locationId: LocationId;
  output: Resource;
  /** Units made by a worker of ordinary skill (1.0). */
  yield: number;
  inputs: Partial<Record<Resource, number>>;
  energy: number;
}

/**
 * Each trade consumes what another makes, so no one can work for long alone:
 * colliers drink, furnaces and engines burn coal, looms wear out iron, and
 * the brewhouse needs cloth for hop sacks and coal for the copper.
 */
export const RECIPES: Record<Resource, Recipe> = {
  coal: { locationId: "colliery", output: "coal", yield: 8, inputs: { beer: 1 }, energy: 35 },
  iron: { locationId: "foundry", output: "iron", yield: 4, inputs: { coal: 2 }, energy: 35 },
  cotton: {
    locationId: "mill",
    output: "cotton",
    yield: 4,
    inputs: { coal: 1, iron: 1 },
    energy: 30,
  },
  beer: {
    locationId: "tavern",
    output: "beer",
    yield: 11,
    inputs: { coal: 1, cotton: 1 },
    energy: 25,
  },
};

/**
 * A skill at or above this is a trade: the person served an apprenticeship in
 * it and may work that site. A lower skill is a knack, and the guild will not
 * let them practise it. So each good is made only by its own tradesmen, and
 * everyone else must buy it from them or at the market.
 */
export const CRAFT_SKILL = 1;

export const RULES = {
  /** Output multiplier for anyone working outside a trade of their own (never allowed to produce). */
  unskilled: 0.6,
  carryLimit: 40,
  maxTradeQuantity: 20,
  /** Share of the listed price kept by the tally clerk when goods are sold. */
  sellToll: 0.05,
  /**
   * Merchants (those with no trade of their own) hold the Wharf's carrying
   * licence: the clerk takes no toll on what they sell away from the works.
   */
  merchantToll: 0,
  /** Discount for buying a good where it is made. */
  sourceDiscount: 0.2,
  canalToll: 0.1,
  canalEnergy: 4,
  roadEnergy: 9,
  tradeEnergy: 4,
  talkEnergy: 2,
  restEnergy: 45,
  nightEnergy: 25,
  /** Below this, a person stays abed instead of going to the Red Lion at night. */
  nightOutEnergy: 12,
  /** A pint by the fire at the Red Lion, paid to the keeper when she is there. */
  pint: 0.15,
  /** Lodging, rates and wages, due every evening. */
  lodging: 1.2,
  /** Money above this sum tempts its owner into servants, horses and repairs. */
  comfort: 40,
  /** Share of the money above that sum spent every evening. */
  luxury: 0.05,
  /** Goods each household uses every evening. */
  hearth: { coal: 1, beer: 1 } as Partial<Record<Resource, number>>,
  /** Added to the listed price when a household has to send out for its needs. */
  householdMarkup: 0.1,
  dailyInterest: 0.02,
  minLoan: 1,
  /** Days a bankrupt spends in the care of the parish. */
  bankruptcyDays: 2,
  parishRelief: 10,
  allianceAt: 55,
  rivalryAt: -36,
  /** Regard at which an alliance or rivalry is considered over. */
  bondFadesAt: 25,
  /** Fraction by which a price must move in a day to make the news. */
  swingThreshold: 0.35,
  historyLength: 48,
  messageLength: 280,
  thoughtLength: 240,
} as const;

/** The goods a person may make: those of their own trade. */
export function tradesOf(agent: { skills: Partial<Record<Resource, number>> }): Resource[] {
  return (Object.keys(RECIPES) as Resource[]).filter((resource) => (agent.skills[resource] ?? 0) >= CRAFT_SKILL);
}

/** True when `resource` is the person's own trade. */
export function practises(agent: { skills: Partial<Record<Resource, number>> }, resource: Resource): boolean {
  return (agent.skills[resource] ?? 0) >= CRAFT_SKILL;
}

/** Merchants have no trade of their own: they live by buying, carrying and selling. */
export function isMerchant(agent: { skills: Partial<Record<Resource, number>> }): boolean {
  return tradesOf(agent).length === 0;
}
