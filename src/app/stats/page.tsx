import type { Metadata } from "next";
import type { ReactNode } from "react";
import { loadVisits } from "@/lib/db/visits";
import { buildStats, dayOf, type Count, type VisitStats } from "@/lib/visits/stats";

export const metadata: Metadata = { title: "The Visitors’ Book", robots: { index: false, follow: false } };

// Every reading is fresh. The town in the layout still comes from its own cache.
export const dynamic = "force-dynamic";

type Book = { stats: VisitStats } | { notice: string };

async function openBook(today: string): Promise<Book> {
  const url = process.env.DATABASE_URL;
  if (!url) return { notice: "No visitors’ book is kept here, because this copy of the site has no database." };
  try {
    return { stats: buildStats(await loadVisits(url, today), today) };
  } catch (error) {
    console.error("Could not read the visits:", error instanceof Error ? error.message : "unknown error");
    return { notice: "The visitors’ book could not be opened. Please try again shortly." };
  }
}

const number = (value: number) => value.toLocaleString("en-GB");

function date(day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
}
const shortDate = (day: string) => date(day, { day: "numeric", month: "short" });

export default async function StatsPage() {
  const today = dayOf(new Date());
  const book = await openBook(today);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 md:px-8">
      <article className="bg-newsprint px-5 py-8 text-ink shadow-xl shadow-black/50 sm:px-10 sm:py-10">
        <header className="text-center">
          <h1 className="font-serif text-4xl leading-none sm:text-6xl">The Visitors’ Book</h1>
          <p className="mt-5 flex flex-wrap justify-between gap-x-6 border-y-2 border-ink py-1.5 text-sm">
            <span>{date(today)}</span>
            {"stats" in book && book.stats.since && <span>Kept since {date(book.stats.since)}</span>}
            <span>Days run midnight to midnight, UTC</span>
          </p>
        </header>
        {"stats" in book ? <Figures stats={book.stats} /> : <p className="py-16 text-center font-serif text-xl">{book.notice}</p>}
      </article>
    </main>
  );
}

