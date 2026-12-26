"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { isCounted } from "@/lib/visits/pages";

/** Reports each counted page once it is really on screen. Sets no cookie and keeps nothing in the browser. */
export function VisitBeacon() {
  const pathname = usePathname();
  useEffect(() => {
    if (!isCounted(pathname) || navigator.webdriver) return;
    const send = () => void navigator.sendBeacon?.("/api/visit", pathname);
    // A page the browser rendered ahead of time counts only if it is opened.
    if (!(document as Document & { prerendering?: boolean }).prerendering) return send();
    document.addEventListener("prerenderingchange", send, { once: true });
    return () => document.removeEventListener("prerenderingchange", send);
  }, [pathname]);
  return null;
}
