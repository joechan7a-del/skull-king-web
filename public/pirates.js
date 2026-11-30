/** Official 2021 Advanced Pirate Abilities, bound to the five house-art pirates. */

export const PIRATE_ABILITIES = {
  0: {
    id: "harry",
    officialName: "Harry the Giant",
    chineseName: "修正預測",
    artName: "Edward Newgate",
    artFile: "pirate-0",
    skill: "bid",
  },
  1: {
    id: "juanita",
    officialName: "Juanita Jade",
    chineseName: "察看餘牌",
    artName: "Kaido",
    artFile: "pirate-1",
    skill: "peek",
  },
  2: {
    id: "rosie",
    officialName: "Rosie D'Laney",
    chineseName: "指名先手",
    artName: "Big Mum",
    artFile: "pirate-2",
    skill: "lead",
  },
  3: {
    id: "rascal",
    officialName: "Rascal of Roatan",
    chineseName: "額外押注",
    artName: "Shanks",
    artFile: "pirate-3",
    skill: "bet",
  },
  4: {
    id: "bendt",
    officialName: "Bendt the Bandit",
    chineseName: "抽二棄二",
    artName: "Marshall D. Teach",
    artFile: "pirate-4",
    skill: "drawDiscard",
  },
};

export function pirateAbilityByCopyIndex(copyIndex = 0) {
  return PIRATE_ABILITIES[copyIndex] || null;
}

/**
 * The official trigger: you must win the trick with that named pirate yourself.
 * Tigress-as-pirate and merely capturing a pirate do not count.
 * No ability, including Harry, may be used on the last trick of a 局.
 */
export function winningPirateAbility(played, { lastTrickOfRound = false } = {}) {
  if (!played || played.card?.special !== "pirate") return null;
  const info = pirateAbilityByCopyIndex(played.card.copyIndex ?? 0);
  if (!info) return null;
  if (lastTrickOfRound) return null;
  return info;
}

export function pirateAbilityHelp(info) {
  if (!info) return "";
  const who = `${info.chineseName}（${info.officialName}）`;
  const win = "須以該具名海盜親自贏得回合，方可使用此能力。該局最後一個回合不可使用。能力須立即使用，不得留至下一局。";
  if (info.id === "harry") {
    return `${who}：${win}使用時，可將自己的預測加一、減一，或保持不變。`;
  }
  if (info.id === "juanita") {
    return `${who}：${win}使用時，可私下查看本局尚未發出的牌。`;
  }
  if (info.id === "rosie") {
    return `${who}：${win}使用時，可指定任何一位玩家（包括自己）為下一回合先出者。`;
  }
  if (info.id === "rascal") {
    return `${who}：${win}使用時，可旁注 0、10 或 20 分：本局預測正確則加上該分數，不正確則扣除。`;
  }
  if (info.id === "bendt") {
    return `${who}：${win}使用時，從本局剩餘未發的牌加抽兩張，再從手牌棄回兩張。`;
  }
  return "";
}
