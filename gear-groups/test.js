'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const gear = require('./group.js');

const failures = [];

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (error) {
    failures.push(name);
    console.error('not ok - ' + name);
    console.error(error && error.stack ? error.stack : error);
  }
}

function load(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
}

function ids(list) {
  return list.map(function (piece) { return piece.id; });
}

function findGroup(result, set, slot, shared) {
  const key = shared.join('|');
  return result.groups.find(function (group) {
    return group.set === set && group.slot === slot && group.sharedTypes.join('|') === key;
  });
}

function collectIds(result) {
  const out = [];
  result.groups.forEach(function (group) {
    group.pieces.forEach(function (piece) { out.push(piece.id); });
  });
  result.underleveled.forEach(function (piece) { out.push(piece.id); });
  result.ungrouped.forEach(function (piece) { out.push(piece.id); });
  result.incomplete.forEach(function (piece) { out.push(piece.id); });
  return out;
}

test('same set and slot overlap; other set or slot stays apart', function () {
  const pieces = gear.parseExport(load('same-set-slot.json'));
  const result = gear.groupGear(pieces, { n: 2 });
  const weapons = findGroup(result, 'Speed', 'Weapon', ['Speed', 'CriticalHitChancePercent']);
  const helmets = findGroup(result, 'Speed', 'Helmet', ['Speed', 'CriticalHitChancePercent']);
  assert.ok(weapons);
  assert.ok(helmets);
  assert.deepStrictEqual(ids(weapons.pieces), ['spd-wep-a', 'spd-wep-b']);
  assert.deepStrictEqual(ids(helmets.pieces), ['spd-helm-a', 'spd-helm-b']);
  assert.deepStrictEqual(ids(result.ungrouped), ['atk-wep']);
  assert.equal(weapons.pieces[0].locationLabel, '包包');
  assert.equal(weapons.pieces[1].locationLabel, '角色身上');
  assert.equal(weapons.pieces[1].heroName, 'Vildred');
  assert.equal(weapons.pieces[1].locked, true);
  assert.equal(weapons.pieces[0].substats.length, 4);
  assert.equal(result.groups.length, 2);
});

test('N drops groups whose shared types are fewer than N', function () {
  const pieces = gear.parseExport(load('n-filter.json'));
  const at2 = gear.groupGear(pieces, { n: 2 });
  const rings2 = findGroup(at2, 'Speed', 'Ring', ['Speed', 'CriticalHitChancePercent']);
  const boots2 = findGroup(at2, 'Speed', 'Boots', ['Speed', 'CriticalHitChancePercent', 'CriticalHitDamagePercent']);
  assert.ok(rings2);
  assert.deepStrictEqual(ids(rings2.pieces), ['ring-a', 'ring-b', 'ring-c']);
  assert.equal(rings2.count, 3);
  assert.ok(boots2);
  assert.deepStrictEqual(ids(boots2.pieces), ['boots-d', 'boots-e']);

  const at3 = gear.groupGear(pieces, { n: 3 });
  assert.equal(findGroup(at3, 'Speed', 'Ring', ['Speed', 'CriticalHitChancePercent']), undefined);
  assert.ok(findGroup(at3, 'Speed', 'Boots', ['Speed', 'CriticalHitChancePercent', 'CriticalHitDamagePercent']));
  assert.deepStrictEqual(ids(at3.ungrouped).sort(), ['ring-a', 'ring-b', 'ring-c']);

  const at4 = gear.groupGear(pieces, { n: 4 });
  assert.equal(at4.groups.length, 0);
});

