/**
 * RTA draft and fight sandbox.
 * Multipliers and effect numbers come from catalog.json.
 * Win rate is the share of simulated trials, not a promise.
 */

import heroLinks from "../data/hero-links.json" with { type: "json" };
import screenSkills from "../data/screen-skills.json" with { type: "json" };
import rarityByCode from "../data/rarity.json" with { type: "json" };
import e7Rta from "../data/e7rtabot-rta.json" with { type: "json" };
import e7Sd from "../data/e7-sd.json" with { type: "json" };
import skillEnhanceMax from "../data/skill-enhance-max.json" with { type: "json" };
import versionFile from "../data/version.json" with { type: "json" };

const ADVANTAGE = { fire: "wind", wind: "ice", ice: "fire", light: "dark", dark: "light" };

const PIECES = {
  Health: 2, Defense: 2, Attack: 4, Speed: 4, Critical: 2, Hit: 2, Destruction: 4,
  Lifesteal: 4, Counter: 4, Resist: 2, Unity: 2, Rage: 4, Immunity: 2, Penetration: 2,
  Revenge: 4, Injury: 4, Protection: 4, Torrent: 2, Reversal: 4, Riposte: 4,
  Warfare: 4, Pursuit: 2, Weakening: 4, Fervor: 2,
};

const FRIBBELS_SET = {
  HealthSet: "Health", DefenseSet: "Defense", AttackSet: "Attack", SpeedSet: "Speed",
  CriticalSet: "Critical", HitSet: "Hit", DestructionSet: "Destruction", LifestealSet: "Lifesteal",
  CounterSet: "Counter", ResistSet: "Resist", UnitySet: "Unity", RageSet: "Rage",
  ImmunitySet: "Immunity", PenetrationSet: "Penetration", RevengeSet: "Revenge",
  InjurySet: "Injury", ProtectionSet: "Protection", TorrentSet: "Torrent",
  ReversalSet: "Reversal", RiposteSet: "Riposte", WarfareSet: "Warfare",
  PursuitSet: "Pursuit", WeakeningSet: "Weakening", FervorSet: "Fervor",
};

