"use client";

export function LastUpdated({ createdAtIso }: { createdAtIso: string }) {
  const date = new Date(createdAtIso);
  const timestamp = Number.isNaN(date.getTime()) ? "..." : date.toISOString().slice(11, 19) + " UTC";

  return (
    <div className="text-xs text-muted-foreground">
       Updated {timestamp}
    </div>
  );
}
