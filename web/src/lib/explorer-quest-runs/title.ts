import { RUN_TITLE_MAX } from "./types";

export function defaultRunTitle(prefix: string, index: number) {
  const suffix = ` · Run ${index}`;
  return prefix.slice(0, RUN_TITLE_MAX - suffix.length) + suffix;
}

/** Match only names the planner could have generated for this exact scope. */
export function compactRunTitle(title: string, prefix: string, siblings: Set<string>) {
  const match = / · Run ([1-9]\d*)$/.exec(title);
  if (!match) return title;
  const index = Number(match[1]);
  const short = `Run ${index}`;
  return Number.isSafeInteger(index) && defaultRunTitle(prefix, index) === title && !siblings.has(short)
    ? short : title;
}
