"use client";

import { useSyncExternalStore } from "react";

export interface BusyState {
  message: string;
  /** 0–1, o null si no se conoce el avance. */
  pct: number | null;
}

let state: BusyState | null = null;
const listeners = new Set<() => void>();

function emit(next: BusyState | null) {
  state = next;
  listeners.forEach((l) => l());
}

export const busy = {
  show: (message: string, pct: number | null = null) => emit({ message, pct }),
  clear: () => emit(null),
  /** Ejecuta `fn` mostrando el overlay y lo quita al terminar. */
  async run<T>(message: string, fn: (set: (message: string, pct?: number | null) => void) => Promise<T>): Promise<T> {
    emit({ message, pct: null });
    try {
      return await fn((m, p = null) => emit({ message: m, pct: p }));
    } finally {
      emit(null);
    }
  },
};

export function useBusy(): BusyState | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => null,
  );
}
