let audioCtx = null, master = null, music = null, musicWarned = false, muted = false;
const lastPlayed = {};
try { muted = localStorage.getItem(DATA.storage.mute) === '1'; } catch (e) {}

function warnMusic() {
  if (!musicWarned) console.warn('Music unavailable: ' + DATA.sound.music);
  musicWarned = true;
}

function syncMusic() {
  if (!music) return;
  if (muted || document.hidden) music.pause();
  else if (music.paused && !music.error) music.play().catch(warnMusic);
}

// Call from a user gesture only (iOS Safari).
function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!audioCtx && Ctx) {
    audioCtx = new Ctx();
    master = audioCtx.createGain();
    master.gain.value = muted ? 0 : DATA.sound.volume;
    master.connect(audioCtx.destination);
  }
  if (audioCtx && audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
  if (!music) {
    music = new Audio(DATA.sound.music);
    music.loop = true;
    music.volume = DATA.sound.musicVolume;
    music.onerror = warnMusic;
  }
  syncMusic();
}

function setMuted(value) {
  muted = value;
  try { localStorage.setItem(DATA.storage.mute, muted ? '1' : '0'); } catch (e) {}
  if (master) master.gain.value = muted ? 0 : DATA.sound.volume;
  syncMusic();
}

function playSound(name) {
  const fx = DATA.sound.effects[name];
  if (!fx || muted || !audioCtx || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  if (now - lastPlayed[name] < fx.every) return;
  lastPlayed[name] = now;
  const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
  osc.type = fx.wave;
  osc.frequency.setValueAtTime(fx.from, now);
  osc.frequency.exponentialRampToValueAtTime(fx.to, now + fx.time);
  gain.gain.setValueAtTime(fx.gain, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + fx.time);
  osc.connect(gain).connect(master);
  osc.start(now);
  osc.stop(now + fx.time);
}

document.addEventListener('visibilitychange', syncMusic);
// pointerup and click too: a touch pointerdown does not count as a user gesture everywhere.
for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) document.addEventListener(type, unlockAudio, true);
