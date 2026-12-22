/** All sums are held in pounds and settled to the nearest shilling (1/20 of a pound). */
export function toShilling(pounds: number): number {
  return Math.round(pounds * 20) / 20;
}

/** Formats a sum in the manner of the period: £12 10s, 15s, -£3. The space never breaks across lines. */
export function formatMoney(pounds: number): string {
  const shillings = Math.round(Math.abs(pounds) * 20);
  const sign = pounds < 0 && shillings > 0 ? "-" : "";
  const whole = Math.floor(shillings / 20);
  const rest = shillings % 20;
  if (whole === 0) return `${sign}${rest}s`;
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return rest === 0 ? `${sign}£${grouped}` : `${sign}£${grouped}\u00a0${rest}s`;
}