test('flat and percent are different types', function () {
  const pieces = gear.parseExport(load('flat-and-sort.json'));
  const flat = pieces.find(function (piece) { return piece.id === 'flat-only'; });
  const percent = pieces.find(function (piece) { return piece.id === 'percent-only'; });
  assert.ok(Object.hasOwn(flat.values, 'Attack'));
  assert.ok(!Object.hasOwn(flat.values, 'AttackPercent'));
  assert.ok(Object.hasOwn(percent.values, 'AttackPercent'));
  assert.ok(!Object.hasOwn(percent.values, 'Attack'));
  assert.notStrictEqual(gear.normalizeStat('atk'), gear.normalizeStat('atk%'));
  assert.equal(gear.normalizeStat('攻擊力'), 'Attack');
  assert.equal(gear.normalizeStat('攻擊力%'), 'AttackPercent');

  const result = gear.groupGear(pieces, { n: 2 });
  const healthGroups = result.groups.filter(function (group) { return group.set === 'Health'; });
  assert.equal(healthGroups.length, 0);
  assert.ok(ids(result.ungrouped).includes('flat-only'));
  assert.ok(ids(result.ungrouped).includes('percent-only'));
});

test('sort compares one shared stat at a time and does not sum them', function () {
  const pieces = gear.parseExport(load('flat-and-sort.json'));
  const result = gear.groupGear(pieces, { n: 2 });
  const group = result.groups.find(function (item) { return item.set === 'Critical'; });
  assert.ok(group);
  assert.deepStrictEqual(group.sortTypes, [
    'AttackPercent',
    'HealthPercent',
    'Speed',
    'CriticalHitChancePercent',
  ]);
  // mix-low-speed sums higher (4+5+8+30) than mix-high-speed (4+5+12+4).
  // Speed is the first key that differs, so the lower sum comes first.
  assert.deepStrictEqual(ids(group.pieces), ['mix-high-speed', 'mix-low-speed']);

  const byCrit = gear.groupGear(pieces, {
    n: 2,
    sortOrder: ['CriticalHitChancePercent', 'Speed'],
  });
  const flipped = byCrit.groups.find(function (item) { return item.set === 'Critical'; });
  assert.deepStrictEqual(flipped.sortTypes[0], 'CriticalHitChancePercent');
  assert.deepStrictEqual(ids(flipped.pieces), ['mix-low-speed', 'mix-high-speed']);
});

test('+15 is grouped; lower enhance and item level are not compared with it', function () {
  const pieces = gear.parseExport(load('enhance-split.json'));
  const byId = Object.fromEntries(pieces.map(function (piece) { return [piece.id, piece]; }));
  assert.equal(byId['plus15-a'].enhance, 15);
  assert.equal(byId.plus14.enhance, 14);
  assert.equal(byId['level-is-ilvl'].enhance, null);
  assert.equal(byId['level-as-enhance'].enhance, 12);

  const result = gear.groupGear(pieces, { n: 2 });
  const group = result.groups.find(function (item) { return item.set === 'Immunity'; });
  assert.ok(group);
  // AttackPercent differs first (12 > 8). A higher speed does not outrank it, and the sums would prefer plus15-a.
  assert.deepStrictEqual(ids(group.pieces), ['plus15-b', 'plus15-a']);
  assert.ok(!ids(group.pieces).includes('plus14'));
  assert.ok(!ids(group.pieces).includes('level-is-ilvl'));
  assert.deepStrictEqual(ids(result.underleveled), ['level-as-enhance', 'plus14', 'level-is-ilvl']);
  assert.deepStrictEqual(ids(result.incomplete).sort(), ['missing-slot', 'missing-substats']);
});

test('ignore list removes types from overlap and from sort keys', function () {
  const pieces = gear.parseExport(load('ignore-and-location.json'));
  const kept = gear.groupGear(pieces, { n: 2, ignore: ['Speed'] });
  const group = findGroup(kept, 'Rage', 'Necklace', ['CriticalHitChancePercent', 'CriticalHitDamagePercent']);
  assert.ok(group);
  assert.ok(!group.sharedTypes.includes('Speed'));
  assert.ok(!group.sortTypes.includes('Speed'));
  // Crit is 12, 8, 5. Speed would have ordered bag-a, hero-b, bag-c instead.
  assert.deepStrictEqual(ids(group.pieces), ['hero-b', 'bag-c', 'bag-a']);

  const dropped = gear.groupGear(pieces, {
    n: 2,
    ignore: ['Speed', 'CriticalHitChancePercent'],
  });
  assert.equal(dropped.groups.length, 0);
});

