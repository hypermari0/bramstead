import { dateLabel } from "./calendar";
import { unitPrice } from "./market";
import {
  RESOURCES,
  type Agent,
  type Conversation,
  type GazetteEdition,
  type Inventory,
  type Market,
  type Resource,
  type TownEvent,
  type TownState,
} from "./types";

export const DEFAULT_SEED = 1790;

type AgentSeed = Omit<
  Agent,
  "status" | "debt" | "energy" | "inventory" | "thoughts" | "recentActions" | "dischargeTick" | "bankruptcies" | "memories" | "intention"
> & { debt?: number; inventory?: Partial<Inventory>; thought: string };

// Nobody here is given a goal. Each has a trade, a purse, a temper and some
// opinions of the neighbours. What they do with them is their own affair.
//
// A skill of 1 or more is a trade (see CRAFT_SKILL): colliers raise coal,
// the ironworks cast iron, the mill weaves cotton and the Red Lion brews.
// Nobody may work outside their trade, so every trade lives on the others.
// The boatman, the factor and the broker have no trade: they are merchants,
// who carry goods to where they are wanted and pay the clerk no toll.
const AGENTS: AgentSeed[] = [
  {
    id: "josiah-thackeray",
    name: "Josiah Thackeray",
    profession: "Colliery master",
    bio: "Leases the north shafts from a landlord he has never met. Counts every candle that goes underground.",
    personality: ["Tight-fisted", "Early riser", "Slow to forgive"],
    traits: { thrift: 0.9, boldness: 0.35, sociability: 0.35, temper: 0.6 },
    skills: { coal: 1.35 },
    locationId: "colliery",
    pounds: 46,
    creditLimit: 70,
    inventory: { coal: 8, beer: 3 },
    relationships: { "nathaniel-birch": 22, "silas-crowther": 14, "edmund-fairleigh": -18 },
    thought: "The pumps held through the night. That is one day’s profit not lost to water.",
  },
  {
    id: "nathaniel-birch",
    name: "Nathaniel Birch",
    profession: "Collier",
    bio: "Went down the pit at nine years old. Sells what coal he raises on his own account and trusts no ledger he cannot read.",
    personality: ["Dogged", "Plain-spoken", "Generous in drink"],
    traits: { thrift: 0.3, boldness: 0.55, sociability: 0.75, temper: 0.55 },
    skills: { coal: 1.15 },
    locationId: "colliery",
    pounds: 9,
    creditLimit: 20,
    inventory: { coal: 3, beer: 2 },
    relationships: { "josiah-thackeray": 8, "hannah-winterbourne": 34, "reuben-hartshorne": 28 },
    thought: "Nine pounds to my name. I have started a month with less.",
  },
  {
    id: "silas-crowther",
    name: "Silas Crowther",
    profession: "Ironmaster",
    bio: "Built the second forge on borrowed money and has been shouting over the noise of it ever since.",
    personality: ["Ambitious", "Hot-tempered", "Proud of his castings"],
    traits: { thrift: 0.4, boldness: 0.9, sociability: 0.5, temper: 0.9 },
    skills: { iron: 1.4 },
    locationId: "foundry",
    pounds: 38,
    debt: 34,
    creditLimit: 90,
    inventory: { iron: 5, coal: 6 },
    relationships: { "martha-pellbrook": -26, "josiah-thackeray": 10, "reuben-hartshorne": 30 },
    thought: "A cold furnace earns nothing, and the bank does not sleep.",
  },
  {
    id: "reuben-hartshorne",
    name: "Reuben Hartshorne",
    profession: "Engine-wright",
    bio: "A journeyman smith who keeps other people’s engines running and draws his own on the backs of bills.",
    personality: ["Ingenious", "Absent-minded", "Honest to a fault"],
    traits: { thrift: 0.5, boldness: 0.6, sociability: 0.45, temper: 0.15 },
    skills: { iron: 1.2 },
    locationId: "foundry",
    pounds: 17,
    creditLimit: 35,
    inventory: { iron: 2, coal: 3 },
    relationships: { "silas-crowther": 18, "nathaniel-birch": 28, "abigail-stokes": 24 },
    thought: "If the valve were seated a quarter-inch lower she would burn a third less coal.",
  },
  {
    id: "martha-pellbrook",
    name: "Martha Pellbrook",
    profession: "Mill owner",
    bio: "Inherited two storeys of the mill and built two more. Reads the Liverpool prices before she reads her letters.",
    personality: ["Calculating", "Well-informed", "Impatient with fools"],
    traits: { thrift: 0.7, boldness: 0.75, sociability: 0.4, temper: 0.5 },
    skills: { cotton: 1.4 },
    locationId: "mill",
    pounds: 72,
    debt: 20,
    creditLimit: 110,
    inventory: { cotton: 6, coal: 3, iron: 3 },
    relationships: { "silas-crowther": -20, "eliza-marlowe": 32, "abigail-stokes": -8 },
    thought: "Crowther wants more for loom iron every week. He will find I have a long memory.",
  },
  {
    id: "abigail-stokes",
    name: "Abigail Stokes",
    profession: "Weaver",
    bio: "The best hand on the frames, and she knows it. Rents her own corner of the mill floor by the week.",
    personality: ["Skilled", "Sharp-tongued", "Loyal to friends"],
    traits: { thrift: 0.6, boldness: 0.4, sociability: 0.65, temper: 0.65 },
    skills: { cotton: 1.2 },
    locationId: "mill",
    pounds: 14,
    creditLimit: 30,
    inventory: { cotton: 2, coal: 1, iron: 1 },
    relationships: { "martha-pellbrook": -15, "hannah-winterbourne": 26, "reuben-hartshorne": 20 },
    thought: "Mrs Pellbrook counts my bolts twice. She may count them a third time if she likes.",
  },
  {
    id: "tobias-grindley",
    name: "Tobias Grindley",
    profession: "Boatman",
    bio: "Lives aboard the narrowboat Patience with a dog and a great many opinions about lock-keepers.",
    personality: ["Restless", "Cheerful", "Never in a hurry"],
    traits: { thrift: 0.35, boldness: 0.65, sociability: 0.85, temper: 0.2 },
    skills: {},
    locationId: "wharf",
    pounds: 24,
    creditLimit: 40,
    inventory: { coal: 4, beer: 2 },
    relationships: { "eliza-marlowe": 25, "hannah-winterbourne": 22, "nathaniel-birch": 16 },
    thought: "Buy where they dig it, sell where they burn it. The rest is weather.",
  },
  {
    id: "eliza-marlowe",
    name: "Eliza Marlowe",
    profession: "Cotton factor",
    bio: "Came from Liverpool with one trunk and a list of buyers. Has never yet told anyone what she paid for a thing.",
    personality: ["Persuasive", "Secretive", "Quick to see a chance"],
    traits: { thrift: 0.55, boldness: 0.8, sociability: 0.7, temper: 0.3 },
    skills: {},
    locationId: "wharf",
    pounds: 54,
    creditLimit: 80,
    inventory: { cotton: 5 },
    relationships: { "martha-pellbrook": 28, "edmund-fairleigh": 20, "tobias-grindley": 18 },
    thought: "Everyone in this town knows what a thing costs. Very few know what it will cost on Friday.",
  },
  {
    id: "hannah-winterbourne",
    name: "Hannah Winterbourne",
    profession: "Tavern keeper",
    bio: "Brews at four in the morning and hears everything by nine at night. Keeps the slate and forgets no name on it.",
    personality: ["Warm", "Shrewd", "A keeper of secrets, mostly"],
    traits: { thrift: 0.55, boldness: 0.45, sociability: 0.95, temper: 0.35 },
    skills: { beer: 1.35 },
    locationId: "tavern",
    pounds: 31,
    creditLimit: 55,
    inventory: { beer: 9, coal: 2, cotton: 2 },
    relationships: {
      "nathaniel-birch": 30,
      "abigail-stokes": 26,
      "tobias-grindley": 24,
      "edmund-fairleigh": -12,
    },
    thought: "Folk will go without cloth before they go without beer. I only need the coal to brew it.",
  },
  {
    id: "edmund-fairleigh",
    name: "Edmund Fairleigh",
    profession: "Bill broker",
    bio: "Took a desk at the Exchange after a disappointment in London that he describes differently each time.",
    personality: ["Polished", "Speculative", "Easily slighted"],
    traits: { thrift: 0.45, boldness: 0.85, sociability: 0.6, temper: 0.5 },
    skills: {},
    locationId: "exchange",
    pounds: 88,
    creditLimit: 120,
    inventory: { iron: 2 },
    relationships: { "eliza-marlowe": 22, "josiah-thackeray": -14, "martha-pellbrook": 15 },
    thought: "Iron is low and nobody has noticed. I shall not be the one to mention it.",
  },
];

