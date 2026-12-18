# 2026-12-08: Old data cleared by Alvaro

- Done (in the Firebase console, by Alvaro): deleted `items` (test items and the items brought over from the old map), the old map's `boxes`, `meta/picklist`, `meta/counts` and `meta/migrated`. Kept: `allowed`, `meta/layout`, `meta/racks`, `meta/seq` (label numbers), `meta/cleanup`. The map starts empty.
- Merge danger: one-way (deleted on the live site). ADR 0009's "old boxes kept untouched" no longer holds: the `boxes` rule and the Old box glossary line can go in a later cleanup.