test('equipped and bag gear are compared together and can be filtered', function () {
  const pieces = gear.parseExport(load('ignore-and-location.json'));
  const all = gear.groupGear(pieces, { n: 2 });
  const group = findGroup(all, 'Rage', 'Necklace', ['Speed', 'CriticalHitChancePercent', 'CriticalHitDamagePercent']);
  assert.ok(group);
  assert.deepStrictEqual(ids(group.pieces), ['bag-a', 'hero-b', 'bag-c']);
  assert.deepStrictEqual(group.pieces.map(function (piece) { return piece.locationLabel; }), ['包包', '角色身上', '包包']);
  assert.equal(group.pieces[1].locked, true);
  assert.equal(group.pieces[1].heroName, 'Angelica');
  assert.deepStrictEqual(ids(all.ungrouped), ['hero-d']);
  assert.equal(all.ungrouped[0].locationLabel, '角色身上');
  assert.equal(all.ungrouped[0].heroName, 'Montmorancy');
  assert.deepStrictEqual(ids(all.underleveled), ['bag-low']);
  assert.equal(all.counts.hero, 2);
  assert.equal(all.counts.bag, 3);

  const bag = gear.groupGear(pieces, { n: 2, location: 'bag' });
  assert.deepStrictEqual(collectIds(bag).sort(), ['bag-a', 'bag-c', 'bag-low']);
  const bagGroup = bag.groups[0];
  assert.deepStrictEqual(ids(bagGroup.pieces), ['bag-a', 'bag-c']);
  assert.ok(bagGroup.pieces.every(function (piece) { return piece.locationLabel === '包包'; }));

  const hero = gear.groupGear(pieces, { n: 2, location: 'hero' });
  assert.equal(hero.groups.length, 0);
  assert.deepStrictEqual(ids(hero.ungrouped).sort(), ['hero-b', 'hero-d']);
  assert.equal(hero.underleveled.length, 0);
  assert.ok(hero.ungrouped.every(function (piece) { return piece.locationLabel === '角色身上'; }));
  assert.equal(hero.ungrouped.find(function (piece) { return piece.id === 'hero-b'; }).locked, true);
});

test('must-include types are required on every piece and on the shared set', function () {
  const pieces = gear.parseExport(load('n-filter.json'));
  const mustCd = gear.groupGear(pieces, { n: 2, mustInclude: ['CriticalHitDamagePercent'] });
  assert.equal(mustCd.groups.length, 1);
  assert.ok(mustCd.groups[0].sharedTypes.includes('CriticalHitDamagePercent'));
  assert.deepStrictEqual(ids(mustCd.groups[0].pieces), ['boots-d', 'boots-e']);
  assert.ok(ids(mustCd.ungrouped).includes('ring-a'));

  const weapons = gear.parseExport([
    piece('W1', 'Speed', 'Weapon', ['Speed', 'CriticalHitChancePercent', 'HealthPercent', 'DefensePercent']),
    piece('W2', 'Speed', 'Weapon', ['Speed', 'CriticalHitChancePercent', 'CriticalHitDamagePercent', 'AttackPercent']),
    piece('W3', 'Speed', 'Weapon', ['Speed', 'CriticalHitChancePercent', 'CriticalHitDamagePercent', 'HealthPercent']),
  ]);
  const filtered = gear.groupGear(weapons, { n: 2, mustInclude: ['CriticalHitDamagePercent'] });
  assert.equal(filtered.groups.length, 1);
  assert.deepStrictEqual(ids(filtered.groups[0].pieces).sort(), ['W2', 'W3']);
  assert.ok(filtered.groups[0].sharedTypes.includes('CriticalHitDamagePercent'));
  assert.deepStrictEqual(ids(filtered.ungrouped), ['W1']);
});

