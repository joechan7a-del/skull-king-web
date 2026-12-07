import { randomBytes } from "node:crypto";
import { Game, PHASE } from "./game.js";

import { pickAINames, bid as aiBid } from "./ai.js";
import { coinsFromScore } from "./accounts.js";

/** How many AI seats to add so the table is filled. 1 human → 4 AI at 5 seats, etc. */
export function aiFillCount(humanCount, tableSeats = 5) {
  const seats = Math.max(0, Math.trunc(Number(tableSeats) || 0));
  const humans = Math.max(0, Math.min(seats, Math.trunc(Number(humanCount) || 0)));
  return Math.max(0, seats - humans);
}


const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_TTL_MS = 3 * 60 * 60 * 1000;
const EMPTY_TTL_MS = 20 * 60 * 1000;
const TRICK_PAUSE_MS = 4000; // time to read the explanation after it appears; do not shorten
const AI_PAUSE_MS = 1200; // plays only (bids stay immediate); easier to follow, not sluggish
/** Time for the match-start “who leads first” draw before an AI may play. */
export const OPENING_DRAW_MS = 1100;
/** Look-at-the-completed-trick beat before the winner/void overlay. Mid of the requested 1.5–2s. */
export const TRICK_REVIEW_MS = 1800;
/** Matches the client flourish banner length in public/app.js (maybeSpecialFlourish). */
export const FLOURISH_HOLD_MS = 1050;

const FLOURISH_SPECIALS = new Set(["mermaid", "pirate", "skullKing", "kraken", "whiteWhale"]);

export function playHasFlourish(played) {
  if (!played?.card) return false;
  if (played.card.special === "tigress") return played.tigressAsPirate === true;
  return FLOURISH_SPECIALS.has(played.card.special);
}

export function trickReviewDelayMs(game) {
  const trick = game?.lastTrick || [];
  const last = trick[trick.length - 1];
  return (playHasFlourish(last) ? FLOURISH_HOLD_MS : 0) + TRICK_REVIEW_MS;
}

/** Extra thinking time before an AI pirate ability is shown or resolved. */
export const AI_ABILITY_THINK_MS = 1000;

export { TRICK_PAUSE_MS, AI_PAUSE_MS };

export const DISCONNECT_GRACE_MS = 60 * 1000;

export class RoomManager {
  constructor({ rng, accounts, graceMs, onFriendsChanged } = {}) {
    this.rng = typeof rng === "function" ? rng : Math.random;
    this.accounts = accounts || null;
    this.onFriendsChanged = typeof onFriendsChanged === "function" ? onFriendsChanged : null;
    this.disconnectGraceMs = graceMs == null ? DISCONNECT_GRACE_MS : Number(graceMs);
    this.rooms = new Map();
    this.tokenToRoom = new Map();
    this._janitor = setInterval(() => this.cleanup(), 60 * 1000);
    if (this._janitor.unref) this._janitor.unref();
  }

  setAccounts(accounts) {
    this.accounts = accounts || null;
  }

  setFriendsChangedHandler(fn) {
    this.onFriendsChanged = typeof fn === "function" ? fn : null;
  }

  _notifyFriends(accountId) {
    if (accountId && this.onFriendsChanged) {
      try { this.onFriendsChanged(accountId); } catch { /* ignore */ }
    }
  }

  createRoom({ name, accountId } = {}) {
    const code = this._uniqueCode();
    const room = {
      code,
      hostId: null,
      seats: 5,
      aiFill: true,
      humans: [],
      game: null,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      timer: null,
      continuing: new Set(),
      trickExplanationShown: false,
      abilityPromptShown: false,
      coinsAwarded: false,
      coinAwards: {},
    };
    const player = this._addHuman(room, name, true, accountId);
    room.hostId = player.id;
    this.rooms.set(code, room);
    this.touch(room);
    return { room, player };
  }

