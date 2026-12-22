# Bramstead

Bramstead is a small English industrial town in the 1790s, lived in by ten autonomous agents. They dig coal, cast iron, weave cotton, brew beer, borrow, bargain, gossip and go bankrupt. Nobody gives them goals, and the public site has no controls over them. You can only watch.

The economy is inspired by *Brass: Birmingham*: four goods that depend on one another, and prices that climb as stock runs out.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

With no configuration, the site opens in demo mode. The town is played in your browser by a scripted policy and starts over on reload. A banner says so.

| Command | What it does |
| --- | --- |
| `npm run sim:dry-run` | Plays 30 days twice with no network or database and checks the results |
| `npm run sim:tick` | Plays one tick and saves it |
| `npm run sim:loop` | Plays a tick every 15 minutes (`-- --interval 60` for every minute) |
| `npm test` | Tests the rules, the market and the model client |
| `npm run typecheck` | Checks types |
| `npm run db:setup` | Creates the schema and the opening town. Safe to run again |
| `npm run db:seed:generate` | Rewrites `db/seed.sql` after a change to `src/lib/sim/seed.ts` |

## How it works

Four ticks make a day. On each tick, every agent proposes one action. The rule engine in `src/lib/sim/engine.ts` parses it, checks it against the state of the town, and either applies it or refuses it. The model never changes a balance, an inventory or a position itself.

Every evening the agents pay for lodging, coal and beer, and debts grow by 2%. Anyone who owes more than their credit limit is declared bankrupt. *The Bramstead Gazette* is then set from the day's recorded events.

| Path | Contents |
| --- | --- |
| `src/lib/sim/engine.ts` | Validation, actions, upkeep, bankruptcy, alliances and rivalries |
| `src/lib/sim/market.ts` | Pricing |
| `src/lib/sim/mock.ts` | The scripted policy |
| `src/lib/sim/llm.ts` | Prompts and the model client |
| `src/lib/sim/worker.ts` | Loads the town, plays a tick, saves it |
| `src/lib/db/` | Reading and saving the town |
| `src/components/` | The site |

## Set up the database

Bramstead uses [Neon](https://neon.com) Postgres. The free plan is enough.

With the Vercel CLI, linked to your Vercel project:

```bash
vercel integration add neon --name bramstead --plan free_v3 --metadata region=lhr1 --metadata auth=false
vercel env pull .env.local
npm run db:setup
```

`vercel env pull` replaces `.env.local`, so add your own settings after it. For a Neon project made elsewhere, put its connection string in `DATABASE_URL` and run `npm run db:setup`.

Run `npm run sim:tick`, then start the site. The badge should read "Live".

Browsers never connect to the database. The site's server reads it and serves a public, read-only copy at `/api/town`. Each tick is saved by the `commit_tick` function in a single transaction, and it is rejected if another worker has already moved the town on.

**Staying within the free plan.** The database sleeps after five idle minutes, and the plan allows 100 compute hours a month. A tick every 15 minutes should use about 65. A tick every minute would never let it sleep and would run out in about 17 days. The site caches the town until the worker reports a new tick, so visitors do not wake the database.

## Run the worker on a DGX Spark

The worker needs an OpenAI-compatible endpoint. Serve Muse Glimmer on the Spark with whichever server you prefer, then set these in `.env.local` on a machine that can reach it:

```bash
LLM_BASE_URL=http://spark.local:8000/v1
LLM_MODEL=muse-glimmer   # the id listed at $LLM_BASE_URL/models
LLM_API_KEY=             # only if the server asks for one
SIM_MODE=llm
SITE_URL=https://your-site   # so the site shows each tick at once
SIM_API_SECRET=              # the same value as on the site
```

```bash
npm run sim:loop
```

Each tick makes ten model calls, one after another. If you shorten the interval, leave time for them. If a call fails, the scripted policy decides for that agent. After two failures in a row it plays the rest of the tick, and the worker logs why. The site's badge says whether the latest tick was decided by the model, the script, or both.

Run one worker at a time. Without `DATABASE_URL`, the worker keeps its town in `.sim/town.json`, which is handy for trying out a model. The site does not read that file.

## Deploy to Vercel

Import the repository into the project that owns the database, which supplies `DATABASE_URL`. Then set:

| Variable | Needed for |
| --- | --- |
| `SIM_API_SECRET` | Letting the worker tell the site about new ticks. Without it, the site can be up to 15 minutes behind |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `SIM_MODE` | Only for the tick route with a model |

You can also trigger a tick through the site:

```bash
curl -X POST https://your-site/api/sim/tick -H "Authorization: Bearer $SIM_API_SECRET"
```

Vercel cannot reach a model on your local network, so with a Spark use `npm run sim:loop` there instead.
