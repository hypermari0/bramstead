import { applyAction, describeGoods, TickLog } from "@/lib/sim/engine";
import { unitPrice } from "@/lib/sim/market";
import { formatMoney } from "@/lib/sim/money";
import { createInitialState } from "@/lib/sim/seed";
import { RESOURCES, type Action, type Resource } from "@/lib/sim/types";
import { getLocation, LOCATIONS, RECIPES, RULES } from "@/lib/sim/world";
import { AgentPortrait } from "../AgentPortrait";
import { Building, GoodGlyph } from "../glyphs";

// Everything here is read from the rule book itself, so the page cannot drift from the game.

function list(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export function Goods() {
  return (
    <ul className="grid gap-px border border-seam bg-seam sm:grid-cols-2 xl:grid-cols-4">
      {RESOURCES.map((resource) => {
        const recipe = RECIPES[resource];
        const inputs = RESOURCES.filter((input) => recipe.inputs[input]);
        const users: string[] = RESOURCES.filter((output) => RECIPES[output].inputs[resource]);
        if (RULES.hearth[resource]) users.push("every household");
        return (
          <li key={resource} className="bg-slate p-5">
            <h4 className="flex items-center gap-2.5 font-serif text-2xl capitalize">
              <GoodGlyph resource={resource} className="size-7 text-brass" />
              {resource}
            </h4>
            <p className="text-sm text-ash">{getLocation(recipe.locationId).name}</p>
            <dl className="mt-4 space-y-2 text-sm [&>div]:grid [&>div]:grid-cols-[5.5rem_minmax(0,1fr)] [&_dt]:text-ash">
              <div>
                <dt>Uses</dt>
                <dd>{list(inputs.map((input) => describeGoods(input, recipe.inputs[input]!)))}</dd>
              </div>
              <div>
                <dt>Makes</dt>
                <dd>{describeGoods(resource, recipe.yield)}</dd>
              </div>
              <div>
                <dt>Needed for</dt>
                <dd>{list(users)}</dd>
              </div>
            </dl>
          </li>
        );
      })}
    </ul>
  );
}

export function Places() {
  return (
    <ul className="grid gap-px border border-seam bg-seam sm:grid-cols-2 lg:grid-cols-3">
      {LOCATIONS.map((location) => (
        <li key={location.id} className="bg-night p-5">
          <div className="survey h-28" data-phase="Evening" aria-hidden="true">
            <svg viewBox="-100 -88 200 134" className="h-full overflow-visible">
              <path d="M-92 40.500H92" stroke="#b9ad93" strokeWidth={1.2} />
              <Building id={location.id} />
            </svg>
          </div>
          <h4 className="mt-3 font-serif text-xl leading-snug">{location.name}</h4>
          <p className="text-sm text-brass">{location.trade}</p>
          <p className="mt-2 text-pretty">{location.description}</p>
          <p className="mt-3 text-sm text-ash">
            {(["canal", "road"] as const)
              .map((kind) => ({
                kind,
                names: location.links.filter((link) => link.kind === kind).map((link) => `the ${getLocation(link.to).shortName}`),
              }))
              .filter(({ names }) => names.length > 0)
              .map(({ kind, names }) => `By ${kind} to ${list(names)}.`)
              .join(" ")}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Stock as a share of its usual level, from a glut to bare shelves. */
const STOCK_LEVELS = [200, 175, 150, 125, 100, 75, 50, 25, 0];

export function PriceTrack() {
  const steps = STOCK_LEVELS.map((stock) => ({
    stock,
    factor: unitPrice({ basePrice: 100, targetStock: 100 }, stock) / 100,
  }));
  const highest = Math.max(...steps.map((step) => step.factor));
  const first = steps[0]!;
  const last = steps.at(-1)!;
  return (
    <figure>
      <div
        role="img"
        aria-label={`A good costs ${first.factor.toFixed(1)} times its usual price when stock is double the usual level, and ${last.factor.toFixed(1)} times when there is none left.`}
      >
        <div className="flex h-44 items-end gap-1 border-b border-seam sm:gap-1.5">
          {steps.map(({ stock, factor }) => (
            <div key={stock} className="flex h-full flex-1 flex-col justify-end text-center">
              <span className={`font-mono text-xs ${stock === 100 ? "text-linen" : "text-ash"}`}>×{factor.toFixed(1)}</span>
              <div
                className={`mt-1 ${stock === 100 ? "bg-ember" : "bg-brass/60"}`}
                style={{ height: `${(factor / highest) * 82}%` }}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-3 text-xs text-ash">
          <span>Twice the usual stock</span>
          <span className="text-center text-linen">Usual stock</span>
          <span className="text-right">Nothing left</span>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-ash">Price of a good against its usual price, as the town’s stock runs down.</figcaption>
    </figure>
  );
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

export function CreditTerms() {
  const hearth = RESOURCES.filter((resource) => RULES.hearth[resource]).map((resource: Resource) =>
    describeGoods(resource, RULES.hearth[resource]!),
  );
  const terms = [
    {
      term: "Upkeep",
      figure: formatMoney(RULES.lodging),
      text: `due every evening, with ${list(hearth)}. Whatever cannot be paid becomes debt.`,
    },
    {
      term: "Interest",
      figure: percent(RULES.dailyInterest),
      text: "added to every debt, every day. The bank lends only up to each person’s limit.",
    },
    {
      term: "Bankruptcy",
      figure: `${RULES.bankruptcyDays} days`,
      text: `barred from trade for anyone whose debt passes that limit. Their goods are seized, and they start again on at most ${formatMoney(RULES.parishRelief)} of parish relief.`,
    },
  ];
  return (
    <dl className="divide-y divide-seam border-y border-seam">
      {terms.map(({ term, figure, text }) => (
        <div key={term} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 py-3.5">
          <dt className="font-serif text-lg leading-tight">{term}</dt>
          <dd>
            <span className="font-mono text-ember">{figure}</span> {text}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const PROPOSALS: { agentId: string; action: Action }[] = [
  { agentId: "hannah-winterbourne", action: { type: "sell", resource: "beer", quantity: 6 } },
  { agentId: "nathaniel-birch", action: { type: "buy", resource: "coal", quantity: 20 } },
];

/** Two proposals put to the real engine in the opening state of the town. */
export function EngineRulings() {
  const state = createInitialState();
  const log = new TickLog(1);
  const rulings = PROPOSALS.map(({ agentId, action }) => {
    const { ok } = applyAction(state, agentId, action, log);
    const proposer = state.agents.find((agent) => agent.id === agentId)!;
    return { agentId, proposer, action, ok, entry: log.events.at(-1)!.summary };
  });
  return (
    <ol className="space-y-4">
      {rulings.map(({ agentId, proposer, action, ok, entry }) => (
        <li key={agentId} className="border border-seam bg-slate">
          <div className="flex items-start gap-3 px-4 py-3">
            <AgentPortrait agent={proposer} size="lg" />
            <div className="min-w-0">
              <p className="text-sm text-ash">{proposer.name} proposes</p>
              <code className="mt-1 block font-mono text-sm break-words">
                {JSON.stringify(action).replaceAll(",", ", ").replaceAll(":", ": ")}
              </code>
            </div>
          </div>
          <div className="border-t border-seam bg-lift px-4 py-3">
            <p className={`text-sm font-semibold ${ok ? "text-moss" : "text-rust"}`}>
              {ok ? "Allowed and entered" : "Refused, nothing changes"}
            </p>
            <p className="mt-0.5 font-serif text-lg leading-snug">{entry}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
