import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
const root = new URL("../", import.meta.url);
for (const p of ["public/index.html","public/desktop.html","public/upload.html","public/compile.html","netlify/functions/api.mjs","netlify/functions/cleanup.mjs"]) assert.ok(existsSync(new URL(p,root)),`${p} exists`);
const api = await readFile(new URL("netlify/functions/api.mjs",root),"utf8");
assert.match(api,/ap-southeast-1/);assert.match(api,/MAX_IMAGE_BYTES/);assert.match(api,/desktopTokenHash/);assert.match(api,/uploadTokenHash/);
console.log("Smoke tests passed.");
