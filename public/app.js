import { cardFaceHTML, cardBackHTML, iconSVG, escapeHtml, CARD_HELP, SPECIAL_INFO, SUIT_INFO, cardHelpText, suitLabel, allCardArtUrls } from "./cards.js";
import { pirateAbilityHelp, pirateSkillBlurb, pirateAbilityByCopyIndex } from "./pirates.js";

const assetPreload = startAssetPreload();

function startAssetPreload() {
  const urls = allCardArtUrls();
  const total = urls.length;
  let loaded = 0;
  let done = false;
  const listeners = new Set();
  const state = { loaded: 0, total, done: false, promise: null, images: [] };

  function tick() {
    loaded += 1;
    state.loaded = loaded;
    const progress = total ? loaded / total : 1;
    listeners.forEach((fn) => fn(progress, loaded, total));
    if (loaded >= total && !done) {
      done = true;
      state.done = true;
    }
  }

  function loadOne(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = "sync";
      const finish = () => { tick(); resolve(); };
      img.onload = () => {
        if (typeof img.decode === "function") {
          img.decode().then(finish).catch(finish);
        } else finish();
      };
      img.onerror = finish;
      img.src = url;
      state.images.push(img);
    });
  }

  state.promise = Promise.all(urls.map(loadOne)).then(() => {
    mountArtCache(urls);
  });
  state.onProgress = (fn) => { listeners.add(fn); fn(total ? loaded / total : 1, loaded, total); return () => listeners.delete(fn); };
  return state;
}

function mountArtCache(urls) {
  if (typeof document === "undefined") return;
  let box = document.getElementById("card-art-cache");
  if (!box) {
    box = document.createElement("div");
    box.id = "card-art-cache";
    box.setAttribute("aria-hidden", "true");
    document.body.appendChild(box);
  }
  const have = new Set([...box.querySelectorAll("img")].map((i) => i.getAttribute("src")));
  for (const url of urls) {
    if (have.has(url)) continue;
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    img.width = 1;
    img.height = 1;
    img.decoding = "sync";
    box.appendChild(img);
  }
}

function ensureArtReady() {
  if (assetPreload.done) return Promise.resolve();
  const el = document.getElementById("asset-loader");
  if (el) {
    el.removeAttribute("hidden");
    el.classList.remove("is-done");
    el.setAttribute("aria-busy", "true");
  }
  return assetPreload.promise.then(() => {
    if (!el) return;
    el.classList.add("is-done");
    el.setAttribute("aria-busy", "false");
    el.setAttribute("hidden", "");
  });
}

function bindAssetLoader() {
  const el = document.getElementById("asset-loader");
  if (!el) return;
  const fill = document.getElementById("asset-loader-fill");
  const hide = () => {
    if (el.hasAttribute("hidden")) return;
    el.classList.add("is-done");
    el.setAttribute("aria-busy", "false");
    const finish = () => el.setAttribute("hidden", "");
    el.addEventListener("transitionend", finish, { once: true });
    setTimeout(finish, 280);
  };
  assetPreload.onProgress((progress) => {
    if (fill) fill.style.width = `${Math.max(4, Math.round(progress * 100))}%`;
  });
  const started = performance.now();
  assetPreload.promise.then(() => {
    const wait = assetPreload.total && assetPreload.loaded === assetPreload.total && (performance.now() - started) < 80
      ? 0
      : Math.max(0, 120 - (performance.now() - started));
    setTimeout(hide, wait);
  });
}

bindAssetLoader();

import { extractJoinCode, normalizeJoinCode, ROOM_CODE_LENGTH } from "./join-code.js";
import { qrSvg } from "./qr.js";
import { justPlayedInfo, resetPlayAnim, syncTrickAnim as syncPlayAnim } from "./play-anim.js";

const TOKEN_KEY = "sk_token";
const NAME_KEY = "sk_name";
const ROOM_KEY = "sk_room";
const MUTE_KEY = "sk_mute";
const A2HS_KEY = "sk_a2hs";
const ACCOUNT_KEY = "sk_account_token";

const state = {
  screen: "home", // home | lobby | play | rules
  rulesReturn: "home",
  ws: null,
  token: localStorage.getItem(TOKEN_KEY) || "",
  playerId: "",
  code: "",
  view: null,
  name: localStorage.getItem(NAME_KEY) || "",
  joinCode: "",
  bidValue: null,
  inspect: null,
  selectedCardId: null,
  bendtDiscardIds: [],
  trickAnimReady: false,
  seenTrickCardIds: new Set(),
  playAnimStartedAt: new Map(),
  accountToken: localStorage.getItem(ACCOUNT_KEY) || "",
  account: null,
  friends: [],
  invite: null,
  likeBursts: [],
  accountForm: "closed",
  accountNameDraft: "",
  authPasswordDraft: "",
  accountError: "",
  friendNameDraft: "",
  authBusy: false,
  seenBustKeys: new Set(),
  explodingBustKeys: new Set(),
  scorePeek: false,
  prevTrickPeek: false,
  muted: localStorage.getItem(MUTE_KEY) === "1",
  leaveConfirm: false,
  showRoomCode: false,
  a2hsDismissed: localStorage.getItem(A2HS_KEY) === "1",
  announcedTurnKey: "",
  longPressFired: false,
  scrolledTurnKey: "",
  lastDealtKey: "",
  dealingKey: "",
  dealStartedAt: 0,
  flyKey: "",
  flyStartedAt: 0,
  flyDone: false,
  flyTimer: 0,
  seenGameOverKey: "",
  lastRound: 1,
  error: "",
  toast: "",
  toastTimer: 0,
  lanUrls: [],
  conn: "idle", // idle | connecting | open | reconnecting | closed
  pendingRoom: "",
  flourish: null,
  flourishTimer: 0,
  bidRevealKey: "",
  bidRevealStartedAt: 0,
  scoreFloatKey: "",
  scoreFloatStartedAt: 0,
  makeToastKeys: new Set(),
  makeReady: false,
  lobbySeen: false,
  lobbySnapshot: null,
  codeBoxFocus: null,
  autoJoinLock: false,
  shakeCardId: "",
  shakeToken: 0,
  shakeTimer: 0,
  roundSplash: null,
  splashTimer: 0,
  trickCaptionKey: "",
  trickCaptionStartedAt: 0,
  trickCaptionTimer: 0,
  celebrateKey: "",
  confetti: null,
  confettiTimer: 0,
  lobbyNameDraft: null,
  editingBid: false,
  rotateDismissed: false,
  winBuzzKey: "",
  trickLogPeek: false,
  handCollapsed: false,
  openingDrawKey: "",
  openingDrawLanded: false,
  openingDrawSpinName: "",
  openingDrawTimer: 0,
  openingDrawHiddenKey: "",
};

const app = document.getElementById("app");

const SOUND_SRCS = {
  flip: ["/sounds/card-flip.ogg", "/sounds/card-flip.mp3"],
  click: ["/sounds/ui-click.ogg", "/sounds/ui-click.mp3"],
};
const soundBank = {
  flip: { buffer: null, start: 0, fallback: [], volume: 0.55 },
  click: { buffer: null, start: 0, fallback: [], volume: 0.22 },
};
let audioCtx = null;
let soundsLoading = false;

function getAudioCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) audioCtx = new AC();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function audibleStart(buffer, threshold = 0.012) {
  const ch = buffer.getChannelData(0);
  const minOff = Math.min(ch.length, Math.floor(buffer.sampleRate * 0.08));
  for (let i = 0; i < minOff; i++) {
    if (Math.abs(ch[i]) > threshold) return Math.max(0, i / buffer.sampleRate);
  }
  return 0;
}

async function decodeSound(urls) {
  const ctx = getAudioCtx();
  if (!ctx) return null;
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const raw = await res.arrayBuffer();
      const buffer = await ctx.decodeAudioData(raw.slice(0));
      return { buffer, start: audibleStart(buffer) };
    } catch {
      /* try next format */
    }
  }
  return null;
}

function makeFallbackAudio(urls) {
  const a = new Audio();
  const preferMp3 = a.canPlayType("audio/mpeg");
  a.src = preferMp3 ? (urls.find((u) => u.endsWith(".mp3")) || urls[0]) : urls[0];
  a.preload = "auto";
  return a;
}

function loadSounds() {
  if (soundsLoading) return;
  soundsLoading = true;
  getAudioCtx();
  Object.keys(SOUND_SRCS).forEach((key) => {
    decodeSound(SOUND_SRCS[key]).then((decoded) => {
      if (decoded) {
        soundBank[key].buffer = decoded.buffer;
        soundBank[key].start = decoded.start;
      }
    }).catch(() => {});
  });
}

function unlockAudio() {
  getAudioCtx();
  loadSounds();
}

function playSound(key) {
  try {
    if (state.muted) return;
    unlockAudio();
    const entry = soundBank[key];
    if (!entry) return;
    const ctx = audioCtx;
    if (ctx && entry.buffer) {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = entry.buffer;
      gain.gain.value = entry.volume;
      src.connect(gain).connect(ctx.destination);
      src.start(0, entry.start);
      return;
    }
    let a = entry.fallback.find((x) => x.paused || x.ended);
    if (!a) {
      if (entry.fallback.length >= 3) a = entry.fallback[0];
      else {
        a = makeFallbackAudio(SOUND_SRCS[key]);
        entry.fallback.push(a);
      }
    }
    a.volume = entry.volume;
    const skip = entry.start || 0;
    try { a.currentTime = skip; } catch { /* some browsers block until loaded */ }
    a.play().catch(() => {});
  } catch {
    /* never block the game */
  }
}

function playCardFlip() { playSound("click"); }
function playUiClick() { playSound("click"); }

function playDealFlutter(count) {
  const n = Math.max(1, Math.min(Number(count) || 1, 3));
  if (prefersReducedMotion()) {
    playUiClick();
    return;
  }
  for (let i = 0; i < n; i++) {
    setTimeout(() => playUiClick(), i * 90);
  }
}

function playTurnChime() { playUiClick(); }

function maybeAnnounceTurn(v) {
  if (!v || !v.inGame) return;
  const me = (v.players || []).find((p) => p.id === v.yourId);
  let key = "";
  if (v.phase === "bidding" && me && !me.hasBid) key = "bid:" + v.round;
  else if (v.phase === "playing" && v.isMyTurn) key = "play:" + v.round + ":" + (v.trickNumber || 0);
  if (!key || key === state.announcedTurnKey) return;
  state.announcedTurnKey = key;
  playTurnChime();
  haptic(22);
}

const FLOURISH_TEXT = {
  mermaid: "人魚出場！",
  pirate: "海盜出場！",
  skullKing: "海賊王出場！",
  kraken: "八爪魚出場！",
  whiteWhale: "白鯨出場！",
};

function playBeepSequence() { playUiClick(); }

function playFlourishSting() { playUiClick(); }

function playMakeChime() { playUiClick(); }

function playLobbyTick() { playUiClick(); }

function flourishKindForPlay(played) {
  if (!played?.card) return "";
  if (played.card.special === "tigress") return played.tigressAsPirate ? "pirate" : "";
  const kind = played.card.special;
  return FLOURISH_TEXT[kind] ? kind : "";
}

function maybeSpecialFlourish(played) {
  const kind = flourishKindForPlay(played);
  if (!kind) return;
  const text = FLOURISH_TEXT[kind];
  state.flourish = { text, kind, startedAt: performance.now() };
  playFlourishSting(kind);
  clearTimeout(state.flourishTimer);
  state.flourishTimer = setTimeout(() => {
    state.flourish = null;
    state.flourishTimer = 0;
    render();
  }, 1050);
}

function flourishBannerHTML() {
  if (!state.flourish) return "";
  const elapsed = performance.now() - (state.flourish.startedAt || 0);
  if (elapsed >= 1100) return "";
  return `<div class="flourish-overlay" role="status">
    <div class="flourish-banner" data-kind="${escapeHtml(state.flourish.kind)}">${escapeHtml(state.flourish.text)}</div>
  </div>`;
}

function maybeCelebrateMake(v) {
  if (!v || !v.inGame) return;
  const me = (v.players || []).find((p) => p.id === v.yourId);
  if (!me || !v.bidsRevealed || me.bid == null) {
    if (v.inGame) state.makeReady = true;
    return;
  }
  const key = `${v.round}:${me.id}`;
  const made = me.bid > 0 && me.tricksWon === me.bid && me.tricksWon <= me.bid;
  if (!state.makeReady) {
    if (made) state.makeToastKeys.add(key);
    state.makeReady = true;
    return;
  }
  if (!made || state.makeToastKeys.has(key)) return;
  if (v.phase === "bidding") return;
  state.makeToastKeys.add(key);
  showToast("預測正確！", { defer: true });
  playMakeChime();
  haptic(20);
}

function maybeLobbyToasts(v) {
  if (!v || v.inGame || v.phase !== "lobby") {
    if (v?.inGame) {
      state.lobbySeen = false;
      state.lobbySnapshot = null;
    }
    return;
  }
  const players = v.lobbyPlayers || [];
  const snap = players.map((p) => ({ id: p.id, name: p.name, ready: !!p.ready }));
  if (!state.lobbySeen || state.conn === "reconnecting" || state.conn === "connecting") {
    state.lobbySeen = true;
    state.lobbySnapshot = snap;
    return;
  }
  const prevMap = new Map((state.lobbySnapshot || []).map((p) => [p.id, p]));
  const nextMap = new Map(snap.map((p) => [p.id, p]));
  const me = v.yourId;
  let msg = "";
  for (const p of snap) {
    if (p.id === me) continue;
    const old = prevMap.get(p.id);
    if (!old) msg = `${p.name}已加入房間`;
    else if (!old.ready && p.ready) msg = `${p.name}已準備`;
    else if (old.ready && !p.ready) msg = `${p.name}取消準備`;
  }
  for (const old of state.lobbySnapshot || []) {
    if (old.id === me) continue;
    if (!nextMap.has(old.id)) msg = `${old.name}已離開`;
  }
  state.lobbySnapshot = snap;
  if (msg) {
    showToast(msg, { defer: true });
    playLobbyTick();
  }
}

function playerConnected(p, v) {
  if (!p) return true;
  if (p.isAI) return true;
  const list = v?.lobbyPlayers || [];
  const h = list.find((x) => x.id === p.id);
  if (!h) return true;
  return h.connected !== false;
}

function handStackHTML(count) {
  const n = Math.max(0, Math.min(Number(count) || 0, 5));
  if (!n) return "";
  const layers = Array.from({ length: n }, (_, i) => `<i style="--s:${i}"></i>`).join("");
  return `<span class="hand-stack" aria-hidden="true">${layers}</span>`;
}

function bidRevealAttr(v, visualIndex) {
  if (!v?.bidsRevealed) return { cls: "", style: "" };
  const key = String(v.round);
  const n = (v.players || []).length;
  const total = 70 * Math.max(0, n - 1) + 430;
  if (state.bidRevealKey !== key) {
    state.bidRevealKey = key;
    state.bidRevealStartedAt = performance.now();
  }
  const elapsed = performance.now() - state.bidRevealStartedAt;
  if (elapsed >= total) return { cls: "", style: "" };
  return {
    cls: " bid-reveal",
    style: `--reveal-i:${visualIndex};--reveal-base:${(-elapsed).toFixed(0)}ms`,
  };
}

function scoreFloaterHTML(v, playerId, visualIndex) {
  if (!v || (v.phase !== "roundResult" && v.phase !== "gameOver")) return "";
  const latest = (v.scores || [])[v.scores.length - 1];
  if (!latest) return "";
  const key = v.phase === "gameOver" ? `go:${v.round}` : `rr:${v.round}`;
  if (state.scoreFloatKey !== key) {
    state.scoreFloatKey = key;
    state.scoreFloatStartedAt = performance.now();
  }
  const elapsed = performance.now() - state.scoreFloatStartedAt;
  if (elapsed >= 1500) return "";
  const row = (latest.rows || []).find((r) => r.playerId === playerId);
  if (!row || row.roundTotal == null) return "";
  const cls = row.roundTotal < 0 ? "neg" : "pos";
  const label = row.roundTotal > 0 ? `+${row.roundTotal}` : String(row.roundTotal);
  const delay = (-elapsed + visualIndex * 60).toFixed(0);
  return `<div class="score-floater ${cls}" style="--float-base:${delay}ms">${escapeHtml(label)}</div>`;
}

function totalRounds(v) {
  const n = Number(v && v.roundsTotal);
  return Number.isFinite(n) && n > 0 ? n : 3;
}

function roundRailHTML(v) {
  if (!v || !v.round) return "";
  const total = totalRounds(v);
  const cur = Math.min(total, Math.max(1, v.round));
  const segs = Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const cls = n < cur ? "done" : n === cur ? "current" : "future";
    return `<span class="round-seg ${cls}"></span>`;
  }).join("");
  return `<div class="round-rail" aria-label="進度：第 ${cur}／${total} 局">${segs}</div>`;
}

function maybeAutoJoin(code) {
  const raw = normalizeJoinCode(code);
  if (raw.length !== ROOM_CODE_LENGTH) return false;
  if (state.autoJoinLock) return false;
  if (state.screen !== "home") return false;
  state.autoJoinLock = true;
  joinRoom(raw);
  setTimeout(() => { state.autoJoinLock = false; }, 1200);
  return true;
}

function codeBoxesHTML(prefill) {
  const code = normalizeJoinCode(prefill);
  const boxes = Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => {
    const ch = code[i] || "";
    return `<input class="code-box" type="text" inputmode="text" autocapitalize="characters" autocomplete="off" autocorrect="off" maxlength="1" name="sk-room-box-${i}" data-box="${i}" value="${escapeHtml(ch)}" aria-label="房號第 ${i + 1} 個字" spellcheck="false" readonly data-lpignore="true" data-1p-ignore="true" data-form-type="other">`;
  }).join("");
  return `
    <div class="field-label" id="code-boxes-label">房號</div>
    <input id="code-input" class="code-input-sr" maxlength="${ROOM_CODE_LENGTH}" name="sk-room-join-hidden" value="${escapeHtml(code)}" autocapitalize="characters" autocomplete="off" autocorrect="off" inputmode="text" enterkeyhint="go" spellcheck="false" tabindex="-1" readonly aria-hidden="true" data-lpignore="true" data-1p-ignore="true" data-form-type="other" />
    <div class="join-row">
      <div class="code-boxes" role="group" aria-labelledby="code-boxes-label">${boxes}</div>
      <button type="button" class="btn btn-ghost" data-act="paste-code">貼上</button>
      <button type="button" class="btn btn-ghost" data-act="join">加入</button>
    </div>`;
}