test('a piece may sit in more than one group', function () {
  const pieces = gear.parseExport([
    piece('A', 'Penetration', 'Boots', ['Speed', 'CriticalHitChancePercent', 'CriticalHitDamagePercent', 'AttackPercent']),
    piece('B', 'Penetration', 'Boots', ['Speed', 'CriticalHitChancePercent', 'HealthPercent', 'DefensePercent']),
    piece('C', 'Penetration', 'Boots', ['Speed', 'CriticalHitDamagePercent', 'AttackPercent', 'EffectivenessPercent']),
  ]);
  const result = gear.groupGear(pieces, { n: 2 });
  const appearances = collectIds(result).filter(function (id) { return id === 'A'; });
  assert.equal(appearances.length, 2);
  assert.ok(findGroup(result, 'Penetration', 'Boots', ['Speed', 'CriticalHitChancePercent']));
  assert.ok(findGroup(result, 'Penetration', 'Boots', ['AttackPercent', 'Speed', 'CriticalHitDamagePercent']));
});

test('aliases, Chinese fields, and wrapped hero gear', function () {
  assert.equal(gear.normalizeSlot('武器'), 'Weapon');
  assert.deepStrictEqual(gear.normalizeSet('SpeedSet'), { id: 'Speed', label: '速度套裝' });
  assert.deepStrictEqual(gear.normalizeSet('破滅套裝'), { id: 'Destruction', label: '破滅套裝' });

  const pieces = gear.parseExport(load('wrapped-aliases.json'));
  const bag = pieces.find(function (piece) { return piece.id === 'bag-dest'; });
  const hero = pieces.find(function (piece) { return piece.id === 'sig-dest'; });
  assert.equal(bag.set, 'Destruction');
  assert.equal(bag.slot, 'Weapon');
  assert.equal(bag.enhance, 15);
  assert.equal(bag.locationLabel, '包包');
  assert.equal(bag.main.type, 'Attack');
  assert.equal(hero.locationLabel, '角色身上');
  assert.equal(hero.heroName, 'Sigret');
  assert.equal(hero.slot, 'Weapon');
  assert.ok(Object.hasOwn(hero.values, 'AttackPercent'));
  assert.ok(!Object.hasOwn(hero.values, 'Attack'));

  const result = gear.groupGear(pieces, { n: 2 });
  const group = result.groups[0];
  assert.equal(group.set, 'Destruction');
  assert.equal(group.slot, 'Weapon');
  assert.deepStrictEqual(group.sharedTypes, [
    'AttackPercent',
    'Speed',
    'CriticalHitChancePercent',
    'CriticalHitDamagePercent',
  ]);
  assert.deepStrictEqual(ids(group.pieces), ['bag-dest', 'sig-dest']);
  assert.deepStrictEqual(ids(result.incomplete), ['incomplete-item']);
});

test('gears and equipment wrappers, and duplicate ids keep the equipped copy', function () {
  const wrapped = gear.parseExport({
    gears: [
      piece('g1', 'Counter', 'Ring', ['Speed', 'CriticalHitChancePercent', 'AttackPercent', 'HealthPercent']),
      piece('g2', 'Counter', 'Ring', ['Speed', 'CriticalHitChancePercent', 'DefensePercent', 'EffectivenessPercent']),
    ],
  });
  const grouped = gear.groupGear(wrapped, { n: 2 });
  assert.equal(grouped.groups.length, 1);
  assert.deepStrictEqual(ids(grouped.groups[0].pieces).sort(), ['g1', 'g2']);

  const equipment = gear.parseExport({
    equipment: [
      piece('e1', 'Unity', 'Armor', ['HealthPercent', 'DefensePercent', 'Speed', 'EffectResistancePercent']),
      piece('e2', 'Unity', 'Armor', ['HealthPercent', 'DefensePercent', 'EffectivenessPercent', 'CriticalHitChancePercent']),
    ],
  });
  assert.equal(gear.groupGear(equipment, { n: 2 }).groups.length, 1);

  const subs = [
    { type: 'Speed', value: 4 },
    { type: 'CriticalHitChancePercent', value: 4 },
    { type: 'AttackPercent', value: 4 },
    { type: 'HealthPercent', value: 4 },
  ];
  const merged = gear.parseExport({
    items: [{ id: 'same', set: 'Speed', slot: 'Weapon', enhance: 15, locked: false, main: { type: 'Attack', value: 500 }, substats: subs }],
    heroes: [{
      name: 'Ravi',
      equipment: {
        Weapon: { id: 'same', set: 'Speed', slot: 'Weapon', enhance: 15, locked: true, main: { type: 'Attack', value: 500 }, substats: subs },
      },
    }],
  });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].locationLabel, '角色身上');
  assert.equal(merged[0].heroName, 'Ravi');
  assert.equal(merged[0].locked, true);
});

