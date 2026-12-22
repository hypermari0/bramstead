"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { dateLabel, dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import { useTown } from "./TownProvider";

const PAGES = [
  { href: "/", label: "The town" },
  { href: "/gazette", label: "The Gazette" },
];

export function Masthead() {
  const pathname = usePathname();
  const { snapshot, source } = useTown();
  const { tick } = snapshot.state;

  return (
    <header>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 px-4 pt-5 pb-4 md:px-8">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <Link href="/" className="font-serif text-4xl leading-none text-linen md:text-5xl">
            Bramstead
          </Link>
          <p className="text-ash" suppressHydrationWarning>
            {dateLabel(dayOfTick(tick))}, {phaseOfTick(tick).toLowerCase()}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <nav aria-label="Pages" className="flex gap-5">
            {PAGES.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? "page" : undefined}
                className="border-b-2 border-transparent py-1 text-ash hover:text-linen aria-[current=page]:border-brass aria-[current=page]:text-linen"
              >
                {label}
              </Link>
            ))}
          </nav>
          <StatusBadge />
        </div>
      </div>
      {source.kind === "demo" && (
        <p className="border-t border-seam bg-lift px-4 py-2 text-sm text-linen md:px-8">
          <strong className="font-semibold text-ember">Demo mode.</strong>{" "}
          {source.problem
            ? "The live town could not be reached, so this is a stand-in."
            : "This is a stand-in for the live town."}{" "}
          It is played out in your browser by a scripted policy, not a language model, and it starts over when you
          reload.
        </p>
      )}
    </header>
  );
}

function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function ago(from: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(from)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

function StatusBadge() {
  const { connection, snapshot } = useTown();
  const now = useNow();
  const looks = {
    demo: { dot: "bg-ember", label: "Demo mode" },
    connecting: { dot: "bg-ash", label: "Live, connecting" },
    live: { dot: "bg-moss", label: "Live" },
    lost: { dot: "bg-rust", label: "Live, connection lost" },
  } as const;
  const { dot, label } = looks[connection];
  const minds = { llm: "language model", mock: "scripted policy", mixed: "language model, partly scripted" }[snapshot.mind];

  return (
    <p role="status" className="flex items-center gap-2 rounded-full border border-seam px-3 py-1 text-sm">
      <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
      <span className="font-medium">{label}</span>
      {snapshot.updatedAt && now !== null && (
        <span className="text-ash">
          {minds}, last tick {ago(snapshot.updatedAt, now)}
        </span>
      )}
    </p>
  );
}
