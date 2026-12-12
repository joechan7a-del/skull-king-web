import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "public/app.js"), "utf8");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
const html = readFileSync(join(root, "public/index.html"), "utf8");

function block(src, selector) {
  const re = new RegExp(selector.replace(".", "\\.") + "\\s*\\{([^}]+)");
  const m = src.match(re);
  assert.ok(m, `missing CSS block ${selector}`);
  return m[1];
}

test("cache bust is c39", () => {
  assert.match(html, /app\.js\?v=c39/);
  assert.match(html, /styles\.css\?v=c39/);
  assert.match(html, /site\.webmanifest\?v=c39/);
  assert.doesNotMatch(html, /v=c38/);
  assert.match(js, /\/cards\/\$\{file\}\.webp\?v=c39/);
});

test("t223u match-lift raises both the table and the dock/hand", () => {
  const screen = block(css, ".table-screen");
  assert.match(screen, /--match-lift:\s*70px/);
  const table = block(css, ".circle-table");
  assert.match(table, /translateY\(calc\(-1 \* var\(--match-lift/);
  const dock = block(css, ".table-dock");
  assert.match(dock, /bottom:\s*var\(--match-lift/);
  assert.doesNotMatch(dock, /bottom:\s*0/);
  // Top lift from c38 kept; bottom dock now rises with it
  assert.match(css, /--match-scale/);
});

test("t222u 讚 stays removed", () => {
  assert.doesNotMatch(js, /like-fab/);
  assert.doesNotMatch(css, /\.like-fab/);
});

test("c39 does not restore manga restyle", () => {
  assert.doesNotMatch(css, /Manga \/ parchment world/);
  assert.doesNotMatch(css, /ship'?s-wheel|ship-wheel|ships-wheel/i);
  assert.doesNotMatch(js, /manga-felt|parchment-table/);
});
