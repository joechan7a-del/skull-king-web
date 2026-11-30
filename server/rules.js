/** Skull King 2021+ Grand Prix rules, including 八爪魚 and 白鯨 (no Loot cards).
 *  The house deck is the official 72 plus a second black 14 and a second Tigress.
 */

export const SUITS = ["yellow", "green", "purple", "black"];

export const SUIT_INFO = {
  yellow: { chineseName: "寶藏箱", shortName: "黃" },
  green: { chineseName: "鸚鵡", shortName: "綠" },
  purple: { chineseName: "海盜地圖", shortName: "紫" },
  black: { chineseName: "骷髏旗", shortName: "黑", trump: true },
};

export const SPECIALS = ["escape", "pirate", "mermaid", "tigress", "skullKing", "kraken", "whiteWhale"];

export const SPECIAL_INFO = {
  escape: { chineseName: "逃脫", count: 5 },
  pirate: { chineseName: "海盜", count: 5 },
  mermaid: { chineseName: "人魚", count: 2 },
  tigress: { chineseName: "母老虎", count: 2 },
  skullKing: { chineseName: "海賊王", count: 1 },
  kraken: { chineseName: "八爪魚", count: 1 },
  whiteWhale: { chineseName: "白鯨", count: 1 },
};

const SPECIAL_HAND_ORDER = [
  "skullKing",
  "tigress",
  "pirate",
  "mermaid",
  "kraken",
  "whiteWhale",
  "escape",
];
const SUIT_HAND_ORDER = ["black", "purple", "green", "yellow"];

export function makeSuit(suit, rank, id, copyIndex = 0) {
  const auto = copyIndex ? `${suit}-${rank}-${copyIndex}` : `${suit}-${rank}`;
  return { id: id ?? auto, suit, rank, special: null, copyIndex };
}

export function makeSpecial(special, copyIndex = 0, id) {
  const suffix = SPECIAL_INFO[special].count > 1 ? `-${copyIndex}` : "";
  return {
    id: id ?? `${special}${suffix}`,
    suit: null,
    rank: null,
    special,
    copyIndex,
  };
}

export function isSpecial(card) {
  return card.special != null;
}

export function sameCard(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id) return a.id === b.id;
  if (a.special && a.special === b.special) {
    return (a.copyIndex ?? 0) === (b.copyIndex ?? 0);
  }
  return a.suit === b.suit && a.rank === b.rank && !a.special && !b.special
    && (a.copyIndex ?? 0) === (b.copyIndex ?? 0);
}

export function cardKey(card) {
  if (card.special) return `${card.special}:${card.copyIndex ?? 0}`;
  return `${card.suit}:${card.rank}:${card.copyIndex ?? 0}`;
}

export function displayName(card) {
  if (card.special) return SPECIAL_INFO[card.special].chineseName;
  return `${SUIT_INFO[card.suit].shortName}${card.rank}`;
}

export function cloneCard(card) {
  return { ...card };
}

export function standardDeck() {
  const cards = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 14; rank++) {
      cards.push(makeSuit(suit, rank));
    }
  }
  // House rule: a second, distinct black 14. Official 14 bonus still applies to each.
  cards.push(makeSuit("black", 14, "black-14-1", 1));
  for (let i = 0; i < 5; i++) cards.push(makeSpecial("escape", i));
  for (let i = 0; i < 5; i++) cards.push(makeSpecial("pirate", i));
  for (let i = 0; i < 2; i++) cards.push(makeSpecial("mermaid", i));
  for (let i = 0; i < 2; i++) cards.push(makeSpecial("tigress", i));
  cards.push(makeSpecial("skullKing"));
  cards.push(makeSpecial("kraken"));
  cards.push(makeSpecial("whiteWhale"));
  return cards;
}

export function sortHand(cards) {
  return [...cards].sort((a, b) => {
    const aSpec = a.special != null;
    const bSpec = b.special != null;
    if (aSpec && bSpec) {
      const li = SPECIAL_HAND_ORDER.indexOf(a.special);
      const ri = SPECIAL_HAND_ORDER.indexOf(b.special);
      if (li !== ri) return li - ri;
      return (a.copyIndex ?? 0) - (b.copyIndex ?? 0);
    }
    if (aSpec) return -1;
    if (bSpec) return 1;
    const ls = SUIT_HAND_ORDER.indexOf(a.suit);
    const rs = SUIT_HAND_ORDER.indexOf(b.suit);
    if (ls !== rs) return ls - rs;
    return b.rank - a.rank;
  });
}

