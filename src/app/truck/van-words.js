// The one place that decides the words for a van (SV:3): "partition" where a truck has a front wall, "van" for "truck".
// No page and no Firebase here: the printed sheet and the 3D drawing use it too.
import { kindOf } from "../../ourtrucks.js";

export const isVan = truck => !!truck && kindOf(truck) === "van";
// What the page says about this truck, given as said of a truck. words: only the app's own, never with a name a person
// typed in them (a job called "Truck parts" keeps its name).
export const wordsFor = (truck, words) =>
  isVan(truck)
    ? words
        .replace(/\b(on|off) (the|this) truck\b/g, (_, how, the) => `${how === "on" ? "in" : "out of"} ${the} van`)
        .replace(/front wall/g, "partition")
        .replace(/Front wall/g, "Partition")
        .replace(/truck/g, "van")
        .replace(/Truck/g, "Van")
    : words;
