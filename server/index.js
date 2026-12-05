import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer } from "ws";
import { RoomManager } from "./rooms.js";
import { createMemoryService, openAccountService } from "./accounts.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

const app = express();
export let accounts = createMemoryService();
export const rooms = new RoomManager({ accounts });

/** accountId -> Set<ws> */
const online = new Map();
/** accountId -> { code, fromName, fromAccountId, at } */
const pendingInvites = new Map();

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(ROOT, "public"), { extensions: ["html"] }));

function bearerToken(req) {
  const h = req.headers.authorization || "";
  const m = /^Bearer\s+(\S+)/i.exec(h);
  if (m) return m[1];
  return req.body?.token || req.query?.token || "";
}

function sendAccount(res, status, payload) {
  res.status(status).json(payload);
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "海賊王" });
});

app.get("/api/info", (_req, res) => {
  res.json({
    name: "海賊王",
    port: PORT,
    lanUrls: lanUrls(PORT),
  });
});

app.post("/api/register", async (req, res) => {
  try {
    const result = await accounts.register(req.body?.name, req.body?.password);
    if (result.error) return sendAccount(res, 400, { error: result.error });
    sendAccount(res, 200, { token: result.token, account: result.account });
  } catch (err) {
    console.error("register failed");
    sendAccount(res, 500, { error: "伺服器出現問題，請稍後再試。" });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const result = await accounts.login(req.body?.name, req.body?.password);
    if (result.error) return sendAccount(res, 401, { error: result.error });
    sendAccount(res, 200, { token: result.token, account: result.account });
  } catch (err) {
    console.error("login failed");
    sendAccount(res, 500, { error: "伺服器出現問題，請稍後再試。" });
  }
});

app.post("/api/logout", async (req, res) => {
  try {
    await accounts.logout(bearerToken(req));
    sendAccount(res, 200, { ok: true });
  } catch {
    sendAccount(res, 200, { ok: true });
  }
});

app.get("/api/me", async (req, res) => {
  try {
    const account = await accounts.accountForToken(bearerToken(req));
    if (!account) return sendAccount(res, 401, { error: "請先登入。" });
    sendAccount(res, 200, { account });
  } catch {
    sendAccount(res, 500, { error: "伺服器出現問題，請稍後再試。" });
  }
});

app.get("/api/friends", async (req, res) => {
  try {
    const account = await accounts.accountForToken(bearerToken(req));
    if (!account) return sendAccount(res, 401, { error: "請先登入。" });
    const friends = await friendsSnapshot(account.id);
    sendAccount(res, 200, { friends });
  } catch {
    sendAccount(res, 500, { error: "伺服器出現問題，請稍後再試。" });
  }
});

app.post("/api/friends", async (req, res) => {
  try {
    const account = await accounts.accountForToken(bearerToken(req));
    if (!account) return sendAccount(res, 401, { error: "請先登入。" });
    const result = await accounts.addFriend(account.id, req.body?.name);
    if (result.error) return sendAccount(res, 400, { error: result.error });
    const friends = await friendsSnapshot(account.id);
    sendAccount(res, 200, { ok: true, friend: result.friend, friends });
    notifyFriendsChanged(account.id);
    if (result.friend?.id) notifyFriendsChanged(result.friend.id);
  } catch {
    sendAccount(res, 500, { error: "伺服器出現問題，請稍後再試。" });
  }
});

// Shareable room links: /r/AB3K
app.get("/r/:code", (_req, res) => {
  res.sendFile(path.join(ROOT, "public", "index.html"));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  ws.playerId = null;
  ws.roomCode = null;
  ws.accountId = null;
  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      rooms.sendError(ws, "訊息格式不正確。");
      return;
    }
    Promise.resolve()
      .then(() => handle(ws, msg))
      .catch((err) => {
        console.error(err);
        rooms.sendError(ws, "伺服器出現問題，請稍後再試。");
      });
  });

  ws.on("close", () => {
    unbindAccount(ws);
    detach(ws);
  });
});

function bindAccount(ws, accountId) {
  if (ws.accountId && ws.accountId !== accountId) unbindAccount(ws);
  ws.accountId = accountId || null;
  if (!accountId) return;
  let set = online.get(accountId);
  if (!set) {
    set = new Set();
    online.set(accountId, set);
  }
  const wasOffline = set.size === 0;
  set.add(ws);
  if (wasOffline) notifyFriendsChanged(accountId);
}

function unbindAccount(ws) {
  const accountId = ws.accountId;
  if (!accountId) return;
  const set = online.get(accountId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) online.delete(accountId);
  }
  ws.accountId = null;
  if (!online.has(accountId)) notifyFriendsChanged(accountId);
}

