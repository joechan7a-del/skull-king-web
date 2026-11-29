import { test } from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { start, server } from "../server/index.js";

class Client {
  constructor(ws) {
    this.ws = ws;
    this.latest = null;
    this._waiters = [];
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === "state") this.latest = msg;
      this._waiters = this._waiters.filter((w) => {
        if (w.pred(msg)) {
          w.resolve(msg);
          return false;
        }
        return true;
      });
    });
  }

  send(payload) {
    this.ws.send(JSON.stringify(payload));
  }

  wait(pred, timeout = 3000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._waiters = this._waiters.filter((w) => w !== waiter);
        reject(new Error("timed out waiting for message"));
      }, timeout);
      const waiter = {
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      };
      this._waiters.push(waiter);
    });
  }

  close() {
    this.ws.close();
  }
}

function open(url) {
  const ws = new WebSocket(url);
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve(new Client(ws)));
    ws.once("error", reject);
  });
}

function playCard(client) {
  const view = client.latest;
  const card = (view.myHand || []).find((c) => (view.legalCardIds || []).includes(c.id)) || view.myHand[0];
  const payload = { type: "play", cardId: card.id };
  if (card.special === "tigress") payload.tigressAsPirate = false;
  client.send(payload);
}

test("two browsers can open a room, bid together, and play a legal trick", async (t) => {
  await start(0, "127.0.0.1");
  const { port } = server.address();
  const url = `ws://127.0.0.1:${port}/ws`;

  const host = await open(url);
  const guest = await open(url);
  t.after(async () => {
    host.close();
    guest.close();
    await new Promise((resolve) => server.close(() => resolve()));
  });

  const hostWelcome = host.wait((m) => m.type === "welcome");
  const hostLobby = host.wait((m) => m.type === "state" && m.phase === "lobby");
  host.send({ type: "createRoom", name: "阿明" });
  const welcome = await hostWelcome;
  await hostLobby;
  assert.ok(welcome.code);
  assert.equal(host.latest.youAreHost, true);

  const guestWelcome = guest.wait((m) => m.type === "welcome");
  const hostTwo = host.wait((m) => m.type === "state" && m.lobbyPlayers?.length === 2);
  const guestLobby = guest.wait((m) => m.type === "state" && m.lobbyPlayers?.length === 2);
  guest.send({ type: "joinRoom", code: welcome.code, name: "小芳" });
  assert.equal((await guestWelcome).code, welcome.code);
  await hostTwo;
  await guestLobby;

  const guestReady = guest.wait((m) => m.type === "state" && m.lobbyPlayers.some((p) => p.name === "小芳" && p.ready));
  guest.send({ type: "ready", ready: true });
  await guestReady;

  const hostBidPhase = host.wait((m) => m.type === "state" && m.phase === "bidding");
  const guestBidPhase = guest.wait((m) => m.type === "state" && m.phase === "bidding");
  host.send({ type: "startGame" });
  await hostBidPhase;
  await guestBidPhase;
  assert.equal(host.latest.players.length, 5);
  assert.equal(host.latest.players.filter((p) => p.isAI).length, 3);
  assert.equal(host.latest.myHand.length, 6);
  assert.equal(guest.latest.myHand.length, 6);
  assert.notEqual(host.latest.myHand[0].id, guest.latest.myHand[0].id);

  const errP = guest.wait((m) => m.type === "error");
  guest.send({ type: "play", cardId: guest.latest.myHand[0].id });
  const err = await errP;
  assert.match(err.message, /出牌|叫牌|而家/);

  const guestSawBid = guest.wait(
    (m) => m.type === "state" && m.phase === "bidding" && m.players.some((p) => p.hasBid && p.bid == null),
  );
  host.send({ type: "bid", value: 0 });
  const mid = await guestSawBid;
  assert.equal(mid.bidsRevealed, false);

  const hostPlaying = host.wait((m) => m.type === "state" && m.phase === "playing");
  const guestPlaying = guest.wait((m) => m.type === "state" && m.phase === "playing");
  guest.send({ type: "bid", value: 1 });
  await hostPlaying;
  await guestPlaying;
  assert.equal(host.latest.bidsRevealed, true);

  // Five-player table: humans play when it is their turn; AI fills the rest.
  const deadline = Date.now() + 25000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  while (!["trickResult", "roundResult"].includes(host.latest.phase) &&
         !["trickResult", "roundResult"].includes(guest.latest.phase)) {
    if (Date.now() > deadline) throw new Error("timed out waiting for the first trick to finish");
    if (host.latest.isMyTurn) {
      const nextH = host.wait((m) => m.type === "state", 8000);
      const nextG = guest.wait((m) => m.type === "state", 8000);
      playCard(host);
      await nextH;
      await nextG;
    } else if (guest.latest.isMyTurn) {
      const nextH = host.wait((m) => m.type === "state", 8000);
      const nextG = guest.wait((m) => m.type === "state", 8000);
      playCard(guest);
      await nextH;
      await nextG;
    } else {
      await Promise.race([
        host.wait((m) => m.type === "state", 8000),
        guest.wait((m) => m.type === "state", 8000),
      ]);
      await sleep(40);
    }
  }
  assert.ok(["trickResult", "roundResult"].includes(host.latest.phase));
  assert.ok(
    /贏咗呢個回合|作廢|食咗呢個回合/.test(host.latest.statusMessage || "")
    || host.latest.phase === "roundResult",
  );
});