function Figures({ stats }: { stats: VisitStats }) {
  return (
    <>
      <dl className="mt-8 grid divide-y divide-ink/40 text-center sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Total label="Today" count={stats.today} />
        <Total label="Last 7 days" count={stats.last7} />
        <Total label="Last 30 days" count={stats.last30} />
      </dl>

      <Section title="Day by day">
        <Daily days={stats.daily} />
      </Section>

      <div className="grid gap-x-10 md:grid-cols-[minmax(0,1fr)_16rem]">
        <Section title="Week by week">
          <Weekly weeks={stats.weekly} />
        </Section>
        <Section title="Page by page">
          <table className="w-full text-sm">
            <caption className="mb-2 text-left text-faded">Last 30 days</caption>
            <Head columns={["Page", "Views"]} />
            <tbody>
              {stats.pages.map(({ path, label, views }) => (
                <tr key={path} className="border-b border-ink/20">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {label} <span className="font-mono text-xs text-faded">{path}</span>
                  </th>
                  <td className="text-right font-mono">{number(views)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      <footer className="mt-8 border-t border-ink/40 pt-4 font-serif leading-relaxed text-pretty">
        <p className="max-w-[70ch]">
          Visitors are an estimate. The book keeps no names, addresses or cookies, only a mark that changes every day, so
          nobody can be recognised from one day to the next. Figures for more than a day therefore add up the daily ones: a
          reader who returns on three days is counted three times. Known robots are left out, and so is this page.
        </p>
      </footer>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 min-w-0 border-t border-ink/40 pt-5">
      <h2 className="mb-3 font-serif text-2xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Total({ label, count }: { label: string; count: Count }) {
  return (
    <div className="py-4 sm:py-1">
      <dt className="font-serif text-xl">{label}</dt>
      <dd className="mt-1">
        <span className="block font-serif text-5xl leading-tight">{number(count.views)}</span>
        <span className="block text-sm text-faded">{count.views === 1 ? "page view" : "page views"}</span>
        <span className="mt-1 block">
          <span className="font-mono">{number(count.visitors)}</span> {count.visitors === 1 ? "visitor" : "visitors"}
        </span>
      </dd>
    </div>
  );
}

function Head({ columns }: { columns: string[] }) {
  return (
    <thead className="text-faded">
      <tr className="border-b border-ink/40">
        {columns.map((column, i) => (
          <th key={column} scope="col" className={`pb-1 font-normal ${i === 0 ? "text-left" : "text-right"}`}>
            {column}
          </th>
        ))}
      </tr>
    </thead>
  );
}

const VIEWS = "bg-faded/70";
const VISITORS = "bg-ink";

function Daily({ days }: { days: VisitStats["daily"] }) {
  const highest = Math.max(1, ...days.map((day) => day.views));
  const share = (value: number) => `${(value / highest) * 100}%`;
  return (
    <>
      <p className="flex flex-wrap gap-x-5 text-sm">
        <Key look={VIEWS}>Page views</Key>
        <Key look={VISITORS}>Visitors</Key>
        <span className="text-faded">Tallest column: {number(Math.max(...days.map((day) => day.views)))} views</span>
      </p>
      <div aria-hidden="true" className="mt-4">
        <div className="flex h-44 border-b border-ink">
          {days.map(({ day, views, visitors }, i) => (
            <div key={day} className="group relative flex h-full flex-1 items-end justify-center px-px hover:bg-ink/10">
              <div className="relative h-full w-full max-w-6">
                <div className={`absolute inset-x-0 bottom-0 rounded-t-xs ${VIEWS}`} style={{ height: share(views) }} />
                <div className={`absolute inset-x-[25%] bottom-0 ${VISITORS}`} style={{ height: share(visitors) }} />
              </div>
              <p
                className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden bg-ink px-2 py-1 text-xs whitespace-nowrap text-newsprint group-hover:block ${i < 5 ? "left-0" : i >= days.length - 5 ? "right-0" : ""}`}
              >
                {shortDate(day)}: {number(views)} views, {number(visitors)} visitors
              </p>
            </div>
          ))}
        </div>
        <p className="mt-1.5 flex justify-between text-xs text-faded">
          <span>{shortDate(days[0]!.day)}</span>
          <span>{shortDate(days[Math.floor(days.length / 2)]!.day)}</span>
          <span>Today</span>
        </p>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold underline underline-offset-4 focus-visible:outline-ink">
          Read the daily figures
        </summary>
        <table className="mt-3 w-full max-w-md">
          <Head columns={["Day", "Page views", "Visitors"]} />
          <tbody>
            {[...days].reverse().map(({ day, views, visitors }) => (
              <tr key={day} className="border-b border-ink/20">
                <th scope="row" className="py-1 text-left font-normal">
                  {date(day, { weekday: "short", day: "numeric", month: "short" })}
                </th>
                <td className="text-right font-mono">{number(views)}</td>
                <td className="text-right font-mono">{number(visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function Key({ look, children }: { look: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-3 ${look}`} aria-hidden="true" />
      {children}
    </span>
  );
}

function Weekly({ weeks }: { weeks: VisitStats["weekly"] }) {
  const highest = Math.max(1, ...weeks.map((week) => week.views));
  return (
    <table className="w-full text-sm">
      <caption className="mb-2 text-left text-faded">Weeks start on Monday. Visitors are daily figures added up.</caption>
      <thead className="text-faded">
        <tr className="border-b border-ink/40 [&>th]:pb-1 [&>th]:font-normal">
          <th scope="col" className="text-left">Week of</th>
          <td className="hidden w-2/5 sm:table-cell" />
          <th scope="col" className="text-right">Page views</th>
          <th scope="col" className="text-right">Visitors</th>
        </tr>
      </thead>
      <tbody>
        {weeks.map(({ monday, views, visitors }, i) => (
          <tr key={monday} className="border-b border-ink/20">
            <th scope="row" className="py-1.5 text-left font-normal whitespace-nowrap">
              {shortDate(monday)}
              {i === 0 && <span className="text-faded">, so far</span>}
            </th>
            <td className="hidden px-3 sm:table-cell" aria-hidden="true">
              <div className={`h-2.5 rounded-r-xs ${VIEWS}`} style={{ width: `${(views / highest) * 100}%` }} />
            </td>
            <td className="text-right font-mono">{number(views)}</td>
            <td className="text-right font-mono">{number(visitors)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
