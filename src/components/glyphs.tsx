import type { ReactNode } from "react";
import type { Agent, LocationId, Resource } from "@/lib/sim/types";

export function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("");
}

export function GoodGlyph({ resource, className = "size-5" }: { resource: Resource; className?: string }) {
  const shapes: Record<Resource, ReactNode> = {
    coal: <path d="M3 15 5 9l5-4 6 2 2 5-3 5H7zM5 9l5 2 6-4M10 11l5 6M10 11l-3 6" />,
    iron: <path d="m2 14 3-5h7l-3 5zM9 14l3-5M8 9l2.5-4H17l-2.5 4M12 9h2.500M9 14h6l3-5h-3.500M17 5l1 4" />,
    cotton: <path d="M10 11a3.200 3.200 0 1 1-4-4 3.200 3.200 0 0 1 6-2 3.200 3.200 0 0 1 4 5 3.200 3.200 0 0 1-6 1Zm0 0v7M10 15l-4-2M10 16l4-2" />,
    beer: <path d="M4 6h9v11H4zM13 8h2.500a1.500 1.500 0 0 1 1.500 1.500v3a1.500 1.500 0 0 1-1.500 1.500H13M4 6a2 2 0 0 1 2-3 3 3 0 0 1 5 0 2 2 0 0 1 2 3M7 9v5M10 9v5" />,
  };
  return (
    <svg
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.2}
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {shapes[resource]}
    </svg>
  );
}

