import { toShilling } from "./money";
import type { LocationId, Market, MarketPrice, Resource } from "./types";
import { getLocation, RULES } from "./world";

/**
 * The market works like a row of cubes on a price track. Each unit taken
 * exposes a dearer one behind it, and each unit returned fills the cheapest
 * gap, so a large order moves the price against the person placing it.
 */
export function unitPrice(entry: Pick<MarketPrice, "basePrice" | "targetStock">, stock: number): number {
  const scarcity = 1 - stock / entry.targetStock;
  const factor = Math.min(3, Math.max(0.35, Math.exp(scarcity * 0.95)));
  return Math.max(0.05, toShilling(entry.basePrice * factor));
}

function isSource(resource: Resource, locationId: LocationId): boolean {
  return getLocation(locationId).produces === resource;
}

/** Cost of buying from the market at a given location. */
export function quoteBuy(
  market: Market,
  resource: Resource,
  quantity: number,
  locationId: LocationId,
): number {
  const entry = market[resource];
  let total = 0;
  for (let i = 0; i < quantity; i++) total += unitPrice(entry, entry.stock - i);
  if (isSource(resource, locationId)) total *= 1 - RULES.sourceDiscount;
  return toShilling(total);
}

/** Proceeds of selling to the market at a given location, after the toll. */
export function quoteSell(
  market: Market,
  resource: Resource,
  quantity: number,
  locationId: LocationId,
  /** A merchant pays no clerk's toll away from the works (see RULES.merchantToll). */
  merchant = false,
): number {
  const entry = market[resource];
  let total = 0;
  for (let i = 1; i <= quantity; i++) total += unitPrice(entry, entry.stock + i);
  // The pit-head and the works gate always pay less than the open market.
  // The seller's discount is larger than the buyer's so that a good can never
  // be bought and sold back on the same spot at a profit.
  const toll = isSource(resource, locationId)
    ? RULES.sellToll + RULES.sourceDiscount
    : merchant
      ? RULES.merchantToll
      : RULES.sellToll;
  return toShilling(total * (1 - toll));
}

/** What a good has lately cost, which is a fairer yardstick than its base price. */
export function recentAverage(entry: MarketPrice): number {
  return toShilling(entry.history.reduce((sum, price) => sum + price, 0) / entry.history.length);
}

export function adjustStock(market: Market, resource: Resource, change: number): void {
  const entry = market[resource];
  entry.stock = Math.max(0, entry.stock + change);
  entry.price = unitPrice(entry, entry.stock);
}
