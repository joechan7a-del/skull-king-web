import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RoomManager, AI_ABILITY_THINK_MS } from "../server/rooms.js";
import { PHASE } from "../server/game.js";
import { makeSpecial, makeSuit } from "../server/rules.js";
import { PIRATE_ABILITIES, pirateAbilityHelp, pirateSkillBlurb } from "../public/pirates.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "public/app.js"), "utf8");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
const html = readFileSync(join(root, "public/index.html"), "utf8");
const cards = readFileSync(join(root, "public/cards.js"), "utf8");
const pirates = readFileSync(join(root, "public/pirates.js"), "utf8");

function extract(fn) {
  const start = js.indexOf(`function ${fn}`);
  assert.ok(start >= 0, fn);
  const next = js.indexOf("\nfunction ", start + 10);
  return js.slice(start, next > start ? next : start + 20000);
}

function block(src, sel) {
  const start = src.indexOf(`${sel} {`);
  assert.ok(start >= 0, sel);
  return src.slice(start, src.indexOf("}", start) + 1);
}

test("cache bust is c34", () => {
  assert.match(html, /app\.js\?v=c34/);
  assert.match(html, /styles\.css\?v=c34/);
  assert.match(html, /site\.webmanifest\?v=c34/);
  assert.doesNotMatch(html, /v=c33/);
});

test("t182u formal written Chinese replaces notable colloquial copy", () => {
  const rooms = readFileSync(join(root, "server/rooms.js"), "utf8");
  const home = extract("renderHome");
  const friends = extract("friendsPanelHTML");
  assert.match(rooms, /找不到先前的座位，請重新加入。/);
  assert.doesNotMatch(js, /找不到之前嘅座位，試下重新加入。/);
  assert.match(friends, /可邀請一位上線（綠燈）好友一同對弈。/);
  assert.doesNotMatch(home, /可以撳上線/);
  assert.match(js, /思考中/);
  assert.doesNotMatch(js, /諗緊/);
  assert.match(js, /目前最大：/);
  assert.doesNotMatch(js, /而家最大：/);
  assert.match(js, /現輪到你出牌/);
  assert.match(html, />載入中</);
  assert.match(js, /已重新連線，牌局繼續/);
  assert.doesNotMatch(js, /連返啦/);
  assert.match(js, /預測會贏幾多回合？/);
});

test("t183u and t191u home labels are 帳號 and 名稱 only, with a tight gap", () => {
  const home = extract("renderHome");
  const accountBar = extract("accountBarHTML");
  assert.match(accountBar, />帳號</);
  assert.match(home, />名稱</);
  assert.doesNotMatch(home, /Account:/);
  assert.doesNotMatch(home, /Name:/);
  assert.doesNotMatch(home, /autocomplete="nickname"/);
  assert.match(home, /autocomplete="off"/);
  const bar = block(css, ".account-bar");
  assert.match(bar, /margin:\s*20px auto 8px/);
  const start = block(css, ".home-start");
  assert.match(start, /margin:\s*0 auto 16px/);
  assert.match(start, /gap:\s*8px/);
});

test("t184u only the just-played card may animate; seats stay still", () => {
  assert.match(js, /const arrive = ""/);
  assert.doesNotMatch(js, /arriveFlag \? " seat-arrive"/);
  assert.doesNotMatch(css, /@keyframes seat-arrive/);
  assert.match(js, /phase === "bidding"/);
  assert.match(css, /special-slam 1\.28s/);
  const slam = css.slice(css.indexOf("@keyframes special-slam"), css.indexOf("@keyframes special-slam") + 400);
  assert.match(slam, /scale\(2\.48\)/);
});

