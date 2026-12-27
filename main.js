const $ = (id) => document.getElementById(id);
const canvas = $('board'), ctx = canvas.getContext('2d');
const { width: W, height: H, tile: TILE, rails } = DATA.map;
const WAVES = DATA.waves.length;
const drags = new Map(); // pointerId -> { tower, offset, moved }
let g = createGame(), selected = null, armed = null, lastWave = 0, last = null, acc = 0;

// --- terrain, worked out once
function segmentDistance(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const f = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - x1 - f * dx, y - y1 - f * dy);
}
const cells = [];
for (let y = 0; y < H; y += TILE) {
  for (let x = 0; x < W; x += TILE) {
    const cx = x + TILE / 2, cy = y + TILE / 2;
    const onPath = DATA.map.path.some((p, i, all) => i && segmentDistance(cx, cy, ...all[i - 1], ...p) < 1);
    const near = rails.some((r) => segmentDistance(cx, cy, ...r) < TILE);
    cells.push({ x, y, key: onPath ? 'tiles/path.png' : near ? 'tiles/buildable.png' : null });
  }
}

// --- DOM, written only on change
function setText(el, value) { if (el.textContent !== value) el.textContent = value; }
function setAttr(el, name, value) { if (el.getAttribute(name) !== value) el.setAttribute(name, value); }
const costHtml = '<span class="cost"><canvas class="icon" data-sprite="ui/coin.png" aria-hidden="true"></canvas><span></span></span>';

const shop = Object.entries(DATA.towers).map(([kind, def]) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.innerHTML = `<canvas class="sprite" data-sprite="towers/${kind}.png" aria-hidden="true"></canvas><span class="label"><span>${def.name}</span>${costHtml}</span>`;
  b.querySelector('.cost > span').textContent = def.levels[0].cost;
  b.onclick = () => {
    if (armed === kind) armed = null;
    else if (g.coins < def.levels[0].cost) say('Not enough coins');
    else { armed = kind; selected = null; }
  };
  $('shop').append(b);
  return { kind, b, cost: def.levels[0].cost };
});

const upgrade = $('upgrade');
upgrade.innerHTML = '<span></span>' + costHtml;
const [upgradeText, upgradeCostRow] = upgrade.children;
upgrade.onclick = () => {
  if (selected && !upgradeTower(g, selected)) say('Not enough coins');
};
$('start').onclick = () => startWave(g);
$('mute').onclick = () => {
  setMuted(!muted);
  setAttr($('mute'), 'aria-pressed', String(muted));
};
setAttr($('mute'), 'aria-pressed', String(muted));
paintIcons();

function say(text) {
  // The trailing space makes a repeated message get announced again.
  $('live').textContent = $('live').textContent === text ? text + '\u00a0' : text;
  const toast = $('toast');
  toast.textContent = text;
  toast.classList.remove('show');
  void toast.offsetWidth; // restart the CSS animation
  toast.classList.add('show');
}

function updateDom() {
  setText($('coins'), String(Math.floor(g.coins)));
  setText($('leaks'), `${g.leaks}/${DATA.rules.maxLeaks}`);
  setText($('wave'), `Wave ${Math.min(g.wave + 1, WAVES)}/${WAVES}`);
  for (const s of shop) {
    setAttr(s.b, 'aria-pressed', String(armed === s.kind));
    s.b.classList.toggle('poor', g.coins < s.cost);
  }
  const cost = selected ? upgradeCost(selected) : null;
  setText(upgradeText, !selected ? 'Tap a tower to upgrade'
    : cost === null ? `${DATA.towers[selected.kind].name}: Max level` : `Upgrade ${DATA.towers[selected.kind].name}`);
  if (upgradeCostRow.hidden !== (cost === null)) upgradeCostRow.hidden = cost === null;
  if (cost !== null) setText(upgradeCostRow.lastElementChild, String(cost));
  if (upgrade.disabled !== (cost === null)) upgrade.disabled = cost === null;
  upgrade.classList.toggle('poor', cost !== null && g.coins < cost);
  const running = g.phase === 'wave';
  setText($('start'), running ? `Wave ${g.wave + 1} running` : `Start wave ${Math.min(g.wave + 1, WAVES)}`);
  if ($('start').disabled !== (g.phase !== 'build')) $('start').disabled = g.phase !== 'build';
}