export function isAccountOnline(accountId) {
  return Boolean(accountId && online.get(accountId)?.size);
}

function socketsFor(accountId) {
  return [...(online.get(accountId) || [])].filter((ws) => ws.readyState === 1);
}

function friendInActiveMatch(seated) {
  const game = seated?.room?.game;
  if (!game) return false;
  const phase = game.phase;
  return phase && phase !== "gameOver";
}

async function friendsSnapshot(accountId) {
  const list = await accounts.listFriends(accountId);
  return list.map((f) => {
    const seated = rooms.findRoomByAccount(f.id);
    return {
      id: f.id,
      name: f.displayName || f.name,
      accountName: f.accountName || f.name,
      coins: Number(f.coins) || 0,
      online: isAccountOnline(f.id),
      inRoom: Boolean(seated),
      inGame: friendInActiveMatch(seated),
    };
  });
}

async function sendFriendsTo(ws) {
  if (!ws.accountId || ws.readyState !== 1) return;
  const account = await accounts.getAccount(ws.accountId);
  if (!account) return;
  const friends = await friendsSnapshot(ws.accountId);
  const invite = pendingInvites.get(ws.accountId) || null;
  rooms.send(ws, { type: "account", account, friends, invite });
}

function notifyFriendsChanged(accountId) {
  for (const ws of socketsFor(accountId)) sendFriendsTo(ws).catch(() => {});
  accounts.listFriends(accountId).then((list) => {
    for (const f of list) {
      for (const ws of socketsFor(f.id)) sendFriendsTo(ws).catch(() => {});
    }
  }).catch(() => {});
}

rooms.setFriendsChangedHandler(notifyFriendsChanged);

async function accountFromMessage(ws, msg) {
  if (ws.accountId) return accounts.getAccount(ws.accountId);
  const token = msg?.accountToken || msg?.token;
  if (!token) return null;
  const account = await accounts.accountForToken(token);
  if (account) bindAccount(ws, account.id);
  return account;
}


async function persistDisplayName(accountId, rawName) {
  if (!accountId || !rawName || !accounts?.setDisplayName) return;
  try {
    await accounts.setDisplayName(accountId, rawName);
    notifyFriendsChanged(accountId);
  } catch { /* ignore */ }
}

