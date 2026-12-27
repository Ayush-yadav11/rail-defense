// Every number in the game lives here. World units: the map is 1024 x 1344 and scales to fit the screen.
const DATA = {
  map: {
    width: 1024,
    height: 1344,
    tile: 64,
    // Corner points of the one path. First is the spawn, last is the exit, both just off the map.
    path: [[-32, 160], [864, 160], [864, 480], [160, 480], [160, 1120], [480, 1120], [480, 800], [864, 800], [864, 1376]],
    // Each rail is [x1, y1, x2, y2]. Tower centres stay on this segment.
    // Keep every rail at least 96 from the path and at least 256 long, so three towers fit.
    // Lengths are whole tiles (multiples of 64), so the rail art never ends in a cut tile.
    rails: [
      [128, 320, 704, 320],
      [320, 608, 320, 992],
      [512, 640, 896, 640],
      [672, 928, 672, 1248],
      [96, 1248, 480, 1248],
    ],
    towersPerRail: 3,
    towerSpacing: 128,
  },

  rules: {
    startCoins: 120,
    maxLeaks: 20,
    minDamage: 1, // a hit always does at least this much, whatever the armour
  },

  // levels[0] is the tower as bought, levels[1] and [2] are the two upgrades. cost is what that level costs.
  // Seconds for cooldown and slowTime. slow is the speed an enemy keeps: 0.6 means 60 %.
  towers: {
    arrow: {
      name: 'Arrow', shotSpeed: 900, shotSize: 7, shotColor: '#fff2b0',
      levels: [
        { cost: 50, range: 190, damage: 9, cooldown: 0.45 },
        { cost: 60, range: 200, damage: 14, cooldown: 0.4 },
        { cost: 120, range: 215, damage: 23, cooldown: 0.34 },
      ],
    },
    cannon: {
      name: 'Cannon', shotSpeed: 520, shotSize: 14, shotColor: '#20242c',
      levels: [
        { cost: 110, range: 200, damage: 28, cooldown: 1.7, splash: 70 },
        { cost: 110, range: 210, damage: 44, cooldown: 1.6, splash: 78 },
        { cost: 200, range: 225, damage: 72, cooldown: 1.5, splash: 88 },
      ],
    },
    // Frost has no shot. Each pulse hits everything in range.
    frost: {
      name: 'Frost',
      levels: [
        { cost: 70, range: 185, damage: 2, cooldown: 0.8, slow: 0.65, slowTime: 1 },
        { cost: 65, range: 200, damage: 4, cooldown: 0.8, slow: 0.52, slowTime: 1.1 },
        { cost: 120, range: 215, damage: 7, cooldown: 0.8, slow: 0.4, slowTime: 1.2 },
      ],
    },
  },

  // armor is taken off every hit, so many small hits do little to an armoured enemy.
  enemies: {
    basic: { hp: 40, speed: 100, armor: 0, reward: 6 },
    fast: { hp: 24, speed: 185, armor: 0, reward: 4 },
    armored: { hp: 120, speed: 62, armor: 6, reward: 13 },
  },

  // at: seconds after the wave starts. gap: seconds between enemies in the group. hp: multiplies enemy hp.
  waves: [
    // 1. Learn to place.
    { hp: 1, bonus: 20, groups: [{ kind: 'basic', count: 8, at: 0, gap: 1.5 }] },
    // 2. Same, closer together.
    { hp: 1.05, bonus: 24, groups: [{ kind: 'basic', count: 13, at: 0, gap: 1.1 }] },
    // 3. First runners: one spot is not enough, start dragging.
    { hp: 1.3, bonus: 28, groups: [{ kind: 'basic', count: 8, at: 0, gap: 1.2 }, { kind: 'fast', count: 8, at: 7, gap: 0.8 }] },
    // 4. First armour: arrows alone feel weak.
    { hp: 1.6, bonus: 32, groups: [{ kind: 'armored', count: 4, at: 0, gap: 3 }, { kind: 'basic', count: 10, at: 5, gap: 1 }] },
    // 5. Runner rush.
    { hp: 2.4, bonus: 36, groups: [{ kind: 'fast', count: 12, at: 0, gap: 0.6 }, { kind: 'fast', count: 12, at: 13, gap: 0.5 }] },
    // 6. A breather that pays for upgrades.
    { hp: 3.1, bonus: 48, groups: [{ kind: 'basic', count: 20, at: 0, gap: 0.8 }] },
    // 7. Armour in front, runners overtake it.
    { hp: 3.3, bonus: 48, groups: [{ kind: 'armored', count: 8, at: 0, gap: 2 }, { kind: 'fast', count: 14, at: 12, gap: 0.6 }] },
    // 8. All three at once.
    { hp: 4, bonus: 56, groups: [{ kind: 'basic', count: 16, at: 0, gap: 0.8 }, { kind: 'armored', count: 7, at: 4, gap: 2 }, { kind: 'fast', count: 14, at: 16, gap: 0.5 }] },
    // 9. Armour wall.
    { hp: 4.5, bonus: 64, groups: [{ kind: 'armored', count: 16, at: 0, gap: 1.4 }, { kind: 'basic', count: 12, at: 10, gap: 0.8 }] },
    // 10. Everything, in two pushes.
    { hp: 6.6, bonus: 0, groups: [
      { kind: 'basic', count: 16, at: 0, gap: 0.7 }, { kind: 'armored', count: 8, at: 3, gap: 1.6 }, { kind: 'fast', count: 14, at: 14, gap: 0.45 },
      { kind: 'armored', count: 10, at: 26, gap: 1.3 }, { kind: 'fast', count: 18, at: 34, gap: 0.4 },
    ] },
  ],

  loop: {
    step: 1 / 60, // seconds of simulation per tick
    maxFrame: 0.25, // a longer pause (hidden tab) is dropped, not caught up
  },

  input: {
    grabRadius: 80, // how far from a tower's centre a finger still grabs it
    railRadius: 110, // how far from a rail a tap still places on it
  },

  // Sprite files, under assets/. size is the square box it draws into, color is for the placeholder.
  // -l2 and -l3 are the tower after its first and second upgrade.
  assets: {
    'towers/arrow.png': { size: 128, color: '#3f8f4f' },
    'towers/arrow-l2.png': { size: 128, color: '#3f8f4f' },
    'towers/arrow-l3.png': { size: 128, color: '#3f8f4f' },
    'towers/cannon.png': { size: 128, color: '#a8472f' },
    'towers/cannon-l2.png': { size: 128, color: '#a8472f' },
    'towers/cannon-l3.png': { size: 128, color: '#a8472f' },
    'towers/frost.png': { size: 128, color: '#3a7fb5' },
    'towers/frost-l2.png': { size: 128, color: '#3a7fb5' },
    'towers/frost-l3.png': { size: 128, color: '#3a7fb5' },
    'enemies/basic.png': { size: 64, color: '#b5642a' },
    'enemies/fast.png': { size: 64, color: '#b8a01f' },
    'enemies/armored.png': { size: 64, color: '#5d5f73' },
    'tiles/path.png': { size: 64, color: '#b59a6a' },
    'tiles/ground.png': { size: 64, color: '#3d5a3a' },
    'tiles/buildable.png': { size: 64, color: '#55794c' },
    'ui/coin.png': { size: 64, color: '#c9961a' },
    'ui/heart.png': { size: 64, color: '#c23a4b' },
    'ui/rail.png': { size: 64, color: '#7a7f8c' },
  },

  look: {
    spriteDetail: 2, // art is kept at this many pixels per world unit, enough for sharp phone screens
    railHeight: 96, // the track fills about a quarter of the art's height
    padSize: 96, // the pad at each end of a rail
    hpBar: { width: 48, height: 7, lift: 40, back: '#1b1f1b', fill: '#7be07b' }, // lift: above the enemy's centre
    slowed: { color: '#8fd3ff', width: 5, radius: 30 },
    blast: { time: 0.3, color: '#ffb347' }, // cannon splash
    pulse: { time: 0.35, color: '#8fd3ff' }, // frost pulse
    fxLine: 8,
    fxFill: 0.25, // how solid the inside of a splash or pulse is
    range: { fill: 'rgba(255,255,255,0.10)', stroke: 'rgba(255,255,255,0.65)', width: 4 },
    railOpen: { color: '#ffe27a', width: 10 }, // rail that has room while placing
    railFull: { color: '#d9534f', width: 10 },
  },

  // Each effect slides from one pitch (Hz) to another. every: shortest time between two of the same, so crowds do not roar.
  sound: {
    volume: 0.5,
    musicVolume: 0.35,
    music: 'assets/music/theme.mp3',
    dragEvery: 40, // world units dragged between two drag clicks
    effects: {
      shoot: { wave: 'square', from: 620, to: 300, time: 0.07, gain: 0.12, every: 0.05 },
      hit: { wave: 'triangle', from: 240, to: 110, time: 0.08, gain: 0.22, every: 0.05 },
      kill: { wave: 'sawtooth', from: 420, to: 70, time: 0.18, gain: 0.22, every: 0.05 },
      drag: { wave: 'sine', from: 180, to: 230, time: 0.05, gain: 0.3, every: 0.04 },
      wave: { wave: 'square', from: 260, to: 780, time: 0.45, gain: 0.22, every: 0 },
      lose: { wave: 'sawtooth', from: 330, to: 45, time: 1.2, gain: 0.35, every: 0 },
    },
  },

  storage: { best: 'rail-defense-best', mute: 'rail-defense-mute' },
};
