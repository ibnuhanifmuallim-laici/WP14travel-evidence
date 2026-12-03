import { readFile } from "node:fs/promises";
import { access } from "node:fs/promises";
const required = ["public/index.html", "public/desktop.html", "public/upload.html", "public/compile.html", "netlify/functions/api.mjs", "netlify/functions/cleanup.mjs"];
for (const file of required) await access(new URL(`../${file}`, import.meta.url));
const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
if (!manifest.name || !manifest.start_url) throw new Error("Invalid web app manifest");
console.log("WP1.4 Travel Evidence build checks passed.");
