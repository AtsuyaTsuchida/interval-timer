import { totalSeconds, position, displaySeconds, formatMinutes } from './schedule.js';

const $ = (id) => document.getElementById(id);
const screens = { setup: $('setup'), run: $('run'), done: $('done') };

// ---- 設定（端末に保存。保存できない環境でも動く） ----
const STORE_KEY = 'interval-timer-settings';
const CHOICES = Array.from({ length: 36 }, (_, i) => (i + 1) * 5); // 5〜180秒

function loadSettings() {
  const fallback = { rounds: 8, work: 30, rest: 10 };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!saved) return fallback;
    return {
      rounds: clamp(Math.round(saved.rounds), 1, 99) || fallback.rounds,
      work: CHOICES.includes(saved.work) ? saved.work : fallback.work,
      rest: CHOICES.includes(saved.rest) ? saved.rest : fallback.rest,
    };
  } catch {
    return fallback;
  }
}
function saveSettings() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch {}
}
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

let settings = loadSettings();

// ---- 設定画面 ----
for (const [sel, key] of [[$('workSel'), 'work'], [$('restSel'), 'rest']]) {
  for (const s of CHOICES) sel.add(new Option(`${s} 秒`, s));
  sel.addEventListener('change', () => {
    settings[key] = Number(sel.value);
    saveSettings();
    renderSetup();
  });
}

function renderSetup() {
  $('rounds').textContent = settings.rounds;
  $('workLabel').textContent = `${settings.work}秒`;
  $('restLabel').textContent = `${settings.rest}秒`;
  $('workSel').value = settings.work;
  $('restSel').value = settings.rest;
  $('total').textContent = `合計 ${formatMinutes(totalSeconds(settings))}`;
}

// −/＋ は長押しで連続して増減する
function holdToRepeat(button, delta) {
  let delay = null, repeat = null;
  const step = () => {
    const next = clamp(settings.rounds + delta, 1, 99);
    if (next === settings.rounds) return;
    settings.rounds = next;
    saveSettings();
    renderSetup();
  };
  const end = () => { clearTimeout(delay); clearInterval(repeat); delay = repeat = null; };
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    end();
    step();
    delay = setTimeout(() => { repeat = setInterval(step, 80); }, 400);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(ev, end);
  // キーボード操作（pointer を伴わない click）
  button.addEventListener('click', (e) => { if (e.detail === 0) step(); });
}
holdToRepeat($('minus'), -1);
holdToRepeat($('plus'), +1);

// ---- 音（Web Audio の短いビープ） ----
let audio = null;
function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    // iOS は最初の操作の中で一度鳴らすと以後も鳴る
    beep(440, 0.01, 0.0001);
  } catch {}
}
function beep(freq, duration, volume = 0.3, delay = 0) {
  if (!audio) return;
  const t = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}
const cue = {
  countdown: () => beep(880, 0.09, 0.25),
  work: () => { beep(1320, 0.12); beep(1320, 0.25, 0.3, 0.16); },
  rest: () => beep(660, 0.4, 0.3),
  done: () => { beep(880, 0.15, 0.3); beep(1100, 0.15, 0.3, 0.18); beep(1320, 0.45, 0.3, 0.36); },
};

// ---- 画面のスリープ防止 ----
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {}
}

// ---- タイマー本体。時刻は開始時刻からの差で求める ----
const timer = {
  status: 'idle', // idle | running | paused | done
  config: null,
  startedAt: 0,   // running 中の基準時刻 (ms)
  pausedElapsed: 0,
  pos: null,
  lastSecond: null,
  interval: null,
};

function elapsed() {
  return timer.status === 'running' ? (performance.now() - timer.startedAt) / 1000 : timer.pausedElapsed;
}

function start() {
  unlockAudio();
  timer.config = { ...settings };
  timer.pausedElapsed = 0;
  timer.startedAt = performance.now();
  timer.status = 'running';
  timer.pos = position(timer.config, 0);
  timer.lastSecond = displaySeconds(timer.pos);
  cue.work();
  run();
  render();
}

function pause() {
  timer.pausedElapsed = elapsed();
  timer.status = 'paused';
  halt();
  render();
}

function resume() {
  unlockAudio();
  timer.startedAt = performance.now() - timer.pausedElapsed * 1000;
  timer.status = 'running';
  run();
  render();
}

function stop() {
  halt();
  timer.status = 'idle';
  timer.pos = null;
  render();
}

function run() {
  clearInterval(timer.interval);
  timer.interval = setInterval(tick, 50);
  keepAwake(true);
}

function halt() {
  clearInterval(timer.interval);
  timer.interval = null;
  keepAwake(false);
}

function tick() {
  const next = position(timer.config, elapsed());
  if (!next) {
    halt();
    timer.status = 'done';
    timer.pos = null;
    cue.done();
    render();
    return;
  }
  const second = displaySeconds(next);
  const prev = timer.pos;
  if (prev && (prev.phase !== next.phase || prev.round !== next.round)) {
    cue[next.phase]();
  } else if (second !== timer.lastSecond && second >= 1 && second <= 3) {
    cue.countdown();
  }
  timer.lastSecond = second;
  timer.pos = next;
  renderRun();
}

// ---- 描画 ----
function show(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

function render() {
  const s = timer.status;
  document.body.className = '';
  if (s === 'idle') {
    show('setup');
    renderSetup();
    return;
  }
  if (s === 'done') {
    show('done');
    document.body.classList.add('done');
    $('summary').textContent = `${timer.config.rounds}回 · ${formatMinutes(totalSeconds(timer.config))}`;
    return;
  }
  show('run');
  if (s === 'paused') document.body.classList.add('paused');
  // SVG 要素には hidden プロパティが無いので属性で切り替える
  $('pauseIcon').toggleAttribute('hidden', s === 'paused');
  $('playIcon').toggleAttribute('hidden', s !== 'paused');
  $('pause').setAttribute('aria-label', s === 'paused' ? '再開' : '一時停止');
  renderRun();
}

function renderRun() {
  const p = timer.pos;
  if (!p) return;
  document.body.classList.toggle('work', p.phase === 'work');
  document.body.classList.toggle('rest', p.phase === 'rest');
  $('phase').textContent = p.phase === 'work' ? '運動' : '休憩';
  const sec = String(displaySeconds(p));
  const el = $('seconds');
  if (el.textContent !== sec) {
    el.textContent = sec;
    el.style.setProperty('--n', Math.max(sec.length, 2));
    el.setAttribute('aria-label', `残り ${sec} 秒`);
  }
  $('round').textContent = `${p.round} / ${timer.config.rounds}`;
}

// ---- 操作 ----
$('start').addEventListener('click', start);
$('pause').addEventListener('click', () => (timer.status === 'paused' ? resume() : pause()));
$('stop').addEventListener('click', () => { $('confirm').hidden = false; });
$('confirmStop').addEventListener('click', () => { $('confirm').hidden = true; stop(); });
$('confirmCancel').addEventListener('click', () => { $('confirm').hidden = true; });
$('confirm').addEventListener('click', (e) => { if (e.target === $('confirm')) $('confirm').hidden = true; });
$('done').addEventListener('click', () => { if (timer.status === 'done') stop(); });

// 画面に戻ってきたら、スリープ防止をかけ直して表示を追いつかせる
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && timer.status === 'running') {
    keepAwake(true);
    tick();
  }
});

render();

// オフラインでも開けるようにする
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// 確認用（ブラウザの開発者ツールから）
window.__timer = timer;