  joinRoom({ code, name, token, accountId }) {
    const room = this.rooms.get(this._norm(code));
    if (!room) return { error: "房號不正確，或房間已經解散。" };
    if (accountId) {
      const existing = room.humans.find((h) => h.accountId === accountId);
      if (existing) return { room, player: existing, reconnected: true };
    }
    if (token) {
      const existing = room.humans.find((h) => h.token === token);
      if (existing) return { room, player: existing, reconnected: true };
    }
    if (room.game) return { error: "本場已經開始，僅原班玩家可以重新加入。" };
    if (room.humans.length >= room.seats) return { error: "房間已滿。" };
    const player = this._addHuman(room, name, false, accountId);
    this.touch(room);
    return { room, player };
  }

  reconnect(token) {
    const code = this.tokenToRoom.get(token);
    if (!code) return { error: "找不到先前的座位，請重新加入。" };
    const room = this.rooms.get(code);
    if (!room) {
      this.tokenToRoom.delete(token);
      return { error: "房間已經解散。" };
    }
    const player = room.humans.find((h) => h.token === token);
    if (!player) return { error: "找不到先前的座位，請重新加入。" };
    this._clearDisconnectGrace(room, player.id);
    player.connected = true;
    this.touch(room);
    return { room, player, reconnected: true };
  }

  leave(room, playerId, { dropSeat = false } = {}) {
    const human = room.humans.find((h) => h.id === playerId);
    if (!human) return;
    const accountId = human.accountId;
    human.connected = false;
    human.ws = null;
    if (room.game && !dropSeat) {
      this._armDisconnectGrace(room, playerId);
      this.touch(room);
      this.schedule(room);
      this._notifyFriends(accountId);
      return;
    }
    this._clearDisconnectGrace(room, playerId);
    if (room.game && dropSeat) {
      const finished = room.game.phase === PHASE.GAME_OVER || room.game.phase === "gameOver";
      if (finished) {
        room.humans = room.humans.filter((h) => h.id !== playerId);
        this.tokenToRoom.delete(human.token);
        if (room.hostId === playerId) room.hostId = room.humans[0]?.id ?? null;
        this.touch(room);
        this._notifyFriends(accountId);
        if (!room.humans.length) {
          this._abandonMatch(room);
          return;
        }
        this.broadcast(room);
        return;
      }
      this.replaceHumanWithAI(room, playerId);
      this.touch(room);
      this._notifyFriends(accountId);
      if (!room.humans.length) {
        this._abandonMatch(room);
        return;
      }
      if (room.humans.every((h) => !h.connected)) {
        room.emptySince = Date.now();
      }
      this.schedule(room);
      return;
    }
    if (dropSeat) {
      room.humans = room.humans.filter((h) => h.id !== playerId);
      this.tokenToRoom.delete(human.token);
      if (room.hostId === playerId) {
        room.hostId = room.humans[0]?.id ?? null;
      }
    }
    this.touch(room);
    this._notifyFriends(accountId);
    if (!room.humans.length || room.humans.every((h) => !h.connected)) {
      room.emptySince = Date.now();
    }
  }

  /** After the disconnect grace ends, a mid-match human seat is taken over by AI. */
  replaceHumanWithAI(room, playerId) {
    if (!room.game) return { ok: false };
    this._clearDisconnectGrace(room, playerId);
    const gp = room.game.players.find((p) => p.id === playerId);
    if (gp && !gp.isAI) gp.isAI = true;
    const human = room.humans.find((h) => h.id === playerId);
    if (human) {
      this.tokenToRoom.delete(human.token);
      room.humans = room.humans.filter((h) => h.id !== playerId);
      if (room.hostId === playerId) room.hostId = room.humans[0]?.id ?? null;
    }
    if (gp && room.game.phase === PHASE.BIDDING && gp.bid == null) {
      gp.bid = aiBid(gp.hand, room.game.cardsDealt, this.rng);
      room.game._maybeRevealBids?.();
    }
    if (room.game.phase === PHASE.CHOOSING_TIGRESS && room.game.pendingTigress?.playerId === playerId) {
      room.game.resolveTigress(playerId, false);
    }
    if (room.game.pendingAbility) {
      const actor = room.game.players[room.game.pendingAbility.playerIndex];
      if (actor?.id === playerId || actor?.isAI) {
        room.abilityPromptShown = true;
        room.game.stepPirateAbilityAI();
        room.abilityPromptShown = false;
        if (room.game.phase === PHASE.TRICK_RESULT && !room.game.pendingAbility) {
          room.game.advanceTrickResult();
        }
      }
    }
    this.touch(room);
    if (!room.humans.length) {
      this._abandonMatch(room);
      return { ok: true, abandoned: true };
    }
    return { ok: true };
  }

