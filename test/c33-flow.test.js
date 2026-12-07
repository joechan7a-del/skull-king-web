import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RoomManager, DISCONNECT_GRACE_MS } from "../server/rooms.js";
import { PHASE } from "../server/game.js";
import { PIRATE_ABILITIES, winningPirateAbility, pirateAbilityHelp } from "../public/pirates.js";
import { playedCard, makeSpecial, makeSuit, explainTrick } from "../server/rules.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "public/app.js"), "utf8");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
const html = readFileSync(join(root, "public/index.html"), "utf8");
const cards = readFileSync(join(root, "public/cards.js"), "utf8");
const pirates = readFileSync(join(root, "public/pirates.js"), "utf8");
const manifest = readFileSync(join(root, "public/site.webmanifest"), "utf8");
const opt = readFileSync(join(root, "scripts/optimize-card-art.py"), "utf8");

function extract(fn) {
  const start = js.indexOf(`function ${fn}`);
  assert.ok(start >= 0, fn);
  const next = js.indexOf("\nfunction ", start + 10);
  return js.slice(start, next > start ? next : start + 20000);
}

test("cache bust is c36 on html, css, js, and manifest", () => {
  assert.match(html, /app\.js\?v=c36/);
  assert.match(html, /styles\.css\?v=c36/);
  assert.match(html, /site\.webmanifest\?v=c36/);
  assert.doesNotMatch(html, /v=c32/);
});

test("user-visible title and special card name are 海賊王", () => {
  assert.match(html, /<title>海賊王<\/title>/);
  assert.match(manifest, /"name": "海賊王"/);
  assert.match(cards, /skullKing: \{ chineseName: "海賊王" \}/);
  assert.match(js, /<h1>海賊王<\/h1>/);
  assert.match(js, /海賊王規則/);
  assert.doesNotMatch(js, /骷髏王/);
  assert.doesNotMatch(cards, /骷髏王/);
  assert.match(explainTrick([
    playedCard(0, makeSpecial("mermaid", 0)),
    playedCard(1, makeSpecial("skullKing")),
  ]), /人魚捕獲海賊王/);
});

test("skill display names are the five content names, not unused t177u character names", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) => PIRATE_ABILITIES[i].chineseName),
    ["修正預測", "察看餘牌", "指名先手", "額外押注", "抽二棄二"],
  );
  for (const name of ["巨漢哈利", "胡安妮塔·傑德", "羅西·德蘭尼", "羅阿坦惡徒", "盜匪賓特", "巨人哈利"]) {
    assert.doesNotMatch(js, new RegExp(name));
    assert.doesNotMatch(pirates, new RegExp(name));
  }
  const help = pirateAbilityHelp(PIRATE_ABILITIES[0]);
  assert.match(help, /修正預測/);
  assert.match(help, /可將自己的預測加一、減一，或維持不變。/);
  assert.doesNotMatch(help, /Harry/);
  assert.doesNotMatch(help, /最後一個回合不可使用/);
});

test("no pirate ability, including Harry, may be used on the last trick", () => {
  const harry = makeSpecial("pirate", 0);
  const juanita = makeSpecial("pirate", 1);
  assert.equal(winningPirateAbility(playedCard(0, harry), { lastTrickOfRound: true }), null);
  assert.equal(winningPirateAbility(playedCard(0, juanita), { lastTrickOfRound: true }), null);
  assert.equal(winningPirateAbility(playedCard(0, harry), { lastTrickOfRound: false })?.id, "harry");
  assert.match(pirates, /if \(lastTrickOfRound\) return null;/);
  assert.doesNotMatch(pirates, /info\.id !== "harry"/);
});

test("dealing animation flies card backs to each seat at the start of a 局", () => {
  assert.match(js, /function dealOverlayHTML/);
  assert.match(js, /function dealAnimTotal/);
  assert.match(js, /正在派牌/);
  assert.match(js, /cardBackHTML/);
  assert.match(css, /@keyframes deal-to-seat/);
  assert.match(css, /\.deal-layer/);
  assert.match(css, /\.deal-fly/);
  assert.doesNotMatch(extract("dealOverlayHTML"), /gif/i);
});

test("pirate-ability overlay is a box without a full-screen blackout", () => {
  const start = css.indexOf(".pirate-ability-overlay {");
  const block = css.slice(start, css.indexOf("}", start) + 1);
  assert.match(block, /position:\s*absolute/);
  assert.match(block, /background:\s*none/);
  assert.doesNotMatch(block, /#0c0d0b/);
  assert.match(block, /z-index:\s*80/);
});

test("seat icons and text shift up together, more at the local bottom seat", () => {
  const info = css.slice(css.indexOf(".seat-info {"), css.indexOf(".seat-info {") + 280);
  assert.match(info, /translateY\(-8px\)/);
  assert.match(css, /\.seat\.place-bottom \.seat-info \{[^}]*translateY\(-14px\)/s);
  const wrap = css.slice(css.indexOf(".avatar-wrap {"), css.indexOf(".avatar-wrap {") + 450);
  assert.match(wrap, /\* 28px\)/);
});