function bindCodeBoxes() {
  if (state.screen !== "home") return;
  const hidden = app.querySelector("#code-input");
  const boxes = [...app.querySelectorAll(".code-box")];
  if (!boxes.length) return;

  const readBoxes = () => normalizeJoinCode(boxes.map((b) => b.value || "").join(""));

  const unlockBox = (box) => {
    if (box && box.hasAttribute("readonly")) box.removeAttribute("readonly");
  };

  const sync = (code, { focusIndex, joinIfFull } = {}) => {
    const raw = normalizeJoinCode(code);
    state.joinCode = raw;
    boxes.forEach((b, i) => {
      if (b.value !== (raw[i] || "")) b.value = raw[i] || "";
    });
    if (hidden && hidden.value !== raw) hidden.value = raw;
    if (typeof focusIndex === "number" && boxes[focusIndex]) {
      unlockBox(boxes[focusIndex]);
      boxes[focusIndex].focus();
      boxes[focusIndex].select();
      state.codeBoxFocus = focusIndex;
    }
    if (joinIfFull) maybeAutoJoin(raw);
  };

  const sweepCodeBoxes = () => {
    const raw = readBoxes();
    boxes.forEach((b, i) => {
      const want = raw[i] || "";
      if (b.value !== want) b.value = want;
    });
    if (hidden && hidden.value !== raw) hidden.value = raw;
    if (state.joinCode !== raw) state.joinCode = raw;
  };

  boxes.forEach((box, i) => {
    box.addEventListener("pointerdown", () => unlockBox(box));
    box.addEventListener("input", () => {
      const typed = normalizeJoinCode(box.value);
      if (typed.length > 1) {
        const prefix = readBoxes().slice(0, i);
        sync(prefix + typed, { focusIndex: Math.min(ROOM_CODE_LENGTH - 1, (prefix + typed).length), joinIfFull: true });
        return;
      }
      const chars = boxes.map((b, j) => (j === i ? typed.slice(-1) : (b.value || "")));
      const raw = normalizeJoinCode(chars.join(""));
      box.value = typed.slice(-1);
      sync(raw, { focusIndex: typed ? Math.min(ROOM_CODE_LENGTH - 1, i + 1) : i, joinIfFull: true });
    });
    box.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !box.value && i > 0) {
        e.preventDefault();
        boxes[i - 1].value = "";
        sync(readBoxes(), { focusIndex: i - 1 });
      } else if (e.key === "Enter") {
        e.preventDefault();
        joinRoom();
      } else if (e.key === "ArrowLeft" && i > 0) {
        e.preventDefault();
        unlockBox(boxes[i - 1]);
        boxes[i - 1].focus();
        boxes[i - 1].select();
        state.codeBoxFocus = i - 1;
      } else if (e.key === "ArrowRight" && i < ROOM_CODE_LENGTH - 1) {
        e.preventDefault();
        unlockBox(boxes[i + 1]);
        boxes[i + 1].focus();
        boxes[i + 1].select();
        state.codeBoxFocus = i + 1;
      }
    });
    box.addEventListener("paste", (e) => {
      const raw = e.clipboardData?.getData("text") || "";
      if (!raw) return;
      e.preventDefault();
      const extracted = extractJoinCode(raw);
      const prefix = extracted.length === ROOM_CODE_LENGTH ? "" : readBoxes().slice(0, i);
      const next = normalizeJoinCode(prefix + (extracted || raw));
      sync(next, { focusIndex: Math.min(ROOM_CODE_LENGTH - 1, Math.max(0, next.length - 1)), joinIfFull: true });
    });
    box.addEventListener("focus", () => {
      unlockBox(box);
      state.codeBoxFocus = i;
    });
    box.addEventListener("change", sweepCodeBoxes);
    box.addEventListener("animationstart", (e) => {
      if (/autofill|onAutoFillStart/i.test(e.animationName || "")) sweepCodeBoxes();
    });
  });

  if (hidden) {
    hidden.addEventListener("input", () => {
      sync(hidden.value, { focusIndex: Math.min(ROOM_CODE_LENGTH - 1, normalizeJoinCode(hidden.value).length), joinIfFull: true });
    });
    hidden.addEventListener("change", sweepCodeBoxes);
  }

  sweepCodeBoxes();
  [0, 50, 200, 600, 1200].forEach((ms) => setTimeout(sweepCodeBoxes, ms));
}

function haptic(ms = 12) {
  try { navigator.vibrate?.(ms); } catch { /* not supported */ }
}

function connChipHTML() {
  const map = {
    open: ["ok", "已連線"],
    reconnecting: ["wait", "正在重連"],
    connecting: ["wait", "正在連線"],
    closed: ["down", "已斷線"],
    idle: ["wait", "正在連線"],
  };
  const [cls, label] = map[state.conn] || ["wait", "正在連線"];
  return "<span class=\"conn-chip " + cls + "\" role=\"status\">" + label + "</span>";
}

function muteToggleHTML() {
  const muted = !!state.muted;
  const label = muted ? "開聲" : "靜音";
  const icon = muted
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3zm10.5 3c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A6.9 6.9 0 0 0 19 12c0-3.83-2.62-7.04-6.2-7.93v2.06c2.89.86 5 3.54 5 6.87zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.9 8.9 0 0 0 3.69-1.81L19.73 21 21 19.73 4.27 3z"/></svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>`;
  return `<button type="button" class="mute-btn" data-act="toggle-mute" aria-label="${label}" aria-pressed="${muted ? "true" : "false"}" title="${label}">${icon}</button>`;
}

function toggleMute() {
  state.muted = !state.muted;
  try { localStorage.setItem(MUTE_KEY, state.muted ? "1" : "0"); } catch { /* ignore */ }
  if (!state.muted) playUiClick();
  haptic(10);
  render();
}

async function shareRoom() {
  const code = state.code || state.view?.code || "";
  if (!code) return;
  const url = shareUrl(code);
  const text = `一起來玩海賊王！房號 ${code}\n${url}`;
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "海賊王", text, url });
    } catch (err) {
      const msg = String(err?.name || "") + " " + String(err?.message || "");
      const cancelled = /AbortError|cancel|abort/i.test(msg);
      if (!cancelled) copyText(url);
    }
    return;
  }
  copyText(url);
}

const LIVE_SHARE_URL = "https://onepieceking.up.railway.app";

function prefersReducedMotion() {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

function uniqueFirstPlace(v) {
  const players = [...(v?.players || [])];
  if (!players.length) return null;
  const top = Math.max(...players.map((p) => p.score));
  const tied = players.filter((p) => p.score === top);
  return tied.length === 1 ? tied[0] : null;
}

function rankingsForShare(v) {
  const players = [...(v?.players || [])].sort((a, b) => b.score - a.score || 0);
  let lastScore = null;
  let lastPlace = 0;
  let seen = 0;
  return players.map((p) => {
    seen += 1;
    if (lastScore === null || p.score !== lastScore) {
      lastPlace = seen;
      lastScore = p.score;
    }
    const mine = p.id === v.yourId ? "（你）" : "";
    return `${lastPlace}. ${p.name}${mine} ${p.score} 分`;
  });
}

function resultsShareText(v) {
  const lines = rankingsForShare(v);
  const winner = uniqueFirstPlace(v);
  const headline = winner
    ? `${winner.name}${winner.id === v.yourId ? "（你）" : ""}勝出！`
    : "本場賽和。";
  return `海賊王戰績\n${headline}\n${lines.join("\n")}\n一起來玩：${LIVE_SHARE_URL}`;
}

async function shareResults() {
  const v = state.view;
  if (!v) return;
  const text = resultsShareText(v);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "海賊王戰績", text, url: LIVE_SHARE_URL });
    } catch (err) {
      const msg = String(err?.name || "") + " " + String(err?.message || "");
      const cancelled = /AbortError|cancel|abort/i.test(msg);
      if (!cancelled) copyText(text);
    }
    return;
  }
  copyText(text);
}

function maybeRoundSplash(msg, { prevRound, prevPhase, prevInGame } = {}) {
  if (!msg?.inGame || msg.phase !== "bidding") return;
  if (!prevPhase) return;
  const entered = prevPhase === "lobby" || prevPhase === "roundResult" || prevPhase === "gameOver" || (prevRound != null && prevRound !== msg.round);
  if (!entered) return;
  const round = msg.round || 1;
  const text = round === 1 ? "遊戲開始！第 1 局" : `第 ${round} 局開始`;
  state.roundSplash = { text, startedAt: performance.now() };
  clearTimeout(state.splashTimer);
  const ms = prefersReducedMotion() ? 500 : 1150;
  state.splashTimer = setTimeout(() => {
    state.roundSplash = null;
    state.splashTimer = 0;
    render();
  }, ms);
}

function roundSplashHTML() {
  if (!state.roundSplash) return "";
  return `<div class="round-splash" role="status">${escapeHtml(state.roundSplash.text)}</div>`;
}

function maybeCelebrateWin(v) {
  if (!v || v.phase !== "gameOver") return;
  const key = `win:${v.round}:${(v.players || []).map((p) => p.score).join(",")}`;
  if (state.celebrateKey === key) return;
  state.celebrateKey = key;
  const winner = uniqueFirstPlace(v);
  if (!winner || winner.id !== v.yourId || prefersReducedMotion()) {
    state.confetti = null;
    return;
  }
  state.confetti = { startedAt: performance.now() };
  playBeepSequence([523, 659, 784, 1046], { type: "triangle", peak: 0.06, attack: 0.02, decay: 0.28, step: 0.1 });
  haptic(28);
  clearTimeout(state.confettiTimer);
  state.confettiTimer = setTimeout(() => {
    state.confetti = null;
    state.confettiTimer = 0;
    render();
  }, 2200);
}

function confettiHTML() {
  if (!state.confetti) return "";
  const colors = ["#edbf59", "#fae094", "#f5e8c7", "#7dff9a", "#8ec8ff", "#ffd0a0"];
  const bits = Array.from({ length: 20 }, (_, i) => {
    const x = 6 + ((i * 4.7) % 88);
    const delay = (i % 8) * 0.04;
    const dur = 1.35 + (i % 5) * 0.12;
    const c = colors[i % colors.length];
    const rot = (i * 47) % 360;
    const dx = ((i % 2 === 0 ? 1 : -1) * (8 + (i * 5) % 18));
    return `<i style="--x:${x}%;--d:${delay}s;--t:${dur}s;--c:${c};--r:${rot}deg;--dx:${dx}px"></i>`;
  }).join("");
  return `<div class="confetti-burst" aria-hidden="true">${bits}</div>`;
}

function shakeIllegalCard(id) {
  if (!id) return;
  state.shakeCardId = id;
  state.shakeToken = (state.shakeToken || 0) + 1;
  clearTimeout(state.shakeTimer);
  state.shakeTimer = setTimeout(() => {
    if (state.shakeCardId === id) state.shakeCardId = "";
    state.shakeTimer = 0;
  }, 420);
}

function sheetHandleHTML() {
  return `<div class="sheet-handle" aria-hidden="true"></div>`;
}

function dismissSheet(act) {
  if (act === "close-inspect") state.inspect = null;
  else if (act === "close-score-peek") state.scorePeek = false;
  else if (act === "close-prev-trick") state.prevTrickPeek = false;
  else if (act === "close-show-code") state.showRoomCode = false;
  else if (act === "cancel-leave") state.leaveConfirm = false;
  else if (act === "close-trick-log") state.trickLogPeek = false;
  else return;
  render();
}

let suppressSheetClickUntil = 0;
let suppressPlayClickUntil = 0;

/** Design reference for in-match proportions: iPhone 16 Pro Max CSS viewport. */
export const MATCH_DESIGN_WIDTH = 430;
export const MATCH_DESIGN_HEIGHT = 860;
export const MATCH_SCALE_MIN = 0.72;

/** Proportional match UI scale vs the Pro Max reference (never upscale). */
export function computeMatchScale(width, height) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0) return 1;
  const raw = Math.min(w / MATCH_DESIGN_WIDTH, h / MATCH_DESIGN_HEIGHT, 1);
  return Math.max(MATCH_SCALE_MIN, raw);
}

function syncViewportFrame() {
  const vv = window.visualViewport;
  const h = Math.round(vv?.height || window.innerHeight);
  const w = Math.round(vv?.width || window.innerWidth);
  const root = document.documentElement;
  root.style.setProperty("--vvh", `${h}px`);
  root.style.setProperty("--vvw", `${w}px`);
  const matchScale = computeMatchScale(w, h);
  root.style.setProperty("--match-scale", String(matchScale));
  const inset = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0))) : 0;
  root.style.setProperty("--kb", inset + "px");
  const el = document.activeElement;
  if (inset > 40 && el && (el.id === "name-input" || el.id === "lobby-name-input" || el.id === "code-input" || el.classList?.contains("code-box"))) {
    try { el.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch { /* ignore */ }
  }
}

function syncKeyboardInset() { syncViewportFrame(); }

function bindKeyboardInset() {
  if (bindKeyboardInset.done) return;
  bindKeyboardInset.done = true;
  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener("resize", syncViewportFrame);
    vv.addEventListener("scroll", syncViewportFrame);
  }
  window.addEventListener("resize", syncViewportFrame);
  window.addEventListener("orientationchange", () => setTimeout(syncViewportFrame, 80));
  window.addEventListener("focusin", syncViewportFrame);
  window.addEventListener("focusout", () => setTimeout(syncViewportFrame, 50));
  syncViewportFrame();
}

function confirmSelectedPlay() {
  const view = state.view;
  if (!state.selectedCardId || !view) return false;
  if (openingDrawActive(view)) return false;
  const card = (view.myHand || []).find((c) => c.id === state.selectedCardId);
  if (!card) return false;
  if (card.special === "tigress") {
    render();
    return true;
  }
  const id = state.selectedCardId;
  state.selectedCardId = null;
  state.inspect = null;
  haptic(18);
  send({ type: "play", cardId: id });
  return true;
}

function bindCardDrag() {
  if (state.screen !== "play") return;
  const table = app.querySelector(".table-felt, .circle-table");
  app.querySelectorAll(".hand .sk-wrap.playable .sk-play").forEach((btn) => {
    btn.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const wrap = btn.closest(".sk-wrap");
      const id = btn.dataset.id || wrap?.querySelector("[data-id]")?.dataset.id;
      if (!id) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let ghost = null;
      const pointerId = e.pointerId;
      const overTable = (x, y) => {
        if (!table) return false;
        const r = table.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        table?.classList.remove("drop-ready", "drag-target");
        document.body.classList.remove("dragging-card");
        ghost?.remove();
      };
      const onMove = (ev) => {
        if (ev.pointerId !== pointerId) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!dragging) {
          if (Math.hypot(dx, dy) < 16) return;
          if (Math.abs(dx) > Math.abs(dy) + 8) {
            cleanup();
            return;
          }
          dragging = true;
          state.longPressFired = true;
          const cardEl = wrap.querySelector(".sk-card");
          ghost = (cardEl || wrap).cloneNode(true);
          ghost.classList.add("drag-ghost");
          ghost.style.left = ev.clientX + "px";
          ghost.style.top = ev.clientY + "px";
          document.body.appendChild(ghost);
          document.body.classList.add("dragging-card");
          table?.classList.add("drag-target");
          haptic(8);
          ev.preventDefault();
        }
        if (ghost) {
          ghost.style.left = ev.clientX + "px";
          ghost.style.top = ev.clientY + "px";
        }
        table?.classList.toggle("drop-ready", overTable(ev.clientX, ev.clientY));
      };
      const onUp = (ev) => {
        if (ev.pointerId !== pointerId) return;
        const dropped = dragging && overTable(ev.clientX, ev.clientY);
        cleanup();
        if (!dragging) return;
        suppressPlayClickUntil = performance.now() + 450;
        if (!dropped) return;
        const view = state.view;
        const legal = new Set(view?.legalCardIds || []);
        if (view?.phase === "playing" && view?.isMyTurn && legal.has(id)) {
          state.selectedCardId = id;
          state.inspect = null;
          playCardFlip();
          confirmSelectedPlay();
        }
      };
      window.addEventListener("pointermove", onMove, { passive: false });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  });
}


function bindSheetSwipe() {
  app.querySelectorAll("[data-sheet-dismiss]").forEach((sheet) => {
    const act = sheet.dataset.sheetDismiss;
    if (!act) return;
    let startY = 0;
    let startX = 0;
    let dragging = false;
    let armed = false;
    let dy = 0;
    const overlay = sheet.closest(".overlay");
    const resetPos = (animate) => {
      sheet.style.transition = animate ? "transform 0.22s ease" : "";
      sheet.style.transform = "";
      if (overlay) overlay.style.background = "";
      sheet.classList.remove("sheet-dragging");
    };
    const onDown = (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target.closest("button, input, a, textarea, select, .score-wrap, .legend-list, .prev-plays, .inspect-card, .name-edit-row")) {
        if (!e.target.closest(".sheet-handle")) return;
      }
      if (sheet.scrollTop > 0 && !e.target.closest(".sheet-handle")) return;
      startY = e.clientY;
      startX = e.clientX;
      dragging = true;
      armed = false;
      dy = 0;
      try { sheet.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
      if (!dragging) return;
      const y = e.clientY - startY;
      const x = e.clientX - startX;
      if (!armed) {
        if (Math.abs(x) > 10 && Math.abs(x) > y) {
          dragging = false;
          resetPos(false);
          return;
        }
        if (y > 8) {
          armed = true;
          sheet.classList.add("sheet-dragging");
        } else if (y < -8) {
          dragging = false;
          return;
        } else {
          return;
        }
      }
      dy = Math.max(0, y);
      sheet.style.transition = "none";
      sheet.style.transform = `translateY(${dy}px)`;
      if (overlay) overlay.style.background = `rgba(0,0,0,${(0.62 * (1 - Math.min(dy / 420, 0.75))).toFixed(3)})`;
      if (e.cancelable) e.preventDefault();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      const close = dy > 96;
      if (close) {
        suppressSheetClickUntil = performance.now() + 400;
        resetPos(false);
        dismissSheet(act);
        return;
      }
      if (armed) suppressSheetClickUntil = performance.now() + 350;
      resetPos(true);
    };
    sheet.addEventListener("pointerdown", onDown);
    sheet.addEventListener("pointermove", onMove, { passive: false });
    sheet.addEventListener("pointerup", onUp);
    sheet.addEventListener("pointercancel", onUp);
  });
}


function openingDrawKey(v) {
  if (!v) return "";
  return `${v.code || ""}:${v.round}:${v.openingLeaderIndex}`;
}

function openingDrawActive(v) {
  return !!(v && v.openingLead && state.openingDrawHiddenKey !== openingDrawKey(v));
}

