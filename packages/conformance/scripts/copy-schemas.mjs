// Copy the published JSON Schemas next to the compiled suite, so the build
// judges agents by exactly what spec/lip/schemas/ says — and a packed copy
// carries them with it.

import { copyFileSync, mkdirSync, readdirSync } from "node:fs";

const from = new URL("../../../spec/lip/schemas/", import.meta.url);
const to = new URL("../dist/schemas/", import.meta.url);

mkdirSync(to, { recursive: true });
const copied = readdirSync(from).filter((name) => name.endsWith(".json"));
for (const name of copied) copyFileSync(new URL(name, from), new URL(name, to));

if (!copied.includes("index.json")) {
  throw new Error(`no index.json in ${from.pathname}; are the schemas where the spec says?`);
}
console.log(`copied ${copied.length} schema(s) to dist/schemas/`);
