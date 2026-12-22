"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES = [
  { href: "/", label: "Overview" },
  { href: "/live", label: "Live Town" },
  { href: "/gazette", label: "The Gazette" },
];

/** The bar at the head of every page. */
export function SiteNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="border-b border-seam bg-slate px-4 md:px-8">
      <ul className="flex gap-6 sm:gap-8">
        {PAGES.map(({ href, label }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className="-mb-px block border-b-2 border-transparent py-3 whitespace-nowrap text-ash hover:text-linen focus-visible:-outline-offset-2 aria-[current=page]:border-brass aria-[current=page]:text-linen"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
