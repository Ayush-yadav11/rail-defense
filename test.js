const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
for (const name of ['data.js', 'sim.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, name), 'utf8'), { filename: name });
}
const { map, rules, waves, loop } = DATA;
const dt = loop.step;
const gap = map.towerSpacing;
const rich = () => Object.assign(createGame(), { coins: 1e9 });

// map sanity
map.rails.forEach((_, i) => {
  assert(railLength(i) >= gap * (map.towersPerRail - 1), `rail ${i} too short`);
  for (let t = 0; t <= railLength(i); t++) {
    const p = railPoint(i, t);
    for (let d = 0; d <= PATH_LENGTH; d += 2) {
      const q = pathPoint(d);
      assert(Math.hypot(p.x - q.x, p.y - q.y) >= 96, `rail ${i} too near path`);
    }
  }
});
assert.strictEqual(waves.length, 10);
{
  const g = createGame();
  assert(buyTower(g, 'arrow', 0, 0) && buyTower(g, 'arrow', 1, 0));
}

// buying
map.rails.forEach((_, i) => {
  const g = rich(), len = railLength(i);
  for (let n = 0; n < map.towersPerRail; n++) assert(buyTower(g, 'arrow', i, n * len / 2), `rail ${i} tower ${n}`);
  assert.strictEqual(buyTower(g, 'arrow', i, len / 2), null);
  for (const a of g.towers) for (const b of g.towers) if (a !== b) assert(Math.abs(a.t - b.t) >= gap - 1e-6);
});
{
  const g = createGame();
  const a = buyTower(g, 'arrow', 0, 300);
  assert.strictEqual(g.coins, rules.startCoins - DATA.towers.arrow.levels[0].cost);
  const b = buyTower(g, 'arrow', 0, 300);
  assert(Math.abs(Math.abs(a.t - b.t) - gap) < 1e-6);
  assert.strictEqual(buyTower(g, 'cannon', 1, 0), null);
  assert.strictEqual(upgradeTower(g, a), false);
  g.coins = 1e6;
  assert(upgradeTower(g, a) && upgradeTower(g, a));
  assert.strictEqual(g.coins, 1e6 - DATA.towers.arrow.levels[1].cost - DATA.towers.arrow.levels[2].cost);
  assert.strictEqual(upgradeCost(a), null);
  assert.strictEqual(upgradeTower(g, a), false);
}

// dragging
{
  const g = rich(), len = railLength(0);
  const a = buyTower(g, 'arrow', 0, 0), b = buyTower(g, 'arrow', 0, len);
  moveTower(g, a, 1e9);
  assert.strictEqual(a.t, len - gap);
  moveTower(g, a, -1e9);
  assert.strictEqual(a.t, 0);
  moveTower(g, b, -1e9);
  assert.strictEqual(b.t, gap);
  assert.deepStrictEqual({ x: b.x, y: b.y }, railPoint(0, gap));
  assert.strictEqual(nearestOnRail(1, 9999, 9999).t, railLength(1));
}
{
  const g = createGame();
  const tower = buyTower(g, 'arrow', 0, 0);
  startWave(g);
  let shots = 0, kills = 0, tick = 0;
  while (g.phase === 'wave') {
    moveTower(g, tower, railLength(0) * (0.5 + 0.5 * Math.sin(tick++ / 60)));
    step(g, dt);
    shots += g.events.filter(e => e === 'shoot').length;
    kills += g.events.filter(e => e === 'kill').length;
    g.events.length = 0;
  }
  assert(shots > 5 && kills > 0, `dragged tower: ${shots} shots, ${kills} kills`);
}

// losing
{
  const g = createGame();
  let lose = 0;
  while (g.phase !== 'lost') {
    assert.notStrictEqual(g.phase, 'won');
    startWave(g);
    step(g, dt);
    lose += g.events.filter(e => e === 'lose').length;
    g.events.length = 0;
  }
  assert.strictEqual(g.leaks, rules.maxLeaks);
  assert(g.wave >= 1 && lose === 1);
  step(g, dt);
  assert.strictEqual(g.leaks, rules.maxLeaks);
  assert(g.enemies.every(e => e.x === e.px && e.y === e.py));
}

// full run, twice: won, and identical
function fullRun() {
  const g = rich();
  const kinds = ['arrow', 'cannon', 'frost'];
  map.rails.forEach((_, i) => kinds.forEach((kind, n) => {
    const tower = buyTower(g, kind, i, n * railLength(i) / 2);
    upgradeTower(g, tower);
    upgradeTower(g, tower);
  }));
  for (let tick = 0; g.phase !== 'won'; tick++) {
    assert(tick < 1e5 && g.phase !== 'lost', `stuck or lost in wave ${g.wave + 1}`);
    startWave(g);
    step(g, dt);
    g.events.length = 0;
  }
  assert.strictEqual(g.wave, waves.length);
  return JSON.stringify(g);
}
assert.strictEqual(fullRun(), fullRun());

// armour, slow, single payment
const enemy = (g, kind, dist) => {
  const p = pathPoint(dist);
  const e = { kind, dist, x: p.x, y: p.y, px: p.x, py: p.y, hp: 100, maxHp: 100, slow: 1, slowLeft: 0 };
  g.enemies.push(e);
  return e;
};
{
  const g = createGame();
  const e = enemy(g, 'armored', 0);
  damageEnemy(g, e, 1);
  assert.strictEqual(e.hp, 100 - rules.minDamage);
  damageEnemy(g, e, 1000);
  damageEnemy(g, e, 1000);
  assert.strictEqual(g.coins, rules.startCoins + DATA.enemies.armored.reward);
}
{
  const g = rich();
  const tower = buyTower(g, 'frost', 0, 0);
  const e = enemy(g, 'basic', nearestDist(tower));
  startWave(g);
  g.spawned = waves[0].groups.map(group => group.count);
  step(g, dt);
  const level = DATA.towers.frost.levels[0];
  assert.strictEqual(e.slow, level.slow);
  g.towers.length = 0;
  for (let i = 0; i <= level.slowTime / dt; i++) step(g, dt);
  assert.strictEqual(e.slow, 1);
}
// combat: outside a wave enemies stand still, so every spot is exact. The tower is at x 416, enemies on the row above it.
const onTopRow = (g, x) => enemy(g, 'basic', x - map.path[0][0]);
{
  const g = rich();
  const { range, cooldown } = DATA.towers.arrow.levels[0];
  const tower = buyTower(g, 'arrow', 0, 288), behind = onTopRow(g, 366);
  const first = onTopRow(g, 466);
  onTopRow(g, 416 + range); // further along, but out of range
  step(g, dt);
  assert.strictEqual(g.shots[0].target, first);
  for (let i = 1; i < 1 / dt; i++) step(g, dt);
  assert(Math.abs(g.events.filter(e => e === 'shoot').length - 1 / cooldown) <= 1);
  assert.strictEqual(tower.left, false);
  g.enemies = [behind];
  for (let i = 0; i <= cooldown / dt; i++) step(g, dt);
  assert.strictEqual(tower.left, true); // turns to face what it shoots
}
{
  const g = rich();
  const { splash, damage } = DATA.towers.cannon.levels[0];
  buyTower(g, 'cannon', 0, 288);
  const hit = [onTopRow(g, 466), onTopRow(g, 466 - splash / 2)], far = onTopRow(g, 466 - splash - 10);
  while (!g.events.includes('hit')) step(g, dt);
  assert.deepStrictEqual(hit.map(e => e.hp), [100 - damage, 100 - damage]);
  assert.strictEqual(far.hp, 100);
}
{
  const g = rich();
  const strong = buyTower(g, 'frost', 0, 224);
  while (upgradeTower(g, strong));
  buyTower(g, 'frost', 0, 352);
  const e = onTopRow(g, 416);
  step(g, dt);
  assert.strictEqual(e.slow, DATA.towers.frost.levels[2].slow);
}
{
  const g = createGame();
  startWave(g);
  g.spawned = waves[0].groups.map(group => group.count);
  step(g, dt);
  assert.strictEqual(g.coins, rules.startCoins + waves[0].bonus);
}

// the real economy: this buying order wins without a single drag. A number is the tower to upgrade.
{
  const g = createGame();
  const plan = [['arrow', 0, 0.5], ['arrow', 2, 0.4], ['frost', 0, 0.75], ['cannon', 2, 0.7], 0, 1, ['cannon', 1, 0.5], 3, 2,
    ['arrow', 3, 0.3], 0, 4, 1, 3, 4, 2, ['cannon', 0, 0.25], 5, 6];
  const buy = ([kind, rail, f]) => buyTower(g, kind, rail, f * railLength(rail));
  while (g.phase !== 'won') {
    assert.notStrictEqual(g.phase, 'lost', `real coins: lost in wave ${g.wave + 1}`);
    while (plan.length && (Array.isArray(plan[0]) ? buy(plan[0]) : upgradeTower(g, g.towers[plan[0]]))) plan.shift();
    startWave(g);
    step(g, dt);
  }
}

function nearestDist(tower) {
  let best = 0, bestD = Infinity;
  for (let d = 0; d < PATH_LENGTH; d += 4) {
    const p = pathPoint(d), now = Math.hypot(p.x - tower.x, p.y - tower.y);
    if (now < bestD) { best = d; bestD = now; }
  }
  return best;
}

console.log('All tests passed.');
