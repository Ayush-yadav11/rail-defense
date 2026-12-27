// Rules only: no drawing, no DOM. Every balance number comes from DATA.
const SEGMENTS = DATA.map.path.slice(1).map(([x2, y2], i) => {
  const [x1, y1] = DATA.map.path[i];
  return { x1, y1, x2, y2, length: Math.hypot(x2 - x1, y2 - y1) };
});
const PATH_LENGTH = SEGMENTS.reduce((sum, s) => sum + s.length, 0);
const EPSILON = 1e-6;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isOver = g => g.phase === 'won' || g.phase === 'lost';
const inRange = (a, x, y, r) => Math.hypot(a.x - x, a.y - y) <= r;

function pathPoint(dist) {
  let d = clamp(dist, 0, PATH_LENGTH), i = 0;
  while (i < SEGMENTS.length - 1 && d > SEGMENTS[i].length) d -= SEGMENTS[i++].length;
  const s = SEGMENTS[i], f = d / s.length;
  return { x: s.x1 + (s.x2 - s.x1) * f, y: s.y1 + (s.y2 - s.y1) * f };
}

function railLength(railIndex) {
  const [x1, y1, x2, y2] = DATA.map.rails[railIndex];
  return Math.hypot(x2 - x1, y2 - y1);
}

function railPoint(railIndex, t) {
  const [x1, y1, x2, y2] = DATA.map.rails[railIndex], f = t / railLength(railIndex);
  return { x: x1 + (x2 - x1) * f, y: y1 + (y2 - y1) * f };
}

