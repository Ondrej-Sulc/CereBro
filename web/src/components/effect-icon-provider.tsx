"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { EffectIconOverride } from "@/lib/effect-icons";

type Overrides = Record<string, EffectIconOverride>;
const EffectIcons = createContext<Overrides>({});

export function EffectIconProvider({ overrides, children }: { overrides: Overrides; children: ReactNode }) {
  return <EffectIcons.Provider value={overrides}>{children}</EffectIcons.Provider>;
}

export function useEffectIconOverride(name: string): EffectIconOverride | undefined {
  const overrides = useContext(EffectIcons);
  return Object.hasOwn(overrides, name) ? overrides[name] : undefined;
}