function maybeStartOpeningDraw(v) {
  if (!v?.openingLead) return;
  const key = openingDrawKey(v);
  if (state.openingDrawKey === key) return;
  if (state.openingDrawTimer) clearTimeout(state.openingDrawTimer);
  state.openingDrawKey = key;
  state.openingDrawLanded = false;
  state.openingDrawSpinName = v.openingLeaderName || "";
  const names = (v.players || []).map((p) => p.name).filter(Boolean);
  const winner = v.openingLeaderName || names[v.openingLeaderIndex] || names[0] || "";
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (reduced || names.length < 2) {
    state.openingDrawLanded = true;
    state.openingDrawSpinName = winner;
    state.openingDrawTimer = setTimeout(() => {
      if (state.openingDrawKey !== key) return;
      state.openingDrawHiddenKey = key;
      state.openingDrawTimer = 0;
      render();
    }, 400);
    return;
  }
  let tick = 0;
  const interval = 85;
  const ticks = 7; // ~595ms of cycling, then 420ms landed (~1015ms total)
  const step = () => {
    if (state.openingDrawKey !== key) return;
    tick++;
    if (tick >= ticks) {
      state.openingDrawLanded = true;
      state.openingDrawSpinName = winner;
      render();
      state.openingDrawTimer = setTimeout(() => {
        if (state.openingDrawKey !== key) return;
        state.openingDrawHiddenKey = key;
        state.openingDrawTimer = 0;
        render();
      }, 420);
      return;
    }
    state.openingDrawSpinName = names[(tick - 1) % names.length];
    render();
    state.openingDrawTimer = setTimeout(step, interval);
  };
  state.openingDrawTimer = setTimeout(step, interval);
}

function openingDrawHTML(v) {
  maybeStartOpeningDraw(v);
  if (!v?.openingLead) return "";
  const key = openingDrawKey(v);
  if (state.openingDrawKey !== key || state.openingDrawHiddenKey === key) return "";
  const name = escapeHtml(state.openingDrawLanded ? (v.openingLeaderName || state.openingDrawSpinName) : (state.openingDrawSpinName || "…"));
  const main = state.openingDrawLanded
    ? `本場由<span class="opening-draw-name">${name}</span>先出`
    : `<span class="opening-draw-name">${name}</span>`;
  return `<div class="opening-draw-overlay" role="status" aria-live="polite">
    <div class="opening-draw-card">
      <div class="opening-draw-kicker">決定先出者</div>
      <div class="opening-draw-main">${main}</div>
    </div>
  </div>`;
}

function playWaitHTML(v) {
  if (!v || (v.phase !== "playing" && v.phase !== "choosingTigress")) return "";
  const players = v.players || [];
  const played = new Set((v.trick || []).map((p) => p.playerIndex));
  const waiting = players.filter((_, i) => !played.has(i));
  if (!waiting.length) return "";
  const names = waiting.map((p) => escapeHtml(p.name) + (p.id === v.yourId ? "（你）" : "")).join("、");
  return `<div class="play-wait" aria-live="polite">尚待：${names}</div>`;
}

function lastTrickCueHTML(v) {
  if (!v) return "";
  if (v.phase !== "playing" && v.phase !== "choosingTigress") return "";
  const total = v.tricksTotal || v.cardsDealt;
  if (!total || v.trickNumber !== total) return "";
  return `<div class="last-trick-cue" role="status">最後一回合</div>`;
}

function seatRadii(n) {
  if (n <= 2) return { rx: 0, ry: 36 };
  if (n === 3) return { rx: 36, ry: 37 };
  if (n === 4) return { rx: 36, ry: 38 };
  if (n === 5) return { rx: 34, ry: 36 };
  return { rx: 40, ry: 39 };
}

function seatPlace(angleDeg) {
  const a = ((angleDeg % 360) + 360) % 360;
  if (a >= 67.5 && a < 112.5) return "bottom";
  if (a >= 112.5 && a < 157.5) return "bottom-left";
  if (a >= 157.5 && a < 202.5) return "left";
  if (a >= 202.5 && a < 247.5) return "top-left";
  if (a >= 247.5 && a < 292.5) return "top";
  if (a >= 292.5 && a < 337.5) return "top-right";
  if (a >= 337.5 || a < 22.5) return "right";
  return "bottom-right";
}

function ledSuitActive(v) {
  if (!v || !v.ledSuit || !SUIT_INFO[v.ledSuit]) return "";
  if (v.phase === "trickResult" && v.lastTrickDestroyed) return "";
  if ((v.phase === "playing" || v.phase === "choosingTigress") && v.currentTrickLead?.destroyed) return "";
  if (v.phase === "playing" || v.phase === "choosingTigress" || v.phase === "trickResult") return v.ledSuit;
  return "";
}

function followSuitHintHTML(v) {
  if (!v || v.phase === "trickResult") return "";
  const suit = ledSuitActive(v);
  if (!suit) return "";
  const labels = {
    black: "本回合須跟黑色（骷髏旗）",
    yellow: "本回合須跟黃色",
    green: "本回合須跟綠色（鸚鵡）",
    purple: "本回合須跟紫色",
  };
  const text = labels[suit] || `本回合須跟${suitLabel(suit)}`;
  return `<div class="follow-suit-hint suit-${suit}" role="status">${suitPip(suit)}<span>${escapeHtml(text)}</span></div>`;
}

function midTrickCueHTML(v) {
  if (!v) return "";
  const mid = (v.phase === "playing" || v.phase === "choosingTigress") && (v.trick || []).length;
  if (!mid) return "";
  const lead = v.currentTrickLead;
  if (lead?.destroyed) return `<div class="table-status-chip void-soon" role="status">本回合即將作廢</div>`;
  if (lead && lead.leading === false) return `<div class="table-status-chip dim" role="status">尚未有人領先</div>`;
  if (lead && (lead.playerName || lead.cardLabel)) {
    const who = escapeHtml(lead.playerName || "");
    const card = escapeHtml(lead.cardLabel || "");
    const label = who && card ? `${who} · ${card}` : (who || card);
    return `<div class="table-status-chip" role="status">目前最大：${label}</div>`;
  }
  return "";
}

function yourTurnHintHTML(v) {
  if (!v || v.phase !== "playing" || !v.isMyTurn) return "";
  if (v.openingLead && state.openingDrawHiddenKey !== openingDrawKey(v)) return "";
  return `<div class="your-turn-hint" role="status">現輪到你出牌</div>`;
}

function tableCuesRowHTML(v) {
  const last = lastTrickCueHTML(v);
  const mid = midTrickCueHTML(v);
  if (!last && !mid) return "";
  return `<div class="table-cues-row">${last}${mid}</div>`;
}

function submitLobbyName() {
  const v = state.view;
  if (!v || v.phase !== "lobby") return;
  const current = (v.lobbyPlayers || []).find((p) => p.id === v.yourId)?.name || state.name || "";
  const next = String(state.lobbyNameDraft ?? state.name ?? "").replace(/\s+/g, " ").trim().slice(0, 12);
  const name = next || current || "你";
  if (name === current) {
    state.lobbyNameDraft = name;
    return;
  }
  state.name = name;
  state.lobbyNameDraft = name;
  try { localStorage.setItem(NAME_KEY, name); } catch { /* ignore */ }
  send({ type: "setName", name });
  render();
}

let wakeLockSentinel = null;

async function requestWakeLock() {
  try {
    if (!navigator.wakeLock?.request) return;
    if (document.visibilityState !== "visible") return;
    if (state.screen !== "lobby" && state.screen !== "play") return;
    if (wakeLockSentinel) return;
    const lock = await navigator.wakeLock.request("screen");
    wakeLockSentinel = lock;
    lock.addEventListener("release", () => {
      if (wakeLockSentinel === lock) wakeLockSentinel = null;
    });
  } catch {
    wakeLockSentinel = null;
  }
}

async function releaseWakeLock() {
  const lock = wakeLockSentinel;
  wakeLockSentinel = null;
  if (!lock) return;
  try { await lock.release(); } catch { /* ignore */ }
}

function syncWakeLock() {
  if (state.screen === "lobby" || state.screen === "play") requestWakeLock();
  else releaseWakeLock();
}

const SUIT_ORDER = { yellow: 0, green: 1, purple: 2, black: 3 };
const SPECIAL_ORDER = { escape: 0, tigress: 1, mermaid: 2, pirate: 3, skullKing: 4, kraken: 5, whiteWhale: 6 };

function sortHand(cards) {
  return cards.slice().sort((a, b) => {
    const as = a.special ? 1 : 0;
    const bs = b.special ? 1 : 0;
    if (as !== bs) return as - bs;
    if (a.special) return (SPECIAL_ORDER[a.special] ?? 9) - (SPECIAL_ORDER[b.special] ?? 9);
    const su = (SUIT_ORDER[a.suit] ?? 9) - (SUIT_ORDER[b.suit] ?? 9);
    if (su) return su;
    return (b.rank || 0) - (a.rank || 0);
  });
}

function suitPip(suit) {
  if (!suit || !SUIT_INFO[suit]) return "";
  return `<span class="suit-pip suit-${suit}" title="${escapeHtml(suitLabel(suit))}" aria-hidden="true"></span>`;
}

function pathCode() {
  const m = location.pathname.match(/^\/r\/([A-Za-z0-9]+)/i);
  return m ? normalizeJoinCode(m[1]) : "";
}

function shareUrl(code) {
  return `${location.origin}/r/${code}`;
}

const AVATAR_PALETTE = [
  ["#1e6f8b", "#f3fbff"],
  ["#8b3d1f", "#fff4ee"],
  ["#2f6b32", "#eef8e8"],
  ["#5b3d8b", "#f4eefe"],
  ["#8b1f4a", "#fff0f5"],
  ["#1f5b8b", "#e9f3ff"],
  ["#8b6b1f", "#fff8e6"],
  ["#1f8b6b", "#e6faf3"],
];

function avatarStyle(colorIndex) {
  const n = AVATAR_PALETTE.length;
  let i = Number(colorIndex);
  if (!Number.isFinite(i)) i = 0;
  i = ((i % n) + n) % n;
  const pair = AVATAR_PALETTE[i];
  return `--av-bg:${pair[0]};--av-fg:${pair[1]}`;
}

function phoneLandscape() {
  const ua = navigator.userAgent || "";
  const coarse = window.matchMedia?.("(pointer: coarse)")?.matches || (navigator.maxTouchPoints > 0 && /Mobi|Android|iPhone|iPad|iPod/i.test(ua));
  const land = window.matchMedia?.("(orientation: landscape)")?.matches;
  const short = Math.min(window.innerHeight, window.visualViewport?.height || window.innerHeight) <= 520;
  return !!(coarse && land && short);
}

function rotateHintHTML() {
  if (state.rotateDismissed || !phoneLandscape()) return "";
  return `<div class="rotate-hint" role="status"><span>豎轉部電話會更好玩</span><button type="button" class="btn-text" data-act="dismiss-rotate">關閉</button></div>`;
}

function bidTotalChipHTML(v) {
  if (!v?.bidsRevealed) return "";
  if (v.phase === "roundResult" || v.phase === "gameOver" || v.phase === "lobby" || v.phase === "bidding") return "";
  const bids = (v.players || []).map((p) => p.bid);
  if (bids.some((b) => b == null)) return "";
  const sum = bids.reduce((a, b) => a + b, 0);
  const total = v.tricksTotal || v.cardsDealt;
  const diff = sum - total;
  let tone = "exact";
  let cue = "剛好";
  if (diff > 0) { tone = "over"; cue = `多 ${diff} 回合`; }
  else if (diff < 0) { tone = "under"; cue = `少 ${-diff} 回合`; }
  return `<div class="bid-total-chip ${tone}" role="status">合共叫 ${sum}／${total} 回合 · ${cue}</div>`;
}

function maybeWinBuzz(v) {
  if (!v || v.phase !== "trickResult" || v.lastTrickDestroyed) return;
  const idx = (v.players || []).findIndex((p) => p.id === v.yourId);
  if (idx < 0 || idx !== v.lastWinnerIndex) return;
  const key = `${v.round}:${v.trickNumber}:${idx}`;
  if (state.winBuzzKey === key) return;
  state.winBuzzKey = key;
  haptic(26);
  playBeepSequence([523.25, 659.25, 783.99], { type: "triangle", peak: 0.06, attack: 0.012, decay: 0.2, step: 0.07 });
}

function trickLogButtonHTML(v) {
  const log = v?.roundTrickLog || [];
  if (!log.length) return "";
  if (v.phase === "roundResult" || v.phase === "gameOver") return "";
  const label = log.length === 1 ? "呢局 1 回合" : `呢局各回合（${log.length}）`;
  return `<button type="button" class="btn btn-ghost prev-trick-btn" data-act="trick-log">${label}</button>`;
}

function trickLogSheetHTML(v) {
  if (!state.trickLogPeek || !v) return "";
  const log = v.roundTrickLog || [];
  if (!log.length) return "";
  const blocks = log.map((t) => {
    const winnerName = (t.cards || []).find((c) => c.playerIndex === t.winnerIndex)?.playerName || "有人";
    const winner = t.destroyed ? "本回合作廢" : `${winnerName}獲勝`;
    const plays = (t.cards || []).map((played) => {
      const mine = v.players?.[played.playerIndex]?.id === v.yourId;
      const won = !t.destroyed && played.playerIndex === t.winnerIndex;
      return `<div class="prev-play${won ? " won" : ""}">
        <div class="prev-who">${escapeHtml(played.playerName || "")}${mine ? "（你）" : ""}${won ? " · 贏" : ""}</div>
        <div class="prev-card">${cardFaceHTML(played.card, { tigressAsPirate: played.tigressAsPirate, compact: true })}</div>
      </div>`;
    }).join("");
    return `<section class="trick-log-item">
      <h3>第 ${t.trickNumber} 回合 · ${escapeHtml(winner)}</h3>
      <p>${escapeHtml(t.explanation || "")}</p>
      <div class="prev-plays">${plays}</div>
    </section>`;
  }).join("");
  return `<div class="overlay center" data-act="close-trick-log">
    <div class="sheet inspect-sheet" data-stop="1" data-sheet-dismiss="close-trick-log">
      ${sheetHandleHTML()}
      <h2>本局已完成的回合</h2>
      <div class="trick-log-list">${blocks}</div>
      <button class="btn btn-sheet" data-act="close-trick-log">返去牌桌</button>
    </div>
  </div>`;
}


function wsUrl() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws`;
}

function setToken(token, code) {
  state.token = token || "";
  state.code = code || state.code;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  if (code) localStorage.setItem(ROOM_KEY, code);
}

function pushLikeBurst(name) {
  const id = `like-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  state.likeBursts = [...(state.likeBursts || []), { id, name: name || "玩家", at: Date.now() }];
  render();
  setTimeout(() => {
    state.likeBursts = (state.likeBursts || []).filter((x) => x.id !== id);
    render();
  }, 3000);
}

function pushLocalLike(name) {
  pushLikeBurst(name);
}

function likeOverlayHTML() {
  const bursts = state.likeBursts || [];
  if (!bursts.length) return "";
  return `<div class="like-layer" aria-live="polite">${bursts.map((b) =>
    `<div class="like-burst" data-id="${escapeHtml(b.id)}"><span class="like-heart" aria-hidden="true">讚</span><span class="like-name">${escapeHtml(b.name)}</span></div>`
  ).join("")}</div>`;
}

function likeButtonHTML(v) {
  if (!v?.inGame) return "";
  if (v.phase === "gameOver" || v.phase === "lobby") return "";
  return `<button type="button" class="like-fab" data-act="send-like" aria-label="讚">讚</button>`;
}

function showToast(msg, { defer = false } = {}) {
  state.toast = msg;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    state.toast = "";
    render();
  }, 1800);
  if (!defer) render();
}

function setError(msg) {
  state.error = msg || "";
  render();
}

function send(payload) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    setError("尚未連上伺服器，請稍候再試。");
    return false;
  }
  state.ws.send(JSON.stringify(payload));
  return true;
}

function goHome({ clearToken = false } = {}) {
  state.screen = "home";
  state.view = null;
  state.error = "";
  state.pendingRoom = "";
  state.pendingInviteName = "";
  state.selectedCardId = null;
  state.inspect = null;
  state.scorePeek = false;
  state.prevTrickPeek = false;
  state.leaveConfirm = false;
  state.showRoomCode = false;
  state.flourish = null;
  clearTimeout(state.flourishTimer);
  state.lobbySeen = false;
  state.lobbySnapshot = null;
  state.makeReady = false;
  state.autoJoinLock = false;
  state.shakeCardId = "";
  clearTimeout(state.shakeTimer);
  state.roundSplash = null;
  clearTimeout(state.splashTimer);
  state.dealingKey = "";
  clearTimeout(state.dealTimer);
  state.trickCaptionKey = "";
  clearTimeout(state.trickCaptionTimer);
  state.confetti = null;
  clearTimeout(state.confettiTimer);
  state.lobbyNameDraft = null;
  resetTrickAnim();
  releaseWakeLock();
  if (clearToken) {
    setToken("", "");
    localStorage.removeItem(ROOM_KEY);
    state.playerId = "";
  }
  if (location.pathname !== "/") history.pushState({}, "", "/");
  render();
}

function enterRoomPath(code) {
  const path = `/r/${code}`;
  if (location.pathname !== path) history.pushState({ code }, "", path);
}

let retryAt = 0;
let retryTimer = 0;
let retryDelay = 600;

function connect({ onOpen } = {}) {
  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
    if (state.ws.readyState === WebSocket.OPEN && onOpen) onOpen();
    else if (onOpen) state._onOpen = onOpen;
    return;
  }
  state.conn = state.token && (state.code || pathCode()) ? "reconnecting" : "connecting";
  render();
  const ws = new WebSocket(wsUrl());
  state.ws = ws;
  ws.addEventListener("open", () => {
    const wasReconnect = state.conn === "reconnecting";
    retryDelay = 600;
    state.conn = "open";
    state.error = "";
    const cb = onOpen || state._onOpen;
    state._onOpen = null;
    if (state.accountToken && (!cb || true)) {
      try { ws.send(JSON.stringify({ type: "auth", token: state.accountToken })); } catch { /* ignore */ }
    }
    if (cb) cb();
    if (wasReconnect && state.screen !== "home") {
      showToast("已重新連線，牌局繼續", { defer: true });
      haptic(16);
    }
    render();
  });
  ws.addEventListener("message", (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    onMessage(msg);
  });
  ws.addEventListener("close", () => {
    if (state.ws === ws) {
      state.ws = null;
      state.conn = state.screen === "home" ? "closed" : "reconnecting";
      state.lobbySeen = false;
      render();
      scheduleReconnect();
    }
  });
  ws.addEventListener("error", () => {
    // close handler will retry
  });
}

function scheduleReconnect() {
  if (state.screen === "home") {
    if (!state.accountToken) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      connect({
        onOpen() {
          if (state.accountToken) send({ type: "auth", token: state.accountToken });
        },
      });
    }, retryDelay);
    retryDelay = Math.min(5000, retryDelay * 1.6);
    return;
  }
  if (!state.token && !state.pendingRoom && !state.accountToken) return;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    connect({
      onOpen() {
        if (state.accountToken) send({ type: "auth", token: state.accountToken });
        if (state.token) send({ type: "reconnect", token: state.token });
      },
    });
  }, retryDelay);
  retryDelay = Math.min(5000, retryDelay * 1.6);
}

