/** Duration window for a just-played card animation (special slam is 1.28s). */
export const PLAY_ANIM_MS = 1500;

export function createPlayAnimState() {
  return {
    trickAnimReady: false,
    seenTrickCardIds: new Set(),
    playAnimStartedAt: new Map(),
  };
}

export function resetPlayAnim(s) {
  s.trickAnimReady = false;
  s.seenTrickCardIds = new Set();
  s.playAnimStartedAt = new Map();
}

/**
 * On first sight of an already-in-progress trick, mark current cards as seen
 * so they do not replay. An empty trick clears seen cards for the next one.
 */
export function syncTrickAnim(s, trickIds) {
  const ids = (trickIds || []).filter(Boolean);
  if (!ids.length) {
    s.seenTrickCardIds = new Set();
    s.playAnimStartedAt = new Map();
    return;
  }
  if (!s.trickAnimReady) {
    s.seenTrickCardIds = new Set(ids);
    s.trickAnimReady = true;
  }
}

/**
 * Only the card that was just played should animate.
 * Already-seen cards (including the previous player's card) never restart.
 * If the table re-renders mid-animation, the in-progress card keeps the class
 * with a negative delay so the animation continues instead of replaying.
 */
export function justPlayedInfo(s, cardId, now = Date.now()) {
  if (!cardId) return { animate: false, delayMs: 0, first: false };
  if (!s.playAnimStartedAt) s.playAnimStartedAt = new Map();
  if (!s.seenTrickCardIds) s.seenTrickCardIds = new Set();
  if (s.playAnimStartedAt.has(cardId)) {
    const elapsed = now - s.playAnimStartedAt.get(cardId);
    if (elapsed >= PLAY_ANIM_MS) return { animate: false, delayMs: 0, first: false };
    return { animate: true, delayMs: -elapsed, first: false };
  }
  if (s.seenTrickCardIds.has(cardId)) {
    return { animate: false, delayMs: 0, first: false };
  }
  s.seenTrickCardIds.add(cardId);
  s.playAnimStartedAt.set(cardId, now);
  return { animate: true, delayMs: 0, first: true };
}
