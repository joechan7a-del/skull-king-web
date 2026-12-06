import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  coinsFromScore,
  MemoryStore,
  hashPassword,
  verifyPassword,
  validateAccountName,
} from "../server/accounts.js";
import { RoomManager, aiFillCount } from "../server/rooms.js";
import { PHASE } from "../server/game.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("coin conversion: 1 point = 1 coin, negative scores become 0, AI never awarded", async () => {
  assert.equal(coinsFromScore(17), 17);
  assert.equal(coinsFromScore(0), 0);
  assert.equal(coinsFromScore(-12), 0);
  assert.equal(coinsFromScore(-0.4), 0);
  assert.equal(coinsFromScore(3.9), 3);
  assert.equal(coinsFromScore(NaN), 0);
  assert.equal(coinsFromScore(undefined), 0);

  const store = new MemoryStore();
  const a = await store.register("玩家甲", "secret1");
  const b = await store.register("玩家乙", "secret2");
  const mgr = new RoomManager({ accounts: store });
  const { room, player: host } = mgr.createRoom({ name: "玩家甲", accountId: a.account.id });
  const guest = mgr.joinRoom({ code: room.code, name: "玩家乙", accountId: b.account.id }).player;
  host.connected = true;
  guest.connected = true;
  room.seats = 2;
  mgr.setReady(room, guest.id, true);
  assert.equal(mgr.startGame(room, host.id).ok, true);
  const g = room.game;
  g.players[0].score = 17;
  g.players[1].score = -8;
  if (g.players[2]) g.players[2].score = 99; // would be AI if present
  g.phase = PHASE.GAME_OVER;
  mgr._maybeAwardCoins(room);
  assert.equal(room.coinsAwarded, true);
  assert.equal(room.coinAwards[host.id].coins, 17);
  assert.equal(room.coinAwards[guest.id].coins, 0);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await store.getAccount(a.account.id)).coins, 17);
  assert.equal((await store.getAccount(b.account.id)).coins, 0);
  // award only once
  g.players[0].score = 50;
  mgr._maybeAwardCoins(room);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((await store.getAccount(a.account.id)).coins, 17);
  // AI seats are not in coinAwards
  for (const p of g.players) {
    if (p.isAI) assert.equal(room.coinAwards[p.id], undefined);
  }
});

test("accounts hash passwords and persist coins on the same login", async () => {
  const store = new MemoryStore();
  const created = await store.register("海盜王", "pass123");
  assert.equal(created.account.name, "海盜王");
  assert.equal(created.account.coins, 0);
  assert.ok(created.token);
  const raw = [...store.accounts.values()][0];
  assert.ok(raw.passwordHash.startsWith("scrypt$"));
  assert.equal(raw.passwordHash.includes("pass123"), false);
  assert.equal(await verifyPassword("pass123", raw.passwordHash), true);
  assert.equal(await verifyPassword("wrong-one", raw.passwordHash), false);

  const dup = await store.register("海盜王", "pass123");
  assert.match(dup.error, /已被使用/);
  const bad = await store.login("海盜王", "nope-no");
  assert.match(bad.error, /不正確/);
  const logged = await store.login("海盜王", "pass123");
  assert.equal(logged.account.id, created.account.id);
  await store.addCoins(created.account.id, 9);
  const me = await store.accountForToken(logged.token);
  assert.equal(me.coins, 9);
  const named = validateAccountName("a");
  assert.match(named.error, /2 至 16/);
});

test("friends can be added by account name and listed", async () => {
  const store = new MemoryStore();
  const a = await store.register("阿明", "pass123");
  const b = await store.register("小芳", "pass123");
  const missing = await store.addFriend(a.account.id, "冇呢個人");
  assert.match(missing.error, /找不到/);
  const self = await store.addFriend(a.account.id, "阿明");
  assert.match(self.error, /自己/);
  const ok = await store.addFriend(a.account.id, "小芳");
  assert.equal(ok.ok, true);
  assert.equal(ok.friend.name, "小芳");
  const again = await store.addFriend(a.account.id, "小芳");
  assert.match(again.error, /已經/);
  const aFriends = await store.listFriends(a.account.id);
  const bFriends = await store.listFriends(b.account.id);
  assert.equal(aFriends.length, 1);
  assert.equal(aFriends[0].name, "小芳");
  assert.equal(bFriends[0].name, "阿明");
});

