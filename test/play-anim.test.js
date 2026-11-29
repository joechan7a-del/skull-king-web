import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PLAY_ANIM_MS,
  createPlayAnimState,
  resetPlayAnim,
  syncTrickAnim,
  justPlayedInfo,
} from "../public/play-anim.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("only the just-played card animates; already-played cards do not replay", () => {
  const s = createPlayAnimState();
  syncTrickAnim(s, []);
  const first = justPlayedInfo(s, "yellow-3", 1_000);
  assert.deepEqual(first, { animate: true, delayMs: 0, first: true });

  // Re-render of the same card mid-animation continues instead of restarting.
  const mid = justPlayedInfo(s, "yellow-3", 1_400);
  assert.equal(mid.animate, true);
  assert.equal(mid.first, false);
  assert.equal(mid.delayMs, -400);

  // A later card starts its own animation; the previous card does not restart from zero.
  const next = justPlayedInfo(s, "pirate-0", 2_000);
  assert.deepEqual(next, { animate: true, delayMs: 0, first: true });
  const prev = justPlayedInfo(s, "yellow-3", 2_000);
  assert.equal(prev.animate, true);
  assert.equal(prev.first, false);
  assert.equal(prev.delayMs, -1000);

  // After the window, the first card stays still even if the table re-renders.
  const done = justPlayedInfo(s, "yellow-3", 1_000 + PLAY_ANIM_MS);
  assert.deepEqual(done, { animate: false, delayMs: 0, first: false });
  const stillNext = justPlayedInfo(s, "pirate-0", 2_200);
  assert.equal(stillNext.animate, true);
  assert.equal(stillNext.first, false);
  assert.equal(stillNext.delayMs, -200);
});

test("cards already on the table when the view first arrives do not animate", () => {
  const s = createPlayAnimState();
  syncTrickAnim(s, ["a", "b"]);
  assert.equal(justPlayedInfo(s, "a", 5_000).animate, false);
  assert.equal(justPlayedInfo(s, "b", 5_000).animate, false);
  const fresh = justPlayedInfo(s, "c", 5_000);
  assert.equal(fresh.animate, true);
  assert.equal(fresh.first, true);
});

test("a new trick clears previous animation so the next lead can slam once", () => {
  const s = createPlayAnimState();
  justPlayedInfo(s, "black-14", 10);
  syncTrickAnim(s, []);
  resetPlayAnim(s);
  // After reset, a late sync of an in-progress trick should not animate old cards.
  s.trickAnimReady = false;
  syncTrickAnim(s, []);
  const lead = justPlayedInfo(s, "black-14", 10_000);
  assert.equal(lead.first, true);
  assert.equal(lead.animate, true);
});

test("the table still uses the extracted just-played helper and keeps slam size", () => {
  const js = readFileSync(join(root, "public/app.js"), "utf8");
  const css = readFileSync(join(root, "public/styles.css"), "utf8");
  assert.match(js, /from "\.\/play-anim\.js"/);
  assert.match(js, /justPlayed && played\.card\.special \? " special-slam"/);
  assert.match(js, /--play-anim-delay/);
  assert.match(css, /special-slam 1\.28s/);
  assert.match(css, /scale\(2\.48\)/);
  assert.match(css, /animation-delay:\s*var\(--play-anim-delay/);
  assert.doesNotMatch(js, /animatingPlayIds/);
});
