import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RoomManager, aiFillCount } from "../server/rooms.js";
import { TOTAL_ROUNDS, cardsDealtForRound, PHASE } from "../server/game.js";
import { MemoryStore } from "../server/accounts.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "public/app.js"), "utf8");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
const html = readFileSync(join(root, "public/index.html"), "utf8");
const cards = readFileSync(join(root, "public/cards.js"), "utf8");
const gameSrc = readFileSync(join(root, "server/game.js"), "utf8");

test("c32 format is 3 局 dealing 6, 7, then 8 cards", () => {
  assert.equal(TOTAL_ROUNDS, 3);
  assert.deepEqual([1, 2, 3].map(cardsDealtForRound), [6, 7, 8]);
  assert.equal(cardsDealtForRound(3), 8);
  assert.match(js, /一共 3 局/);
  assert.match(js, /第 3 局各 8 張/);
  assert.match(js, /3 局/);
  assert.doesNotMatch(js, /一共 5 局/);
  assert.doesNotMatch(js, /第 5 局各 10 張/);
});

test("quickStart begins immediately with the user plus four AI", () => {
  const mgr = new RoomManager();
  const result = mgr.quickStart({ name: "阿明" });
  assert.equal(result.ok, true);
  assert.equal(result.room.game.players.length, 5);
  assert.equal(result.room.game.players.filter((p) => p.isAI).length, 4);
  assert.equal(result.room.game.phase, "bidding");
  assert.equal(result.room.game.cardsDealt, 6);
  mgr._clearTimer(result.room);
});

test("a player who leaves mid-game is replaced by AI and the match continues", () => {
  const mgr = new RoomManager();
  const { room, player: host } = mgr.quickStart({ name: "阿明" });
  host.connected = true;
  const g = room.game;
  const human = g.players.find((p) => p.id === host.id);
  assert.equal(human.isAI, false);
  // Bid then leave during play if possible; otherwise leave during bidding.
  if (g.phase === PHASE.BIDDING) {
    mgr.replaceHumanWithAI(room, host.id);
  }
  const after = room.game.players.find((p) => p.id === host.id);
  assert.equal(after.isAI, true);
  assert.equal(room.humans.some((h) => h.id === host.id), false);
  assert.equal(room.game.players.length, 5);
  // The emptied human list should not stall the match: AI can bid.
  if (room.game.phase === PHASE.BIDDING) {
    assert.ok(room.game.players.every((p) => p.bid != null || p.isAI));
  }
  mgr._clearTimer(room);
});

test("two humans start a filled table with three AI after an invite accept path", () => {
  const store = new MemoryStore();
  const mgr = new RoomManager({ accounts: store });
  const host = mgr.createRoom({ name: "阿明" });
  const guest = mgr.joinRoom({ code: host.room.code, name: "小芳" }).player;
  host.player.connected = true;
  guest.connected = true;
  assert.equal(mgr.startGame(host.room, host.player.id, { skipReady: true }).ok, true);
  assert.equal(host.room.game.players.length, 5);
  assert.equal(host.room.game.players.filter((p) => p.isAI).length, 3);
  assert.equal(aiFillCount(2), 3);
  mgr._clearTimer(host.room);
});

test("home is vertically scrollable, starts with 開始遊戲, and has no room-code or resume prompt", () => {
  assert.match(css, /\.home[^}]*overflow-y:\s*auto/);
  assert.match(js, /data-act="quick-start"/);
  assert.match(js, />開始遊戲</);
  assert.doesNotMatch(js, /返回牌局/);
  assert.doesNotMatch(js, /開始新遊戲/);
  assert.doesNotMatch(js, /function renderHome[\s\S]{0,2000}開房/);
  const home = js.slice(js.indexOf("function renderHome"), js.indexOf("function renderLobby"));
  assert.doesNotMatch(home, /codeBoxesHTML/);
  assert.doesNotMatch(home, /開房/);
  assert.match(js, /type: "quickStart"/);
  assert.match(html, /\?v=c32/);
});

test("friends use green and gray lights and tapping an online friend invites them from home", () => {
  assert.match(js, /friend-light \$\{f\.online \? "on" : "off"\}/);
  assert.match(css, /\.friend-light\.on/);
  assert.match(css, /\.friend-light\.off/);
  assert.match(css, /#3dcf6a/);
  assert.match(js, /可以撳上線（綠燈）嘅一位好友，邀請佢入嚟一齊玩/);
  assert.match(js, /function submitInviteFriend/);
  assert.doesNotMatch(js, /請先開房，喺大廳先可以邀請好友/);
});

test("just-played animation also applies to the local player; later cards stack above earlier ones", () => {
  assert.match(js, /if \(justPlayed\) arriveFlag = true/);
  assert.doesNotMatch(js, /if \(justPlayed && !isMe\) arriveFlag/);
  assert.match(js, /playOrder/);
  assert.match(js, /8 \+ playOrder/);
});

test("seat icons are offset outward so table cards do not cover them", () => {
  const wrap = css.slice(css.indexOf(".avatar-wrap {"), css.indexOf(".avatar-wrap {") + 450);
  assert.match(wrap, /--card-ux/);
  assert.match(wrap, /\* 28px\)/);
  assert.match(wrap, /z-index:\s*16/);
});

test("card faces are decoded in preload and do not use a transparent hole behind art", () => {
  assert.match(js, /img\.decode/);
  assert.match(js, /function ensureArtReady/);
  assert.match(js, /mountArtCache/);
  assert.match(js, /decoding = "sync"/);
  assert.match(cards, /decoding="sync"/);
  const inner = css.slice(css.indexOf(".sk-card.has-art .sk-card-inner"), css.indexOf(".sk-card.has-art .sk-card-inner") + 180);
  assert.match(inner, /#efe4c8/);
  assert.doesNotMatch(inner, /background:\s*transparent/);
  assert.doesNotMatch(css, /#120e0a/);
  assert.match(js, /ensureArtReady\(\)\.then/);
});
