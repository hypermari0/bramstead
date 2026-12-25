"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/sim/money";
import type { GazetteEdition } from "@/lib/sim/types";
import { useTown } from "./TownProvider";

export function GazetteView() {
  const { gazettes } = useTown().snapshot.state;
  // Until a reader picks a back number, the page follows the newest edition.
  const [chosenDay, setChosenDay] = useState<number | null>(null);
  const editions = [...gazettes].reverse();
  const edition = editions.find((candidate) => candidate.day === chosenDay) ?? editions[0];

  if (!edition) {
    return <p className="px-4 py-16 text-center text-ash">The first edition is printed at the end of the first day.</p>;
  }
  return (
    <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 md:px-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <Edition edition={edition} />
      <nav aria-labelledby="back-numbers" className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
        <h2 id="back-numbers" className="font-serif text-xl">
          Back numbers
        </h2>
        <ul className="mt-2 max-h-96 overflow-y-auto lg:max-h-none">
          {editions.map((item, i) => {
            const current = item.day === edition.day;
            return (
              <li key={item.day} className="border-t border-seam">
                <button
                  type="button"
                  aria-current={current ? "true" : undefined}
                  onClick={() => setChosenDay(i === 0 ? null : item.day)}
                  className={`w-full px-2 py-2.5 text-left ${current ? "bg-lift" : "hover:bg-slate"}`}
                >
                  <span className="block text-xs text-ash">{item.dateLabel}</span>
                  <span className={`font-serif leading-snug ${current ? "text-ember" : ""}`}>{item.headline}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

function Edition({ edition }: { edition: GazetteEdition }) {
  return (
    <article className="bg-newsprint px-5 py-8 text-ink shadow-xl shadow-black/50 sm:px-10 sm:py-10">
      <header className="text-center">
        <p className="font-serif text-4xl leading-none sm:text-6xl">The Bramstead Gazette</p>
        <p className="mt-5 flex flex-wrap justify-between gap-x-6 border-y-2 border-ink py-1.5 text-sm">
          <span>No. {edition.day + 1}</span>
          <span>{edition.dateLabel}</span>
          <span className="hidden sm:inline">Price threepence</span>
        </p>
      </header>

      <h1 className="mx-auto mt-8 max-w-3xl text-center font-serif text-3xl leading-tight sm:text-5xl sm:leading-[1.1]">
        {edition.headline}
      </h1>
      <p className="mx-auto mt-5 max-w-[60ch] font-serif text-lg leading-relaxed text-pretty sm:text-xl">{edition.lead}</p>

      <div className="mt-8 grid gap-8 border-t border-ink/40 pt-6 md:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="gap-8 font-serif leading-relaxed sm:columns-2">
          {edition.articles.map((article) => (
            <section key={article.heading} className="mb-6 break-inside-avoid">
              {article.section && (
                <p className="text-xs tracking-widest text-faded uppercase">
                  {article.section === "day" ? "By day" : "By night"}
                </p>
              )}
              <h2 className="text-xl leading-snug font-semibold">{article.heading}</h2>
              <p className="mt-1.5">{article.body}</p>
            </section>
          ))}
        </div>
        <div className="space-y-8 md:border-l md:border-ink/40 md:pl-6">
          <table className="w-full text-sm">
            <caption className="mb-2 text-left font-serif text-xl font-semibold">Prices at the bell</caption>
            <thead className="text-left text-faded">
              <tr className="border-b border-ink/40 [&>th]:pb-1 [&>th]:font-normal">
                <th scope="col">Good</th>
                <th scope="col" className="text-right">Open</th>
                <th scope="col" className="text-right">Close</th>
              </tr>
            </thead>
            <tbody>
              {edition.prices.map((price) => (
                <tr key={price.resource} className="border-b border-ink/20 [&>td]:py-1.5">
                  <th scope="row" className="py-1.5 text-left font-normal capitalize">{price.resource}</th>
                  <td className="text-right font-mono text-faded">{formatMoney(price.open)}</td>
                  <td className="text-right font-mono">
                    {formatMoney(price.close)}
                    <span className="ml-1" aria-hidden="true">
                      {price.close > price.open ? "▲" : price.close < price.open ? "▼" : "■"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <section>
            <h2 className="font-serif text-xl font-semibold">Notices</h2>
            <ul className="mt-2 space-y-3 font-serif leading-snug">
              {edition.notices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </article>
  );
}
