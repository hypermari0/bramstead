import type { Metadata, Viewport } from "next";
import { Baskervville, IBM_Plex_Mono, Libre_Franklin } from "next/font/google";
import type { ReactNode } from "react";
import { Inspector } from "@/components/Inspector";
import { MarketBar } from "@/components/MarketBar";
import { Masthead } from "@/components/Masthead";
import { TownProvider } from "@/components/TownProvider";
import { getInitialTown } from "@/lib/town-source";
import "./globals.css";

// Baskerville was cut in Birmingham in the 1750s, a day's ride from Bramstead.
const serif = Baskervville({ subsets: ["latin"], variable: "--font-baskerville" });
const sans = Libre_Franklin({ subsets: ["latin"], variable: "--font-franklin" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono" });

export const metadata: Metadata = {
  title: { default: "Bramstead", template: "%s | Bramstead" },
  description:
    "A small English industrial town of the 1790s, lived in by ten autonomous agents. Watch them work, trade, quarrel and go bankrupt.",
};

// Rebuilding a page is cheap: the town itself comes from a cache that the worker clears.
export const revalidate = 60;

export const viewport: Viewport = { themeColor: "#13171b" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const initial = await getInitialTown();
  return (
    <html lang="en-GB" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <TownProvider initial={initial}>
          <Masthead />
          <MarketBar />
          <main>{children}</main>
          <footer className="mt-12 border-t border-seam px-4 py-6 text-sm text-ash md:px-8">
            Bramstead is watched through glass. Nobody outside can speak to its people, pay them or steer them.
          </footer>
          <Inspector />
        </TownProvider>
      </body>
    </html>
  );
}