  quickStart({ name, accountId } = {}) {
    const { room, player } = this.createRoom({ name, accountId });
    const started = this.startGame(room, player.id, { skipReady: true });
    if (started.error) return started;
    return { ok: true, room, player };
  }

  attachSocket(player, ws) {
    player.ws = ws;
    player.connected = true;
    player.emptySince = null;
    const code = this.tokenToRoom.get(player.token);
    const room = code ? this.rooms.get(code) : null;
    if (room) this._clearDisconnectGrace(room, player.id);
  }

  setSeats(room, playerId, count) {
    if (room.game) return { error: "對局開始後不可更改人數。" };
    if (room.hostId !== playerId) return { error: "只可由房主更改人數。" };
    const n = Number(count);
    if (n === 5) {
      room.seats = 5;
      this.touch(room);
      return { ok: true };
    }
    return { error: "本玩法只開五人桌。" };
  }

  setAiFill(room, playerId, enabled) {
    if (room.game) return { error: "對局開始後不可更改。" };
    if (room.hostId !== playerId) return { error: "只可由房主更改此設定。" };
    room.aiFill = !!enabled;
    this.touch(room);
    return { ok: true };
  }

  setName(room, playerId, name) {
    const human = room.humans.find((h) => h.id === playerId);
    if (!human) return { error: "找不到此玩家。" };
    if (room.game && room.game.phase !== PHASE.BIDDING && room.game.round > 1) {
      // allow rename anytime in lobby; mid-game also ok for typo fixes
    }
    const cleaned = cleanName(name, human.name);
    if (room.humans.some((h) => h.id !== playerId && h.name === cleaned)) {
      return { error: "此名稱已被使用。" };
    }
    human.name = cleaned;
    if (room.game) {
      const gp = room.game.players.find((p) => p.id === playerId);
      if (gp) gp.name = cleaned;
    }
    if (human.accountId && this.accounts?.setDisplayName) {
      Promise.resolve(this.accounts.setDisplayName(human.accountId, cleaned))
        .then(() => this._notifyFriends(human.accountId))
        .catch(() => {});
    }
    this.touch(room);
    return { ok: true };
  }

  setReady(room, playerId, ready) {
    if (room.game) return { error: "遊戲已經開始。" };
    const human = room.humans.find((h) => h.id === playerId);
    if (!human) return { error: "找不到此玩家。" };
    human.ready = !!ready;
    this.touch(room);
    return { ok: true };
  }

  startGame(room, playerId, { skipReady = false } = {}) {
    if (room.hostId !== playerId) return { error: "只可由房主開始遊戲。" };
    if (room.game && room.game.phase !== PHASE.GAME_OVER) {
      return { error: "遊戲已經開始。" };
    }
    const others = room.humans.filter((h) => h.id !== playerId);
    if (!skipReady && others.some((h) => !h.ready)) {
      const waiting = others.filter((h) => !h.ready).map((h) => h.name);
      return { error: `尚待 ${waiting.join("、")} 準備完成。` };
    }
    const humans = room.humans;
    let seats = [];
    for (const h of humans) seats.push({ id: h.id, name: h.name, isAI: false });
    const need = aiFillCount(seats.length, room.seats);
    const names = pickAINames(need, seats.map((s) => s.name), this.rng);
    for (let aiIndex = 0; aiIndex < names.length; aiIndex++) {
      seats.push({
        id: `ai-${room.code}-${aiIndex}`,
        name: names[aiIndex],
        isAI: true,
      });
    }
    if (seats.length < 1) return { error: "至少須有一名玩家，方可開始。" };
    if (seats.length > room.seats) return { error: "房間已滿。" };
    room.game = new Game(seats, { rng: this.rng });
    room.game.start();
    room.continuing = new Set();
    this.touch(room);
    this.schedule(room);
    for (const h of room.humans) this._notifyFriends(h.accountId);
    return { ok: true };
  }

