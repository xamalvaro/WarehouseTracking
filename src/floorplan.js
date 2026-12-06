// The floor plan the map draws. Starts as the built-in one; main.js swaps in the saved one (meta/layout)
// before the map starts, as long as it still has Racks 1 to 5 (their aisles are fixed in app.js).
import { DEFAULT_LAYOUT, normalize } from "./layout.js";

export let LAYOUT = normalize(DEFAULT_LAYOUT).items;
export const RACK_IDS = ["R1", "R2", "R3", "R4", "R5"];

export function useSaved(raw) {
  if (!raw) return false;
  const items = normalize(raw).items;
  if (!RACK_IDS.every(id => items.some(i => i.id === id && i.kind === "rack"))) return false;
  LAYOUT = items;
  return true;
}