test("an online friend can be invited into a lobby", async () => {
  const store = new MemoryStore();
  const a = await store.register("阿明", "pass123");
  const b = await store.register("小芳", "pass123");
  await store.addFriend(a.account.id, "小芳");
  const mgr = new RoomManager({ accounts: store });
  const { room, player: host } = mgr.createRoom({ name: "阿明", accountId: a.account.id });
  host.connected = true;
  const found = mgr.findRoomByAccount(a.account.id);
  assert.equal(found.room.code, room.code);
  const joined = mgr.joinRoom({ code: room.code, name: "小芳", accountId: b.account.id });
  assert.equal(joined.player.accountId, b.account.id);
  assert.equal(room.humans.length, 2);
  const again = mgr.joinRoom({ code: room.code, name: "小芳", accountId: b.account.id });
  assert.equal(again.player.id, joined.player.id);
  assert.equal(again.reconnected, true);
});

test("startGame fills a five-player table: 1→4 AI, 2→3 AI, 5→0 AI", () => {
  assert.equal(aiFillCount(1), 4);
  assert.equal(aiFillCount(2), 3);
  assert.equal(aiFillCount(3), 2);
  assert.equal(aiFillCount(4), 1);
  assert.equal(aiFillCount(5), 0);
  assert.equal(aiFillCount(0), 5);
  assert.equal(aiFillCount(2, 2), 0);

  const mgr = new RoomManager();
  const one = mgr.createRoom({ name: "獨樂樂" });
  one.player.connected = true;
  assert.equal(mgr.startGame(one.room, one.player.id).ok, true);
  assert.equal(one.room.game.players.length, 5);
  assert.equal(one.room.game.players.filter((p) => p.isAI).length, 4);
  mgr._clearTimer(one.room);

  const mgr2 = new RoomManager();
  const two = mgr2.createRoom({ name: "阿明" });
  const guest = mgr2.joinRoom({ code: two.room.code, name: "小芳" }).player;
  two.player.connected = true;
  guest.connected = true;
  mgr2.setReady(two.room, guest.id, true);
  assert.equal(mgr2.startGame(two.room, two.player.id).ok, true);
  assert.equal(two.room.game.players.length, 5);
  assert.equal(two.room.game.players.filter((p) => p.isAI).length, 3);
  mgr2._clearTimer(two.room);

  const mgr5 = new RoomManager();
  const five = mgr5.createRoom({ name: "一" });
  for (const name of ["二", "三", "四", "五"]) {
    const p = mgr5.joinRoom({ code: five.room.code, name }).player;
    p.connected = true;
    mgr5.setReady(five.room, p.id, true);
  }
  five.player.connected = true;
  assert.equal(mgr5.startGame(five.room, five.player.id).ok, true);
  assert.equal(five.room.game.players.length, 5);
  assert.equal(five.room.game.players.filter((p) => p.isAI).length, 0);
  mgr5._clearTimer(five.room);
});

test("login, friends and fill copy is in the client, and passwords are never logged", () => {
  const js = readFileSync(join(root, "public/app.js"), "utf8");
  const rooms = readFileSync(join(root, "server/rooms.js"), "utf8");
  const index = readFileSync(join(root, "server/index.js"), "utf8");
  const accounts = readFileSync(join(root, "server/accounts.js"), "utf8");
  assert.match(js, /註冊帳號/);
  assert.match(js, /login-account/);
  assert.match(js, /金幣/);
  assert.match(js, /data-act="add-friend"/);
  assert.match(js, /data-act="invite-friend"/);
  assert.match(js, /上線/);
  assert.match(js, /可邀請一位上線（綠燈）好友一同對弈/);
  assert.match(js, /data-act="quick-start"/);
  assert.match(js, /本桌固定五人/);
  assert.match(js, /friend-light/);
  assert.match(rooms, /開始後會加 \$\{aiCount\} 個電腦補滿五人/);
  assert.match(accounts, /timingSafeEqual/);
  assert.doesNotMatch(index, /console\.(log|info|debug|error)\([^)]*password/);
  assert.doesNotMatch(accounts, /console\.(log|info|debug|error)\([^)]*password/);
  assert.doesNotMatch(js, /console\.(log|info|debug)\([^)]*authPasswordDraft/);
});
