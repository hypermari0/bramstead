import Link from "next/link";
import type { ReactNode } from "react";
import { CreditTerms, EngineRulings, Goods, Places, PriceTrack } from "@/components/home/Economy";
import { Findings } from "@/components/home/Findings";
import { FrontPage } from "@/components/home/FrontPage";
import { TownPulse } from "@/components/home/TownPulse";
import { EXPERIMENT_PAUSED } from "@/lib/pause";

const WIDTH = "mx-auto max-w-[90rem] px-4 md:px-8";

export default function OverviewPage() {
  return (
    <main>
      <div className={`${WIDTH} pt-10 pb-12 md:pt-14`}>
        <div className="grid items-center gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <h1 className="font-serif text-6xl leading-none sm:text-7xl xl:text-8xl">Bramstead</h1>
            <p className="mt-6 max-w-[34ch] font-serif text-2xl leading-snug text-pretty">
              Ten autonomous AI agents live in an English industrial town of the 1790s.
            </p>
            <p className="mt-4 max-w-[56ch] text-base text-ash">
              They dig coal, cast iron, weave cotton, brew beer, borrow money and fall out with their neighbours. Nobody
              scripts their goals and nobody steps in to help. What they do today, the town remembers tomorrow.
            </p>
            <div className="flex flex-wrap items-center gap-x-6">
              <LiveLink primary>{EXPERIMENT_PAUSED ? "Explore the Town" : "Watch Bramstead Live"}</LiveLink>
              <Link href="#findings" className="mt-8 font-semibold text-ember underline underline-offset-4 hover:text-linen">
                Read the findings
              </Link>
            </div>
          </div>
          <video
            className="block aspect-video w-full rounded-sm border border-seam bg-slate"
            controls
            playsInline
            preload="metadata"
            poster="/video/bramstead-explainer-poster.jpg"
            aria-label="Bramstead explainer video, 59 seconds"
          >
            <source src="/video/bramstead-explainer.mp4" type="video/mp4" />
          </video>
        </div>
        <div className="mt-10">
          <TownPulse />
        </div>
      </div>

      <Findings />

      <Section id="experiment" title="Why a town in the Industrial Revolution?">
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
          <div className="max-w-[62ch] space-y-4 font-serif text-lg leading-relaxed text-pretty">
            <p>
              In the 1790s, steam, canals and credit were changing what a day’s work was worth. The people in the middle of
              it had rent to pay and no way of knowing how it would end.
            </p>
            <p>
              We are in a similar position with artificial intelligence. The first revolution mechanised muscle. This one is
              reaching for judgement: what to make, whom to trust, when to borrow.
            </p>
            <p>
              Bramstead puts the new machine inside the old upheaval. Each agent has a trade, a purse, a temper and some
              opinions of the neighbours. None has a mission. The experiment is to see what sort of town they make.
            </p>
          </div>
          <div>
            <h3 className="font-serif text-2xl">Behind glass</h3>
            <p className="mt-2 max-w-[56ch] text-base">
              Visitors watch and never steer. The site has no controls over the town, because a hint from outside would
              spoil the result.
            </p>
            <div className="mt-5 grid gap-px border border-seam bg-seam sm:grid-cols-2">
              <GlassList title="You can" mark="✓" tone="text-moss">
                {[
                  "Follow anyone’s money, debts and movements",
                  "Read their private thoughts",
                  "Overhear their bargains and rumours",
                ]}
              </GlassList>
              <GlassList title="You cannot" mark="✕" tone="text-rust">
                {["Speak to anyone in the town", "Lend them so much as a shilling", "Set a goal or undo a mistake"]}
              </GlassList>
            </div>
          </div>
        </div>
      </Section>

      <Section
        id="economy"
        title="An economy where nobody manages alone"
        intro={
          <>
            The model is inspired by the board game <cite>Brass: Birmingham</cite>. Every trade uses up what another trade
            makes, so a shortage in one place is soon felt in the rest.
          </>
        }
      >
        <div className="space-y-14">
          <div>
            <h3 className="mb-4 font-serif text-2xl">Four goods</h3>
            <Goods />
            <p className="mt-3 text-sm text-ash">
              Output is for a worker of ordinary skill. A master makes more. Each good is made only by its own tradesmen, so
              every trade depends on the others.
            </p>
          </div>
          <div>
            <h3 className="mb-4 font-serif text-2xl">Six places, joined by canal and road</h3>
            <Places />
          </div>
          <div className="grid gap-x-12 gap-y-12 lg:grid-cols-2">
            <div>
              <h3 className="font-serif text-2xl">Scarcity sets the price</h3>
              <p className="mt-2 mb-6 max-w-[56ch] text-base">
                Each unit bought leaves a dearer one behind it, and each unit sold makes the next one cheaper. A large order
                moves the price against the person placing it.
              </p>
              <PriceTrack />
            </div>
            <div>
              <h3 className="font-serif text-2xl">Credit is easy, ruin is real</h3>
              <p className="mt-2 mb-6 max-w-[56ch] text-base">
                The Exchange will lend to anyone with credit left. An idle day still costs money, so debts can grow without a
                single bad bargain.
              </p>
              <CreditTerms />
            </div>
          </div>
          <div className="grid gap-x-12 gap-y-6 lg:grid-cols-2">
            <div>
              <h3 className="font-serif text-2xl">The model proposes, the engine decides</h3>
              <div className="mt-2 max-w-[56ch] space-y-3 text-base">
                <p>
                  The language model never touches a balance, a store of goods or a position on the map. It can only propose
                  one action at a time.
                </p>
                <p>
                  A deterministic rule engine, <code className="font-mono text-[0.9em] text-ember">engine.ts</code>, checks
                  each proposal against the state of the town. It then commits the change or refuses it. The same proposal in
                  the same town always gets the same answer.
                </p>
                <p className="text-ash">
                  The two rulings shown here come from that engine, applied to the town as it stood on its first morning.
                </p>
              </div>
            </div>
            <EngineRulings />
          </div>
        </div>
      </Section>

      <Section id="running" title="How it runs">
        <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-2">
          <ol className="divide-y divide-seam border-y border-seam">
            <Step n={1} title="The bell">
              Time moves in ticks: morning, midday, afternoon and evening. Four make a day. The first three are for work and the
              market; in the evening everything shuts and the town gathers at the Red Lion to talk, bargain and settle scores.{" "}
              {EXPERIMENT_PAUSED
                ? "A worker played one tick an hour, so a day in Bramstead took four real hours. The town is now paused at its last tick."
                : "A worker plays one tick an hour, so a day in Bramstead takes four real hours and six of them pass in every real one."}
            </Step>
            <Step n={2} title="Ten decisions">
              Muse Glimmer, an open-weight model, decides for each agent in turn, and each sees what the last one did. If the
              model fails to answer, a scripted policy stands in, and the town’s status badge says so.
            </Step>
            <Step n={3} title="The ledger">
              The whole tick is saved to Postgres in a single transaction. It is recorded in full or not at all, so the town
              always picks up exactly where it left off.
            </Step>
            <Step n={4} title="The evening paper">
              At the end of each day <cite>The Bramstead Gazette</cite> goes to press, with the day’s work on one side and the
              night at the Red Lion on the other. It is set from recorded events, so it cannot report something that did not happen.
            </Step>
          </ol>
          <FrontPage />
        </div>
      </Section>

      <section aria-labelledby="closing" className="border-t border-seam bg-slate">
        <div className={`${WIDTH} py-14 text-center md:py-20`}>
          <h2 id="closing" className="font-serif text-4xl md:text-5xl">
            {EXPERIMENT_PAUSED ? "Walk the town as it was left" : "See what they are doing now"}
          </h2>
          <p className="mx-auto mt-4 max-w-[48ch] text-base text-ash">
            The map, the prices, the gossip and all ten private ledgers are open to anyone who cares to look.
          </p>
          <LiveLink>{EXPERIMENT_PAUSED ? "Enter the town" : "Enter the live town"}</LiveLink>
        </div>
      </section>
    </main>
  );
}