test("t185u rules stay formal, simpler, illustrated, and Chinese-only for skills", () => {
  const rules = extract("renderRules");
  assert.match(rules, /本遊戲共三局。第一局各發六張，第二局各發七張，第三局各發八張。/);
  assert.match(rules, /\/cards\/\$\{file\}\.webp\?v=c34/);
  assert.match(rules, /fig\("skullKing"/);
  assert.match(rules, /fig\("pirate-0"/);
  assert.match(rules, /修正預測/);
  assert.match(rules, /察看餘牌/);
  assert.doesNotMatch(rules, /Harry the Giant/);
  assert.doesNotMatch(rules, /Juanita/);
  assert.doesNotMatch(rules, /Rosie/);
  assert.match(rules, /該局最後一個回合/);
});

test("t186u ability box shows the pirate card and does not black out the screen", () => {
  const overlay = block(css, ".pirate-ability-overlay");
  assert.match(overlay, /position:\s*absolute/);
  assert.match(overlay, /background:\s*none/);
  assert.doesNotMatch(overlay, /#0c0d0b/);
  assert.match(css, /\.pirate-ability-art/);
  const fn = extract("pirateAbilityHTML");
  assert.match(fn, /pirateAbilityArt/);
  assert.match(fn, /cardFaceHTML/);
  assert.doesNotMatch(fn, /officialName/);
});

test("t186u AI waits one extra second before a pirate ability is shown", async () => {
  assert.equal(AI_ABILITY_THINK_MS, 1000);
  const mgr = new RoomManager();
  const { room, player: host } = mgr.createRoom({ name: "阿明" });
  const guest = mgr.joinRoom({ code: room.code, name: "小芳" }).player;
  host.connected = true;
  guest.connected = true;
  room.seats = 2;
  mgr.setAiFill(room, host.id, false);
  mgr.setReady(room, guest.id, true);
  assert.equal(mgr.startGame(room, host.id).ok, true);
  try {
    const g = room.game;
    const pirate = makeSpecial("pirate", 2);
    const number = makeSuit("yellow", 3);
    g.players[0].hand = [pirate, makeSuit("black", 1)];
    g.players[1].hand = [number, makeSuit("black", 2)];
    g.players[0].bid = 1;
    g.players[1].bid = 0;
    g.phase = PHASE.PLAYING;
    g.currentPlayerIndex = 0;
    assert.equal(mgr.play(room, host.id, pirate.id).ok, true);
    assert.equal(mgr.play(room, guest.id, number.id).ok, true);
    assert.equal(g.pendingAbility?.id, "rosie");
    g.players[0].isAI = true;
    room.trickExplanationShown = true;
    room.abilityPromptShown = false;
    const dismissed = mgr.continueRound(room, guest.id);
    assert.equal(dismissed.ok, true);
    assert.equal(dismissed.abilityThinking, true);
    const thinking = mgr.viewFor(room, guest.id);
    assert.equal(thinking.abilityThinking, true);
    assert.equal(thinking.showPirateAbility, false);
    assert.equal(thinking.showTrickExplanation, false);
    await new Promise((r) => setTimeout(r, 1100));
    const shown = mgr.viewFor(room, guest.id);
    assert.equal(shown.abilityThinking, false);
    assert.equal(shown.showPirateAbility, true);
    assert.equal(shown.pendingAbility?.id, "rosie");
  } finally {
    mgr._clearTimer(room);
  }
});

test("t187u and t188u pirate skills are short, Chinese-only, and start on a new paragraph", () => {
  for (const info of Object.values(PIRATE_ABILITIES)) {
    const blurb = pirateSkillBlurb(info);
    assert.ok(blurb.length > 0 && blurb.length < 40, info.id);
    assert.doesNotMatch(blurb, /[A-Za-z]/);
    const help = pirateAbilityHelp(info);
    assert.equal(help, `${info.chineseName}\n\n${blurb}`);
    assert.doesNotMatch(help, /[A-Za-z]/);
  }
  const inspect = extract("inspectHTML");
  assert.match(inspect, /inspect-skill-name/);
  assert.match(inspect, /inspect-skill/);
  assert.match(cards, /chineseName\}\n\n\$\{skill\}/);
});

test("t189u 察看餘牌 undealt cards are larger and three per row", () => {
  const fn = extract("pirateAbilityHTML");
  assert.match(fn, /juanita-grid/);
  assert.doesNotMatch(fn, /compact:\s*true/);
  const grid = block(css, ".juanita-grid");
  assert.match(grid, /grid-template-columns:\s*repeat\(3,/);
  assert.doesNotMatch(css, /\.juanita-grid \.sk-card\.compact/);
});

test("t190u online friends get an 邀請 button; offline friends do not", () => {
  const friends = extract("friendsPanelHTML");
  assert.match(friends, /canInvite/);
  assert.match(friends, />邀請</);
  assert.match(css, /\.invite-btn/);
});

test("t192u other players' info boxes sit beside the felt, not flush to the edges", () => {
  const left = block(css, ".seat.place-left .seat-meta");
  const right = block(css, ".seat.place-right .seat-meta");
  const tl = block(css, ".seat.place-top-left .seat-meta");
  const tr = block(css, ".seat.place-top-right .seat-meta");
  assert.match(left, /top:\s*48px/);
  assert.match(left, /translateX\(-50%\)/);
  assert.match(right, /top:\s*48px/);
  assert.match(right, /translateX\(-50%\)/);
  assert.match(tl, /top:\s*14px/);
  assert.match(tl, /right:\s*52px/);
  assert.match(tr, /top:\s*14px/);
  assert.match(tr, /left:\s*52px/);
  const bottom = block(css, ".seat.place-bottom .seat-meta");
  assert.match(bottom, /top:\s*48px/);
});

test("t193u table cards match the 76px hand and spread farther on the oval", () => {
  assert.match(css, /\.circle-table\.n-5 \.card-slot,\n\.circle-table\.n-6 \.card-slot \{ width: 76px; \}/);
  assert.match(css, /width: 84px;/);
  const n5 = block(css, ".circle-table.n-5");
  assert.match(n5, /--card-rx:\s*clamp\(72px/);
  assert.match(n5, /--card-ry:\s*clamp\(64px/);
  const hand = css.slice(css.indexOf(".hand .sk-card {"), css.indexOf(".hand .sk-card {") + 200);
  assert.match(js, /手牌/);
});