test('groups larger than 30 carry the size note; 30 does not', function () {
  function many(count) {
    const items = [];
    for (let i = 0; i < count; i += 1) {
      items.push({
        id: 'm' + String(i).padStart(2, '0'),
        set: 'Unity',
        slot: 'Ring',
        enhance: 15,
        main: { type: 'AttackPercent', value: 65 },
        substats: [
          { type: 'Speed', value: count - i },
          { type: 'CriticalHitChancePercent', value: i },
          { type: 'AttackPercent', value: 5 },
          { type: 'HealthPercent', value: 5 },
        ],
      });
    }
    return items;
  }

  const big = gear.groupGear(gear.parseExport(many(31)), { n: 2 });
  assert.equal(big.groups.length, 1);
  assert.equal(big.groups[0].count, 31);
  assert.equal(big.groups[0].oversized, true);
  assert.equal(big.groups[0].note, gear.OVERSIZE_NOTE);
  assert.equal(big.groups[0].pieces[0].id, 'm00');
  assert.equal(big.groups[0].pieces[30].id, 'm30');

  const edge = gear.groupGear(gear.parseExport(many(30)), { n: 2 });
  assert.equal(edge.groups[0].count, 30);
  assert.equal(edge.groups[0].oversized, false);
  assert.equal(edge.groups[0].note, '');
});

test('missing set, slot, or substats are listed at the end and not grouped', function () {
  const pieces = gear.parseExport([
    { id: 'no-set', slot: 'Weapon', enhance: 15, substats: [{ type: 'Speed', value: 5 }, { type: 'CriticalHitChancePercent', value: 5 }] },
    { id: 'no-slot', set: 'Speed', enhance: 15, substats: [{ type: 'Speed', value: 5 }, { type: 'CriticalHitChancePercent', value: 5 }] },
    { id: 'no-subs', set: 'Speed', slot: 'Weapon', enhance: 15, substats: [] },
    { id: 'bad-stat', set: 'Speed', slot: 'Weapon', enhance: 15, substats: [{ type: 'NotAStat', value: 1 }] },
    piece('ok-1', 'Speed', 'Weapon', ['Speed', 'CriticalHitChancePercent', 'AttackPercent', 'HealthPercent']),
    piece('ok-2', 'Speed', 'Weapon', ['Speed', 'CriticalHitChancePercent', 'DefensePercent', 'EffectivenessPercent']),
  ]);
  const result = gear.groupGear(pieces, { n: 2 });
  assert.deepStrictEqual(ids(result.incomplete).sort(), ['bad-stat', 'no-set', 'no-slot', 'no-subs']);
  assert.deepStrictEqual(ids(result.groups[0].pieces).sort(), ['ok-1', 'ok-2']);
  assert.ok(result.incomplete.every(function (piece) { return piece.incomplete; }));
});

