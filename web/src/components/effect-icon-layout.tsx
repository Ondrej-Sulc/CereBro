import type { ReactNode } from "react";
import { getEffectIconOverrides } from "@/lib/effect-icon-overrides";
import { EffectIconProvider } from "./effect-icon-provider";

export default async function EffectIconLayout({ children }: { children: ReactNode }) {
  return <EffectIconProvider overrides={await getEffectIconOverrides()}>{children}</EffectIconProvider>;
}