test("home removes the start hint, labels Account and Name, and keeps the title clear of the account row", () => {
  const home = extract("renderHome");
  assert.doesNotMatch(home, /home-hint/);
  assert.doesNotMatch(js, /你嘅名/);
  assert.doesNotMatch(home, /Account:/);
  assert.doesNotMatch(home, /Name:/);
  assert.match(js, /帳號/);
  assert.match(home, /名稱/);
  assert.match(home, /<h1>海賊王<\/h1>/);
  const brand = css.slice(css.indexOf(".brand {"), css.indexOf(".brand {") + 200);
  assert.match(brand, /padding-top:\s*12px/);
  const h1 = css.slice(css.indexOf(".brand h1 {"), css.indexOf(".brand h1 {") + 350);
  assert.match(h1, /padding:\s*0 72px/);
});

test("final settlement shows only combined totals and coins, not the third 局 recap", () => {
  const fn = extract("scoreHTML");
  assert.match(fn, /完場結算/);
  assert.match(fn, /三局合計/);
  assert.match(fn, /coin-award/);
  const over = fn.slice(fn.indexOf("if (over)"), fn.indexOf("const meRow"));
  assert.doesNotMatch(over, /叫／贏/);
  assert.doesNotMatch(over, /本局/);
  assert.doesNotMatch(over, /第 \$\{v\.round\} 局結果/);
  assert.match(fn, /第 \$\{v\.round\} 局結果/);
});

test("formal shorter rules include real card pictures and last-trick ability wording", () => {
  const rules = extract("renderRules");
  assert.match(rules, /本遊戲共三局/);
  assert.match(rules, /第三局各發八張/);
  assert.match(rules, /\/cards\/\$\{file\}\.webp\?v=c36/);
  assert.match(rules, /fig\("skullKing"/);
  assert.match(rules, /fig\("pirate-0"/);
  assert.match(rules, /fig\("yellow-14"/);
  assert.match(rules, /rules-card/);
  assert.match(rules, /該局最後一個回合/);
  assert.match(rules, /修正預測/);
  assert.match(rules, /抽二棄二/);
  assert.match(css, /\.rules-card img/);
});

test("corner badge scale is slightly larger than the previous 1.38 flush size", () => {
  assert.match(opt, /SCALE = 1\.46/);
  assert.match(opt, /FRAME_PAD = 4/);
});

test("mid-game disconnect keeps the seat for 60 seconds and allows reconnect", async () => {
  assert.equal(DISCONNECT_GRACE_MS, 60_000);
  const mgr = new RoomManager({ graceMs: 40 });
  const { room, player } = mgr.quickStart({ name: "阿明" });
  const token = player.token;
  const seatId = player.id;
  player.connected = true;
  mgr.attachSocket(player, { readyState: 1, send() {} });
  mgr.leave(room, player.id);
  const still = room.game.players.find((p) => p.id === seatId);
  assert.equal(still.isAI, false);
  assert.equal(room.humans.some((h) => h.id === seatId), true);
  assert.equal(mgr.tokenToRoom.get(token), room.code);
  const rec = mgr.reconnect(token);
  assert.equal(rec.reconnected, true);
  assert.equal(rec.player.id, seatId);
  assert.equal(rec.player.connected, true);
  assert.equal(room.game.players.find((p) => p.id === seatId).isAI, false);
  mgr._clearAllDisconnectGrace(room);
  mgr._clearTimer(room);
});

test("AI takes over a disconnected seat after the grace period; last human abandons without scoring", async () => {
  const mgr = new RoomManager({ graceMs: 40 });
  // Two humans so grace expiry replaces one seat with AI instead of abandoning the match.
  const { room, player: host } = mgr.createRoom({ name: "阿明" });
  const guest = mgr.joinRoom({ code: room.code, name: "小芳" }).player;
  host.connected = true;
  guest.connected = true;
  room.seats = 5;
  mgr.setAiFill(room, host.id, true);
  mgr.setReady(room, guest.id, true);
  assert.equal(mgr.startGame(room, host.id).ok, true);
  const token = guest.token;
  const seatId = guest.id;
  mgr.leave(room, guest.id); // disconnect grace, not explicit drop
  assert.equal(room.game.players.find((p) => p.id === seatId).isAI, false);
  await new Promise((r) => setTimeout(r, 120));
  const after = room.game.players.find((p) => p.id === seatId);
  assert.equal(after.isAI, true);
  assert.equal(room.humans.some((h) => h.id === seatId), false);
  assert.ok(room.game); // host remains, match continues
  const failed = mgr.reconnect(token);
  assert.ok(failed.error);
  mgr._clearAllDisconnectGrace(room);
  mgr._clearTimer(room);
});

test("client silently reconnects from a saved token; confirm-leave clears the token after an explicit leave", () => {
  assert.match(js, /wantResume/);
  assert.match(js, /send\(\{ type: "reconnect", token: resumeToken \}\)/);
  const confirm = js.slice(js.indexOf('act === "confirm-leave"'), js.indexOf('act === "confirm-leave"') + 280);
  assert.match(confirm, /goHome\(\{ clearToken: true \}\)/);
  assert.doesNotMatch(extract("renderHome"), /resume-bar/);
  const sched = extract("scheduleReconnect");
  assert.match(sched, /state\.screen === "home"/);
});