  backToLobby(room, playerId) {
    if (room.hostId !== playerId) return { error: "只可由房主返回大廳。" };
    if (!room.game) return { error: "已在大廳。" };
    if (room.game.phase !== "gameOver" && room.game.phase !== PHASE.GAME_OVER) {
      return { error: "須完場後方可返回大廳。" };
    }
    const accountIds = room.humans.map((h) => h.accountId).filter(Boolean);
    this._clearTimer(room);
    room.game = null;
    room.continuing = new Set();
    room.coinsAwarded = false;
    room.coinAwards = {};
    room.guestChoices = {};
    for (const h of room.humans) h.ready = false;
    this.touch(room);
    for (const id of accountIds) this._notifyFriends(id);
    return { ok: true };
  }

  playAgain(room, playerId) {
    if (!room.game || room.game.phase !== PHASE.GAME_OVER) {
      return { error: "須完場後方可再來一場。" };
    }
    if (room.hostId !== playerId) return { error: "只可由房主再開一場。" };
    // Same seats and colors; draw a fresh AI name set for the new match.
    const reserved = room.game.players.filter((p) => !p.isAI).map((p) => p.name);
    const ais = room.game.players.filter((p) => p.isAI);
    const names = pickAINames(ais.length, reserved, this.rng);
    ais.forEach((p, i) => { p.name = names[i]; });
    room.game.playAgain();
    room.continuing = new Set();
    room.coinsAwarded = false;
    room.coinAwards = {};
    this.touch(room);
    this.schedule(room);
    return { ok: true };
  }

  bid(room, playerId, value) {
    if (!room.game) return { error: "遊戲尚未開始。" };
    const result = room.game.submitBid(playerId, value);
    if (result.error) return result;
    this.touch(room);
    this.schedule(room);
    return result;
  }

  play(room, playerId, cardId, tigressAsPirate) {
    if (!room.game) return { error: "遊戲尚未開始。" };
    const prev = room.game.phase;
    const result = room.game.playCard(playerId, cardId, tigressAsPirate);
    if (result.error) return result;
    this._syncTrickExplanation(room, prev);
    this.touch(room);
    this.schedule(room);
    return result;
  }

  resolveTigress(room, playerId, asPirate) {
    if (!room.game) return { error: "遊戲尚未開始。" };
    const prev = room.game.phase;
    const result = room.game.resolveTigress(playerId, asPirate);
    if (result.error) return result;
    this._syncTrickExplanation(room, prev);
    this.touch(room);
    this.schedule(room);
    return result;
  }

  cancelTigress(room, playerId) {
    if (!room.game) return { error: "遊戲尚未開始。" };
    const result = room.game.cancelTigress(playerId);
    if (result.error) return result;
    this.touch(room);
    return result;
  }

  usePirateAbility(room, playerId, choice = {}) {
    if (!room.game) return { error: "遊戲尚未開始。" };
    if (room.game.pendingAbility && !room.abilityPromptShown) {
      return { error: "請先閱畢本回合結果。" };
    }
    const result = room.game.usePirateAbility(playerId, choice);
    if (result.error) return result;
    this.touch(room);
    if (!room.game.pendingAbility && room.game.phase === PHASE.TRICK_RESULT && room.abilityPromptShown) {
      this._clearTimer(room);
      room.abilityPromptShown = false;
      const next = room.game.advanceTrickResult();
      if (next.error) return next;
    }
    this.schedule(room);
    return result;
  }

