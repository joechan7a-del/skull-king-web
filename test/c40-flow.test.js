import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
const html = readFileSync(join(root, "public/index.html"), "utf8");
const js = readFileSync(join(root, "public/app.js"), "utf8");

test("cache bust is c40", () => {
  assert.match(html, /app\.js\?v=c40/);
  assert.match(html, /styles\.css\?v=c40/);
  assert.match(html, /site\.webmanifest\?v=c40/);
});

test("t227u logged-in home brand keeps its full height so the account row cannot cover 海賊王 or Skull King", () => {
  const start = css.indexOf(".brand {");
  const brand = css.slice(start, css.indexOf("}", start));
  assert.match(brand, /flex:\s*0 0 auto/);
  assert.doesNotMatch(brand, /flex:\s*0 1 auto/);
  assert.match(js, /<div class="en">Skull King<\/div>/);
});
