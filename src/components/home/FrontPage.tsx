"use client";

import Link from "next/link";
import { useTown } from "../TownProvider";

/** A cutting from the newest edition. */
export function FrontPage() {
  const edition = useTown().snapshot.state.gazettes.at(-1);
  return (
    <figure className="bg-newsprint px-5 py-6 text-ink shadow-xl shadow-black/50 sm:px-8">
      <p className="text-center font-serif text-3xl leading-none sm:text-4xl">The Bramstead Gazette</p>
      {edition ? (
        <>
          <p className="mt-4 flex flex-wrap justify-between gap-x-6 border-y-2 border-ink py-1 text-sm">
            <span>No. {edition.day + 1}</span>
            <span>{edition.dateLabel}</span>
          </p>
          <p className="mt-5 text-center font-serif text-2xl leading-tight text-balance sm:text-3xl">{edition.headline}</p>
          <p className="mt-3 font-serif leading-relaxed text-pretty">{edition.lead}</p>
          <Link href="/gazette" className="mt-4 inline-block font-semibold underline underline-offset-4 focus-visible:outline-ink">
            Read the full edition
          </Link>
        </>
      ) : (
        <p className="mt-4 border-t-2 border-ink pt-4 text-center font-serif text-lg">
          The first edition is printed at the end of the first day.
        </p>
      )}
    </figure>
  );
}