  continueRound(room, playerId) {
    if (!room.game) return { error: "遊戲尚未開始。" };
    if (room.game.phase === PHASE.TRICK_RESULT) {
      if (room.abilityPromptShown && room.game.pendingAbility) {
        return { error: "請先使用海盜能力。" };
      }
      if (!room.trickExplanationShown) return { ok: true, waiting: true };
      this._clearTimer(room);
      if (room.game.pendingAbility) {
        const actor = room.game.players[room.game.pendingAbility.playerIndex];
        if (actor?.isAI) {
          this._armAiAbilityThink(room);
          this.touch(room);
          return { ok: true, abilityThinking: true };
        }
        room.trickExplanationShown = false;
        room.abilityPromptShown = true;
        this.touch(room);
        this.schedule(room);
        return { ok: true, abilityPrompt: true };
      }
      const result = room.game.advanceTrickResult();
      if (result.error) return result;
      this.touch(room);
      this.schedule(room);
      return result;
    }
    if (room.game.phase !== PHASE.ROUND_RESULT) return { error: "現時無須繼續。" };
    if (!room.continuing) room.continuing = new Set();
    room.continuing.add(playerId);
    this.touch(room);
    return this._maybeAdvanceContinue(room);
  }

  _connectedHumanIds(room) {
    return room.humans.filter((h) => h.connected).map((h) => h.id);
  }

  _maybeAdvanceContinue(room) {
    if (!room.game || room.game.phase !== PHASE.ROUND_RESULT) return { ok: true, waiting: true };
    if (!room.continuing) room.continuing = new Set();
    const needed = this._connectedHumanIds(room);
    if (needed.length && !needed.every((id) => room.continuing.has(id))) {
      return { ok: true, waiting: true };
    }
    this._clearTimer(room);
    const result = room.game.continueAfterRound();
    if (result.error) return result;
    room.continuing = new Set();
    this.touch(room);
    this.schedule(room);
    return result;
  }

  _syncTrickExplanation(room, prevPhase) {
    if (room.game?.phase === PHASE.TRICK_RESULT && prevPhase !== PHASE.TRICK_RESULT) {
      room.trickExplanationShown = false;
      room.abilityPromptShown = false;
    }
    if (room.game?.phase !== PHASE.TRICK_RESULT) {
      room.trickExplanationShown = false;
      room.abilityPromptShown = false;
      room.abilityThinking = false;
    }
  }

  schedule(room) {
    this._clearTimer(room);
    const game = room.game;
    if (!game) return;
    if (game.phase === PHASE.TRICK_RESULT) {
      if (!room.trickExplanationShown && !room.abilityPromptShown) {
        const delay = trickReviewDelayMs(game);
        room.timer = setTimeout(() => {
          if (!room.game || room.game.phase !== PHASE.TRICK_RESULT) return;
          room.trickExplanationShown = true;
          room.abilityPromptShown = false;
          this.broadcast(room);
          this.schedule(room);
        }, delay);
        return;
      }
      if (room.trickExplanationShown && !room.abilityPromptShown) {
        room.timer = setTimeout(() => {
          if (!room.game || room.game.phase !== PHASE.TRICK_RESULT) return;
          if (room.game.pendingAbility) {
            const actor = room.game.players[room.game.pendingAbility.playerIndex];
            if (actor?.isAI) {
              this._armAiAbilityThink(room);
              return;
            }
            room.trickExplanationShown = false;
            room.abilityPromptShown = true;
            this.broadcast(room);
            this.schedule(room);
            return;
          }
          room.trickExplanationShown = false;
          room.abilityPromptShown = false;
          room.game.advanceTrickResult();
          this.broadcast(room);
          this.schedule(room);
        }, TRICK_PAUSE_MS);
        return;
      }
      if (room.abilityPromptShown && game.pendingAbility) {
        const actor = game.players[game.pendingAbility.playerIndex];
        if (actor?.isAI) {
          room.timer = setTimeout(() => {
            if (!room.game || room.game.phase !== PHASE.TRICK_RESULT || !room.game.pendingAbility) return;
            if (!room.abilityPromptShown) return;
            room.game.stepPirateAbilityAI();
            room.abilityPromptShown = false;
            room.game.advanceTrickResult();
            this.broadcast(room);
            this.schedule(room);
          }, AI_PAUSE_MS);
        }
        return;
      }
      return;
    }
    if (game.phase === PHASE.PLAYING) {
      const current = game.players[game.currentPlayerIndex];
      if (current?.isAI) {
        const opening = game.round === 1 && game.tricksPlayed === 0 && !(game.trick || []).length;
        const delay = opening ? OPENING_DRAW_MS + AI_PAUSE_MS : AI_PAUSE_MS;
        room.timer = setTimeout(() => {
          if (!room.game || room.game.phase !== PHASE.PLAYING) return;
          const prev = room.game.phase;
          room.game.stepAI();
          this._syncTrickExplanation(room, prev);
          this.broadcast(room);
          this.schedule(room);
        }, delay);
      }
    }
  }

