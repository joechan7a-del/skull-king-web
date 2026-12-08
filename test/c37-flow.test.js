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
  const re = new RegExp(selector.replace(".", "\\.") + "\\s*\\{([^}]+)\\}");
  const m = src.match(re);
  assert.ok(m, `missing CSS block ${selector}`);
  return m[1];
}

/** Mirror of public/app.js computeMatchScale for unit checks without DOM side effects. */
function computeMatchScale(width, height, designW = 430, designH = 860, min = 0.72) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0) return 1;
  const raw = Math.min(w / designW, h / designH, 1);
  return Math.max(min, raw);
}

test("cache bust is c37", () => {
  assert.match(html, /app\.js\?v=c37/);
  assert.match(html, /styles\.css\?v=c37/);
  assert.match(html, /site\.webmanifest\?v=c37/);
  assert.doesNotMatch(html, /v=c36/);
  assert.match(js, /\/cards\/\$\{file\}\.webp\?v=c37/);
});

test("t217u/t218u match scale uses Pro Max reference and never upscales", () => {
  assert.match(js, /export const MATCH_DESIGN_WIDTH = 430/);
  assert.match(js, /export const MATCH_DESIGN_HEIGHT = 860/);
  assert.match(js, /export const MATCH_SCALE_MIN = 0\.72/);
  assert.match(js, /export function computeMatchScale/);
  assert.match(js, /root\.style\.setProperty\("--match-scale"/);

  assert.equal(computeMatchScale(430, 860), 1);
  assert.equal(computeMatchScale(430, 932), 1);
  const iphone16 = computeMatchScale(393, 852);
  assert.ok(iphone16 < 1 && iphone16 > 0.9, `iPhone 16 scale ${iphone16}`);
  assert.ok(Math.abs(iphone16 - 393 / 430) < 1e-9);
  const short = computeMatchScale(430, 700);
  assert.ok(Math.abs(short - 700 / 860) < 1e-9);
  assert.equal(computeMatchScale(200, 400), 0.72);
  assert.equal(computeMatchScale(0, 800), 1);
});

test("t217u/t218u table-screen applies --match-scale via zoom and inverse box", () => {
  assert.match(css, /--match-scale:\s*1/);
  const screen = block(css, ".table-screen");
  assert.match(screen, /zoom:\s*var\(--match-scale/);
  assert.match(screen, /width:\s*calc\(100% \/ var\(--match-scale/);
  assert.match(screen, /height:\s*calc\(100% \/ var\(--match-scale/);
  assert.match(screen, /flex:\s*0 0 auto/);
  assert.match(css, /@supports not \(zoom:\s*1\)/);
  assert.match(css, /transform:\s*scale\(var\(--match-scale/);
});

test("t217u/t218u short-height media queries no longer rewrite circle proportions", () => {
  const idx620 = css.indexOf("@media (max-height: 620px)");
  assert.ok(idx620 >= 0);
  const chunk620 = css.slice(idx620, css.indexOf("@media", idx620 + 10));
  assert.doesNotMatch(chunk620, /\.circle-wrap\s*\{/);
  assert.doesNotMatch(chunk620, /--card-rx/);
  assert.doesNotMatch(chunk620, /--dock-reserve:\s*160px/);

  const idx800 = css.indexOf("@media (max-height: 800px) and (min-height: 621px)");
  assert.ok(idx800 >= 0);
  const chunk800 = css.slice(idx800, css.indexOf("}", css.indexOf(".my-bid-track", idx800)) + 1);
  assert.doesNotMatch(chunk800, /\.circle-wrap\s*\{/);
  assert.doesNotMatch(chunk800, /--card-in/);
});

test("t217u like-fab stays inside the scaled table-screen", () => {
  const render = js.slice(js.indexOf("function renderTable"), js.indexOf("function handOverlap"));
  const closeIdx = render.lastIndexOf("</div>");
  const likeIdx = render.indexOf("likeButtonHTML");
  assert.ok(likeIdx > 0 && likeIdx < closeIdx, "like button should be before table-screen closes");
  assert.match(render, /likeButtonHTML\(v\)/);
  assert.doesNotMatch(render, /likeOverlayHTML\(\)\}?\$\{likeButtonHTML/);
});

test("c37 does not restore manga restyle", () => {
  assert.doesNotMatch(css, /Manga \/ parchment world/);
  assert.doesNotMatch(css, /ship'?s-wheel|ship-wheel|ships-wheel/i);
  assert.doesNotMatch(js, /manga-felt|parchment-table/);
});
