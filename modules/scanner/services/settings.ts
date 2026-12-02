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