async function handle(ws, msg) {
  const type = msg?.type;

  if (type === "auth") {
    const account = await accounts.accountForToken(msg.token);
    if (!account) return rooms.sendError(ws, "請先登入。");
    bindAccount(ws, account.id);
    await sendFriendsTo(ws);
    return;
  }
  if (type === "logoutAccount") {
    if (msg.token) await accounts.logout(msg.token);
    unbindAccount(ws);
    rooms.send(ws, { type: "account", account: null, friends: [], invite: null });
    return;
  }
  if (type === "addFriend") {
    const me = await accountFromMessage(ws, msg);
    if (!me) return rooms.sendError(ws, "請先登入先可以加好友。");
    const result = await accounts.addFriend(me.id, msg.name);
    if (result.error) return rooms.sendError(ws, result.error);
    notifyFriendsChanged(me.id);
    if (result.friend?.id) notifyFriendsChanged(result.friend.id);
    await sendFriendsTo(ws);
    return;
  }
  if (type === "listFriends") {
    const me = await accountFromMessage(ws, msg);
    if (!me) return rooms.sendError(ws, "請先登入，方可查看好友。");
    await sendFriendsTo(ws);
    return;
  }
  if (type === "inviteFriend") {
    const me = await accountFromMessage(ws, msg);
    if (!me) return rooms.sendError(ws, "請先登入先可以邀請好友。");
    let seated = ws.roomCode ? rooms.rooms.get(ws.roomCode) : rooms.findRoomByAccount(me.id)?.room;
    if (seated?.game) {
      return rooms.sendError(ws, "本場已經開始，須待完場後再邀請好友。");
    }
    if (!seated) {
      const created = rooms.createRoom({ name: msg.name || me.name, accountId: me.id });
      seated = created.room;
      attach(ws, created.room, created.player);
      rooms.send(ws, { type: "welcome", token: created.player.token, playerId: created.player.id, code: created.room.code });
    }
    const human = seated.humans.find((h) => h.id === ws.playerId || h.accountId === me.id);
    if (!human) return rooms.sendError(ws, "無法完成邀請，請再試。");
    if (seated.humans.length >= seated.seats) return rooms.sendError(ws, "房間已滿。");
    const friends = await accounts.listFriends(me.id);
    const friend = friends.find((f) => f.id === msg.friendId || f.name === msg.name);
    if (!friend) return rooms.sendError(ws, "只可邀請你的好友。");
    if (!isAccountOnline(friend.id)) return rooms.sendError(ws, "此好友現時不在線。");
    const friendSeat = rooms.findRoomByAccount(friend.id);
    if (friendSeat?.room?.game) return rooms.sendError(ws, "此好友正在進行另一場對局。");
    pendingInvites.set(friend.id, {
      code: seated.code,
      fromName: human.name || me.name,
      fromAccountId: me.id,
      at: Date.now(),
    });
    const payload = { type: "invite", code: seated.code, fromName: human.name || me.name };
    for (const sock of socketsFor(friend.id)) rooms.send(sock, payload);
    rooms.send(ws, { type: "inviteSent", name: friend.name, code: seated.code });
    return;
  }
  if (type === "acceptInvite") {
    const me = await accountFromMessage(ws, msg);
    if (!me) return rooms.sendError(ws, "請先登入。");
    const invite = pendingInvites.get(me.id);
    const code = msg.code || invite?.code;
    if (!code) return rooms.sendError(ws, "無法接受此邀請。");
    pendingInvites.delete(me.id);
    if (ws.roomCode && ws.roomCode !== code) {
      const prev = rooms.rooms.get(ws.roomCode);
      if (prev && !prev.game && ws.playerId) {
        rooms.leave(prev, ws.playerId, { dropSeat: true });
        rooms.broadcast(prev);
      }
    }
    detach(ws);
    const result = rooms.joinRoom({ code, name: msg.name || me.name, accountId: me.id });
    if (result.error) return rooms.sendError(ws, result.error);
    attach(ws, result.room, result.player);
    rooms.send(ws, {
      type: "welcome",
      token: result.player.token,
      playerId: result.player.id,
      code: result.room.code,
      reconnected: !!result.reconnected,
    });
    if (!result.room.game && result.room.hostId) {
      const started = rooms.startGame(result.room, result.room.hostId, { skipReady: true });
      if (started.error) rooms.sendError(ws, started.error);
    }
    rooms.broadcast(result.room);
    await persistDisplayName(me.id, msg.name || result.player.name);
    notifyFriendsChanged(me.id);
    return;
  }
  if (type === "declineInvite") {
    const me = await accountFromMessage(ws, msg);
    if (me) pendingInvites.delete(me.id);
    if (ws.accountId) await sendFriendsTo(ws);
    return;
  }

  if (type === "quickStart" || type === "createRoom") {
    detach(ws);
    const account = await accountFromMessage(ws, msg);
    if (type === "quickStart") {
      const result = rooms.quickStart({
        name: msg.name || account?.name,
        accountId: account?.id,
      });
      if (result.error) return rooms.sendError(ws, result.error);
      attach(ws, result.room, result.player);
      rooms.send(ws, { type: "welcome", token: result.player.token, playerId: result.player.id, code: result.room.code });
      rooms.broadcast(result.room);
      if (account) {
        await persistDisplayName(account.id, msg.name || result.player.name);
        notifyFriendsChanged(account.id);
      }
      return;
    }
    const { room, player } = rooms.createRoom({
      name: msg.name || account?.name,
      accountId: account?.id,
    });
    attach(ws, room, player);
    rooms.send(ws, { type: "welcome", token: player.token, playerId: player.id, code: room.code });
    rooms.broadcast(room);
    if (account) {
      await persistDisplayName(account.id, msg.name || player.name);
      notifyFriendsChanged(account.id);
    }
    return;
  }
  if (type === "joinRoom") {
    detach(ws);
    const account = await accountFromMessage(ws, msg);
    const result = rooms.joinRoom({
      code: msg.code,
      name: msg.name || account?.name,
      token: msg.token,
      accountId: account?.id,
    });
    if (result.error) return rooms.sendError(ws, result.error);
    attach(ws, result.room, result.player);
    rooms.send(ws, {
      type: "welcome",
      token: result.player.token,
      playerId: result.player.id,
      code: result.room.code,
      reconnected: !!result.reconnected,
    });
    rooms.broadcast(result.room);
    if (account) {
      await persistDisplayName(account.id, msg.name || result.player.name);
      notifyFriendsChanged(account.id);
    }
    return;
  }
  if (type === "reconnect") {
    detach(ws);
    const result = rooms.reconnect(msg.token);
    if (result.error) return rooms.sendError(ws, result.error);
    attach(ws, result.room, result.player);
    if (!ws.accountId && result.player.accountId) bindAccount(ws, result.player.accountId);
    rooms.send(ws, {
      type: "welcome",
      token: result.player.token,
      playerId: result.player.id,
      code: result.room.code,
      reconnected: true,
    });
    rooms.broadcast(result.room);
    return;
  }

  const room = ws.roomCode ? rooms.rooms.get(ws.roomCode) : null;
  const playerId = ws.playerId;
  if (!room || !playerId) {
    rooms.sendError(ws, "請先開房或者加入房間。");
    return;
  }

  let result = { ok: true };
  switch (type) {
    case "setSeats":
      result = rooms.setSeats(room, playerId, msg.count);
      break;
    case "setAiFill":
      result = rooms.setAiFill(room, playerId, msg.enabled);
      break;
    case "setName":
      result = rooms.setName(room, playerId, msg.name);
      break;
    case "ready":
      result = rooms.setReady(room, playerId, msg.ready);
      break;
    case "startGame":
      result = rooms.startGame(room, playerId);
      break;
    case "playAgain":
      result = rooms.playAgain(room, playerId);
      break;
    case "backToLobby":
      result = rooms.backToLobby(room, playerId);
      break;
    case "bid":
      result = rooms.bid(room, playerId, msg.value);
      break;
    case "play":
      result = rooms.play(room, playerId, msg.cardId, msg.tigressAsPirate);
      break;
    case "resolveTigress":
      result = rooms.resolveTigress(room, playerId, msg.asPirate);
      break;
    case "cancelTigress":
      result = rooms.cancelTigress(room, playerId);
      break;
    case "continueRound":
      result = rooms.continueRound(room, playerId);
      break;
    case "usePirateAbility":
      result = rooms.usePirateAbility(room, playerId, msg);
      break;
    case "leave": {
      // Explicit leave always drops the seat immediately (t201u). Disconnect/refresh keeps the 60s grace via detach().
      const dropSeat = true;
      const accountId = ws.accountId;
      const code = room.code;
      rooms.leave(room, playerId, { dropSeat });
      ws.playerId = null;
      ws.roomCode = null;
      rooms.send(ws, { type: "left", dropped: dropSeat });
      const still = rooms.rooms.get(code);
      if (still) rooms.broadcast(still);
      if (accountId) notifyFriendsChanged(accountId);
      return;
    }
    case "guestChoice": {
      result = rooms.guestSettlementChoice(room, playerId, msg.choice);
      break;
    }
    case "like": {
      result = rooms.sendLike(room, playerId);
      if (result?.ok) return;
      break;
    }
    case "ping":
      rooms.send(ws, { type: "pong" });
      return;
    default:
      result = { error: "未知動作。" };
  }

  if (result?.error) {
    rooms.sendError(ws, result.error);
    return;
  }
  rooms.broadcast(room);
}

