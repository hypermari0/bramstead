/** The only pages that are counted, and so the only paths that can reach the database. */
export const COUNTED_PAGES = [
  { path: "/", label: "Overview" },
  { path: "/live", label: "Live Town" },
  { path: "/gazette", label: "The Gazette" },
] as const;

export const isCounted = (path: string): boolean => COUNTED_PAGES.some((page) => page.path === path);
