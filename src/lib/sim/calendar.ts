export const PHASES = ["Morning", "Midday", "Afternoon", "Evening"] as const;
export const TICKS_PER_DAY = PHASES.length;

/** Day 1 of the simulation: Monday, 1st of March 1790. */
const EPOCH = Date.UTC(1790, 2, 1);
const DAY_MS = 86_400_000;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Tick 0 is the seeded opening. Ticks 1 to 4 make up day 1. */
export function dayOfTick(tick: number): number {
  return Math.max(1, Math.ceil(tick / TICKS_PER_DAY));
}

export function phaseOfTick(tick: number): (typeof PHASES)[number] {
  return PHASES[(Math.max(1, tick) - 1) % TICKS_PER_DAY]!;
}

export function isDayEnd(tick: number): boolean {
  return tick > 0 && tick % TICKS_PER_DAY === 0;
}

/**
 * The last tick of each day is the night at the Red Lion: the works and the
 * market are shut, and the town gathers in the taproom. It keeps the name
 * "Evening" in stored data and on the map's lighting.
 */
export function isTavernNight(tick: number): boolean {
  return isDayEnd(tick);
}

/** The first tick of a day after the first, when those who spent the night at the tavern go back. */
export function isFirstLight(tick: number): boolean {
  return tick > 1 && (tick - 1) % TICKS_PER_DAY === 0;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

export function dateLabel(day: number): string {
  const date = new Date(EPOCH + (day - 1) * DAY_MS);
  return `${WEEKDAYS[date.getUTCDay()]}, ${ordinal(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
