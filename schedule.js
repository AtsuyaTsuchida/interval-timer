// 運動と休憩を交互に繰り返す計算。最後の回の休憩は行わない。
// config = { rounds, work, rest }（work / rest は秒）

export function totalSeconds(c) {
  return c.rounds * c.work + Math.max(c.rounds - 1, 0) * c.rest;
}

// 開始からの経過秒に対する現在位置。終わっていれば null。
export function position(c, elapsed) {
  const t = Math.max(0, elapsed);
  if (c.rounds <= 0 || t >= totalSeconds(c)) return null;
  const cycle = c.work + c.rest;
  const index = Math.min(Math.floor(t / cycle), c.rounds - 1);
  const within = t - index * cycle;
  if (within < c.work) {
    return { phase: 'work', round: index + 1, remaining: c.work - within };
  }
  return { phase: 'rest', round: index + 1, remaining: cycle - within };
}

// 画面に出す残り秒（切り上げ。30 → 30、29.1 → 30、0.2 → 1）
export function displaySeconds(p) {
  return Math.ceil(p.remaining);
}

// 310 → "5:10"
export function formatMinutes(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