/** A person's round seal, used on the map and wherever they are mentioned. */
export function Seal({
  agent,
  selected = false,
  size = "md",
}: {
  agent: Agent;
  selected?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const sizes = { sm: "size-6 text-[0.625rem]", md: "size-7 text-[0.6875rem]", lg: "size-12 text-base" };
  const look = selected
    ? "bg-ember text-night border-ember"
    : agent.status === "bankrupt"
      ? "bg-night text-rust border-rust border-dashed"
      : "bg-lift text-linen border-brass";
  return (
    <span
      aria-hidden="true"
      className={`${sizes[size]} ${look} grid shrink-0 place-items-center rounded-full border font-semibold`}
    >
      {initials(agent.name)}
    </span>
  );
}

const stroke = { fill: "var(--color-slate)", stroke: "#b9ad93", strokeWidth: 1.4, strokeLinejoin: "round" } as const;

function Smoke({ x, y }: { x: number; y: number }) {
  return (
    <g fill="#c9c2b2" stroke="none">
      <circle className="smoke" cx={x} cy={y} r={7} />
      <circle className="smoke" cx={x + 3} cy={y - 8} r={8} />
      <circle className="smoke" cx={x + 7} cy={y - 17} r={10} />
    </g>
  );
}

function windows(xs: number[], ys: number[], w = 6, h = 8) {
  return ys.flatMap((y) =>
    xs.map((x) => <rect key={`${x}-${y}`} className="window" x={x} y={y} width={w} height={h} strokeWidth={0.7} />),
  );
}

/** Each building is drawn around (0, 0), with its ground line at y = 40. */
export function Building({ id }: { id: LocationId }) {
  switch (id) {
    case "colliery":
      return (
        <g {...stroke}>
          <path d="M-78 40-58 18l12 6 14 16z" fill="#0e1114" />
          <path d="M-58 18l4 12M-46 24l-8 6-10 10M-54 30l12 10" fill="none" strokeWidth={0.8} />
          <path d="M-8-44-28 40M8-44l22 84M-12-24h26M-18 2h38M-12-24 20 2M14-24-18 2M-18 2l44 38M20 2l-44 38" fill="none" />
          <circle cx={0} cy={-46} r={15} fill="var(--color-slate)" />
          <path d="M0-61v30M-15-46h30M-10.600-56.600l21.200 21.200M10.600-56.600l-21.200 21.200" strokeWidth={0.8} />
          <path d="M14-42 52 14" fill="none" strokeWidth={0.9} />
          <path d="M34 40V14l18-12 26 12v26z" />
          <path d="M34 14h44" fill="none" />
          <path d="M66 6v-24h7V11" />
          <Smoke x={70} y={-24} />
          {windows([41, 60], [21])}
        </g>
      );
    case "foundry":
      return (
        <g {...stroke}>
          <Smoke x={-47} y={-64} />
          <Smoke x={-19} y={-48} />
          <path d="M-54 40v-96h12l4 96zM-26 40v-80h11l4 80z" />
          <path d="M-55-50h14M-27-34h13" strokeWidth={0.8} />
          <path d="M-76 40V12h34v28z" />
          <path d="M-14 40V2l22-16V2l22-16V2l22-16V2l22-16v54z" />
          <path className="furnace" d="M-4 40V26a9 9 0 0 1 18 0v14z" />
          {windows([26, 40, 54], [16], 7, 9)}
        </g>
      );
    case "mill":
      return (
        <g {...stroke}>
          <Smoke x={66} y={-62} />
          <path d="M58 40v-94h11l5 94z" />
          <path d="M-62 40v-78L-4-56l58 18v78z" />
          <path d="M-62-38H54" fill="none" />
          {windows([-54, -39, -24, -9, 6, 21, 36], [-31, -13, 5, 23], 7, 10)}
          <circle cx={-70} cy={24} r={18} fill="none" />
          <path d="M-70 6v36M-88 24h36M-82.700 11.300l25.400 25.400M-57.300 11.300l-25.400 25.400" strokeWidth={0.9} />
        </g>
      );
    case "wharf":
      return (
        <g {...stroke}>
          <path d="M-70 40V4l20-16L-30 4v36z" />
          <path d="M-70 4h40" fill="none" />
          <rect x={-57} y={16} width={14} height={24} fill="var(--color-night)" />
          {windows([-54], [-4], 8, 7)}
          <path d="M2 40V-44M-6 40H10M2-40 48-22M2-14l34-14M48-22v26" fill="none" />
          <path d="M42 4h12v10H42z" />
          <path d="M-24 34h14v6h-14zM-21 27h9v7h-9z" />
          <path d="M22 30h64l-8 14H30z" fill="#26343a" />
          <path d="M56 30V18h20v12" />
          {windows([60, 68], [21], 5, 5)}
        </g>
      );
    case "tavern":
      return (
        <g {...stroke}>
          <path d="M30-14v-26h9v32" />
          <Smoke x={34} y={-46} />
          <path d="M-52 40V2h92v38z" />
          <path d="M-60 4-34-30-8 4zM-14 4l24-34h22L48 4z" />
          <path d="M-52 20h92M-30 2v38M18 2v38" fill="none" strokeWidth={0.7} />
          <rect x={-14} y={16} width={14} height={24} fill="var(--color-night)" />
          {windows([-46, 4, 26], [24], 8, 9)}
          {windows([-38, 16], [-12], 8, 9)}
          <path d="M-52-2h-24M-72-2v5M-58-2v5" fill="none" />
          <rect x={-77} y={3} width={24} height={20} fill="#6d3425" />
          <path d="M-71 18c0-7 3-9 6-9s4 2 4 4-2 2-2 5" fill="none" stroke="#f0b95e" />
        </g>
      );
    case "exchange":
      return (
        <g {...stroke}>
          <path d="M-10-46h20v-10L0-64l-10 8z" />
          <circle cx={0} cy={-51} r={4} className="window" strokeWidth={0.8} />
          <path d="M-68 40V-2h136v42z" />
          <path d="M-46-14 0-44l46 30z" />
          <circle cx={0} cy={-25} r={6} fill="none" />
          <path d="M-46-14h92v7h-92z" />
          {[-41, -22, -3, 16, 35].map((x) => (
            <path key={x} d={`M${x}-7h6v43h-6z`} />
          ))}
          <path d="M-50 36H50v4H-50z" />
          {windows([-62, 53], [8], 8, 14)}
          {windows([-32, 25], [6], 6, 14)}
          {windows([-13, 7], [6], 6, 14)}
        </g>
      );
  }
}
