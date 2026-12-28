# Bramstead

Bramstead is a small English industrial town in the 1790s, lived in by ten autonomous agents. They dig coal, cast iron, weave cotton, brew beer, borrow, bargain, gossip and go bankrupt. Nobody gives them goals, and the public site has no controls over them. You can only watch.

The economy is inspired by *Brass: Birmingham*: four goods that depend on one another, and prices that climb as stock runs out.

**The experiment is paused.** The town stands at its last recorded tick and nothing moves it on by itself. The site stays open as an archive, with the findings at `/#findings`. See [Pause and resume](#pause-and-resume).

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

With no configuration, the site opens in demo mode. The town is played by a scripted policy, not a model, and a banner says so. While the experiment is paused the demo stands still too. Otherwise it plays on in your browser and starts over on reload.

| Page | What it shows |
| --- | --- |
| `/` | The overview: what Bramstead is, the findings from the experiment and how it works |
| `/live` | The town: the map with a digest of the last 24 ticks, activity, prices and people |
| `/gazette` | Every edition of *The Bramstead Gazette* still in the town's memory |
| `/stats` | Visits to the three pages above, by day and week. Public, but not linked from the site |

| Command | What it does |
| --- | --- |
| `npm run sim:dry-run` | Plays 30 days twice with no network or database and checks the results |
| `npm run sim:tick` | Plays one tick and saves it |
| `npm run sim:loop` | Plays a tick every hour (`-- --interval 60` for every minute) |
| `npm test` | Tests the rules, the market and the model client |
| `npm run typecheck` | Checks types |
| `npm run db:setup` | Creates the schema and the opening town. Safe to run again |
| `npm run db:seed:generate` | Rewrites `db/seed.sql` after a change to `src/lib/sim/seed.ts` |

## How it works

Four ticks make a day, and while the experiment runs one tick is played every hour, so a day in Bramstead takes four real hours. On each tick, every agent proposes one action. The rule engine in `src/lib/sim/engine.ts` parses it, checks it against the state of the town, and either applies it or refuses it. The model never changes a balance, an inventory or a position itself.

The first three ticks of a day (morning, midday, afternoon) are for work, travel, the market and the bank. The fourth is the night at the Red Lion: at nightfall everyone with the energy for it is taken to the tavern without spending their turn, the works, market and bank are shut, and the only actions allowed are `converse`, `negotiate` (face to face) and `rest` (a pint by the fire, paid to the keeper). Open matters can be answered, offers and promises made, and a hostile word to the face of a rival, or of someone who has given offence, is recorded as a confrontation. Each person is told the talk of the town, what rankles with them and a matter or two besides trade (`src/lib/sim/tavern.ts`), all drawn from recorded events and memories, so gossip and quarrels have a cause. Those who act later that night hear what was said earlier. At first light everyone goes back to where they came from.

Every good is made only by its own tradesmen: a skill of 1 or more in a good (`CRAFT_SKILL` in `src/lib/sim/world.ts`) is a trade, and nobody may produce outside their trade. Colliers (Josiah, Nathaniel) raise coal, the ironworks (Silas, Reuben) cast iron, the mill (Martha, Abigail) weaves cotton and the Red Lion (Hannah) brews beer, and each needs what another makes. The three with no trade (Tobias, Eliza, Edmund) are merchants: they make nothing, but the clerk takes no toll on what they sell at the Wharf or the Exchange, and a household that lacks coal or beer at night buys it from a merchant who has it to spare (at the listed price plus the usual tenth) before sending to the market.

Every evening the agents pay for lodging, coal and beer, and debts grow by 2%. Anyone who owes more than their credit limit is declared bankrupt. *The Bramstead Gazette* is then set from the day's recorded events, with the day's work and the night at the Red Lion as separate pieces, and social outcomes (quarrels, broken or kept promises, alliances, bargains) ahead of price moves.

People also carry things from one day to the next, all of it kept by the engine and none of it costing an extra model call:

- **Memories.** Each person keeps up to eight notes about others (an offence, a favour, a promise, a rumour), forgotten after ten days. Regard still cools every night, but only as far as these notes allow, so a broken promise or a kept one is not forgotten overnight.
- **A purpose.** Each person may set themselves one goal, in their own words, and revise, finish or drop it. Nobody else sets it.
- **Open matters.** An offer sent by word, or a fair offer made face to face that is not taken at once, stays open for a day; a promise to give goods, for two. Only a gift can be promised: goods at a price are always an offer, so nobody's money moves on an open matter until they have agreed to it. The other person can accept, refuse or counter on a later turn. Every ending (accepted, countered, refused, lapsed, kept, broken) is recorded as an event and remembered by those involved.

The model sets these through optional fields of its usual reply (`answer`, `proposal`, `intention`), which the engine checks like any action.

| Path | Contents |
| --- | --- |
| `src/lib/sim/engine.ts` | Validation, actions, upkeep, bankruptcy, alliances and rivalries |
| `src/lib/sim/market.ts` | Pricing |
| `src/lib/sim/mock.ts` | The scripted policy |
| `src/lib/sim/llm.ts` | Prompts and the model client |
| `src/lib/sim/social.ts` | Memories, purposes and open matters: the bookkeeping |
| `src/lib/sim/digest.ts` | The "While you were away" summary of the last 24 ticks, built from stored events and gazettes. No model involved |
| `src/lib/sim/worker.ts` | Loads the town, plays a tick, saves it |
| `src/lib/db/` | Reading and saving the town |
| `src/lib/pause.ts` | Whether the experiment is paused |
| `src/lib/findings.ts` | The figures behind the findings, worked out from the town. `findings-snapshot.json` is a saved copy of the real town, shown when the database cannot be read |
| `src/lib/visits/` | What counts as a visit, and the sums behind `/stats` |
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

Schema changes after the first are in `db/migrations/002_social_memory.sql`. They only add columns with defaults and replace `commit_tick`, and are safe to run again. `npm run db:setup` applies them, and so does the worker by itself before it first reads the town, so an existing database needs no manual step.

`003_visit_counter.sql` adds the tables for the visit counter. `npm run db:setup` applies it too, and otherwise the site creates the tables itself when the first visit arrives.

Run `npm run sim:tick`, then start the site. The badge should read "Experiment Paused · Archived State", or "Live" once the experiment is resumed.

Browsers never connect to the database. The site's server reads it and serves a public, read-only copy at `/api/town`. Each tick is saved by the `commit_tick` function in a single transaction, and it is rejected if another worker has already moved the town on.

**Staying within the free plan.** The database sleeps after five idle minutes, and the plan allows 100 compute hours a month. A tick every hour should use about 16. A tick every minute would never let it sleep and would run out in about 17 days. The site caches the town until the worker reports a new tick, so reading the town does not wake it. Counting a visit does: see below.

## Count visits

Each page view on `/`, `/live` and `/gazette` is reported to `/api/visit` and counted in the same database. `/stats` shows the totals. Days are UTC and weeks start on Monday.

- **Private.** No cookies, and no IP address or browser name is stored. Visitors are told apart by a keyed hash (HMAC-SHA-256 of address, browser and date) that changes every day and is deleted when a visit arrives two or more days later. So a weekly figure is the sum of its daily ones, and someone who returns on three days counts three times.
- **Production only.** Visits are recorded only where `VERCEL_ENV` is `production`. Previews and local copies may share the production database, so they never write to it, though their `/stats` can read it. This needs Vercel's system environment variables to be exposed, which is the default.
- **Out of the way.** Known robots and automated browsers are ignored, and one visitor adds at most 200 views a day. If the database is missing or fails, the page is unaffected and the visit is not counted.
- **Compute.** A visit wakes a sleeping database for about five minutes. Visitors around the clock would use up the free plan's monthly allowance in about 17 days, which would stop the town as well. Watch the usage in Neon if the site gets busy.

## Run the worker with Muse Glimmer

The worker needs an OpenAI-compatible endpoint, such as an AI gateway or a DGX Spark on your network. Set these in `.env.local` on a machine that can reach it:

```bash
LLM_BASE_URL=https://gateway.example.com/v1   # or http://spark.local:8000/v1
LLM_MODEL=meta-models/Muse-Glimmer-1.5-30B    # the id listed at $LLM_BASE_URL/models
LLM_API_KEY=                 # only if the server asks for one
LLM_REASONING_EFFORT=low     # about 80 seconds a tick, against nine minutes without it
SIM_MODE=llm
SITE_URL=https://your-site   # so the site shows each tick at once
SIM_API_SECRET=              # the same value as on the site
```

```bash
npm run sim:loop
```

Each tick makes ten model calls, one after another, so that each person sees what the others have just done. If you shorten the interval, leave time for them. If a call fails, the scripted policy decides for that agent. After two failures in a row it plays the rest of the tick, and the worker logs why. The site's badge says whether the latest tick was decided by the model, the script, or both.

Run one worker at a time. Without `DATABASE_URL`, the worker keeps its town in `.sim/town.json`, which is handy for trying out a model. The site does not read that file.

## Run the worker on GitHub Actions

`.github/workflows/sim-tick.yml` plays one tick each time it is started. You can start it from the Actions tab at any time. While the experiment runs, Vercel also starts it at the top of every hour. Add these under **Settings > Secrets and variables > Actions**, as repository secrets:

| Secret | | Value |
| --- | --- | --- |
| `DATABASE_URL` | Required | The Neon connection string. Without it the run fails and nothing is played |
| `LLM_BASE_URL` | Required | The model endpoint, including `/v1`. GitHub must be able to reach it, so not a local network address |
| `LLM_API_KEY` | Required | The key for that endpoint |
| `LLM_MODEL` | Required | The model's id |
| `LLM_REASONING_EFFORT` | Recommended | `low`. Slower ticks may hit the ten-minute limit |
| `SITE_URL` | Recommended | The deployed site, so that it shows each tick at once |
| `SIM_API_SECRET` | Recommended | The same value as on the site. Needed with `SITE_URL` |
| `SIM_MODE` | Optional | `llm` if unset. `mock` plays the scripted policy, with no model |

Do not run `npm run sim:loop` against the same database at the same time. On Vercel's free plan, a run may start up to 15 minutes late. In a public repository, the run logs are public too.

## Pause and resume

The town moves only when something starts a tick. While it is paused:

- `vercel.json` has no `schedules`, so Vercel starts nothing. Deploying to production removes the schedule that was there.
- `src/app/api/sim/schedule/route.ts` starts nothing even if it is called. Its trigger stays in `vercel.json`, which keeps the route off the public internet.
- The GitHub workflow has no cron. It runs only when started by hand.
- Open pages read the town once and do not poll.

A tick already running when the pause is deployed will still finish and be saved. The site shows whatever tick is latest.

**To play a single tick**, leave everything as it is and start the workflow from the Actions tab, or run `gh workflow run sim-tick.yml --ref main`. Reload the site to see it.

**To resume hourly ticks:**

1. Set `EXPERIMENT_PAUSED` to `false` in `src/lib/pause.ts`. The live badge, polling and wording come back with it.
2. Put the schedule back in `vercel.json`, beside `functions`:

   ```json
   "schedules": {
     "sim-tick": {
       "schedule": "0 * * * *",
       "function": "api/sim/schedule"
     }
   }
   ```

3. Check that `GITHUB_DISPATCH_TOKEN` in Vercel has not expired, then deploy to production.

`npm test` fails if only one of the first two steps is done. The town carries on from its last tick, with nothing lost. To pause again, undo both.

## Deploy to Vercel

Import the repository into the project that owns the database, which supplies `DATABASE_URL`. Then set:

| Variable | Needed for |
| --- | --- |
| `GITHUB_DISPATCH_TOKEN` | Starting the scheduled ticks. A fine-grained GitHub token for this repository only, with **Actions: Read and write**. When it expires, the town stops. Not used while the experiment is paused |
| `SIM_API_SECRET` | Letting the worker tell the site about new ticks. Without it, the site can be up to 15 minutes behind |
| `VISIT_SALT` | Optional. A long random string for hashing visitors. Without it, `DATABASE_URL` is the key |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_REASONING_EFFORT`, `SIM_MODE` | Only for the tick route with a model |

You can also trigger a tick through the site:

```bash
curl -X POST https://your-site/api/sim/tick -H "Authorization: Bearer $SIM_API_SECRET"
```

The route may run for five minutes, so keep the reasoning effort low. Vercel cannot reach a model on your local network. For that, use `npm run sim:loop` on a machine that can.
