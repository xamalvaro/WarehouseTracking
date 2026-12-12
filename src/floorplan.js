// The floor plan the map draws. Starts as the built-in one; main.js swaps in the saved one (meta/layout)
// before the map starts, as long as it still has every rack in the rack setup (src/racks.js).
import { DEFAULT_LAYOUT, normalize } from "./layout.js";
import { DEFAULT_RACK_SETUP } from "./racks.js";

export let LAYOUT = normalize(DEFAULT_LAYOUT).items;
// built-in only: a saved plan must keep every built-in rack (racks added on screen can be deleted, SU:3a).
export const RACK_IDS = DEFAULT_RACK_SETUP.racks.map(r => r.id);

export function useSaved(raw) {
  if (!raw) return false;
  const items = normalize(raw).items;
  if (!RACK_IDS.every(id => items.some(i => i.id === id && i.kind === "rack"))) return false;
  LAYOUT = items;
  return true;
}