function attach(ws, room, player) {
  if (player.ws && player.ws !== ws) {
    try {
      player.ws.close();
    } catch {
      // ignore
    }
  }
  rooms.attachSocket(player, ws);
  ws.playerId = player.id;
  ws.roomCode = room.code;
  if (player.accountId) bindAccount(ws, player.accountId);
  room.emptySince = null;
}

function detach(ws) {
  if (!ws.roomCode || !ws.playerId) return;
  const room = rooms.rooms.get(ws.roomCode);
  if (!room) return;
  const human = room.humans.find((h) => h.id === ws.playerId);
  if (human && human.ws === ws) {
    rooms.leave(room, ws.playerId, { dropSeat: false });
    rooms.broadcast(room);
    if (human.accountId) notifyFriendsChanged(human.accountId);
  }
  ws.playerId = null;
  ws.roomCode = null;
}

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }
}, 25000);
heartbeat.unref?.();

export function lanAddresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family !== "IPv4" && net.family !== 4) continue;
      if (net.internal) continue;
      out.push(net.address);
    }
  }
  return out;
}

function lanUrls(port) {
  return lanAddresses().map((ip) => `http://${ip}:${port}`);
}

export async function start(port = PORT, host = HOST) {
  accounts = await openAccountService();
  rooms.setAccounts(accounts);
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const actual = server.address().port;
      const urls = lanUrls(actual);
      console.log(`海賊王已啟動： http://localhost:${actual}`);
      if (urls.length) {
        console.log("同一網絡的裝置可以開啟：");
        for (const u of urls) console.log(`  ${u}`);
      }
      resolve(server);
    });
  });
}

export { app, server };

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  start().catch((err) => {
    console.error("failed to start");
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  });
}
