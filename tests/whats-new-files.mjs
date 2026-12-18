// The What's new entries for tests run in Node, read from src/whats-new/ the way the app's import.meta.glob does.
import { readdirSync, readFileSync } from "node:fs";
import { newsEntries } from "../src/whats-new.js";
const dir = new URL("../src/whats-new/", import.meta.url);
export const WHATS_NEW_FILES = readdirSync(dir);
export const WHATS_NEW = newsEntries(Object.fromEntries(WHATS_NEW_FILES.filter(f => f.endsWith(".json")).map(f => [f, JSON.parse(readFileSync(new URL(f, dir), "utf8"))])));