function onMessage(msg) {
  if (msg.type === "error") {
    if (/此名稱已被使用|呢個名已經有人用咗/.test(msg.message || "")) {
      const cur = (state.view?.lobbyPlayers || []).find((p) => p.id === state.view?.yourId)?.name;
      if (cur) {
        state.name = cur;
        state.lobbyNameDraft = cur;
      }
    }
    setError(msg.message);
    // If reconnect failed, stay on home with the message.
    if (state.screen !== "home" && /房間已經解散|房間已經散|找不到先前的座位|找不到之前|房號不正確|房號唔啱/.test(msg.message || "")) {
      goHome({ clearToken: true });
      state.error = msg.message;
      render();
    }
    return;
  }
  if (msg.type === "account") {
    applyAccountMessage(msg);
    render();
    return;
  }
  if (msg.type === "guestChoice") {
    showToast(msg.message || `${msg.name || "好友"}已作出選擇`);
    return;
  }
  if (msg.type === "like") {
    pushLikeBurst(msg.name || "玩家");
    return;
  }
  if (msg.type === "invite") {
    state.invite = { code: msg.code, fromName: msg.fromName };
    render();
    return;
  }
  if (msg.type === "inviteSent") {
    state.pendingInviteName = msg.name || "好友";
    showToast(`已邀請 ${msg.name || "好友"}`);
    render();
    return;
  }
  if (msg.type === "welcome") {
    setToken(msg.token, msg.code);
    state.playerId = msg.playerId;
    state.code = msg.code;
    enterRoomPath(msg.code);
    return;
  }
  if (msg.type === "left") {
    goHome({ clearToken: msg.dropped !== false });
    return;
  }
  if (msg.type === "pong") return;
  if (msg.type === "state") {
    const prevRound = state.view?.round;
    const prevPhase = state.view?.phase;
    const prevInGame = !!state.view?.inGame;
    state.view = msg;
    state.code = msg.code;
    state.error = "";
    if (msg.coinAward?.balance != null && state.account) {
      state.account = { ...state.account, coins: msg.coinAward.balance };
    }
    if (msg.phase === "lobby" || !msg.inGame) {
      const meName = (msg.lobbyPlayers || []).find((p) => p.id === msg.yourId)?.name;
      if (meName && document.activeElement?.id !== "lobby-name-input") {
        state.name = meName;
        state.lobbyNameDraft = meName;
      }
      state.screen = state.screen === "rules" ? "rules" : "lobby";
      if (state.screen !== "rules") state.rulesReturn = "lobby";
      resetPlayAnim(state);
      state.seenBustKeys = new Set();
      state.explodingBustKeys = new Set();
      state.scorePeek = false;
      state.prevTrickPeek = false;
      state.lastDealtKey = "";
      state.flourish = null;
      clearTimeout(state.flourishTimer);
      state.makeReady = false;
      state.makeToastKeys = new Set();
      state.bidRevealKey = "";
      state.scoreFloatKey = "";
      resetFlyAnim();
      maybeLobbyToasts(msg);
    } else {
      state.screen = state.screen === "rules" ? "rules" : "play";
      if (state.screen !== "rules") state.rulesReturn = "play";
      if (prevRound && msg.round !== prevRound) {
        state.bidValue = null;
        state.seenBustKeys = new Set();
        state.explodingBustKeys = new Set();
        state.flourish = null;
        clearTimeout(state.flourishTimer);
        if (msg.round < prevRound) {
          state.makeToastKeys = new Set();
          state.bidRevealKey = "";
          state.scoreFloatKey = "";
        }
      }
      if (msg.phase === "bidding" && state.bidValue != null && state.bidValue > msg.cardsDealt) state.bidValue = null;
      if (msg.phase !== "playing" || !msg.isMyTurn) state.selectedCardId = null;
      else if (state.selectedCardId && !(msg.legalCardIds || []).includes(state.selectedCardId)) {
        state.selectedCardId = null;
      }
      if (!msg.pendingAbility || msg.pendingAbility.id !== "bendt" || !msg.pendingAbility.isMine) {
        state.bendtDiscardIds = [];
      } else {
        const have = new Set((msg.myHand || []).map((c) => c.id));
        state.bendtDiscardIds = state.bendtDiscardIds.filter((id) => have.has(id));
      }
      maybeLobbyToasts(msg);
      maybeCelebrateMake(msg);
      maybeAnnounceTurn(msg);
      maybeRoundSplash(msg, { prevRound, prevPhase, prevInGame });
      maybeCelebrateWin(msg);
    }
    render();
  }
}

function openRules() {
  state.rulesReturn = state.screen === "rules" ? state.rulesReturn : state.screen;
  state.screen = "rules";
  render();
}

function closeRules() {
  state.screen = state.rulesReturn || "home";
  render();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast("已複製");
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast("已複製");
      return true;
    } catch {
      showToast("無法複製，請手動選取");
      return false;
    }
  }
}

async function pasteCode() {
  try {
    const raw = await navigator.clipboard.readText() || "";
    const code = extractJoinCode(raw);
    if (!code) {
      showToast("剪貼簿沒有房號");
      return;
    }
    state.joinCode = code;
    state.error = "";
    if (code.length === ROOM_CODE_LENGTH) {
      maybeAutoJoin(code);
      return;
    }
    showToast("已貼上 " + code);
    render();
  } catch {
    showToast("請手動輸入房號，或先複製再試");
  }
}

function shouldShowA2hs() {
  if (state.a2hsDismissed) return false;
  const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
  if (standalone) return false;
  const narrow = window.matchMedia("(max-width: 820px)").matches;
  const ua = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  return narrow || ua;
}

function a2hsHTML() {
  if (!shouldShowA2hs()) return "";
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const how = ios
    ? "在 Safari 點選底部分享按鈕，再選擇「加到主畫面」，以便下次直接開啟。"
    : "請在瀏覽器選單選擇「加到主畫面」或「安裝應用程式」，以便下次直接開啟。";
  return "<div class=\"a2hs-tip\" role=\"status\"><p>想更似應用程式？" + how + "</p><button type=\"button\" class=\"btn-text\" data-act=\"dismiss-a2hs\">知喇</button></div>";
}

function dismissA2hs() {
  state.a2hsDismissed = true;
  try { localStorage.setItem(A2HS_KEY, "1"); } catch { /* ignore */ }
  render();
}

function leaveConfirmHTML() {
  if (!state.leaveConfirm) return "";
  return "<div class=\"overlay center\" data-act=\"cancel-leave\"><div class=\"sheet\" data-stop=\"1\" data-sheet-dismiss=\"cancel-leave\">" +
    sheetHandleHTML() +
    "<h2>確定離開？</h2>" +
    "<p>離開後將立即由電腦代為出牌，座位不會為你保留。若只是斷線或重新整理，則仍有一分鐘可重連。</p>" +
    "<div class=\"confirm-actions\"><button type=\"button\" class=\"btn btn-sheet\" data-act=\"cancel-leave\">繼續玩</button>" +
    "<button type=\"button\" class=\"btn btn-ink\" data-act=\"confirm-leave\">離開</button></div></div></div>";
}

function showCodeHTML(code) {
  if (!state.showRoomCode || !code) return "";
  let qr = "";
  try { qr = `<div class="join-qr">${qrSvg(shareUrl(code), { size: 168, alt: "掃碼加入房間" })}</div>`; }
  catch { qr = ""; }
  return "<div class=\"overlay center show-code-overlay\" data-act=\"close-show-code\">" +
    "<div class=\"sheet show-code-sheet\" data-stop=\"1\" data-sheet-dismiss=\"close-show-code\">" +
    sheetHandleHTML() +
    "<p class=\"label\">把房號出示俾朋友</p>" +
    "<div class=\"giant-code\">" + escapeHtml(code) + "</div>" +
    qr +
    "<p class=\"show-code-url\">" + escapeHtml(shareUrl(code)) + "</p>" +
    "<p class=\"sub\">朋友可用相機掃描此碼、輸入房號，或開啟上方連結加入。</p>" +
    "<button type=\"button\" class=\"btn btn-gold\" data-act=\"copy-code\">複製房號</button>" +
    "<button type=\"button\" class=\"btn btn-sheet\" data-act=\"close-show-code\">關閉</button>" +
    "</div></div>";
}

function scrollPlayableIntoView() {
  const v = state.view;
  if (state.screen !== "play" || !v || !v.isMyTurn || v.phase !== "playing") return;
  const key = v.round + ":" + (v.trickNumber || 0) + ":" + (v.legalCardIds || []).join(",");
  if (state.scrolledTurnKey === key) return;
  state.scrolledTurnKey = key;
  const el = app.querySelector(".sk-wrap.selected") || app.querySelector(".sk-wrap.playable");
  if (el) el.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
}

function createRoom() {
  const name = state.name.trim();
  if (name) localStorage.setItem(NAME_KEY, name);
  connect({
    onOpen() {
      send({ type: "createRoom", name, accountToken: state.accountToken || undefined });
    },
  });
}

function joinRoom(code) {
  const raw = normalizeJoinCode(code || state.joinCode || pathCode());
  if (!raw) {
    setError("請輸入房號。");
    return;
  }
  const name = state.name.trim();
  if (name) localStorage.setItem(NAME_KEY, name);
  state.pendingRoom = raw;
  connect({
    onOpen() {
      send({ type: "joinRoom", code: raw, name, token: state.token, accountToken: state.accountToken || undefined });
    },
  });
}

function savedRoomCode() {
  return pathCode() || localStorage.getItem(ROOM_KEY) || "";
}

function tryResume() {
  if (pathCode()) state.joinCode = pathCode();
  // Opening a share link should drop you back into the room.
  // On the home page, let the player choose to return, so they are not yanked into a mid-game session.
  if (pathCode() && state.token) {
    state.code = pathCode();
    connect({
      onOpen() {
        send({ type: "reconnect", token: state.token });
      },
    });
  }
}

function resumeSavedGame() {
  const code = savedRoomCode();
  if (!state.token || !code) {
    setError("找不到先前的牌局。");
    return;
  }
  state.code = code;
  connect({
    onOpen() {
      send({ type: "reconnect", token: state.token });
    },
  });
}

function discardSavedGame() {
  setToken("", "");
  localStorage.removeItem(ROOM_KEY);
  state.playerId = "";
  state.error = "";
  render();
}

// Event delegation
app.addEventListener("pointerdown", () => { unlockAudio(); syncWakeLock(); }, { passive: true });
app.addEventListener("click", (e) => {
  if (performance.now() < suppressSheetClickUntil || performance.now() < suppressPlayClickUntil) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  const t = e.target.closest("[data-act]");
  if (!t) {
    if (state.selectedCardId && e.target.closest(".table-felt, .circle-table") && !e.target.closest(".seat-card, button, a, input")) {
      state.selectedCardId = null;
      render();
    }
    return;
  }
  // Only ignore backdrop taps that land inside the sheet; 取消 itself must still close.
  if (t.classList.contains("overlay") && e.target.closest("[data-stop]")) return;
  const act = t.dataset.act;
  const view = state.view;
  if (act === "toggle-mute") {
    toggleMute();
    return;
  }
  const cardActs = act === "inspect" || act === "select-card" || act === "play-card";
  const silentActs = t.classList.contains("overlay") && (act === "close-inspect" || act === "close-score-peek" || act === "close-prev-trick" || act === "close-show-code" || act === "cancel-leave");
  if (!cardActs && !silentActs) playUiClick();
  if (act === "create" || act === "quick-start") quickStartGame();
  else if (act === "join") { setError("現已改為以邀請加入。請等候好友邀請，或自行開始遊戲。"); return; }
  else if (act === "show-login") { state.accountForm = "login"; state.accountError = ""; render(); return; }
  else if (act === "show-register") { state.accountForm = "register"; state.accountError = ""; render(); return; }
  else if (act === "cancel-account") { state.accountForm = "closed"; state.authPasswordDraft = ""; state.accountError = ""; render(); return; }
  else if (act === "login-account") { submitAccount("login"); return; }
  else if (act === "register-account") { submitAccount("register"); return; }
  else if (act === "logout-account") { logoutAccount(); return; }
  else if (act === "add-friend") { submitAddFriend(); return; }
  else if (act === "invite-friend") { submitInviteFriend(t.dataset.id); return; }
  else if (act === "accept-invite") {
    const code = state.invite?.code;
    state.invite = null;
    if (!code) { render(); return; }
    ensureArtReady().then(() => {
      connect({
        onOpen() {
          if (state.accountToken) send({ type: "auth", token: state.accountToken });
          send({ type: "acceptInvite", code, name: state.name, accountToken: state.accountToken });
        },
      });
    });
    return;
  }
  else if (act === "decline-invite") {
    const code = state.invite?.code;
    state.invite = null;
    if (state.ws && state.ws.readyState === WebSocket.OPEN) send({ type: "declineInvite", code, accountToken: state.accountToken });
    render();
    return;
  }
  else if (act === "rules") openRules();
  else if (act === "close-rules") closeRules();
  else if (act === "resume") resumeSavedGame();
  else if (act === "discard-session") discardSavedGame();
  else if (act === "inspect") {
    e.stopPropagation();
    const id = t.dataset.id;
    if (view?.pendingAbility?.isMine && view.pendingAbility.id === "bendt" && t.closest(".hand")) {
      const have = new Set(state.bendtDiscardIds);
      if (have.has(id)) have.delete(id);
      else if (have.size < 2) have.add(id);
      state.bendtDiscardIds = [...have];
      playCardFlip();
      render();
      return;
    }
    if (!e.target.closest(".card-info")) playCardFlip();
    if (t.closest(".hand .sk-wrap.inspect-only, .hand .sk-wrap.unplayable")) shakeIllegalCard(id);
    openInspect(id, t.dataset.why || "");
    return;
  }
  else if (act === "close-inspect") { state.inspect = null; render(); return; }
  else if (act === "card-legend") { state.inspect = { type: "legend" }; state.scorePeek = false; state.prevTrickPeek = false; render(); return; }
  else if (act === "score-peek") { state.inspect = null; state.prevTrickPeek = false; state.trickLogPeek = false; state.scorePeek = true; render(); return; }
  else if (act === "close-score-peek") { state.scorePeek = false; render(); return; }
  else if (act === "prev-trick") { state.inspect = null; state.scorePeek = false; state.trickLogPeek = false; state.prevTrickPeek = true; render(); return; }
  else if (act === "trick-log") { state.inspect = null; state.scorePeek = false; state.prevTrickPeek = false; state.trickLogPeek = true; render(); return; }
  else if (act === "close-trick-log") { state.trickLogPeek = false; render(); return; }
  else if (act === "dismiss-rotate") { state.rotateDismissed = true; render(); return; }
  else if (act === "close-prev-trick") { state.prevTrickPeek = false; render(); return; }
  else if (act === "share-room") { shareRoom(); return; }
  else if (act === "share-results") { shareResults(); return; }
  else if (act === "set-name") { submitLobbyName(); return; }
  else if (act === "copy-code") copyText(state.code);
  else if (act === "copy-link") copyText(shareUrl(state.code));
  else if (act === "ai-fill") send({ type: "setAiFill", enabled: t.dataset.on !== "1" });
  else if (act === "ready") send({ type: "ready", ready: t.dataset.on !== "1" });
  else if (act === "start") send({ type: "startGame" });
  else if (act === "leave") {
    if (view?.inGame) {
      state.leaveConfirm = true;
      render();
      return;
    }
    send({ type: "leave" });
    goHome({ clearToken: true });
  }
  else if (act === "confirm-leave") {
    state.leaveConfirm = false;
    send({ type: "leave" });
    goHome({ clearToken: true });
  }
  else if (act === "cancel-leave") {
    state.leaveConfirm = false;
    render();
    return;
  }
  else if (act === "paste-code") { pasteCode(); return; }
  else if (act === "dismiss-a2hs") { dismissA2hs(); return; }
  else if (act === "show-code") { state.showRoomCode = true; render(); return; }
  else if (act === "close-show-code") { state.showRoomCode = false; render(); return; }
  else if (act === "bid-edit") {
    state.editingBid = true;
    if (state.bidValue == null && view?.players) {
      const me = view.players.find((p) => p.id === view.yourId);
      if (me?.bid != null) state.bidValue = me.bid;
    }
    render();
    return;
  }
  else if (act === "bid-edit-cancel") { state.editingBid = false; render(); return; }
  else if (act === "bid-pick") { state.bidValue = Number(t.dataset.n); haptic(10); render(); }
  else if (act === "bid-submit") {
    if (state.bidValue == null) { setError("請先選擇預測的回合數目。"); return; }
    haptic(16);
    state.editingBid = false;
    send({ type: "bid", value: state.bidValue });
  }
  else if (act === "select-card" || act === "play-card") {
    const id = t.dataset.id;
    const legal = new Set(view?.legalCardIds || []);
    state.inspect = null;
    playCardFlip();
    if (openingDrawActive(view)) return;
    if (view?.phase !== "playing" || !view?.isMyTurn || !legal.has(id)) {
      if (t.closest(".hand .sk-wrap")) shakeIllegalCard(id);
      openInspect(id, t.dataset.why || "");
      return;
    }
    haptic(12);
    state.selectedCardId = state.selectedCardId === id ? null : id;
    render();
    return;
  }
  else if (act === "confirm-play") {
    confirmSelectedPlay();
  }
  else if (act === "toggle-hand") {
    state.handCollapsed = !state.handCollapsed;
    render();
    return;
  }
  else if (act === "confirm-inspect-play") {
    const id = t.dataset.id || state.inspect?.card?.id;
    if (!id || openingDrawActive(view)) return;
    state.selectedCardId = id;
    state.inspect = null;
    confirmSelectedPlay();
    return;
  }
  else if (act === "confirm-tig-pirate") {
    const id = t.dataset.id || state.selectedCardId;
    if (!id) return;
    state.selectedCardId = null;
    state.inspect = null;
    haptic(18);
    send({ type: "play", cardId: id, tigressAsPirate: true });
  }
  else if (act === "confirm-tig-escape") {
    const id = t.dataset.id || state.selectedCardId;
    if (!id) return;
    state.selectedCardId = null;
    state.inspect = null;
    haptic(18);
    send({ type: "play", cardId: id, tigressAsPirate: false });
  }
  else if (act === "cancel-play") {
    state.selectedCardId = null;
    render();
    return;
  }
  else if (act === "tig-pirate") send({ type: "resolveTigress", asPirate: true });
  else if (act === "tig-escape") send({ type: "resolveTigress", asPirate: false });
  else if (act === "tig-cancel") send({ type: "cancelTigress" });
  else if (act === "continue") send({ type: "continueRound" });
  else if (act === "pirate-rosie") send({ type: "usePirateAbility", leaderIndex: Number(t.dataset.index) });
  else if (act === "pirate-rascal") send({ type: "usePirateAbility", bet: Number(t.dataset.bet) });
  else if (act === "pirate-harry") send({ type: "usePirateAbility", delta: Number(t.dataset.delta) });
  else if (act === "pirate-juanita-done") send({ type: "usePirateAbility", done: true });
  else if (act === "pirate-bendt-confirm") {
    if (state.bendtDiscardIds.length !== 2) return;
    send({ type: "usePirateAbility", discardIds: [...state.bendtDiscardIds] });
  }
  else if (act === "play-again") send({ type: "playAgain" });
  else if (act === "back-lobby") send({ type: "backToLobby" });
  else if (act === "guest-again") {
    send({ type: "guestChoice", choice: "playAgain" });
    showToast("已通知房主：再來一場");
    return;
  }
  else if (act === "guest-home") {
    send({ type: "guestChoice", choice: "home" });
    goHome({ clearToken: true });
    return;
  }
  else if (act === "send-like") {
    send({ type: "like" });
    pushLocalLike(state.view?.players?.find((p) => p.id === state.view?.yourId)?.name || state.name || "你");
    return;
  }
});

