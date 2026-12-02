"use client";

import { useSyncExternalStore } from "react";

export type Route =
  | { view: "home" }
  | { view: "doc"; id: string }
  | { view: "edit"; id: string; n: number };

function subscribe(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

const snapshot = () => location.hash;

export function parseRoute(hash: string): Route {
  const [, view, id, n] = hash.split("/");
  if (view === "doc" && id) return { view: "doc", id };
  if (view === "edit" && id) return { view: "edit", id, n: Number(n) || 0 };
  return { view: "home" };
}

/** Rutas por hash (#/doc/ID, #/edit/ID/N): no necesita servidor y respeta el botón atrás. */
export function useHashRoute(): Route {
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return parseRoute(hash);
}

export const go = {
  home: () => (location.hash = "#/"),
  doc: (id: string) => (location.hash = `#/doc/${id}`),
  edit: (id: string, n: number) => (location.hash = `#/edit/${id}/${n}`),
};
