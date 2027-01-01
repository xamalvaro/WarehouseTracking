// Every saved name, code or id put into a page's HTML goes through esc() first. It sees a value written straight into a
// piece of HTML; one put in a variable first, or a field not listed here, is for the review to catch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parseAst } from "rollup/parseAst";

// Properties and helpers that hold saved words. A fixed list whose names are in the code goes through esc() too: it
// costs nothing, and then nobody has to know which is which.
const SAVED = /^(id|ids|name|code|email|customer|job|note|ref|key|rack|letter|who|by|level|floorNote|desc|slip|from|to)$/;
const WORDS = /^(faceName|lvWords|itemName|typeName|placeText|placeName|locName|floorTitle|shortName|jobOf|itemTitle|whereText|labelWords|holdWhy|ctName)$/;

function unclean(src) {
  const found = [];
  const look = e => {
    if (e.type === "ConditionalExpression") return [e.consequent, e.alternate].forEach(look);
    if (e.type === "LogicalExpression" || (e.type === "BinaryExpression" && e.operator === "+"))
      return [e.left, e.right].forEach(look);
    if (e.type === "TemplateLiteral") return e.expressions.forEach(look);
    const name = e.type === "MemberExpression" && !e.computed ? e.property.name : "",
      call = e.type === "CallExpression" && e.callee.type === "Identifier" ? e.callee.name : "";
    if (SAVED.test(name) || WORDS.test(call))
      found.push(`${src.slice(0, e.start).split("\n").length}: ${src.slice(e.start, e.end)}`);
  };
  const walk = n => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.type === "TemplateLiteral" && n.quasis.some(q => /<\/?[a-z]/.test(q.value.raw))) n.expressions.forEach(look);
    for (const k in n) if (k !== "start" && k !== "end") walk(n[k]);
  };
  walk(parseAst(src));
  return [...new Set(found)];
}

test("saved words and ids are cleaned before they go into a page", () => {
  assert.deepEqual(unclean("x = `<b data-id=\"${i.id}\">${on ? i.name : 1}${esc(i.name)}</b>`"), ["1: i.id", "1: i.name"]);
  const src = new URL("../../src/", import.meta.url),
    all = readdirSync(src, { recursive: true })
      .filter(f => f.endsWith(".js"))
      .flatMap(f => unclean(readFileSync(new URL(f, src), "utf8")).map(x => `src/${f}:${x}`));
  assert.deepEqual(all, [], "wrap each in esc(), or make it a number");
});