// --- best result and overlay
function loadBest() {
  try {
    const b = JSON.parse(localStorage.getItem(DATA.storage.best));
    if (b && Number.isInteger(b.waves) && Number.isInteger(b.leaks) && b.waves >= 0 && b.waves <= WAVES && b.leaks >= 0) return b;
  } catch (e) {}
  return null;
}
let best = loadBest();
function showBest() {
  setText($('best'), best ? `Best: ${best.waves}/${WAVES} waves, ${best.leaks} leaked` : 'Best: none yet');
}

function endGame() {
  const result = { waves: g.wave, leaks: g.leaks };
  best = loadBest() || best; // another tab may have saved a better one
  if (!best || result.waves > best.waves || (result.waves === best.waves && result.leaks < best.leaks)) {
    best = result;
    try { localStorage.setItem(DATA.storage.best, JSON.stringify(best)); } catch (e) {}
  }
  drags.clear();
  armed = selected = null;
  setText($('title'), g.phase === 'won' ? 'You held the line' : 'The line broke');
  setText($('line'), `Waves cleared: ${g.wave}/${WAVES}. Leaked: ${g.leaks}/${DATA.rules.maxLeaks}.`);
  setText($('play'), 'Play again');
  showBest();
  $('game').inert = true;
  $('overlay').hidden = false;
  $('play').focus();
}

$('play').onclick = () => {
  g = createGame();
  drags.clear();
  armed = selected = null;
  lastWave = acc = 0;
  $('overlay').hidden = true;
  $('game').inert = false;
};

// --- input
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}

// The finger's position along a rail in t units, not clamped to the rail ends.
function fingerT(rail, p) {
  const [x1, y1, x2, y2] = rails[rail];
  const dx = x2 - x1, dy = y2 - y1;
  return ((p.x - x1) * dx + (p.y - y1) * dy) / (dx * dx + dy * dy) * railLength(rail);
}

function beginDrag(id, tower, p) {
  selected = tower;
  armed = null;
  drags.set(id, { tower, offset: fingerT(tower.rail, p) - tower.t, moved: 0 });
  canvas.setPointerCapture(id);
}

function place(id, p) {
  const near = rails.map((r, i) => ({ i, spot: nearestOnRail(i, p.x, p.y) }))
    .filter((r) => r.spot.distance <= DATA.input.railRadius)
    .sort((a, b) => a.spot.distance - b.spot.distance);
  if (!near.length) { armed = selected = null; return; }
  for (const { i, spot } of near) {
    const t = freeSpot(g, i, spot.t);
    if (t === null) continue;
    const tower = buyTower(g, armed, i, t);
    if (tower) beginDrag(id, tower, p);
    else say('Not enough coins');
    return;
  }
  say('No room. Drag towers apart or use another rail');
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const p = toWorld(e);
  const held = new Set([...drags.values()].map((d) => d.tower));
  let hit = null, dist = DATA.input.grabRadius;
  for (const tower of g.towers) {
    const d = Math.hypot(tower.x - p.x, tower.y - p.y);
    if (d <= dist && !held.has(tower)) { hit = tower; dist = d; }
  }
  if (armed) place(e.pointerId, p);
  else if (hit) beginDrag(e.pointerId, hit, p);
  else selected = null;
});

canvas.addEventListener('pointermove', (e) => {
  const drag = drags.get(e.pointerId);
  if (!drag) return;
  const { tower } = drag;
  const from = railPoint(tower.rail, tower.t);
  moveTower(g, tower, fingerT(tower.rail, toWorld(e)) - drag.offset);
  const to = railPoint(tower.rail, tower.t);
  drag.moved += Math.hypot(to.x - from.x, to.y - from.y);
  if (drag.moved >= DATA.sound.dragEvery) {
    drag.moved %= DATA.sound.dragEvery;
    playSound('drag');
  }
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, (e) => drags.delete(e.pointerId));
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { if (e.key === 'Escape') armed = selected = null; });

// --- drawing, in world units
new ResizeObserver(() => {
  canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
  canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  draw(1); // resizing clears the canvas
}).observe(canvas);

