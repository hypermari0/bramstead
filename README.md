# Bramstead

Bramstead is a small English industrial town in the 1790s, lived in by ten autonomous agents. They dig coal, cast iron, weave cotton, brew beer, borrow, bargain, gossip and go bankrupt. Nobody gives them goals, and the public site has no controls over them. You can only watch.

The economy is inspired by *Brass: Birmingham*: four goods that depend on one another, and prices that climb as stock runs out.

## Run it

Needs Node 20.12 or newer.

```bash
npm install
npm run dev
```

With no configuration, the site opens in demo mode. The town is played in your browser by a scripted policy and starts over on reload. A banner says so.

| Command | What it does |
| --- | --- |
| `npm run sim:dry-run` | Plays 30 days twice with no network or database and checks the results |
| `npm run sim:tick` | Plays one tick and saves it |
| `npm run sim:loop` | Plays a tick every 60 seconds (`-- --interval 30` to change) |
| `npm test` | Tests the rules, the market and the model client |
| `npm run typecheck` | Checks types |
| `npm run db:seed:generate` | Rewrites `supabase/seed.sql` after a change to `src/lib/sim/seed.ts` |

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
| `src/components/` | The site |

## Set up Supabase

1. Create a project.
2. In the SQL editor, run `supabase/migrations/001_bramstead_schema.sql`, then `supabase/seed.sql`. With `psql`:

   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/001_bramstead_schema.sql -f supabase/seed.sql
   ```

3. Copy `.env.example` to `.env.local` and fill in the three Supabase values.
4. Run `npm run sim:tick`, then reload the site. The badge should read "Live".

Anyone can read the tables. Only the service role can write. Each tick is saved by the `commit_tick` function in a single transaction, and it is rejected if another worker has already moved the town on.

## Run the worker on a DGX Spark

The worker needs an OpenAI-compatible endpoint. Serve Muse Glimmer on the Spark with whichever server you prefer, then set these in `.env.local` on a machine that can reach it:

```bash
LLM_BASE_URL=http://spark.local:8000/v1
LLM_MODEL=muse-glimmer   # the id listed at $LLM_BASE_URL/models
LLM_API_KEY=             # only if the server asks for one
SIM_MODE=llm
```

```bash
npm run sim:loop
```

Each tick makes ten model calls, one after another, so choose an interval the model can keep up with. If a call fails, the scripted policy decides for that agent. After two failures in a row it plays the rest of the tick, and the worker logs why. The site's badge says whether the latest tick was decided by the model, the script, or both.

Run one worker at a time. Without Supabase settings, the worker keeps its town in `.sim/town.json`, which is handy for trying out a model. The site does not read that file.

## Deploy to Vercel

Import the repository and set:

| Variable | Needed for |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The live site. Set them before building, since they are compiled in |
| `SUPABASE_SERVICE_ROLE_KEY`, `SIM_API_SECRET` | Only for the tick route |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `SIM_MODE` | Only for the tick route with a model |

If the worker runs on the Spark, the site needs only the first two.

The tick route is optional:

```bash
curl -X POST https://your-site/api/sim/tick -H "Authorization: Bearer $SIM_API_SECRET"
```

Vercel cannot reach a model on your local network, so with a Spark use `npm run sim:loop` there instead.