  viewFor(room, playerId) {
    const base = {
      code: room.code,
      hostId: room.hostId,
      seats: room.seats,
      aiFill: room.aiFill,
      youAreHost: room.hostId === playerId,
      yourId: playerId,
      lobbyPlayers: room.humans.map((h, i) => ({
        id: h.id,
        name: h.name,
        ready: h.ready,
        connected: h.connected,
        isHost: h.id === room.hostId,
        colorIndex: i,
      })),
      inGame: !!room.game,
    };
    if (!room.game) {
      const filled = room.seats;
      const aiCount = aiFillCount(room.humans.length, room.seats);
      return {
        ...base,
        phase: "lobby",
        statusMessage: this._lobbyStatus(room, aiCount, filled),
        previewAI: Array.from({ length: aiCount }, (_, i) => ({
          id: `preview-ai-${i}`,
          name: "電腦補位",
          isAI: true,
          colorIndex: room.humans.length + i,
        })),
      };
    }
    const award = room.coinAwards?.[playerId] || null;
    return {
      ...base,
      ...room.game.viewFor(playerId),
      ...this._continueView(room),
      showTrickExplanation: !!(room.game.phase === PHASE.TRICK_RESULT && room.trickExplanationShown && !room.abilityPromptShown),
      showPirateAbility: !!(room.game.phase === PHASE.TRICK_RESULT && room.abilityPromptShown && room.game.pendingAbility),
      abilityThinking: !!(room.game.phase === PHASE.TRICK_RESULT && room.abilityThinking && room.game.pendingAbility),
      abilityThinkingPlayerId: (room.abilityThinking && room.game?.pendingAbility)
        ? room.game.players[room.game.pendingAbility.playerIndex]?.id
        : null,
      coinAward: award,
    };
  }

  _continueView(room) {
    const inResult = room.game && room.game.phase === PHASE.ROUND_RESULT;
    if (!inResult) {
      return { continueReady: [], continueNeeded: [], continueWaitingNames: [] };
    }
    const needed = room.humans.filter((h) => h.connected);
    const ready = room.continuing || new Set();
    return {
      continueReady: needed.filter((h) => ready.has(h.id)).map((h) => h.id),
      continueNeeded: needed.map((h) => h.id),
      continueWaitingNames: needed.filter((h) => !ready.has(h.id)).map((h) => h.name),
    };
  }

  _lobbyStatus(room, aiCount) {
    const n = room.humans.length;
    const bits = [`${n} 個人已加入`];
    if (aiCount > 0) bits.push(`開始後會加 ${aiCount} 個電腦補滿五人，名字每場隨機`);
    else bits.push("五人已齊，開始後無須以電腦補位");
    return bits.join("。") + "。";
  }

  /** End an in-progress match with no humans left: no scoring, clear 對局中. */
  _abandonMatch(room) {
    if (!room) return;
    const accountIds = (room.humans || []).map((h) => h.accountId).filter(Boolean);
    this._clearTimer(room);
    this._clearAllDisconnectGrace(room);
    // Do not award coins or compute a final settlement for abandoned matches.
    room.game = null;
    room.coinsAwarded = false;
    room.coinAwards = {};
    room.guestChoices = {};
    room.continuing = new Set();
    for (const h of room.humans || []) {
      this.tokenToRoom.delete(h.token);
    }
    room.humans = [];
    room.hostId = null;
    this.rooms.delete(room.code);
    for (const id of accountIds) this._notifyFriends(id);
  }