function circle(x, y, radius, fill, stroke, width) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function draw(alpha) {
  const look = DATA.look;
  const at = (o) => ({ x: o.px + (o.x - o.px) * alpha, y: o.py + (o.y - o.py) * alpha });
  const sx = canvas.width / W, sy = canvas.height / H;
  ctx.imageSmoothingQuality = 'high';

  // Terrain is drawn on whole screen pixels, or thin seams show between tiles.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const c of cells) {
    const x = Math.round(c.x * sx), y = Math.round(c.y * sy);
    const w = Math.round((c.x + TILE) * sx) - x, h = Math.round((c.y + TILE) * sy) - y;
    ctx.drawImage(sprite('tiles/ground.png'), x, y, w, h);
    if (c.key) ctx.drawImage(sprite(c.key), x, y, w, h);
  }
  ctx.setTransform(sx, 0, 0, sy, 0, 0);

  for (const [x1, y1, x2, y2] of rails) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
    ctx.beginPath();
    ctx.rect(0, -TILE / 2, length, TILE);
    ctx.clip();
    for (let d = 0; d < length; d += TILE) ctx.drawImage(sprite('ui/rail.png'), d, -TILE / 2, TILE + 1, TILE); // +1 hides the seam
    ctx.restore();
  }

  const ranged = new Set([...drags.values()].map((d) => d.tower));
  if (selected) ranged.add(selected);
  for (const t of ranged) {
    const p = at(t);
    circle(p.x, p.y, DATA.towers[t.kind].levels[t.level].range, look.range.fill, look.range.stroke, look.range.width);
  }

  for (const e of g.enemies) {
    const p = at(e), size = DATA.assets[`enemies/${e.kind}.png`].size;
    const image = sprite(`enemies/${e.kind}.png`);
    ctx.save();
    ctx.translate(p.x, p.y);
    if (e.left && image.isArt) ctx.scale(-1, 1); // art faces right; a placeholder's name must stay readable
    ctx.drawImage(image, -size / 2, -size / 2, size, size);
    ctx.restore();
    if (e.hp < e.maxHp) {
      const bar = look.hpBar, x = p.x - bar.width / 2, y = p.y - bar.lift;
      ctx.fillStyle = bar.back;
      ctx.fillRect(x, y, bar.width, bar.height);
      ctx.fillStyle = bar.fill;
      ctx.fillRect(x, y, bar.width * Math.max(0, e.hp / e.maxHp), bar.height);
    }
    if (e.slowLeft > 0) circle(p.x, p.y, look.slowed.radius, null, look.slowed.color, look.slowed.width);
  }

  for (const t of g.towers) {
    const p = at(t), level = look.levels[t.level];
    const size = DATA.assets[`towers/${t.kind}.png`].size * level.scale;
    ctx.drawImage(sprite(`towers/${t.kind}.png`), p.x - size / 2, p.y - size / 2, size, size);
    if (level.ring) circle(p.x, p.y, (size - look.ringWidth) / 2, null, level.ring, look.ringWidth);
    for (let i = 0; i < level.pips; i++) {
      circle(p.x + (i - (level.pips - 1) / 2) * look.pipGap, p.y + size / 2, look.pipSize, level.ring, look.pipOutline.color, look.pipOutline.width);
    }
  }

  for (const s of g.shots) {
    const p = at(s);
    circle(p.x, p.y, DATA.towers[s.kind].shotSize, DATA.towers[s.kind].shotColor);
  }

  for (const f of g.fx) {
    const { time, color } = look[f.type];
    const k = Math.min(1, f.age / time);
    ctx.globalAlpha = 1 - k;
    circle(f.x, f.y, f.radius * k, null, color, look.fxLine);
    ctx.globalAlpha = (1 - k) * look.fxFill;
    circle(f.x, f.y, f.radius * k, color);
    ctx.globalAlpha = 1;
  }

  if (armed) {
    ctx.lineCap = 'round';
    rails.forEach(([x1, y1, x2, y2], i) => {
      const style = freeSpot(g, i, 0) === null ? look.railFull : look.railOpen;
      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });
  }
}

// --- the loop
function frame(now) {
  requestAnimationFrame(frame);
  const playing = $('overlay').hidden;
  const { step: dt, maxFrame } = DATA.loop;
  if (playing && last !== null) acc += Math.min((now - last) / 1000, maxFrame);
  last = now;
  while (acc >= dt) { step(g, dt); acc -= dt; }
  for (const name of g.events) playSound(name);
  g.events.length = 0;
  if (g.wave > lastWave) { say(`Wave ${g.wave} cleared`); lastWave = g.wave; }
  draw(playing ? acc / dt : 1);
  updateDom();
  if (playing && (g.phase === 'won' || g.phase === 'lost')) endGame();
}

showBest();
$('play').focus();
requestAnimationFrame(frame);
