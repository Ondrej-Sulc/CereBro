"use client";

import { useEffect, useRef } from "react";
import styles from "./screenshot-scanner.module.css";

type ScanProps = {
  kind: "roster" | "masteries" | "relics" | "defenders";
  source?: string | File;
};

export function ScreenshotScanner({ kind, source }: ScanProps) {
  const capture = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = capture.current;
    if (!element || !source) return;
    // Roster and Masteries already own their preview URLs.
    const url = typeof source === "string" ? source : URL.createObjectURL?.(source);
    if (!url) return;
    element.style.backgroundImage = `url("${url}")`;
    return () => {
      element.style.backgroundImage = "";
      if (typeof source !== "string") URL.revokeObjectURL(url);
    };
  }, [source]);

  return (
    <div className={styles.scanner} data-scan={kind} aria-hidden="true">
      <div className={styles.capture} ref={capture} />
      <div className={styles.beam} />
    </div>
  );
}