const STAT_ZH = {
  Attack: "攻擊", AttackPercent: "攻擊%", Health: "生命", HealthPercent: "生命%",
  Defense: "防禦", DefensePercent: "防禦%", Speed: "速度",
  CriticalHitChancePercent: "暴擊", CriticalHitDamagePercent: "暴擊傷害",
  EffectivenessPercent: "效果命中", EffectResistancePercent: "效果抗性",
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function elementRelation(att, def) {
  if (ADVANTAGE[att] === def) return "advantage";
  if (ADVANTAGE[def] === att && ADVANTAGE[att] !== def) return "disadvantage";
  return "neutral";
}

export function skillDamage(att, defUnit, skill, hitMult) {
  const rate = skill.rate || 0;
  const hp = att.hp || 0;
  const atk = att.atk || 0;
  const defStat = att.def || 0;
  const spd = att.spd || att.speed || 0;
  if (rate <= 0 && !(skill.selfHpScaling || skill.selfAtkScaling || skill.selfDefScaling || skill.selfSpdScaling)) {
    return 0;
  }
  const scaling =
    (skill.selfHpScaling || 0) * hp +
    (skill.selfAtkScaling || 0) * atk +
    (skill.selfDefScaling || 0) * defStat +
    (skill.selfSpdScaling || 0) * spd;
  const increased = 1 + (skill.increasedValue || 0) + (skill.enhanceDamagePctApplied || 0);
  const pen = skill.penetration || 0;
  let remain = 1 - pen;
  if ((att.sets || []).includes("Penetration") && (skill.targets || 1) === 1) remain *= 0.85;
  remain = Math.max(0, remain);
  let pct = 1;
  if ((att.sets || []).includes("Torrent")) pct += 0.1;
  if ((att.sets || []).includes("Rage") && (defUnit.debuffs || []).length) pct += 0.3;
  const offensive = (atk * rate + scaling) * 1.871 * (skill.pow || 1) * increased * hitMult * pct;
  const targetDef = defUnit.def || 0;
  const defensive = 1 / ((targetDef * remain) / 300 + 1);
  return Math.max(0, offensive * defensive);
}

function activeSets(setNamesOrCounts) {
  if (Array.isArray(setNamesOrCounts)) return setNamesOrCounts.filter((name) => PIECES[name]);
  const active = [];
  for (const [name, count] of Object.entries(setNamesOrCounts || {})) {
    if ((PIECES[name] || 99) <= count) active.push(name);
  }
  return active;
}

function fightRecord(catalog, id) {
  const modeled = (catalog?.heroes || []).find((hero) => hero.id === id);
  if (modeled) return hasPublicDamage(modeled) ? modeled : null;
  const row = (catalog?.database || []).find((hero) => hero.id === id);
  if (!row || !hasPublicDamage(row)) return null;
  const normalized = normalizeHeroDef(row);
  return {
    ...normalized,
    role: row.role || normalized.role || "",
    rtaGear: row.rtaGear || null,
    reference: row.reference || null,
  };
}

function normalizeHeroDef(row) {
  if (!row) return null;
  if (row.base && (row.base.speed != null || row.base.attack != null)) return row;
  return {
    ...row,
    base: {
      attack: row.baseAttack ?? null,
      hp: row.baseHp ?? null,
      defense: row.baseDefense ?? null,
      speed: row.baseSpeed ?? null,
      crit: null,
      critDamage: null,
      effectiveness: null,
      effectResistance: null,
    },
  };
}

export function hasPublicDamage(hero) {
  const skills = hero?.skills || {};
  return ["S1", "S2", "S3"].some((slot) => {
    const skill = skills[slot];
    if (!skill) return false;
    const scaling = (skill.selfHpScaling || 0) + (skill.selfAtkScaling || 0) + (skill.selfDefScaling || 0) + (skill.selfSpdScaling || 0);
    return (typeof skill.rate === "number" && typeof skill.pow === "number" && skill.rate > 0 && skill.pow > 0) || scaling > 0;
  });
}

export function heroListed(hero) {
  if (!hero) return false;
  if (typeof hero.listed === "boolean") return hero.listed;
  return hasPublicDamage(hero);
}

function personOf(id) {
  for (const person of heroLinks.people) {
    if (person.id === id || (person.also || []).includes(id)) return person;
  }
  return null;
}

function canonicalId(id) {
  return personOf(id)?.id || id;
}

function findDef(catalog, id) {
  const pools = [catalog.heroes || [], catalog.seasonHeroes || [], catalog.database || []];
  for (const pool of pools) {
    const found = pool.find((hero) => hero.id === id);
    if (found) return found;
  }
  return null;
}

export function selectableHeroes(catalog) {
  const hidden = new Set();
  const names = new Map();
  for (const person of heroLinks.people) {
    for (const id of person.also || []) hidden.add(id);
    names.set(person.id, person.names || []);
  }
  const byId = new Map();
  for (const hero of catalog.database || []) {
    if (!hero?.id || hidden.has(hero.id)) continue;
    byId.set(hero.id, { ...hero });
  }
  for (const hero of [...(catalog.seasonHeroes || []), ...(catalog.heroes || [])]) {
    if (!hero?.id || hidden.has(hero.id)) continue;
    byId.set(hero.id, { ...(byId.get(hero.id) || {}), ...hero });
  }
  return [...byId.values()].map((hero) => ({
    ...hero,
    aliases: names.get(hero.id) || [],
    listed: heroListed(hero),
    rarity: hero.rarity ?? rarityByCode[hero.code] ?? null,
  }));
}

export function heroCode(name) {
  return String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function heroByName(catalog, name) {
  const key = String(name || "").trim().toLowerCase();
  const raw = String(name || "").trim();
  if (!key) return null;
  for (const person of heroLinks.people) {
    const labels = [person.id, ...(person.names || [])];
    if (labels.some((label) => String(label).trim() === raw || String(label).trim().toLowerCase() === key)) {
      const found = findDef(catalog, person.id);
      if (found) return normalizeHeroDef(found);
    }
  }
  const pools = [catalog.heroes || [], catalog.seasonHeroes || [], catalog.database || []];
  for (const pool of pools) {
    const found = pool.find((hero) => hero.name?.toLowerCase() === key || hero.nameZh === raw || hero.id === key);
    if (!found) continue;
    const canonical = findDef(catalog, canonicalId(found.id)) || found;
    return normalizeHeroDef(canonical);
  }
  const code = heroCode(raw);
  if (code) {
    for (const pool of pools) {
      const found = pool.find((hero) => hero.id === code);
      if (!found) continue;
      const canonical = findDef(catalog, canonicalId(found.id)) || found;
      return normalizeHeroDef(canonical);
    }
  }
  return null;
}

export const ACCOUNT_STORAGE_KEY = "rta-advisor-account";
export const EFFECT_STORAGE_KEY = "rta-advisor-effects";

export function saveEffectNotes(storage, notes) {
  storage.setItem(EFFECT_STORAGE_KEY, JSON.stringify(notes || {}));
}

export function loadEffectNotes(storage) {
  const raw = storage.getItem(EFFECT_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveAccount(storage, data) {
  storage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify({ data }));
}

export function loadAccount(storage) {
  const raw = storage.getItem(ACCOUNT_STORAGE_KEY);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return parsed?.data ?? null;
}

export function clearAccount(storage) {
  storage.removeItem(ACCOUNT_STORAGE_KEY);
}

export function readAccountText(text) {
  const trimmed = String(text || "").replace(/^\uFEFF/, "").trim();
  let data;
  try {
    data = JSON.parse(trimmed);
  } catch {
    throw new Error("這個檔不是 gear.txt，也不是 Fribbels 的 Save all JSON。");
  }
  if (Array.isArray(data)) data = { items: data };
  const heroes = data.heroes || data.units;
  const hasHeroes = Array.isArray(heroes)
    ? heroes.length > 0
    : Boolean(heroes && typeof heroes === "object" && Object.keys(heroes).length);
  if (!hasHeroes) {
    throw new Error("這份 gear.txt 只有裝備、沒有英雄。請改匯入 Fribbels 的 Save all optimizer data。");
  }
  return data;
}

export function parseRoster(input, catalog) {
  const data = typeof input === "string" ? readAccountText(input) : input;
  let list = data.heroes || data.units || [];
  if (!Array.isArray(list) && list && typeof list === "object") list = Object.values(list);
  if (!Array.isArray(list)) throw new Error("找不到 heroes 陣列");
  const heroes = [];
  const unknown = [];
  for (const raw of list) {
    const name = raw.name || raw.heroName;
    const def = heroByName(catalog, name);
    if (!def) {
      unknown.push(name || "(未命名)");
      continue;
    }
    const finalStats = raw.atk != null || raw.attack != null;
    const fileStats = [
      rawStat(raw, ["atk", "attack"]),
      rawStat(raw, ["hp"]),
      rawStat(raw, ["def", "defense"]),
      rawStat(raw, ["cr", "crit", "chc"]),
      rawStat(raw, ["cd", "critDamage", "chd"]),
      rawStat(raw, ["eff", "effectiveness"]),
      rawStat(raw, ["res", "effectResistance", "efr"]),
      rawStat(raw, ["dac"]),
      rawStat(raw, ["spd", "speed"]),
    ];
    const geared = fileStats.some((value) => value > 0);
    const attack = geared ? num(raw.attack ?? raw.atk, def.base.attack) : 0;
    const hp = geared ? num(raw.hp, def.base.hp) : 0;
    const defense = geared ? num(raw.defense ?? raw.def, def.base.defense) : 0;
    const speed = geared ? num(raw.speed ?? raw.spd, def.base.speed) : 0;
    const crit = geared ? num(raw.crit ?? raw.cr ?? raw.chc, def.base.crit) : 0;
    const critDamage = geared ? num(raw.critDamage ?? raw.cd ?? raw.chd, def.base.critDamage) : 0;
    const effectiveness = geared ? num(raw.effectiveness ?? raw.eff, def.base.effectiveness) : 0;
    const effectResistance = geared ? num(raw.effectResistance ?? raw.res ?? raw.efr, def.base.effectResistance) : 0;
    const gear = readGear(raw);
    heroes.push({
      id: def.id,
      name: def.name,
      nameZh: def.nameZh,
      sample: Boolean(raw.sample || data.label),
      attack, hp, defense, speed, crit, critDamage, effectiveness, effectResistance,
      ...readBuildFields(raw),
      awakening: raw.awakening ?? raw.awaken ?? (raw.stars >= 6 ? null : null),
      stars: raw.stars ?? null,
      skillEnhance: raw.skillEnhance || { s1: null, s2: null, s3: null },
      sets: gear.sets.length ? activeSets(gear.counts) : activeSets(raw.sets || []),
      gearPieces: gear.pieces,
      statsAreFinal: finalStats,
      geared,
      fileSpeed: rawStat(raw, ["spd", "speed"]),
      fileCrit: rawStat(raw, ["cr", "crit", "chc"]),
      fileHp: rawStat(raw, ["hp"]),
      fileLevel: raw.level ?? null,
    });
  }
  const ownedArtifacts = collectOwnedArtifacts(data, heroes);
  const warehouse = Array.isArray(data.items) && data.items.length
    ? data.items.map(normalizePiece).filter((piece) => piece.slot)
    : [];
  return {
    label: data.label || data._label || null,
    warning: data.warning || null,
    heroes,
    unknown,
    ownedArtifacts,
    gearWarehouse: warehouse,
  };
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function rawStat(raw, keys) {
  for (const key of keys) {
    if (raw?.[key] == null || raw[key] === "") continue;
    const n = Number(raw[key]);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function finiteNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function readBuildFields(raw) {
  const artifactName = String(raw.artifactName || raw.artifact || "").trim();
  const imprintNumber = finiteNumber(raw.imprintNumber ?? raw.imprint);
  const eeNumber = finiteNumber(raw.eeNumber);
  const gearKnown = Boolean(artifactName);
  const gearStatus = !gearKnown && imprintNumber == null && eeNumber == null ? "unconfirmed" : "confirmed";
  return {
    artifact: artifactName || null,
    artifactLevel: finiteNumber(raw.artifactLevel),
    artifactLimitBreak: raw.artifactLimitBreak ?? limitBreakFromLevel(raw.artifactLevel),
    imprint: imprintNumber,
    imprintNumber,
    eeNumber,
    artifactAttack: finiteNumber(raw.artifactAttack),
    artifactHealth: finiteNumber(raw.artifactHealth),
    artifactDefense: finiteNumber(raw.artifactDefense),
    gearKnown,
    gearStatus,
  };
}

function limitBreakFromLevel(level) {
  const n = Number(level);
  if (!Number.isFinite(n)) return null;
  if (n <= 15) return 0;
  return Math.max(0, Math.round((n - 15) / 3));
}

function normalizeSlot(slot) {
  const name = String(slot || "");
  if (name === "Neck") return "Necklace";
  return name;
}

function normalizePiece(item) {
  if (!item || !item.set) return { slot: null, set: null, main: null, mainValue: null, substats: [] };
  const set = FRIBBELS_SET[item.set] || String(item.set).replace(/Set$/, "");
  const main = item.main?.type || (typeof item.main === "string" ? item.main : null);
  return {
    slot: normalizeSlot(item.gear || item.slot),
    set,
    main,
    mainValue: item.main?.value ?? item.mainValue ?? null,
    substats: (item.substats || []).map((sub) => (
      typeof sub === "string" ? { type: sub, value: null } : { type: sub.type, value: sub.value ?? null }
    )),
  };
}

function readGear(raw) {
  const pieces = [];
  const counts = {};
  const equip = raw.equipment || {};
  for (const item of Object.values(equip)) {
    const piece = normalizePiece(item);
    if (!piece.set) continue;
    counts[piece.set] = (counts[piece.set] || 0) + 1;
    pieces.push(piece);
  }
  return { pieces, counts, sets: activeSets(counts) };
}

function collectOwnedArtifacts(data, heroes) {
  const owned = new Set();
  for (const hero of heroes) {
    if (hero.sample || !hero.artifact) continue;
    owned.add(hero.artifact);
  }
  const lists = [data.artifacts, data.artifactInventory, data.artifactList];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const name = typeof item === "string" ? item : item?.name || item?.artifactName;
      if (name) owned.add(name);
    }
  }
  return [...owned];
}

function isSpeedStat(type) {
  return type === "Speed" || type === "spd";
}

function pieceSpeed(piece) {
  let flat = 0;
  let missing = false;
  if (isSpeedStat(piece.main)) {
    if (Number.isFinite(Number(piece.mainValue))) flat += Number(piece.mainValue);
    else missing = true;
  }
  for (const sub of piece.substats || []) {
    const type = typeof sub === "string" ? sub : sub.type;
    const value = typeof sub === "string" ? null : sub.value;
    if (!isSpeedStat(type)) continue;
    if (Number.isFinite(Number(value))) flat += Number(value);
    else missing = true;
  }
  return { flat, missing };
}

const GEAR_SLOTS = ["Weapon", "Helmet", "Armor", "Necklace", "Ring", "Boots"];

export function speedFromPieces(baseSpeed, pieces) {
  const bySlot = {};
  let incomplete = false;
  for (const piece of pieces || []) {
    if (!GEAR_SLOTS.includes(piece.slot)) continue;
    const speed = pieceSpeed(piece);
    if (speed.missing) incomplete = true;
    (bySlot[piece.slot] ||= []).push({ flat: speed.flat, set: piece.set, missing: speed.missing });
  }
  const usable = (slot) => (bySlot[slot] || []).filter((piece) => !piece.missing);
  if (!GEAR_SLOTS.some((slot) => usable(slot).length)) return null;
  const best = (list) => list.reduce((left, right) => (right.flat > left.flat ? right : left));
  const chosen = GEAR_SLOTS.map((slot) => (usable(slot).length ? best(usable(slot)) : null));
  let flat = chosen.reduce((sum, piece) => sum + (piece?.flat || 0), 0);
  let bonus = chosen.filter((piece) => piece?.set === "Speed").length >= 4 ? Math.round(baseSpeed * 0.25) : 0;
  const speedSet = GEAR_SLOTS.map((slot) => {
    const list = usable(slot).filter((piece) => piece.set === "Speed");
    return list.length ? best(list) : null;
  });
  const ranked = speedSet.map((piece, index) => ({ piece, index })).filter((row) => row.piece);
  ranked.sort((left, right) => right.piece.flat - left.piece.flat);
  if (ranked.length >= 4) {
    const use = new Set(ranked.slice(0, 4).map((row) => row.index));
    let alt = Math.round(baseSpeed * 0.25);
    GEAR_SLOTS.forEach((slot, index) => {
      if (use.has(index)) alt += speedSet[index].flat;
      else if (usable(slot).length) alt += best(usable(slot)).flat;
    });
    if (alt > flat + bonus) {
      bonus = Math.round(baseSpeed * 0.25);
      flat = alt - bonus;
    }
  }
  return { speed: baseSpeed + flat + bonus, flat, bonus, incomplete };
}

export function reachableSpeed(baseSpeed, panelSpeed, pieces, warehouse) {
  const worn = Number(panelSpeed);
  const panel = Number.isFinite(worn) ? worn : baseSpeed;
  if (!warehouse) return { speed: panel, from: "worn", incomplete: false };
  const built = speedFromPieces(baseSpeed, pieces);
  if (!built || built.incomplete) return { speed: panel, from: "worn", incomplete: true };
  return {
    speed: Math.max(panel, built.speed),
    from: built.speed > panel ? "inventory" : "worn",
    built: built.speed,
    incomplete: false,
  };
}

function writtenEnhance(hero, slot) {
  const skill = hero?.skills?.[slot] || {};
  const row = skillEnhanceMax[hero?.id]?.[slot];
  if (!row) {
    return {
      damage: skill.enhanceDamagePct || 0,
      chance: skill.enhanceEffectPct || 0,
      cooldown: skill.enhanceCooldownCut || 0,
      readiness: 0,
      soul: 0,
      healing: 0,
      barrier: 0,
      spirit: 0,
      spiritGain: 0,
      duration: 0,
    };
  }
  return {
    damage: row.damage || 0,
    chance: row.chance || 0,
    cooldown: row.cooldown || 0,
    readiness: row.readiness || 0,
    soul: row.soul || 0,
    healing: row.healing || 0,
    barrier: row.barrier || 0,
    spirit: row.spirit || 0,
    spiritGain: row.spiritGain || 0,
    duration: row.duration || 0,
  };
}

function preparedSkill(heroDef, slot, enhanceMode) {
  const skill = heroDef.skills[slot];
  const copy = { ...skill, slot };
  const written = writtenEnhance(heroDef, slot);
  const maxed = enhanceMode === "max";
  if (maxed) {
    copy.enhanceDamagePctApplied = written.damage;
    copy.enhanceEffectPctApplied = written.chance;
    copy.enhanceHealingApplied = written.healing;
    copy.soulGain = (skill.soulGain || 0) + written.soul;
    if (skill.cooldownShown != null) {
      copy.cooldown = Math.max(0, skill.cooldownShown - written.cooldown);
    } else {
      copy.cooldown = 0;
    }
    copy.effects = (skill.effects || []).map((effect) => {
      const next = { ...effect };
      if (written.readiness && (effect.kind === "crPush" || effect.kind === "crPushback") && typeof effect.amount === "number") {
        next.amount = effect.amount + Math.round(written.readiness * 100);
      }
      if (written.duration && typeof effect.turns === "number") next.turns = effect.turns + written.duration;
      return next;
    });
  } else {
    copy.enhanceDamagePctApplied = 0;
    copy.enhanceEffectPctApplied = 0;
    copy.enhanceHealingApplied = 0;
    copy.cooldown = skill.cooldownShown || 0;
  }
  return copy;
}

function unitFrom(rosterHero, def, enhanceMode) {
  const skills = {};
  for (const slot of ["S1", "S2", "S3"]) skills[slot] = preparedSkill(def, slot, enhanceMode);
  return {
    id: def.id,
    name: def.name,
    nameZh: def.nameZh,
    attribute: def.attribute,
    side: null,
    hp: rosterHero.hp,
    maxHp: rosterHero.hp,
    atk: rosterHero.attack,
    def: rosterHero.defense,
    baseDef: rosterHero.defense,
    speed: rosterHero.speed,
    baseSpeed: rosterHero.speed,
    crit: rosterHero.crit,
    cd: rosterHero.critDamage,
    eff: rosterHero.effectiveness,
    res: rosterHero.effectResistance,
    sets: rosterHero.sets || [],
    role: def.role || "",
    skills,
    cdLeft: { S1: 0, S2: 0, S3: 0 },
    cr: 0,
    alive: true,
    debuffs: [],
    buffs: [],
    barrier: 0,
    lockedSpeed: rosterHero.speed,
    passives: collectPassives(skills),
  };
}

function collectPassives(skills) {
  const list = [];
  for (const skill of Object.values(skills)) {
    if (!skill.passive && skill.slot !== "S2") continue;
    for (const effect of skill.effects || []) {
      if (["speedCap", "crLockOnCasterTurn", "fixOwnSpeed", "crImmune", "soulCut", "cannotCrit"].includes(effect.kind)) {
        list.push(effect);
      }
      if (effect.kind === "crPush" && effect.atBattleStart) list.push(effect);
    }
  }
  return list;
}

function effectText(effect) {
  switch (effect.kind) {
    case "speedCap":
      return `其他角色速度上限為施放者的 ${Math.round(effect.ratio * 100)}%`;
    case "crLockOnCasterTurn":
      return "施放者行動時，戰鬥準備度增加不會生效";
    case "fixOwnSpeed":
      return "自己的速度在開場後固定";
    case "crImmune":
      return "不受戰鬥準備度增減影響";
    case "soulCut":
      return `敵方獲得的魂降低 ${Math.round(effect.ratio * 100)}%`;
    case "crPush":
      return `戰鬥準備度 +${effect.amount}`;
    case "crPushback":
      return effect.amountMin != null
        ? `戰鬥準備度 -${effect.amountMin} 到 -${effect.amountMax}`
        : `戰鬥準備度 -${effect.amount}`;
    case "stun":
    case "fear":
      return `${Math.round((effect.chance ?? 1) * 100)}% 無法行動`;
    case "silence":
      return `${Math.round((effect.chance ?? 1) * 100)}% 沉默`;
    case "defDown":
      return `${Math.round((effect.chance ?? 1) * 100)}% 防禦下降${effect.value ? ` ${Math.round(effect.value * 100)}%` : ""}`;
    case "dispelBuff":
      return "驅散強化";
    case "penetrate":
      return effect.ratio != null ? `防禦穿透 ${Math.round(effect.ratio * 100)}%` : "防禦穿透（倍率用公開數字）";
    case "extraAttack":
      return "額外攻擊（沒有獨立倍率，傷害不計算）";
    case "heal":
      return effect.full ? "完全回復生命" : "回復生命";
    case "extraTurn":
      return "再行動一次";
    case "cannotCrit":
      return "不會暴擊";
    default:
      return "";
  }
}

export function counterEdges(catalog) {
  const edges = [];
  const heroes = catalog.heroes;
  for (const a of heroes) {
    for (const b of heroes) {
      if (a.id === b.id) continue;
      if (elementRelation(a.attribute, b.attribute) === "advantage") {
        edges.push({
          from: a.id,
          to: b.id,
          why: `${a.attributeZh}屬性克制${b.attributeZh}屬性，優勢傷害 ×1.1，且不會擦傷`,
          kind: "element",
        });
      }
    }
    const texts = Object.values(a.skills).flatMap((s) => s.effects || []);
    if (texts.some((e) => e.kind === "speedCap")) {
      const ratio = texts.find((e) => e.kind === "speedCap").ratio;
      for (const b of heroes) {
        if (b.id === a.id) continue;
        const bSpeed = b.reference?.median?.speed || b.base.speed;
        const aSpeed = a.reference?.median?.speed || a.base.speed;
        if (bSpeed > aSpeed * ratio) {
          edges.push({
            from: a.id,
            to: b.id,
            why: `${a.nameZh}把其他人的速度壓到自己的 ${Math.round(ratio * 100)}%。${b.nameZh}的參考速度 ${bSpeed} 高過這個上限，先手優勢會被吃掉`,
            kind: "speedCap",
          });
        }
      }
    }
    if (texts.some((e) => e.kind === "soulCut")) {
      for (const b of heroes) {
        const burn = Object.values(b.skills).find((s) => s.soulburnCost);
        if (burn) {
          edges.push({
            from: a.id,
            to: b.id,
            why: `${a.nameZh}讓敵方獲得的魂降為 0，${b.nameZh}的燒魂（${burn.soulburnCost} 魂）比較難交得出來`,
            kind: "soul",
          });
        }
      }
    }
    if (texts.some((e) => e.kind === "crPush" && e.atBattleStart)) {
      for (const b of heroes) {
        if (b.id === a.id) continue;
        if (Object.values(b.skills).some((s) => (s.effects || []).some((e) => e.kind === "speedCap" || e.kind === "crPushback"))) {
          edges.push({
            from: b.id,
            to: a.id,
            why: `${a.nameZh}開場推戰鬥準備度，${b.nameZh}的拉條或速度上限是針對這種先手`,
            kind: "opener",
          });
        }
      }
    }
  }
  return edges;
}

function answers(edges, fromId, toId) {
  return edges.filter((e) => e.from === fromId && e.to === toId);
}

function ownsArtifact(owned, name) {
  const key = String(name || "").toLowerCase();
  return (owned || []).some((item) => String(item).toLowerCase() === key);
}

export function buildGearReport(rosterHero, def, catalog, roster = {}) {
  if (!def?.rtaGear) {
    const listed = heroListed(def);
    return {
      foreign: false,
      haveSets: [],
      metaSets: [],
      haveArtifact: null,
      metaArtifact: null,
      changes: [listed ? "資料庫有這名英雄，但沒有這一季的配裝統計，不建議裝備。" : "這個英雄未收錄，沒有技能倍率，不建議裝備。"],
      mains: null,
      substatPriority: [],
      substatAvoid: [],
      haveSubs: {},
      speed: null,
      editorialNote: listed ? "不編配裝。" : "未收錄。",
      unlisted: !listed,
    };
  }
  const editorial = def.editorialGear || {};
  const mainLine = translateMains(editorial.mainsSentence);
  const priority = (editorial.substatPriority || []).map(translateStat);
  if (rosterHero.sample) {
    return {
      foreign: true,
      haveSets: [],
      metaSets: [],
      haveArtifact: null,
      metaArtifact: null,
      changes: ["這筆速度、面板和神器是公開配裝的中位數，不是你的裝備。不會把它寫成你現在的面板，也不用它來建議神器或速度。"],
      mains: null,
      substatPriority: [],
      substatAvoid: [],
      haveSubs: {},
      speed: null,
      editorialNote: "範例名單不是你的帳號。",
      source: def.sources?.rtaGear,
    };
  }
  const combo = (def.rtaGear.setCombos || [])[0] || null;
  const ladder = def.rtaGear.artifacts || [];
  const metaSets = combo?.names || [];
  const haveSets = rosterHero.sets || [];
  const haveArtZh = artifactZh(catalog, rosterHero.artifact);
  const changes = [];
  const missing = metaSets.filter((set) => !haveSets.includes(set));
  const extra = haveSets.filter((set) => !metaSets.includes(set));
  if (combo && (missing.length || extra.length || !haveSets.length)) {
    changes.push(`套裝：你現在是 ${haveSets.map(setZh).join("、") || "沒有讀到套裝"}。天梯最常見是 ${metaSets.map(setZh).join(" + ")}（${combo.pickRate}%）。`);
  } else if (combo) {
    changes.push(`套裝已經是天梯最常見的 ${metaSets.map(setZh).join(" + ")}。`);
  }
  const owned = roster.ownedArtifacts || [];
  const ownedLadder = ladder.filter((row) => ownsArtifact(owned, row.names?.[0]));
  const top = ladder[0] || null;
  const topName = top?.names?.[0] || null;
  const topZh = artifactZh(catalog, topName);
  let suggestedArtifact = null;
  if (!top) {
    changes.push("神器：這個賽季沒有神器統計。");
  } else if (!owned.length && !rosterHero.artifact) {
    changes.push(`神器：檔案沒有讀到你擁有的神器。天梯最常見是 ${topZh}，不會把它當成你有的。`);
  } else if (ownsArtifact(owned, topName)) {
    suggestedArtifact = topName;
    if (rosterHero.artifact === topName) {
      changes.push(`神器已經是你有的、天梯最常見的 ${topZh}。`);
    } else {
      changes.push(`神器：你現在是 ${haveArtZh || "沒有讀到"}。你有天梯最常見的 ${topZh}（${top.pickRate}%），可以換上。模擬仍用你現在的面板。`);
    }
  } else if (ownedLadder[0]) {
    suggestedArtifact = ownedLadder[0].names[0];
    const altZh = artifactZh(catalog, suggestedArtifact);
    changes.push(`神器：天梯最常見是 ${topZh}（${top.pickRate}%）。你的帳號沒有這件，不會把它算成你的。你有的裡面，清單上最前面的是 ${altZh}（${ownedLadder[0].pickRate}%）。`);
  } else {
    changes.push(`神器：天梯最常見是 ${topZh}（${top.pickRate}%）。你的帳號沒有這件，清單上的其他神器也沒有，所以不建議換神器。`);
  }
  const threshold = def.reference?.median?.speed;
  const warehouse = (roster.gearWarehouse || []).length > 0;
  const pieces = warehouse ? roster.gearWarehouse : (rosterHero.gearPieces || []);
  const reached = reachableSpeed(def.base.speed, rosterHero.speed, pieces, warehouse);
  let speedNote = null;
  if (typeof threshold === "number") {
    const proven = reached.speed;
    if (proven >= threshold) {
      speedNote = `速度：你穿上的是 ${rosterHero.speed}。公開配裝中位數是 ${threshold}，那是別人的面板，不是你的。以讀得到的裝備，這個門檻達得到。沙盤仍用你穿上的 ${rosterHero.speed}。`;
    } else if (reached.incomplete) {
      speedNote = `速度：你穿上的是 ${rosterHero.speed}，低於公開配裝中位數 ${threshold}。未穿裝備的速度沒有數字，不能把 ${threshold} 寫成你達得到的速度，也不會把它當成你的面板。`;
    } else {
      speedNote = `速度：你穿上的是 ${rosterHero.speed}。以你帳號裡的裝備計算，上限約 ${proven}，到不了公開配裝中位數 ${threshold}。那是別人的面板，不會寫成你的速度。`;
    }
    changes.push(speedNote);
  }
  return {
    foreign: false,
    haveSets: haveSets.map(setZh),
    metaSets: metaSets.map(setZh),
    metaSetDetail: combo,
    haveArtifact: haveArtZh || rosterHero.artifact,
    metaArtifact: suggestedArtifact ? artifactZh(catalog, suggestedArtifact) : null,
    suggestedArtifact,
    changes,
    mains: mainLine,
    substatPriority: priority,
    substatAvoid: (editorial.substatAvoid || []).map(translateStat),
    haveSubs: countSubs(rosterHero.gearPieces),
    speed: { threshold: threshold ?? null, reachable: reached.speed, worn: rosterHero.speed, from: reached.from },
    editorialNote: "主屬性與副屬性優先序來自 Epic7Tools 的配裝建議，頁面沒有標賽季。套裝和神器才是 Epic7RTAStats 的賽季統計。神器只建議你帳號裡有的。速度門檻用你讀得到的裝備來比，比不到就直說，不會拿別人的中位數當你的面板。",
    source: def.sources?.rtaGear,
  };
}

function setZh(name, catalog) {
  return catalog?.setZh?.[name] || SET_ZH[name] || name;
}
const SET_ZH = {
  Speed: "速度", Hit: "命中", Critical: "暴擊", Defense: "防禦", Health: "生命", Attack: "攻擊",
  Counter: "反擊", Lifesteal: "吸血", Destruction: "破滅", Resist: "抗性", Unity: "連擊", Rage: "憤怒",
  Immunity: "免疫", Penetration: "穿透", Revenge: "復仇", Injury: "創傷", Protection: "守護",
  Torrent: "激流", Reversal: "逆轉", Riposte: "還擊", Warfare: "開戰", Pursuit: "追擊",
  Weakening: "削弱", Fervor: "熱誠",
};

function shownZh(name, fallback = "沒有中文名") {
  if (!name || /[A-Za-z]/.test(name)) return fallback;
  return name;
}

function artifactZh(catalog, name) {
  if (!name) return null;
  const found = Object.values(catalog.artifactNames || {}).find((a) => a.name === name);
  return shownZh(found?.nameZh || "");
}

function translateStat(text) {
  return String(text)
    .replaceAll("Critical Hit Damage", "暴擊傷害")
    .replaceAll("Critical Hit Chance", "暴擊率")
    .replaceAll("Effect Resistance", "效果抗性")
    .replaceAll("Effectiveness", "效果命中")
    .replaceAll("Health %", "生命%")
    .replaceAll("Defense %", "防禦%")
    .replaceAll("Attack %", "攻擊%")
    .replaceAll("Speed", "速度")
    .replaceAll("Health", "生命")
    .replaceAll("Defense", "防禦")
    .replaceAll("Attack", "攻擊");
}

function translateMains(sentence) {
  if (!sentence) return null;
  return translateStat(sentence)
    .replaceAll("necklace", "項鍊")
    .replaceAll("ring", "戒指")
    .replaceAll("boots", "鞋子")
    .replaceAll("on the", "在")
    .replaceAll("and", "與");
}

function countSubs(pieces) {
  const counts = {};
  for (const piece of pieces || []) {
    for (const sub of piece.substats || []) {
      const type = typeof sub === "string" ? sub : sub.type;
      const label = STAT_ZH[type] || type;
      counts[label] = (counts[label] || 0) + 1;
    }
    if (piece.main) {
      const label = `主屬:${piece.slot || ""} ${STAT_ZH[piece.main] || piece.main}`;
      counts[label] = (counts[label] || 0) + 1;
    }
  }
  return counts;
}

function combinations(list, n) {
  const out = [];
  const cur = [];
  function walk(start) {
    if (cur.length === n) {
      out.push(cur.slice());
      return;
    }
    for (let i = start; i < list.length; i += 1) {
      cur.push(list[i]);
      walk(i + 1);
      cur.pop();
    }
  }
  walk(0);
  return out;
}

export function advise(catalog, roster, options = {}) {
  const prebansEach = options.rank === "below" ? 1 : 2;
  const userFirst = options.firstPick !== false;
  const enhanceMode = options.assumeMaxEnhance ? "max" : "base";
  const trials = options.trials || 8;
  const edges = counterEdges(catalog);
  const byId = Object.fromEntries(catalog.heroes.map((h) => [h.id, h]));
  const owned = roster.heroes.filter((h) => byId[h.id]);
  const gear = owned.map((h) => ({ hero: h, def: byId[h.id], report: buildGearReport(h, byId[h.id], catalog, roster) }));
  if (owned.length < 5) {
    return {
      ok: false,
      reason: `名單裡能模擬的英雄只有 ${owned.length} 名，一場要選 5 名。請補上核心英雄，或先用範例名單。`,
      gear,
      edges,
      unknown: roster.unknown,
    };
  }

  let enemyPre = [...catalog.heroes]
    .sort((a, b) => b.rtaPresence.prebans - a.rtaPresence.prebans)
    .slice(0, prebansEach)
    .map((h) => h.id);
  const userCandidates = [...catalog.heroes]
    .sort((a, b) => b.rtaPresence.prebans - a.rtaPresence.prebans)
    .filter((h) => !enemyPre.includes(h.id))
    .slice(0, prebansEach === 1 ? 4 : 5);
  let userPairs = prebansEach === 1
    ? userCandidates.map((h) => [h.id])
    : combinations(userCandidates.map((h) => h.id), 2);
  const lockedUserPre = options.lockedUserPre || [];
  const taken = new Set([...(options.lockedUser || []), ...(options.lockedEnemy || []), ...lockedUserPre]);
  if (taken.size) {
    const ranked = [...catalog.heroes].sort((a, b) => b.rtaPresence.prebans - a.rtaPresence.prebans).map((h) => h.id);
    const ownedIds = new Set(owned.map((hero) => hero.id));
    const unseen = ranked.filter((id) => !taken.has(id) && !ownedIds.has(id));
    const open = ranked.filter((id) => !taken.has(id));
    enemyPre = (unseen.length >= prebansEach ? unseen : open).slice(0, prebansEach);
  }
  if (lockedUserPre.length) {
    if (lockedUserPre.length > prebansEach || lockedUserPre.some((id) => !byId[id])) {
      return {
        ok: false,
        reason: "預禁對不上這個分段，或是不在賽季模型裡，這步建議無效。",
        gear,
        edges,
        unknown: roster.unknown,
      };
    }
    const ranked = [...catalog.heroes].sort((a, b) => b.rtaPresence.prebans - a.rtaPresence.prebans).map((h) => h.id);
    const rest = prebansEach - lockedUserPre.length;
    const pool = ranked.filter((id) => !taken.has(id) && !enemyPre.includes(id));
    const ownedIds = new Set(owned.map((hero) => hero.id));
    const unowned = pool.filter((id) => !ownedIds.has(id));
    const partners = (unowned.length ? unowned : pool).slice(0, 8);
    const extras = rest === 0 ? [[]] : combinations(partners, rest);
    userPairs = extras.map((extra) => [...lockedUserPre, ...extra]);
  }

  const plans = [
    { id: "s3-burn", order: ["S3", "S2", "S1"], burn: true },
    { id: "s3", order: ["S3", "S2", "S1"], burn: false },
    { id: "s1-burn", order: ["S1", "S3", "S2"], burn: true },
    { id: "s1", order: ["S1", "S3", "S2"], burn: false },
  ];

  let best = null;
  const considered = [];
  let seed = 1;
  for (const userPre of userPairs) {
    const drafted = runDraft({
      catalog, owned, byId, edges, userPre, enemyPre, userFirst,
      lockedUser: options.lockedUser || [],
      lockedEnemy: options.lockedEnemy || [],
    });
    if (!drafted) continue;
    let bestPlan = null;
    for (const plan of plans) {
      let wins = 0;
      let sampleLog = null;
      for (let t = 0; t < trials; t += 1) {
        const fight = fightFromRoster(drafted, roster, catalog, plan, enhanceMode, mulberry32(seed));
        seed += 1;
        if (fight.winner === "user") wins += 1;
        if (!sampleLog || (fight.winner === "user" && sampleLog.winner !== "user")) sampleLog = fight;
      }
      const rate = wins / trials;
      const entry = { plan, rate, log: sampleLog };
      if (!bestPlan || rate > bestPlan.rate) bestPlan = entry;
    }
    const line = {
      userPre,
      enemyPre,
      draft: drafted,
      plan: bestPlan.plan,
      rate: bestPlan.rate,
      log: bestPlan.log,
      reason: explain(drafted, bestPlan, byId, edges),
    };
    considered.push(line);
    if (!best || line.rate > best.rate) best = line;
  }
  considered.sort((a, b) => b.rate - a.rate);
  return {
    ok: Boolean(best),
    best,
    alternatives: considered.slice(0, 3),
    considered,
    gear,
    edges,
    unknown: roster.unknown,
    settings: {
      prebansEach,
      userFirst,
      enhanceMode,
      trials,
      season: catalog.provenance.rtaSeasonLabel,
    },
  };
}

function runDraft({ catalog, owned, byId, edges, userPre, enemyPre, userFirst, lockedUser = [], lockedEnemy = [] }) {
  const banned = new Set([...userPre, ...enemyPre]);
  const ownedIds = new Set(owned.map((h) => h.id));
  const picked = { user: [], enemy: [] };
  const pattern = [1, 2, 2, 2, 2, 1];
  let side = userFirst ? "user" : "enemy";
  const steps = [];
  let userLock = 0;
  let enemyLock = 0;
  for (const n of pattern) {
    for (let i = 0; i < n; i += 1) {
      const locked = side === "user" ? lockedUser[userLock] : lockedEnemy[enemyLock];
      let choiceId;
      if (locked) {
        if (banned.has(locked) || picked.user.includes(locked) || picked.enemy.includes(locked)) return null;
        if (side === "user" && !ownedIds.has(locked)) return null;
        if (side === "enemy" && !byId[locked]) return null;
        choiceId = locked;
        if (side === "user") userLock += 1;
        else enemyLock += 1;
      } else {
        const pool = catalog.heroes.filter((h) => !banned.has(h.id) && !picked.user.includes(h.id) && !picked.enemy.includes(h.id));
        const available = side === "user" ? pool.filter((h) => ownedIds.has(h.id)) : pool;
        const unowned = available.filter((h) => !ownedIds.has(h.id));
        const legal = side === "enemy" && unowned.length ? unowned : available;
        if (!legal.length) return null;
        choiceId = legal
          .map((h) => ({ h, score: pickScore(h, side, picked, edges, byId) }))
          .sort((a, b) => b.score - a.score)[0].h.id;
      }
      picked[side].push(choiceId);
      steps.push({ side, id: choiceId, protected: picked[side].length === 3 });
    }
    side = side === "user" ? "enemy" : "user";
  }
  if (userLock !== lockedUser.length || enemyLock !== lockedEnemy.length) return null;
  const userBan = choosePostban(picked.enemy, picked.user, edges, byId);
  const enemyBan = choosePostban(picked.user, picked.enemy, edges, byId);
  const userFight = picked.user.filter((id) => id !== enemyBan);
  const enemyFight = picked.enemy.filter((id) => id !== userBan);
  if (userFight.length !== 4 || enemyFight.length !== 4) return null;
  return { steps, picked, userBan, enemyBan, userFight, enemyFight, userFirst };
}

function pickScore(hero, side, picked, edges, byId) {
  const played = hero.rtaPresence.wins + hero.rtaPresence.losses;
  let score = Math.log10(played + 10);
  const own = picked[side];
  const opp = picked[side === "user" ? "enemy" : "user"];
  if (own.length === 2) score += uniqueValue(hero);
  for (const id of opp) score += answers(edges, hero.id, id).length * 2.2;
  for (const id of own) score += answers(edges, id, hero.id).length * -0.4;
  for (const id of opp) score += answers(edges, id, hero.id).length * -0.8;
  if (side === "enemy") score += hero.rtaPresence.prebans / 2000000;
  return score;
}

function uniqueValue(hero) {
  const kinds = Object.values(hero.skills).flatMap((s) => (s.effects || []).map((e) => e.kind));
  let n = 0;
  if (kinds.includes("speedCap")) n += 4;
  if (kinds.includes("soulCut")) n += 3;
  if (kinds.includes("crPush") && Object.values(hero.skills).some((s) => (s.effects || []).some((e) => e.atBattleStart))) n += 3;
  if (kinds.includes("revive")) n += 2;
  return n;
}

function choosePostban(opponentPicks, ownPicks, edges, byId) {
  const protectedId = opponentPicks[2];
  let best = null;
  let bestScore = -1;
  for (const id of opponentPicks) {
    if (id === protectedId) continue;
    let score = uniqueValue(byId[id]);
    for (const own of ownPicks) score += answers(edges, id, own).length * 2;
    score += Math.log10((byId[id].rtaPresence.wins + byId[id].rtaPresence.losses) + 10);
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function explain(draft, bestPlan, byId, edges) {
  const names = (ids) => ids.map((id) => byId[id].nameZh).join("、");
  const protectedUser = byId[draft.picked.user[2]].nameZh;
  const bits = [];
  bits.push(`估計勝率來自 ${bestPlan.log ? "同一套" : ""}沙盤，不是保證。`);
  const link = [];
  for (const id of draft.userFight) {
    for (const enemy of draft.enemyFight) {
      const why = answers(edges, id, enemy)[0];
      if (why) link.push(`${byId[id].nameZh} 對 ${byId[enemy].nameZh}：${why.why}`);
    }
  }
  if (link[0]) bits.push(link[0]);
  bits.push(`第三選是保護位，留下了${protectedUser}。`);
  bits.push(bestPlan.plan.burn ? "技能順序優先大招，並在魂夠且燒魂效果有數字時才燒。" : "這條線不燒魂，勝率較高。");
  if (bestPlan.log?.firstActor) bits.push(`開場第一動是${bestPlan.log.firstActor}。`);
  return { summary: bits[1] || bits[0], lines: bits, names, link };
}

export function simulateFight(draft, plan, byId, enhanceMode, rand) {
  const rosterSide = (ids, side, rosterLookup) => ids.map((id) => {
    const def = byId[id];
    const fromRoster = rosterLookup(id, side);
    const unit = unitFrom(fromRoster, def, enhanceMode);
    unit.side = side;
    return unit;
  });
  // The caller stuffs stats onto draft via closure? We'll pass units instead.
  return simulateUnits(draft.userUnits, draft.enemyUnits, plan, rand);
}

function makeFightUnits(draft, roster, catalog, enhanceMode, enemyMode = "reference") {
  const owned = Object.fromEntries((roster?.heroes || []).map((h) => [h.id, h]));
  const make = (id, side) => {
    const def = fightRecord(catalog, id);
    if (!def) throw new Error(`沒有公開技能倍率：${id}`);
    const own = side === "user" ? owned[id] : null;
    const ref = def.reference?.median;
    const gearNames = def.rtaGear?.setCombos?.[0]?.names || [];
    const stats = (side === "user" && own) ? own : {
      hp: ref?.hp ?? def.base.hp,
      attack: ref?.attack ?? def.base.attack,
      defense: ref?.defense ?? def.base.defense,
      speed: ref?.speed ?? def.base.speed,
      crit: ref?.crit ?? def.base.crit,
      critDamage: ref?.critDamage ?? def.base.critDamage,
      effectiveness: ref?.effectiveness ?? def.base.effectiveness,
      effectResistance: ref?.effectResistance ?? def.base.effectResistance,
      sets: gearNames,
    };
    if (enemyMode === "reference" && side === "enemy") {
      stats.sets = gearNames.length ? gearNames : stats.sets;
    }
    if (draft.rule === "resist") stats.effectResistance = (stats.effectResistance || 0) + 50;
    const unit = unitFrom({
      hp: stats.hp,
      attack: stats.attack,
      defense: stats.defense,
      speed: stats.speed,
      crit: stats.crit,
      critDamage: stats.critDamage,
      effectiveness: stats.effectiveness,
      effectResistance: stats.effectResistance,
      sets: stats.sets || [],
    }, def, side === "enemy" ? "max" : enhanceMode);
    unit.side = side;
    unit.rule = draft.rule || "";
    unit.guidingLightRate = null;
    unit.artifactPool = side === "enemy" ? artifactPool(catalog, def) : [];
    if (def.role === "ranger" && side !== "enemy") {
      const light = (def.rtaGear?.artifacts || []).find((art) => (art.names || [])[0] === "Guiding Light");
      if (light && typeof light.pickRate === "number") unit.guidingLightRate = light.pickRate / 100;
    }
    if (side === "enemy" && opensOnFullCooldown(def) != null) unit.sets = ["Warfare"];
    return unit;
  };
  return {
    user: (draft.userFight || []).map((id) => make(id, "user")),
    enemy: (draft.enemyFight || []).map((id) => make(id, "enemy")),
  };
}

export function fightFromRoster(draft, roster, catalog, plan, enhanceMode, rand, enemyMode = "reference") {
  const made = makeFightUnits(draft, roster, catalog, enhanceMode, enemyMode);
  return simulateUnits(made.user, made.enemy, plan, rand, draft.userFirst !== false);
}

function openPassives(units, rand, log) {
  for (const unit of units) {
    for (const effect of unit.passives) {
      if (effect.kind === "fixOwnSpeed" || effect.kind === "speedCap") unit.lockedSpeed = unit.baseSpeed;
      if (effect.kind === "crPush" && effect.atBattleStart) {
        unit.cr = Math.min(100, unit.cr + effect.amount);
        log.push(`${unit.nameZh} 開場戰鬥準備度 +${effect.amount}（技能原文）。`);
      }
    }
  }
  applyBattleStart(units, rand, log);
}

function advanceActor(units, userFirst) {
  const living = units.filter((unit) => unit.alive);
  if (!living.length) return null;
  const ready = living.filter((unit) => unit.cr >= 100);
  if (ready.length) return actingOrder(ready, units, userFirst)[0];
  let dt = Infinity;
  for (const unit of living) dt = Math.min(dt, (100 - unit.cr) / effectiveSpeed(unit, units));
  for (const unit of living) unit.cr += effectiveSpeed(unit, units) * dt;
  return actingOrder(living, units, userFirst)[0];
}

function ultWave(catalog, roster, userIds, enemyIds, userFirst, rand) {
  const made = makeFightUnits({ userFight: userIds, enemyFight: enemyIds, userFirst }, roster, catalog, "base");
  const units = [...made.user, ...made.enemy];
  const log = [];
  openPassives(units, rand, log);
  const order = actingOrder(made.enemy.filter((unit) => unit.alive), units, userFirst);
  for (const actor of order) {
    if (!actor.alive || !made.user.some((unit) => unit.alive)) break;
    const parts = splitSkill(actor.skills?.S3);
    takeTurn(actor, units, { order: ["S3"], burn: false }, rand, log);
    if (!parts.damage && made.user.some((unit) => unit.alive)) {
      takeTurn(actor, units, { order: ["S2", "S1"], burn: false }, rand, log);
    }
  }
  const hpById = {};
  for (const unit of made.user) hpById[unit.id] = unit.alive ? Math.max(0, unit.hp) / unit.maxHp : 0;
  const alive = made.user.filter((unit) => unit.alive).length;
  return { chance: made.user.length ? alive / made.user.length : 0, hpById, log };
}

function simulateUnits(userUnits, enemyUnits, plan, rand, userFirst = true) {
  const units = [...userUnits, ...enemyUnits];
  const log = [];
  for (const unit of units) {
    for (const effect of unit.passives) {
      if (effect.kind === "fixOwnSpeed" || effect.kind === "speedCap") unit.lockedSpeed = unit.baseSpeed;
      if (effect.kind === "crPush" && effect.atBattleStart) {
        unit.cr = Math.min(100, unit.cr + effect.amount);
        log.push(`${unit.nameZh} 開場戰鬥準備度 +${effect.amount}（技能原文）。`);
      }
    }
  }
  for (const side of ["user", "enemy"]) {
    const group = units.filter((unit) => unit.side === side);
    const rule = group[0]?.rule || "";
    if (!group.length) continue;
    if (rule === "support" || rule === "attack") {
      if (!group[0].purse) group[0].purse = { value: 0 };
      group[0].purse.value += 10;
      log.push("戰鬥開始，支援：獲得 10 點靈魂。");
    }
    if (rule === "defense") log.push("戰鬥開始，防禦：2 回合內根據等級產生等比的防護罩。沒有印吸收量，不另編。");
  }
  applyBattleStart(units, rand, log);
  let firstActor = null;
  let actions = 0;
  let winner = null;
  while (actions < 36 && !winner) {
    const living = units.filter((u) => u.alive);
    const ready = living.filter((u) => u.cr >= 100);
    let actor;
    if (ready.length) {
      actor = actingOrder(ready, units, userFirst)[0];
    } else {
      let dt = Infinity;
      for (const unit of living) dt = Math.min(dt, (100 - unit.cr) / effectiveSpeed(unit, units));
      for (const unit of living) unit.cr += effectiveSpeed(unit, units) * dt;
      actor = actingOrder(living, units, userFirst)[0];
    }
    if (!firstActor) firstActor = actor.nameZh;
    takeTurn(actor, units, plan, rand, log);
    actions += 1;
    winner = winnerOf(userUnits, enemyUnits);
  }
  if (!winner) winner = "draw";
  const hpLeft = (list) => list.map((u) => `${u.nameZh} ${Math.max(0, Math.round(u.hp / u.maxHp * 100))}%`).join("、");
  return {
    winner,
    firstActor,
    actions,
    log: log.slice(0, 28),
    userHp: hpLeft(userUnits),
    enemyHp: hpLeft(enemyUnits),
  };
}

function actingOrder(living, units, userFirst) {
  const lead = userFirst === false ? "enemy" : "user";
  return living.slice().sort((a, b) => b.cr - a.cr || effectiveSpeed(b, units) - effectiveSpeed(a, units) || (b.side === lead) - (a.side === lead));
}

function effectiveSpeed(unit, units) {
  let speed = unit.fixOwn ? unit.lockedSpeed : unit.baseSpeed;
  if (unit.passives.some((e) => e.kind === "fixOwnSpeed")) speed = unit.lockedSpeed;
  for (const other of units) {
    if (!other.alive || other.id === unit.id) continue;
    const cap = other.passives.find((e) => e.kind === "speedCap");
    if (cap) speed = Math.min(speed, other.lockedSpeed * cap.ratio);
  }
  return Math.max(1, speed);
}

function winnerOf(userUnits, enemyUnits) {
  if (enemyUnits.every((u) => !u.alive)) return "user";
  if (userUnits.every((u) => !u.alive)) return "enemy";
  return null;
}

const CAST_KINDS = new Set([
  "heal", "crPush", "crPushback", "dispelBuff", "dispelDebuff", "stun", "fear", "sleep",
  "silence", "provoke", "defDown", "atkDown", "unbuffable", "uncounterable", "extraTurn",
  "barrier", "skillNull", "cutBuffDuration",
]);

const BUFF_KINDS = new Set(["heal", "barrier", "skillNull", "extraTurn", "dispelDebuff", "crPush"]);
const DEBUFF_KINDS = new Set([
  "stun", "fear", "sleep", "silence", "provoke", "defDown", "atkDown",
  "unbuffable", "uncounterable", "crPushback", "dispelBuff", "cutBuffDuration",
]);

function effectHasNumber(effect) {
  if (typeof effect?.amount === "number" || typeof effect?.ratio === "number" || typeof effect?.turns === "number") return true;
  return /\d/.test(String(effect?.source || ""));
}

function effectBucket(effect) {
  if (!effect || effect.simulated === false || effect.kind === "unparsed" || !effectHasNumber(effect)) return "";
  if (effect.kind === "crPush") return String(effect.who || "").includes("enem") ? "debuff" : "buff";
  if (BUFF_KINDS.has(effect.kind)) return "buff";
  if (DEBUFF_KINDS.has(effect.kind)) return "debuff";
  return "";
}

export function splitSkill(skill) {
  if (!skill) return { damage: null, buffs: [], debuffs: [] };
  const scaling = (skill.selfHpScaling || 0) + (skill.selfAtkScaling || 0) + (skill.selfDefScaling || 0) + (skill.selfSpdScaling || 0);
  const listed = typeof skill.rate === "number" && typeof skill.pow === "number" && skill.rate > 0 && skill.pow > 0;
  const damage = listed || scaling > 0
    ? { rate: listed ? skill.rate : 0, pow: listed ? skill.pow : 0, targets: skill.targets || 1, scaling }
    : null;
  const buffs = [];
  const debuffs = [];
  for (const effect of skill.effects || []) {
    const bucket = effectBucket(effect);
    if (bucket === "buff") buffs.push(effect);
    else if (bucket === "debuff") debuffs.push(effect);
  }
  return { damage, buffs, debuffs };
}

function buffReceivers(skill, actor, allies) {
  const text = skill.text || "";
  const exceptCaster = /except for the caster|other than the caster/i.test(text);
  if (!exceptCaster && /to the caster/i.test(text)) return [actor];
  const who = (skill.effects || []).map((effect) => effect.who || "").join(" ");
  if (/\ballies\b/i.test(who) && !exceptCaster) return allies.slice();
  let pool = allies.filter((unit) => unit.id !== actor.id);
  if (!exceptCaster && /\bcaster\b/i.test(who) && !/\btarget\b/i.test(who)) pool = [actor];
  if (!pool.length) pool = allies.slice();
  pool.sort((left, right) => left.baseSpeed - right.baseSpeed || left.nameZh.localeCompare(right.nameZh, "zh"));
  return pool.slice(0, 1);
}

function canCast(skill) {
  if (!skill || skill.passive) return false;
  if ((skill.rate || 0) <= 0 && /^at the start/i.test(skill.text || "") && !skill.cooldown) return false;
  if ((skill.rate || 0) > 0) return true;
  return (skill.effects || []).some((effect) => effect.simulated !== false && CAST_KINDS.has(effect.kind));
}

function takeTurn(actor, units, plan, rand, log) {
  actor.cr = 0;
  for (const slot of ["S1", "S2", "S3"]) {
    if (actor.cdLeft[slot] > 0) actor.cdLeft[slot] -= 1;
  }
  if (!actor.alive) return;
  refreshEnemyArtifact(actor, units, rand, log, "start");
  if (actor.debuffs.some((d) => d.kind === "stun" || d.kind === "fear" || d.kind === "sleep")) {
    log.push(`${actor.nameZh} 無法行動。`);
    tickDebuffs(actor);
    return;
  }
  const forced = actor.debuffs.some((d) => d.kind === "provoke");
  const silenced = actor.debuffs.some((d) => d.kind === "silence");
  const order = forced ? ["S1"] : plan.order;
  let skill = null;
  for (const slot of order) {
    const candidate = actor.skills[slot];
    if (!candidate || candidate.passive) continue;
    if (actor.cdLeft[slot] > 0) continue;
    if (silenced && slot !== "S1") continue;
    if (!canCast(candidate)) continue;
    skill = candidate;
    break;
  }
  if (!skill) {
    log.push(`${actor.nameZh} 沒有可放的技能。`);
    tickDebuffs(actor);
    return;
  }
  const foes = units.filter((u) => u.alive && u.side !== actor.side);
  const allies = units.filter((u) => u.alive && u.side === actor.side);
  if (!foes.length) return;
  const crLocked = units.some((u) => u.passives.some((e) => e.kind === "crLockOnCasterTurn") && u.id === actor.id && actor.passives.some((e) => e.kind === "crLockOnCasterTurn"));
  const purse = units.find((u) => u.side === actor.side);
  if (!purse.purse) purse.purse = { value: 0 };
  const burnFx = (skill.soulburnEffects || []).filter((e) => e.kind !== "unparsed" && e.simulated !== false);
  const doBurn = plan.burn && skill.soulburnCost && purse.purse.value >= skill.soulburnCost && burnFx.length > 0;
  if (doBurn) purse.purse.value -= skill.soulburnCost;
  const skillParts = splitSkill(skill);
  const support = !skillParts.damage && (skillParts.buffs.length > 0 || skillParts.debuffs.length > 0);
  const targets = support && skillParts.buffs.length
    ? buffReceivers(skill, actor, allies)
    : pickTargets(foes, skill.targets || (skill.effects?.length ? foes.length : 1));
  if (!support && !targets.length) {
    log.push(`${actor.nameZh} 單目標打不到隱身的人。`);
    tickDebuffs(actor);
    refreshTurnStealth(actor, rand, log);
    refreshEnemyArtifact(actor, units, rand, log, "end", skill);
    refreshDef(actor);
    return;
  }
  const parts = [];
  for (const target of targets) {
    if (support) {
      applyEffects(skill, actor, target, allies, foes, units, doBurn, burnFx, crLocked, rand, log, true);
      parts.push(target.nameZh);
      continue;
    }
    const relation = elementRelation(actor.attribute, target.attribute);
    const glance = relation === "disadvantage" && rand() < 0.5;
    const cannotCrit = actor.passives.some((e) => e.kind === "cannotCrit") || (skill.effects || []).some((e) => e.kind === "cannotCrit");
    const alwaysCrit = (skill.effects || []).some((e) => e.kind === "alwaysCrit");
    let hitMult = 1;
    if (glance) hitMult = 0.75;
    else if (!cannotCrit && (alwaysCrit || rand() < Math.min(100, actor.crit) / 100)) hitMult = Math.min(3.5, actor.cd / 100);
    if (relation === "advantage") hitMult *= 1.1;
    let damage = skillDamage(actor, target, skill, hitMult);
    if (target.barrier > 0 && damage > 0) {
      const absorbed = Math.min(target.barrier, damage);
      target.barrier -= absorbed;
      damage -= absorbed;
    }
    if ((target.buffs || []).includes("skillNull") && damage > 0) {
      damage = 0;
      target.buffs = target.buffs.filter((b) => b !== "skillNull");
    }
    target.hp -= damage;
    if (target.hp <= 0) target.alive = false;
    if (!glance) applyEffects(skill, actor, target, allies, foes, units, doBurn, burnFx, crLocked, rand, log, false);
    parts.push(`${target.nameZh}${glance ? "擦傷" : ""}${Math.round(damage)}`);
  }
  if (skill.cooldown) actor.cdLeft[skill.slot] = skill.cooldown;
  else if (skill.slot !== "S1" && skill.cooldownShown == null) actor.cdLeft[skill.slot] = 99;
  const soulCut = foes.some((u) => u.alive && u.passives.some((e) => e.kind === "soulCut" && e.ratio >= 1));
  if (!soulCut) purse.purse.value += skill.soulGain || 0;
  const burnNote = doBurn ? `，燒魂 ${skill.soulburnCost}` : "";
  log.push(`${actor.nameZh} ${skill.name}${burnNote} → ${parts.join("、")}`);
  if ((skill.effects || []).some((e) => e.kind === "extraTurn")) {
    actor.cr = 100;
    log.push(`${actor.nameZh} 獲得再行動。`);
  }
  if (/all stats are doubled/i.test(skill.text || "") && !actor.statsDoubled) {
    actor.statsDoubled = true;
    actor.atk *= 2;
    actor.def *= 2;
    actor.baseDef *= 2;
    actor.maxHp *= 2;
    actor.hp = Math.min(actor.maxHp, actor.hp * 2);
    actor.baseSpeed *= 2;
    actor.speed *= 2;
    actor.lockedSpeed *= 2;
    log.push(`${actor.nameZh} 全能力值變 2 倍（技能原文）。`);
  }
  tickDebuffs(actor);
  refreshTurnStealth(actor, rand, log);
  refreshEnemyArtifact(actor, units, rand, log, "end", skill);
  refreshDef(actor);
}

function pickTargets(foes, count) {
  const aoe = count >= foes.length;
  const pool = aoe ? foes.slice() : foes.filter((unit) => !(unit.buffs || []).includes("stealth"));
  if (!pool.length) return [];
  const sorted = pool.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
  if (aoe || count >= pool.length) return sorted;
  return sorted.slice(0, Math.max(1, count));
}

function applyEffects(skill, actor, target, allies, foes, units, doBurn, burnFx, crLocked, rand, log, support = false) {
  const ignoreRes = doBurn && burnFx.some((e) => e.kind === "ignoreResistance");
  const forcedChance = doBurn ? burnFx.find((e) => e.kind === "effectChance") : null;
  for (const effect of skill.effects || []) {
    if (effect.simulated === false) continue;
    if (effect.kind === "heal") {
      const scaling = (skill.options || []).find((o) => o.selfHpScaling)?.selfHpScaling;
      if (effect.full) {
        for (const ally of allies) ally.hp = ally.maxHp;
      } else if (scaling) {
        const gain = actor.hp * scaling * (1 + (skill.enhanceHealingApplied || 0));
        for (const ally of allies) ally.hp = Math.min(ally.maxHp, ally.hp + gain);
      }
    } else if (effect.kind === "crPush" && !crLocked) {
      const amount = effect.amount || 0;
      const who = effect.who || "";
      let receivers = [actor];
      if (who.includes("allies")) receivers = allies;
      else if (who.includes("enem")) receivers = [target];
      else if (support && (who.includes("target") || who === "")) receivers = [target];
      for (const unit of receivers) {
        if (unit.passives?.some((e) => e.kind === "crImmune")) continue;
        unit.cr = Math.min(100, unit.cr + amount);
      }
    } else if (effect.kind === "crPushback") {
      const amount = effect.amount != null
        ? effect.amount
        : effect.amountMin + rand() * ((effect.amountMax || effect.amountMin) - effect.amountMin);
      const group = effect.who === "all enemies" ? foes : [target];
      for (const unit of group) {
        if (unit.passives.some((e) => e.kind === "crImmune")) continue;
        unit.cr = Math.max(0, unit.cr - amount);
      }
    } else if (effect.kind === "dispelBuff") {
      target.buffs = [];
      target.barrier = 0;
    } else if (["stun", "fear", "sleep", "silence", "provoke", "defDown", "atkDown", "unbuffable", "uncounterable"].includes(effect.kind)) {
      let chance = forcedChance ? forcedChance.chance : (effect.chance ?? 1);
      chance = Math.min(1, chance + (skill.enhanceEffectPctApplied || 0));
      if (rand() > chance) continue;
      if (!ignoreRes) {
        const resist = Math.min(100, Math.max(15, target.res - actor.eff)) / 100;
        if (rand() < resist) continue;
      }
      const turns = effect.turns || (doBurn ? burnFx.find((e) => e.kind === "defDownTurns")?.turns : null) || 1;
      target.debuffs.push({ kind: effect.kind, turns, value: effect.value || 0 });
    }
    refreshDef(target);
  }
}

function refreshDef(unit) {
  const down = (unit.debuffs || []).find((d) => d.kind === "defDown" && d.value);
  unit.def = down ? unit.baseDef * (1 - down.value) : unit.baseDef;
}

function tickDebuffs(actor) {
  actor.debuffs = (actor.debuffs || []).filter((d) => {
    d.turns -= 1;
    return d.turns > 0;
  });
  if (actor.stealthTurns > 0) {
    actor.stealthTurns -= 1;
    if (actor.stealthTurns <= 0) actor.buffs = (actor.buffs || []).filter((buff) => buff !== "stealth");
  }
}

export function sourceBasis(catalog) {
  const provenance = catalog?.provenance || {};
  const problems = [];
  if (!provenance.fribbelsCommit) problems.push("沒有 Fribbels 英雄資料庫的版本");
  if (!provenance.gamePatchAssumed) problems.push("沒有標示遊戲版本");
  if (!provenance.rtaSeason || !provenance.rtaSeasonLabel) problems.push("沒有賽季");
  const database = catalog?.database || [];
  if (database.length < 100) problems.push(`英雄資料庫只有 ${database.length} 名`);
  const codes = new Set(database.map((row) => row.code));
  const heroes = catalog?.heroes || [];
  if (heroes.length < 10) problems.push("賽季核心不足，建議無效");
  for (const hero of heroes) {
    if (!codes.has(hero.code)) problems.push(`${hero.nameZh || hero.code} 不在英雄資料庫`);
    for (const slot of ["S1", "S2", "S3"]) {
      const skill = hero.skills?.[slot];
      if (!skill || typeof skill.rate !== "number" || typeof skill.pow !== "number") {
        problems.push(`${hero.nameZh || hero.code} 的 ${slot} 沒有 Fribbels 倍率`);
      }
    }
    if (typeof hero.rtaPresence?.prebans !== "number") problems.push(`${hero.nameZh} 沒有賽季預禁數`);
    if (!hero.rtaGear?.setCombos?.length) problems.push(`${hero.nameZh} 沒有賽季套裝`);
    if (typeof hero.reference?.median?.speed !== "number" && typeof hero.base?.speed !== "number") {
      problems.push(`${hero.nameZh} 沒有可用的速度`);
    }
  }
  if (!catalog?.artifactNames || !Object.keys(catalog.artifactNames).length) problems.push("沒有神器資料");
  return {
    ok: problems.length === 0,
    problems,
    version: versionOf(catalog),
  };
}

export function versionOf(catalog) {
  const provenance = catalog?.provenance || {};
  return {
    fetchedOn: provenance.fetchedOn || null,
    fribbelsCommit: provenance.fribbelsCommit || null,
    fribbelsCommitDate: provenance.fribbelsCommitDate || null,
    patch: provenance.gamePatchAssumed || null,
    patchZh: provenance.gamePatchAssumedZh || provenance.gamePatchAssumed || null,
    season: provenance.rtaSeason || null,
    seasonLabel: provenance.rtaSeasonLabel || null,
    heroCount: catalog?.database?.length || 0,
    metaCount: catalog?.heroes?.length || 0,
    artifactCount: catalog?.artifactNames ? Object.keys(catalog.artifactNames).length : 0,
  };
}

function metaRoster(catalog) {
  return {
    label: "賽季參考面板",
    warning: "沙盤對手用 Fribbels Hero Library 的中位數；沒有中位數時用資料庫裡的滿覺醒基礎值，不另編數字。",
    heroes: catalog.heroes.map((hero) => {
      const median = hero.reference?.median;
      const stats = median || hero.base;
      const combo = hero.rtaGear?.setCombos?.[0];
      const artifact = hero.rtaGear?.artifacts?.[0]?.names?.[0] || null;
      return {
        name: hero.name,
        speed: stats.speed,
        attack: stats.attack,
        hp: stats.hp,
        defense: stats.defense,
        crit: stats.crit,
        critDamage: stats.critDamage,
        effectiveness: stats.effectiveness,
        effectResistance: stats.effectResistance,
        artifact,
        sets: combo?.names || [],
        sample: !median,
      };
    }),
  };
}

function invalid(catalog, title, reason) {
  const summary = reason || title;
  return {
    ok: false,
    reason: { summary, lines: [summary] },
    action: { kind: "blocked", title, detail: summary, burn: null },
    rate: null,
    version: versionOf(catalog),
    basis: sourceBasis(catalog),
  };
}


function presenceOf(catalog, id) {
  const season = (catalog.seasonHeroes || []).find((hero) => hero.id === id);
  if (season?.rtaPresence) return season.rtaPresence;
  return (catalog.heroes || []).find((hero) => hero.id === id)?.rtaPresence || null;
}

function gamesOf(presence) {
  if (!presence) return 0;
  if (typeof presence.games === "number") return presence.games;
  return (presence.wins || 0) + (presence.losses || 0);
}

function takeIds(list, count, skip) {
  const picked = [];
  for (const hero of list) {
    const id = hero.id || hero;
    if (skip.has(id) || picked.includes(id)) continue;
    picked.push(id);
    if (picked.length === count) break;
  }
  return picked;
}

function onePlan(side, id, label, preSource, pickSource, why) {
  const picks = takeIds(pickSource, 5, new Set());
  const prebans = takeIds(preSource, 2, new Set(picks));
  return { id, side, label, prebans, picks, why };
}

function codeIndex(catalog) {
  const index = new Map();
  for (const hero of [...(catalog.seasonHeroes || []), ...(catalog.heroes || [])]) {
    if (hero?.code && hero.id && !index.has(hero.code)) index.set(hero.code, hero.id);
  }
  return index;
}

function picksFromSlots(slots, ownedIds, codes) {
  const picks = [];
  const take = (row) => {
    const id = codes.get(row?.code);
    if (!id || !ownedIds.has(id) || picks.includes(id)) return false;
    picks.push(id);
    return true;
  };
  for (const slot of slots) {
    for (const row of slot || []) {
      if (take(row)) break;
    }
  }
  for (const slot of slots) {
    for (const row of slot || []) {
      if (picks.length === 5) return picks;
      take(row);
    }
  }
  return picks;
}

function prebansFromPairs(pairs, picks, codes) {
  for (const pair of pairs || []) {
    const ids = [];
    for (const code of pair.codes || []) {
      const id = codes.get(code);
      if (id && !ids.includes(id)) ids.push(id);
    }
    if (ids.length < 2) continue;
    if (ids.some((id) => picks.includes(id))) continue;
    return ids.slice(0, 2);
  }
  return [];
}

function commonPlan(catalog, side, ownedIds, byGames) {
  const comps = catalog.seasonComps;
  if (!comps?.prebanPairs || !comps.firstPick || !comps.secondPick) return null;
  const codes = codeIndex(catalog);
  const slots = side === "first"
    ? [comps.firstPick["1"], comps.firstPick["2"], comps.firstPick["3"], comps.firstPick["4+5"]]
    : [comps.secondPick["1+2"], comps.secondPick["3"], comps.secondPick["4"], comps.secondPick["5"]];
  const picks = picksFromSlots(slots, ownedIds, codes);
  for (const hero of byGames) {
    if (picks.length === 5) break;
    if (!picks.includes(hero.id)) picks.push(hero.id);
  }
  let prebans = prebansFromPairs(comps.prebanPairs, picks, codes);
  if (prebans.length < 2) {
    const pool = (catalog.seasonHeroes || []).filter((hero) => hero.rtaPresence);
    prebans = takeIds([...pool].sort((left, right) => (right.rtaPresence.prebans || 0) - (left.rtaPresence.prebans || 0)), 2, new Set(picks));
  }
  const label = side === "first" ? "先手常見組合" : "後手常見組合";
  const why = side === "first"
    ? "預禁用本季最常一起被預禁、而且不是這套要選的組合。選角按本季先手各手的常見人選，從你帳號裡依序取。"
    : "預禁用本季最常一起被預禁、而且不是這套要選的組合。選角按本季後手各手的常見人選，從你帳號裡依序取。";
  return { id: side === "first" ? "first-common" : "second-common", side, label, prebans, picks: picks.slice(0, 5), why };
}

function ownedIdsOf(roster) {
  const ids = new Set();
  for (const hero of roster?.heroes || []) {
    ids.add(hero.id);
    ids.add(canonicalId(hero.id));
    const person = personOf(hero.id);
    if (!person) continue;
    ids.add(person.id);
    for (const also of person.also || []) ids.add(also);
  }
  return ids;
}

function fightRoster(roster, catalog) {
  const modelIds = new Set((catalog.heroes || []).map((hero) => hero.id));
  const heroes = (roster?.heroes || []).map((hero) => ({ ...hero }));
  const byId = new Map(heroes.map((hero) => [hero.id, hero]));
  for (const person of heroLinks.people) {
    if (!modelIds.has(person.id) || byId.has(person.id)) continue;
    const twin = (person.also || []).map((id) => byId.get(id)).find(Boolean);
    if (!twin) continue;
    const copy = { ...twin, id: person.id };
    heroes.push(copy);
    byId.set(person.id, copy);
  }
  return { ...roster, heroes };
}

const SANDBOX_WHY = "選角用沙盤，你的面板對上推估的對手。不用場次當推薦名單。預禁用本季預禁數最高、而且不是這套要選的人。";

function prebanIds(catalog, avoid, count) {
  const pool = (catalog.seasonHeroes || []).filter((hero) => hero.rtaPresence);
  const source = pool.length ? pool : (catalog.heroes || []);
  const ids = [];
  const ranked = [...source].sort((left, right) => (right.rtaPresence?.prebans || 0) - (left.rtaPresence?.prebans || 0));
  for (const hero of ranked) {
    const id = canonicalId(hero.id);
    if (avoid.has(id) || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length === count) break;
  }
  return ids;
}

function draftHero(catalog, id) {
  if (!id) return null;
  return fightRecord(catalog, id) || fightRecord(catalog, canonicalId(id));
}

function heroProfile(hero) {
  if (!hero) return null;
  const skills = ["S1", "S2", "S3"].map((slot) => splitSkill(hero.skills?.[slot]));
  const speed = hero.reference?.median?.speed ?? hero.base?.speed ?? 0;
  return {
    id: hero.id,
    speed: typeof speed === "number" ? speed : 0,
    damage: skills.some((skill) => skill.damage),
    buff: skills.some((skill) => !skill.damage && skill.buffs.length > 0),
    debuff: skills.some((skill) => skill.debuffs.length > 0),
  };
}

function chancePct(chance) {
  return `${Math.round(chance * 100)}%`;
}

function focusHp(hpById, ids) {
  const rows = (ids || []).map((id) => hpById?.[id]).filter((value) => typeof value === "number");
  if (!rows.length) return 0;
  return rows.reduce((sum, value) => sum + value, 0) / rows.length;
}

function survivalChance(catalog, roster, userIds, enemyIds, userFirst, focusIds) {
  const ours = (userIds || []).filter((id) => draftHero(catalog, id));
  const theirs = (enemyIds || []).filter((id) => draftHero(catalog, id));
  if (!ours.length || !theirs.length) return null;
  const focus = (focusIds || ours).filter((id) => ours.includes(id));
  let chance = 0;
  let hp = 0;
  const trials = 4;
  for (let trial = 0; trial < trials; trial += 1) {
    const wave = ultWave(catalog, roster, ours, theirs, userFirst, mulberry32(trial + 1));
    const ratios = focus.map((id) => wave.hpById[id] ?? 0);
    chance += ratios.filter((value) => value > 0).length / (ratios.length || 1);
    hp += focusHp(wave.hpById, focus);
  }
  return { chance: chance / trials, hp: hp / trials };
}

function formNames(text) {
  const names = [];
  for (const match of String(text || "").matchAll(/\(([^)]{1,24})\)/g)) {
    const name = match[1].trim();
    if (!name || /\d/.test(name)) continue;
    if (!names.includes(name)) names.push(name);
  }
  return names.slice(0, 2);
}

function stealthGrants(skills) {
  const grants = [];
  for (const slot of ["S1", "S2", "S3"]) {
    const text = skills?.[slot]?.text || "";
    for (const sentence of text.split(/(?<=\.)\s+/)) {
      if (!/grant(?:s|ed)?(?: \w+){0,6} stealth|be granted stealth/i.test(sentence)) continue;
      const atBattleStart = /at the start of (?:the first )?battle/i.test(sentence);
      const atTurnEnd = /at the end of the turn/i.test(sentence);
      if (!atBattleStart && !atTurnEnd) continue;
      const chanceMatch = sentence.match(/(\d+(?:\.\d+)?)%\s+chance/i);
      const turnsMatch = sentence.match(/for (\d+) turn/i);
      if (!turnsMatch) continue;
      grants.push({
        slot,
        chance: chanceMatch ? Number(chanceMatch[1]) / 100 : null,
        turns: Number(turnsMatch[1]),
        atBattleStart,
        atTurnEnd,
      });
    }
  }
  return grants;
}

function resourceCuts(skills) {
  const lines = [];
  for (const skill of Object.values(skills || {})) {
    const match = `${skill?.text || ""}`.match(/Decreases the amount of resources gained by the enemy by (\d+)%/i);
    if (match && !lines.includes(`敵方獲得的資源減少 ${match[1]}%`)) lines.push(`敵方獲得的資源減少 ${match[1]}%`);
  }
  return lines;
}

function opensOnFullCooldown(hero) {
  const skill = hero?.skills?.S3;
  if (!skill || typeof skill.cooldownShown !== "number") return null;
  if (!/begins the first battle with (?:a )?full (?:skill )?cooldown count/i.test(`${skill.text || ""} ${skill.textBeforeAwaken || ""}`)) return null;
  return Math.max(0, skill.cooldownShown - (writtenEnhance(hero, "S3").cooldown || 0));
}

function grantStealth(unit, turns, log, why) {
  if (!unit.buffs) unit.buffs = [];
  if (!unit.buffs.includes("stealth")) unit.buffs.push("stealth");
  unit.stealthTurns = Math.max(unit.stealthTurns || 0, turns);
  log.push(`${unit.nameZh} 隱身 ${turns} 回合（${why}）。`);
}

const ARTIFACT_MAX = {
  "Guiding Light": {
    openStealth: 1,
    endStealth: { chance: 0.7, turns: 2, every: 2 },
    advice: "對方沒有神器等級，沙盤用技能頁寫出的最大：回合結束 70% 隱身 2 回合，每 2 回合最多一次。",
  },
  "Aubade Orb": {
    openSouls: 10,
    endSouls: { chance: 1, amount: 5, max: 3 },
    advice: "對方沒有神器等級，沙盤用技能頁寫出的最大：開場 10 魂，回合結束 100% 再獲得 5 魂，最多 3 次。",
  },
  "Unseen Observer": {
    afterNonAttack: { cr: 20, souls: 10 },
    advice: "對方沒有神器等級，沙盤用技能頁寫出的最大：放非攻擊技能後拉條 20%，並獲得 10 魂，魂只拿一次。",
  },
  "Wall of Order": {
    perBuffChance: 0.12,
    endStealth: { chance: 1, turns: 1, every: 1 },
    advice: "對方沒有神器等級，沙盤用技能頁寫出的最大：每個敵方強化 12% 給較大強攻 1 回合，回合結束 100% 隱身 1 回合。技能頁沒有寫強攻增加多少攻擊，不改攻擊力。",
  },
};

function artifactEnglish(catalog, label) {
  if (!label) return "";
  const found = Object.values(catalog?.artifactNames || {}).find((art) => art.name === label || art.nameZh === label);
  return found?.name || "";
}

function artifactPool(catalog, hero) {
  const listed = (hero?.rtaGear?.artifacts || []).filter((art) => art?.names?.[0] && typeof art.pickRate === "number");
  if (listed.length) {
    return listed.map((art) => ({ name: art.names[0], rate: art.pickRate / 100, zh: artifactZh(catalog, art.names[0]) }));
  }
  const builds = e7Record(hero?.code)?.建造 || [];
  return builds.filter((build) => typeof build.使用率 === "number").map((build) => ({
    name: artifactEnglish(catalog, build.神器),
    rate: build.使用率,
    zh: shownZh(build.神器 || "", "無神器"),
  })).filter((row) => row.name);
}

function addSouls(unit, units, amount, log, why) {
  const purse = (units || []).find((row) => row.side === unit.side) || unit;
  if (!purse.purse) purse.purse = { value: 0 };
  purse.purse.value += amount;
  log.push(`${unit.nameZh} ${why}，獲得 ${amount} 魂。`);
}

function rollEnemyArtifact(unit, units, rand, log) {
  if (unit.side !== "enemy" || unit.wornArtifact !== undefined) return;
  let roll = rand();
  let chosen = null;
  for (const row of unit.artifactPool || []) {
    roll -= row.rate;
    if (roll < 0) {
      chosen = row;
      break;
    }
  }
  unit.wornArtifact = chosen?.name || "";
  const spec = ARTIFACT_MAX[unit.wornArtifact];
  if (!spec) return;
  const why = `${chosen.zh} 最大強化`;
  if (spec.openStealth) grantStealth(unit, spec.openStealth, log, why);
  if (spec.openSouls) addSouls(unit, units, spec.openSouls, log, why);
}

function refreshEnemyArtifact(actor, units, rand, log, when, skill) {
  const spec = ARTIFACT_MAX[actor.wornArtifact];
  if (!spec || actor.side !== "enemy") return;
  const zh = (actor.artifactPool || []).find((row) => row.name === actor.wornArtifact)?.zh || "神器";
  if (when === "start" && spec.perBuffChance) {
    const buffs = units.filter((unit) => unit.alive && unit.side !== actor.side).reduce((sum, unit) => sum + (unit.buffs || []).length, 0);
    for (let index = 0; index < buffs; index += 1) {
      if (rand() < spec.perBuffChance) {
        log.push(`${actor.nameZh} ${zh} 最大強化：12% 給較大強攻 1 回合。技能頁沒有寫攻擊增加多少，不改攻擊力。`);
        break;
      }
    }
  }
  if (when === "end" && spec.afterNonAttack && skill && !splitSkill(skill).damage) {
    actor.cr = Math.min(100, actor.cr + spec.afterNonAttack.cr);
    log.push(`${actor.nameZh} ${zh} 最大強化，戰鬥準備度 +${spec.afterNonAttack.cr}。`);
    if (!actor.artifactSoulOnce) {
      actor.artifactSoulOnce = true;
      addSouls(actor, units, spec.afterNonAttack.souls, log, `${zh} 最大強化`);
    }
  }
  if (when === "end" && spec.endStealth) {
    const every = spec.endStealth.every || 1;
    if (actor.artifactStealthAt == null) actor.artifactStealthAt = -every;
    actor.artifactTurns = (actor.artifactTurns || 0) + 1;
    if (actor.artifactTurns - actor.artifactStealthAt >= every && rand() < spec.endStealth.chance) {
      actor.artifactStealthAt = actor.artifactTurns;
      grantStealth(actor, spec.endStealth.turns, log, `${zh} 最大強化`);
    }
  }
  if (when === "end" && spec.endSouls && (actor.artifactSoulProcs || 0) < spec.endSouls.max && rand() < spec.endSouls.chance) {
    actor.artifactSoulProcs = (actor.artifactSoulProcs || 0) + 1;
    addSouls(actor, units, spec.endSouls.amount, log, `${zh} 最大強化`);
  }
}

function applyBattleStart(units, rand, log) {
  for (const unit of units) rollEnemyArtifact(unit, units, rand, log);
  for (const unit of units) {
    for (const grant of stealthGrants(unit.skills)) {
      if (!grant.atBattleStart) continue;
      const chance = grant.chance == null ? 1 : grant.chance;
      if (rand() < chance) grantStealth(unit, grant.turns, log, "技能原文");
    }
    if (typeof unit.guidingLightRate === "number" && rand() < unit.guidingLightRate) {
      grantStealth(unit, 1, log, `引導之光出場 ${Math.round(unit.guidingLightRate * 1000) / 10}%`);
    }
  }
}

function refreshTurnStealth(actor, rand, log) {
  for (const grant of stealthGrants(actor.skills)) {
    if (!grant.atTurnEnd) continue;
    const chance = grant.chance == null ? 1 : grant.chance;
    if (rand() < chance) grantStealth(actor, grant.turns, log, "技能原文");
  }
}

const ARTIFACT_NOTES = {
  "Guiding Light": {
    effect: "開場賦予隱身 1 回合。回合結束再隱身，技能頁未滿是 35%、最大是 70%，都是 2 回合，每 2 回合最多一次。",
    answer: "應對：穿上時開場有隱身，單目標打不到，全體攻擊打得到。",
  },
  "Aubade Orb": {
    effect: "開場獲得 10 魂。回合結束再獲得 5 魂，技能頁未滿是 50%、最大是 100%，最多 3 次。",
    answer: "應對：魂比沒穿時多，燒魂仍看當下魂量。",
  },
  "Unseen Observer": {
    effect: "放非攻擊技能後拉條，技能頁未滿是 10%、最大是 20%，並獲得 10 魂，魂只拿一次。",
    answer: "應對：他放非攻擊技之後會拉條。",
  },
  "Wall of Order": {
    effect: "回合結束隱身，技能頁未滿是 50%、最大是 100%，1 回合。回合開始每個敵方強化有機率給較大強攻，未滿是 6%、最大是 12%。這件不是開場隱身。",
    answer: "應對：開場單目標仍打得到，隱身要等回合結束。",
  },
};

function pagePercent(value, digits = 1) {
  if (typeof value !== "number") return "";
  const scale = 10 ** digits;
  return `${Math.round(value * 100 * scale) / scale}%`;
}

function e7Record(code) {
  return e7Rta.英雄?.[code] || null;
}

export function publicPickRate(code) {
  const value = e7Record(code)?.選擇率;
  return typeof value === "number" ? value : null;
}

export function rankPickerHeroes(heroes, rateOf = (hero) => publicPickRate(hero?.code)) {
  return (heroes || []).map((hero, index) => ({ hero, index })).sort((left, right) => {
    const leftRate = rateOf(left.hero);
    const rightRate = rateOf(right.hero);
    const leftHas = typeof leftRate === "number";
    const rightHas = typeof rightRate === "number";
    if (leftHas !== rightHas) return leftHas ? -1 : 1;
    if (leftHas && leftRate !== rightRate) return rightRate - leftRate;
    const leftFive = left.hero?.rarity === 5 ? 0 : 1;
    const rightFive = right.hero?.rarity === 5 ? 0 : 1;
    if (leftFive !== rightFive) return leftFive - rightFive;
    return left.index - right.index;
  }).map((row) => row.hero);
}

export function enemyPrebanKeepsList(pickedCount, each) {
  return pickedCount < each;
}

function sdHero(code) {
  return e7Sd.英雄?.[code] || null;
}

function signedScore(value) {
  if (typeof value !== "number") return "";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;
}

function pairRecord(ourCode, enemyCode) {
  if (!ourCode || !enemyCode) return null;
  return e7Sd.配對?.[`${ourCode}|${enemyCode}`] || null;
}

function listedSynergy(ourCode, allyCode) {
  if (!ourCode || !allyCode) return null;
  const scores = [];
  for (const row of sdHero(allyCode)?.協同 || []) {
    if (row.代碼 === ourCode && typeof row.分數 === "number") scores.push(row.分數);
  }
  for (const row of sdHero(ourCode)?.協同 || []) {
    if (row.代碼 === allyCode && typeof row.分數 === "number") scores.push(row.分數);
  }
  return scores.length ? Math.max(...scores) : null;
}

export function rtaSummary(hero) {
  const row = e7Record(hero?.code);
  if (!row?.有頁) return "沒有世界競技場頁";
  return `勝率 ${pagePercent(row.勝率)}　選擇 ${pagePercent(row.選擇率)}　禁令前 ${pagePercent(row.禁令前)}　場次 ${row.場次 ?? "頁上沒有"}`;
}

function nameByCode(catalog, code) {
  const pools = [catalog?.database || [], catalog?.heroes || [], catalog?.seasonHeroes || []];
  for (const pool of pools) {
    const hero = pool.find((row) => row.code === code);
    if (hero?.nameZh) return hero.nameZh;
  }
  return "沒有中文名";
}

function e7BuildBits(hero) {
  const row = e7Record(hero?.code);
  if (!row?.有頁 || !row.建造?.length) return [];
  return row.建造.map((build) => {
    const sets = (build.套裝 || []).filter(Boolean).join("、") || "頁上沒有套裝";
    const used = typeof build.使用率 === "number" ? `組合使用率 ${Math.round(build.使用率 * 100)}%，這是套裝組合的比例，不是神器使用率` : "頁上沒有使用率";
    const win = typeof build.勝率 === "number" ? `，勝率 ${pagePercent(build.勝率)}` : "，頁上沒有勝率";
    return `套裝 ${sets}，神器 ${shownZh(build.神器 || "無神器", "無神器")}，${used}${win}`;
  });
}

function rtaDetailLines(catalog, hero) {
  const row = e7Record(hero?.code);
  if (!row?.有頁) return ["世界競技場頁：沒有這一頁，不另編。"];
  const lines = [`世界競技場頁，${e7Rta.賽季}，勝率區間 ${e7Rta.勝率區間}：梯隊 ${row.梯隊}，勝率 ${pagePercent(row.勝率)}，選擇率 ${pagePercent(row.選擇率)}，禁令前 ${pagePercent(row.禁令前)}，禁令後 ${pagePercent(row.禁令後)}，場次 ${row.場次 ?? "頁上沒有"}。`];
  lines.push(row.速度
    ? `速度分位：25 ${row.速度["25"]}、50 ${row.速度["50"]}、75 ${row.速度["75"]}、90 ${row.速度["90"]}。`
    : "速度分位：頁上沒有。");
  if (row.能力值) {
    const bits = Object.entries(row.能力值).map(([name, stat]) => `${name} ${stat.範圍}，高峰 ${stat.高峰占比}%`);
    lines.push(`能力值：${bits.join("；")}。`);
  } else {
    lines.push("能力值分布：頁上沒有。");
  }
  const named = (rows, label, field = "分數") => {
    if (!rows?.length) return `${label}：頁上沒有。`;
    return `${label}：${rows.slice(0, 5).map((item) => `${nameByCode(catalog, item.代碼)} ${typeof item[field] === "number" ? item[field] : "頁上沒有分數"}`).join("、")}。`;
  };
  lines.push(named(row.克制, "克制"));
  lines.push(named(row.被克制, "被克制"));
  lines.push(named(row.協同, "協同"));
  lines.push(named((row.最相似 || []).map((item) => ({ 代碼: item.代碼, 分數: item.相似度 })), "最相似"));
  lines.push(row.配對分析?.有預設表
    ? "配對分析：頁上有預設表。"
    : "配對分析：頁上要另外指定對手才有數字，沒有預設表，不另編。");
  return lines;
}

function artifactLines(catalog, hero) {
  if (hero?.role !== "ranger") return [];
  const arts = hero?.rtaGear?.artifacts || [];
  if (!arts.length) return ["弓系沒有公開的神器出場率，不把引導之光算成已穿上。"];
  return arts.filter((art) => art?.names?.[0] && typeof art.pickRate === "number").map((art) => {
    const name = art.names[0];
    const note = ARTIFACT_NOTES[name];
    const title = `神器 ${artifactZh(catalog, name)}，出場 ${art.pickRate}%`;
    if (!note) return `${title}。沒有收進這件的效果文字，不另編效果。`;
    return `${title}。${note.effect}${ARTIFACT_MAX[name]?.advice || ""}${note.answer}`.replace(/。+$/, "");
  });
}

function openingLine(catalog, hero) {
  const gear = hero?.rtaGear;
  const combo = gear?.setCombos?.[0];
  const bits = [];
  const cooldown = opensOnFullCooldown(hero);
  if (cooldown != null) bits.push(`大招冷卻 ${cooldown} 回合，公開文字寫開場冷卻到最大，預設對方穿開戰套`);
  for (const grant of stealthGrants(hero?.skills).filter((row) => row.atBattleStart)) {
    const chance = grant.chance == null ? "技能原文沒有另寫機率，依原文給隱身" : `${Math.round(grant.chance * 1000) / 10}% 機率隱身`;
    bits.push(`開場 ${chance} ${grant.turns} 回合。公開資料沒有另給隱身機率，這段用技能頁`);
  }
  if (combo?.names?.length && typeof combo.pickRate === "number") {
    bits.push(`公開套裝 ${combo.names.map((name) => setZh(name)).join("、")}，出場 ${combo.pickRate}%`);
  }
  const pageBuilds = e7BuildBits(hero);
  const arts = artifactLines(catalog, hero).filter((line) => !(pageBuilds.length && line.includes("沒有公開的神器出場率")));
  bits.push(...arts);
  if (pageBuilds.length) {
    bits.push(`建造來自世界競技場頁。頁上沒有印神器效果，不另編。${pageBuilds.join("。")}`);
    if (!(hero?.rtaGear?.artifacts || []).length) {
      const seen = new Set();
      for (const build of e7Record(hero?.code)?.建造 || []) {
        const english = artifactEnglish(catalog, build.神器);
        if (!english || seen.has(english) || !ARTIFACT_MAX[english]) continue;
        seen.add(english);
        bits.push(ARTIFACT_MAX[english].advice);
      }
    }
  }
  if (!bits.length) return "開戰常見做法：沒有公開的開戰配裝。";
  return `開戰常見做法：${bits.join("。")}。`;
}

function whoZh(raw) {
  const key = String(raw || "").trim().toLowerCase();
  if (!key) return "";
  if (key.includes("dark elemental")) return "暗屬隊友";
  if (key.includes("except")) return "除自己以外的全體隊友";
  if (key.includes("all allies")) return "全體隊友";
  if (key.includes("all enemies")) return "全體敵人";
  if (key.includes("caster")) return "自己";
  if (key.includes("front")) return "前排";
  if (key.includes("enemy")) return "敵人";
  if (/[A-Za-z]/.test(String(raw || ""))) return "這個對象";
  return String(raw || "").trim();
}

function addBit(bits, line) {
  const text = String(line || "").trim();
  if (text && !bits.includes(text)) bits.push(text);
}

function raisedChance(written, value) {
  const extra = Math.round((written?.chance || 0) * 100);
  const base = Number(value);
  if (!extra || !Number.isFinite(base)) return String(value);
  return String(Math.min(100, base + extra));
}

function raisedTurns(written, value) {
  const extra = written?.duration || 0;
  const base = Number(value);
  if (!extra || !Number.isFinite(base)) return String(value);
  return String(base + extra);
}

function clausesFrom(skill, written = {}) {
  const text = `${skill?.text || ""}`.replace(/[’‘]/g, "'");
  const gloss = `${skill?.textBeforeAwaken || ""}`.replace(/[’‘]/g, "'");
  const bits = [];
  if (!text.trim()) return bits;
  const souls = (skill.soulGain || 0) + (written.soul || 0);
  if (souls > 0) addBit(bits, written.soul ? `獲得 ${souls} 點靈魂，未強化 ${skill.soulGain || 0}，強化增加 ${written.soul}` : `獲得 ${souls} 點靈魂`);
  const stun = text.match(/(\d+(?:\.\d+)?)% chance to stun(?: for (\d+) turns?)?/i);
  if (stun) addBit(bits, `${raisedChance(written, stun[1])}% 暈眩${stun[2] ? ` ${raisedTurns(written, stun[2])} 回合` : ""}`);
  const provoke = text.match(/(\d+(?:\.\d+)?)% chance to provoke(?: for (\d+) turns?)?/i);
  if (provoke) addBit(bits, `${raisedChance(written, provoke[1])}% 挑釁${provoke[2] ? ` ${raisedTurns(written, provoke[2])} 回合` : ""}`);
  const defDown = text.match(/(\d+(?:\.\d+)?)% chance to decrease Defense for (\d+) turns?/i);
  if (defDown) addBit(bits, `${raisedChance(written, defDown[1])}% 降低防禦 ${raisedTurns(written, defDown[2])} 回合`);
  const atkDown = text.match(/(\d+(?:\.\d+)?)% chance to decrease Attack for (\d+) turns?/i);
  if (atkDown) addBit(bits, `${raisedChance(written, atkDown[1])}% 降低攻擊 ${raisedTurns(written, atkDown[2])} 回合`);
  if (/all stats are doubled/i.test(text)) addBit(bits, "全能力值變 2 倍");
  const field = text.match(/changes the battlefield into the ([^.]+)/i);
  if (field) addBit(bits, /[A-Za-z]/.test(field[1]) ? "戰場改變" : `戰場變成 ${field[1].trim()}`);
  if (/when it is not the caster's turn/i.test(text) && /all enemies/i.test(text)) addBit(bits, "不是自己的回合時改為全體攻擊");
  if (/proportional to the caster's Defense/i.test(text)) addBit(bits, "依自己防禦力等比增加");
  if (/proportional to the caster's max Health/i.test(text)) addBit(bits, "依自己最大生命等比增加");
  if (/proportional to the caster's Attack/i.test(text)) addBit(bits, "依自己攻擊力等比增加");
  if (/proportional to the caster's Speed/i.test(text)) addBit(bits, "依自己速度等比增加");
  if (/Grants an extra turn/i.test(text)) addBit(bits, "再行動一次");
  const evasion = text.match(/Increases Evasion by (\d+(?:\.\d+)?)%/i);
  if (evasion) addBit(bits, `閃避增加 ${evasion[1]}%`);
  const attack = text.match(/increases Attack by (\d+(?:\.\d+)?)%(?:, and can stack up to (\d+) times)?/i);
  if (attack) addBit(bits, attack[2] ? `攻擊增加 ${attack[1]}%，最多 ${attack[2]} 層` : `攻擊增加 ${attack[1]}%`);
  const readiness = text.match(/(increas(?:es|ing)|decreas(?:es|ing)) Combat Readiness(?: of (all allies|all enemies|the caster|the enemy|an ally|the target))? by (\d+(?:\.\d+)?)%/i);
  if (readiness) {
    const sign = /decreas/i.test(readiness[1]) ? "-" : "+";
    const base = Number(readiness[3]);
    const extra = Math.round((written.readiness || 0) * 100);
    const shown = extra ? base + extra : base;
    const note = extra ? `，未強化 ${base}%，強化增加 ${extra}%` : "";
    let when = "";
    if (/at the start of the turn/i.test(text)) when = "回合開始";
    if (/at the end of the turn/i.test(text)) when = when ? `${when}、回合結束` : "回合結束";
    addBit(bits, `${when}${whoZh(readiness[2])}戰鬥準備度 ${sign}${shown}%${note}`);
  }
  const dispel = text.match(/Dispels (one|two|three|\d+) debuffs? from (all allies|all enemies|the caster)/i);
  if (dispel) {
    const count = { one: "1", two: "2", three: "3" }[dispel[1].toLowerCase()] || dispel[1];
    addBit(bits, `解除${whoZh(dispel[2])} ${count} 個弱化`);
  }
  const granting = text.match(/grants? ([a-z][a-z ]+?) to ([a-z][a-z ]+?) for (\d+) turns/i);
  if (granting) {
    const buffs = {
      rampage: "狂暴", stealth: "隱身", barrier: "防護罩", vigor: "氣勢", immunity: "免疫",
      shield: "防護罩", counterattack: "反擊", "skill nullifier": "技能傷害無效",
      superhumanization: "超人化",
    };
    const name = buffs[granting[1].trim().toLowerCase()] || "沒有收進中文對照的強化";
    const turns = raisedTurns(written, granting[3]);
    addBit(bits, /target/i.test(granting[2]) ? `給目標${name} ${turns} 回合` : `${whoZh(granting[2])} ${name} ${turns} 回合`);
    if (granting[1].trim().toLowerCase() === "superhumanization") {
      const defined = `${text} ${gloss}`.match(/superhumanization increases max health and speed by (\d+)%/i);
      if (defined) addBit(bits, `超人化：最大生命和速度各增加 ${defined[1]}%`);
    }
  }
  if (/swift attack/i.test(text) && /except for the caster/i.test(text)) addBit(bits, "除自己以外的全體隊友迅擊");
  const resources = text.match(/resources gained by the enemy by (\d+)%/i);
  if (resources) addBit(bits, `敵方獲得的資源減少 ${resources[1]}%`);
  const stealth = text.match(/(\d+)% chance to grant stealth for (\d+) turns?/i);
  if (stealth) addBit(bits, `${raisedChance(written, stealth[1])}% 機率隱身 ${raisedTurns(written, stealth[2])} 回合`);
  else {
    const quiet = text.match(/grant stealth for (\d+) turns?/i);
    if (quiet) addBit(bits, `隱身 ${quiet[1]} 回合`);
  }
  const counter = text.match(/(\d+(?:\.\d+)?)%\s*chance to counter/i);
  if (counter) addBit(bits, `受擊時 ${raisedChance(written, counter[1])}% 反擊`);
  const reduction = text.match(/(\d+(?:\.\d+)?)%\s*damage reduction/i);
  if (reduction) addBit(bits, /single attack/i.test(text) ? `我軍受到單攻時傷害減少 ${reduction[1]}%` : `傷害減少 ${reduction[1]}%`);
  if (/increased Defense to the caster for (\d+) turns/i.test(text)) {
    const turns = text.match(/increased Defense to the caster for (\d+) turns/i);
    addBit(bits, `自己防禦力增加 ${turns[1]} 回合`);
  }
  if (/barrier/i.test(text) && /for (\d+) turns/i.test(text)) {
    const turns = text.match(/barrier[^.]{0,80}for (\d+) turns/i);
    if (turns) addBit(bits, `防護罩 ${turns[1]} 回合`);
  }
  if (skill.soulburnCost) {
    const burn = `${skill.soulburnText || ""}`;
    if (/ignores effect resistance/i.test(burn)) addBit(bits, `燒魂 ${skill.soulburnCost}：無視效果抗性`);
    else if (/effect chance to 100%/i.test(burn)) addBit(bits, `燒魂 ${skill.soulburnCost}：效果發生率變為 100%`);
    else if (/cooldown is decreased by (\d+) turns?/i.test(burn)) {
      const cut = burn.match(/cooldown is decreased by (\d+) turns?/i);
      addBit(bits, `燒魂 ${skill.soulburnCost}：冷卻減少 ${cut[1]} 回合`);
    } else if (/duration of buffs granted by this skill by (\d+) turn/i.test(burn)) {
      const extra = burn.match(/by (\d+) turn/i);
      addBit(bits, `燒魂 ${skill.soulburnCost}：強化再延長 ${extra[1]} 回合`);
    } else if (burn && !/\d/.test(burn)) addBit(bits, `燒魂 ${skill.soulburnCost}：沒有另寫可套用的數字`);
  }
  return bits;
}

function skillBrief(hero, slot, label) {
  const skill = hero?.skills?.[slot];
  if (!skill) return slot === "S3" ? "大招：沒有公開的 3 技能。" : "";
  const facts = screenSkills[hero?.id]?.[slot];
  const written = writtenEnhance(hero, slot);
  const bits = [];
  if (Array.isArray(facts) && facts.length) {
    for (const fact of facts) addBit(bits, fact);
  } else {
    if (!`${skill.text || ""}`.trim()) return `${label}：沒有公開技能文字。`;
    for (const bit of clausesFrom(skill, written)) addBit(bits, bit);
    if (written.healing) addBit(bits, `強化到最大的回復增加 ${Math.round(written.healing * 100)}%`);
    if (written.barrier) addBit(bits, `強化到最大的防護強度增加 ${Math.round(written.barrier * 100)}%。沒有印基礎吸收量，不另編吸收量`);
    if (written.spirit) addBit(bits, `強化到最大少消耗 ${written.spirit} 鬥志`);
    if (written.spiritGain) addBit(bits, `強化到最大多獲得 ${written.spiritGain} 鬥志`);
  }
  if (typeof skill.cooldownShown === "number" && !bits.some((bit) => bit.includes("冷卻"))) {
    const cut = written.cooldown || 0;
    const shown = Math.max(0, skill.cooldownShown - cut);
    bits.unshift(cut ? `冷卻 ${shown} 回合，未強化是 ${skill.cooldownShown} 回合，強化減少 ${cut} 回合` : `冷卻 ${shown} 回合`);
  }
  if (skill.rate > 0 && skill.pow > 0 && !bits.some((bit) => bit.includes("傷害倍率"))) {
    addBit(bits, `公開傷害倍率 ${skill.rate}`);
  }
  if (written.damage > 0 && !bits.some((bit) => bit.includes("強化傷害"))) {
    addBit(bits, `強化到最大的傷害增加 ${Math.round(written.damage * 100)}%`);
  }
  const scales = [];
  if (skill.selfHpScaling) scales.push(`生命 ${skill.selfHpScaling}`);
  if (skill.selfDefScaling) scales.push(`防禦 ${skill.selfDefScaling}`);
  if (skill.selfAtkScaling) scales.push(`攻擊 ${skill.selfAtkScaling}`);
  if (skill.selfSpdScaling) scales.push(`速度 ${skill.selfSpdScaling}`);
  if (scales.length && !bits.some((bit) => bit.includes("公開係數"))) addBit(bits, `公開係數 ${scales.join("、")}`);
  const scaling = (skill.selfHpScaling || 0) + (skill.selfDefScaling || 0) + (skill.selfAtkScaling || 0) + (skill.selfSpdScaling || 0);
  if (skill.passive) {
    if (!bits.some((bit) => bit.includes("被動"))) addBit(bits, "這是被動，沒有攻擊倍率");
  } else if (!(skill.rate > 0) && scaling <= 0) {
    if (!bits.length) addBit(bits, "沒有公開的傷害倍率，也沒有寫出效果");
    else if (!bits.some((bit) => bit.includes("沒有傷害"))) addBit(bits, "這招沒有傷害倍率");
  }
  if (!bits.length) return `${label}：沒有寫出效果。`;
  const head = skill.passive ? `${label}被動` : label;
  return `${head}：${bits.join("。")}。`;
}

function formLine(hero) {
  const found = [];
  for (const slot of ["S1", "S2", "S3"]) {
    const names = formNames(hero?.skills?.[slot]?.text || "");
    const shown = names.map((name) => (/[A-Za-z]/.test(name) ? "另一種形態" : name));
    if (shown.length >= 2) found.push(`${slot} 寫成 ${shown.join("、")}`);
  }
  return found.length ? `技能變化：${found.join("；")}。變身後沒有另一組公開倍率，仍用現有公開倍率。` : "";
}

function passiveNote(hero) {
  const bits = [];
  for (const slot of ["S1", "S2", "S3"]) {
    for (const effect of hero?.skills?.[slot]?.effects || []) {
      if (!effect || effect.simulated === false) continue;
      if (["crImmune", "speedCap", "fixOwnSpeed", "crLockOnCasterTurn", "soulCut", "cannotCrit"].includes(effect.kind)) {
        addBit(bits, effectText(effect));
      }
    }
  }
  return bits.length ? `被動：${bits.join("，")}。` : "";
}

function kitBlock(catalog, hero) {
  if (!hero) return "沒有公開技能資料。";
  return [
    openingLine(catalog, hero),
    skillBrief(hero, "S1", "一技"),
    skillBrief(hero, "S2", "二技"),
    skillBrief(hero, "S3", "大招"),
    passiveNote(hero),
    formLine(hero),
  ].filter(Boolean).join("");
}

const RULE_TEXT = {
  support: "戰爭規則：支援。戰鬥開始時，獲得 10 點靈魂。",
  attack: "戰爭規則：支援。戰鬥開始時，獲得 10 點靈魂。",
  defense: "戰爭規則：防禦。戰鬥開始時，在 2 回合內根據等級產生等比的防護罩。沒有印吸收量。",
  resist: "戰爭規則：抵抗。效果抗性增加 50%。",
  special: "戰爭規則：特殊。迴避減少 30%。",
  none: "戰爭規則：無規則。沒有加成。",
};

function applyRuleText(text, rule) {
  if (rule !== "special") return text;
  return text.replace(/閃避增加 (\d+(?:\.\d+)?)%/g, (_, raw) => {
    const next = Math.max(0, Number(raw) - 30);
    return `閃避增加 ${next}%（原本 ${raw}%，特殊減少 30%）`;
  });
}

function unitStat(catalog, roster, id, field) {
  const own = (roster?.heroes || []).find((hero) => hero.id === id);
  if (typeof own?.[field] === "number") return own[field];
  const hero = fightRecord(catalog, id);
  return hero?.reference?.median?.[field] ?? hero?.base?.[field] ?? 0;
}

function topArtifactEnglish(catalog, hero) {
  const top = (sdHero(hero?.code)?.配裝 || []).find((row) => row.神器 && typeof row.使用率 === "number");
  if (top) return artifactEnglish(catalog, top.神器);
  const build = e7Record(hero?.code)?.建造?.[0];
  return build?.神器 ? artifactEnglish(catalog, build.神器) : "";
}

function threatScore(catalog, hero) {
  if (!hero) return 0;
  const skill = hero.skills?.S3;
  const parts = splitSkill(skill);
  let score = 0;
  if (parts.buffs.length && !parts.damage) score += 30;
  if (parts.damage && (skill?.targets || 1) > 1) score += 20;
  if (parts.debuffs.length) score += 10;
  if (stealthGrants(hero.skills).some((grant) => grant.atBattleStart)) score += 25;
  if (topArtifactEnglish(catalog, hero) === "Guiding Light") score += 25;
  const fast = e7Record(hero.code)?.速度?.["90"];
  if (typeof fast === "number") score += fast / 1000;
  const hp = hero.reference?.median?.hp ?? hero.base?.hp ?? 0;
  if (typeof hp === "number" && hp > 0) score -= hp / 1000000;
  return score;
}

function shortOpening(hero) {
  const bits = [];
  if (opensOnFullCooldown(hero) != null) bits.push("開場大招可用");
  if (stealthGrants(hero?.skills).some((grant) => grant.atBattleStart)) bits.push("開場可能隱身");
  if (!bits.length) return "開戰常見做法：依技能決定，沒有另列配裝。";
  return `開戰常見做法：${bits.join("，")}。`;
}

function shownKit(catalog, hero) {
  if (!hero) return "沒有公開技能資料。";
  return [shortOpening(hero), skillBrief(hero, "S3", "大招"), passiveNote(hero) || "被動：沒有另列被動。"].filter(Boolean).join("");
}

function playAdvice(catalog, hero, rule) {
  const name = hero?.nameZh || "這名";
  const reasons = [];
  const texts = ["S1", "S2", "S3"].map((slot) => hero?.skills?.[slot]?.text || "").join(" ");
  const stealth = texts.match(/(\d+(?:\.\d+)?)% chance to grant stealth/i);
  const quiet = /grant stealth/i.test(texts);
  const art = topArtifactEnglish(catalog, hero);
  if (stealth) reasons.push(`隱身 ${raisedChance(writtenEnhance(hero, "S2"), stealth[1])}%，我方用全體攻擊`);
  else if (quiet || art === "Guiding Light") reasons.push("開場可能隱身，我方用全體攻擊");
  const resources = texts.match(/resources gained by the enemy by (\d+)%/i);
  if (resources) reasons.push(`我方獲得的資源減少 ${resources[1]}%`);
  const skill = hero?.skills?.S3;
  const parts = splitSkill(skill);
  if (parts.buffs.length && !parts.damage) reasons.push("大招是增益，我方先打這名");
  else if (parts.damage && (skill?.targets || 1) > 1) reasons.push("大招打多名，我方優先處理");
  else if (parts.debuffs.length) reasons.push("會上減益，我方先打這名");
  else if (!reasons.length) reasons.push("我方依血量集火");
  if (opensOnFullCooldown(hero) != null) reasons.push("開場大招可用");
  const line = `${name}：${reasons.slice(0, 2).join("。")}。`;
  return applyRuleText(line, rule);
}

function ourOrder(catalog, roster, userFight, enemyFight) {
  const ours = userFight
    .map((id) => ({ id, hero: fightRecord(catalog, id), speed: unitStat(catalog, roster, id, "speed") }))
    .filter((row) => row.hero);
  ours.sort((left, right) => right.speed - left.speed || left.hero.nameZh.localeCompare(right.hero.nameZh, "zh"));
  const actor = ours[0];
  if (!actor) return null;
  const combo = bestCombo(catalog, roster, ours.map((row) => row.hero));
  const attack = combo && combo.attacks && combo.castable && !combo.passive ? combo : null;
  if (attack) {
    const foes = enemyFight
      .map((id) => ({ id, hero: fightRecord(catalog, id) }))
      .filter((row) => row.hero)
      .sort((left, right) => threatScore(catalog, right.hero) - threatScore(catalog, left.hero) || left.hero.nameZh.localeCompare(right.hero.nameZh, "zh"));
    const focus = foes[0]?.hero?.nameZh || "對手";
    const many = (attack.skill?.targets || 1) > 1 || /all enemies/i.test(attack.skill?.text || "");
    const giverSpeed = unitStat(catalog, roster, attack.giver.id, "speed");
    const enemyFast = Math.max(0, ...enemyFight.map((id) => unitStat(catalog, roster, id, "speed")));
    return {
      title: `我方${attack.giver.nameZh}先打${focus}`,
      who: `我方${attack.giver.nameZh}先打${focus}。`,
      ult: attack.slot === "S3" ? "要開大。" : "不開大。",
      hit: `${many ? `打到對方多名，先看${focus}` : `打到${focus}`}。${attack.text.replace(/^技能組合：/, "")}`,
      kill: `先殺${focus}。`,
      later: enemyFast > giverSpeed,
      combo: attack.text,
    };
  }
  const active = combo && combo.gives && combo.castable && !combo.passive ? combo : null;
  if (active) {
    const giverSpeed = unitStat(catalog, roster, active.giver.id, "speed");
    const enemyFast = Math.max(0, ...enemyFight.map((id) => unitStat(catalog, roster, id, "speed")));
    const verb = active.slot === "S3" ? "開大" : active.slot === "S2" ? "開二技" : "開一技";
    return {
      title: `我方${active.giver.nameZh}${verb}給${active.receiver.nameZh}`,
      who: `我方${active.giver.nameZh}先幫${active.receiver.nameZh}。`,
      ult: active.slot === "S3" ? "要開大。" : "不開大。",
      hit: `開給我方${active.receiver.nameZh}。`,
      kill: "這是增益，先幫我方輸出。",
      later: enemyFast > giverSpeed,
      combo: active.text,
    };
  }
  let skill = null;
  let slot = "";
  for (const name of ["S3", "S2", "S1"]) {
    const candidate = actor.hero.skills?.[name];
    if (!candidate || candidate.passive || !canCast(candidate)) continue;
    skill = candidate;
    slot = name;
    break;
  }
  const actorName = actor.hero.nameZh;
  const parts = splitSkill(skill);
  const enemyFast = Math.max(0, ...enemyFight.map((id) => unitStat(catalog, roster, id, "speed")));
  const later = enemyFast > actor.speed;
  if (parts.buffs.length && !parts.damage) {
    const selfOnly = /to the caster/i.test(skill?.text || "") && !/allies/i.test(skill?.text || "");
    const ally = ours
      .filter((row) => row.id !== actor.id)
      .sort((left, right) => unitStat(catalog, roster, right.id, "attack") - unitStat(catalog, roster, left.id, "attack"))[0];
    const onto = selfOnly || !ally ? "自己" : `我方${ally.hero.nameZh}`;
    const verb = slot === "S3" ? `開大給${onto}` : `開給${onto}`;
    return {
      title: `我方${actorName}${verb}`,
      who: `我方${actorName}先動。`,
      ult: `${verb}。`,
      hit: `開給${onto}。`,
      kill: "這是增益，先幫我方輸出。",
      later,
      combo: combo && !active ? combo.text : "",
    };
  }
  const foes = enemyFight
    .map((id) => ({ id, hero: fightRecord(catalog, id) }))
    .filter((row) => row.hero)
    .sort((left, right) => threatScore(catalog, right.hero) - threatScore(catalog, left.hero) || left.hero.nameZh.localeCompare(right.hero.nameZh, "zh"));
  const focus = foes[0]?.hero?.nameZh || "對手";
  const many = (skill?.targets || 1) > 1;
  return {
    title: `我方${actorName}先打${focus}`,
    who: `我方${actorName}先打${focus}。`,
    ult: slot === "S3" ? "要開大。" : "不開大。",
    hit: many ? `打到對方多名，先看${focus}。` : `打到${focus}。`,
    kill: `先殺${focus}。`,
    later,
    combo: combo && !active ? combo.text : "",
  };
}

export function heroKit(catalog, id) {
  const pools = [catalog?.heroes || [], catalog?.database || []];
  for (const pool of pools) {
    const hero = pool.find((row) => row.id === id);
    if (hero) return kitBlock(catalog, hero);
  }
  return "";
}

export function matchesPicker(hero, filters = {}) {
  const stars = filters.stars || [];
  const elements = filters.elements || [];
  const roles = filters.roles || [];
  if (stars.length && !stars.includes(hero?.rarity)) return false;
  if (elements.length && !elements.includes(hero?.attribute)) return false;
  if (roles.length && !roles.includes(hero?.role)) return false;
  return true;
}

export function unclearSkills(catalog) {
  const seen = new Set();
  const rows = [];
  for (const hero of [...(catalog?.database || []), ...(catalog?.heroes || [])]) {
    if (!hero?.id || seen.has(hero.id)) continue;
    if (["orte", "hasol", "talaz", "mighty-scout", "wild-angara"].includes(hero.id)) continue;
    seen.add(hero.id);
    const slots = [];
    for (const slot of ["S1", "S2", "S3"]) {
      const skill = hero.skills?.[slot];
      const kinds = [];
      if (!skill || !`${skill.text || ""}`.trim()) {
        kinds.push("沒有技能文字");
      } else if (!screenSkills[hero.id]?.[slot]) {
        const line = skillBrief(hero, slot, slot);
        const scaling = (skill.selfHpScaling || 0) + (skill.selfDefScaling || 0) + (skill.selfAtkScaling || 0) + (skill.selfSpdScaling || 0);
        const attacks = /\battacks\b/i.test(skill.text) && !skill.passive;
        if (attacks && !(skill.rate > 0) && scaling <= 0) kinds.push("缺倍率");
        const source = `${skill.text} ${skill.soulburnText || ""}`;
        const percents = source.match(/\d+(?:\.\d+)?(?=%)/g) || [];
        const turns = [...source.matchAll(/for (\d+) turns?/gi)].map((match) => match[1]);
        if ([...percents, ...turns].some((num) => !line.includes(num))) kinds.push("缺效果");
        if (slot !== "S1" && skill.cooldownShown == null && !skill.passive) kinds.push("沒有冷卻數字，也沒標成被動");
      }
      if (kinds.length) slots.push(`${slot} ${kinds.join("、")}`);
    }
    if (slots.length) rows.push({ name: hero.nameZh || hero.name || hero.id, slots });
  }
  return rows;
}

const BUFF_ZH = { superhumanization: "超人化" };

function skillTextOf(skill) {
  return `${skill?.text || ""}`;
}

function glossaryFor(skill, name) {
  const before = `${skill?.textBeforeAwaken || ""}`;
  if (!before || !name) return "";
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hit = before.match(new RegExp(`(?:^|\\.\\s+)${escaped}\\s+([^.]{0,180})`, "i"));
  return hit ? hit[1] : "";
}

function allyGrants(skill) {
  const found = [];
  const re = /grants ([a-z][a-z' ]{2,40}?) to (the target|an ally|all allies|all other allies|the ally) for (\d+) turns/gi;
  for (const match of skillTextOf(skill).matchAll(re)) {
    const name = match[1].trim().toLowerCase();
    if (["increased attack", "increased defense", "increased speed", "a barrier", "barrier"].includes(name)) continue;
    found.push({ name, turns: Number(match[3]) });
  }
  return found;
}

function barrierSource(phrase) {
  const text = phrase || "";
  if (/target['’]s max Health/i.test(text)) return "依目標最大生命";
  if (/caster['’]s max Health/i.test(text)) return "依自己最大生命";
  if (/caster['’]s Defense/i.test(text)) return "依自己防禦";
  if (/proportional to level/i.test(text)) return "依等級";
  return "";
}

function allyAttackOffer(text) {
  const patterns = [
    /increased Attack[\s\S]{0,160}?to all allies for (\d+) turns/i,
    /increasing Attack of all allies for (\d+) turns/i,
    /to all allies, increasing Attack for (\d+) turns/i,
  ];
  for (const pattern of patterns) {
    const hit = text.match(pattern);
    if (!hit) continue;
    const pct = hit[0].match(/by (\d+(?:\.\d+)?)%/i);
    return { turns: Number(hit[1]), percent: pct ? Number(pct[1]) : null };
  }
  return null;
}

function allyDefenseOffer(text) {
  const patterns = [
    /increased Defense[\s\S]{0,80}?to all allies for (\d+) turns/i,
    /increasing Defense of all allies for (\d+) turns/i,
    /from all allies before granting increased Defense[^.]{0,80}?for (\d+) turns/i,
  ];
  for (const pattern of patterns) {
    const hit = text.match(pattern);
    if (!hit || /to the caster/i.test(hit[0])) continue;
    const pct = hit[0].match(/by (\d+(?:\.\d+)?)%/i);
    return { turns: Number(hit[1]), percent: pct ? Number(pct[1]) : null };
  }
  return null;
}

function readAllyOffer(skill) {
  const text = skillTextOf(skill);
  if (!text.trim()) return null;
  const allyContext = /an ally except for the caster|all allies|all other allies|an ally|the ally/i.test(text);
  const offer = {
    cr: null,
    maxHp: null,
    speedPercent: null,
    speedTurns: null,
    buffZh: "",
    buffTurns: null,
    attack: allyAttackOffer(text),
    defense: allyDefenseOffer(text),
    barrier: null,
    dual: /dual attack from the ally with the highest Attack/i.test(text),
    defBreak: null,
  };
  for (const match of text.matchAll(/(?:increases|increasing) Combat Readiness(?: of (the caster|all allies|all enemies|the enemy|an ally|the ally|the target|all other allies))? by (\d+(?:\.\d+)?)%/gi)) {
    const who = (match[1] || "").toLowerCase();
    if (who === "the caster" || who === "all enemies" || who === "the enemy") continue;
    if (!who && !allyContext) continue;
    offer.cr = Number(match[2]);
  }
  for (const grant of allyGrants(skill)) {
    const effect = glossaryFor(skill, grant.name);
    if (!effect) continue;
    const hp = effect.match(/max Health(?: and Speed)? by (\d+(?:\.\d+)?)%/i);
    const spd = effect.match(/Speed by (\d+(?:\.\d+)?)%/i);
    if (hp) offer.maxHp = Number(hp[1]);
    if (spd) offer.speedPercent = Number(spd[1]);
    offer.buffTurns = grant.turns;
    offer.buffZh = BUFF_ZH[grant.name] || "";
  }
  const speedNamed = text.match(/grant(?:s|ing) increased Speed to all allies for (\d+) turns/i);
  const speedPlain = text.match(/grants increased Speed for (\d+) turns/i);
  if (offer.speedPercent == null && (speedNamed || (speedPlain && allyContext))) {
    offer.speedTurns = Number((speedNamed || speedPlain)[1]);
  }
  if (/an ally|all allies/i.test(text)) {
    const barrier = text.match(/barrier \(([^)]+)\)[^.]{0,100}?for (\d+) turns/i);
    if (barrier && !/to the caster/i.test(barrier[0])) {
      offer.barrier = { turns: Number(barrier[2]), source: barrierSource(barrier[1]) };
    }
  }
  const chanced = text.match(/(\d+(?:\.\d+)?)%\s*chance(?: each)? to (?:inflict )?(?:decreased|decrease) Defense for (\d+) turns?/i);
  const sure = text.match(/(?:inflicts|inflicting) decreased Defense for (\d+) turns/i);
  if (chanced || sure) {
    const amount = text.match(/Decreases Defense by (\d+(?:\.\d+)?)%/i);
    offer.defBreak = {
      chance: chanced ? Number(chanced[1]) : null,
      turns: Number(chanced ? chanced[2] : sure[1]),
      amount: amount ? Number(amount[1]) : null,
    };
  }
  const useful = offer.cr != null || offer.maxHp != null || offer.speedPercent != null || offer.speedTurns
    || offer.attack || offer.defense || offer.barrier || offer.dual || offer.defBreak;
  return useful ? offer : null;
}

function readNeed(hero) {
  const slots = ["S1", "S2", "S3"].map((slot) => hero?.skills?.[slot]).filter(Boolean);
  const text = slots.map((skill) => skill.text || "").join(" ");
  return {
    maxHp: slots.some((skill) => skill.selfHpScaling > 0) || /proportional to the caster['’]s max Health/i.test(text),
    defense: slots.some((skill) => skill.selfDefScaling > 0) || /proportional to the caster['’]s Defense/i.test(text),
    speed: slots.some((skill) => skill.selfSpdScaling > 0) || /proportional to the caster['’]s Speed/i.test(text),
    attack: slots.some((skill) => skill.rate > 0 || skill.selfAtkScaling > 0),
    hpCoef: Math.max(0, ...slots.map((skill) => skill.selfHpScaling || 0)),
  };
}

function linkOffer(offer, need) {
  let score = 0;
  const linked = [];
  if (offer.maxHp != null && need.maxHp) {
    score = Math.max(score, 36);
    linked.push("maxHp");
  }
  if (offer.defense && need.defense) {
    score = Math.max(score, 20);
    linked.push("def");
  }
  if ((offer.speedPercent != null || offer.speedTurns) && need.speed) {
    score = Math.max(score, 20);
    linked.push("spd");
  }
  if (offer.attack && need.attack) {
    score = Math.max(score, 16);
    linked.push("atk");
  }
  if (offer.dual && need.attack) {
    score = Math.max(score, 16);
    linked.push("dual");
  }
  if (offer.defBreak && need.attack) {
    score = Math.max(score, 12);
    linked.push("break");
  }
  if (score === 0 && offer.cr != null && (need.attack || need.maxHp || need.defense || need.speed)) {
    score = 8;
    linked.push("cr");
  }
  if (!score) return null;
  return { score, linked };
}

function comboSentence(giver, receiver, slot, skill, offer, linked) {
  const slotZh = { S3: "大招", S2: "二技", S1: "一技" }[slot] || slot;
  const head = skill.passive ? `${giver.nameZh}${slotZh}是被動，不叫開大` : `${giver.nameZh}${slotZh}`;
  const effects = [];
  if (offer.cr != null) effects.push(`戰鬥準備度 +${offer.cr}%`);
  if (offer.buffTurns && (offer.maxHp != null || offer.speedPercent != null)) {
    const name = offer.buffZh ? `${offer.buffZh} ` : "";
    const stats = [];
    if (offer.maxHp != null) stats.push(`最大生命增加 ${offer.maxHp}%`);
    if (offer.speedPercent != null) stats.push(`速度增加 ${offer.speedPercent}%`);
    effects.push(`${name}${offer.buffTurns} 回合，${stats.join("，")}`);
  }
  if (offer.speedTurns && offer.speedPercent == null) effects.push(`增加速度 ${offer.speedTurns} 回合，頁上沒寫比例`);
  if (offer.attack) {
    const pct = offer.attack.percent != null ? `${offer.attack.percent}%` : "頁上沒寫比例";
    effects.push(`增加攻擊 ${offer.attack.turns} 回合，${pct}`);
  }
  if (offer.defense) {
    const pct = offer.defense.percent != null ? `${offer.defense.percent}%` : "頁上沒寫比例";
    effects.push(`增加防禦 ${offer.defense.turns} 回合，${pct}`);
  }
  if (offer.barrier && linked.some((kind) => kind !== "break")) {
    const src = offer.barrier.source ? `，${offer.barrier.source}` : "";
    effects.push(`防護罩 ${offer.barrier.turns} 回合${src}，沒有印吸收比例，不另編`);
  }
  if (offer.dual && linked.includes("dual") && !/\battacks\b/i.test(skill?.text || "")) effects.push("叫攻擊最高的隊友夾攻");
  if (offer.defBreak && linked.includes("break")) {
    const chance = offer.defBreak.chance != null ? `${offer.defBreak.chance}% ` : "";
    const amount = offer.defBreak.amount != null ? `，頁上寫防禦減少 ${offer.defBreak.amount}%` : "";
    effects.push(`${chance}降低防禦 ${offer.defBreak.turns} 回合${amount}`);
  }
  if (/\battacks\b/i.test(skill?.text || "") && linked.includes("dual")) {
    return attackFollowSentence(giver, receiver, slot, skill);
  }
  const give = linked.length === 1 && linked[0] === "break" ? "先打對方" : "給隊友";
  const benefit = [];
  if (linked.includes("maxHp")) benefit.push(`${receiver.nameZh}的傷害依自己最大生命增加`);
  if (linked.includes("def")) benefit.push(`${receiver.nameZh}的傷害依自己防禦增加`);
  if (linked.includes("spd")) benefit.push(`${receiver.nameZh}的傷害依自己速度增加`);
  if (linked.includes("atk")) benefit.push(`${receiver.nameZh}有公開攻擊倍率`);
  if (linked.includes("dual")) benefit.push(`協攻的是${receiver.nameZh}`);
  if (linked.includes("break")) benefit.push(`${receiver.nameZh}有公開攻擊倍率，吃到降防`);
  if (linked.includes("cr") && !benefit.length) benefit.push(`${receiver.nameZh}被拉條後才能打`);
  return `技能組合：${head}${give}，${effects.join("，")}。${benefit.join("，")}。`;
}

function publishedDamage(skill) {
  const text = skill?.text || "";
  const bits = [];
  if ((skill?.rate || 0) > 0 && (skill?.pow || 0) > 0) bits.push(`公開傷害倍率 ${skill.rate}`);
  if (skill?.selfHpScaling > 0) bits.push(`傷害依自己最大生命，公開係數 生命 ${skill.selfHpScaling}`);
  else if (/proportional to the caster['’]s max Health/i.test(text)) bits.push("傷害依自己最大生命");
  if (skill?.selfDefScaling > 0) bits.push(`傷害依自己防禦，公開係數 防禦 ${skill.selfDefScaling}`);
  if (skill?.selfAtkScaling > 0) bits.push(`傷害依自己攻擊，公開係數 攻擊 ${skill.selfAtkScaling}`);
  if (skill?.selfSpdScaling > 0) bits.push(`傷害依自己速度，公開係數 速度 ${skill.selfSpdScaling}`);
  if (/always results in a critical hit/i.test(text)) bits.push("必暴");
  if (skill?.enhanceDamagePct > 0) bits.push(`強化到最大的傷害增加 ${Math.round(skill.enhanceDamagePct * 100)}%`);
  const rupture = text.match(/inflicting rupture on the enemy for (\d+) turns?/i);
  if (rupture) bits.push(`破裂 ${rupture[1]} 回合，頁上沒寫破裂傷害，不另編`);
  return bits;
}

function attackFollowSentence(giver, receiver, slot, skill) {
  const slotZh = { S3: "大招", S2: "二技", S1: "一技" }[slot] || slot;
  const many = (skill?.targets || 1) > 1 || /all enemies/i.test(skill?.text || "");
  const hit = many ? "打對方多名" : "打對方";
  const bits = publishedDamage(skill);
  const immortal = /when the caster is granted immortality,\s*triggers a Dual Attack/i.test(skill?.text || "");
  const opening = /at the start of (?:the first )?battle,\s*grants immortality for (\d+) turns?/i.test(
    ["S1", "S2", "S3"].map((name) => giver?.skills?.[name]?.text || "").join(" "),
  );
  const turns = (giver?.skills?.S2?.text || "").match(/at the start of (?:the first )?battle,\s*grants immortality for (\d+) turns?/i);
  if (immortal && opening && turns) bits.push(`開場自己有不死 ${turns[1]} 回合，叫攻擊最高的${receiver.nameZh}夾攻`);
  else if (immortal) bits.push(`自己有不死時，叫攻擊最高的${receiver.nameZh}夾攻`);
  else bits.push(`叫攻擊最高的${receiver.nameZh}夾攻`);
  return `技能組合：${giver.nameZh}${slotZh}${hit}，${bits.join("，")}。`;
}

function comboCastable(skill) {
  if (!skill || skill.passive) return false;
  if (typeof skill.cooldownShown === "number") return true;
  return canCast(skill);
}

function comboBetween(catalog, roster, giver, receiver, group) {
  if (!giver || !receiver || giver.id === receiver.id) return null;
  let best = null;
  for (const slot of ["S3", "S2", "S1"]) {
    const skill = giver.skills?.[slot];
    const offer = readAllyOffer(skill);
    if (!offer) continue;
    if (offer.dual) {
      const others = (group || [receiver]).filter((hero) => hero && hero.id !== giver.id);
      const top = others.slice().sort((left, right) => unitStat(catalog, roster, right.id, "attack") - unitStat(catalog, roster, left.id, "attack") || left.nameZh.localeCompare(right.nameZh, "zh"))[0];
      if (!top || top.id !== receiver.id) offer.dual = false;
    }
    const need = readNeed(receiver);
    const linked = linkOffer(offer, need);
    if (!linked) continue;
    const attacks = /\battacks\b/i.test(skill?.text || "") && linked.linked.includes("dual");
    const row = {
      score: linked.score,
      text: comboSentence(giver, receiver, slot, skill, offer, linked.linked),
      slot,
      skill,
      passive: !!skill.passive,
      castable: comboCastable(skill),
      giver,
      receiver,
      hpCoef: need.hpCoef || 0,
      attacks,
      gives: !attacks && linked.linked.some((kind) => kind !== "break"),
    };
    if (!best || row.score > best.score || (row.score === best.score && row.hpCoef > best.hpCoef)) best = row;
  }
  return best;
}

function bestCombo(catalog, roster, heroes) {
  let best = null;
  const group = (heroes || []).filter(Boolean);
  for (const giver of group) {
    for (const receiver of group) {
      const link = comboBetween(catalog, roster, giver, receiver, group);
      if (!link) continue;
      if (!best || link.score > best.score || (link.score === best.score && link.hpCoef > best.hpCoef)) best = link;
    }
  }
  return best;
}

function pairScore(list, code) {
  if (!code) return 0;
  const hit = (list || []).find((item) => item.代碼 === code);
  return typeof hit?.分數 === "number" ? hit.分數 : 0;
}

function answersOf(hero) {
  const slots = ["S1", "S2", "S3"].map((slot) => hero?.skills?.[slot]).filter(Boolean);
  const text = slots.map((skill) => skill.text || "").join(" ");
  return {
    dispel: slots.some((skill) => (skill.effects || []).some((effect) => effect.kind === "dispelBuff")) || /dispels/i.test(text),
    aoe: slots.some((skill) => (skill.targets || 0) > 1 || /all enemies/i.test(skill.text || "")),
  };
}

function attackSkills(hero) {
  return ["S1", "S2", "S3"]
    .map((slot) => hero?.skills?.[slot])
    .filter((skill) => skill && !skill.passive && (skill.targets || 0) >= 1);
}

function enemyCanSwitchTarget(enemy) {
  const attacks = attackSkills(enemy);
  if (!attacks.length) return true;
  return attacks.every((skill) => skill.targets === 1);
}

function forcesTheHit(hero) {
  const slots = ["S1", "S2", "S3"].map((slot) => hero?.skills?.[slot]).filter(Boolean);
  if (slots.some((skill) => (skill.effects || []).some((effect) => effect.kind === "provoke"))) return true;
  const english = slots.map((skill) => skill.text || "").join("\n");
  if (/\bprovoke\b/i.test(english)) return true;
  if (/when an ally is attacked|after an ally is attacked/i.test(english)) return true;
  const chinese = (sdHero(hero?.code)?.技能 || []).map((skill) => (skill.效果 || []).join("")).join("。");
  return /挑釁/.test(chinese) || /我軍受到攻擊時|隊友受到攻擊時|我軍被攻擊時/.test(chinese);
}

function matchupIsForced(hero, enemy) {
  if (!enemyCanSwitchTarget(enemy)) return true;
  return forcesTheHit(hero);
}

function topSetNames(enemy) {
  const page = sdHero(enemy?.code)?.配裝 || [];
  const older = e7Record(enemy?.code)?.建造 || [];
  const rows = (page.length ? page : older).filter((row) => Array.isArray(row.套裝) && typeof row.使用率 === "number");
  if (!rows.length) return [];
  return [...rows].sort((left, right) => right.使用率 - left.使用率)[0].套裝;
}

function startsAtMaxCooldown(enemy) {
  if (opensOnFullCooldown(enemy) != null) return true;
  const chinese = (sdHero(enemy?.code)?.技能 || []).map((skill) => (skill.效果 || []).join("")).join("。");
  return /技能冷卻時間增加到最多/.test(chinese);
}

function warfareFacts(enemy) {
  return { set: topSetNames(enemy).includes("開戰"), opener: startsAtMaxCooldown(enemy) };
}

function cooldownIncreaseQuote(hero) {
  const chinese = (sdHero(hero?.code)?.技能 || []).map((skill) => (skill.效果 || []).join("")).join("。");
  for (const chunk of chinese.split("。")) {
    if (/不會受到|增加到最多的狀態開始|全部重置/.test(chunk)) continue;
    if (/使[^。]{0,16}技能冷卻時間增加/.test(chunk) || /造成\d*次的技能冷卻時間增加/.test(chunk) || /技能冷卻時間增加\d+回合/.test(chunk)) return chunk;
  }
  for (const slot of ["S1", "S2", "S3"]) {
    const text = hero?.skills?.[slot]?.text || "";
    if (/begins the first battle with/i.test(text)) continue;
    if (/fully increasing skill cooldowns|increas(?:e|ing) skill cooldown/i.test(text)) return text;
  }
  return "";
}

function heroDispels(hero) {
  const slots = ["S1", "S2", "S3"].map((slot) => hero?.skills?.[slot]).filter(Boolean);
  if (slots.some((skill) => (skill.effects || []).some((effect) => effect.kind === "dispelBuff"))) return true;
  const english = slots.map((skill) => skill.text || "").join(" ");
  if (/dispel(?:s|ling)? (?:up to )?(?:\d+ |one |two |all |a )?(?:enemy )?buffs?\b/i.test(english)) return true;
  const chinese = (sdHero(hero?.code)?.技能 || []).map((skill) => (skill.效果 || []).join("")).join("。");
  return chinese.split("。").some((chunk) => !/不會受到|弱化/.test(chunk) && /解除[^。]{0,8}強化/.test(chunk));
}

const DAMAGE_ROLES = new Set(["warrior", "assassin", "mage", "ranger"]);

function isBriar(hero) {
  return hero?.id === "briar-witch-iseria" || hero?.code === "c2024";
}

function isDarkDiene(hero) {
  return hero?.id === "shepherd-of-the-dark-diene" || hero?.code === "c2076";
}

function heroHasSoulburn(hero) {
  return ["S1", "S2", "S3"].some((slot) => hero?.skills?.[slot]?.soulburnCost);
}

function dieneMoon() {
  const page = sdHero("c2076");
  const chunks = (page?.技能 || []).map((skill) => (skill.效果 || []).join(""));
  const hit = chunks.find((text) => /靈魂燃燒/.test(text) && /暗月/.test(text) && /速攻值增加/.test(text));
  const pct = hit?.match(/速攻值增加\s*(\d+(?:\.\d+)?)%/);
  if (!page?.名稱 || !pct) return null;
  return { name: page.名稱, pct: pct[1] };
}

function fileSpeedOf(roster, id) {
  const want = canonicalId(id);
  const own = (roster?.heroes || []).find((hero) => hero.id === id || canonicalId(hero.id) === want);
  return typeof own?.fileSpeed === "number" && own.fileSpeed > 0 ? own.fileSpeed : null;
}

function openerChain(catalog, roster, enemies, forecast) {
  const list = (enemies || []).filter(Boolean);
  if (!list.length) return null;
  const moon = dieneMoon();
  if (!moon) return null;
  const briar = list.find((enemy) => isBriar(enemy));
  const diene = list.find((enemy) => isDarkDiene(enemy));
  const named = (forecast?.partners || []).some((row) => row.code === "c2024" || row.name === "灰光森林的伊賽麗亞");
  if (!briar && !diene && !named) return null;
  const known = briar && heroHasSoulburn(briar) ? briar : null;
  const assumedCard = draftHero(catalog, "briar-witch-iseria");
  const assumed = !known && named && assumedCard && heroHasSoulburn(assumedCard) ? assumedCard : null;
  let burner = known || assumed;
  if (!burner && diene) {
    const burners = list.filter((enemy) => heroHasSoulburn(enemy));
    burner = burners.sort((left, right) => (e7Record(right.code)?.速度?.["50"] || 0) - (e7Record(left.code)?.速度?.["50"] || 0))[0] || null;
  }
  const uncertain = "還沒動的輸出會不會被先手打死，不確定，不放進這一手。";
  if (!burner) {
    if (!diene) return null;
    return {
      sentence: `推估：${moon.name}已經在場。這手沒有已入庫的燒魂，會不會啟動她，不確定。`,
      hold: (id) => DAMAGE_ROLES.has(draftHero(catalog, id)?.role),
      reasonFor: () => uncertain,
    };
  }
  const bar = e7Record(burner.code)?.速度?.["50"];
  const name = burner.nameZh || "灰光森林的伊賽麗亞";
  const verb = known ? "會燒魂" : (assumed ? "一上場就會燒魂" : "有燒魂");
  const late = !diene ? "，她通常第 4、5 選" : "";
  const hold = (id) => {
    const hero = draftHero(catalog, id);
    if (!hero || !DAMAGE_ROLES.has(hero.role)) return false;
    const speed = fileSpeedOf(roster, id);
    if (typeof bar !== "number" || speed == null) return true;
    return speed < bar;
  };
  return {
    sentence: `推估：${name}${verb}，燒魂後${moon.name}使用暗月，速攻值增加 ${moon.pct}%${late}。`,
    hold,
    reasonFor: (id) => {
      const hero = draftHero(catalog, id);
      const speed = fileSpeedOf(roster, id);
      if (id && hero && DAMAGE_ROLES.has(hero.role) && typeof bar === "number" && speed != null && speed >= bar) {
        return `這名的檔案速度比${name}中位 ${bar} 快，燒魂前能動。`;
      }
      return uncertain;
    },
  };
}

function enemyTempo(enemies) {
  return (enemies || []).filter(Boolean).map((enemy) => {
    const bar = e7Record(enemy.code)?.速度?.["50"];
    const facts = warfareFacts(enemy);
    return {
      name: enemy.nameZh || "",
      bar: typeof bar === "number" ? bar : null,
      burn: heroHasSoulburn(enemy),
      lock: Boolean(facts.set || facts.opener),
    };
  }).filter((row) => row.name);
}

function soulCutQuote(hero) {
  const chinese = (sdHero(hero?.code)?.技能 || []).map((skill) => (skill.效果 || []).join("")).join("。");
  for (const chunk of chinese.split("。")) {
    if (/靈魂獲得量減少/.test(chunk)) return chunk;
  }
  return "";
}

function tempoClause(enemies) {
  const rows = enemyTempo(enemies);
  const speeds = rows.filter((row) => typeof row.bar === "number");
  const bits = [];
  if (speeds.length) {
    const top = speeds.reduce((best, row) => (row.bar > best.bar ? row : best));
    bits.push(`開場最快是${top.name}中位 ${top.bar}`);
  }
  const burns = [...new Set(rows.filter((row) => row.burn).map((row) => row.name))];
  if (burns.length) bits.push(`${burns.join("、")}有燒魂`);
  return bits.join("，");
}

function protectedAnswer(catalog, roster, ranked, enemies) {
  const rows = enemyTempo(enemies);
  const speeds = rows.filter((row) => typeof row.bar === "number");
  if (!speeds.length) return null;
  const bar = Math.max(...speeds.map((row) => row.bar));
  const speedText = [...speeds].sort((left, right) => right.bar - left.bar).map((row) => `${row.name}中位 ${row.bar}`).join("、");
  const burns = [...new Set(rows.filter((row) => row.burn).map((row) => row.name))];
  const locks = (enemies || []).filter((enemy) => {
    const facts = warfareFacts(enemy);
    return facts.set || facts.opener;
  });
  const pool = (ranked || []).map((row) => row.id).filter((id) => {
    const speed = fileSpeedOf(roster, id);
    return speed != null && speed > bar;
  });
  const scored = pool.map((id) => {
    const hero = draftHero(catalog, id);
    const speed = fileSpeedOf(roster, id);
    let weight = speed;
    let kind = "speed";
    if (locks.length && cooldownIncreaseQuote(hero)) {
      weight += 100000;
      kind = "cool";
    } else if (burns.length && soulCutQuote(hero)) {
      weight += 50000;
      kind = "soul";
    }
    return { id, weight, kind };
  }).sort((left, right) => right.weight - left.weight || left.id.localeCompare(right.id));
  const winner = scored[0] || null;
  if (!winner) return { ids: [], reason: `${speedText}，檔案速度打不過開場。` };
  if (winner.kind === "cool") {
    const name = [...new Set(locks.map((enemy) => enemy.nameZh).filter(Boolean))].join("、");
    return { ids: [winner.id], reason: `對上${name}，這名能加冷卻，檔案速度比開場快。` };
  }
  if (winner.kind === "soul") {
    return { ids: [winner.id], reason: `${burns.join("、")}有燒魂，這名能滅魂，檔案速度比開場快。` };
  }
  const burnBit = burns.length ? `${burns.join("、")}有燒魂，` : "";
  return { ids: [winner.id], reason: `${speedText}，${burnBit}這名檔案速度比開場快。` };
}

function forecastEnemy(enemies) {
  const seeds = (enemies || []).filter(Boolean);
  if (!seeds.length) return null;
  const picked = new Set(seeds.map((enemy) => enemy.code).filter(Boolean));
  const partners = [];
  for (const enemy of seeds) {
    for (const row of sdHero(enemy.code)?.協同 || []) {
      if (!row?.代碼 || picked.has(row.代碼) || typeof row.分數 !== "number") continue;
      const name = sdHero(row.代碼)?.名稱;
      if (!name || /[A-Za-z]/.test(name)) continue;
      partners.push({ code: row.代碼, name, score: row.分數 });
    }
  }
  partners.sort((left, right) => right.score - left.score || left.name.localeCompare(right.name, "zh-Hant"));
  const later = [];
  for (const row of partners) {
    if (later.some((item) => item.code === row.code)) continue;
    later.push(row);
    if (later.length === 2) break;
  }
  const style = [];
  const locks = seeds.map((enemy) => warfareFacts(enemy));
  if (locks.some((row) => row.set)) style.push("有開戰");
  else if (locks.some((row) => row.opener)) style.push("首次冷卻到最大");
  if (seeds.some((enemy) => attackSkills(enemy).length) && seeds.every((enemy) => enemyCanSwitchTarget(enemy))) style.push("攻擊可改打別人");
  const who = [...new Set(seeds.map((enemy) => enemy.nameZh).filter(Boolean))].join("、") || "對方";
  const tempo = tempoClause(seeds);
  const styleText = style.length ? `整隊${style.join("、")}` : "";
  if (!later.length && !styleText && !tempo) return { sentence: "推估：不確定。", partners: [] };
  if (!later.length) {
    const head = [styleText, tempo].filter(Boolean).join("，");
    return { sentence: `推估：${who}${head}，後面幾手不確定。`, partners: [] };
  }
  const bits = [`後面是${later.map((row) => row.name).join("、")}`, styleText, tempo].filter(Boolean);
  return { sentence: `推估：${who}${bits.join("，")}。`, partners: later };
}

function rememberedPlayed(memory, heroId) {
  const rows = Array.isArray(memory) ? memory : (memory?.matches || []);
  const id = canonicalId(heroId);
  return rows.filter((row) => (row?.result === "win" || row?.result === "loss") && (row.userPicks || []).some((pick) => pick === heroId || canonicalId(pick) === id));
}

function buildPlans(catalog, ranked, userPicks, enemies, memory, limit) {
  const coolIds = new Set();
  const plans = [];
  const locks = (enemies || []).map((enemy) => ({ enemy, ...warfareFacts(enemy) })).filter((row) => row.set || row.opener);
  if (locks.length) {
    const cool = (ranked || []).filter((row) => cooldownIncreaseQuote(draftHero(catalog, row.id)));
    for (const row of cool) coolIds.add(row.id);
    const because = locks.some((row) => row.set) ? "資料庫有開戰套" : "公開文字寫首次冷卻到最大";
    const name = [...new Set(locks.map((row) => row.enemy.nameZh).filter(Boolean))].join("、");
    if (cool.length) {
      plans.push({
        label: "加冷卻",
        ids: cool.slice(0, limit).map((row) => row.id),
        reason: `對上${name}，${because}，這名能加冷卻。`,
        weight: 30,
      });
    }
  }
  const speedRows = (enemies || [])
    .map((enemy) => ({ enemy, bar: e7Record(enemy.code)?.速度?.["50"] }))
    .filter((row) => typeof row.bar === "number");
  if (speedRows.length) {
    const bar = Math.max(...speedRows.map((row) => row.bar));
    const name = speedRows.find((row) => row.bar === bar)?.enemy.nameZh || "對方";
    const fast = (ranked || []).filter((row) => {
      if (coolIds.has(row.id)) return false;
      const own = e7Record(draftHero(catalog, row.id)?.code)?.速度?.["50"];
      return typeof own === "number" && own >= bar;
    });
    if (fast.length) {
      plans.push({
        label: "速度",
        ids: fast.slice(0, limit).map((row) => row.id),
        reason: `速度：${name}中位 ${bar}。`,
        weight: 2,
      });
    }
  }
  const immune = (enemies || []).find((enemy) => topSetNames(enemy).includes("免疫"));
  if (immune) {
    const strip = (ranked || []).filter((row) => !coolIds.has(row.id) && heroDispels(draftHero(catalog, row.id)));
    if (strip.length) {
      plans.push({
        label: "解除",
        ids: strip.slice(0, limit).map((row) => row.id),
        reason: `對上${immune.nameZh}，配裝有免疫，這名能解除。`,
        weight: 6,
      });
    }
  }
  if ((userPicks || []).length) {
    const syn = [];
    for (const row of ranked || []) {
      if (coolIds.has(row.id)) continue;
      const mine = draftHero(catalog, row.id);
      let best = null;
      for (const id of userPicks) {
        const ally = draftHero(catalog, id);
        const listed = listedSynergy(mine?.code, ally?.code);
        if (listed == null) continue;
        if (!best || listed > best.listed) best = { listed, name: ally?.nameZh || "已選" };
      }
      if (best) syn.push({ id: row.id, listed: best.listed, name: best.name });
    }
    syn.sort((left, right) => right.listed - left.listed || left.id.localeCompare(right.id));
    if (syn.length) {
      const top = syn[0];
      plans.push({
        label: "協同",
        ids: syn.slice(0, limit).map((row) => row.id),
        reason: `協同：和${top.name}的協同分數 ${signedScore(top.listed)}。`,
        weight: top.listed * 40,
      });
    }
  }
  const winners = [];
  for (const row of ranked || []) {
    const wins = rememberedPlayed(memory, row.id);
    if (wins.length) winners.push({ id: row.id, wins: wins.length });
  }
  winners.sort((left, right) => right.wins - left.wins || left.id.localeCompare(right.id));
  if (winners.length) {
    plans.push({
      label: "勝場",
      ids: winners.slice(0, limit).map((row) => row.id),
        reason: "打過這組。",
      weight: 0,
    });
  }
  const coolPlan = plans.find((plan) => plan.label === "加冷卻");
  const rest = plans.filter((plan) => plan.label !== "加冷卻").sort((left, right) => right.weight - left.weight);
  const named = coolPlan ? [coolPlan, ...rest] : rest;
  const blanks = [];
  if (locks.length && !coolPlan) blanks.push({ label: "加冷卻", ids: [], reason: "" });
  if (locks.length && !named.some((plan) => plan.label !== "加冷卻")) blanks.push({ label: "另一套", ids: [], reason: "" });
  if (!named.length && !blanks.length) blanks.push({ label: "配對", ids: [], reason: "" });
  return [...named, ...blanks].map(({ label, ids, reason }) => ({ label, ids, reason }));
}

function compositionRank(catalog, roster, userPicks, enemyPicks, blockedIds, memory) {
  const owned = ownedIdsOf(roster);
  const taken = new Set([...(userPicks || []), ...(enemyPicks || []), ...(blockedIds || [])].filter(Boolean));
  for (const id of [...taken]) taken.add(canonicalId(id));
  const geared = new Set();
  for (const hero of roster?.heroes || []) {
    if (hero.geared === false) continue;
    geared.add(hero.id);
    geared.add(canonicalId(hero.id));
  }
  const modelIds = new Set((catalog.heroes || []).map((hero) => hero.id));
  const seen = new Set();
  const pool = [];
  for (const hero of [...(catalog.heroes || []), ...(catalog.database || [])]) {
    if (!hero?.id || seen.has(hero.id)) continue;
    if (!owned.has(hero.id) || !geared.has(hero.id) || taken.has(hero.id)) continue;
    if (!catalogHero(catalog, hero.id)) continue;
    seen.add(hero.id);
    pool.push(hero);
  }
  const knownEnemy = (enemyPicks || []).map((id) => draftHero(catalog, id)).filter(Boolean);
  const allies = (userPicks || []).map((id) => draftHero(catalog, id)).filter(Boolean);
  const flexPick = (userPicks || []).length < 2;
  const scored = [];
  for (const hero of pool) {
    const mine = draftHero(catalog, hero.id);
    const row = e7Record(mine?.code);
    const answers = answersOf(mine);
    const notes = [];
    let score = 0;
    if (!knownEnemy.length) {
      scored.push({
        id: hero.id,
        score: 0,
        reason: "對方還沒選。這一格不依對方數據，下一格等對方選完再重算。",
        chance: null,
        hp: null,
        impact: null,
        hpImpact: null,
      });
      continue;
    }
    for (const enemy of knownEnemy) {
      const enemyRow = e7Record(enemy.code);
      const name = enemy.nameZh || "對方";
      const forced = !flexPick && matchupIsForced(mine, enemy);
      const counter = Math.max(pairScore(row?.克制, enemy.code), pairScore(enemyRow?.被克制, mine?.code));
      const countered = Math.max(pairScore(row?.被克制, enemy.code), pairScore(enemyRow?.克制, mine?.code));
      if (forced && counter) {
        score += counter * 20;
        notes.push({ weight: counter * 20, text: `計數器：克制${name}。` });
      }
      if (forced && countered) {
        score -= countered * 20;
        notes.push({ weight: countered * 20, text: `反制：${name}克制這名。` });
      }
      const speed = enemyRow?.速度?.["50"];
      const ownSpeed = row?.速度?.["50"];
      if (typeof speed === "number" && typeof ownSpeed === "number") {
        const edge = ownSpeed >= speed ? 2 : 0;
        score += edge;
        notes.push({ weight: edge || 0.2, text: `速度：${name}中位 ${speed}。` });
      }
      const build = enemyRow?.建造?.[0];
      const sets = (build?.套裝 || []).filter(Boolean);
      if (sets.includes("免疫") && answers.dispel) {
        score += 6;
        notes.push({ weight: 6, text: `建造：${name}常見免疫，這名能解除。` });
      }
      const art = build?.神器 || "";
      if ((art.includes("引導") || /stealth/i.test(`${enemy.skills?.S2?.text || ""} ${enemy.skills?.S3?.text || ""}`)) && answers.aoe) {
        score += 6;
        notes.push({ weight: 6, text: `建造：${name}常有隱身，這名打多名。` });
      } else if (sets.length && !counter && !countered) {
        notes.push({ weight: 0.1, text: `建造：${name}常見${sets.join("、")}。` });
      }
      const pair = pairRecord(mine?.code, enemy.code);
      if (forced && pair && typeof pair.對戰分數 === "number") {
        score += pair.對戰分數 * 10;
        const syn = typeof pair.協同分數 === "number"
          ? `配對分析的協同是${pair.協同評價}，協同分數 ${signedScore(pair.協同分數)}。`
          : "";
        notes.push({
          weight: pair.對戰分數,
          text: `對戰：對上${name}是${pair.對戰評價}，對戰分數 ${signedScore(pair.對戰分數)}。${syn}`,
        });
      }
      const lock = warfareFacts(enemy);
      if ((lock.set || lock.opener) && cooldownIncreaseQuote(mine)) {
        const because = lock.set ? "資料庫有開戰套" : "公開文字寫首次冷卻到最大";
        score += 30;
        notes.push({ weight: 30, text: `冷卻：對上${name}，${because}，這名能加冷卻。` });
      }
    }
    const played = rememberedPlayed(memory, hero.id);
    if (played.length) notes.push({ weight: 0, text: "打過這組。" });
    let combo = null;
    const group = [mine, ...allies];
    for (const ally of allies) {
      const allyRow = e7Record(ally.code);
      const syn = Math.max(pairScore(row?.協同, ally.code), pairScore(allyRow?.協同, mine?.code));
      if (syn) {
        score += syn * 8;
        notes.push({ weight: syn * 8, text: `協同：和已選的${ally.nameZh}。` });
      }
      const listed = listedSynergy(mine?.code, ally.code);
      if (listed != null) {
        score += listed * 40;
        notes.push({ weight: listed * 40, text: `協同：和${ally.nameZh}的協同分數 ${signedScore(listed)}。` });
      }
      const best = (sdHero(ally.code)?.協同 || [])[0];
      const bestGeared = best && (roster?.heroes || []).some((own) => own.geared && catalogHero(catalog, own.id)?.code === best.代碼);
      const someoneHasSynergy = (roster?.heroes || []).some((own) => own.geared && listedSynergy(catalogHero(catalog, own.id)?.code, ally.code) != null);
      if (best && !bestGeared && !someoneHasSynergy && listed == null) {
        const similar = (sdHero(best.代碼)?.最相似 || []).find((item) => item.代碼 === mine?.code && typeof item.分數 === "number");
        if (similar) {
          score += similar.分數;
          const wanted = sdHero(best.代碼)?.名稱 || "那名";
          notes.push({ weight: similar.分數, text: `替代：沒有${wanted}或沒有他的配裝，${mine.nameZh}最相似分數 ${signedScore(similar.分數)}。` });
        }
      }
      const similar = (row?.最相似 || []).some((item) => item.代碼 === ally.code)
        || (allyRow?.最相似 || []).some((item) => item.代碼 === mine?.code);
      if (similar) notes.push({ weight: 1, text: `最相似：和已選的${ally.nameZh}定位接近，頁上沒有另寫搭配分數。` });
      for (const link of [comboBetween(catalog, roster, mine, ally, group), comboBetween(catalog, roster, ally, mine, group)]) {
        if (!link) continue;
        if (!combo || link.score > combo.score || (link.score === combo.score && link.hpCoef > combo.hpCoef)) combo = link;
      }
    }
    if (combo) score += combo.score;
    notes.sort((left, right) => right.weight - left.weight);
    const seen = new Set();
    const reason = [];
    const stored = notes.filter((note) => /^(替代：|對戰：|冷卻：|勝場：)/.test(note.text) || note.text.includes("協同分數"));
    const rest = notes.filter((note) => !stored.includes(note));
    const pushNote = (note) => {
      if (!note?.text || seen.has(note.text) || reason.includes(note.text)) return;
      seen.add(note.text);
      reason.push(note.text);
    };
    if (combo) reason.push(combo.text);
    for (const note of stored) pushNote(note);
    let extra = 0;
    for (const note of rest) {
      pushNote(note);
      extra += 1;
      if (extra === 2) break;
    }
    const enemyNames = knownEnemy.map((enemy) => enemy.nameZh).filter(Boolean).join("、");
    scored.push({
      id: hero.id,
      score,
      reason: reason.length ? reason.join("") : `配對分析：頁上沒有和${enemyNames}的預設表，不另編。計數器、反制、協同也沒有。`,
      chance: null,
      hp: null,
      impact: null,
      hpImpact: null,
    });
  }
  scored.sort((left, right) => right.score - left.score || Number(modelIds.has(right.id)) - Number(modelIds.has(left.id)) || left.id.localeCompare(right.id));
  return scored;
}

function sandboxRank(catalog, roster, lockedUser, lockedEnemy, userFirst, trials, blockedIds) {
  const model = catalog.heroes || [];
  const modelIds = new Set(model.map((hero) => hero.id));
  const owned = ownedIdsOf(roster);
  const taken = new Set([...(lockedUser || []), ...(lockedEnemy || []), ...(blockedIds || [])].filter((id) => id && id !== "unknown" && id !== "empty"));
  for (const id of [...taken]) taken.add(canonicalId(id));
  const locked = [];
  for (const id of lockedUser || []) {
    const canonical = modelIds.has(id) ? id : canonicalId(id);
    if (!modelIds.has(canonical) || !owned.has(canonical) || locked.includes(canonical)) continue;
    locked.push(canonical);
  }
  const candidates = model.filter((hero) => owned.has(hero.id) && !taken.has(hero.id) && !locked.includes(hero.id));
  const enemyLocked = (lockedEnemy || []).map((id) => (modelIds.has(id) ? id : canonicalId(id))).filter((id) => modelIds.has(id));
  const skill = { id: "s3", order: ["S3", "S2", "S1"], burn: false };
  const view = fightRoster(roster, catalog);
  const n = Math.max(1, Math.min(trials || 1, 2));
  const scored = [];
  for (const hero of candidates) {
    const user = [...locked, hero.id];
    for (const other of candidates) {
      if (user.length === 4) break;
      if (!user.includes(other.id)) user.push(other.id);
    }
    const skip = new Set(user);
    const enemy = [];
    const pools = [
      enemyLocked.filter((id) => !skip.has(id)),
      model.filter((row) => !owned.has(row.id) && !skip.has(row.id) && !taken.has(row.id)).map((row) => row.id),
      model.filter((row) => !skip.has(row.id) && !taken.has(row.id)).map((row) => row.id),
    ];
    for (const pool of pools) {
      for (const id of pool) {
        if (enemy.length === 4) break;
        if (!enemy.includes(id)) enemy.push(id);
      }
      if (enemy.length === 4) break;
    }
    if (user.length < 4 || enemy.length < 4) {
      scored.push({ id: hero.id, rate: null, user: user.slice(0, 4), enemy: enemy.slice(0, 4) });
      continue;
    }
    let wins = 0;
    for (let trial = 0; trial < n; trial += 1) {
      const fight = fightFromRoster(
        { userFight: user.slice(0, 4), enemyFight: enemy.slice(0, 4), userFirst },
        view,
        catalog,
        skill,
        "base",
        mulberry32(trial + 1),
      );
      if (fight.winner === "user") wins += 1;
    }
    scored.push({ id: hero.id, rate: wins / n, user: user.slice(0, 4), enemy: enemy.slice(0, 4) });
  }
  scored.sort((left, right) => (right.rate ?? -1) - (left.rate ?? -1) || left.id.localeCompare(right.id));
  return scored;
}

function draftSeat(userCount, enemyCount, userFirst) {
  const pattern = [1, 2, 2, 2, 2, 1];
  let side = userFirst ? "user" : "enemy";
  let user = 0;
  let enemy = 0;
  for (const count of pattern) {
    for (let index = 0; index < count; index += 1) {
      if (user === userCount && enemy === enemyCount) return { side, count, left: count - index };
      if (side === "user") user += 1;
      else enemy += 1;
    }
    side = side === "user" ? "enemy" : "user";
  }
  return null;
}

export const GEAR_ASK = "請先提供你的角色練度（Fribbels E7 Optimizer 匯出的 JSON 或摘要）。";

const ROLE_ZH = { knight: "騎士", warrior: "戰士", assassin: "盜賊", mage: "魔導士", ranger: "射手", manauser: "靈魂術士" };
const ATTR_ZH = { fire: "火", ice: "寒氣", wind: "自然", light: "光", dark: "暗" };

const RULE_IMPACT = {
  support: "支援：戰鬥開始時，獲得 10 點靈魂。開場就能燒魂的角色更早交得出來，依賴燒魂的配置更強。不再提高燒魂技能的傷害。",
  attack: "支援：戰鬥開始時，獲得 10 點靈魂。開場就能燒魂的角色更早交得出來，依賴燒魂的配置更強。不再提高燒魂技能的傷害。",
  defense: "防禦：戰鬥開始時，在 2 回合內根據等級產生等比的防護罩。開場多一層護盾，前兩回合比較耐打。沒有印吸收量，不另編吸收。",
  resist: "抵抗：效果抗性增加 50%。控場與減益的成功率下降，依賴減益的角色價值降低。",
  special: "特殊：迴避減少 30%。迴避變低，依賴迴避的角色價值降低。",
  none: "無規則：沒有加成。",
};

export function ruleLine(rule) {
  return RULE_IMPACT[rule] || "";
}

function ruleImpact(state) {
  return RULE_IMPACT[state?.rule] || RULE_IMPACT.none;
}

export function rosterReadLine(roster) {
  const matched = roster?.heroes?.length || 0;
  const unmatched = roster?.unknown?.length || 0;
  const geared = (roster?.heroes || []).filter((hero) => hero.geared).length;
  const complete = (roster?.heroes || []).filter((hero) => hero.gearKnown).length;
  return `已讀取 ${matched + unmatched} 隻角色，其中 ${geared} 隻有配裝，${complete} 隻有完整神器與專武資料。請告訴我規則與先後手。`;
}

const FIRST_RULE = "先手規則：先手 1、後手 2、先手 2、後手 2、先手 2、後手 1。雙方各 5 人。第 3 選是保護位核心，雙方都不能 BAN。";

function slotNote(index) {
  const number = index + 1;
  if (number === 3) return `第 ${number} 選，保護位，不能被最後禁`;
  if (number === 1 || number === 2 || number === 4 || number === 5) return `第 ${number} 選，關鍵位`;
  return `第 ${number} 選`;
}

function sectionLines(parts) {
  if (Array.isArray(parts.hand) && parts.hand.length) return parts.hand.filter(Boolean);
  const order = [
    ["局面確認", parts.board],
    ["對手新角色檔案", parts.profile],
    ["對手陣容判讀", parts.read],
    ["我方推薦 Top 3", parts.top],
    ["BAN 建議", parts.ban],
    ["戰鬥建議", parts.battle],
    ["配裝與專武分支", parts.gear],
    ["信心度", parts.confidence],
    ["需要我補充", parts.need],
  ];
  const lines = [];
  for (const [title, body] of order) {
    const rows = (Array.isArray(body) ? body : [body]).map((row) => String(row || "").trim()).filter(Boolean);
    if (!rows.length) continue;
    lines.push(`【${title}】`);
    lines.push(...rows);
  }
  return lines;
}

function ownHero(roster, id) {
  return (roster?.heroes || []).find((hero) => hero.id === id || canonicalId(hero.id) === canonicalId(id)) || null;
}

function catalogHero(catalog, id) {
  if (!id) return null;
  const key = canonicalId(id);
  for (const pool of [catalog?.heroes || [], catalog?.database || []]) {
    const hero = pool.find((row) => row.id === id || canonicalId(row.id) === key);
    if (hero?.nameZh) return hero;
  }
  return null;
}

function heroByCode(catalog, code) {
  if (!code) return null;
  for (const pool of [catalog?.heroes || [], catalog?.database || []]) {
    const hero = pool.find((row) => row.code === code);
    if (hero?.nameZh) return hero;
  }
  const page = sdHero(code);
  if (!page?.名稱 || /[A-Za-z]/.test(page.名稱)) return null;
  return { id: code, code, nameZh: page.名稱, role: page.職業 || "" };
}

function appliedPatchDate() {
  const text = String(versionFile.patchZh || versionFile.patch || "");
  const applied = [];
  for (const sentence of text.split(/。|\. /)) {
    if (/預告|沒有算|preview|not applied/i.test(sentence)) continue;
    for (const match of sentence.matchAll(/(\d{4}-\d{2}-\d{2})/g)) applied.push(match[1]);
  }
  return applied.sort().at(-1) || "";
}

function dataWindowEnd() {
  const dates = [...String(e7Rta.勝率區間 || "").matchAll(/(\d{4}-\d{2}-\d{2})/g)].map((match) => match[1]);
  return dates.sort().at(-1) || "";
}

function dateStale() {
  const end = dataWindowEnd();
  const patch = appliedPatchDate();
  return Boolean(end && patch && end < patch);
}

function roleAttr(hero) {
  const role = ROLE_ZH[hero?.role] || "不確定";
  const attr = ATTR_ZH[hero?.attribute] || "不確定";
  return `${attr}屬性${role}`;
}

function skillUnverified(hero) {
  const text = ["S1", "S2", "S3"].map((slot) => hero?.skills?.[slot]?.text || "").join("").trim();
  return !text;
}

function speedBandText(hero) {
  const band = e7Record(hero?.code)?.速度;
  if (!band) return "速度區間：不確定。";
  const bits = ["25", "50", "75", "90"].filter((key) => typeof band[key] === "number").map((key) => `${key} 分位 ${band[key]}`);
  return bits.length ? `速度區間：${bits.join("、")}。` : "速度區間：不確定。";
}

function usageText(rate) {
  if (typeof rate !== "number") return "不確定";
  const pct = rate <= 1 ? Math.round(rate * 1000) / 10 : rate;
  return `${pct}%`;
}

function battleStartSentences(skill) {
  const text = `${skill?.text || ""}`.replace(/[’‘]/g, "'");
  const sentences = text.split(/(?<=\.)\s+/).map((row) => row.trim()).filter(Boolean);
  const picked = [];
  for (let index = 0; index < sentences.length; index += 1) {
    if (!/at the start of (?:the first )?battle/i.test(sentences[index])) continue;
    let sentence = sentences[index];
    const next = sentences[index + 1] || "";
    if (/when granted immortality/i.test(next)) sentence = `${sentence} ${next}`;
    picked.push(sentence);
  }
  return picked;
}

function openingFact(sentence) {
  const bits = [];
  if (/increases Attack proportional to (?:the caster's )?max Health/i.test(sentence)) bits.push("依自己最大生命增加攻擊，頁上沒寫比例");
  if (/immortality/i.test(sentence)) {
    const turns = sentence.match(/immortality for (\d+) turns?/i);
    bits.push(turns ? `不死 ${turns[1]} 回合` : "不死");
  }
  const resist = sentence.match(/increases Effect Resistance by (\d+)%/i);
  if (resist && /immortality/i.test(sentence)) bits.push(`效果抗性增加 ${resist[1]}%`);
  const stealth = sentence.match(/(\d+(?:\.\d+)?)%\s*chance to grant stealth for (\d+) turns?/i);
  if (stealth) bits.push(`${stealth[1]}% 機率隱身 ${stealth[2]} 回合`);
  else {
    const quiet = sentence.match(/grant stealth for (\d+) turns?/i);
    if (quiet) bits.push(`隱身 ${quiet[1]} 回合`);
  }
  const granting = sentence.match(/grants? ([a-z][a-z ]+?) to ([a-z][a-z ]+?) for (\d+) turns/i);
  if (granting) {
    const buffs = {
      rampage: "狂暴", stealth: "隱身", barrier: "防護罩", vigor: "氣勢", immunity: "免疫",
      shield: "防護罩", counterattack: "反擊", "skill nullifier": "技能傷害無效", superhumanization: "超人化",
    };
    const name = buffs[granting[1].trim().toLowerCase()];
    if (name && name !== "隱身") bits.push(`${whoZh(granting[2])} ${name} ${granting[3]} 回合`);
  }
  const evasion = sentence.match(/Increases Evasion by (\d+(?:\.\d+)?)%/i);
  if (evasion) bits.push(`閃避增加 ${evasion[1]}%`);
  const attack = sentence.match(/increases Attack by (\d+(?:\.\d+)?)%/i);
  if (attack) bits.push(`攻擊增加 ${attack[1]}%`);
  return bits.filter((bit, index) => bits.indexOf(bit) === index).join("，");
}

function openingEffectLines(hero) {
  if (skillUnverified(hero)) return [];
  const lines = [];
  for (const slot of ["S1", "S2", "S3"]) {
    const skill = hero?.skills?.[slot];
    if (!skill) continue;
    const source = skill.passive ? "被動" : "技能";
    for (const sentence of battleStartSentences(skill)) {
      const fact = openingFact(sentence) || "技能文字有寫開場，沒有寫出可引用的數字";
      const turns = sentence.match(/for (\d+) turns?/i);
      const duration = turns ? `持續 ${turns[1]} 回合` : "持續回合：不確定";
      let dispel = "可否驅散：不確定";
      if (/cannot be dispelled/i.test(sentence)) dispel = "不可驅散";
      else if (/\bcan be dispelled\b/i.test(sentence)) dispel = "可驅散";
      lines.push(`開場效果：${fact}。來源：${source}。${duration}。${dispel}。`);
    }
  }
  return lines;
}

function hasListedOpening(hero) {
  return openingEffectLines(hero).length > 0;
}

function gearSwitch(catalog, artifactZhName) {
  const english = artifactEnglish(catalog, artifactZhName);
  if (english === "Guiding Light") return "若看到開場打不到這名，代表他帶引導之光，立刻改成範圍技或先打其他人。";
  if (english === "Aubade Orb") return "若看到開場魂比平常多，代表他帶黎明寶珠，立刻改成先壓這名的魂。";
  if (english === "Unseen Observer") return "若看到他放非攻擊技後拉條，代表他帶隱形的觀察者，立刻改成先壓這名。";
  if (english === "Wall of Order") return "若看到回合結束才隱身，代表他帶秩序護牆，立刻改成開場先打這名。";
  if (/book|tome|tagehel/i.test(english) || /魂書|古書/.test(artifactZhName || "")) return "若看到開場就能燒魂，代表他帶魂書，立刻改成搶節奏。沒有就放慢。";
  return "";
}

function sdGearLines(catalog, hero, sd) {
  const builds = (sd.配裝 || []).filter((row) => row.神器 && typeof row.使用率 === "number");
  if (!builds.length) return [];
  const lines = ["對手算法：等級用最大，技能用頁上印出的最高強化。神器取這一頁使用率最高的一種，並按最大強化。我方用 JSON 的實際練度，不改成最大。"];
  builds.slice(0, 2).forEach((build, index) => {
    const sets = (build.套裝 || []).filter(Boolean).join("、") || "套裝不在這列";
    const used = `組合使用率 ${usageText(build.使用率)}。這是套裝組合的比例，不是神器使用率。`;
    const win = typeof build.勝率 === "number" ? `勝率 ${usageText(build.勝率)}。` : "";
    const head = index === 0 ? "預設用使用率最高的配裝" : "次高當備案";
    const art = e7Sd.神器?.[build.神器代碼];
    const klass = art?.職業中文 ? `（${art.職業中文}）` : "";
    const effect = index === 0
      ? (art?.最大效果 ? `最大效果：${art.最大效果}` : "沒有神器效果文字，不編效果。")
      : "";
    lines.push(`${hero.nameZh}${head}：套裝 ${sets}，神器 ${build.神器}${klass}。${used}${win}${gearSwitch(catalog, build.神器)}${effect}`.replace(/。{2,}/g, "。"));
  });
  if (sd.刻印?.陣行 && typeof sd.刻印.陣行.使用率 !== "number") {
    lines.push("頁上沒有陣行使用率，不編陣行。");
  }
  const aggregated = (hero?.rtaGear?.artifacts || []).filter((art) => art?.names?.[0] && typeof art.pickRate === "number").slice(0, 2);
  if (aggregated.length) {
    const bits = aggregated.map((art) => `${artifactZh(catalog, art.names[0])} ${Math.round(art.pickRate * 10) / 10}%`).join("、");
    const updated = hero.rtaGear?.updated || "沒有日期";
    lines.push(`神器使用率是資料庫已經加總的數字，統計範圍是全段位，不另分王者～傳說，更新日期 ${updated}：${bits}。這組數字不是上面的套裝組合使用率。`);
  }
  return lines;
}

function gearBranchLines(catalog, hero) {
  const sd = sdHero(hero?.code);
  if (sd) return sdGearLines(catalog, hero, sd);
  const builds = (e7Record(hero?.code)?.建造 || [])
    .filter((build) => (build.套裝 || []).some(Boolean) || build.神器)
    .slice()
    .sort((left, right) => (right.使用率 || 0) - (left.使用率 || 0));
  const top = [];
  const seen = new Set();
  for (const build of builds) {
    const key = `${(build.套裝 || []).join("/")}|${build.神器 || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    top.push(build);
    if (top.length === 2) break;
  }
  if (!top.length) return [];
  const lines = top.map((build, index) => {
    const sets = (build.套裝 || []).filter(Boolean).join("、") || "套裝不在這列";
    const art = shownZh(build.神器 || "無神器", "無神器");
    const used = typeof build.使用率 === "number" ? `組合使用率 ${usageText(build.使用率)}。這是套裝組合的比例，不是神器使用率。` : "";
    const win = typeof build.勝率 === "number" ? `勝率 ${usageText(build.勝率)}。` : "";
    const head = index === 0 ? "預設用使用率最高的配裝" : "次高當備案";
    const seenTell = gearSwitch(catalog, build.神器);
    return `${hero.nameZh}${head}：套裝 ${sets}，神器 ${art}。${used}${win}${seenTell}`.replace(/。{2,}/g, "。");
  });
  const aggregated = (hero?.rtaGear?.artifacts || []).filter((art) => art?.names?.[0] && typeof art.pickRate === "number").slice(0, 2);
  if (aggregated.length) {
    const bits = aggregated.map((art) => `${artifactZh(catalog, art.names[0])} ${Math.round(art.pickRate * 10) / 10}%`).join("、");
    const updated = hero.rtaGear?.updated || "沒有日期";
    lines.push(`神器使用率是資料庫已經加總的數字，統計範圍是全段位，不另分王者～傳說，更新日期 ${updated}：${bits}。這組數字不是上面的套裝組合使用率。`);
  }
  return lines;
}

function compareSpeed(fileSpeed, hero) {
  const band = e7Record(hero?.code)?.速度;
  if (typeof fileSpeed !== "number") return "我的速度：不確定。";
  if (!band || typeof band["50"] !== "number") return `我的速度 ${fileSpeed}。對手速度區間不確定。`;
  const place = fileSpeed >= band["90"] ? "90 分位以上" : fileSpeed >= band["75"] ? "75 到 90 分位" : fileSpeed >= band["50"] ? "50 到 75 分位" : fileSpeed >= band["25"] ? "25 到 50 分位" : "低於 25 分位";
  const bits = ["25", "50", "75", "90"].filter((key) => typeof band[key] === "number").map((key) => `${key} 分位 ${band[key]}`);
  const risk = fileSpeed < band["25"] ? "我的速度低於對手 25 分位，實際強度可能低於網站勝率。" : "";
  return `我的速度 ${fileSpeed}，對手速度區間 ${bits.join("、")}，落在${place}。${risk}`;
}

function pageSkillLines(hero) {
  const sd = sdHero(hero?.code);
  if (!sd) return [];
  const name = hero.nameZh || sd.名稱 || "這名";
  const lines = [];
  if (sd.缺少技能 || !sd.技能?.length) lines.push(`缺少${name}的技能頁，不憑記憶補。`);
  else {
    for (const skill of sd.技能) {
      const body = (skill.效果 || []).join("");
      const enhance = skill.強化?.length ? `強化：${skill.強化.join("、")}` : "";
      if (!body && !enhance) continue;
      const tail = enhance ? (enhance.endsWith("。") ? enhance : `${enhance}。`) : "";
      const head = body && !/[。！？]$/.test(body) ? `${body}。` : body;
      lines.push(`頁上${skill.欄 || "技能"} ${skill.名稱 || ""}：${head}${tail}`);
    }
  }
  const ee = sd.專武;
  if (ee?.缺少) lines.push(`缺少${name}的專武頁，不憑記憶補。`);
  else if (ee?.頁上沒有) lines.push(`${name}的頁上沒有印專武。`);
  else if (ee?.名稱) {
    const bits = (ee.效果 || []).map((row) => `${row.技能 || ""} ${row.文字 || ""}`.trim()).filter(Boolean).join("");
    lines.push(`專武 ${ee.名稱}：${ee.屬性 || ""}。${bits}`.replace(/。{2,}/g, "。"));
  }
  return lines;
}

function heroProfileLines(catalog, hero) {
  if (!hero) return [];
  const name = hero.nameZh || "這名";
  const row = e7Record(hero.code);
  if (!row?.有頁) {
    const win = typeof row?.勝率 === "number" ? `勝率 ${pagePercent(row.勝率)}。` : "勝率：不確定。";
    return [
      `缺少${name}的角色資料卡。`,
      `${name}，${roleAttr(hero)}。`,
      speedBandText(hero),
      win,
      "只依速度、勝率、職業、屬性粗略判斷。",
    ];
  }
  const lines = [`${name}，${roleAttr(hero)}。`];
  const openings = openingEffectLines(hero);
  if (openings.length) lines.push(...openings);
  else lines.push(skillUnverified(hero) ? "開場效果：沒有技能文字，不憑記憶補。" : "開場效果：公開技能文字沒有寫開場。");
  if (skillUnverified(hero)) lines.push("缺少技能文字，不憑記憶補。");
  else lines.push(skillBrief(hero, "S1", "一技"), skillBrief(hero, "S2", "二技"), skillBrief(hero, "S3", "大招"), passiveNote(hero));
  lines.push(...pageSkillLines(hero));
  lines.push(speedBandText(hero));
  return lines.filter(Boolean);
}

function lineupLines(catalog, enemyPicks, rule, roster) {
  const heroes = (enemyPicks || []).map((id) => catalogHero(catalog, id)).filter(Boolean);
  if (!heroes.length) return [];
  const names = heroes.map((hero) => hero.nameZh).join("、");
  const text = heroes.map((hero) => ["S1", "S2", "S3"].map((slot) => hero.skills?.[slot]?.text || "").join(" ")).join(" ");
  let style = "核心玩法不確定，技能文字不足以歸成一種。";
  if (/stealth/i.test(text)) style = "有隱身，偏先手或規避。";
  else if (/stun|seal|sleep|provoke/i.test(text)) style = "有控場或減益。";
  else if (/\brecover|\bheal\b|\bbarrier\b/i.test(text)) style = "有治療或防護罩。";
  else if (/counterattack|counter attack/i.test(text)) style = "有反擊。";
  const core = heroes[2] ? `對手第 3 選是${heroes[2].nameZh}，這名不能 BAN，整隊打法圍繞這名。` : "對手還沒選到第 3 選。";
  const lines = [`目前對手：${names}。${style}`, core, RULE_IMPACT[rule] || ""];
  for (const hero of heroes) {
    const sd = sdHero(hero.code);
    const top = (sd?.配裝 || []).find((row) => row.神器 && typeof row.使用率 === "number");
    if (top) {
      const klass = e7Sd.神器?.[top.神器代碼]?.職業中文 ? `（${e7Sd.神器[top.神器代碼].職業中文}）` : "";
      lines.push(`${hero.nameZh}的預設神器是使用率最高的${top.神器}${klass}，組合使用率 ${usageText(top.使用率)}。這是套裝組合的比例，不是神器使用率。`);
    } else if (!sd && !(e7Record(hero.code)?.建造 || []).length) {
      lines.push(e7Record(hero.code)?.有頁 ? `缺少${hero.nameZh}的配裝表。` : `缺少${hero.nameZh}的角色資料卡。`);
    }
  }
  if (heroes.some((hero) => sdHero(hero.code)?.刻印?.陣行 && typeof sdHero(hero.code).刻印.陣行.使用率 !== "number")) {
    lines.push("頁上沒有陣行使用率，不編陣行。");
  }
  for (const hero of heroes) {
    for (const own of roster?.heroes || []) {
      if (!own.geared) continue;
      const pair = pairRecord(catalogHero(catalog, own.id)?.code, hero.code);
      if (pair?.來源 !== "配對分析" || typeof pair.對戰分數 !== "number") continue;
      const syn = typeof pair.協同分數 === "number" ? `協同${pair.協同評價}，協同分數 ${signedScore(pair.協同分數)}。` : "";
      lines.push(`${own.nameZh}對上${hero.nameZh}是${pair.對戰評價}，對戰分數 ${signedScore(pair.對戰分數)}。${syn}`);
    }
  }
  return lines.filter(Boolean);
}

const OPENING_ARTIFACTS = new Set(["Guiding Light", "Tagehel's Ancient Book", "Aubade Orb", "Unseen Observer", "Wall of Order"]);

function mentionedHeroIds(catalog, roster, note) {
  const text = String(note || "").replace(/\s+/g, "");
  if (!text) return [];
  const found = [];
  for (const own of roster?.heroes || []) {
    const zh = own.nameZh || screenName(catalog, own.id);
    if (!zh) continue;
    if (text.includes(zh)) {
      found.push(own.id);
      continue;
    }
    for (let size = Math.min(zh.length, 4); size >= 3; size -= 1) {
      if (text.includes(zh.slice(-size))) {
        found.push(own.id);
        break;
      }
    }
  }
  return [...new Set(found)];
}

function spokenGear(catalog, roster, id, note) {
  const text = String(note || "").replace(/\s+/g, "");
  if (!text || !mentionedHeroIds(catalog, roster, note).includes(id)) return {};
  const spoken = {};
  if (text.includes("沒有專武") || text.includes("無專武")) spoken.ee = false;
  else if (text.includes("有專武")) spoken.ee = true;
  const arts = Object.values(catalog?.artifactNames || {});
  const folded = text.toLowerCase();
  const hit = arts.find((art) => (art.nameZh && text.includes(art.nameZh)) || (art.name && folded.includes(String(art.name).toLowerCase().replace(/\s+/g, ""))));
  if (hit?.name) spoken.artifactName = hit.name;
  return spoken;
}

function highestArtifact(heroDef) {
  const listed = (heroDef?.rtaGear?.artifacts || [])
    .filter((art) => art?.names?.[0] && typeof art.pickRate === "number")
    .slice()
    .sort((left, right) => right.pickRate - left.pickRate);
  return listed.length ? { name: listed[0].names[0], pickRate: listed[0].pickRate, updated: heroDef.rtaGear?.updated || "沒有日期" } : null;
}

function gearView(catalog, roster, own, state) {
  if (!own) return null;
  const spoken = spokenGear(catalog, roster, own.id, state?.exclusiveNote);
  const known = Boolean(own.gearKnown);
  let usesDefault = false;
  let artifactEnglish = "";
  let artifactLabel = "";
  let artifactNote = "";
  if (spoken.artifactName) {
    artifactEnglish = spoken.artifactName;
    artifactLabel = "已確認，你另外講的";
  } else if (known && own.artifact) {
    artifactEnglish = own.artifact;
    artifactLabel = "已確認";
  } else {
    const top = highestArtifact(catalogHero(catalog, own.id));
    usesDefault = true;
    if (top) {
      artifactEnglish = top.name;
      artifactLabel = "預設，未確認";
      artifactNote = `神器使用率 ${Math.round(top.pickRate * 10) / 10}% 是資料庫已加總的數字，統計範圍是全段位，不另分王者～傳說，更新日期 ${top.updated}。這不是套裝組合使用率。`;
    } else {
      artifactLabel = "預設，未確認";
      artifactNote = "沒有可引用的最高神器，不編名稱。";
    }
  }
  const artifactZhName = artifactEnglish ? (artifactZh(catalog, artifactEnglish) || "沒有中文名") : "";
  let eeLabel = "";
  if (spoken.ee === true) eeLabel = "已裝備（已確認，你另外講的）";
  else if (spoken.ee === false) eeLabel = "沒有（已確認，你另外講的）";
  else if (own.eeNumber > 0) eeLabel = `已裝備（已確認），數值 ${own.eeNumber}`;
  else if (known || own.eeNumber === 0) eeLabel = "沒有（已確認）";
  else {
    eeLabel = "已裝備（預設，未確認）";
    usesDefault = true;
  }
  const imprintLabel = own.imprintNumber > 0
    ? `${own.imprintNumber}（已確認）`
    : (known || own.imprintNumber === 0 ? "沒有（已確認）" : "未確認");
  const level = own.artifactLevel == null ? "" : `，等級 ${own.artifactLevel}`;
  let artifactEffect = "";
  if (artifactEnglish && !usesDefault) {
    const stored = storedUserEffect(state, `artifact:${artifactEnglish}`);
    if (stored) artifactEffect = `效果：${stored}`;
    else if (!ARTIFACT_NOTES[artifactEnglish]) artifactEffect = "效果不確定。";
  }
  const artifactText = artifactEnglish
    ? `神器 ${artifactZhName}${level}（${artifactLabel}）。${artifactNote}${artifactEffect}`
    : `神器（${artifactLabel}）。${artifactNote}`;
  const eeEquipped = spoken.ee === true || (spoken.ee !== false && own.eeNumber > 0);
  const eeEffect = !eeEquipped
    ? ""
    : (storedUserEffect(state, `ee:${own.id}`)
      ? `效果：${storedUserEffect(state, `ee:${own.id}`)}`
      : "效果不確定。");
  return {
    usesDefault,
    artifactEnglish,
    text: `${artifactText}烙印 ${imprintLabel}。專武 ${eeLabel}。${eeEffect}`,
  };
}

function storedUserEffect(state, key) {
  const note = state?.effectNotes?.[key];
  const effect = String(note?.effect || "").trim().replace(/[。.\s]+$/, "");
  if (!effect) return "";
  return `${effect}。來源：使用者截圖。`;
}

export function effectGapItems(catalog, roster, notes = {}, spokenNote = "") {
  const saved = notes || {};
  const artifacts = new Map();
  const rows = [];
  for (const hero of roster?.heroes || []) {
    if (!hero.geared) continue;
    const spoken = spokenGear(catalog, roster, hero.id, spokenNote);
    const artifactName = spoken.artifactName || (hero.gearKnown ? hero.artifact : "");
    if (artifactName && !ARTIFACT_NOTES[artifactName]?.effect && !String(saved[`artifact:${artifactName}`]?.effect || "").trim()) {
      const key = `artifact:${artifactName}`;
      const row = artifacts.get(key) || {
        key,
        kind: "artifact",
        item: artifactName,
        itemZh: artifactZh(catalog, artifactName) || artifactName,
        heroes: [],
      };
      const name = hero.nameZh || screenName(catalog, hero.id);
      if (name && !row.heroes.includes(name)) row.heroes.push(name);
      artifacts.set(key, row);
    }
    const eeEquipped = spoken.ee === true || (spoken.ee !== false && hero.eeNumber > 0);
    if (eeEquipped && !String(saved[`ee:${hero.id}`]?.effect || "").trim()) {
      rows.push({
        key: `ee:${hero.id}`,
        kind: "ee",
        item: hero.id,
        itemZh: "專武",
        heroes: [hero.nameZh || screenName(catalog, hero.id)].filter(Boolean),
      });
    }
  }
  return [...artifacts.values(), ...rows];
}

function gearQuestion(catalog, roster, ids, state) {
  const names = [];
  for (const id of ids || []) {
    const own = ownHero(roster, id);
    const view = gearView(catalog, roster, own, state);
    if (!view?.usesDefault || !OPENING_ARTIFACTS.has(view.artifactEnglish)) continue;
    const zh = own?.nameZh || screenName(catalog, id);
    if (zh && !names.includes(zh)) names.push(zh);
  }
  if (!names.length) return "";
  return `${names.join("、")}的神器未確認，預設會改開場的隱身或魂量。若和這個預設不同，請告訴我。`;
}

function topThreeLines(catalog, roster, userPicks, enemyPicks, blocked, userFirst, state, memory) {
  const ranked = compositionRank(catalog, roster, userPicks, enemyPicks, blocked, memory).slice(0, 3);
  if (!ranked.length) return ["帳號裡沒有還能選、而且有配裝的角色。"];
  const next = userPicks.length;
  const seat = next === 2
    ? "這一手是我方第 3 選，保護位核心，不會被 BAN。要選最想確保出場、能決定打法的人，其他 4 名配合這名。"
    : `這一手是我方${slotNote(next)}。${userFirst ? "我方先手。" : "我方後手。後手選第 3 選時，對手已經露出較多角色。"}`;
  const allies = userPicks.map((id) => screenName(catalog, id)).filter(Boolean);
  const enemies = (enemyPicks || []).map((id) => draftHero(catalog, id)).filter(Boolean);
  return ranked.map((row, index) => {
    const own = ownHero(roster, row.id);
    const name = screenName(catalog, row.id);
    const view = gearView(catalog, roster, own, state);
    const gear = own?.geared
      ? `速度 ${own.fileSpeed ?? "不確定"}、暴擊 ${own.fileCrit ?? "不確定"}、生命 ${own.fileHp ?? "不確定"}，有配裝。${view?.text || ""}`
      : "屬性全為 0，練度未知，不推薦。";
    const speeds = enemies.map((enemy) => compareSpeed(own?.fileSpeed, enemy)).join("");
    return `${index + 1}. ${name}。理由：${row.reason}我的練度：${gear}${speeds}${seat}風險：可能被反制；除了第 3 選，其他位置可能被 BAN。${allies.length ? `和已選的${allies.join("、")}一起。` : "我方還沒選。"}`;
  });
}

function openerOf(heroes) {
  const rows = (heroes || []).filter(Boolean).map((hero) => ({ hero, kit: storedKit(hero) }));
  const timed = rows.filter((row) => typeof row.kit.median === "number");
  if (timed.length) return timed.reduce((best, row) => (row.kit.median > best.kit.median ? row : best));
  return rows.find((row) => row.kit.lock) || null;
}

function breakRank(row, opener) {
  if (!row?.hero || !opener?.hero) return 0;
  if (row.id === opener.hero.id) return 2;
  const listed = (sdHero(opener.hero.code)?.協同 || []).find((item) => item?.代碼 === row.hero.code);
  return typeof listed?.分數 === "number" && listed.分數 > 0 ? 1 : 0;
}

function banOrder(catalog, enemyPicks) {
  const foes = enemyPicks.map((id, index) => ({ id, index, hero: draftHero(catalog, id) })).filter((row) => row.hero);
  const opener = openerOf(foes.map((row) => row.hero));
  return foes
    .filter((row) => row.index !== 2)
    .sort((left, right) => breakRank(right, opener) - breakRank(left, opener) || threatScore(catalog, right.hero) - threatScore(catalog, left.hero) || left.hero.nameZh.localeCompare(right.hero.nameZh, "zh"));
}

function banLines(catalog, roster, userPicks, enemyPicks) {
  const opener = openerOf(enemyPicks.map((id) => draftHero(catalog, id)).filter(Boolean));
  const foes = banOrder(catalog, enemyPicks);
  const ours = userPicks.map((id, index) => ({ id, index, hero: draftHero(catalog, id) })).filter((row) => row.index !== 2 && row.hero);
  ours.sort((left, right) => threatScore(catalog, right.hero) - threatScore(catalog, left.hero));
  const openProtected = opener?.hero?.id === enemyPicks[2];
  const lead = openProtected
    ? `先算拿掉誰會斷開場。開場是${opener.hero.nameZh}，在保護位，不能禁，改禁讓開場成立的搭檔。`
    : "先算拿掉誰會斷開場，再看威脅。";
  const bans = foes.slice(0, 3).map((row, index) => `${index + 1}. BAN ${row.hero.nameZh}。這是對方${slotNote(row.index)}，不是保護位。${breakRank(row, opener) ? "拿掉會斷開場。" : "再看威脅。"}`);
  const predicted = ours[0]?.hero;
  const backup = compositionRank(catalog, roster, userPicks, enemyPicks, userPicks).find((row) => !userPicks.includes(row.id));
  const predict = predicted
    ? `預測對手最可能 BAN 我方${predicted.nameZh}，這是我方${slotNote(ours[0].index)}，不是保護位。被 BAN 後改上${backup ? screenName(catalog, backup.id) : "不確定，帳號裡沒有另一名有配裝的人"}。`
    : "我方沒有保護位以外的人可被 BAN。";
  const core = `雙方第 3 選都不能 BAN。我方第 3 選是${screenName(catalog, userPicks[2]) || "不確定"}，對方第 3 選是${screenName(catalog, enemyPicks[2]) || "不確定"}。`;
  return [core, lead, ...bans, predict];
}

function supplementLines(catalog, roster, state, unverified, heroes, askIds) {
  const lines = [];
  if (roster?.unknown?.length) lines.push(`這些英文名對不上，請告訴我是誰：${roster.unknown.join("、")}。`);
  const told = mentionedHeroIds(catalog, roster, state?.exclusiveNote).filter((id) => spokenGear(catalog, roster, id, state?.exclusiveNote).ee === true);
  if (told.length) lines.push(`你說${told.map((id) => screenName(catalog, id)).filter(Boolean).join("、")}有專武，以你說的為準。資料庫沒有專武效果，不另編效果。`);
  const storedEe = (heroes || []).some((hero) => sdHero(hero?.code)?.專武?.名稱);
  if (!storedEe) lines.push("資料庫沒有專武效果，不把對手專武編進去。");
  const question = gearQuestion(catalog, roster, askIds, state);
  if (question) lines.push(question);
  for (const hero of heroes || []) {
    if (!hero) continue;
    if (!e7Record(hero.code)?.有頁) lines.push(`缺少${hero.nameZh}的角色資料卡。`);
    else if (!(e7Record(hero.code)?.建造 || []).length) lines.push(`缺少${hero.nameZh}的配裝表。`);
  }
  if (unverified) lines.push("有角色缺少技能文字，不憑記憶補。");
  for (const hero of heroes || []) {
    if (!hero?.code) continue;
    for (const own of roster?.heroes || []) {
      if (!own.geared) continue;
      const pair = pairRecord(catalogHero(catalog, own.id)?.code, hero.code);
      if (pair?.來源 !== "配對分析" || typeof pair.對戰分數 !== "number") continue;
      const syn = typeof pair.協同分數 === "number" ? `協同${pair.協同評價}，協同分數 ${signedScore(pair.協同分數)}。` : "";
      lines.push(`${own.nameZh}對上${hero.nameZh}是${pair.對戰評價}，對戰分數 ${signedScore(pair.對戰分數)}。${syn}`);
    }
  }
  return lines;
}

function confidenceLine(unverified, uncertain, missingCard, usedDefault) {
  let line = "高。技能文字和速度區間都在資料裡，我的速度用檔案裡的數字。";
  if (missingCard || unverified) line = "低。缺少角色資料卡或技能文字，只依速度、勝率、職業、屬性粗略判斷，不憑記憶補技能。";
  else if (uncertain) line = "中。速度、勝率或開場有不確定，沒有寫進資料的數字不另編。";
  if (!usedDefault) return line;
  const reason = "建議靠未確認的神器或專武，信心度降一級。";
  if (line.startsWith("高")) return `中。${reason}${line.slice(2)}`;
  if (line.startsWith("中")) return `低。${reason}${line.slice(2)}`;
  return `低。${reason}${line.slice(2)}`;
}

function usedDefaultGear(catalog, roster, ids, state) {
  return (ids || []).some((id) => gearView(catalog, roster, ownHero(roster, id), state)?.usesDefault);
}

function staleNotice(heroes) {
  const list = (heroes || []).filter(Boolean);
  const missingOpen = list.some((hero) => !hasListedOpening(hero));
  if (dateStale() || missingOpen) return "資料可能過時，請確認。";
  return "";
}

function progressText(userFirst, userPicks, enemyPicks) {
  const who = userFirst ? "我方先手" : "對方先手";
  const seat = draftSeat(userPicks.length, enemyPicks.length, userFirst);
  if (!seat && userPicks.length >= 5 && enemyPicks.length >= 5) return `${who}。五選完成。`;
  if (!seat) return `${who}。人數和選角順序對不上。`;
  const side = seat.side === "user" ? "我方" : "對方";
  const index = (seat.side === "user" ? userPicks : enemyPicks).length;
  return `${who}。進度：${side}第 ${index + 1} 選。`;
}

function advicePacket(catalog, basis, state, parts, action) {
  const lines = sectionLines(parts);
  return {
    ok: true,
    phase: action.phase || "pick",
    firstPick: state.userFirst === true,
    action,
    reason: { summary: lines.join("\n"), lines },
    rate: null,
    version: basis.version,
    basis,
  };
}

function prebanEach(options) {
  return options?.rank === "below" ? 1 : 2;
}

function gearedCards(catalog, roster) {
  const seen = new Set();
  const cards = [];
  for (const hero of roster?.heroes || []) {
    if (!hero?.geared) continue;
    const id = canonicalId(hero.id);
    if (!id || seen.has(id)) continue;
    const card = catalogHero(catalog, hero.id) || catalogHero(catalog, id);
    if (!card) continue;
    seen.add(id);
    seen.add(card.id);
    cards.push(card);
  }
  return cards;
}

function ourPrebanPick(catalog, roster, count, skipIds) {
  const skip = new Set((skipIds || []).map((id) => canonicalId(id)));
  return gearedCards(catalog, roster)
    .filter((hero) => !skip.has(canonicalId(hero.id)))
    .slice()
    .sort((left, right) => (e7Record(right.code)?.禁令前 || 0) - (e7Record(left.code)?.禁令前 || 0) || left.id.localeCompare(right.id))
    .slice(0, count);
}

function medianOf(hero) {
  const value = e7Record(hero?.code)?.速度?.["50"];
  return typeof value === "number" ? value : null;
}

function burnCostOf(hero) {
  const costs = ["S1", "S2", "S3"]
    .map((slot) => hero?.skills?.[slot]?.soulburnCost)
    .filter((cost) => typeof cost === "number" && cost > 0);
  return costs.length ? costs[0] : null;
}

function storedKit(hero) {
  const page = sdHero(hero?.code);
  const skills = page?.技能 || [];
  const text = skills.map((skill) => (skill.效果 || []).join("")).join("。");
  const ee = page?.專武;
  const eeText = ee && !ee["頁上沒有"] ? (ee.效果 || []).map((row) => row.文字 || "").join("") : "";
  const blob = `${text}。${eeText}`;
  const facts = warfareFacts(hero);
  return {
    known: skills.length > 0,
    eeKnown: Boolean(eeText),
    median: medianOf(hero),
    speedSet: topSetNames(hero).includes("速度"),
    lock: Boolean(facts.set || facts.opener),
    burn: heroHasSoulburn(hero),
    burnCost: burnCostOf(hero),
    revive: /復活/.test(blob),
    control: /恐懼|暈眩|睡眠|束縛|挑釁|沉默|僵直|無法行動/.test(blob),
    strip: blob.split("。").some((chunk) => !/弱化/.test(chunk) && /解除[^。]{0,12}強化/.test(chunk)),
    barrier: /防護罩|護盾/.test(blob),
    heal: /生命力恢復|治療|恢復我軍|恢復全體|恢復自身生命/.test(blob),
    eeText,
    cr: /速攻值/.test(blob),
    burst: /全體敵人/.test(blob),
    soulCut: Boolean(soulCutQuote(hero)),
    cool: Boolean(cooldownIncreaseQuote(hero)),
    role: hero?.role || "",
  };
}

function givesOf(kit) {
  const gives = [];
  if (kit.speedSet || (kit.median || 0) >= 280) gives.push("開場速度");
  if (kit.lock) gives.push("開戰");
  if (kit.control) gives.push("控場");
  if (kit.strip) gives.push("清除");
  if (kit.barrier) gives.push("護盾");
  if (kit.burst) gives.push("爆發");
  if (kit.revive) gives.push("復活");
  if (kit.burn) gives.push(kit.burnCost ? `燒魂 ${kit.burnCost}` : "燒魂");
  if (kit.cr) gives.push("行動條");
  if (kit.cool) gives.push("加冷卻");
  if (kit.soulCut) gives.push("減少靈魂獲得量");
  if (kit.heal) gives.push("治療");
  return gives;
}

function needsOf(kit) {
  const needs = [];
  if (kit.speedSet || (kit.median || 0) >= 280 || kit.lock) needs.push("開場速度");
  if (kit.burn) needs.push("靈魂");
  if (kit.revive) needs.push("有人先倒下才有第二輪");
  return needs;
}

function scalePercents(weights) {
  const sum = weights.reduce((total, weight) => total + weight, 0) || 1;
  const raw = weights.map((weight) => Math.round((weight / sum) * 100));
  raw[0] += 100 - raw.reduce((total, weight) => total + weight, 0);
  return raw;
}

function scriptEvidence(hero) {
  const rate = e7Record(hero?.code)?.選擇率;
  return typeof rate === "number" && rate > 0 ? rate : 1;
}

function draftScripts(foes, kits) {
  if (!foes.length) return [];
  const early = foes.length <= 2;
  const weights = new Map();
  foes.forEach((hero, index) => {
    const kit = kits[index] || {};
    const evidence = scriptEvidence(hero);
    const tags = [];
    if (kit.lock) tags.push("開戰開大");
    if (kit.speedSet || (kit.median || 0) >= 280) tags.push("速攻收割");
    if (kit.burn) tags.push("燒魂窗口");
    if (kit.revive) tags.push("復活消耗");
    if (kit.control) tags.push("控場鎖死");
    if (!tags.length) tags.push("現有角色的打法");
    for (const name of tags) weights.set(name, (weights.get(name) || 0) + evidence);
  });
  let names = [...weights.keys()].sort((left, right) => (weights.get(right) || 0) - (weights.get(left) || 0) || left.localeCompare(right, "zh"));
  if (names.length === 1) {
    const gap = early ? "還缺的位置" : "現有缺口";
    const openSlots = Math.max(1, 5 - foes.length);
    weights.set(gap, (weights.get(names[0]) || 1) * openSlots / 5);
    names.push(gap);
  }
  names = names.slice(0, early ? 2 : 4);
  const percents = scalePercents(names.map((name) => weights.get(name) || 0));
  return names.map((name, index) => ({ name, p: percents[index], early }));
}

function scriptShiftLine(previous, current, newestName) {
  if (!previous.length || !newestName) return "";
  const before = new Map(previous.map((script) => [script.name, script.p]));
  const after = new Map(current.map((script) => [script.name, script.p]));
  const rises = [];
  const falls = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(name) || 0;
    const now = after.get(name) || 0;
    if (now > was) rises.push(`${name} ${was}%→${now}%`);
    else if (now < was) falls.push(`${name} ${was}%→${now}%`);
  }
  if (!rises.length && !falls.length) return `【估計】${newestName}上場後，劇本比例沒有變。`;
  const bits = [];
  if (rises.length) bits.push(`${rises.join("、")}上升`);
  if (falls.length) bits.push(`${falls.join("、")}下降`);
  return `【估計】${newestName}上場後，${bits.join("，")}。`;
}

function answersScript(row, scriptName, roster, bar) {
  const kit = storedKit(row.hero);
  if (scriptName === "速攻收割") {
    const file = fileSpeedOf(roster, row.id);
    return typeof file === "number" && typeof bar === "number" && file >= bar;
  }
  if (scriptName === "燒魂窗口") return kit.soulCut;
  if (scriptName === "復活消耗" || scriptName === "控場鎖死") return kit.control || kit.strip;
  if (scriptName === "開戰開大") return kit.cool;
  return false;
}

function chooseProtected(rows, scripts, roster, bar) {
  const real = (scripts || []).filter((script) => !["還缺的位置", "現有缺口", "現有角色的打法"].includes(script.name));
  if (!rows.length || !real.length) return null;
  const holders = real.map((script) => ({
    name: script.name,
    who: rows.filter((row) => answersScript(row, script.name, roster, bar)),
  }));
  const unique = rows.filter((row) => holders.some((holder) => holder.who.length === 1 && holder.who[0].id === row.id));
  const byBan = (left, right) => (right.finalBan ?? -1) - (left.finalBan ?? -1) || left.id.localeCompare(right.id);
  if (!unique.length) {
    const top = rows.filter((row) => typeof row.finalBan === "number").sort(byBan)[0];
    return top ? { rejected: top } : null;
  }
  const pick = unique.sort(byBan)[0];
  const held = holders.filter((holder) => holder.who.length === 1 && holder.who[0].id === pick.id).map((holder) => holder.name);
  return { pick, held };
}

function handTitle(userFirst, userCount) {
  if (!userFirst) {
    if (userCount === 0) return "我的第 1、2 選";
    if (userCount === 2) return "我的第 3、4 選";
    if (userCount === 4) return "我的第 5 選";
  } else if (userCount === 0) return "我的第 1 選";
  else if (userCount === 1) return "我的第 2、3 選";
  else if (userCount === 3) return "我的第 4、5 選";
  return "這一手";
}

function seeText(userFirst, userCount) {
  if (userFirst && userCount === 0) return "0 隻。要穩，不對單一人";
  if (userFirst && userCount === 1) return "對方 1、2 人。第 3 手是保護位";
  if (userFirst && userCount === 3) return "對方已上場的人";
  if (userFirst && userCount === 4) return "對方已上場的人。第 5 手是對策，看雙方和還能被禁的人，不看選用率";
  if (!userFirst && userCount === 0) return "對方第 1 人";
  if (!userFirst && userCount === 2) return "對方 1 到 3 人。第 3 手是保護位";
  if (!userFirst && userCount === 4) return "對方全部 5 人。第 5 手是對策，看雙方和還能被禁的人，不看選用率";
  return "目前場上這些人";
}

function scriptPerformance(script, file, bar, kit) {
  if (/速攻/.test(script)) return file != null && bar != null && file > bar ? 5 : 2;
  if (/燒魂/.test(script)) return kit.soulCut ? 5 : (file != null && bar != null && file > bar ? 4 : 2);
  if (/復活/.test(script)) return kit.control || kit.cool ? 4 : 3;
  if (/開戰/.test(script)) return kit.cool ? 5 : (file != null && bar != null && file > bar ? 4 : 2);
  if (/控場/.test(script)) return kit.control || kit.strip ? 4 : 2;
  return file != null && bar != null && file > bar ? 4 : 3;
}

function countersUnforced(hero, foes) {
  return foes.some((enemy) => {
    const mine = e7Record(hero?.code);
    const theirs = e7Record(enemy?.code);
    const counter = Math.max(pairScore(mine?.克制, enemy.code), pairScore(theirs?.被克制, hero?.code));
    return counter > 0 && !matchupIsForced(hero, enemy);
  });
}

function withoutPairScores(lines) {
  return (lines || []).filter((line) => line && !/對戰分數|強力克制|計數器：|反制：|替代：/.test(line));
}

function rateText(value) {
  return typeof value === "number" ? pagePercent(value) : "頁上沒有";
}

function rankLabel(rows, field, id) {
  const valued = rows.filter((row) => typeof row[field] === "number");
  if (!valued.length) return "頁上沒有";
  const sorted = valued.slice().sort((left, right) => right[field] - left[field] || left.id.localeCompare(right.id));
  const index = sorted.findIndex((row) => row.id === id);
  if (index < 0) return "頁上沒有";
  return `${index + 1}/${sorted.length}`;
}

function inTopHalf(rows, field, id) {
  const label = rankLabel(rows, field, id);
  if (label === "頁上沒有") return false;
  const [rank, total] = label.split("/").map(Number);
  return rank <= Math.ceil(total / 2);
}

function listedPair(list, code) {
  if (!code) return null;
  const hit = (list || []).find((item) => item.代碼 === code);
  return typeof hit?.分數 === "number" ? hit.分數 : null;
}

function candidateRows(catalog, roster, blocked) {
  const taken = new Set((blocked || []).map((id) => canonicalId(id)));
  const rows = [];
  for (const card of gearedCards(catalog, roster)) {
    if (taken.has(canonicalId(card.id))) continue;
    const record = e7Record(card.code);
    if (!record?.有頁) continue;
    rows.push({
      id: card.id,
      hero: card,
      win: typeof record.勝率 === "number" ? record.勝率 : null,
      pick: typeof record.選擇率 === "number" ? record.選擇率 : null,
      preban: typeof record.禁令前 === "number" ? record.禁令前 : null,
      finalBan: typeof record.禁令後 === "number" ? record.禁令後 : null,
      games: typeof record.場次 === "number" ? record.場次 : null,
      thin: record.梯隊 === "場數不足",
    });
  }
  rows.sort((left, right) => (right.pick ?? -1) - (left.pick ?? -1) || (right.win ?? -1) - (left.win ?? -1) || (right.games ?? -1) - (left.games ?? -1) || left.id.localeCompare(right.id));
  return rows;
}

function kindTags(kit) {
  const tags = [];
  if (kit.lock) tags.push("開戰開大");
  if (kit.speedSet || (kit.median || 0) >= 280) tags.push("速攻收割");
  if (kit.burn) tags.push("燒魂窗口");
  if (kit.revive) tags.push("復活消耗");
  if (kit.control) tags.push("控場鎖死");
  if (kit.barrier || kit.heal) tags.push("治療護盾");
  return tags;
}

function fearedKinds(catalog, foes) {
  const field = new Set((foes || []).map((hero) => hero.code).filter(Boolean));
  const present = new Set();
  for (const foe of foes || []) for (const tag of kindTags(storedKit(foe))) present.add(tag);
  const weight = new Map();
  let stored = false;
  for (const foe of foes || []) {
    for (const row of sdHero(foe.code)?.協同 || []) {
      if (!row?.代碼 || field.has(row.代碼) || typeof row.分數 !== "number") continue;
      const card = heroByCode(catalog, row.代碼);
      if (!card?.nameZh || /[A-Za-z]/.test(card.nameZh)) continue;
      if (!sdHero(row.代碼) && !e7Record(row.代碼)?.有頁) continue;
      stored = true;
      for (const tag of kindTags(storedKit(card))) {
        if (present.has(tag)) continue;
        weight.set(tag, (weight.get(tag) || 0) + row.分數);
      }
    }
  }
  const ranked = [...weight.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "zh"));
  return { kinds: ranked.slice(0, 2).map(([name]) => name), stored };
}

function blocksKind(row, kind, roster, bar) {
  const kit = storedKit(row.hero);
  const file = fileSpeedOf(roster, row.id);
  if (kind === "速攻收割") return kit.cool || kit.soulCut || (typeof file === "number" && typeof bar === "number" && file >= bar);
  if (kind === "燒魂窗口") return kit.soulCut;
  if (kind === "開戰開大") return kit.cool;
  if (kind === "控場鎖死" || kind === "復活消耗") return kit.strip || kit.control || kit.cool;
  if (kind === "治療護盾") return kit.strip;
  return false;
}

function keepQuick(lines) {
  const allowed = new Set(["【局面確認】", "【結論先看】", "【我方推薦 Top 3】", "【預先禁用建議】", "【最終禁用建議】", "【戰鬥推演】", "【信心度與需要補充】"]);
  const kept = [];
  let on = false;
  for (const line of lines) {
    if (/^【.+】$/.test(line)) on = allowed.has(line);
    if (on) kept.push(line);
  }
  return kept;
}

const CARRY_ROLES = new Set(["warrior", "assassin", "ranger"]);

function skillBlob(hero) {
  return (sdHero(hero?.code)?.技能 || []).map((skill) => (skill.效果 || []).join("")).join("。");
}

function dealsDamage(text) {
  return String(text || "").split("。").some((sentence) => {
    const row = sentence.trim();
    if (!row || /傷害減少|傷害量減少|減傷/.test(row)) return false;
    return /傷害/.test(row) || /貫穿\d/.test(row);
  });
}

function isCarry(hero) {
  if (!CARRY_ROLES.has(hero?.role)) return false;
  return dealsDamage(skillBlob(hero));
}

function isOpenerBar(hero) {
  const kit = storedKit(hero);
  return Boolean(kit.lock || (kit.median || 0) >= 280 || /戰鬥開始時[^。]{0,40}速攻值增加/.test(skillBlob(hero)));
}

function bannableCarries(catalog, userPicks) {
  return userPicks
    .map((id, index) => ({ id, index, hero: catalogHero(catalog, id) }))
    .filter((row) => row.index !== 2 && isCarry(row.hero));
}

function storedTurns(hero, limit = 3) {
  const skills = sdHero(hero?.code)?.技能 || [];
  const rows = [];
  skills.forEach((skill, skillIndex) => {
    const text = (skill.效果 || []).join("。");
    text.split("。").forEach((raw, sentenceIndex) => {
      const sentence = raw.trim();
      if (!sentence || !/\d/.test(sentence)) return;
      let line = "";
      const mark = sentence.indexOf("若");
      if (mark >= 0 && sentence.includes("則")) line = sentence;
      else if (mark >= 0) {
        const head = `${sentence.slice(0, mark)}${sentence.slice(mark + 1)}`;
        const comma = head.indexOf("，");
        const condition = comma >= 0 ? head.slice(0, comma) : head;
        const rest = comma >= 0 ? head.slice(comma + 1) : "";
        if (rest) line = `若${condition}，則${rest}`;
      } else if (/^戰鬥開始時，/.test(sentence)) {
        line = `若戰鬥開始，則${sentence.slice("戰鬥開始時，".length)}`;
      } else if (skill.名稱) {
        line = `若使用${skill.名稱}，則${sentence}`;
      }
      if (!line) return;
      rows.push({
        line,
        rank: /貫穿|傷害/.test(sentence) ? 0 : 1,
        order: skillIndex * 10 + sentenceIndex,
      });
    });
  });
  const seen = new Set();
  const turns = [];
  for (const row of rows.sort((left, right) => left.rank - right.rank || left.order - right.order)) {
    if (seen.has(row.line)) continue;
    seen.add(row.line);
    turns.push(row.line);
    if (turns.length === limit) break;
  }
  return turns;
}

function fifthPick(catalog, roster, userPicks, enemyPicks, enemyTurn, list) {
  if (enemyTurn || userPicks.length !== 4) return null;
  const sideRows = (ids) => ids
    .map((id, index) => ({ index, hero: catalogHero(catalog, id) }))
    .filter((row) => row.hero);
  const allies = sideRows(userPicks);
  const foes = sideRows(enemyPicks);
  const protect = (rows) => rows.find((row) => row.index === 2)?.hero || null;
  const allyProtect = protect(allies);
  const foeProtect = protect(foes);
  const bannable = bannableCarries(catalog, userPicks);
  const gap = bannable.length === 1 ? bannable[0] : null;
  const gapName = gap ? screenName(catalog, gap.id) : "";
  const named = (test) => foes.filter((row) => test(skillBlob(row.hero))).map((row) => row.hero.nameZh);
  const barrierNames = named((text) => /防護罩/.test(text));
  const attackNames = named((text) => /攻擊力增加/.test(text));
  const damageNames = foes.filter((row) => dealsDamage(skillBlob(row.hero))).map((row) => row.hero.nameZh);
  const reviveNames = named((text) => /復活/.test(text));
  const openers = foes.filter((row) => isOpenerBar(row.hero));
  const openerNames = openers.map((row) => row.hero.nameZh);
  const fastestOpener = openers
    .map((row) => ({ name: row.hero.nameZh, median: medianOf(row.hero) }))
    .filter((row) => typeof row.median === "number")
    .sort((left, right) => right.median - left.median)[0] || null;
  const links = enableLinks(foes.map((row) => row.hero));
  const defLink = links.find((link) => link.source && /防禦力減少/.test(link.what || "") && link.targets.some((target) => dealsDamage(skillBlob(target))));
  const teamCleanse = foes.some((row) => pageChunks(row.hero).some((chunk) => /解除[^。]{0,16}弱化/.test(chunk) && /我軍|隊友/.test(chunk) && !/解除自己/.test(chunk)));
  const cleanseNames = foes
    .filter((row) => pageChunks(row.hero).some((chunk) => /解除[^。]{0,16}弱化/.test(chunk) && /我軍|隊友/.test(chunk) && !/解除自己/.test(chunk)))
    .map((row) => row.hero.nameZh);
  const lineLabel = {
    gap: "還能被禁的輸出",
    evade: "迴避",
    opener: "開場",
    speed: "速度",
    combo: "連攜",
    control: "控場",
    strip: "解除強化",
  };
  const answered = [];
  for (const row of list) {
    const text = skillBlob(row.hero);
    if (!text) continue;
    const lines = [];
    if (gap && isCarry(row.hero)) lines.push({ key: "gap", text: `${gapName}被禁後仍能打。技能頁有傷害，禁掉${gapName}不會讓我方沒有輸出。` });
    const evade = text.match(/迴避增加\s*(\d+(?:\.\d+)?)%/);
    if (evade && damageNames.length) lines.push({ key: "evade", text: `迴避增加 ${evade[1]}%，${damageNames.join("、")}的傷害要先打過迴避。` });
    const openerQuote = pageChunks(row.hero).find((chunk) => (
      (/技能冷卻時間增加/.test(chunk) && !/不會受到|增加到最多的狀態開始|全部重置/.test(chunk))
      || /速攻值減少/.test(chunk)
    ));
    if (openerNames.length && openerQuote) lines.push({ key: "opener", text: `對上開場的${openerNames.join("、")}。技能頁寫著：${openerQuote}。` });
    const file = fileSpeedOf(roster, row.id);
    if (typeof file === "number" && fastestOpener && file >= fastestOpener.median) {
      lines.push({ key: "speed", text: `匯入速度 ${file}，對上${fastestOpener.name}的中位 ${fastestOpener.median}。沒有匯入速度的人不比這一條。` });
    }
    const cleanse = pageChunks(row.hero).find((chunk) => /解除[^。]{0,16}弱化/.test(chunk) && /我軍|隊友/.test(chunk) && !/解除自己/.test(chunk));
    if (cleanse && defLink) {
      const targets = defLink.targets.filter((target) => dealsDamage(skillBlob(target))).map((target) => target.nameZh).join("、");
      lines.push({ key: "combo", text: `${defLink.source.nameZh}的防禦力減少讓${targets}的傷害成立。技能頁寫著「${cleanse}」，這條連攜接不上。` });
    }
    const controlQuote = pageChunks(row.hero).find((chunk) => /恐懼|暈眩|睡眠|束縛|挑釁|沉默|僵直|無法行動/.test(chunk));
    if (controlQuote && !teamCleanse) {
      const victims = foes.filter((item) => item.index !== 2).map((item) => item.hero.nameZh);
      if (victims.length) lines.push({ key: "control", text: `控場打到${victims.join("、")}。技能頁寫著：${controlQuote}。保護位不能禁。` });
    }
    let strip = 0;
    if ((barrierNames.length || attackNames.length) && storedKit(row.hero).strip) {
      const parts = [];
      if (barrierNames.length) parts.push(`${barrierNames.join("、")}的防護罩`);
      if (attackNames.length) parts.push(`${attackNames.join("、")}的攻擊力增加`);
      strip = /解除(?:全體敵人的)?所有強化/.test(text) ? 2 : 1;
      lines.push({ key: "strip", text: `解除強化，打到${parts.join("、")}。` });
    }
    if (!lines.length) continue;
    answered.push({
      ...row,
      lines,
      answers: lines.map((item) => item.text),
      strip,
      keys: lines.map((item) => item.key),
    });
  }
  const weight = (row) => row.lines.length * 10 + row.strip;
  const best = answered.reduce((max, row) => Math.max(max, weight(row)), 0);
  const winners = answered.filter((row) => weight(row) === best);
  const rest = answered.filter((row) => weight(row) < best).sort((left, right) => weight(right) - weight(left));
  const tie = winners.length > 1;
  if (!tie && winners.length === 1) {
    const rival = rest[0];
    const extra = rival
      ? winners[0].keys.filter((key) => !rival.keys.includes(key))
      : winners[0].keys;
    const more = extra.map((key) => lineLabel[key]).filter(Boolean);
    if (more.length) winners[0].answers.push(`比其他人多改了${more.join("、")}。`);
    else if (rival && winners[0].strip > rival.strip) winners[0].answers.push("比只解除 1 個強化的人多清掉這一條。");
  }
  const shown = winners;
  const read = [
    "【資料】第 5 選同時看還能被禁的輸出、開場、連攜、控場、速度。速度只在有匯入時比較。保護位不能禁。解除強化要跟這些一起比，不會只因為頁上有防護罩或攻擊力增加就進名單。沒有機制寫不確定，不用選用率補。",
    `對方已上場：${foes.map((row) => row.hero.nameZh).join("、") || "沒有"}。${foeProtect ? `保護位是${foeProtect.nameZh}，不能禁。` : ""}`,
    `我方已上場：${allies.map((row) => row.hero.nameZh).join("、") || "沒有"}。${allyProtect ? `保護位是${allyProtect.nameZh}，不能禁。` : ""}${gap ? `還能被禁的輸出是${gapName}。` : ""}`,
    reviveNames.length ? `${reviveNames.join("、")}技能頁有復活。` : "",
    barrierNames.length ? `${barrierNames.join("、")}技能頁有防護罩。` : "",
    attackNames.length ? `${attackNames.join("、")}技能頁有攻擊力增加。` : "",
    teamCleanse ? `${cleanseNames.join("、")}會解除弱化，控場這條不計。` : "",
  ].filter(Boolean).join("");
  return {
    shown,
    read,
    tie,
    gapName,
    stay: tie ? null : (gap?.hero || null),
    next: tie ? null : (shown.find((row) => isCarry(row.hero))?.hero || null),
    missing: "",
    invalidCarry: !shown.length ? { name: gapName } : null,
  };
}

function buildHandReport(ctx) {
  const { catalog, roster, state, userFirst, userPicks, enemyPicks, foes, ranked, seat } = ctx;
  const kits = foes.map((hero) => ({ hero, kit: storedKit(hero) }));
  const scripts = draftScripts(foes, kits.map((row) => row.kit));
  const medians = kits.map((row) => row.kit.median).filter((value) => typeof value === "number");
  const bar = medians.length ? Math.max(...medians) : null;
  const fastest = kits.find((row) => row.kit.median === bar);
  const burnBars = kits.filter((row) => row.kit.burn && typeof row.kit.median === "number").map((row) => row.kit.median);
  const burnBar = burnBars.length ? Math.max(...burnBars) : null;
  const enemyTurn = Boolean(ctx.enemyTurn);
  const flexible = foes.length < 3;
  const stage = userPicks.length >= 3 ? "late" : userPicks.length >= 2 ? "mid" : "early";
  const blocked = [...userPicks, ...enemyPicks, ...(state?.prebans || []), ...(state?.enemyPrebans || [])];
  const list = candidateRows(catalog, roster, blocked);
  const enemyCodes = foes.map((hero) => hero.code).filter(Boolean);
  const allyCodes = userPicks.map((id) => catalogHero(catalog, id)?.code).filter(Boolean);
  const hitsOf = (row, field, codes) => {
    const record = e7Record(row.hero.code);
    return codes.flatMap((code) => {
      const score = listedPair(record?.[field], code);
      return score == null ? [] : [{ name: nameByCode(catalog, code), score }];
    });
  };
  const kept = [];
  for (const row of list) {
    const popular = inTopHalf(list, "pick", row.id) || inTopHalf(list, "win", row.id);
    const counters = hitsOf(row, "克制", enemyCodes);
    if (stage === "late" && !popular && counters.length) {
      row.targeted = true;
      kept.push(row);
      continue;
    }
    if (!popular) continue;
    kept.push(row);
  }
  const includesProtected = !enemyTurn && userPicks.length < 3 && userPicks.length + (seat.left || 0) > 2;
  const slowNotes = [];
  const paced = [];
  if (stage === "early" && typeof bar === "number") {
    for (const row of kept) {
      const file = fileSpeedOf(roster, row.id);
      if (typeof file === "number" && file < bar) {
        slowNotes.push(`${screenName(catalog, row.id)}匯入速度 ${file}`);
        continue;
      }
      paced.push(row);
    }
  } else {
    paced.push(...kept);
  }
  const popularPool = kept.filter((row) => inTopHalf(list, "pick", row.id) && typeof row.finalBan === "number");
  const protectedChoice = includesProtected ? chooseProtected(popularPool, scripts, roster, bar) : null;
  const ordered = [];
  if (protectedChoice?.pick) {
    protectedChoice.pick.protectedBecauseBan = true;
    protectedChoice.pick.protectedScripts = protectedChoice.held;
    ordered.push(protectedChoice.pick);
  }
  for (const row of paced) {
    if (!ordered.some((item) => item.id === row.id)) ordered.push(row);
  }
  const coverPick = !enemyTurn && enemyPicks.length < 4 && userPicks.length < 4 && userPicks.length + (seat.left || 0) > 2;
  const fear = coverPick ? fearedKinds(catalog, foes) : { kinds: [], stored: false };
  const earlierFear = foes.length > 1 && foes.length <= 5 ? fearedKinds(catalog, foes.slice(0, -1)) : { kinds: [], stored: false };
  const missed = earlierFear.kinds.filter((kind) => !kindTags(storedKit(foes[foes.length - 1])).includes(kind));
  const blockers = [];
  const rest = [];
  for (const row of ordered) {
    if (row.protectedBecauseBan) continue;
    const held = fear.kinds.filter((kind) => blocksKind(row, kind, roster, bar));
    if (held.length) {
      row.blocks = held;
      blockers.push(row);
    } else rest.push(row);
  }
  let shown = [...ordered.filter((row) => row.protectedBecauseBan), ...blockers, ...rest].slice(0, 3);
  const fifth = fifthPick(catalog, roster, userPicks, enemyPicks, enemyTurn, list);
  if (fifth) shown = fifth.shown;
  const ids = shown.map((row) => row.id);
  const lines = [];
  const ruleLine = ruleImpact(state);
  const who = userFirst ? "我方先手" : "對方先手";
  const turnNote = enemyTurn
    ? `輪到對方選。${progressText(userFirst, userPicks, enemyPicks).replace(/^[^。]*。/, "")}對方這手還要選 ${seat.left} 名。`
    : `${handTitle(userFirst, userPicks.length)}，選 ${seat.left} 名。`;
  lines.push("【局面確認】");
  lines.push(`${ruleLine}${who}。${turnNote}【資料】這一手能看到的範圍是${seeText(userFirst, userPicks.length)}。目前場上 ${foes.length} 隻。${foes.length ? `場上是${foes.map((hero) => hero.nameZh).join("、")}。` : "對手還沒選。"}不寫沒上場的人。${flexible ? "資訊少，優先靈活、不容易被針對。" : "資訊夠看場上這幾隻，針對他們的機制。"}${includesProtected ? "這一手含保護位。" : ""}`);
  const allies = userPicks.map((id) => screenName(catalog, id)).filter(Boolean);
  if (allies.length) lines.push(`已選${allies.join("、")}。`);
  lines.push("我方用 JSON 的實際練度。");
  const stale = staleNotice(foes);
  if (stale) lines.push(stale);
  const pick = shown[0];
  const onBoard = foes.length ? `場上是${foes.map((hero) => hero.nameZh).join("、")}。` : "";
  const conclusion = [];
  if (enemyTurn) conclusion.push("先點對方的格子。下面是對方選完後的準備。");
  if (!list.length) conclusion.push("沒有收到候選名單，不編排名。");
  else if (fifth?.tie) conclusion.push(`不確定。${shown.map((row) => screenName(catalog, row.id)).join("、")}改的戰局一樣多，不依選用率分高下。${onBoard}`);
  else if (fifth?.invalidCarry) conclusion.push(`不確定。第 5 選沒有對得上這盤的機制。${fifth.gapName ? `還能被禁的輸出只剩${fifth.gapName}。` : ""}${onBoard}`);
  else if (fifth && pick) conclusion.push(`推薦${screenName(catalog, pick.id)}。${pick.answers?.[0] || ""}不是因為選用率。${onBoard}`);
  else if (pick) conclusion.push(`推薦${includesProtected ? "保護位" : ""}：${screenName(catalog, pick.id)}。勝率排名 ${rankLabel(list, "win", pick.id)}，選用率排名 ${rankLabel(list, "pick", pick.id)}。${onBoard}`);
  else conclusion.push(`推薦：不確定。${onBoard}`);
  if (coverPick) {
    conclusion.push(!fear.stored || !fear.kinds.length
      ? "【資料】對方第 4、5 選之前，最怕補上的種類不確定，不編名字。"
      : `【推論】對方第 4、5 選之前，最怕補上${fear.kinds.join("、")}。${fear.kinds.length < 2 ? "另一種不確定，不編名字。" : "我方第 3、4 選先擋這兩種。"}`);
  }
  if (!enemyTurn && userFirst && userPicks.length === 0) conclusion.push("【推論】先手第 1 手看 0 隻，要穩，不對單一人。");
  else if (!enemyTurn && userFirst && userPicks.length === 1) conclusion.push("【推論】先手第 2、3 手看對方 1、2 人。第 3 手是保護位。");
  else if (!enemyTurn && !userFirst && userPicks.length === 0) conclusion.push("【推論】後手第 1、2 手看對方第 1 人。只留熱門且穩定的，不對沒上場的人。");
  else if (!enemyTurn && !userFirst && userPicks.length === 2) conclusion.push("【推論】後手第 3、4 手看對方 1 到 3 人。第 3 手是保護位。");
  else if (stage === "early") conclusion.push("【推論】第 1、2 手只留熱門且穩定的，不選針對型。");
  else if (stage === "mid") conclusion.push("【推論】第 3、4 手以熱門為主，協同只作推論。");
  else if (fifth) conclusion.push("【推論】第 5 選是對策。先看已上場、保護位和還能被禁的人。不依選用率。");
  else conclusion.push("【推論】最後 1～2 手才精準針對。針對型要寫對手換陣容就失效。");
  if (flexible && foes.length) conclusion.push("【估計】對手只有 1～2 隻，只推流派，不硬猜具體角色。");
  conclusion.push(fifth && !fifth.invalidCarry
    ? `打法只寫${fifth.gapName}留下和${fifth.gapName}被禁。`
    : "BAN 等五選完成。戰鬥等進場再推前 2～3 回合。");
  conclusion.push(`這一手看得到 ${foes.length} 隻。`);
  lines.push("【結論先看】");
  for (const row of conclusion.slice(0, 5)) lines.push(row);
  if (foes.length) {
    lines.push("【對手建模】");
    lines.push(`【資料】目前對手：${foes.map((hero) => hero.nameZh).join("、")}。`);
    for (const row of kits) {
      const name = row.hero.nameZh;
      const role = ROLE_ZH[row.hero.role] || "";
      const speed = row.kit.median == null ? "中位速度不確定" : `中位速度 ${row.kit.median}`;
      const gives = givesOf(row.kit);
      const needs = needsOf(row.kit);
      if (!row.kit.known && !gives.length) {
        lines.push(`【資料】${name}${role ? `，${role}` : ""}。${speed}。缺口：沒有技能頁，機制不推，信心降一級。`);
      } else {
        lines.push(`【資料】${name}${role ? `，${role}` : ""}。${speed}。${row.kit.known ? "技能頁" : "技能卡"}提供${gives.length ? gives.join("、") : "不確定"}。需要${needs.length ? needs.join("、") : "不確定"}。`);
        if (!row.kit.known) lines.push(`【資料】${name}沒有技能效果文字，沒寫進頁的機制不推，信心降一級。`);
      }
      if (row.kit.eeText) lines.push(`【資料】${name}專武：${row.kit.eeText}`);
      else lines.push(`【資料】${name}頁上沒有專武效果，專武不推。`);
    }
    if (fastest) lines.push(`【推論】協同鏈從${fastest.hero.nameZh}的開場接上。單點故障是這個開場。`);
    if (foes[2]) lines.push(`【推論】${foes[2].nameZh}是對手第 3 選，不能 BAN。選角打他缺的東西。`);
    const roles = new Set(foes.map((hero) => hero.role));
    if (![...roles].some((role) => role === "knight" || role === "manauser")) {
      lines.push("【推論】結構缺口：場上沒有騎士或靈魂術士。不硬猜誰來補。");
    }
    if (scripts.length) lines.push(`【估計】勝利條件假說：${scripts.map((script) => script.name).join("、")}。機率在劇本，合計 100%。`);
    const weak = ["開場被搶先"];
    if (kits.some((row) => row.kit.burn)) weak.push("燒魂被壓靈魂");
    if (kits.some((row) => row.kit.revive)) weak.push("復活被控");
    lines.push(`【推論】弱點：${weak.join("、")}。`);
    lines.push("【對手劇本】");
    for (const [index, script] of scripts.entries()) {
      const note = script.early ? "只推流派，不硬猜具體角色。" : "只根據場上這幾隻，不寫沒上場的人。";
      lines.push(`${index + 1}. 估計 ${script.p}%：${script.name}。${note}`);
    }
    lines.push("合計 100%。這些機率是估計。");
    if (foes.length > 1) {
      const earlierFoes = foes.slice(0, -1);
      const shift = scriptShiftLine(draftScripts(earlierFoes, earlierFoes.map((hero) => storedKit(hero))), scripts, foes[foes.length - 1].nameZh);
      if (shift) lines.push(shift);
    }
  }
  lines.push("【我方推薦 Top 3】");
  if (missed.length) lines.push(`【推論】${foes[foes.length - 1].nameZh}上場後，${missed.join("、")}沒有出現，拿掉。`);
  if (fifth) {
    lines.push(fifth.read);
    if (!shown.length) {
      lines.push("不確定。沒有技能頁對得上這盤。不拿開場或控場充數。不用選用率補。");
    } else if (fifth.tie) {
      lines.push(`不確定。${shown.map((row) => screenName(catalog, row.id)).join("、")}改的戰局一樣多，不依選用率分高下。${(shown[0].answers || []).join("")}`);
    } else {
      for (const [index, row] of shown.entries()) {
        lines.push(`${index + 1}. ${screenName(catalog, row.id)}。【推論】${(row.answers || []).join("")}不是因為選用率。`);
      }
      if (shown.length < 3) lines.push("其餘不確定。沒有人多改另一條，不用選用率補。");
      if (fifth.next && fifth.stay) {
        lines.push("【戰鬥推演】");
        lines.push(`${fifth.gapName}留下：`);
        const stayTurns = storedTurns(fifth.stay, 3);
        if (!stayTurns.length) lines.push("沒有已存的數字，不編打法。");
        for (const turn of stayTurns) lines.push(turn);
        lines.push(`${fifth.gapName}被禁：`);
        const nextTurns = storedTurns(fifth.next, 3);
        if (!nextTurns.length) lines.push(`${fifth.next.nameZh}沒有已存的數字，這條打法不編。`);
        for (const turn of nextTurns) lines.push(turn);
      }
    }
  } else if (!list.length) {
    lines.push("沒有收到候選名單，不編排名。");
  } else if (!shown.length && slowNotes.length) {
    lines.push(`【資料】${slowNotes.join("、")}，低於${fastest ? fastest.hero.nameZh : "場上開場"}中位 ${bar}。活不過已上場的開場，這一手不推。`);
  } else if (!shown.length) {
    lines.push("候選名單裡沒有落在前 50%、又說得出理由的人。不另編排名。");
  } else {
    lines.push(`【資料】候選名單 ${list.length} 名，來自 e7rtabot，賽季 ${e7Rta.賽季}，勝率區間 ${e7Rta.勝率區間}。資料是全段位，不另存王者～傳說，也不標成只適用某一分段。排序用選用率、勝率、場數。該順位表現頁上沒有。`);
    for (const [index, row] of shown.entries()) {
      const counters = hitsOf(row, "克制", enemyCodes);
      const synergies = hitsOf(row, "協同", allyCodes);
      const file = fileSpeedOf(roster, row.id);
      const band = e7Record(row.hero.code)?.速度;
      const bandReady = band && ["25", "50", "75", "90"].every((key) => typeof band[key] === "number");
      const speedNote = typeof file !== "number"
        ? ""
        : bandReady
          ? `匯入速度 ${file}，公開速度 25 ${band["25"]}、50 ${band["50"]}、75 ${band["75"]}、90 ${band["90"]}。`
          : `匯入速度 ${file}。公開速度分布頁上沒有。`;
      const view = gearView(catalog, roster, ownHero(roster, row.id), state);
      const text = [
        `${index + 1}. ${screenName(catalog, row.id)}。`,
        `勝率 ${rateText(row.win)}，勝率排名 ${rankLabel(list, "win", row.id)}。`,
        `選用率 ${rateText(row.pick)}，選用率排名 ${rankLabel(list, "pick", row.id)}。`,
        `事先禁用率 ${rateText(row.preban)}。最終禁用率 ${rateText(row.finalBan)}。場數 ${row.games ?? "頁上沒有"}。`,
        "該順位表現：頁上沒有。",
        `克制分數：${counters.length ? counters.map((hit) => `${hit.name} ${hit.score}`).join("、") : "頁上沒有"}。`,
        `協同分數：${synergies.length ? synergies.map((hit) => `${hit.name} ${hit.score}`).join("、") : "頁上沒有"}。`,
        row.thin ? "【資料】場數不足，這筆勝率權重下降。" : "",
        speedNote ? `【資料】${speedNote}` : "",
        view?.text || "",
      ].filter(Boolean).join("");
      lines.push(text);
      if (row.protectedBecauseBan) lines.push(`【推論】最終禁用率 ${rateText(row.finalBan)}。缺了${screenName(catalog, row.id)}，${(row.protectedScripts || []).join("、")}會斷，放保護位。`);
      if (row.blocks?.length) lines.push(`【推論】先擋${row.blocks.join("、")}。`);
      if (stage === "mid" && synergies.length) lines.push(`【推論】協同分數拿來補缺口，不改熱門排序。${synergies.map((hit) => `${hit.name} ${hit.score}`).join("、")}。`);
      if (counters.length) lines.push("【推論】名單上有克制分數。對手換陣容就失效。");
    }
    lines.push(`前瞻：我選${screenName(catalog, pick.id)}之後，對手最好的回應是補我這格蓋不住的功能。下一手再補。`);
    if (slowNotes.length) lines.push(`【資料】${slowNotes.join("、")}，低於${fastest ? fastest.hero.nameZh : "場上開場"}中位 ${bar}。活不過已上場的開場，不進第 1、2 手。`);
    if (protectedChoice?.rejected && !protectedChoice.pick) lines.push(`【推論】${screenName(catalog, protectedChoice.rejected.id)}最終禁用率 ${rateText(protectedChoice.rejected.finalBan)}，但拿掉之後劇本還有別人接，不放保護位。`);
    if (!shown.some((row) => typeof fileSpeedOf(roster, row.id) === "number") && !slowNotes.length) lines.push("【資料】沒有匯入速度，這一手不比較速度。");
  }
  if (pick || includesProtected) {
    lines.push("【觸發改選】");
    lines.push("若下一手對方露出更快的開場，或場上多了資料卡沒有的機制，這一手重算，不沿用現在的估計。");
  }
  lines.push("【信心度與需要補充】");
  for (const line of withoutPairScores(supplementLines(catalog, roster, state, foes.some((hero) => skillUnverified(hero)), foes, ids))) {
    lines.push(line);
  }
  if (foes.length) {
    for (const line of withoutPairScores(lineupLines(catalog, enemyPicks, state?.rule, roster))) {
      if (line.startsWith("目前對手")) continue;
      if (line === ruleLine) continue;
      lines.push(line);
    }
  }
  if (roster?.unknown?.length) lines.push(`這些英文名對不上，請告訴我是誰：${roster.unknown.join("、")}。`);
  lines.push(fifth
    ? "第 5 選不用選用率。沒有寫進技能頁的機制不推。"
    : "上面的機率是估計。排名用名單上的勝率與選用率。沒有寫進資料卡或專武的機制不推。");
  const face = conclusion.slice(0, 5).join("");
  const why = fifth
    ? (pick?.answers?.[0] || "不確定。")
    : !list.length
      ? "沒有收到候選名單。"
      : pick
        ? `勝率排名 ${rankLabel(list, "win", pick.id)}，選用率排名 ${rankLabel(list, "pick", pick.id)}。`
        : (slowNotes.length ? "活不過已上場的開場，這一手不推。" : "沒有落在前 50% 的人。");
  const visible = state?.mode === "quick" ? keepQuick(lines) : lines;
  return { lines: visible, ids, face, why, invalidCarry: fifth?.invalidCarry || null, tie: Boolean(fifth?.tie) };
}

const OPPONENT_RULE = "對手的技能、專武、神器按頁上最大強化判斷，神器取使用率最高的一種。沒有使用率或沒有效果文字的不編。陣行沒有使用率就不編。我方用 JSON 的實際練度。";

export function guidedDraft(catalog, roster, state = {}, options = {}) {
  const basis = sourceBasis(catalog);
  if (!basis.ok) return invalid(catalog, "資料還沒齊", basis.problems.slice(0, 4).join("；"));
  if (!roster?.heroes?.length) return invalid(catalog, GEAR_ASK, GEAR_ASK);
  const readLine = rosterReadLine(roster);
  if (!state.rule || (state.userFirst !== true && state.userFirst !== false)) {
    return {
      ok: true,
      phase: "ask",
      firstPick: null,
      action: { kind: "ask", title: readLine, detail: readLine, ids: [] },
      reason: { summary: readLine, lines: [readLine] },
      rate: null,
      version: basis.version,
      basis,
    };
  }
  const userFirst = state.userFirst === true;
  const userPicks = (state.userPicks || []).filter(Boolean);
  const enemyPicks = (state.enemyPicks || []).filter(Boolean);
  const prebans = (state.prebans || []).filter(Boolean);
  const enemyPre = (state.enemyPrebans || []).filter(Boolean);
  const who = userFirst ? "我方先手" : "對方先手";
  const geared = gearedCards(catalog, roster);
  const each = Math.min(prebanEach(options), geared.length);
  const prebanRule = `冠軍以上各 2 隻，冠軍以下各 1 隻。這場各 ${prebanEach(options)} 名。雙方都不能選被禁的角色。同時禁。發生在先後手決定之後、選角之前。當時只看得到規則和先後手，看不到對方預禁。`;
  if (!geared.length) {
    const line = "沒有有配裝的角色可預禁，也不能進選角。";
    return advicePacket(catalog, basis, state, { board: [who, line] }, { phase: "preban", kind: "ask", title: line, ids: [] });
  }
  if (!state.prebansDone || prebans.length < each) {
    const picked = ourPrebanPick(catalog, roster, each - prebans.length, prebans);
    const names = picked.map((hero) => hero.nameZh).filter(Boolean);
    const counts = picked.map((hero) => {
      const count = hero.rtaPresence?.prebans;
      return typeof count === "number" ? `${hero.nameZh}的本季預禁數是 ${count}。` : `${hero.nameZh}沒有預禁數，不另編排名。`;
    });
    return advicePacket(catalog, basis, state, {
      board: [
        who,
        ruleImpact(state),
        prebanRule,
        `先給我方預禁。${names.join("、")}。依 e7rtabot 事先禁用率，從有配裝的角色裡挑。點上面那句就採用。接著再點對方預禁。`,
        ...counts,
      ],
    }, {
      phase: "preban",
      kind: "preban",
      title: `我方預禁 ${names.join("、")}`,
      detail: "點這句採用這組預禁。",
      ids: picked.map((hero) => hero.id),
    });
  }
  if (!state.enemyPrebansDone && enemyPre.length < each) {
    const left = each - enemyPre.length;
    const ours = prebans.map((id) => screenName(catalog, id)).filter(Boolean).join("、");
    return advicePacket(catalog, basis, state, {
      board: [
        who,
        `我方預禁：${ours}。`,
        `請點上面那句，選對方預禁的 ${left} 名。選完 ${each} 名才進選角。`,
      ],
    }, {
      phase: "preban",
      kind: "enemy-preban",
      title: left === each ? `告訴我對方預禁的 ${each} 名` : `對方預禁還差 ${left} 名`,
      detail: "點這句選對方預禁。",
      ids: [],
    });
  }
  const seat = draftSeat(userPicks.length, enemyPicks.length, userFirst);
  const blocked = [...userPicks, ...enemyPicks, ...prebans, ...enemyPre];
  const newest = enemyPicks.length && (!seat || seat.side === "user" || seat.left < seat.count)
    ? catalogHero(catalog, enemyPicks[enemyPicks.length - 1])
    : null;
  const board = [
    staleNotice(newest ? [newest] : []),
    progressText(userFirst, userPicks, enemyPicks),
    ruleImpact(state),
    "第 3 選是保護位核心，雙方都不能 BAN。",
    OPPONENT_RULE,
    who,
    FIRST_RULE,
    roster?.unknown?.length ? `這些英文名對不上，請告訴我是誰：${roster.unknown.join("、")}。` : "",
    mentionedHeroIds(catalog, roster, state?.exclusiveNote).some((id) => spokenGear(catalog, roster, id, state?.exclusiveNote).ee === true)
      ? `你說${mentionedHeroIds(catalog, roster, state?.exclusiveNote).filter((id) => spokenGear(catalog, roster, id, state?.exclusiveNote).ee === true).map((id) => screenName(catalog, id)).filter(Boolean).join("、")}有專武，以你說的為準。`
      : "",
  ];
  if (!seat && userPicks.length >= 5 && enemyPicks.length >= 5) {
    const foes = enemyPicks.map((id) => catalogHero(catalog, id)).filter(Boolean);
    const suggested = banLines(catalog, roster, userPicks, enemyPicks);
    const banRows = banOrder(catalog, enemyPicks).slice(0, 3);
    const firstBan = banRows[0];
    return advicePacket(catalog, basis, state, {
      board: [staleNotice(foes), ...board.slice(1)],
      read: lineupLines(catalog, enemyPicks, state.rule, roster),
      ban: suggested,
    }, {
      phase: "postban",
      kind: "ban",
      title: firstBan ? `最後禁 ${firstBan.hero.nameZh}` : "沒有可禁的人",
      detail: suggested[0] || "",
      id: firstBan?.id || "",
      ids: banRows.map((row) => row.id),
    });
  }
  if (!seat) return invalid(catalog, "人數對不上選角順序", FIRST_RULE);
  const ranked = compositionRank(catalog, roster, userPicks, enemyPicks, blocked, options.memory);
  const foes = enemyPicks.map((id) => draftHero(catalog, id) || catalogHero(catalog, id)).filter(Boolean);
  if (seat.side === "enemy") {
    const report = buildHandReport({
      catalog, roster, state, userFirst, userPicks, enemyPicks, foes, ranked, seat, enemyTurn: true,
    });
    if (usedDefaultGear(catalog, roster, report.ids, state) && !report.lines.some((line) => line.includes("信心度降一級"))) {
      report.lines.push("建議靠未確認的神器或專武，信心度降一級。");
    }
    return advicePacket(catalog, basis, state, { hand: report.lines }, {
      phase: "pick",
      kind: "report",
      title: seat.left === seat.count ? `告訴我對方這手的 ${seat.count} 名` : `對方這手還有 ${seat.left} 名`,
      detail: "點對方的格子。",
      ids: report.ids,
      need: seat.left,
      report: report.lines.join("\n"),
    });
  }
  const forecastBase = foes.length ? forecastEnemy(foes) : null;
  const chain = openerChain(catalog, roster, foes, forecastBase);
  const pickLimit = Math.min(Math.max(seat.left || 1, 1), 3);
  let plans = foes.length
    ? buildPlans(catalog, ranked, userPicks, foes, options.memory, pickLimit)
    : null;
  if (plans && chain?.hold) {
    plans = plans.map((plan) => ({ ...plan, ids: plan.ids.filter((id) => !chain.hold(id)) }));
    if (!plans.some((plan) => plan.ids.length)) {
      const rest = ranked.map((row) => row.id).filter((id) => !chain.hold(id)).slice(0, pickLimit);
      if (rest.length) plans = [{ label: "先動", ids: rest, reason: "" }, ...plans];
    }
  }
  if (seat.side === "user") {
    const report = buildHandReport({
      catalog, roster, state, userFirst, userPicks, enemyPicks, foes, ranked, seat,
    });
    if (usedDefaultGear(catalog, roster, report.ids, state) && !report.lines.some((line) => line.includes("信心度降一級"))) {
      report.lines.push("建議靠未確認的神器或專武，信心度降一級。");
    }
    const names = report.ids.map((id) => screenName(catalog, id)).filter(Boolean);
    return advicePacket(catalog, basis, state, { hand: report.lines }, {
      phase: "pick",
      kind: "pick",
      title: report.invalidCarry
        ? "建議無效"
        : report.tie
          ? `這一手選 ${seat.left} 名。不確定。${names.join("、")}改的戰局一樣多`
          : names.length
            ? `這一手選 ${seat.left} 名。推薦 ${names.join("、")}`
            : (ranked.length ? `這一手選 ${seat.left} 名。` : "帳號裡沒有有配裝的角色可選。"),
      detail: FIRST_RULE,
      ids: report.ids,
      plans,
      forecast: report.face,
      forecastReason: report.why,
      report: report.lines.join("\n"),
      need: seat.left,
    });
  }
  return invalid(catalog, "人數對不上選角順序", FIRST_RULE);
}

function skillHasListedHit(skill) {
  return (skill?.rate || 0) > 0 && (skill?.pow || 0) > 0;
}

function skillHasNumberedEffect(skill) {
  return [...(skill?.effects || []), ...(skill?.soulburnEffects || [])].some((effect) => effect && effect.simulated !== false && effect.kind !== "unparsed" && effectHasNumber(effect));
}

function storedHp(catalog, roster, id, side) {
  const def = fightRecord(catalog, id);
  if (side === "user") {
    const own = (roster?.heroes || []).find((hero) => hero.id === id);
    if (typeof own?.hp === "number") return own.hp;
  }
  const hp = def?.reference?.median?.hp ?? def?.base?.hp;
  return typeof hp === "number" ? hp : null;
}

function pageChunks(hero) {
  return (sdHero(hero?.code)?.技能 || [])
    .flatMap((skill) => skill.效果 || [])
    .flatMap((text) => String(text).split("。"))
    .map((text) => text.trim())
    .filter(Boolean);
}

function heroHasDamage(hero) {
  return pageChunks(hero).some((chunk) => /傷害|貫穿/.test(chunk));
}

function threatOf(hero) {
  const chunks = pageChunks(hero);
  if (!chunks.length) return { known: false, rank: -1, quote: "" };
  const find = (pattern) => chunks.find((chunk) => pattern.test(chunk)) || "";
  if (find(/技能冷卻時間增加到最多/)) return { known: true, rank: 5, quote: find(/技能冷卻時間增加到最多/) };
  if (find(/戰鬥開始時/)) return { known: true, rank: 4, quote: find(/戰鬥開始時/) };
  if (find(/解除[^。]{0,16}弱化/)) return { known: true, rank: 3, quote: find(/解除[^。]{0,16}弱化/) };
  if (find(/全體敵人|攻擊全體/)) return { known: true, rank: 2, quote: find(/全體敵人|攻擊全體/) };
  if (find(/攻擊力增加|傷害|貫穿/)) return { known: true, rank: 1, quote: find(/攻擊力增加|傷害|貫穿/) };
  return { known: true, rank: 0, quote: chunks[0] };
}

function enableLinks(heroes) {
  const links = [];
  for (const source of heroes) {
    for (const chunk of pageChunks(source)) {
      const selfOnly = /使自己/.test(chunk) && !/我軍|隊友/.test(chunk);
      const others = heroes.filter((hero) => hero.id !== source.id);
      if (!selfOnly && /防禦力減少/.test(chunk)) {
        const targets = others.filter((hero) => heroHasDamage(hero));
        if (targets.length) links.push({ source, targets, quote: chunk, what: "防禦力減少接到他們的傷害" });
      }
      if (!selfOnly && /攻擊力增加/.test(chunk) && /我軍|隊友/.test(chunk)) {
        const targets = others.filter((hero) => heroHasDamage(hero));
        if (targets.length) links.push({ source, targets, quote: chunk, what: "攻擊力增加接到他們的傷害" });
      }
      if (/夾攻/.test(chunk)) links.push({ source, targets: others, quote: chunk, what: "叫夾攻" });
      if (/解除[^。]{0,16}弱化/.test(chunk) && /我軍|隊友/.test(chunk) && !/解除自己/.test(chunk)) {
        if (others.length) links.push({ source, targets: others, quote: chunk, what: "解場讓他們的技能繼續成立" });
      }
      if (/有人使用靈魂燃燒/.test(chunk)) {
        const burners = others.filter((hero) => pageChunks(hero).some((row) => /靈魂燃燒/.test(row) && !/有人使用靈魂燃燒/.test(row)));
        if (!burners.length) links.push({ source: null, beneficiary: source, targets: [], quote: chunk, what: "燒魂啟動被動", uncertain: true });
        for (const burner of burners) links.push({ source: burner, targets: [source], quote: chunk, what: "燒魂啟動被動" });
      }
    }
  }
  return links;
}

function enabledNames(hero, links) {
  const names = [];
  for (const link of links) {
    if (link.source?.id !== hero.id) continue;
    for (const target of link.targets) {
      if (!names.includes(target.nameZh)) names.push(target.nameZh);
    }
  }
  return names;
}

function linkQuote(hero, links) {
  const link = links.find((row) => row.source?.id === hero.id && row.quote);
  return link?.quote || "";
}

function synergyRead(heroes, links) {
  const notes = [];
  for (let left = 0; left < heroes.length; left += 1) {
    for (let right = left + 1; right < heroes.length; right += 1) {
      const score = listedSynergy(heroes[left].code, heroes[right].code);
      if (typeof score !== "number") continue;
      const link = links.find((row) => row.source && (
        (row.source.id === heroes[left].id && row.targets.some((target) => target.id === heroes[right].id))
        || (row.source.id === heroes[right].id && row.targets.some((target) => target.id === heroes[left].id))
      ));
      notes.push(link
        ? `${heroes[left].nameZh}的協同頁列了${heroes[right].nameZh}，分數 ${score}。連攜是${link.what}：${link.quote}。`
        : `${heroes[left].nameZh}的協同頁列了${heroes[right].nameZh}，分數 ${score}。技能頁看不出這個分數在做什麼，不確定。`);
    }
  }
  return notes;
}

function killOrderLines(allies, enemies) {
  const lines = [];
  const allyNames = allies.map((hero) => hero.nameZh).filter(Boolean);
  const enemyNames = enemies.map((hero) => hero.nameZh).filter(Boolean);
  lines.push(`【資料】雙方還在場上。我方：${allyNames.join("、") || "沒有"}。對方：${enemyNames.join("、") || "沒有"}。`);
  for (const hero of [...allies, ...enemies]) {
    const chunks = pageChunks(hero);
    if (!chunks.length) {
      lines.push(`【資料】${hero.nameZh}沒有技能頁，這名不確定。`);
      continue;
    }
    const matched = chunks.filter((chunk) => /戰鬥開始|冷卻時間增加到最多|防禦力減少|攻擊力增加|解除[^。]{0,12}弱化|夾攻|靈魂燃燒|全體敵人|攻擊全體|隱身|資源/.test(chunk));
    const rank = (chunk) => {
      if (/冷卻時間增加到最多/.test(chunk)) return 0;
      if (/隱身|資源/.test(chunk)) return 1;
      return 2;
    };
    const shown = matched.slice().sort((left, right) => rank(left) - rank(right)).slice(0, 3);
    if (shown.length) lines.push(`【資料】${hero.nameZh}：${shown.join("。")}。`);
  }
  const links = enableLinks(enemies);
  const synergy = synergyRead(enemies, links);
  lines.push(synergy.length
    ? `【資料】協同：${synergy.join("")}`
    : "【資料】對方這幾名的協同頁沒有互相列為對象，不另編分數。");
  const chainBits = [];
  for (const hero of enemies) {
    const names = enabledNames(hero, links);
    const quote = linkQuote(hero, links);
    if (names.length && quote) chainBits.push(`${hero.nameZh}的「${quote}」讓${names.join("、")}的輸出或技能成立。`);
  }
  const uncertain = links.filter((link) => link.uncertain).map((link) => `${link.beneficiary?.nameZh || "這名"}的技能頁寫著「${link.quote}」，場上沒有寫出是誰在燒魂，源頭不確定。`);
  lines.push(chainBits.length
    ? `【資料】連攜：${chainBits.join("")}`
    : "【資料】連攜不確定。技能頁看不出誰讓誰的開場、大招或輸出成立，不編。");
  for (const row of uncertain) lines.push(`【資料】${row}`);
  const allyLinks = enableLinks(allies);
  const allyChains = allies.flatMap((hero) => {
    const names = enabledNames(hero, allyLinks);
    const quote = linkQuote(hero, allyLinks);
    return names.length && quote ? [`${hero.nameZh}的「${quote}」讓${names.join("、")}成立。`] : [];
  });
  lines.push(allyChains.length
    ? `【資料】我方連攜：${allyChains.join("")}`
    : "【資料】我方連攜不確定。技能頁看不出誰讓誰成立，不編。");
  const ranked = enemies
    .map((hero, index) => ({ hero, index, threat: threatOf(hero), helps: enabledNames(hero, links).length }))
    .sort((left, right) => right.helps - left.helps || right.threat.rank - left.threat.rank || left.index - right.index);
  const names = ranked.map((row) => row.hero.nameZh);
  lines.push(`【推論】擊殺順序：${names.join("、")}。`);
  ranked.forEach((row, index) => {
    const next = ranked[index + 1];
    const helped = enabledNames(row.hero, links);
    const quote = linkQuote(row.hero, links) || row.threat.quote;
    const step = index === 0 ? "先打" : (next ? "再打" : "最後打");
    const because = [];
    const helpers = [...new Set(links.filter((link) => link.source && link.targets.some((target) => target.id === row.hero.id)).map((link) => link.source.nameZh))];
    if (!row.threat.known) because.push(`${row.hero.nameZh}沒有技能頁，不確定。`);
    else if (helped.length && quote) because.push(`${row.hero.nameZh}讓${helped.join("、")}的輸出或技能成立。技能頁寫著：${quote}。`);
    else if (helpers.length && quote) because.push(`${helpers.join("、")}讓${row.hero.nameZh}的輸出接得上，但${row.hero.nameZh}自己沒有讓別人的開場或輸出成立。技能頁寫著：${quote}。`);
    else if (quote) because.push(`技能頁看不出誰讓${row.hero.nameZh}的開場或大招成立，不確定有沒有連攜。技能頁寫著：${quote}。`);
    else because.push(`${row.hero.nameZh}的技能頁沒有寫出開場、解場或輸出，不確定。`);
    if (next) {
      const nextHelpsThis = links.some((link) => link.source?.id === next.hero.id && link.targets.some((target) => target.id === row.hero.id));
      if (helped.includes(next.hero.nameZh) && !nextHelpsThis) because.push(`比${next.hero.nameZh}優先，因為先打這個源頭，${next.hero.nameZh}的傷害或技能才接不上。`);
      else if (row.threat.rank > next.threat.rank && row.threat.quote) because.push(`比${next.hero.nameZh}優先，因為${row.hero.nameZh}的技能頁有「${row.threat.quote}」，${next.hero.nameZh}沒有同一種開場。`);
      else because.push(`比${next.hero.nameZh}優先。${next.hero.nameZh}沒有讓${row.hero.nameZh}的開場或輸出成立。`);
    }
    lines.push(`${step}${row.hero.nameZh}。${because.join("")}`);
  });
  return { lines, first: ranked[0]?.hero?.nameZh || "" };
}

function battleTurnLines(catalog, roster, draft, byId, order) {
  const userFight = draft.userFight || [];
  const enemyFight = draft.enemyFight || [];
  const rows = [
    ...userFight.map((id) => ({ id, side: "user", hero: byId[id] })),
    ...enemyFight.map((id) => ({ id, side: "enemy", hero: byId[id] })),
  ];
  const speedOf = (row) => (row.side === "user" ? fileSpeedOf(roster, row.id) : medianOf(row.hero));
  const ranked = rows
    .map((row) => ({ ...row, speed: speedOf(row) }))
    .sort((left, right) => (right.speed ?? -1) - (left.speed ?? -1) || (left.hero?.nameZh || "").localeCompare(right.hero?.nameZh || "", "zh"));
  const wave = ranked.slice(0, 3).map((row) => {
    const speed = typeof row.speed === "number" ? row.speed : "不確定";
    if (row.side === "user" && typeof row.speed !== "number") return `${row.hero?.nameZh || "這名"}沒有匯入速度`;
    const source = row.side === "user" ? "匯入速度" : "中位速度";
    return `${row.hero?.nameZh || "這名"}${source} ${speed}`;
  });
  const enemySpeeds = enemyFight
    .map((id) => ({ hero: byId[id], speed: medianOf(byId[id]) }))
    .filter((row) => row.hero && typeof row.speed === "number");
  const fastest = enemySpeeds.sort((left, right) => right.speed - left.speed)[0];
  const kill = killOrderLines(userFight.map((id) => byId[id]).filter(Boolean), enemyFight.map((id) => byId[id]).filter(Boolean));
  const lines = [
    "【資料】只推前 2～3 回合。沒有寫進行動條的拉條不編。先看雙方技能頁的連攜，再寫擊殺順序。",
    ...kill.lines,
    `【資料】前 3 個行動：${wave.join("、") || "速度不確定"}。第 4 動之後不編。`,
  ];
  if (order?.combo) lines.push(`【資料】${order.combo}`);
  for (const id of enemyFight) {
    const hero = byId[id];
    const opening = openingEffectLines(hero);
    if (opening.length) lines.push(`【資料】${hero.nameZh}：${opening.join("")}`);
    const ee = sdHero(hero?.code)?.專武;
    if (ee && !ee["頁上沒有"]) {
      const text = (ee.效果 || []).map((row) => row.文字).filter(Boolean).join("");
      if (text) lines.push(`【資料】${hero.nameZh}專武：${text}`);
    } else {
      lines.push(`【資料】${hero.nameZh}頁上沒有專武效果，專武不推。`);
    }
  }
  const costs = rows.flatMap((row) => {
    const cost = burnCostOf(row.hero);
    return cost ? [`${row.hero.nameZh}燒魂消耗 ${cost}`] : [];
  });
  lines.push(costs.length
    ? `【資料】${costs.join("、")}。開場魂數沒有寫在這一盤，不編。有魂才燒。`
    : "【資料】這幾名沒有寫燒魂消耗。開場魂數不編。");
  const ours = userFight.map((id) => fileSpeedOf(roster, id)).filter((speed) => typeof speed === "number");
  const ourBest = ours.length ? Math.max(...ours) : null;
  const enemyBest = fastest?.speed ?? null;
  const branches = ["若魂夠，而且技能頁寫了可計算的燒魂效果，則燒，用來擊殺、打斷或保命。沒寫效果的不燒。"];
  if (ourBest != null && enemyBest != null && enemyBest > ourBest) branches.push("若對方開場比我方快，則先保我方輸出，不在第一回合硬換血。");
  else branches.push("若我方開場不比對方慢，則先打對方開場節點，打斷協同鏈。");
  const stealth = enemyFight.some((id) => /隱身/.test(pageChunks(byId[id]).join("。")));
  const ready = enemyFight.map((id) => byId[id]).find((hero) => hero && /技能冷卻時間增加到最多/.test(pageChunks(hero).join("。")));
  if (branches.length < 3 && stealth) branches.push("若看到技能頁寫的開場隱身，則改用範圍，不單點追。");
  else if (branches.length < 3 && ready) branches.push(`若${ready.nameZh}開場冷卻已滿，則接著打${ready.nameZh}。`);
  for (const branch of branches.slice(0, 3)) lines.push(branch);
  if (order?.ult) lines.push(`【資料】開大的成立條件：要能擊殺、打斷或保命。這一動${order.ult}`);
  const knownSpeeds = userFight.flatMap((id) => {
    const speed = fileSpeedOf(roster, id);
    return typeof speed === "number" ? [`${screenName(catalog, id) || "我方"}匯入速度 ${speed}`] : [];
  });
  lines.push(knownSpeeds.length
    ? `【資料】${knownSpeeds.join("、")}。對照公開速度分布，不拿中位數當成我的速度。`
    : "【資料】沒有匯入速度，這一手不比較速度。");
  const burnRule = "";
  const soulBooks = userFight.flatMap((id) => {
    const view = gearView(catalog, roster, ownHero(roster, id), draft);
    if (!view?.artifactEnglish || !/book|tagehel/i.test(view.artifactEnglish)) return [];
    return [`${screenName(catalog, id) || "我方"}的神器是${artifactZh(catalog, view.artifactEnglish) || "魂書"}（${view.text.includes("已確認") ? "已確認" : "預設，未確認"}）`];
  });
  lines.push(soulBooks.length
    ? `【資料】${burnRule}${soulBooks.join("、")}。有魂才燒，沒有就不燒。`
    : `【資料】${burnRule}我方這幾名沒有可當成魂書的神器，不假設我方帶魂書。有魂才燒，沒有就不燒。`);
  const chance = survivalChance(catalog, roster, userFight, enemyFight, draft.userFirst !== false);
  if (chance) lines.push(`【估計】照這樣打，對方大招打下來後，我方還活著的機會是 ${chancePct(chance.chance)}，整組剩下的生命是 ${chancePct(chance.hp)}。`);
  return lines;
}

export function battleBrief(catalog, roster, draft) {
  const basis = sourceBasis(catalog);
  if (!basis.ok) return invalid(catalog, "資料還沒齊", basis.problems.slice(0, 4).join("；"));
  const userFight = draft?.userFight || [];
  const enemyFight = draft?.enemyFight || [];
  if (userFight.length !== 4 || enemyFight.length !== 4) {
    return invalid(catalog, "選滿並禁完才有戰況", "兩邊各留下 4 名之後，才寫誰先打誰。");
  }
  const byId = {};
  const missing = [];
  for (const id of [...userFight, ...enemyFight]) {
    const record = fightRecord(catalog, id);
    if (!record) missing.push(id);
    else byId[id] = record;
  }
  if (missing.length) {
    const names = missing.map((id) => screenName(catalog, id) || "這名").join("、");
    return invalid(catalog, "這份戰況不編沒有倍率的人", `${names}沒有技能倍率，不另編傷害。`);
  }
  const order = ourOrder(catalog, roster, userFight, enemyFight);
  const title = order?.title || "我方照下面做";
  const unverified = enemyFight.some((id) => skillUnverified(byId[id]));
  const foes = enemyFight.map((id) => byId[id]).filter(Boolean);
  const speeds = userFight.map((id) => fileSpeedOf(roster, id));
  const lines = [
    "【局面確認】",
    staleNotice(foes),
    `${draft.userFirst === false ? "對方先手" : "我方先手"}。戰鬥中，雙方各留下 4 名。只推前 2～3 回合。`,
    ruleImpact(draft),
    RULE_TEXT[draft.rule] || "",
    "第 3 選是保護位核心，這一場已經不能 BAN。",
    "【戰鬥推演】",
    ...battleTurnLines(catalog, roster, draft, byId, order),
  ];
  const gear = foes.flatMap((hero) => gearBranchLines(catalog, hero)).filter(Boolean);
  if (gear.length) lines.push("【配裝與專武分支】", ...gear);
  lines.push(
    "【信心度與需要補充】",
    confidenceLine(unverified, speeds.some((speed) => typeof speed !== "number"), foes.some((hero) => !e7Record(hero.code)?.有頁), usedDefaultGear(catalog, roster, userFight, draft)),
    ...supplementLines(catalog, roster, draft, unverified, foes, userFight),
  );
  const kept = (draft?.mode === "quick" ? keepQuick(lines) : lines).map((row) => String(row || "").trim()).filter(Boolean);
  const summary = kept.join("\n");
  return {
    ok: true,
    phase: "battle",
    firstPick: draft.userFirst === true,
    action: { kind: "brief", title, detail: order?.ult || "", report: summary },
    reason: { summary, lines: kept },
    rate: null,
    version: basis.version,
    basis,
    draft: { userFight, enemyFight },
  };
}

export function draftPlans(catalog, roster, options = {}) {
  const scored = sandboxRank(catalog, roster, [], [], true, options.trials || 1);
  const ids = scored.map((row) => row.id);
  const picks = ids.slice(0, 5);
  const alt = ids.length > 5 ? ids.slice(1, 6) : picks;
  const make = (side, id, label, pickIds) => ({
    id,
    side,
    label,
    picks: pickIds,
    prebans: prebanIds(catalog, new Set(pickIds), 2),
    why: SANDBOX_WHY,
  });
  const ready = (plan) => plan.prebans.length > 0 && plan.picks.length > 0;
  return {
    first: [make("first", "first-sandbox", "先手", picks), make("first", "first-sandbox-next", "先手另一套", alt)].filter(ready),
    second: [make("second", "second-sandbox", "後手", picks), make("second", "second-sandbox-next", "後手另一套", alt)].filter(ready),
  };
}

function planDraft(catalog, plan, userFirst, prebansEach) {
  const model = catalog.heroes || [];
  const modelIds = new Set(model.map((hero) => hero.id));
  if (plan.picks.some((id) => !modelIds.has(id)) || plan.prebans.some((id) => !modelIds.has(id))) return null;
  const userPre = plan.prebans.slice(0, prebansEach);
  const banned = new Set(userPre);
  const userPicks = plan.picks.slice(0, 5);
  const enemyPool = [...model]
    .filter((hero) => !banned.has(hero.id) && !userPicks.includes(hero.id))
    .sort((left, right) => gamesOf(presenceOf(catalog, right.id)) - gamesOf(presenceOf(catalog, left.id)));
  const enemyPre = enemyPool.slice(0, prebansEach).map((hero) => hero.id);
  enemyPre.forEach((id) => banned.add(id));
  const enemyPicks = enemyPool.filter((hero) => !banned.has(hero.id)).slice(0, 5).map((hero) => hero.id);
  if (userPicks.length < 5 || enemyPicks.length < 5) return null;
  const score = (id) => presenceOf(catalog, id)?.prebans || 0;
  const highest = (ids) => [...ids].sort((left, right) => score(right) - score(left))[0];
  const userBan = highest(enemyPicks.filter((_, index) => index !== 2));
  const enemyBan = highest(userPicks.filter((_, index) => index !== 2));
  return {
    picked: { user: userPicks, enemy: enemyPicks },
    userBan,
    enemyBan,
    userFight: userPicks.filter((id) => id !== enemyBan),
    enemyFight: enemyPicks.filter((id) => id !== userBan),
    userFirst,
    userPre,
    enemyPre,
  };
}

function ratePlan(catalog, roster, draft, options) {
  if (!draft || draft.userFight.length !== 4 || draft.enemyFight.length !== 4) return null;
  const skill = { id: "s3", order: ["S3", "S2", "S1"], burn: false };
  const trials = options.trials || 4;
  let wins = 0;
  for (let trial = 0; trial < trials; trial += 1) {
    const fight = fightFromRoster(draft, roster, catalog, skill, options.assumeMaxEnhance ? "max" : "base", mulberry32(trial + 1));
    if (fight.winner === "user") wins += 1;
  }
  return wins / trials;
}

function screenRecord(catalog, id) {
  return (catalog.seasonHeroes || []).find((hero) => hero.id === id)
    || (catalog.database || []).find((hero) => hero.id === id)
    || (catalog.heroes || []).find((hero) => hero.id === id)
    || null;
}

function screenName(catalog, id) {
  return screenRecord(catalog, id)?.nameZh || "";
}


export function describePlan(plan) {
  const order = plan.order.map((slot) => ({ S1: "1 技能", S2: "2 技能", S3: "3 技能" }[slot])).join(" → ");
  return {
    order,
    burn: plan.burn ? "魂夠、而且燒魂句子裡有可計算的效果時才燒" : "這條線不燒魂",
  };
}

export { effectText, PIECES, SET_ZH };
