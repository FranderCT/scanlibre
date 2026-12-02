"use client";

import { Loader2 } from "lucide-react";
import { useBusy } from "../hooks/useBusy";

export function BusyOverlay() {
  const busy = useBusy();
  if (!busy) return null;
  return (
    <div role="status" aria-live="polite" className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-6">
      <div className="w-full max-w-xs rounded-2xl bg-background p-5 shadow-xl">
        <div className="flex items-center gap-3">
          <Loader2 className="size-5 shrink-0 animate-spin" />
          <p className="text-sm font-medium">{busy.message}</p>
        </div>
        {busy.pct !== null && (
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${Math.round(Math.min(1, busy.pct) * 100)}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