const MARKET: Record<Resource, { basePrice: number; targetStock: number; stock: number }> = {
  coal: { basePrice: 1, targetStock: 50, stock: 44 },
  iron: { basePrice: 3, targetStock: 28, stock: 27 },
  cotton: { basePrice: 4.5, targetStock: 26, stock: 22 },
  beer: { basePrice: 1.1, targetStock: 44, stock: 41 },
};

function openingMarket(): Market {
  const market = {} as Market;
  for (const resource of RESOURCES) {
    const { basePrice, targetStock, stock } = MARKET[resource];
    const price = unitPrice({ basePrice, targetStock }, stock);
    market[resource] = {
      resource,
      price,
      previousPrice: price,
      dayOpenPrice: price,
      basePrice,
      stock,
      targetStock,
      history: [price],
      lastSwingDay: 0,
    };
  }
  return market;
}

function openingEvents(): TownEvent[] {
  const entries: Pick<TownEvent, "type" | "summary" | "locationId" | "agentId" | "targetId">[] = [
    {
      type: "town",
      summary: "The bell was rung at the Exchange and the books of Bramstead were opened.",
      locationId: "exchange",
      agentId: null,
      targetId: null,
    },
    {
      type: "loan",
      summary: "Silas Crowther’s note for £34 was carried over into the new ledger.",
      locationId: "exchange",
      agentId: "silas-crowther",
      targetId: null,
    },
    {
      type: "loan",
      summary: "Martha Pellbrook’s note for £20 was carried over into the new ledger.",
      locationId: "exchange",
      agentId: "martha-pellbrook",
      targetId: null,
    },
    {
      type: "talk",
      summary:
        "Hannah Winterbourne said to the taproom: “Pay what you owe or bring me coal. I will take either.”",
      locationId: "tavern",
      agentId: "hannah-winterbourne",
      targetId: null,
    },
    {
      type: "town",
      summary: "The first boats of the season came down through the ice to the Canal Wharf.",
      locationId: "wharf",
      agentId: null,
      targetId: null,
    },
  ];
  return entries.map((entry, seq) => ({ id: `0-${seq}`, tick: 0, seq, day: 1, data: {}, ...entry }));
}

