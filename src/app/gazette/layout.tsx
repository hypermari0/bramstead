import type { ReactNode } from "react";
import { TownFrame } from "@/components/TownFrame";

export default function Layout({ children }: { children: ReactNode }) {
  return <TownFrame>{children}</TownFrame>;
}