app.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "name-input") {
    state.name = t.value;
  } else if (t.id === "lobby-name-input") {
    state.lobbyNameDraft = t.value;
  } else if (t.id === "code-input") {
    state.joinCode = normalizeJoinCode(t.value);
  } else if (t.id === "account-name-input") {
    state.accountNameDraft = t.value;
  } else if (t.id === "account-password-input") {
    state.authPasswordDraft = t.value;
  } else if (t.id === "friend-name-input") {
    state.friendNameDraft = t.value;
  }
});

app.addEventListener("focusout", (e) => {
  if (e.target.id === "lobby-name-input") submitLobbyName();
});

app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.id === "code-input") joinRoom();
  else if (e.target.id === "lobby-name-input") {
    e.preventDefault();
    submitLobbyName();
  }
  else if (e.target.id === "name-input" && state.screen === "home") {
    if ((state.joinCode || pathCode()).trim()) joinRoom();
  }
  else if (e.target.id === "account-password-input" || e.target.id === "account-name-input") {
    e.preventDefault();
    if (state.accountForm === "register") submitAccount("register");
    else submitAccount("login");
  }
  else if (e.target.id === "friend-name-input") {
    e.preventDefault();
    submitAddFriend();
  }
});

window.addEventListener("popstate", () => {
  const code = pathCode();
  if (!code) {
    if (state.view?.inGame) {
      state.screen = "play";
      enterRoomPath(state.code);
      render();
      return;
    }
    goHome({ clearToken: false });
  } else if (state.token) {
    joinRoom(code);
  } else {
    state.joinCode = code;
    state.screen = "home";
    render();
  }
});

function bannerHTML() {
  if (state.conn === "reconnecting" || state.conn === "closed") {
    return `<div class="banner warn reconnect" role="status">連線已中斷，正在重新連接。請稍候，勿離開本頁。</div>`;
  }
  if (state.conn === "connecting") {
    return `<div class="banner info reconnect" role="status">正在連線，請稍候…</div>`;
  }
  return "";
}

function toastHTML() {
  return state.toast ? `<div class="toast">${escapeHtml(state.toast)}</div>` : "";
}


function openInspect(cardId, why) {
  const v = state.view;
  if (!v) return;
  let card = (v.myHand || []).find((c) => c.id === cardId);
  let tigressAsPirate = null;
  if (!card) {
    const played = (v.trick || []).find((p) => p.card?.id === cardId)
      || (v.previousTrick?.cards || []).find((p) => p.card?.id === cardId);
    if (played) {
      card = played.card;
      tigressAsPirate = played.tigressAsPirate;
    }
  }
  if (!card) return;
  state.scorePeek = false;
  state.prevTrickPeek = false;
  const legal = new Set(v.legalCardIds || []);
  state.inspect = {
    type: "card",
    card,
    tigressAsPirate,
    why: why || cardPlayWhy(card, v) || "",
    canPlay: v.isMyTurn && v.phase === "playing" && legal.has(card.id),
  };
  render();
}

function cardPlayWhy(card, v) {
  if (!v || !card) return "";
  if (v.phase === "bidding") return "須先完成預測，方可出牌。";
  if (v.phase === "trickResult") return "請待本回合結果結束後，再打出下一張。";
  if (v.phase === "choosingTigress") return "請先選擇母老虎作海盜或逃脫。";
  if (v.phase !== "playing") return "";
  const legal = new Set(v.legalCardIds || []);
  if (legal.has(card.id)) return "";
  if (!v.isMyTurn) {
    const cur = (v.players || [])[v.currentPlayerIndex];
    return `尚未輪到你出牌，現由${cur?.name || "其他玩家"}出牌。`;
  }
  if (v.ledSuit && SUIT_INFO[v.ledSuit]) {
    return `現須跟${suitLabel(v.ledSuit)}。你手中有該花色，故不可改出其他顏色的數字牌；特殊牌則可隨時打出。`;
  }
  return "此牌現時不可打出。";
}

function bidHint(cardsDealt, value) {
  if (value == null) return "請先查看手牌，再作出預測。預測為零，即表示該局不打算贏得任何回合。";
  if (value === 0) return `預測為零：表示該局不打算贏得任何回合。若正確，加 ${10 * cardsDealt} 分；一旦贏得回合，則扣除同樣分數。`;
  return `預測 ${value} 回合：正確則加 ${20 * value} 分；錯誤則按相差回合，每差 1 回合扣 10 分。`;
}


function inspectPlayButtonsHTML(ins, card) {
  if (!ins?.canPlay || !card) return "";
  if (openingDrawActive(state.view)) return "";
  if (card.special === "tigress") {
    return `<div class="inspect-play-actions">
      <button type="button" class="btn btn-gold" data-act="confirm-tig-pirate" data-id="${escapeHtml(card.id)}">確定當海盜出</button>
      <button type="button" class="btn btn-ink" data-act="confirm-tig-escape" data-id="${escapeHtml(card.id)}">確定當逃脫出</button>
    </div>`;
  }
  return `<button type="button" class="btn btn-gold" data-act="confirm-inspect-play" data-id="${escapeHtml(card.id)}">打出此牌</button><div style="height:10px"></div>`;
}

function inspectHTML() {
  const ins = state.inspect;
  if (!ins) return "";
  if (ins.type === "legend") {
    const items = Object.entries(CARD_HELP)
      .map(([key, text]) => {
        const name = SPECIAL_INFO[key]?.chineseName || key;
        if (key === "pirate") {
          const skills = [0, 1, 2, 3, 4].map((i) => {
            const info = pirateAbilityByCopyIndex(i);
            return `<p class="inspect-skill-name">${escapeHtml(info.chineseName)}</p><p class="inspect-skill">${escapeHtml(pirateSkillBlurb(info))}</p>`;
          }).join("");
          return `<div class="legend-item"><strong>${escapeHtml(name)}</strong><p>${escapeHtml(text)}</p>${skills}</div>`;
        }
        return `<div class="legend-item"><strong>${escapeHtml(name)}</strong><p>${escapeHtml(text)}</p></div>`;
      })
      .join("");
    return `<div class="overlay center" data-act="close-inspect">
      <div class="sheet inspect-sheet" data-stop="1" data-sheet-dismiss="close-inspect">
        ${sheetHandleHTML()}
        <h2>特殊牌說明</h2>
        <p>特殊牌可隨時打出，無須跟花。可點選手牌右上角的「？」再次查閱。</p>
        <div class="legend-list">${items}</div>
        <button class="btn btn-sheet" data-act="close-inspect">關閉</button>
      </div>
    </div>`;
  }
  const card = ins.card;
  const help = cardHelpText(card, { tigressAsPirate: ins.tigressAsPirate });
  const title = card.special
    ? (SPECIAL_INFO[card.special]?.chineseName || "")
    : `${SUIT_INFO[card.suit]?.chineseName || ""} ${card.rank}`;
  let helpBlock = "";
  if (card.special === "pirate") {
    const info = pirateAbilityByCopyIndex(card.copyIndex ?? 0);
    helpBlock = `<p>${escapeHtml(CARD_HELP.pirate)}</p>
      <p class="inspect-skill-name">${escapeHtml(info?.chineseName || "")}</p>
      <p class="inspect-skill">${escapeHtml(pirateSkillBlurb(info))}</p>`;
  } else {
    helpBlock = `<p>${escapeHtml(help)}</p>`;
  }
  return `<div class="overlay center" data-act="close-inspect">
    <div class="sheet inspect-sheet inspect-card-sheet" data-stop="1" data-sheet-dismiss="close-inspect">
      ${sheetHandleHTML()}
      <div class="inspect-card${ins.why ? " illegal-shake" : ""}">${cardFaceHTML(card, { tigressAsPirate: ins.tigressAsPirate })}</div>
      <h2>${escapeHtml(title)}</h2>
      ${helpBlock}
      ${ins.why ? `<p class="why-line">${escapeHtml(ins.why)}</p>` : ""}
      ${inspectPlayButtonsHTML(ins, card)}
      <button class="btn btn-sheet" data-act="close-inspect">取消</button>
    </div>
  </div>`;
}


function setAccountToken(token) {
  state.accountToken = token || "";
  if (token) localStorage.setItem(ACCOUNT_KEY, token);
  else localStorage.removeItem(ACCOUNT_KEY);
}

function coinChipHTML() {
  if (!state.account) return "";
  return `<div class="coin-chip" aria-label="金幣">金幣 ${Number(state.account.coins) || 0}</div>`;
}

function friendsPanelHTML() {
  if (!state.account) return "";
  const rows = (state.friends || []).map((f) => {
    const canInvite = f.online && !f.inGame && !state.view?.inGame;
    const status = f.online ? "上線" : "離線";
    const coins = Number(f.coins) || 0;
    const extra = f.inGame ? `<span class="sub">對局中</span>` : "";
    const inviteBtn = canInvite
      ? `<button type="button" class="btn btn-gold invite-btn" data-act="invite-friend" data-id="${escapeHtml(f.id)}">邀請</button>`
      : "";
    return `<div class="friend-row${canInvite ? " can-invite" : ""}" role="group" aria-label="${escapeHtml(f.name)} ${status}">
      <div class="friend-meta">
        <span class="friend-light ${f.online ? "on" : "off"}" aria-hidden="true"></span>
        <span class="name">${escapeHtml(f.name)}</span>
        <span class="friend-coins">金幣 ${coins}</span>
        <span class="${f.online ? "friend-on" : "friend-off"}">${status}</span>
      </div>
      ${extra}${inviteBtn}
    </div>`;
  }).join("") || `<p class="sub">尚未有好友。輸入帳號名稱即可加入。</p>`;
  return `<div class="panel friends-panel">
    <h3>好友</h3>
    <p class="sub">可邀請一位上線好友一齊玩</p>
    <div class="friend-list">${rows}</div>
    <label class="field-label" for="friend-name-input">以帳號名稱加好友</label>
    <div class="name-edit-row">
      <input id="friend-name-input" maxlength="16" placeholder="好友帳號名稱" value="${escapeHtml(state.friendNameDraft || "")}" autocomplete="off" />
      <button type="button" class="btn btn-gold" data-act="add-friend">加好友</button>
    </div>
  </div>`;
}

function accountBarHTML() {
  if (state.account) {
    return `<div class="account-bar">
      <div class="account-who">
        <div class="account-identity">
          <div class="account-line"><span class="account-label">帳號</span> <span class="account-name">${escapeHtml(state.account.name)}</span></div>
        </div>
        ${coinChipHTML()}
      </div>
      <button type="button" class="btn-text" data-act="logout-account">登出</button>
    </div>`;
  }
  if (state.accountForm === "closed") {
    return `<div class="account-bar guest">
      <p class="sub">登入後可儲存金幣並加好友一同遊玩。未登入亦可開始遊戲。</p>
      <div class="account-actions">
        <button type="button" class="btn btn-ghost" data-act="show-login">登入</button>
        <button type="button" class="btn btn-gold" data-act="show-register">註冊</button>
      </div>
    </div>`;
  }
  const isReg = state.accountForm === "register";
  return `<div class="account-bar">
    <h3>${isReg ? "註冊帳號" : "登入"}</h3>
    <p class="sub">使用帳號名稱與密碼即可，無須電郵。</p>
    <label class="field-label" for="account-name-input">帳號名</label>
    <input id="account-name-input" maxlength="16" placeholder="2 至 16 個字" value="${escapeHtml(state.accountNameDraft || "")}" autocomplete="username" />
    <label class="field-label" for="account-password-input">密碼</label>
    <input id="account-password-input" type="password" maxlength="72" placeholder="至少 6 個字" autocomplete="${isReg ? "new-password" : "current-password"}" />
    <div class="error-line">${escapeHtml(state.accountError || "")}</div>
    <div class="account-actions">
      <button type="button" class="btn btn-gold" data-act="${isReg ? "register-account" : "login-account"}" ${state.authBusy ? "disabled" : ""}>${isReg ? "註冊" : "登入"}</button>
      <button type="button" class="btn btn-ghost" data-act="cancel-account">取消</button>
    </div>
  </div>`;
}

function inviteOverlayHTML() {
  const inv = state.invite;
  if (!inv) return "";
  return `<div class="overlay center" data-act="decline-invite">
    <div class="sheet" data-stop>
      <h2>好友邀請</h2>
      <p><strong>${escapeHtml(inv.fromName || "好友")}</strong> 邀請你加入房間 ${escapeHtml(inv.code)} 一同對弈。</p>
      <div class="actions">
        <button type="button" class="btn btn-gold" data-act="accept-invite">加入</button>
        <button type="button" class="btn btn-ghost" data-act="decline-invite">婉拒</button>
      </div>
    </div>
  </div>`;
}

function restorePrivateFields() {
  const pw = document.getElementById("account-password-input");
  if (pw && state.authPasswordDraft) pw.value = state.authPasswordDraft;
}