function openingConversations(): Conversation[] {
  return [
    {
      id: "0-c0",
      tick: 0,
      day: 1,
      locationId: "wharf",
      speakerId: "tobias-grindley",
      listenerId: "eliza-marlowe",
      aboutId: null,
      tone: "friendly",
      message: "Ice is off the top lock. You will have your cloth moving by noon if the horse agrees.",
    },
  ];
}

function openingGazette(): GazetteEdition {
  return {
    // Edition 0 precedes the first trading day, whose own edition appears that evening.
    day: 0,
    tick: 0,
    dateLabel: dateLabel(0),
    headline: "Bramstead opens its books",
    lead: "Tomorrow the Exchange begins its first full season with ten principal tradesmen on its rolls, a treasury of £600 and no certainty about any of it. Coal, iron, cotton and beer will be priced openly at the bell, and what is scarce will be dear.",
    articles: [
      {
        heading: "Two notes carried over",
        body: "Mr Silas Crowther of the Ironworks enters the season owing £34, and Mrs Martha Pellbrook of the Mill £20. The bank charges two parts in a hundred by the day and will wait on neither.",
      },
      {
        heading: "The canal is clear",
        body: "Boats may pass from the Colliery to the Mill without hindrance. The toll at each cut is two shillings, and those without it may walk.",
      },
    ],
    prices: RESOURCES.map((resource) => {
      const { basePrice, targetStock, stock } = MARKET[resource];
      const price = unitPrice({ basePrice, targetStock }, stock);
      return { resource, open: price, close: price };
    }),
    notices: [
      "The Red Lion reminds its patrons that the slate is not a gift.",
      "Any person unable to meet a debt will have goods seized to its value.",
    ],
  };
}

export function createInitialState(seed: number = DEFAULT_SEED): TownState {
  return {
    seed,
    tick: 0,
    treasury: 600,
    bonds: [],
    matters: [],
    agents: AGENTS.map(({ thought, debt, inventory, ...rest }) => ({
      ...structuredClone(rest),
      status: "active",
      debt: debt ?? 0,
      energy: 100,
      inventory: { coal: 0, iron: 0, cotton: 0, beer: 0, ...inventory },
      thoughts: [{ tick: 0, text: thought }],
      recentActions: [],
      dischargeTick: null,
      bankruptcies: 0,
      memories: [],
      intention: null,
    })),
    market: openingMarket(),
    events: openingEvents(),
    conversations: openingConversations(),
    gazettes: [openingGazette()],
  };
}

