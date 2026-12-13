'use strict';

/**
 * Group Fribbels Epic Seven gear by substat TYPE overlap.
 * Same set + same slot only. Flat and percent stay distinct.
 * +15 pieces are grouped; lower enhance is listed apart.
 * Equipped and bag pieces are compared together. Locked is only a flag.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.GearGroup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const STAT_ORDER = [
    'Attack',
    'AttackPercent',
    'Health',
    'HealthPercent',
    'Defense',
    'DefensePercent',
    'Speed',
    'CriticalHitChancePercent',
    'CriticalHitDamagePercent',
    'EffectivenessPercent',
    'EffectResistancePercent',
  ];

  const STAT_LABELS = {
    Attack: '攻擊力',
    AttackPercent: '攻擊力%',
    Health: '生命力',
    HealthPercent: '生命力%',
    Defense: '防禦力',
    DefensePercent: '防禦力%',
    Speed: '速度',
    CriticalHitChancePercent: '暴擊率',
    CriticalHitDamagePercent: '暴擊傷害',
    EffectivenessPercent: '效果命中',
    EffectResistancePercent: '效果抗性',
  };

  const SET_ORDER = [
    'Speed',
    'Attack',
    'Health',
    'Defense',
    'Critical',
    'Hit',
    'Destruction',
    'Lifesteal',
    'Counter',
    'Resist',
    'Unity',
    'Immunity',
    'Rage',
    'Penetration',
    'Injury',
    'Protection',
  ];

  const SET_LABELS = {
    Speed: '速度',
    Attack: '攻擊',
    Health: '生命',
    Defense: '防禦',
    Critical: '暴擊',
    Hit: '命中',
    Destruction: '破滅',
    Lifesteal: '吸血',
    Counter: '反擊',
    Resist: '抵抗',
    Unity: '協力',
    Immunity: '免疫',
    Rage: '憤怒',
    Penetration: '穿透',
    Injury: '創傷',
    Protection: '保護',
  };

  const SLOT_ORDER = ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];

  const SLOT_LABELS = {
    Weapon: '武器',
    Helmet: '頭盔',
    Armor: '鎧甲',
    Necklace: '項鍊',
    Ring: '戒指',
    Boots: '鞋子',
  };

  const OVERSIZE_NOTE = '組太大，可改 N＝3 或指定必須同時有';
  const OVERSIZE_LIMIT = 30;
  const LOCATION_HERO = '角色身上';
  const LOCATION_BAG = '包包';

  const STAT_ALIAS_PAIRS = [
    ['atk', 'Attack'],
    ['att', 'Attack'],
    ['attack', 'Attack'],
    ['attackflat', 'Attack'],
    ['flatatk', 'Attack'],
    ['flatattack', 'Attack'],
    ['攻擊', 'Attack'],
    ['攻擊力', 'Attack'],
    ['atkpercent', 'AttackPercent'],
    ['attpercent', 'AttackPercent'],
    ['attackpercent', 'AttackPercent'],
    ['atkp', 'AttackPercent'],
    ['atkpct', 'AttackPercent'],
    ['攻擊percent', 'AttackPercent'],
    ['攻擊力percent', 'AttackPercent'],
    ['攻擊百分比', 'AttackPercent'],
    ['攻擊力百分比', 'AttackPercent'],
    ['hp', 'Health'],
    ['health', 'Health'],
    ['flathealth', 'Health'],
    ['flathp', 'Health'],
    ['生命', 'Health'],
    ['生命力', 'Health'],
    ['hppercent', 'HealthPercent'],
    ['healthpercent', 'HealthPercent'],
    ['hpp', 'HealthPercent'],
    ['hppct', 'HealthPercent'],
    ['生命percent', 'HealthPercent'],
    ['生命力percent', 'HealthPercent'],
    ['生命百分比', 'HealthPercent'],
    ['生命力百分比', 'HealthPercent'],
    ['def', 'Defense'],
    ['defense', 'Defense'],
    ['defence', 'Defense'],
    ['flatdef', 'Defense'],
    ['flatdefense', 'Defense'],
    ['防禦', 'Defense'],
    ['防禦力', 'Defense'],
    ['防御', 'Defense'],
    ['防御力', 'Defense'],
    ['defpercent', 'DefensePercent'],
    ['defensepercent', 'DefensePercent'],
    ['defencepercent', 'DefensePercent'],
    ['defp', 'DefensePercent'],
    ['defpct', 'DefensePercent'],
    ['防禦percent', 'DefensePercent'],
    ['防禦力percent', 'DefensePercent'],
    ['防禦百分比', 'DefensePercent'],
    ['防禦力百分比', 'DefensePercent'],
    ['防御percent', 'DefensePercent'],
    ['防御力percent', 'DefensePercent'],
    ['spd', 'Speed'],
    ['speed', 'Speed'],
    ['速度', 'Speed'],
    ['cc', 'CriticalHitChancePercent'],
    ['chc', 'CriticalHitChancePercent'],
    ['crit', 'CriticalHitChancePercent'],
    ['cri', 'CriticalHitChancePercent'],
    ['crate', 'CriticalHitChancePercent'],
    ['critchance', 'CriticalHitChancePercent'],
    ['critrate', 'CriticalHitChancePercent'],
    ['criticalchance', 'CriticalHitChancePercent'],
    ['criticalrate', 'CriticalHitChancePercent'],
    ['criticalhitchance', 'CriticalHitChancePercent'],
    ['criticalhitchancepercent', 'CriticalHitChancePercent'],
    ['critpercent', 'CriticalHitChancePercent'],
    ['暴擊', 'CriticalHitChancePercent'],
    ['暴擊率', 'CriticalHitChancePercent'],
    ['暴擊機率', 'CriticalHitChancePercent'],
    ['暴击', 'CriticalHitChancePercent'],
    ['暴击率', 'CriticalHitChancePercent'],
    ['cd', 'CriticalHitDamagePercent'],
    ['chd', 'CriticalHitDamagePercent'],
    ['cdmg', 'CriticalHitDamagePercent'],
    ['critdmg', 'CriticalHitDamagePercent'],
    ['critdamage', 'CriticalHitDamagePercent'],
    ['criticaldamage', 'CriticalHitDamagePercent'],
    ['criticalhitdamage', 'CriticalHitDamagePercent'],
    ['criticalhitdamagepercent', 'CriticalHitDamagePercent'],
    ['暴擊傷害', 'CriticalHitDamagePercent'],
    ['暴擊傷害percent', 'CriticalHitDamagePercent'],
    ['爆傷', 'CriticalHitDamagePercent'],
    ['暴击伤害', 'CriticalHitDamagePercent'],
    ['eff', 'EffectivenessPercent'],
    ['effectiveness', 'EffectivenessPercent'],
    ['effectivenesspercent', 'EffectivenessPercent'],
    ['effecthit', 'EffectivenessPercent'],
    ['hit', 'EffectivenessPercent'],
    ['效果命中', 'EffectivenessPercent'],
    ['命中', 'EffectivenessPercent'],
    ['命中率', 'EffectivenessPercent'],
    ['res', 'EffectResistancePercent'],
    ['resist', 'EffectResistancePercent'],
    ['eres', 'EffectResistancePercent'],
    ['effres', 'EffectResistancePercent'],
    ['effectres', 'EffectResistancePercent'],
    ['effectresistance', 'EffectResistancePercent'],
    ['effectresistancepercent', 'EffectResistancePercent'],
    ['效果抗性', 'EffectResistancePercent'],
    ['效果抵抗', 'EffectResistancePercent'],
    ['抗性', 'EffectResistancePercent'],
    ['抵抗', 'EffectResistancePercent'],
  ];

  const SET_ALIAS_PAIRS = [
    ['speed', 'Speed'],
    ['速度', 'Speed'],
    ['attack', 'Attack'],
    ['atk', 'Attack'],
    ['攻擊', 'Attack'],
    ['health', 'Health'],
    ['hp', 'Health'],
    ['生命', 'Health'],
    ['生命力', 'Health'],
    ['defense', 'Defense'],
    ['defence', 'Defense'],
    ['def', 'Defense'],
    ['防禦', 'Defense'],
    ['防禦力', 'Defense'],
    ['防御', 'Defense'],
    ['critical', 'Critical'],
    ['crit', 'Critical'],
    ['暴擊', 'Critical'],
    ['hit', 'Hit'],
    ['命中', 'Hit'],
    ['destruction', 'Destruction'],
    ['破滅', 'Destruction'],
    ['lifesteal', 'Lifesteal'],
    ['吸血', 'Lifesteal'],
    ['counter', 'Counter'],
    ['反擊', 'Counter'],
    ['resist', 'Resist'],
    ['resistance', 'Resist'],
    ['抵抗', 'Resist'],
    ['unity', 'Unity'],
    ['協力', 'Unity'],
    ['immunity', 'Immunity'],
    ['免疫', 'Immunity'],
    ['rage', 'Rage'],
    ['憤怒', 'Rage'],
    ['penetration', 'Penetration'],
    ['pen', 'Penetration'],
    ['穿透', 'Penetration'],
    ['injury', 'Injury'],
    ['創傷', 'Injury'],
    ['protection', 'Protection'],
    ['保護', 'Protection'],
  ];

  const SLOT_ALIAS_PAIRS = [
    ['weapon', 'Weapon'],
    ['weapons', 'Weapon'],
    ['武器', 'Weapon'],
    ['helmet', 'Helmet'],
    ['helm', 'Helmet'],
    ['hat', 'Helmet'],
    ['頭盔', 'Helmet'],
    ['头盔', 'Helmet'],
    ['帽子', 'Helmet'],
    ['armor', 'Armor'],
    ['armour', 'Armor'],
    ['chest', 'Armor'],
    ['body', 'Armor'],
    ['鎧甲', 'Armor'],
    ['盔甲', 'Armor'],
    ['铠甲', 'Armor'],
    ['衣服', 'Armor'],
    ['necklace', 'Necklace'],
    ['neck', 'Necklace'],
    ['amulet', 'Necklace'],
    ['項鍊', 'Necklace'],
    ['项链', 'Necklace'],
    ['ring', 'Ring'],
    ['戒指', 'Ring'],
    ['boots', 'Boots'],
    ['boot', 'Boots'],
    ['shoes', 'Boots'],
    ['shoe', 'Boots'],
    ['feet', 'Boots'],
    ['鞋子', 'Boots'],
    ['鞋', 'Boots'],
    ['長靴', 'Boots'],
    ['靴子', 'Boots'],
  ];

  const HERO_FIELDS = [
    'hero',
    'equippedBy',
    'equipped',
    'equippedByName',
    'heroName',
    'unit',
    'unitName',
    'equippedHero',
    'equippedUnit',
    'ingameEquipped',
  ];

  const EMPTY_EQUIP = new Set([
    '',
    'none',
    'null',
    'undefined',
    'unequipped',
    'notequipped',
    '未裝備',
    '無',
    '-',
    'n/a',
    'na',
    'false',
  ]);

  function normalizeKey(raw) {
    return String(raw)
      .trim()
      .toLowerCase()
      .replace(/[%％]/g, 'percent')
      .replace(/[\s_\-]/g, '');
  }

  function buildAliasMap(pairs, canonical) {
    const map = Object.create(null);
    if (canonical) {
      for (const name of canonical) {
        map[normalizeKey(name)] = name;
      }
    }
    for (const pair of pairs) {
      map[normalizeKey(pair[0])] = pair[1];
    }
    return map;
  }

  const STAT_ALIASES = buildAliasMap(STAT_ALIAS_PAIRS, STAT_ORDER);
  const SET_ALIASES = buildAliasMap(SET_ALIAS_PAIRS, SET_ORDER);
  const SLOT_ALIASES = buildAliasMap(SLOT_ALIAS_PAIRS, SLOT_ORDER);

  function normalizeStat(raw) {
    if (raw == null) return null;
    const text = String(raw).trim();
    if (!text) return null;
    if (Object.hasOwn(STAT_LABELS, text)) return text;
    return STAT_ALIASES[normalizeKey(text)] || null;
  }

  function normalizeSlot(raw) {
    if (raw == null) return null;
    const text = String(raw).trim();
    if (!text) return null;
    if (Object.hasOwn(SLOT_LABELS, text)) return text;
    return SLOT_ALIASES[normalizeKey(text)] || null;
  }

  function normalizeSet(raw) {
    if (raw == null) return null;
    let text = String(raw).trim();
    if (!text) return null;
    text = text.replace(/\s*套裝\s*$/u, '').replace(/\s*set\s*$/i, '').trim();
    if (!text) return null;
    const key = normalizeKey(text);
    const id = SET_ALIASES[key];
    if (id) {
      return { id: id, label: SET_LABELS[id] + '套裝' };
    }
    return { id: key, label: text };
  }

  function statLabel(type) {
    return STAT_LABELS[type] || String(type || '—');
  }

  function slotLabel(slot) {
    return SLOT_LABELS[slot] || (slot ? String(slot) : '—');
  }

  function parseNumber(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const trimmed = value.trim().replace(/[%％]$/, '');
      if (!trimmed) return null;
      const n = Number(trimmed);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  function formatNumber(value) {
    if (value == null || Number.isNaN(value)) return '—';
    if (Number.isInteger(value)) return String(value);
    return String(Math.round(value * 1000) / 1000);
  }

function looksLikeGear(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Array.isArray(value.substats) || Array.isArray(value.subStats) || Array.isArray(value.substat)) {
    return true;
  }
  const hasMain = value.main != null || value.mainStat != null;
  const hasSet = value.set != null || value.setName != null || value.gearSet != null;
  const hasSlot = value.slot != null || typeof value.gear === 'string' || value.position != null || value.equipmentType != null;
  const hasEnhance = value.enhance != null || value.enhancement != null || value.enhanceLevel != null;
  if (hasMain && (hasSet || hasSlot)) return true;
  if (hasSet && hasSlot) return true;
  // A record with a set or slot plus enhancement is still gear, even if the other fields are missing.
  if ((hasSet || hasSlot) && (hasEnhance || hasMain)) return true;
  return false;
}

  function asHeroName(value) {
    if (value == null || value === false) return { present: false, name: '' };
    if (value === true) return { present: true, name: '' };
    if (typeof value === 'number') {
      if (value === 0) return { present: false, name: '' };
      return { present: true, name: String(value) };
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (EMPTY_EQUIP.has(trimmed.toLowerCase())) return { present: false, name: '' };
      return { present: true, name: trimmed };
    }
    if (typeof value === 'object') {
      const name = value.name ?? value.heroName ?? value.unitName ?? value.nickname ?? '';
      const id = value.id ?? value.heroId ?? '';
      const label = String(name || id || '').trim();
      if (!label) return { present: false, name: '' };
      return { present: true, name: label };
    }
    return { present: false, name: '' };
  }

  function readOwnEquip(raw) {
    let found = false;
    let name = '';
    for (const key of HERO_FIELDS) {
      if (!Object.hasOwn(raw, key)) continue;
      const info = asHeroName(raw[key]);
      if (!info.present) continue;
      found = true;
      if (!name && info.name) name = info.name;
    }
    if (found) return { location: 'hero', heroName: name };
    return { location: 'bag', heroName: '' };
  }

  function readLocation(raw, inherited) {
    const own = readOwnEquip(raw);
    if (inherited && inherited.equipped) {
      return {
        location: 'hero',
        heroName: own.heroName || inherited.heroName || '',
      };
    }
    return own;
  }

  function readLocked(raw) {
    const value = raw.locked ?? raw.isLocked ?? raw.lock ?? false;
    return value === true || value === 'true' || value === 1 || value === '1';
  }

  function readEnhance(raw) {
    const keys = ['enhance', 'enhancement', 'enhanceLevel', 'upgrade', 'upgradeLevel'];
    for (const key of keys) {
      if (raw[key] == null || raw[key] === '') continue;
      const n = parseNumber(raw[key]);
      if (n != null) return n;
    }
    // `level` in Fribbels is item level (for example 85). Use it only when it
    // is in the enhancement range and no enhance field was present.
    if (raw.level != null && raw.level !== '') {
      const n = parseNumber(raw.level);
      if (n != null && n >= 0 && n <= 15) return n;
    }
    return null;
  }

  function readMain(raw) {
    const main = raw.mainStat ?? raw.main ?? raw.mainstat ?? null;
    if (main == null) return null;
    if (typeof main === 'string' || typeof main === 'number') {
      const rawType = String(main);
      const type = normalizeStat(rawType);
      return {
        type: type,
        rawType: rawType,
        value: parseNumber(raw.mainValue ?? raw.mainStatValue),
        label: type ? statLabel(type) : rawType,
      };
    }
    if (typeof main === 'object') {
      const rawType = main.type ?? main.stat ?? main.name ?? '';
      const type = normalizeStat(rawType);
      const value = parseNumber(main.value ?? main.statValue ?? main.total ?? raw.mainValue);
      return {
        type: type,
        rawType: rawType === '' ? '' : String(rawType),
        value: value,
        label: type ? statLabel(type) : (rawType === '' ? '—' : String(rawType)),
      };
    }
    return null;
  }

  function readSubstatEntries(raw) {
    const list = raw.substats ?? raw.subStats ?? raw.substat ?? raw.subs ?? null;
    if (list == null) return [];
    if (Array.isArray(list)) return list;
    if (typeof list === 'object') {
      return Object.entries(list).map(function (entry) {
        const key = entry[0];
        const value = entry[1];
        if (value && typeof value === 'object') {
          return {
            type: value.type ?? value.stat ?? key,
            value: value.value ?? value.statValue ?? value.total,
          };
        }
        return { type: key, value: value };
      });
    }
    return [];
  }

  function readSubEntry(entry) {
    if (entry == null) return null;
    if (typeof entry === 'string' || typeof entry === 'number') {
      const rawType = String(entry);
      return { type: normalizeStat(rawType), rawType: rawType, value: null };
    }
    if (typeof entry !== 'object') return null;
    const rawType = entry.type ?? entry.stat ?? entry.name ?? entry.key ?? '';
    const type = normalizeStat(rawType);
    const value = parseNumber(entry.value ?? entry.statValue ?? entry.total ?? entry.amount);
    return { type: type, rawType: rawType === '' ? '' : String(rawType), value: value };
  }

  function preferValue(prev, next) {
    if (prev == null) return next;
    if (next == null) return prev;
    return Math.max(prev, next);
  }

  function readId(raw) {
    const value = raw.id ?? raw.gearId ?? raw.itemId ?? raw.equipId ?? null;
    if (value == null || value === '') return null;
    return String(value);
  }

  function issuesFor(piece) {
    const issues = [];
    if (!piece.set) issues.push('缺少套裝');
    if (!piece.slot) issues.push('缺少部位');
    if (!piece.substats.length) issues.push('缺少副屬性');
    return issues;
  }

  function normalizePiece(raw, inherited, index) {
    const setInfo = normalizeSet(raw.set ?? raw.setName ?? raw.gearSet ?? raw.setType ?? null);
    let slot = normalizeSlot(raw.slot ?? (typeof raw.gear === 'string' ? raw.gear : null) ?? raw.equipmentType ?? raw.position ?? raw.equip ?? null);
    if (!slot && raw.type != null) slot = normalizeSlot(raw.type);

    const where = readLocation(raw, inherited);
    const substats = [];
    const unknownSubstats = [];
    const values = Object.create(null);

    for (const entry of readSubstatEntries(raw)) {
      const sub = readSubEntry(entry);
      if (!sub) continue;
      if (!sub.type) {
        if (sub.rawType) unknownSubstats.push({ rawType: sub.rawType, value: sub.value });
        continue;
      }
      if (!Object.hasOwn(values, sub.type)) {
        substats.push({
          type: sub.type,
          rawType: sub.rawType,
          value: sub.value,
          label: statLabel(sub.type),
        });
      } else if (sub.value != null) {
        const existing = substats.find(function (item) { return item.type === sub.type; });
        if (existing) existing.value = preferValue(existing.value, sub.value);
      }
      values[sub.type] = preferValue(
        Object.hasOwn(values, sub.type) ? values[sub.type] : null,
        sub.value
      );
    }

    const id = readId(raw);
    const piece = {
      uid: 'p' + index,
      id: id,
      displayId: id || '（無編號）',
      set: setInfo ? setInfo.id : null,
      setLabel: setInfo ? setInfo.label : '—',
      slot: slot,
      slotLabel: slot ? slotLabel(slot) : '—',
      enhance: readEnhance(raw),
      main: readMain(raw),
      substats: substats,
      unknownSubstats: unknownSubstats,
      values: values,
      location: where.location,
      locationLabel: where.location === 'hero' ? LOCATION_HERO : LOCATION_BAG,
      heroName: where.heroName,
      locked: readLocked(raw),
    };
    piece.issues = issuesFor(piece);
    piece.incomplete = piece.issues.length > 0;
    return piece;
  }

  function heroDisplayName(obj) {
    return String(obj.name ?? obj.heroName ?? obj.unitName ?? '').trim();
  }

  function nestedGearContainer(obj) {
    if (obj.equipment != null) return obj.equipment;
    if (obj.equipments != null) return obj.equipments;
    if (obj.gears && typeof obj.gears === 'object') return obj.gears;
    if (obj.gear && typeof obj.gear === 'object') return obj.gear;
    if (Array.isArray(obj.items) && obj.items.some(looksLikeGear)) return obj.items;
    return null;
  }

  function parseExport(data) {
    const found = [];

    function pushGear(raw, inherited) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      found.push({ raw: raw, inherited: inherited || null });
    }

    function walkCollection(value, inherited) {
      if (value == null) return;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (looksLikeGear(item)) pushGear(item, inherited);
          else if (item && typeof item === 'object') absorbHero(item);
        }
        return;
      }
      if (typeof value !== 'object') return;
      if (looksLikeGear(value)) {
        pushGear(value, inherited);
        return;
      }
      for (const entry of Object.entries(value)) {
        const key = entry[0];
        const child = entry[1];
        if (!looksLikeGear(child)) continue;
        let raw = child;
        const slotFromKey = normalizeSlot(key);
        if (slotFromKey && child.slot == null && typeof child.gear !== 'string' && child.position == null) {
          raw = Object.assign({}, child, { slot: key });
        }
        pushGear(raw, inherited);
      }
    }

    function absorbHero(obj) {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
      const nested = nestedGearContainer(obj);
      if (nested == null) return;
      walkCollection(nested, { equipped: true, heroName: heroDisplayName(obj) });
    }

    function isCollection(value) {
      if (Array.isArray(value)) return true;
      if (!value || typeof value !== 'object') return false;
      if (looksLikeGear(value)) return false;
      return true;
    }

    if (Array.isArray(data)) {
      walkCollection(data, null);
    } else if (data && typeof data === 'object') {
      const listKeys = ['items', 'gears', 'equipments', 'inventory'];
      const hasListWrapper = listKeys.some(function (key) { return isCollection(data[key]); });
      const heroList = data.heroes || data.units || data.characters;
      const hasHeroList = Array.isArray(heroList);
      const singleHero = !hasListWrapper && !hasHeroList && data.equipment != null && (data.name || data.heroName || data.unitName);

      if (singleHero) {
        absorbHero(data);
      } else {
        let usedWrapper = false;
        for (const key of listKeys.concat(['equipment', 'gear'])) {
          if (!isCollection(data[key])) continue;
          usedWrapper = true;
          walkCollection(data[key], null);
        }
        if (hasHeroList) {
          for (const hero of heroList) absorbHero(hero);
        }
        if (!usedWrapper && found.length === 0 && looksLikeGear(data)) {
          pushGear(data, null);
        }
      }
    }

    const pieces = found.map(function (item, index) {
      return normalizePiece(item.raw, item.inherited, index);
    });
    return dedupePieces(pieces);
  }

  function dedupePieces(pieces) {
    const indexById = new Map();
    const out = [];
    for (const piece of pieces) {
      if (!piece.id) {
        out.push(piece);
        continue;
      }
      const prevIndex = indexById.get(piece.id);
      if (prevIndex == null) {
        indexById.set(piece.id, out.length);
        out.push(piece);
        continue;
      }
      const prev = out[prevIndex];
      const hero = prev.location === 'hero' || piece.location === 'hero';
      const heroName = prev.heroName || piece.heroName;
      const locked = prev.locked || piece.locked;
      if (piece.substats.length > prev.substats.length) {
        out[prevIndex] = Object.assign({}, piece, {
          uid: prev.uid,
          location: hero ? 'hero' : 'bag',
          locationLabel: hero ? LOCATION_HERO : LOCATION_BAG,
          heroName: heroName,
          locked: locked,
        });
      } else {
        if (hero) {
          prev.location = 'hero';
          prev.locationLabel = LOCATION_HERO;
          if (!prev.heroName && piece.heroName) prev.heroName = piece.heroName;
        }
        if (locked) prev.locked = true;
      }
    }
    return out;
  }

  function uniqueStats(list) {
    const out = [];
    const seen = new Set();
    for (const item of list || []) {
      const type = Object.hasOwn(STAT_LABELS, item) ? item : normalizeStat(item);
      if (!type || seen.has(type)) continue;
      seen.add(type);
      out.push(type);
    }
    return out;
  }

  function normalizeOptions(options) {
    const opts = options || {};
    const n = Number(opts.n);
    const ignore = uniqueStats(opts.ignore);
    const ignoreSet = new Set(ignore);
    const mustInclude = uniqueStats(opts.mustInclude).filter(function (type) {
      return !ignoreSet.has(type);
    });
    const location = opts.location === 'hero' || opts.location === 'bag' ? opts.location : 'all';
    const requested = uniqueStats(opts.sortOrder);
    const sortOrder = requested.concat(STAT_ORDER.filter(function (type) {
      return requested.indexOf(type) === -1;
    }));
    const sets = opts.sets == null ? null : uniqueIds(opts.sets);
    const slots = opts.slots == null ? null : uniqueIds(opts.slots);
    return {
      n: n === 2 || n === 3 || n === 4 ? n : 2,
      ignore: ignore,
      ignoreSet: ignoreSet,
      mustInclude: mustInclude,
      location: location,
      sortOrder: sortOrder,
      setFilter: sets == null ? null : new Set(sets),
      slotFilter: slots == null ? null : new Set(slots),
    };
  }

  function uniqueIds(list) {
    const out = [];
    const seen = new Set();
    for (const item of list || []) {
      if (item == null || item === '') continue;
      const id = String(item);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }

  function gearCatalog(pieces, checkedSets) {
    const source = Array.isArray(pieces) ? pieces : [];
    const setMap = new Map();
    const slotMap = new Map();
    const setFilter = checkedSets == null ? null : new Set(uniqueIds(checkedSets));
    for (const piece of source) {
      if (!piece.set || setMap.has(piece.set)) continue;
      setMap.set(piece.set, { id: piece.set, label: piece.setLabel || piece.set });
    }
    for (const piece of source) {
      if (!piece.set || !piece.slot) continue;
      if (setFilter && !setFilter.has(piece.set)) continue;
      if (slotMap.has(piece.slot)) continue;
      slotMap.set(piece.slot, { id: piece.slot, label: piece.slotLabel || piece.slot });
    }
    const sets = Array.from(setMap.values()).sort(function (a, b) {
      const rank = rankIn(SET_ORDER, a.id) - rankIn(SET_ORDER, b.id);
      if (rank) return rank;
      return String(a.label).localeCompare(String(b.label), 'zh-Hant');
    });
    const slots = Array.from(slotMap.values()).sort(function (a, b) {
      return rankIn(SLOT_ORDER, a.id) - rankIn(SLOT_ORDER, b.id);
    });
    return { sets: sets, slots: slots };
  }

  function activeTypes(piece, ignoreSet) {
    const out = [];
    for (const type of STAT_ORDER) {
      if (Object.hasOwn(piece.values, type) && !ignoreSet.has(type)) out.push(type);
    }
    return out;
  }

  function intersectTypes(left, right) {
    const rightSet = new Set(right);
    const out = [];
    for (const type of left) {
      if (rightSet.has(type)) out.push(type);
    }
    return out;
  }

  function hasAll(types, must) {
    const set = new Set(types);
    return must.every(function (type) { return set.has(type); });
  }

  function sortKeysFor(shared, sortOrder) {
    const sharedSet = new Set(shared);
    const keys = [];
    const seen = new Set();
    for (const type of sortOrder) {
      if (sharedSet.has(type) && !seen.has(type)) {
        keys.push(type);
        seen.add(type);
      }
    }
    return keys;
  }

  function idKey(piece) {
    return String(piece.id || piece.uid);
  }

  function compareByKeys(a, b, keys) {
    for (const key of keys) {
      const av = Object.hasOwn(a.values, key) && a.values[key] != null ? a.values[key] : -Infinity;
      const bv = Object.hasOwn(b.values, key) && b.values[key] != null ? b.values[key] : -Infinity;
      if (av !== bv) return bv - av;
    }
    return idKey(a).localeCompare(idKey(b), 'zh-Hant');
  }

  function rankIn(order, value) {
    const index = order.indexOf(value);
    return index === -1 ? order.length : index;
  }

  function compareMeta(a, b) {
    const setRank = rankIn(SET_ORDER, a.set) - rankIn(SET_ORDER, b.set);
    if (setRank) return setRank;
    const setName = String(a.set || '').localeCompare(String(b.set || ''), 'zh-Hant');
    if (setName) return setName;
    return rankIn(SLOT_ORDER, a.slot) - rankIn(SLOT_ORDER, b.slot);
  }

  function compareList(a, b) {
    const meta = compareMeta(a, b);
    if (meta) return meta;
    const ae = a.enhance == null ? -1 : a.enhance;
    const be = b.enhance == null ? -1 : b.enhance;
    if (ae !== be) return be - ae;
    return idKey(a).localeCompare(idKey(b), 'zh-Hant');
  }

  function passesLocation(piece, location) {
    if (location === 'hero') return piece.location === 'hero';
    if (location === 'bag') return piece.location === 'bag';
    return true;
  }

  function passesSelection(piece, opts) {
    if (!passesLocation(piece, opts.location)) return false;
    if (opts.setFilter && !opts.setFilter.has(piece.set)) return false;
    if (opts.slotFilter && !opts.slotFilter.has(piece.slot)) return false;
    return true;
  }

  function groupGear(pieces, options) {
    const opts = normalizeOptions(options);
    const source = Array.isArray(pieces) ? pieces : [];
    const filtered = source.filter(function (piece) {
      return passesSelection(piece, opts);
    });

    const incomplete = [];
    const underleveled = [];
    const ranked = [];
    for (const piece of filtered) {
      if (piece.incomplete) incomplete.push(piece);
      else if (piece.enhance !== 15) underleveled.push(piece);
      else ranked.push(piece);
    }

    const buckets = new Map();
    for (const piece of ranked) {
      const key = piece.set + '||' + piece.slot;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(piece);
    }

    const groupedIds = new Set();
    const groups = [];

    for (const bucket of buckets.values()) {
      const eligible = bucket.filter(function (piece) {
        return hasAll(activeTypes(piece, opts.ignoreSet), opts.mustInclude);
      });
      const found = new Map();
      for (let i = 0; i < eligible.length; i += 1) {
        const leftTypes = activeTypes(eligible[i], opts.ignoreSet);
        for (let j = i + 1; j < eligible.length; j += 1) {
          const shared = intersectTypes(leftTypes, activeTypes(eligible[j], opts.ignoreSet));
          if (shared.length < opts.n) continue;
          if (!hasAll(shared, opts.mustInclude)) continue;
          const key = shared.join('|');
          if (!found.has(key)) found.set(key, { shared: shared, members: new Map() });
          const group = found.get(key);
          group.members.set(eligible[i].uid, eligible[i]);
          group.members.set(eligible[j].uid, eligible[j]);
        }
      }

      for (const group of found.values()) {
        if (group.members.size < 2) continue;
        const members = Array.from(group.members.values());
        const sortTypes = sortKeysFor(group.shared, opts.sortOrder);
        members.sort(function (a, b) { return compareByKeys(a, b, sortTypes); });
        for (const member of members) groupedIds.add(member.uid);
        const sample = members[0];
        const count = members.length;
        groups.push({
          set: sample.set,
          setLabel: sample.setLabel,
          slot: sample.slot,
          slotLabel: sample.slotLabel,
          sharedTypes: group.shared.slice(),
          sharedLabels: group.shared.map(statLabel),
          sortTypes: sortTypes,
          sortLabels: sortTypes.map(statLabel),
          count: count,
          oversized: count > OVERSIZE_LIMIT,
          note: count > OVERSIZE_LIMIT ? OVERSIZE_NOTE : '',
          pieces: members,
        });
      }
    }

    groups.sort(function (a, b) {
      const meta = compareMeta(a, b);
      if (meta) return meta;
      if (a.sharedTypes.length !== b.sharedTypes.length) {
        return b.sharedTypes.length - a.sharedTypes.length;
      }
      return a.sharedTypes.join('|').localeCompare(b.sharedTypes.join('|'));
    });

    const ungrouped = ranked.filter(function (piece) { return !groupedIds.has(piece.uid); });
    underleveled.sort(compareList);
    ungrouped.sort(compareList);
    incomplete.sort(compareList);

    let hero = 0;
    let bag = 0;
    let locked = 0;
    for (const piece of source) {
      if (piece.location === 'hero') hero += 1;
      else bag += 1;
      if (piece.locked) locked += 1;
    }

    return {
      groups: groups,
      underleveled: underleveled,
      ungrouped: ungrouped,
      incomplete: incomplete,
      counts: {
        parsed: source.length,
        hero: hero,
        bag: bag,
        locked: locked,
        shown: filtered.length,
        groupCount: groups.length,
        underleveled: underleveled.length,
        ungrouped: ungrouped.length,
        incomplete: incomplete.length,
      },
    };
  }

  return {
    STAT_ORDER: STAT_ORDER,
    STAT_LABELS: STAT_LABELS,
    SET_ORDER: SET_ORDER,
    SET_LABELS: SET_LABELS,
    SLOT_ORDER: SLOT_ORDER,
    SLOT_LABELS: SLOT_LABELS,
    OVERSIZE_NOTE: OVERSIZE_NOTE,
    OVERSIZE_LIMIT: OVERSIZE_LIMIT,
    LOCATION_HERO: LOCATION_HERO,
    LOCATION_BAG: LOCATION_BAG,
    parseExport: parseExport,
    groupGear: groupGear,
    gearCatalog: gearCatalog,
    normalizeStat: normalizeStat,
    normalizeSlot: normalizeSlot,
    normalizeSet: normalizeSet,
    statLabel: statLabel,
    slotLabel: slotLabel,
    formatNumber: formatNumber,
  };
});