async function loadAccount() {
  const token = state.accountToken;
  if (!token) {
    state.account = null;
    return;
  }
  try {
    const res = await fetch("/api/me", { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.account) {
      if (res.status === 401) {
        setAccountToken("");
        state.account = null;
        state.friends = [];
      }
      return;
    }
    state.account = data.account;
    if (!state.name) state.name = data.account.name;
  } catch {
    // stay pending until websocket auth
  }
}

function applyAccountMessage(msg) {
  if (msg.account) {
    state.account = msg.account;
    if (!state.name) state.name = msg.account.name;
  } else if (msg.account === null) {
    state.account = null;
  }
  if (Array.isArray(msg.friends)) state.friends = msg.friends;
  if (msg.invite) state.invite = msg.invite;
  else if (msg.invite === null) state.invite = state.invite; // keep an on-screen invite unless declined
}

async function submitAccount(mode) {
  if (state.authBusy) return;
  const name = (state.accountNameDraft || document.getElementById("account-name-input")?.value || "").trim();
  const password = document.getElementById("account-password-input")?.value || state.authPasswordDraft || "";
  state.accountNameDraft = name;
  state.accountError = "";
  state.authBusy = true;
  render();
  try {
    const res = await fetch(mode === "register" ? "/api/register" : "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error || !data.token) {
      state.accountError = data.error || "無法登入，請再試。";
      return;
    }
    setAccountToken(data.token);
    state.account = data.account;
    state.accountForm = "closed";
    state.authPasswordDraft = "";
    state.accountError = "";
    if (data.account?.name && !state.name) state.name = data.account.name;
    connect({
      onOpen() {
        send({ type: "auth", token: data.token });
      },
    });
    showToast(mode === "register" ? "註冊成功" : "已登入");
  } catch {
    state.accountError = "無法連線，請稍後再試。";
  } finally {
    state.authBusy = false;
    render();
  }
}

async function logoutAccount() {
  const token = state.accountToken;
  try {
    if (token) {
      await fetch("/api/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
    }
  } catch {
    // ignore
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) send({ type: "logoutAccount", token });
  setAccountToken("");
  state.account = null;
  state.friends = [];
  state.invite = null;
  state.authPasswordDraft = "";
  state.accountForm = "closed";
  render();
}

function submitAddFriend() {
  const name = (state.friendNameDraft || document.getElementById("friend-name-input")?.value || "").trim();
  if (!name) {
    setError("請輸入好友帳號名。");
    return;
  }
  if (!state.accountToken) {
    setError("請先登入先可以加好友。");
    return;
  }
  state.friendNameDraft = "";
  connect({
    onOpen() {
      send({ type: "auth", token: state.accountToken });
      send({ type: "addFriend", name });
    },
  });
}

function submitInviteFriend(friendId) {
  if (!friendId) return;
  if (!state.accountToken) {
    setError("請先登入先可以邀請好友。");
    return;
  }
  if (state.view?.inGame) {
    setError("請先離開目前對局，再邀請好友一同遊玩。");
    return;
  }
  const friend = (state.friends || []).find((f) => f.id === friendId);
  if (friend) state.pendingInviteName = friend.name;
  const name = state.name.trim();
  if (name) localStorage.setItem(NAME_KEY, name);
  ensureArtReady().then(() => {
    connect({
      onOpen() {
        if (state.accountToken) send({ type: "auth", token: state.accountToken });
        send({ type: "inviteFriend", friendId, name, accountToken: state.accountToken });
      },
    });
  });
}

async function quickStartGame() {
  const name = state.name.trim();
  if (name) localStorage.setItem(NAME_KEY, name);
  setError("");
  await ensureArtReady();
  connect({
    onOpen() {
      if (state.accountToken) send({ type: "auth", token: state.accountToken });
      send({ type: "quickStart", name, accountToken: state.accountToken || undefined });
    },
  });
}


function renderHome() {
  const lan = state.lanUrls.length
    ? `<div class="lan-box">同一 Wi-Fi 網絡的裝置請開啟：${state.lanUrls.map((u) => `<code>${escapeHtml(u)}</code>`).join("")}</div>`
    : "";
  return `
    ${bannerHTML()}
    <div class="screen home">
      <div class="home-tools">${coinChipHTML()}${muteToggleHTML()}</div>
      <div class="brand">
        <div class="brand-cover">
          <img src="/cover.jpg" width="858" height="1200" alt="One Piece Skull King 封面" />
        </div>
        <h1>海賊王</h1>
        <div class="en">Skull King</div>
      </div>
      ${accountBarHTML()}
      <div class="home-start">
        <label class="field-label" for="name-input">名稱</label>
        <input id="name-input" maxlength="12" placeholder="顯示名稱（留空則稱為「你」）" value="${escapeHtml(state.name)}" autocomplete="off" />
        <button class="btn btn-gold btn-start" data-act="quick-start">開始遊戲</button>
        <div class="error-line">${escapeHtml(state.error)}</div>
      </div>
      ${state.account ? friendsPanelHTML() : ""}
      <div class="home-foot">
        <button class="btn-text" data-act="rules">遊戲規則</button>
        <div class="footer-note">基本規則 · 八爪魚與白鯨 · 3 局 · 暫不包括贓物牌</div>
        ${location.hostname === "localhost" || location.hostname === "127.0.0.1" ? lan : ""}
        ${a2hsHTML()}
      </div>
    </div>
    ${inviteOverlayHTML()}
    ${toastHTML()}
  `;
}

function renderLobby() {
  const v = state.view;
  if (!v) return renderHome();
  const humans = v.lobbyPlayers || [];
  const waitingName = state.pendingInviteName
    || humans.find((h) => h.id !== v.yourId)?.name
    || "好友";
  const rows = humans.map((h) => {
    const mine = h.id === v.yourId;
    const display = mine ? (state.name || h.name) : h.name;
    return `<div class="player-row${mine ? " me" : ""}">
      <div class="avatar tone" style="${avatarStyle(h.colorIndex ?? 0)}">${escapeHtml((display || "?").slice(0, 1))}</div>
      <div class="meta"><div class="name">${escapeHtml(display)}${mine ? "（你）" : ""}</div></div>
    </div>`;
  }).join("");
  return `
    ${bannerHTML()}
    <div class="screen home waiting-screen">
      <div class="topbar">
        <button class="btn-text" data-act="leave">取消</button>
        <h2>正在等候好友</h2>
        <div class="topbar-right">${coinChipHTML()}${connChipHTML()}${muteToggleHTML()}</div>
      </div>
      <div class="home-start">
        <p>已邀請 <strong>${escapeHtml(waitingName)}</strong>。對方接受後將立即開局，並以電腦補滿五人。</p>
        <div class="player-list">${rows}</div>
        <div class="status">${escapeHtml(v.statusMessage || "")}</div>
        <div class="error-line">${escapeHtml(state.error)}</div>
        <button type="button" class="btn btn-ghost" data-act="leave">取消邀請</button>
      </div>
    </div>
    ${inviteOverlayHTML()}
    ${toastHTML()}
  `;
}

function signed(n) {
  if (n > 0) return `+${n}`;
  return String(n);
}


function playerSeatStatus(p, v) {
  if (!p.isAI && v.lobbyPlayers) {
    const h = v.lobbyPlayers.find((x) => x.id === p.id);
    if (h && !h.connected) return "已斷線";
  }
  const bidding = v.phase === "bidding";
  if (bidding) return p.hasBid ? "已預測" : "考慮中…";
  if (v.bidsRevealed) return "";
  return `${p.handCount} 張`;
}

function seatBidLine(p, v) {
  if (!v.bidsRevealed || p.bid == null) {
    return { html: "", busted: false, explode: false };
  }
  const busted = p.tricksWon > p.bid;
  const made = !busted && p.tricksWon === p.bid;
  const explode = busted && markBustExplode(p, v);
  const reveal = bidRevealAttr(v, p._visualIndex || 0);
  const html = `<div class="seat-bidline${busted ? " busted" : made ? " made" : ""}${reveal.cls}" style="${reveal.style}" aria-label="叫 ${p.bid} 贏 ${p.tricksWon}${busted ? "，超出預測" : made ? "，已達預測" : ""}">
    <span class="bid-call">叫 ${p.bid}</span>
    <span class="bid-sep">／</span>
    <span class="bid-won">贏 ${p.tricksWon}</span>
    ${busted ? `<span class="bust-tag">超出預測</span>` : ""}
  </div>`;
  return { html, busted, made, explode };
}

function isPlayerThinking(p, v) {
  if (v.abilityThinking && v.abilityThinkingPlayerId === p.id) return true;
  if (v.phase === "bidding") return !p.hasBid;
  return !!p.isTurn;
}

function tableArrowsSVG() {
  const cx = 50;
  const cy = 50;
  const rx = 18;
  const ry = 18;
  const startDeg = 115;
  const sweepDeg = 302;
  const a0 = (startDeg * Math.PI) / 180;
  const a1 = ((startDeg + sweepDeg) * Math.PI) / 180;
  const x0 = (cx + rx * Math.cos(a0)).toFixed(2);
  const y0 = (cy + ry * Math.sin(a0)).toFixed(2);
  const x1 = (cx + rx * Math.cos(a1)).toFixed(2);
  const y1 = (cy + ry * Math.sin(a1)).toFixed(2);
  const rot = (Math.atan2(ry * Math.cos(a1), -rx * Math.sin(a1)) * 180 / Math.PI).toFixed(2);
  const large = sweepDeg > 180 ? 1 : 0;
  return `<svg class="table-arrows" viewBox="0 0 100 100" aria-hidden="true">
    <path d="M ${x0} ${y0} A ${rx} ${ry} 0 ${large} 1 ${x1} ${y1}" fill="none" stroke="#edbf59" stroke-width="1.6" stroke-linecap="round" />
    <polygon points="0,0 -7.2,-3.1 -4.6,0 -7.2,3.1" fill="#edbf59" transform="translate(${x1} ${y1}) rotate(${rot})" />
  </svg>`;
}

function resetTrickAnim() {
  resetPlayAnim(state);
  state.seenBustKeys = new Set();
  state.explodingBustKeys = new Set();
  resetFlyAnim();
}

function resetFlyAnim() {
  clearTimeout(state.flyTimer);
  state.flyTimer = 0;
  state.flyKey = "";
  state.flyStartedAt = 0;
  state.flyDone = false;
}

function trickFlyKey(v) {
  if (!v || v.phase !== "trickResult" || v.lastTrickDestroyed) return "";
  const ids = (v.trick || []).map((p) => p.card?.id).join(",");
  if (!ids) return "";
  return `${v.round}:${ids}:${v.lastWinnerIndex}`;
}

function applyFlyAnim(v) {
  if (!v || v.phase !== "trickResult" || v.lastTrickDestroyed) {
    if (state.flyKey) resetFlyAnim();
    return;
  }
  const key = trickFlyKey(v);
  if (!key) return;
  const table = app.querySelector(".circle-table");
  if (!table) return;
  const winnerSeat = table.querySelector(".seat.winner");
  const winnerCard = winnerSeat?.querySelector(".seat-card");
  if (!winnerCard) return;
  const cards = [...table.querySelectorAll(".seat-card")].filter((el) => !el.classList.contains("empty"));
  const wr = winnerCard.getBoundingClientRect();
  const now = performance.now();
  if (state.flyKey !== key) {
    clearTimeout(state.flyTimer);
    state.flyTimer = 0;
    state.flyKey = key;
    state.flyStartedAt = now;
    state.flyDone = false;
  }
  const beat = 400;
  const dur = 480;
  const elapsed = now - state.flyStartedAt;
  cards.forEach((card) => {
    if (card === winnerCard) return;
    const cr = card.getBoundingClientRect();
    card.style.setProperty("--fly-dx", `${(wr.left - cr.left).toFixed(1)}px`);
    card.style.setProperty("--fly-dy", `${(wr.top - cr.top).toFixed(1)}px`);
    card.classList.remove("fly-win", "flown-win");
    if (elapsed >= beat + dur || state.flyDone) {
      card.classList.add("flown-win");
    } else {
      card.style.setProperty("--fly-delay", `${((beat - elapsed) / 1000).toFixed(3)}s`);
      card.classList.add("fly-win");
    }
  });
  if (elapsed >= beat + dur) {
    state.flyDone = true;
    return;
  }
  if (!state.flyTimer) {
    state.flyTimer = setTimeout(() => {
      state.flyTimer = 0;
      state.flyDone = true;
      app.querySelectorAll(".seat-card.fly-win").forEach((c) => {
        c.classList.remove("fly-win");
        c.classList.add("flown-win");
      });
    }, Math.max(16, beat + dur - elapsed));
  }
}

function markBustExplode(p, v) {
  const key = `${v.round}:${p.id}`;
  if (state.explodingBustKeys.has(key)) return true;
  if (state.seenBustKeys.has(key)) return false;
  state.seenBustKeys.add(key);
  state.explodingBustKeys.add(key);
  haptic(28);
  setTimeout(() => state.explodingBustKeys.delete(key), 800);
  return true;
}

function syncTrickAnim(v) {
  syncPlayAnim(state, (v.trick || []).map((played) => played.card.id));
}

function isJustPlayed(cardId) {
  const info = justPlayedInfo(state, cardId);
  if (info.first) playCardFlip();
  return info;
}

const DEAL_WAVE_MS = 150;
const DEAL_SEAT_STAGGER = 50;
const DEAL_FLY_MS = 400;
const DEAL_FADE_MS = 220;

function dealAnimTotal(cardsDealt, seats = 5) {
  const waves = Math.max(1, Number(cardsDealt) || 1);
  const n = Math.max(1, Number(seats) || 5);
  return (waves - 1) * DEAL_WAVE_MS + (n - 1) * DEAL_SEAT_STAGGER + DEAL_FLY_MS + DEAL_FADE_MS;
}

function dealOverlayHTML(v) {
  if (!state.dealingKey || v?.phase !== "bidding") return "";
  if (prefersReducedMotion()) return "";
  const players = v.players || [];
  const n = Math.max(players.length, 1);
  const waves = v.cardsDealt || 6;
  const { rx, ry } = seatRadii(n);
  const elapsed = performance.now() - state.dealStartedAt;
  const parts = [];
  for (let wave = 0; wave < waves; wave++) {
    for (let i = 0; i < n; i++) {
      const angleDeg = 90 + i * (360 / n);
      const rad = (angleDeg * Math.PI) / 180;
      const x = 50 + Math.cos(rad) * rx;
      const y = 50 + Math.sin(rad) * ry;
      const rot = i % 2 === 0 ? 8 : -8;
      parts.push(`<div class="deal-fly" style="--end-x:${x.toFixed(2)}%;--end-y:${y.toFixed(2)}%;--deal-wave:${wave};--deal-seat:${i};--deal-rot:${rot}deg;--deal-base:${-elapsed}ms">${cardBackHTML({ compact: true })}</div>`);
    }
  }
  return `<div class="deal-layer" aria-hidden="true">${parts.join("")}</div>`;
}

function circleTableHTML(v) {
  const players = v.players || [];
  const n = Math.max(players.length, 1);
  const found = players.findIndex((p) => p.id === v.yourId);
  const myIndex = found >= 0 ? found : 0;
  const bidding = v.phase === "bidding";
  const destroyed = v.phase === "trickResult" && v.lastTrickDestroyed;
  const trickByPlayer = new Map((v.trick || []).map((played) => [played.playerIndex, played]));
  const { rx, ry } = seatRadii(n);

  const showSlots = v.phase === "playing" || v.phase === "choosingTigress" || v.phase === "trickResult";
  syncTrickAnim(v);
  const seats = players.map((_, i) => {
    const playerIndex = (myIndex + i) % n;
    const p = players[playerIndex];
    const angleDeg = 90 + i * (360 / n);
    const rad = (angleDeg * Math.PI) / 180;
    const x = 50 + Math.cos(rad) * rx;
    const y = 50 + Math.sin(rad) * ry;
    const rot = i * (360 / n);
    const cardUx = Math.cos(rad);
    const cardUy = Math.sin(rad);
    const place = seatPlace(angleDeg);
    const played = trickByPlayer.get(playerIndex);
    let arriveFlag = false;
    let animDelay = "";
    const thinking = isPlayerThinking(p, v);
    const isMe = p.id === v.yourId;
    const win = v.phase === "trickResult" && !destroyed && playerIndex === v.lastWinnerIndex;
    const st = playerSeatStatus(p, v);
    p._visualIndex = i;
    const bidLine = seatBidLine(p, v);
    const connected = playerConnected(p, v);
    const leadIndex = (v.trick || []).length
      ? v.trick[0].playerIndex
      : (v.phase === "playing" && !(v.trick || []).length ? v.currentPlayerIndex : -1);
    const isLead = leadIndex === playerIndex;
    const leadTag = !isLead || bidding ? "" : ((v.trick || []).length ? "領牌" : "先出");
    let card = "";
    if (played) {
      const playInfo = isJustPlayed(played.card.id);
      const justPlayed = playInfo.animate;
      if (playInfo.first) {
        maybeSpecialFlourish(played);
        if (!isMe) haptic(10);
      }
      const slam = justPlayed && played.card.special ? " special-slam" : "";
      if (justPlayed) arriveFlag = true;
      const animDelay = justPlayed && playInfo.delayMs ? `--play-anim-delay:${playInfo.delayMs}ms;` : "";
      const voidCause = destroyed && isVoidCausePlay(played);
      const midLead = (v.phase === "playing" || v.phase === "choosingTigress")
        && v.currentTrickLead
        && v.currentTrickLead.destroyed !== true
        && v.currentTrickLead.leading !== false
        && v.currentTrickLead.playerIndex === playerIndex;
      card = `<button class="seat-card ${win ? "winner" : ""} ${midLead ? "leading-now" : ""} ${destroyed && !voidCause ? "voided" : ""}${voidCause ? " void-cause" : ""}${slam}" style="${animDelay}" data-act="inspect" data-id="${escapeHtml(played.card.id)}" aria-label="查看此牌">
           ${cardFaceHTML(played.card, { tigressAsPirate: played.tigressAsPirate, compact: true })}
           ${win ? `<div class="seat-win">贏</div>` : ""}
           ${voidCause ? `<div class="seat-win void-cause-tag">作廢</div>` : ""}
         </button>`;
    } else if (showSlots) {
      card = `<div class="seat-card empty"><div class="card-slot" aria-hidden="true"></div></div>`;
    }
    const arrive = "";
    const celebrate = win ? " winner-celebrate" : "";
    const bustCls = bidLine.busted ? " busted" : "";
    const boomCls = bidLine.explode ? " bust-explode" : "";
    const featured = win || (destroyed && played && isVoidCausePlay(played));
    const playOrder = played ? (v.trick || []).findIndex((x) => x.playerIndex === playerIndex) + 1 : 0;
    const z = bidLine.explode ? 24 : featured ? 20 + playOrder : playOrder ? 8 + playOrder : thinking ? 6 : 2;
    return `<div class="seat place-${place} ${thinking ? "thinking" : ""} ${isMe ? "is-me" : ""} ${win ? "winner" : ""}${celebrate}${arrive}${bustCls}${boomCls} ${p.isAI ? "ai-seat" : ""}"
      style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;--rot:${rot}deg;--seat-x:${x.toFixed(2)};--seat-y:${y.toFixed(2)};--card-ux:${cardUx.toFixed(4)};--card-uy:${cardUy.toFixed(4)};z-index:${z};${animDelay}">
      ${card}
      ${bidLine.explode ? `<div class="bust-burst" aria-hidden="true"></div>` : ""}
      ${scoreFloaterHTML(v, p.id, i)}
      <div class="seat-info">
        <div class="avatar-wrap">
          <div class="avatar tone ${thinking ? "gold" : p.isAI ? "ai" : ""} ${win ? "win-ring" : ""}${bidLine.busted ? " bust-avatar" : ""}" style="${avatarStyle(p.colorIndex ?? playerIndex)}">${escapeHtml(p.name.slice(0, 1))}</div>
          <span class="conn-dot ${connected ? "on" : "off"}" title="${connected ? (p.isAI ? "電腦" : "已連線") : "已斷線"}" aria-label="${connected ? (p.isAI ? "電腦" : "已連線") : "已斷線"}"></span>
        </div>
        <div class="seat-meta">
          <div class="nm-row">
            <span class="nm">${escapeHtml(p.name)}${isMe ? "（你）" : ""}</span>
            ${leadTag ? `<span class="seat-lead">${leadTag}</span>` : ""}
            ${thinking ? `<span class="seat-thinking">思考中</span>` : ""}
          </div>
          ${bidLine.html}
          <div class="seat-sub">${st ? `<span class="st">${escapeHtml(st)}</span>` : ""}${!bidding && v.phase !== "roundResult" && v.phase !== "gameOver" && v.phase !== "lobby" ? handStackHTML(p.handCount) : ""}<span class="sc">${p.score} 分</span></div>
        </div>
      </div>
    </div>`;
  }).join("");

  let center = "";
  const hasCards = (v.trick || []).length > 0;
  if (v.phase === "trickResult") center = "";
  else if (destroyed) center = `<div class="table-center void">本回合作廢，無人獲勝</div>`;
  else if (!hasCards && bidding) center = `<div class="table-center dim">正在預測</div>`;
  else if (!hasCards) center = `<div class="table-center dim">本回合尚未出牌</div>`;
  else center = "";

  const led = ledSuitActive(v);
  const suitClass = led ? ` suit-${led}` : "";
  if (state.dealingKey && bidding) {
    center = `<div class="table-center dim">正在派牌</div>`;
  }
  return `<div class="circle-wrap">
    <div class="circle-table n-${n} ${destroyed ? "destroyed" : ""}" role="group" aria-label="牌桌，出牌順序順時針">
      <div class="table-felt felt-rich${suitClass}">${tableArrowsSVG()}${center}</div>
      ${seats}
      ${dealOverlayHTML(v)}
    </div>
  </div>`;
}


function isVoidCausePlay(played) {
  const special = played?.card?.special;
  return special === "kraken" || special === "whiteWhale";
}

function trickResultFeaturedPlays(v) {
  const trick = v?.trick || [];
  if (v.lastTrickDestroyed) return trick.filter(isVoidCausePlay);
  if (v.lastWinnerIndex == null) return [];
  return trick.filter((p) => p.playerIndex === v.lastWinnerIndex);
}

function trickResultOverlayHTML(v) {
  if (!v || v.phase !== "trickResult" || !v.showTrickExplanation) return "";
  maybeWinBuzz(v);
  const meIndex = (v.players || []).findIndex((p) => p.id === v.yourId);
  const mine = !v.lastTrickDestroyed && meIndex >= 0 && meIndex === v.lastWinnerIndex;
  let title;
  if (v.lastTrickDestroyed) title = "本回合作廢";
  else if (mine) title = "你贏得本回合";
  else {
    const winner = (v.players || [])[v.lastWinnerIndex];
    title = `${winner?.name || "有人"}贏得本回合`;
  }
  const whyText = v.lastTrickExplanation || v.statusMessage || "";
  const why = whyText ? `<p class="trick-result-why">${escapeHtml(whyText)}</p>` : "";
  const details = (!v.lastTrickDestroyed && (v.lastTrickDetails || []).length)
    ? `<div class="bonus-banner" role="status">${(v.lastTrickDetails || []).map((d) => `<span class="bonus-chip">${escapeHtml(d)}</span>`).join("")}</div>`
    : "";
  const featured = trickResultFeaturedPlays(v);
  const cards = featured.length
    ? `<div class="trick-result-cards" aria-hidden="false">${featured.map((p) => {
        const kind = v.lastTrickDestroyed ? "void-cause" : "winner";
        const who = escapeHtml(p.playerName || (v.players || [])[p.playerIndex]?.name || "");
        return `<div class="trick-result-card" data-featured="${kind}">
          ${cardFaceHTML(p.card, { tigressAsPirate: p.tigressAsPirate, compact: true })}
          ${who ? `<div class="trick-result-card-name">${who}</div>` : ""}
        </div>`;
      }).join("")}</div>`
    : "";
  return `<div class="trick-result-overlay" role="dialog" aria-modal="false" aria-labelledby="trick-result-title">
    <div class="sheet trick-result-sheet" data-stop="1">
      ${cards}
      <div class="trick-result-copy">
        <h2 id="trick-result-title">${escapeHtml(title)}</h2>
        ${why}
        ${details}
      </div>
      <button type="button" class="btn btn-gold" data-act="continue">下一回合</button>
    </div>
  </div>`;
}

function myBidTrackHTML(v) {
  const me = (v.players || []).find((p) => p.id === v.yourId);
  if (!me || !v.bidsRevealed || me.bid == null) return "";
  if (v.phase === "bidding" || v.phase === "roundResult" || v.phase === "gameOver") return "";
  const busted = me.tricksWon > me.bid;
  let text;
  if (busted) text = `你已超出預測：叫 ${me.bid} 贏 ${me.tricksWon}`;
  else if (me.tricksWon === me.bid) text = `你：叫 ${me.bid} 贏 ${me.tricksWon}，已經夠回合`;
  else text = `你：叫 ${me.bid} 贏 ${me.tricksWon}，尚欠 ${me.bid - me.tricksWon} 回合`;
  return `<div class="my-bid-track${busted ? " busted" : ""}">${escapeHtml(text)}</div>`;
}

function scorePeekHTML(v) {
  if (!state.scorePeek || !v) return "";
  const rows = (v.players || []).map((p) => {
    const mine = p.id === v.yourId;
    let bid = "—";
    if (v.bidsRevealed && p.bid != null) bid = `叫 ${p.bid}／贏 ${p.tricksWon}`;
    else if (mine && p.hasBid && p.bid != null) bid = `你已預測 ${p.bid}`;
    else if (v.phase === "bidding") bid = p.hasBid ? "已叫" : "未叫";
    return `<tr class="${mine ? "me" : ""}"><td>${escapeHtml(p.name)}${mine ? "（你）" : ""}</td><td>${escapeHtml(bid)}</td><td><strong>${p.score}</strong></td></tr>`;
  }).join("");
  return `<div class="overlay center" data-act="close-score-peek">
    <div class="sheet" data-stop="1" data-sheet-dismiss="close-score-peek">
      ${sheetHandleHTML()}
      <h2>目前分數</h2>
      <p>此為目前的累計總分；一局結束後，才會再計算該局得失。</p>
      <div class="score-wrap">
        <table class="score-table">
          <thead><tr><th>玩家</th><th>叫／贏</th><th>總分</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <button class="btn btn-sheet" data-act="close-score-peek">返去牌桌</button>
    </div>
  </div>`;
}

function prevTrickButtonHTML(v) {
  if (!v || v.phase === "roundResult" || v.phase === "gameOver") return "";
  const prev = (v.previousTrick && v.phase !== "trickResult")
    ? `<button type="button" class="btn btn-ghost prev-trick-btn" data-act="prev-trick">上一回合</button>`
    : "";
  const log = trickLogButtonHTML(v);
  if (!prev && !log) return "";
  return `<div class="prev-trick-bar">${prev}${log}</div>`;
}

function prevTrickSheetHTML(v) {
  if (!state.prevTrickPeek || !v?.previousTrick) return "";
  const t = v.previousTrick;
  const winner = t.winnerIndex != null ? (v.players || [])[t.winnerIndex] : null;
  const winnerName = winner?.name || t.cards.find((c) => c.playerIndex === t.winnerIndex)?.playerName || "";
  let result;
  if (t.explanation) result = t.explanation;
  else if (t.destroyed) result = "本回合作廢，無人獲勝（八爪魚或白鯨）。";
  else result = `${winnerName || "有人"}贏得本回合。`;
  const plays = (t.cards || []).map((played) => {
    const mine = (v.players || [])[played.playerIndex]?.id === v.yourId;
    const name = escapeHtml(played.playerName || (v.players || [])[played.playerIndex]?.name || "");
    const won = !t.destroyed && played.playerIndex === t.winnerIndex;
    return `<div class="prev-play${won ? " won" : ""}">
      <div class="prev-who">${name}${mine ? "（你）" : ""}${won ? " · 贏" : ""}</div>
      <div class="prev-card" data-act="inspect" data-id="${escapeHtml(played.card.id)}">${cardFaceHTML(played.card, { tigressAsPirate: played.tigressAsPirate, compact: true })}</div>
    </div>`;
  }).join("");
  const details = (!t.destroyed && (t.details || []).length)
    ? `<div class="bonus-banner">${t.details.map((d) => `<span class="bonus-chip">${escapeHtml(d)}</span>`).join("")}</div>`
    : "";
  return `<div class="overlay center" data-act="close-prev-trick">
    <div class="sheet inspect-sheet" data-stop="1" data-sheet-dismiss="close-prev-trick">
      ${sheetHandleHTML()}
      <h2>上一回合</h2>
      <p>${escapeHtml(result)}</p>
      ${details}
      <div class="prev-plays">${plays}</div>
      <button class="btn btn-sheet" data-act="close-prev-trick">取消</button>
    </div>
  </div>`;
}

function podiumHTML(v) {
  const players = [...(v.players || [])].sort((a, b) => b.score - a.score || 0);
  if (!players.length) return "";
  let lastScore = null;
  let lastPlace = 0;
  let seen = 0;
  const rows = players.map((p) => {
    seen += 1;
    if (lastScore === null || p.score !== lastScore) {
      lastPlace = seen;
      lastScore = p.score;
    }
    const mine = p.id === v.yourId;
    const label = lastPlace === 1 ? "冠軍" : lastPlace === 2 ? "亞軍" : lastPlace === 3 ? "季軍" : `第 ${lastPlace} 名`;
    return `<div class="podium-row place-${lastPlace}${mine ? " you" : ""}">
      <span class="podium-place">${label}</span>
      <span class="podium-name">${escapeHtml(p.name)}${mine ? "（你）" : ""}</span>
      <span class="podium-score">${p.score} 分</span>
    </div>`;
  }).join("");
  return `<div class="podium" role="list">${rows}</div>`;
}

function confirmBarHTML(v) {
  if (state.inspect) return "";
  if (!v.isMyTurn || v.phase !== "playing" || !state.selectedCardId) return "";
  const card = (v.myHand || []).find((c) => c.id === state.selectedCardId);
  if (!card) return "";
  const name = card.special
    ? (SPECIAL_INFO[card.special]?.chineseName || "")
    : `${SUIT_INFO[card.suit]?.shortName || ""}${card.rank}`;
  if (card.special === "tigress") {
    return `<div class="confirm-bar">
      <p>已選擇<strong>母老虎</strong>。請宣布其身分，確定後方會出牌。</p>
      <div class="confirm-actions">
        <button class="btn btn-sheet" data-act="cancel-play">取消</button>
        <button class="btn btn-gold" data-act="confirm-tig-pirate">確定作海盜打出</button>
        <button class="btn btn-ink" data-act="confirm-tig-escape">確定作逃脫打出</button>
      </div>
    </div>`;
  }
  return `<div class="confirm-bar">
    <p>已選擇<strong>${escapeHtml(name)}</strong>。確定後方會出牌。</p>
    <div class="confirm-actions">
      <button class="btn btn-sheet" data-act="cancel-play">取消</button>
      <button class="btn btn-gold" data-act="confirm-play">確定出牌</button>
    </div>
  </div>`;
}

function renderTable() {

  const v = state.view;
  if (!v) return renderHome();
  const me = v.players?.find((p) => p.id === v.yourId);
  const bidding = v.phase === "bidding";
  const myBid = me?.bid;
  const alreadyBid = bidding && me?.hasBid;
  if (!bidding) state.editingBid = false;

  let bidPanel = "";
  if (bidding) {
    const n = v.cardsDealt;
    const editing = alreadyBid && state.editingBid;
    const btns = Array.from({ length: n + 1 }, (_, i) => {
      const on = state.bidValue === i ? "on" : "";
      const zero = i === 0 ? " bid-zero" : "";
      const label = i === 0 ? `<span class="bid-n">0</span><span class="bid-cue">真男人</span>` : String(i);
      return `<button type="button" class="${on}${zero}" data-act="bid-pick" data-n="${i}">${label}</button>`;
    }).join("");
    const bidCount = (v.players || []).filter((p) => p.hasBid).length;
    const bidTotal = (v.players || []).length;
    const waitingBid = (v.players || []).filter((p) => !p.hasBid);
    const waitingHTML = waitingBid.length
      ? ("<div class=\"bid-wait\" aria-live=\"polite\"><span>尚待</span> " + waitingBid.map((p) => "<span class=\"bid-wait-name\">" + escapeHtml(p.name) + (p.id === v.yourId ? "（你）" : "") + "</span>").join("") + "</div>")
      : "<p class=\"bid-wait done\">全員已完成預測。</p>";
    const progress = `<p class="bid-progress">已預測 ${bidCount}／${bidTotal} 人</p>${waitingHTML}`;
    if (alreadyBid && !editing) {
      bidPanel = `<div class="bid-panel">
      <h3>已完成預測，等候其他玩家</h3>
      ${progress}
      <p>你已預測 ${myBid} 回合。須待全員完成後，方可看到他人的預測。揭曉之前仍可更改。</p>
      <button type="button" class="btn btn-sheet" data-act="bid-edit">更改預測</button>
    </div>`;
    } else {
      const submitLabel = state.bidValue == null
        ? "請先選擇預測的回合數目"
        : (alreadyBid ? `確定改為預測 ${state.bidValue} 回合` : `確定預測 ${state.bidValue} 回合`);
      const needFirstBid = !alreadyBid;
      const pulsePick = needFirstBid && state.bidValue == null;
      const pulseConfirm = needFirstBid && state.bidValue != null;
      bidPanel = `<div class="bid-panel">
      <h3>${alreadyBid ? "更改預測的回合數目？" : "預測會贏幾多回合？"}</h3>
      ${progress}
      <p>${alreadyBid ? `目前已預測 ${myBid} 回合。更改後仍須等候其他玩家一併揭曉。` : `請先查看手牌，再預測 0 至 ${n} 回合。須待全員完成後，方可看到他人的預測。`}</p>
      <p class="bid-hint">${escapeHtml(bidHint(n, state.bidValue))}</p>
      <div class="bid-grid${pulsePick ? " bid-need-pick" : ""}">${btns}</div>
      <div class="confirm-actions">
        ${alreadyBid ? `<button type="button" class="btn btn-sheet" data-act="bid-edit-cancel">不更改</button>` : ""}
        <button class="btn btn-gold${pulseConfirm ? " bid-need-confirm" : ""}" data-act="bid-submit" ${state.bidValue == null ? "disabled" : ""}>${submitLabel}</button>
      </div>
    </div>`;
    }
    if (state.dealingKey && !alreadyBid) bidPanel = "";
  }

    const legal = new Set(v.legalCardIds || []);
  const canPlay = v.isMyTurn && v.phase === "playing";
  const handCards = sortHand(v.myHand || []);
  const overlap = handOverlap(handCards.length);
  const dealKey = `${v.round}:${handCards.map((c) => c.id).join(",")}`;
  let dealing = false;
  let dealBaseMs = 0;
  if (handCards.length) {
    if (dealKey !== state.lastDealtKey) {
      state.lastDealtKey = dealKey;
      if (v.phase === "bidding") {
        state.dealingKey = dealKey;
        state.dealStartedAt = performance.now();
        playDealFlutter(handCards.length);
        dealing = true;
      } else {
        state.dealingKey = "";
      }
    } else if (state.dealingKey === dealKey) {
      const elapsed = performance.now() - state.dealStartedAt;
      const total = dealAnimTotal(v.cardsDealt || handCards.length, (v.players || []).length);
      if (elapsed < total) {
        dealing = true;
        dealBaseMs = -elapsed;
      } else {
        state.dealingKey = "";
      }
    }
  }
  if (dealing) {
    const elapsed = performance.now() - state.dealStartedAt;
    const total = dealAnimTotal(v.cardsDealt || handCards.length, (v.players || []).length);
    clearTimeout(state.dealTimer);
    state.dealTimer = setTimeout(() => {
      state.dealingKey = "";
      render();
    }, Math.max(16, total - elapsed));
  }
  if (dealing && !alreadyBid) bidPanel = "";
  const canBidNow = bidding && !(alreadyBid && !state.editingBid);
  if (state.handCollapsed && ((canPlay && v.phase === "playing") || canBidNow)) {
    state.handCollapsed = false;
  }
    const handTray = `<div class="hand-tray">
    <div class="hand-label">手牌 ${handCards.length} 張</div>
    <div class="hand-tray-mid">${yourTurnHintHTML(v)}</div>
    ${followSuitHintHTML(v)}
  </div>`;
  const hand = `<div class="hand-scroll"><div class="hand${dealing ? " dealing" : ""}">${handCards
    .map((c, i) => {
      const isLegal = canPlay && legal.has(c.id);
      const dim = canPlay && !legal.has(c.id);
      const selected = isLegal && state.selectedCardId === c.id;
      const why = !isLegal ? cardPlayWhy(c, v) : "";
      const dealCls = dealing ? " deal-in" : "";
      const style = `style="margin-right:${i === handCards.length - 1 ? 0 : overlap}px;z-index:${selected ? 40 : i};--deal-i:${i};--deal-base:${dealBaseMs}ms"`;
      const inner = cardFaceHTML(c, { dimmed: dim });
      let tag = "";
      if (isLegal && v.ledSuit) {
        tag = c.special
          ? `<span class="card-tag special">特殊</span>`
          : (c.suit === v.ledSuit ? `<span class="card-tag follow">跟</span>` : "");
      }
      if (handCards.length === 1 && (v.phase === "playing" || v.phase === "choosingTigress" || v.phase === "trickResult")) {
        tag += `<span class="card-tag last">最後</span>`;
      }
      const shaking = !isLegal && state.shakeCardId === c.id ? " illegal-shake" : "";
      const bendtMine = v.pendingAbility?.isMine && v.pendingAbility.id === "bendt";
      if (bendtMine) {
        const picked = state.bendtDiscardIds.includes(c.id);
        return `<div class="sk-wrap${picked ? " selected" : ""} playable bendt-pick${dealCls}" ${style.replace(`z-index:${selected ? 40 : i}`, `z-index:${picked ? 40 : i}`)}>
          <button class="sk-play" data-act="inspect" data-id="${escapeHtml(c.id)}">${inner.replace("sk-card ", `sk-card legal ${picked ? "picked " : ""}`)}</button>
          ${picked ? `<span class="card-tag special">棄</span>` : ""}${tag}
        </div>`;
      }
      if (isLegal) {
        return `<div class="sk-wrap${selected ? " selected" : ""} playable${dealCls}" ${style}>
          <button class="sk-play" data-act="inspect" data-id="${escapeHtml(c.id)}">${inner.replace("sk-card ", `sk-card legal ${selected ? "picked " : ""}`)}</button>
          ${tag}
        </div>`;
      }
      return `<div class="sk-wrap inspect-only${dim ? " unplayable" : ""}${dealCls}${shaking}" ${style}>
        <button class="sk-play" data-act="inspect" data-id="${escapeHtml(c.id)}" data-why="${escapeHtml(why)}">${inner}</button>
              </div>`;
    })
    .join("")}</div></div>`;

  const confirmBar = confirmBarHTML(v);
  const ledClass = ledSuitActive(v);

  return `
    ${bannerHTML()}
    <div class="screen table-screen${ledClass ? ` led-${ledClass}` : ""}">
      ${flourishBannerHTML()}
      ${openingDrawHTML(v)}
      <div class="table-header">
        <div class="header-left">
          <button class="btn-text" data-act="leave">離開</button>
          ${muteToggleHTML()}
          ${coinChipHTML()}
          ${connChipHTML()}
        </div>
        <div class="center">
          <div class="round">第 ${v.round} 局／${totalRounds(v)}</div>
          ${roundRailHTML(v)}
          <div class="sub">${(() => {
            const total = v.tricksTotal || v.cardsDealt;
            if (v.phase === 'bidding') return '各 ' + v.cardsDealt + ' 張 · 正在預測';
            if (v.phase === 'roundResult' || v.phase === 'gameOver') return '各 ' + v.cardsDealt + ' 張 · 局滿';
            return '第 ' + (v.trickNumber || 1) + '／' + total + ' 回合';
          })()}</div>
        </div>
        <div class="header-actions">
          <button class="btn-text" data-act="score-peek">分數</button>
          <button class="btn-text" data-act="card-legend">牌義</button>
          <button class="btn-text" data-act="rules">規則</button>
        </div>
      </div>
      <div class="table-top-slot">${bidTotalChipHTML(v)}${tableCuesRowHTML(v)}</div>
      ${circleTableHTML(v)}
      <div class="table-dock">
        <div class="dock-status-row"></div>
        <div class="error-line">${escapeHtml(state.error)}</div>
        ${bidPanel}
        ${confirmBar}
        ${handTray}
        ${hand}
      </div>
      ${trickResultOverlayHTML(v)}
      ${likeButtonHTML(v)}
    </div>
    ${v.pendingTigress ? tigressHTML() : ""}
    ${pirateAbilityHTML(v)}
    ${v.phase === "roundResult" || v.phase === "gameOver" ? scoreHTML(v) : ""}
    ${scorePeekHTML(v)}
    ${prevTrickSheetHTML(v)}
    ${trickLogSheetHTML(v)}
    ${inspectHTML()}
    ${leaveConfirmHTML()}${showCodeHTML(v.code)}
    ${likeOverlayHTML()}
    ${roundSplashHTML()}
    ${confettiHTML()}
    ${toastHTML()}
  `;
}

function handOverlap(count) {
  if (count <= 1) return 0;
  const scale = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--match-scale")) || 1;
  const width = Math.min(520, window.innerWidth) - 32;
  const card = (window.innerWidth >= 700 ? 84 : 76) * scale;
  const need = card * count;
  if (need <= width) return 8;
  const overlap = -Math.ceil((need - width) / (count - 1));
  return Math.max(overlap, -(card - 38 * scale));
}


function pirateAbilityArt(ab) {
  const card = { id: `ability-${ab.id}`, special: "pirate", copyIndex: ab.copyIndex ?? 0 };
  return `<div class="pirate-ability-art">${cardFaceHTML(card)}</div>`;
}

function pirateAbilityHTML(v) {
  const ab = v?.pendingAbility;
  if (!v?.showPirateAbility || !ab) return "";
  const title = escapeHtml(ab.chineseName || "");
  const skill = escapeHtml(pirateSkillBlurb(ab) || "");
  const art = ab.id === "juanita" ? "" : pirateAbilityArt(ab);
  if (!ab.isMine) {
    return `<div class="pirate-ability-overlay" role="status">
      <div class="pirate-ability-card${ab.id === "juanita" ? " juanita-box" : ""}">
        <div class="pirate-ability-kicker">海盜能力</div>
        ${art}
        <h2>${title}</h2>
        ${skill ? `<p class="pirate-ability-skill">${skill}</p>` : ""}
        <p>請待${escapeHtml(ab.playerName || "對手")}使用「${title}」。</p>
      </div>
    </div>`;
  }
  let body = "";
  if (ab.id === "rosie") {
    const btns = (v.players || []).map((p, i) => {
      const mine = p.id === v.yourId;
      return `<button type="button" class="btn ${mine ? "btn-gold" : "btn-sheet"}" data-act="pirate-rosie" data-index="${i}">${escapeHtml(p.name)}${mine ? "（你）" : ""}</button>`;
    }).join("");
    body = `<p>請指定下一回合的先出者（包括你自己）。</p><div class="pirate-ability-actions">${btns}</div>`;
  } else if (ab.id === "bendt") {
    const n = state.bendtDiscardIds.length;
    const drawn = ab.drawnCount ?? 2;
    body = `<p>已從餘牌加抽 ${drawn} 張。請從手牌選擇兩張棄回（${n}／2）。</p>
      <div class="pirate-ability-actions">
        <button type="button" class="btn btn-gold" data-act="pirate-bendt-confirm" ${n === 2 ? "" : "disabled"}>確定棄牌</button>
      </div>`;
  } else if (ab.id === "rascal") {
    body = `<p>請選擇旁注 0、10 或 20 分。本局預測正確則加上該分，否則扣除。</p>
      <div class="pirate-ability-actions">
        <button type="button" class="btn btn-sheet" data-act="pirate-rascal" data-bet="0">0 分</button>
        <button type="button" class="btn btn-gold" data-act="pirate-rascal" data-bet="10">10 分</button>
        <button type="button" class="btn btn-gold" data-act="pirate-rascal" data-bet="20">20 分</button>
      </div>`;
  } else if (ab.id === "juanita") {
    const cards = ab.undealtCards || [];
    const grid = cards.length
      ? `<div class="juanita-grid">${cards.map((c) => `<div class="juanita-card">${cardFaceHTML(c)}</div>`).join("")}</div>`
      : `<p>本局已無尚未發出的牌。</p>`;
    body = `<p>以下為本局尚未發出的牌，僅你可見。</p>${grid}
      <div class="pirate-ability-actions"><button type="button" class="btn btn-gold" data-act="pirate-juanita-done">閱畢</button></div>`;
  } else if (ab.id === "harry") {
    const bid = ab.bid ?? 0;
    const max = ab.cardsDealt ?? bid;
    const minus = bid <= 0 ? "disabled" : "";
    const plus = bid >= max ? "disabled" : "";
    body = `<p>目前的預測為 ${bid}。可將預測加一、減一，或維持不變。</p>
      <div class="pirate-ability-actions">
        <button type="button" class="btn btn-sheet" data-act="pirate-harry" data-delta="-1" ${minus}>−1</button>
        <button type="button" class="btn btn-gold" data-act="pirate-harry" data-delta="0">不變</button>
        <button type="button" class="btn btn-sheet" data-act="pirate-harry" data-delta="1" ${plus}>+1</button>
      </div>`;
  } else {
    body = `<p class="pirate-ability-skill">${skill || "請使用此海盜能力。"}</p>`;
  }
  return `<div class="pirate-ability-overlay" role="dialog" aria-label="海盜能力">
    <div class="pirate-ability-card${ab.id === "juanita" ? " juanita-box" : ""}">
      <div class="pirate-ability-kicker">海盜能力</div>
      ${art}
      <h2>${title}</h2>
      ${body}
    </div>
  </div>`;
}

function tigressHTML() {
  return `<div class="overlay center">
    <div class="sheet">
      <h2>母老虎如何打出？</h2>
      <p>母老虎為須即時宣布身分的特殊牌：打出時須選擇作海盜或逃脫。並無第三種打法，亦無須跟花。</p>
      <div class="tig-choices">
        <button class="btn btn-gold" data-act="tig-pirate">作海盜打出</button>
        <p class="tig-explain">與普通海盜相同，可以爭奪回合；若捕獲人魚（且本回合沒有海賊王），預測正確時尚可獲得獎勵。</p>
        <button class="btn btn-ink" data-act="tig-escape">作逃脫打出</button>
        <p class="tig-explain">與逃脫相同，通常不會贏得回合。已達預測、不欲再取回合時可如此打出。</p>
      </div>
      <button class="btn btn-sheet" data-act="tig-cancel" style="width:100%">取消，改選其他牌</button>
    </div>
  </div>`;
}

function scoreHTML(v) {
  const latest = v.scores?.[v.scores.length - 1];
  const over = v.phase === "gameOver";
  if (over) {
    const key = `over:${v.round}:${(v.players || []).map((p) => p.score).join(",")}`;
    if (state.seenGameOverKey !== key) {
      state.seenGameOverKey = key;
      haptic(28);
    }
    const me = (v.players || []).find((p) => p.id === v.yourId);
    const myScore = me?.score ?? 0;
    let coinLine = "";
    if (v.coinAward) {
      const raw = v.coinAward.score;
      const coins = v.coinAward.coins;
      const bal = v.coinAward.balance;
      coinLine = `<p class="coin-award">獲得 <strong>${coins}</strong> 金幣${raw < 0 ? "（負分按零計算）" : ""}` +
        (bal != null ? `（現時共 ${bal}）` : "") + "。</p>";
    } else if (state.account) {
      coinLine = `<p class="coin-award">完場金幣將記入你的帳號。</p>`;
    }
    const hostBtns = v.youAreHost
      ? `<div class="actions">
        <button class="btn btn-ink" data-act="back-lobby">返回大廳</button>
        <button class="btn btn-gold" data-act="play-again">再來一場</button>
      </div>`
      : `<div class="actions">
        <button class="btn btn-ink" data-act="guest-home">返回主頁</button>
        <button class="btn btn-gold" data-act="guest-again">再來一場</button>
      </div>`;
    return `<div class="overlay center">
    <div class="sheet">
      <h2>完場結算</h2>
      <p>${escapeHtml(v.statusMessage || "")}</p>
      ${podiumHTML(v)}
      <p class="settle-total">三局合計，你的總分為 <strong>${myScore}</strong> 分。</p>
      ${coinLine}
      <div class="actions"><button type="button" class="btn btn-ghost" data-act="share-results">分享戰績</button></div>
      ${hostBtns}
    </div>
  </div>`;
  }
  const meRow = (latest?.rows || []).find((r) => r.playerId === v.yourId);
  const rows = (latest?.rows || [])
    .map((r) => {
      const made = r.bid === r.taken;
      const mine = r.playerId === v.yourId;
      return `<tr class="${mine ? "me" : ""}">
        <td>${escapeHtml(r.playerName)}${mine ? "（你）" : ""}</td>
        <td>${r.bid}／${r.taken}<span class="made-tag ${made ? "ok" : "bad"}">${made ? "正確" : "錯誤"}</span></td>
        <td class="${r.bidPoints < 0 ? "neg" : r.bidPoints > 0 ? "pos" : ""}">${signed(r.bidPoints)}</td>
        <td>${r.bonus === 0 ? "–" : "+" + r.bonus}${r.rascalPoints ? `　旁注 ${signed(r.rascalPoints)}` : ""}</td>
        <td class="${r.roundTotal < 0 ? "neg" : r.roundTotal > 0 ? "pos" : ""}">${signed(r.roundTotal)}</td>
        <td><strong>${r.runningTotal}</strong></td>
      </tr>`;
    })
    .join("");
  let mineSummary = "";
  if (meRow) {
    const made = meRow.bid === meRow.taken;
    const busted = meRow.taken > meRow.bid;
    const kicker = made ? "預測正確" : busted ? "超出預測" : "未達預測";
    mineSummary = `<div class="score-hero ${made ? "made" : busted ? "missed bust" : "missed short"}">
      <div class="hero-kicker">${kicker}</div>
      <p>你預測 ${meRow.bid}、贏得 ${meRow.taken}，叫牌分 ${signed(meRow.bidPoints)}${meRow.bonus ? `，獎勵 +${meRow.bonus}` : ""}${meRow.rascalPoints ? `，旁注 ${signed(meRow.rascalPoints)}` : ""}，本局 ${signed(meRow.roundTotal)}</p>
      <div class="hero-total">總分 <strong>${meRow.runningTotal}</strong></div>
      ${over && v.coinAward ? `<p class="coin-award">完場金幣：${v.coinAward.score < 0 ? "負分按零計算" : `總分 ${v.coinAward.score}`}，獲得 <strong>${v.coinAward.coins}</strong> 金幣${v.coinAward.balance != null ? `（現時共 ${v.coinAward.balance}）` : ""}。</p>` : (over && state.account ? `<p class="coin-award">完場金幣將記入你的帳號。</p>` : "")}
    </div>`;
  }
  const hostBtns = v.youAreHost
    ? `<div class="actions">
        <button class="btn btn-ink" data-act="back-lobby">返回大廳</button>
        <button class="btn btn-gold" data-act="play-again">再來一場</button>
      </div>`
    : `<p>等房主決定再開一場定返回大廳。</p>`;
  const nextLabel = v.round >= totalRounds(v) ? "查看總分" : "下一局";
  const waiting = v.continueWaitingNames || [];
  const needed = v.continueNeeded || [];
  const ready = v.continueReady || [];
  const meReady = ready.includes(v.yourId);
  let continueBtn;
  if (over) continueBtn = "";
  else if (meReady && waiting.length) {
    continueBtn = `<p class="start-hint">你已閱畢（${ready.length}/${needed.length}），尚待 ${waiting.map(escapeHtml).join("、")}。</p>
      <button class="btn btn-ghost" disabled>已閱畢</button>`;
  } else if (meReady) {
    continueBtn = `<button class="btn btn-ghost" disabled>已閱畢</button>`;
  } else {
    const waitNote = needed.length > 1 ? `<p class="start-hint">須待全員閱畢，方會進入${v.round >= totalRounds(v) ? "總分" : "下一局"}。</p>` : "";
    continueBtn = `${waitNote}<button class="btn btn-gold" data-act="continue">${nextLabel}</button>`;
  }
  return `<div class="overlay center">
    <div class="sheet">
      <h2>${over ? "最終分數" : `第 ${v.round} 局結果`}</h2>
      ${over ? `<p>${escapeHtml(v.statusMessage || "")}</p>${podiumHTML(v)}` : ""}
      ${mineSummary}
      <div class="score-wrap">
        <table class="score-table">
          <thead><tr><th>玩家</th><th>叫／贏</th><th>叫牌分</th><th>獎勵</th><th>本局</th><th>總分</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${over ? `<div class="actions"><button type="button" class="btn btn-ghost" data-act="share-results">分享戰績</button></div>` : ""}
      ${over ? hostBtns : continueBtn}
    </div>
  </div>`;
}

function renderRules() {
  const fig = (file, caption) =>
    `<figure class="rules-card"><img src="/cards/${file}.webp?v=c37" alt="${caption}" width="784" height="1100" /><figcaption>${caption}</figcaption></figure>`;
  const row = (...items) => `<div class="rules-card-row">${items.join("")}</div>`;
  return `
    ${bannerHTML()}
    <div class="screen rules-screen">
      <div class="topbar">
        <button class="btn-text" data-act="close-rules">返回</button>
        <h2>規則</h2>
        <span></span>
      </div>
      <div class="rules-page" style="color:var(--cream)">
        <h2 style="color:var(--gold-soft);margin:0 0 12px">海賊王規則</h2>

        <h3 style="color:var(--gold)">玩法</h3>
        <p>本遊戲共三局。第一局各發六張，第二局各發七張，第三局各發八張。</p>
        <p>發牌後，各人同時預測自己將贏得的回合數目。須待全員完成後，方可看到他人的預測。預測正確則得分；錯誤則扣分。預測為零，表示該局不打算贏得任何回合。</p>

        <h3 style="color:var(--gold)">牌張</h3>
        <p>本版本使用 74 張家規組牌。黃（寶藏箱）、綠（鸚鵡）、紫（海盜地圖）各 1–14；黑（骷髏旗）為王牌，1–13 各一張，另有黑 14 兩張。特殊牌為逃脫五張、海盜五張、人魚兩條、母老虎兩張、海賊王、八爪魚與白鯨各一張。</p>
        ${row(fig("yellow-14", "黃 14 寶藏箱"), fig("green-14", "綠 14 鸚鵡"), fig("purple-14", "紫 14 海盜地圖"), fig("black-14", "黑 14 骷髏旗"))}
        <p>特殊牌可隨時打出，無須跟花。對局中可開啟「牌義」查閱。</p>
        ${row(fig("escape", "逃脫"), fig("pirate-0", "海盜"), fig("mermaid-0", "人魚"), fig("tigress-0", "母老虎"), fig("skullKing", "海賊王"), fig("kraken", "八爪魚"), fig("whiteWhale", "白鯨"))}
        <p><strong>逃脫</strong>通常不會贏得回合。<strong>海盜</strong>大於人魚及數字牌。<strong>人魚</strong>大於數字牌，並可捕獲海賊王。<strong>海賊王</strong>大於海盜，但會被人魚捕獲。<strong>母老虎</strong>打出時須宣布作海盜或逃脫。<strong>八爪魚</strong>使本回合作廢，無人獲勝。<strong>白鯨</strong>使特殊牌作廢，由點數最高的數字牌獲勝。</p>

        <h3 style="color:var(--gold)">出牌</h3>
        <p>首張有花色的牌，決定本回合須跟的花色。若你打出數字牌，且手中持有該花，則必須跟出。特殊牌不受此限。黑色骷髏旗大於其他三色數字牌。</p>
        <p>若以逃脫或「母老虎作逃脫」領出，則其後第一張數字牌才定花。若以人魚、海盜、海賊王、「母老虎作海盜」、八爪魚或白鯨領出，本回合無須跟花。花色既定之後，即使再出白鯨，其後的數字牌仍須跟已定花色。</p>

        <h3 style="color:var(--gold)">勝負</h3>
        <p>人魚可捕獲海賊王。海賊王大於海盜。海盜大於人魚及所有數字牌。同為海盜或同為人魚時，先出者獲勝。三者同時出現時，必為人魚獲勝，且只計算人魚捕獲海賊王的獎勵。全部為逃脫時，由先出者獲勝。</p>
        <p>八爪魚使本回合作廢：無人獲勝，亦不計捕獲獎勵。下一回合由「若未出八爪魚則會獲勝的玩家」先出。</p>
        <p>白鯨使特殊牌全部作廢。數字牌不論花色與王牌，以點數最高者獲勝；點數相同則先出者勝。若本回合沒有數字牌，則回合作廢，下一回合由打出白鯨者先出。白鯨之下由數字牌獲勝時，仍可計算 14 點獎勵，但不計捕獲獎勵。</p>
        <p>同一回合若既有八爪魚又有白鯨，以較後打出的獸牌為準，先出者視作逃脫。一局最後一個回合作廢時，該局即告結束，該回合無人獲勝。因此，一局實際贏得的回合，可能少於發牌張數。預測為零時，仍按該局張數加減十分。</p>

        <h3 style="color:var(--gold)">海盜能力</h3>
        <p>若以具名海盜親自贏得該回合，且該回合不是該局最後一個回合，即可立即使用該能力。只捕獲對手打出的海盜，並不觸發。能力須立即使用，不得留至下一局。母老虎作海盜打出時，並無獨特能力。</p>
        ${row(fig("pirate-0", "修正預測"), fig("pirate-1", "察看餘牌"), fig("pirate-2", "指名先手"), fig("pirate-3", "額外押注"), fig("pirate-4", "抽二棄二"))}
        <p><strong>修正預測</strong>：可將自己的預測加一、減一，或維持不變。</p>
        <p><strong>察看餘牌</strong>：可私下查看本局尚未發出的牌。</p>
        <p><strong>指名先手</strong>：可指定任一玩家（包括自己）為下一回合先出者。</p>
        <p><strong>額外押注</strong>：可旁注 0、10 或 20 分。預測正確則加上該分，否則扣除。</p>
        <p><strong>抽二棄二</strong>：從剩餘未發的牌加抽兩張，再從手牌棄回兩張。</p>

        <h3 style="color:var(--gold)">計分</h3>
        <p>預測一回合或以上且正確：每贏得一回合得 20 分。不正確：相差幾個回合，即扣 10 分乘以相差回合數。</p>
        <p>預測為零且確實未贏任何回合：得 10 分乘以該局張數。一旦贏得任何回合，則扣除同樣分數。</p>
        <p>獎勵只在預測正確時計算：普通 14 各 +10，黑色 14 +20，由該回合勝者取得；海盜捕獲人魚每條 +20；海賊王捕獲海盜每個 +30；人魚捕獲海賊王 +40。</p>

        <h3 style="color:var(--gold)">本版本</h3>
        <p>採用 2021 年起 Grand Prix 規則，包括八爪魚與白鯨。組牌為官方 72 張基本套，另加一張黑 14 與一張母老虎，共 74 張。本桌固定五人。計分與勝負規則仍依官方。暫不包括贓物牌。</p>
      </div>
    </div>
  `;
}

function render() {
  const screen = state.screen;
  const prevScreen = app.dataset.screen || "";
  let html;
  if (screen === "rules") html = renderRules();
  else if (screen === "lobby") html = renderLobby();
  else if (screen === "play") html = renderTable();
  else html = renderHome();
  app.innerHTML = rotateHintHTML() + html;
  app.dataset.screen = screen;
  if (prevScreen && prevScreen !== screen) {
    app.querySelector(".screen")?.classList.add("screen-in");
  }
  if (screen === "play") applyFlyAnim(state.view);
  bindCardDrag();
  bindCodeBoxes();
  bindSheetSwipe();
  scrollPlayableIntoView();
  restorePrivateFields();
  syncWakeLock();
}

async function boot() {
  try {
    const info = await fetch("/api/info").then((r) => r.json());
    if (info?.lanUrls && (location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      state.lanUrls = info.lanUrls;
    }
  } catch {
    // offline until ws connects
  }
  if (pathCode()) state.joinCode = pathCode();
  bindKeyboardInset();
  await loadAccount();
  render();
  const resumeToken = state.token;
  const resumeCode = savedRoomCode();
  const wantResume = !!(resumeToken && resumeCode);
  if ((state.accountToken || wantResume) && !state.ws) {
    connect({
      onOpen() {
        if (state.accountToken) send({ type: "auth", token: state.accountToken });
        if (wantResume) send({ type: "reconnect", token: resumeToken });
      },
    });
  }
}

boot();
window.addEventListener("resize", () => {
  if (state.screen === "play" || phoneLandscape() || document.querySelector(".rotate-hint")) render();
});
window.addEventListener("orientationchange", () => render());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") releaseWakeLock();
  else syncWakeLock();
});
window.addEventListener("pagehide", () => {
  releaseWakeLock();
});