function nearestOnRail(railIndex, x, y) {
  const [x1, y1, x2, y2] = DATA.map.rails[railIndex], length = railLength(railIndex);
  const t = clamp(((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / length, 0, length);
  const p = railPoint(railIndex, t);
  return { t, distance: Math.hypot(x - p.x, y - p.y) };
}

function createGame() {
  return {
    phase: 'build', wave: 0, coins: DATA.rules.startCoins, leaks: 0,
    enemies: [], towers: [], shots: [], fx: [], events: [],
    time: 0, spawned: [],
  };
}

function freeSpot(g, railIndex, t) {
  const gap = DATA.map.towerSpacing, length = railLength(railIndex);
  const taken = g.towers.filter(o => o.rail === railIndex).map(o => o.t);
  if (taken.length >= DATA.map.towersPerRail) return null;
  // The closest legal spot is the wanted one or exactly one spacing from a neighbour.
  const spots = [clamp(t, 0, length), ...taken.flatMap(o => [o - gap, o + gap])]
    .filter(c => c >= -EPSILON && c <= length + EPSILON && taken.every(o => Math.abs(c - o) >= gap - EPSILON))
    .sort((a, b) => Math.abs(a - t) - Math.abs(b - t));
  return spots.length ? clamp(spots[0], 0, length) : null;
}

function buyTower(g, kind, railIndex, t) {
  const cost = DATA.towers[kind].levels[0].cost, spot = freeSpot(g, railIndex, t);
  if (isOver(g) || g.coins < cost || spot === null) return null;
  g.coins -= cost;
  const p = railPoint(railIndex, spot);
  const tower = { kind, level: 0, rail: railIndex, t: spot, x: p.x, y: p.y, px: p.x, py: p.y, cooldown: 0, left: false };
  g.towers.push(tower);
  return tower;
}

function upgradeCost(tower) {
  const next = DATA.towers[tower.kind].levels[tower.level + 1];
  return next ? next.cost : null;
}

function upgradeTower(g, tower) {
  const cost = upgradeCost(tower);
  if (isOver(g) || cost === null || g.coins < cost) return false;
  g.coins -= cost;
  tower.level += 1;
  return true;
}

function moveTower(g, tower, t) {
  if (isOver(g)) return;
  let lo = 0, hi = railLength(tower.rail);
  for (const o of g.towers) {
    if (o === tower || o.rail !== tower.rail) continue;
    if (o.t < tower.t) lo = Math.max(lo, o.t + DATA.map.towerSpacing);
    else hi = Math.min(hi, o.t - DATA.map.towerSpacing);
  }
  tower.t = clamp(t, lo, hi);
  Object.assign(tower, railPoint(tower.rail, tower.t));
}

function startWave(g) {
  if (g.phase !== 'build') return;
  g.phase = 'wave';
  g.time = 0;
  g.spawned = DATA.waves[g.wave].groups.map(() => 0);
  g.events.push('wave');
}

function step(g, dt) {
  for (const list of [g.enemies, g.towers, g.shots]) {
    for (const o of list) { o.px = o.x; o.py = o.y; }
  }
  if (isOver(g)) return;
  if (g.phase === 'wave') {
    spawnEnemies(g, dt);
    moveEnemies(g, dt);
    if (g.phase === 'lost') return;
  }
  for (const f of g.fx) f.age += dt;
  g.fx = g.fx.filter(f => f.age < DATA.look[f.type].time);
  for (const tower of g.towers) fireTower(g, tower, dt);
  g.shots = g.shots.filter(shot => !moveShot(g, shot, dt));
  g.enemies = g.enemies.filter(e => !e.dead);
  if (g.phase === 'wave') endWave(g);
}

function spawnEnemies(g, dt) {
  const wave = DATA.waves[g.wave];
  wave.groups.forEach((group, i) => {
    while (g.spawned[i] < group.count && group.at + g.spawned[i] * group.gap <= g.time) {
      g.spawned[i] += 1;
      const p = pathPoint(0), hp = DATA.enemies[group.kind].hp * wave.hp;
      g.enemies.push({ kind: group.kind, dist: 0, x: p.x, y: p.y, px: p.x, py: p.y, hp, maxHp: hp, slow: 1, slowLeft: 0, left: false });
    }
  });
  g.time += dt;
}

function moveEnemies(g, dt) {
  for (const e of g.enemies) {
    e.dist += DATA.enemies[e.kind].speed * e.slow * dt;
    if (e.slowLeft > 0 && (e.slowLeft -= dt) <= 0) e.slow = 1;
    const p = pathPoint(e.dist);
    if (p.x !== e.x) e.left = p.x < e.x; // keeps facing the same way on vertical stretches
    Object.assign(e, p);
    if (e.dist < PATH_LENGTH) continue;
    e.dead = true;
    g.leaks += 1;
    if (g.leaks >= DATA.rules.maxLeaks) {
      g.phase = 'lost';
      g.events.push('lose');
      break;
    }
  }
  g.enemies = g.enemies.filter(e => !e.dead);
}

function damageEnemy(g, e, damage) {
  if (e.dead) return;
  const { armor, reward } = DATA.enemies[e.kind];
  e.hp -= Math.max(DATA.rules.minDamage, damage - armor);
  if (e.hp > 0) return;
  e.dead = true;
  g.coins += reward;
  g.events.push('kill');
}

function fireTower(g, tower, dt) {
  tower.cooldown = Math.max(0, tower.cooldown - dt);
  if (tower.cooldown > 0) return;
  const level = DATA.towers[tower.kind].levels[tower.level];
  const near = g.enemies.filter(e => !e.dead && inRange(e, tower.x, tower.y, level.range));
  if (!near.length) return;
  tower.cooldown = level.cooldown;
  g.events.push('shoot');
  if (tower.kind === 'frost') {
    for (const e of near) {
      if (e.slowLeft <= 0 || level.slow <= e.slow) { e.slow = level.slow; e.slowLeft = level.slowTime; }
      damageEnemy(g, e, level.damage);
    }
    g.events.push('hit');
    g.fx.push({ type: 'pulse', x: tower.x, y: tower.y, radius: level.range, age: 0 });
    return;
  }
  const target = near.reduce((a, b) => (b.dist > a.dist ? b : a));
  tower.left = target.x < tower.x;
  g.shots.push({ kind: tower.kind, x: tower.x, y: tower.y, px: tower.x, py: tower.y, target,
    tx: target.x, ty: target.y, damage: level.damage, splash: level.splash });
}

// Returns true once the shot has arrived.
function moveShot(g, shot, dt) {
  const { target } = shot;
  if (!target.dead) { shot.tx = target.x; shot.ty = target.y; }
  const dx = shot.tx - shot.x, dy = shot.ty - shot.y, left = Math.hypot(dx, dy);
  const travel = DATA.towers[shot.kind].shotSpeed * dt;
  if (left > travel) {
    shot.x += dx / left * travel;
    shot.y += dy / left * travel;
    return false;
  }
  shot.x = shot.tx;
  shot.y = shot.ty;
  let hit;
  if (shot.splash) {
    hit = g.enemies.filter(e => !e.dead && inRange(e, shot.x, shot.y, shot.splash));
    g.fx.push({ type: 'blast', x: shot.x, y: shot.y, radius: shot.splash, age: 0 });
  } else {
    hit = target.dead ? [] : [target];
  }
  for (const e of hit) damageEnemy(g, e, shot.damage);
  if (hit.length) g.events.push('hit');
  return true;
}

function endWave(g) {
  const wave = DATA.waves[g.wave];
  if (g.enemies.length || wave.groups.some((group, i) => g.spawned[i] < group.count)) return;
  g.wave += 1;
  g.coins += wave.bonus;
  g.phase = g.wave < DATA.waves.length ? 'build' : 'won';
}