  /** Guest settlement choice: notify the host only; host still drives rematch/lobby. */
  guestSettlementChoice(room, playerId, choice) {
    if (!room.game || (room.game.phase !== PHASE.GAME_OVER && room.game.phase !== "gameOver")) {
      return { error: "現時無須選擇。" };
    }
    if (room.hostId === playerId) return { error: "房主請直接使用按鈕。" };
    const human = room.humans.find((h) => h.id === playerId);
    if (!human) return { error: "找不到此玩家。" };
    const want = choice === "playAgain" ? "playAgain" : "home";
    room.guestChoices = room.guestChoices || {};
    room.guestChoices[playerId] = { choice: want, name: human.name, at: Date.now() };
    const host = room.humans.find((h) => h.id === room.hostId);
    if (host?.ws) {
      const label = want === "playAgain" ? "再來一場" : "返回主頁";
      this.send(host.ws, {
        type: "guestChoice",
        playerId,
        name: human.name,
        choice: want,
        message: `${human.name}選擇了「${label}」。`,
      });
    }
    this.touch(room);
    if (want === "home") {
      // Guest leaves the finished match immediately so friends no longer see 對局中.
      this.leave(room, playerId, { dropSeat: true });
      return { ok: true, left: true, choice: want };
    }
    return { ok: true, choice: want };
  }

  sendLike(room, playerId) {
    if (!room.game) return { error: "遊戲尚未開始。" };
    if (room.game.phase === PHASE.GAME_OVER || room.game.phase === "gameOver") {
      return { error: "完場後不可讚。" };
    }
    const human = room.humans.find((h) => h.id === playerId)
      || room.game.players.find((p) => p.id === playerId);
    if (!human) return { error: "找不到此玩家。" };
    const payload = {
      type: "like",
      playerId,
      name: human.name,
      at: Date.now(),
    };
    this.broadcastRaw(room, payload);
    return { ok: true };
  }

  broadcastRaw(room, payload) {
    for (const h of room.humans) {
      if (h.ws && h.connected) this.send(h.ws, payload);
    }
  }

  findRoomByAccount(accountId) {
    if (!accountId) return null;
    for (const room of this.rooms.values()) {
      const human = room.humans.find((h) => h.accountId === accountId);
      if (human) return { room, player: human };
    }
    return null;
  }

  _maybeAwardCoins(room) {
    if (!room?.game || room.game.phase !== PHASE.GAME_OVER || room.coinsAwarded) return;
    room.coinsAwarded = true;
    room.coinAwards = room.coinAwards || {};
    for (const h of room.humans) this._notifyFriends(h.accountId);
    const jobs = [];
    for (const p of room.game.players) {
      if (p.isAI) continue;
      const human = room.humans.find((h) => h.id === p.id);
      const coins = coinsFromScore(p.score);
      if (!human?.accountId) continue;
      room.coinAwards[p.id] = { coins, score: p.score };
      if (this.accounts) {
        jobs.push(
          this.accounts.addCoins(human.accountId, coins).then((balance) => {
            room.coinAwards[p.id].balance = balance;
          }).catch((err) => {
            console.error("award coins failed");
            if (err && err.stack) console.error(err.message || "error");
          }),
        );
      }
    }
    if (jobs.length) {
      Promise.all(jobs).then(() => this.broadcast(room)).catch(() => {});
    }
  }

  broadcast(room, extraByPlayer = {}) {
    this._maybeAwardCoins(room);
    for (const human of room.humans) {
      if (!human.ws || human.ws.readyState !== 1) continue;
      const view = this.viewFor(room, human.id);
      const extra = extraByPlayer[human.id] || {};
      try {
        human.ws.send(JSON.stringify({ type: "state", ...view, ...extra }));
      } catch {
        // ignore broken sockets; heartbeat / close will clean up
      }
    }
  }