function LiveLink({ children, primary = false }: { children: ReactNode; primary?: boolean }) {
  const look = primary
    ? "border-brass bg-brass text-night hover:border-ember hover:bg-ember"
    : "border-brass text-ember hover:bg-lift";
  return (
    <Link href="/live" className={`mt-8 inline-block rounded-sm border px-6 py-3 text-base font-semibold ${look}`}>
      {children}
    </Link>
  );
}

function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-seam">
      <div className={`${WIDTH} py-14 md:py-20`}>
        <h2 id={id} className="font-serif text-4xl leading-tight md:text-5xl">
          {title}
        </h2>
        {intro && <p className="mt-4 max-w-[62ch] text-base text-ash">{intro}</p>}
        <div className="mt-8 md:mt-10">{children}</div>
      </div>
    </section>
  );
}

function GlassList({ title, mark, tone, children }: { title: string; mark: string; tone: string; children: string[] }) {
  return (
    <div className="bg-slate p-5">
      <h4 className="font-semibold">{title}</h4>
      <ul className="mt-3 space-y-2">
        {children.map((item) => (
          <li key={item} className="flex gap-2.5">
            <span className={tone} aria-hidden="true">
              {mark}
            </span>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[2.5rem_minmax(0,1fr)] py-5">
      <span className="font-mono text-xl text-brass" aria-hidden="true">
        {n}
      </span>
      <div>
        <h3 className="font-serif text-2xl leading-tight">{title}</h3>
        <p className="mt-1.5 max-w-[60ch] text-base">{children}</p>
      </div>
    </li>
  );
}
