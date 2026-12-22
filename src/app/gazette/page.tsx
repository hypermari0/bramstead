import type { Metadata } from "next";
import { GazetteView } from "@/components/GazetteView";

export const metadata: Metadata = { title: "The Gazette" };

export default function GazettePage() {
  return <GazetteView />;
}