export function shuffle(cards, rng = Math.random) {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A card as played into a trick. tigressAsPirate is required when the card is the Tigress. */
export function playedCard(playerIndex, card, tigressAsPirate = null) {
  return { playerIndex, card, tigressAsPirate };
}

export function effectiveSpecial(played) {
  if (played.card.special === "tigress") {
    return played.tigressAsPirate === true ? "pirate" : "escape";
  }
  return played.card.special;
}

export function isEffectivePirate(played) {
  return effectiveSpecial(played) === "pirate";
}

export function isEffectiveEscape(played) {
  return effectiveSpecial(played) === "escape";
}

export function isMermaid(played) {
  return played.card.special === "mermaid";
}

export function isSkullKing(played) {
  return played.card.special === "skullKing";
}

export function isKraken(played) {
  return played.card.special === "kraken";
}

export function isWhiteWhale(played) {
  return played.card.special === "whiteWhale";
}

export function isBeast(played) {
  return isKraken(played) || isWhiteWhale(played);
}

export function isSuitCard(played) {
  return played.card.suit != null;
}

/**
 * The second 八爪魚/白鯨 played keeps its power; the first acts as an escape.
 * If only one is present, that card's effect applies.
 */
export function activeBeast(trick) {
  const beasts = trick.filter(isBeast);
  if (!beasts.length) return null;
  return beasts[beasts.length - 1];
}

export function ledSuit(trick) {
  if (!trick.length) return null;
  // Character / beast lead (mermaid, pirate, Skull King, Tigress-as-pirate,
  // 八爪魚, 白鯨): no suit all trick, even if a number is played later.
  const lead = trick[0];
  const leadEff = effectiveSpecial(lead);
  if (
    leadEff === "pirate" ||
    lead.card.special === "mermaid" ||
    lead.card.special === "skullKing" ||
    lead.card.special === "kraken" ||
    lead.card.special === "whiteWhale"
  ) {
    return null;
  }
  // Suit lead, or escape / Tigress-as-escape lead: first numbered card sets the suit.
  // A mid-trick 白鯨 does not clear an already established suit.
  const first = trick.find(isSuitCard);
  return first ? first.card.suit : null;
}

export function legalCards(hand, trick) {
  if (!trick.length) return [...hand];
  const suit = ledSuit(trick);
  if (suit == null) return [...hand];
  const hasSuit = hand.some((c) => c.suit === suit);
  if (!hasSuit) return [...hand];
  return hand.filter((c) => c.special != null || c.suit === suit);
}

export function isLegal(card, hand, trick) {
  return legalCards(hand, trick).some((c) => c.id === card.id || sameCard(c, card));
}

function standardWinnerIndex(trick) {
  if (!trick.length) throw new Error("empty trick");
  const mermaids = [];
  const kings = [];
  const pirates = [];
  for (let i = 0; i < trick.length; i++) {
    if (isMermaid(trick[i])) mermaids.push(i);
    if (isSkullKing(trick[i])) kings.push(i);
    if (isEffectivePirate(trick[i])) pirates.push(i);
  }

  if (mermaids.length && kings.length) return trick[mermaids[0]].playerIndex;
  if (kings.length) return trick[kings[0]].playerIndex;
  if (pirates.length) return trick[pirates[0]].playerIndex;
  if (mermaids.length) return trick[mermaids[0]].playerIndex;

  let bestBlack = -1;
  let bestBlackRank = -1;
  for (let i = 0; i < trick.length; i++) {
    const c = trick[i].card;
    if (c.suit === "black" && c.rank > bestBlackRank) {
      bestBlack = i;
      bestBlackRank = c.rank;
    }
  }
  if (bestBlack >= 0) return trick[bestBlack].playerIndex;

  const suit = ledSuit(trick);
  if (suit) {
    let best = -1;
    let bestRank = -1;
    for (let i = 0; i < trick.length; i++) {
      const c = trick[i].card;
      if (c.suit === suit && c.rank > bestRank) {
        best = i;
        bestRank = c.rank;
      }
    }
    if (best >= 0) return trick[best].playerIndex;
  }

  return trick[0].playerIndex;
}

/** Who would have won if the listed specials were never played. */
function winnerWithoutSpecials(trick, specialsToIgnore) {
  const remaining = trick.filter((p) => !specialsToIgnore.includes(p.card.special));
  if (!remaining.length) return trick[0].playerIndex;
  return standardWinnerIndex(remaining);
}

function whiteWhaleOutcome(trick, whalePlay) {
  const numbers = trick.filter(isSuitCard);
  if (!numbers.length) {
    return {
      destroyed: true,
      winnerPlayerIndex: null,
      nextLeaderIndex: whalePlay.playerIndex,
      effect: "whiteWhale",
    };
  }
  let best = numbers[0];
  for (let i = 1; i < numbers.length; i++) {
    if (numbers[i].card.rank > best.card.rank) best = numbers[i];
  }
  return {
    destroyed: false,
    winnerPlayerIndex: best.playerIndex,
    nextLeaderIndex: best.playerIndex,
    effect: "whiteWhale",
  };
}

/**
 * Resolve a completed trick, including 八爪魚 / 白鯨 effects.
 * winnerPlayerIndex is null when the trick is destroyed (no one captures it).
 * nextLeaderIndex is who leads the next trick (or would, if this is the last).
 */
export function resolveTrick(trick) {
  if (!trick.length) throw new Error("empty trick");
  const beast = activeBeast(trick);
  if (!beast) {
    const winner = standardWinnerIndex(trick);
    return {
      destroyed: false,
      winnerPlayerIndex: winner,
      nextLeaderIndex: winner,
      effect: null,
    };
  }

  if (beast.card.special === "kraken") {
    const both = trick.some(isKraken) && trick.some(isWhiteWhale);
    const ignore = both ? ["kraken", "whiteWhale"] : ["kraken"];
    return {
      destroyed: true,
      winnerPlayerIndex: null,
      nextLeaderIndex: winnerWithoutSpecials(trick, ignore),
      effect: "kraken",
    };
  }

  return whiteWhaleOutcome(trick, beast);
}

/**
 * Capturing player's seat index, or null if the trick is destroyed.
 */
export function winnerIndex(trick) {
  return resolveTrick(trick).winnerPlayerIndex;
}

function leadCardLabel(play) {
  if (!play?.card) return "";
  return displayName(play.card);
}

/**
 * Who currently leads an in-progress (possibly incomplete) trick.
 * Uses official resolveTrick / winnerIndex; does not invent new rules.
 * Returns null for an empty trick.
 * { destroyed: true } if a Kraken or White Whale already voids the trick as it stands.
 * { leading: false } if only escapes / Tigress-as-escape have been played.
 * Otherwise { playerIndex, cardLabel }.
 */
export function currentTrickLead(trick) {
  if (!Array.isArray(trick) || !trick.length) return null;
  const outcome = resolveTrick(trick);
  if (outcome.destroyed) return { destroyed: true };
  if (trick.every(isEffectiveEscape)) return { leading: false };
  const playerIndex = outcome.winnerPlayerIndex;
  const play = trick.find((p) => p.playerIndex === playerIndex);
  return {
    playerIndex,
    cardLabel: leadCardLabel(play),
  };
}

/**
 * Potential bonuses for the winner of this trick.
 * Awarded only later if that player makes their bid.
 * Character-capture bonuses apply only when a character actually won;
 * under 白鯨 a numbered card wins, so those bonuses do not apply.
 * Standard 14 bonuses still apply whenever the trick is captured.
 */
export function bonusPoints(trick, winnerPlayerIndex) {
  let points = 0;
  const details = [];

  if (winnerPlayerIndex == null) return { points, details };

  for (const played of trick) {
    if (played.card.rank === 14 && played.card.suit) {
      const add = played.card.suit === "black" ? 20 : 10;
      points += add;
      details.push(`${SUIT_INFO[played.card.suit].chineseName} 14 +${add}`);
    }
  }

  const winPlay = trick.find((p) => p.playerIndex === winnerPlayerIndex);
  if (!winPlay) return { points, details };

  const mermaidCount = trick.filter(isMermaid).length;
  const pirateCount = trick.filter(isEffectivePirate).length;
  const hasSkullKing = trick.some(isSkullKing);

  if (isMermaid(winPlay) && hasSkullKing) {
    points += 40;
    details.push("人魚捕獲海賊王 +40");
  } else if (isSkullKing(winPlay) && pirateCount > 0) {
    const add = 30 * pirateCount;
    points += add;
    details.push(`海賊王捕獲海盜 +${add}`);
  } else if (isEffectivePirate(winPlay) && mermaidCount > 0 && !hasSkullKing) {
    const add = 20 * mermaidCount;
    points += add;
    details.push(`海盜捕獲人魚 +${add}`);
  }

  return { points, details };
}

/** Classic scoring. Bonus is only kept if the bid is made. */
export function scoreRound(bid, taken, cardsDealt, bonus, rascalBet = 0) {
  const made = bid === taken;
  let bidPoints;
  if (made) {
    bidPoints = bid === 0 ? 10 * cardsDealt : 20 * bid;
  } else {
    bidPoints = bid === 0 ? -10 * cardsDealt : -10 * Math.abs(taken - bid);
  }
  const awardedBonus = made ? bonus : 0;
  const bet = Number(rascalBet) || 0;
  const rascalPoints = bet ? (made ? bet : -bet) : 0;
  return { bidPoints, bonus: awardedBonus, rascalPoints, total: bidPoints + awardedBonus + rascalPoints };
}


export function playedDisplayName(played) {
  if (!played?.card) return "";
  if (played.card.special === "tigress") {
    return played.tigressAsPirate ? "母老虎（當海盜）" : "母老虎（當逃脫）";
  }
  return displayName(played.card);
}

/**
 * A short Cantonese reason for how this completed trick is resolved.
 * Uses the official resolveTrick / standard ranking; does not change the rules.
 */
export function explainTrick(trick) {
  if (!Array.isArray(trick) || !trick.length) return "";
  const outcome = resolveTrick(trick);
  const winPlay = outcome.winnerPlayerIndex == null
    ? null
    : trick.find((p) => p.playerIndex === outcome.winnerPlayerIndex);
  const winName = winPlay ? playedDisplayName(winPlay) : "";

  if (outcome.effect === "kraken") {
    return "八爪魚使本回合作廢，無人獲勝。";
  }
  if (outcome.effect === "whiteWhale") {
    if (outcome.destroyed) return "白鯨已出，但本回合沒有數字牌，因此作廢。";
    const same = trick.filter(isSuitCard).filter((p) => p.card.rank === winPlay.card.rank);
    if (same.length > 1) return `白鯨使特殊牌不作計算，最高點數相同時由先出的${winName}獲勝。`;
    return `白鯨使特殊牌不作計算，由點數最高的${winName}獲勝。`;
  }

  const mermaids = trick.filter(isMermaid);
  const kings = trick.filter(isSkullKing);
  const pirates = trick.filter(isEffectivePirate);

  if (mermaids.length && kings.length) return `人魚捕獲海賊王，故由${winName}獲勝。`;
  if (kings.length) return `海賊王最大，故由${winName}獲勝。`;
  if (pirates.length && mermaids.length) return `海盜大於人魚，故由${winName}獲勝。`;
  if (pirates.length) return `海盜大於花色牌，故由${winName}獲勝。`;
  if (mermaids.length) return `人魚大於花色牌，故由${winName}獲勝。`;

  if (winPlay && winPlay.card.suit === "black") {
    const suit = ledSuit(trick);
    if (suit === "black") return `所跟骷髏旗之中，由最大的${winName}獲勝。`;
    return `骷髏旗為王牌，由最大的${winName}獲勝。`;
  }

  const suit = ledSuit(trick);
  if (suit && winPlay?.card?.suit === suit) {
    return `所跟${SUIT_INFO[suit].shortName}花之中，由最大的${winName}獲勝。`;
  }
  if (trick.every(isEffectiveEscape)) return `全部均為逃脫，由先出的${winName}獲勝。`;
  if (winName) return `由${winName}獲勝。`;
  return "";
}
