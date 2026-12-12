import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "public/app.js"), "utf8");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
const html = readFileSync(join(root, "public/index.html"), "utf8");
const rooms = readFileSync(join(root, "server/rooms.js"), "utf8");
const index = readFileSync(join(root, "server/index.js"), "utf8");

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
  assert.doesNotMatch(html, /v=c37/);
  assert.match(js, /\/cards\/\$\{file\}\.webp\?v=c39/);
});

test("t222u 讚 button, overlay, and server like broadcast are gone", () => {
  assert.doesNotMatch(js, /like-fab/);
  assert.doesNotMatch(js, /likeButtonHTML/);
  assert.doesNotMatch(js, /likeOverlayHTML/);
  assert.doesNotMatch(js, /pushLikeBurst/);
  assert.doesNotMatch(js, /send-like/);
  assert.doesNotMatch(js, /likeBursts/);
  assert.doesNotMatch(css, /\.like-fab/);
  assert.doesNotMatch(css, /like-float/);
  assert.doesNotMatch(rooms, /sendLike/);
  assert.doesNotMatch(index, /case "like"/);
  const render = js.slice(js.indexOf("function renderTable"), js.indexOf("function handOverlap"));
  assert.doesNotMatch(render, /like/);
});

test("t223u circle-table lifts toward the header to close the empty band", () => {
  const table = block(css, ".circle-table");
  assert.match(table, /transform:\s*translateY\(calc\(-1 \* var\(--match-lift/);
  // Relative seat layout and match-scale must remain
  assert.match(css, /--match-scale/);
  assert.match(js, /export function computeMatchScale/);
  const screen = block(css, ".table-screen");
  assert.match(screen, /zoom:\s*var\(--match-scale/);
});

test("c38 does not restore manga restyle", () => {
  assert.doesNotMatch(css, /Manga \/ parchment world/);
  assert.doesNotMatch(css, /ship'?s-wheel|ship-wheel|ships-wheel/i);
  assert.doesNotMatch(js, /manga-felt|parchment-table/);
});
