"use client";

import Image from "next/image";
import { useState } from "react";
import { EffectGlyph } from "@/components/effect-glyph";

// Preserve the original full-color artwork in the glossary.
export function GlossaryArtwork({ name, iconUrl, categories, size, className }: {
  name: string;
  iconUrl: string | null;
  categories: string[];
  size: number;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = iconUrl?.trim();
  return url && failed !== url
    ? <Image unoptimized src={url} alt="" width={size} height={size} className={className} onError={() => setFailed(url)} />
    : <EffectGlyph name={name} categories={categories} size={size} className={className} />;
}