test('only checked sets and slots are grouped and shown', function () {
  const pieces = gear.parseExport(load('same-set-slot.json'));
  const catalog = gear.gearCatalog(pieces);
  assert.deepStrictEqual(catalog.sets.map(function (item) { return item.id; }), ['Speed', 'Attack']);
  assert.deepStrictEqual(catalog.slots.map(function (item) { return item.id; }), ['Weapon', 'Helmet']);
  assert.deepStrictEqual(gear.gearCatalog(pieces, ['Attack']).slots.map(function (item) { return item.id; }), ['Weapon']);
  assert.deepStrictEqual(gear.gearCatalog(pieces, ['Speed']).slots.map(function (item) { return item.id; }), ['Weapon', 'Helmet']);
  assert.deepStrictEqual(gear.gearCatalog(pieces, []).slots, []);

  const speedWeapons = gear.groupGear(pieces, { n: 2, sets: ['Speed'], slots: ['Weapon'] });
  assert.equal(speedWeapons.groups.length, 1);
  assert.equal(speedWeapons.groups[0].set, 'Speed');
  assert.equal(speedWeapons.groups[0].slot, 'Weapon');
  assert.deepStrictEqual(collectIds(speedWeapons).sort(), ['spd-wep-a', 'spd-wep-b']);

  const attackOnly = gear.groupGear(pieces, { n: 2, sets: ['Attack'], slots: ['Weapon', 'Helmet'] });
  assert.equal(attackOnly.groups.length, 0);
  assert.deepStrictEqual(ids(attackOnly.ungrouped), ['atk-wep']);
  assert.equal(attackOnly.counts.parsed, pieces.length);

  const none = gear.groupGear(pieces, { n: 2, sets: [], slots: [] });
  assert.equal(none.counts.shown, 0);
  assert.equal(none.groups.length, 0);

  const split = gear.parseExport(load('enhance-split.json'));
  const rings = gear.groupGear(split, { n: 2, sets: ['Immunity', 'Hit'], slots: ['Ring'] });
  assert.deepStrictEqual(ids(rings.groups[0].pieces).sort(), ['plus15-a', 'plus15-b']);
  assert.ok(!collectIds(rings).includes('level-as-enhance'));
  assert.ok(!collectIds(rings).includes('missing-slot'));
  assert.ok(!collectIds(rings).includes('missing-substats'));

  const bag = gear.parseExport(load('ignore-and-location.json'));
  const bagNecks = gear.groupGear(bag, { n: 2, sets: ['Rage'], slots: ['Necklace'], location: 'bag' });
  assert.deepStrictEqual(collectIds(bagNecks).sort(), ['bag-a', 'bag-c', 'bag-low']);
});

test('page copy keeps the location filter and refuses scoring language', function () {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.ok(html.includes('只看角色身上'));
  assert.ok(html.includes('只看包包'));
  assert.ok(html.includes('全部'));
  assert.ok(html.includes('lang="zh-Hant"'));
  assert.ok(html.includes('id="set-list"'));
  assert.ok(html.includes('id="slot-list"'));
  assert.ok(html.includes('>套裝</'));
  assert.ok(html.includes('>部位</'));
  assert.ok(app.includes('角色身上'));
  assert.ok(app.includes('包包'));
  assert.ok(app.includes('已鎖定'));
  assert.ok(app.includes('未滿等'));
  assert.ok(app.includes('group.note'));
  assert.equal(gear.OVERSIZE_NOTE, '組太大，可改 N＝3 或指定必須同時有');
  assert.ok(readme.includes('Fribbels'));
  assert.ok(readme.includes('角色身上'));
  assert.ok(readme.includes('包包'));
});

function piece(id, set, slot, types) {
  return {
    id: id,
    set: set,
    slot: slot,
    enhance: 15,
    main: { type: 'Attack', value: 500 },
    substats: types.map(function (type, index) {
      return { type: type, value: 10 - index };
    }),
  };
}

if (failures.length) {
  console.error(failures.length + ' failed');
  process.exit(1);
}
console.log('all passed');