async function register(port, name, password) {
  const res = await fetch(`http://127.0.0.1:${port}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, password }),
  });
  const data = await res.json();
  assert.equal(res.ok, true, data.error || "register failed");
  return data;
}

test("logged-in friends can see online status and join a lobby by invite", async (t) => {
  await start(0, "127.0.0.1");
  const { port } = server.address();
  const url = `ws://127.0.0.1:${port}/ws`;
  const a = await register(port, "邀請人", "pass123");
  const b = await register(port, "被邀請", "pass123");

  const host = await open(url);
  const guest = await open(url);
  t.after(async () => {
    host.close();
    guest.close();
    await new Promise((resolve) => server.close(() => resolve()));
  });

  const hostAcct = host.wait((m) => m.type === "account" && m.account?.name === "邀請人");
  const guestAcct = guest.wait((m) => m.type === "account" && m.account?.name === "被邀請");
  host.send({ type: "auth", token: a.token });
  guest.send({ type: "auth", token: b.token });
  await hostAcct;
  await guestAcct;

  const hostFriends = host.wait((m) => m.type === "account" && (m.friends || []).some((f) => f.name === "被邀請"));
  host.send({ type: "addFriend", name: "被邀請" });
  const withFriend = await hostFriends;
  const row = withFriend.friends.find((f) => f.name === "被邀請");
  assert.equal(row.online, true);

  const hostWelcome = host.wait((m) => m.type === "welcome");
  host.send({ type: "createRoom", name: "邀請人", accountToken: a.token });
  const welcome = await hostWelcome;
  assert.ok(welcome.code);

  const invited = guest.wait((m) => m.type === "invite" && m.code === welcome.code);
  host.send({ type: "inviteFriend", friendId: row.id, accountToken: a.token });
  const inv = await invited;
  assert.equal(inv.fromName, "邀請人");

  const guestWelcome = guest.wait((m) => m.type === "welcome");
  const lobbyTwo = host.wait((m) => m.type === "state" && m.lobbyPlayers?.length === 2);
  guest.send({ type: "acceptInvite", code: inv.code, name: "被邀請", accountToken: b.token });
  await guestWelcome;
  const lobby = await lobbyTwo;
  assert.equal(lobby.lobbyPlayers.length, 2);
  assert.equal(aiFillPreview(lobby), 3);
});

function aiFillPreview(view) {
  return (view.previewAI || []).length;
}
