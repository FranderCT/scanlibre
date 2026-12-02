import type { FilterId } from "../models/Doc";

const KEY = "scanlibre.filter";
const VALID: FilterId[] = ["magic", "bw", "gray", "original"];

export function getDefaultFilter(): FilterId {
  if (typeof localStorage === "undefined") return "magic";
  const v = localStorage.getItem(KEY) as FilterId | null;
  return v && VALID.includes(v) ? v : "magic";
}

export function setDefaultFilter(f: FilterId) {
  localStorage.setItem(KEY, f);
}

const AUTO_KEY = "scanlibre.autoCapture";

/** Disparo automático de la cámara cuando el documento queda quieto (activo por defecto). */
export function getAutoCapture(): boolean {
  if (typeof localStorage === "undefined") return true;
  return localStorage.getItem(AUTO_KEY) !== "0";
}

export function setAutoCapture(on: boolean) {
  localStorage.setItem(AUTO_KEY, on ? "1" : "0");
}
