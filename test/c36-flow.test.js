import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RoomManager, DISCONNECT_GRACE_MS } from "../server/rooms.js";
import { MemoryStore } from "../server/accounts.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "public/app.js"), "utf8");
const css = readFileSync(join(root, "public/styles.css"), "utf8");
const html = readFileSync(join(root, "public/index.html"), "utf8");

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

test("cache bust is c38", () => {
  assert.match(html, /app\.js\?v=c38/);
  assert.match(html, /styles\.css\?v=c38/);
  assert.match(html, /site\.webmanifest\?v=c38/);
  assert.doesNotMatch(html, /v=c35/);
  assert.doesNotMatch(html, /v=c34/);
});

test("t196u friends list shows coin counts", () => {
  const friends = extract("friendsPanelHTML");
  assert.match(friends, /friend-coins/);
  assert.match(friends, /金幣 \$\{coins\}/);
});

test("t197u settlement gives guests 再來一場 and 返回主頁 and notifies the host", () => {
  const score = extract("scoreHTML");
  assert.match(score, /guest-home/);
  assert.match(score, /guest-again/);
  assert.match(score, /返回主頁/);
  assert.doesNotMatch(score, /請等候房主決定再來一場或返回大廳/);
  const rooms = readFileSync(join(root, "server/rooms.js"), "utf8");
  assert.match(rooms, /guestSettlementChoice/);
  assert.match(rooms, /type: "guestChoice"/);
});

test("t198u friends and invites prefer display names", async () => {
  const store = new MemoryStore();
  const a = await store.register("AccountA", "pass123");
  await store.setDisplayName(a.account.id, "顯示甲");
  const got = await store.getAccount(a.account.id);
  assert.equal(got.displayName, "顯示甲");
  assert.equal(got.name, "顯示甲");
  assert.equal(got.accountName, "AccountA");
  const index = readFileSync(join(root, "server/index.js"), "utf8");
  assert.match(index, /persistDisplayName/);
  assert.match(index, /f\.displayName \|\| f\.name/);
});

test("t199u dealer badge is not shown", () => {
  assert.doesNotMatch(js, /seat-dealer/);
  assert.doesNotMatch(js, /dealerTag/);
  assert.match(css, /\.seat-dealer \{ display: none/);
});

test("t200u/t222u like button and animation are removed", () => {
  assert.doesNotMatch(js, /like-fab/);
  assert.doesNotMatch(js, /send-like/);
  assert.doesNotMatch(js, /pushLikeBurst/);
  assert.doesNotMatch(js, /likeButtonHTML/);
  assert.doesNotMatch(css, /like-float/);
  assert.doesNotMatch(css, /\.like-fab/);
  const rooms = readFileSync(join(root, "server/rooms.js"), "utf8");
  assert.doesNotMatch(rooms, /sendLike/);
  const index = readFileSync(join(root, "server/index.js"), "utf8");
  assert.doesNotMatch(index, /case "like"/);
});

test("t201u explicit leave drops the seat; empty humans abandon without scoring", async () => {
  const index = readFileSync(join(root, "server/index.js"), "utf8");
  assert.match(index, /Explicit leave always drops the seat immediately/);
  const roomsSrc = readFileSync(join(root, "server/rooms.js"), "utf8");
  assert.match(roomsSrc, /_abandonMatch/);
  assert.equal(DISCONNECT_GRACE_MS, 60_000);

  const mgr = new RoomManager({ graceMs: 30 });
  const { room, player } = mgr.quickStart({ name: "阿明" });
  assert.ok(room.game);
  const code = room.code;
  mgr.leave(room, player.id, { dropSeat: true });
  assert.equal(mgr.rooms.has(code), false);
});

test("t202u and t208u finished or abandoned matches are not inGame on the friends list", () => {
  const index = readFileSync(join(root, "server/index.js"), "utf8");
  assert.match(index, /friendInActiveMatch/);
  assert.match(index, /phase !== "gameOver"/);
  const rooms = readFileSync(join(root, "server/rooms.js"), "utf8");
  assert.match(rooms, /for \(const id of accountIds\) this\._notifyFriends\(id\)/);
});

test("t203u bid zero label is 真男人", () => {
  assert.match(js, /bid-cue">真男人</);
  assert.doesNotMatch(js, /bid-cue">預測為零</);
});

test("t204u left and right seat icons sit lower", () => {
  assert.match(css, /t204u: lower only the left\/right seat icons/);
  const left = block(css, ".seat.place-left .seat-meta");
  assert.match(left, /top:\s*62px/);
  const bottom = block(css, ".seat.place-bottom .seat-meta");
  assert.match(bottom, /top:\s*48px/);
});

test("t205u friends-list copy is exact", () => {
  assert.match(js, /可邀請一位上線好友一齊玩/);
  assert.doesNotMatch(js, /可邀請一位上線（綠燈）好友一同對弈/);
});

test("t206u presence clears after grace and does not leave long-term 對局中", async () => {
  const mgr = new RoomManager({ graceMs: 40 });
  let notified = [];
  mgr.setFriendsChangedHandler((id) => notified.push(id));
  const { room, player } = mgr.quickStart({ name: "阿明", accountId: "acc-1" });
  player.accountId = "acc-1";
  room.humans[0].accountId = "acc-1";
  mgr.leave(room, player.id, { dropSeat: false });
  assert.equal(!!room.game, true);
  assert.equal(room.humans.length, 1);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(mgr.rooms.has(room.code), false);
  assert.ok(notified.includes("acc-1"));
});

test("t207u 察看餘牌 hides the pirate card and uses five cards per row", () => {
  const fn = extract("pirateAbilityHTML");
  assert.match(fn, /ab\.id === "juanita" \? "" : pirateAbilityArt/);
  assert.match(fn, /juanita-box/);
  const grid = block(css, ".juanita-grid");
  assert.match(grid, /repeat\(5,/);
});

test("t209u/t210u manga parchment restyle is NOT shipped in c36", () => {
  assert.doesNotMatch(css, /repeating-conic-gradient/);
  assert.doesNotMatch(css, /Manga \/ parchment world/);
  assert.doesNotMatch(css, /Ship's wheel table/);
  assert.doesNotMatch(js, /WANTED/);
  assert.match(css, /\.circle-table\.n-5 \.card-slot/);
  assert.match(css, /width: 76px;/);
});
