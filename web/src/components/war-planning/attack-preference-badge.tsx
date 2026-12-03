import { CircleMinus } from "lucide-react";

export function AttackPreferenceBadge() {
  return (
    <span role="img" aria-label="Prefer to avoid on attack" title="Prefer to avoid on attack" className="shrink-0 text-violet-300">
      <CircleMinus className="size-4" aria-hidden="true" />
    </span>
  );
}
