"use client";

import { useEffect, useRef, useState } from "react";
import type { Agent } from "@/lib/sim/types";
import { initials } from "./glyphs";

export type PortraitSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZES: Record<PortraitSize, string> = {
  xs: "size-5 text-[0.5rem]",
  sm: "size-6 text-[0.625rem]",
  md: "size-8 text-xs",
  lg: "size-12 text-base",
  xl: "size-16 text-xl",
};

/** Larger medallions get a heavier ring. */
const RINGS: Record<PortraitSize, string> = {
  xs: "border",
  sm: "border",
  md: "border-[1.5px]",
  lg: "border-2",
  xl: "border-[3px]",
};

export function portraitSrc(agentId: string): string {
  return `/portraits/${agentId}.webp`;
}

/**
 * A person's round medallion: a 1790s portrait inside a brass ring on dark slate.
 * If the picture cannot be loaded, the ring holds the person's initials instead.
 */
export function AgentPortrait({
  agent,
  size = "md",
  selected = false,
  className = "",
}: {
  agent: Pick<Agent, "id" | "name" | "status">;
  size?: PortraitSize;
  selected?: boolean;
  className?: string;
}) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const failed = failedId === agent.id;

  // An error can fire before hydration, when no handler is attached yet.
  useEffect(() => {
    const el = image.current;
    if (el && el.complete && el.naturalWidth === 0) setFailedId(agent.id);
  }, [agent.id]);

  const bankrupt = agent.status === "bankrupt";
  const ring = selected
    ? "border-ember bg-ember text-night"
    : bankrupt
      ? "border-dashed border-rust bg-night text-rust"
      : "border-brass bg-slate text-linen";

  return (
    <span
      aria-hidden="true"
      className={`${SIZES[size]} ${RINGS[size]} ${ring} ${className} relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold select-none`}
    >
      {failed ? (
        initials(agent.name)
      ) : (
        // A plain <img>: the files are already 256px WebP, and the fallback needs to see load errors.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={image}
          src={portraitSrc(agent.id)}
          alt=""
          width={256}
          height={256}
          decoding="async"
          draggable={false}
          onError={() => setFailedId(agent.id)}
          className={`size-full rounded-full object-cover ${bankrupt ? "opacity-70 grayscale" : ""}`}
        />
      )}
    </span>
  );
}