  sendError(ws, message) {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ type: "error", message }));
  }

  send(ws, payload) {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify(payload));
  }

  touch(room) {
    room.lastActivity = Date.now();
    room.emptySince = room.humans.some((h) => h.connected) ? null : room.emptySince ?? Date.now();
  }

  cleanup() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      const idle = now - room.lastActivity > ROOM_TTL_MS;
      const empty =
        room.humans.every((h) => !h.connected) &&
        room.emptySince &&
        now - room.emptySince > EMPTY_TTL_MS;
      if (idle || empty) {
        this._clearTimer(room);
        this._clearAllDisconnectGrace(room);
        for (const h of room.humans) this.tokenToRoom.delete(h.token);
        this.rooms.delete(code);
      }
    }
  }

  _addHuman(room, name, isFirst, accountId) {
    const used = new Set(room.humans.map((h) => h.name));
    const cleaned = uniqueName(cleanName(name, isFirst || !room.humans.length ? "你" : "玩家"), used);
    const player = {
      id: randomBytes(8).toString("hex"),
      token: randomBytes(24).toString("base64url"),
      name: cleaned,
      ready: false,
      connected: false,
      ws: null,
      accountId: accountId || null,
    };
    room.humans.push(player);
    this.tokenToRoom.set(player.token, room.code);
    return player;
  }

  _uniqueCode() {
    const len = 4;
    for (let attempt = 0; attempt < 256; attempt++) {
      let code = "";
      const bytes = randomBytes(len);
      for (let i = 0; i < len; i++) code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
      if (!this.rooms.has(code)) return code;
    }
    throw new Error("無法產生房號");
  }

  _norm(code) {
    return String(code || "").trim().toUpperCase();
  }

  _armAiAbilityThink(room) {
    this._clearTimer(room);
    room.trickExplanationShown = false;
    room.abilityPromptShown = false;
    room.abilityThinking = true;
    this.broadcast(room);
    room.timer = setTimeout(() => {
      room.abilityThinking = false;
      if (!room.game || room.game.phase !== PHASE.TRICK_RESULT || !room.game.pendingAbility) return;
      room.abilityPromptShown = true;
      this.broadcast(room);
      this.schedule(room);
    }, AI_ABILITY_THINK_MS);
  }

  _clearTimer(room) {
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
  }

  _armDisconnectGrace(room, playerId) {
    this._clearDisconnectGrace(room, playerId);
    if (!room.graceTimers) room.graceTimers = new Map();
    const wait = Number.isFinite(this.disconnectGraceMs) ? Math.max(0, this.disconnectGraceMs) : DISCONNECT_GRACE_MS;
    const t = setTimeout(() => {
      room.graceTimers?.delete(playerId);
      const human = room.humans.find((h) => h.id === playerId);
      if (!human || human.connected) return;
      if (!room.game) return;
      const accountId = human.accountId;
      this.replaceHumanWithAI(room, playerId);
      this.touch(room);
      this._notifyFriends(accountId);
      if (!room.humans.length) {
        this._abandonMatch(room);
        return;
      }
      if (room.humans.every((h) => !h.connected)) {
        room.emptySince = Date.now();
      }
      this.broadcast(room);
      this.schedule(room);
    }, wait);
    if (t.unref) t.unref();
    room.graceTimers.set(playerId, t);
  }

  _clearDisconnectGrace(room, playerId) {
    const t = room.graceTimers?.get(playerId);
    if (t) clearTimeout(t);
    room.graceTimers?.delete(playerId);
  }

  _clearAllDisconnectGrace(room) {
    if (!room.graceTimers) return;
    for (const t of room.graceTimers.values()) clearTimeout(t);
    room.graceTimers.clear();
  }
}

export function cleanName(name, fallback = "你") {
  const trimmed = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 12);
  return trimmed || fallback;
}

function uniqueName(base, used) {
  if (!used.has(base)) return base;
  for (let i = 2; i < 50; i++) {
    const n = `${base}${i}`;
    if (!used.has(n)) return n;
  }
  return `${base}-${randomBytes(2).toString("hex")}`;
}
