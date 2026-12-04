export const prefix = 'nyxie/';
export const feeds = ['telemetry', 'distance', 'movement', 'obstacle', 'status'];
export type Direction = 'F' | 'B' | 'L' | 'R';
export type Readings = Partial<Record<'distance' | 'movement' | 'obstacle' | 'danger_level' | 'automatic_action' | 'mode' | 'trapped' | 'status', string>>;

export function decode(topic: string, raw: string): Readings {
  if (!topic.startsWith(prefix)) return {};
  const feed = topic.slice(prefix.length);
  if (!feeds.includes(feed)) return {};
  let data: Record<string, unknown>;
  if (feed === 'telemetry') {
    try { data = JSON.parse(raw); } catch { return {}; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  } else data = { [feed]: raw };
  const result: Readings = {};
  for (const key of ['distance','movement','obstacle','danger_level','automatic_action','mode','trapped','status'] as const) {
    if (!(key in data)) continue;
    const v = data[key];
    const s = ['boolean','string','number'].includes(typeof v) ? String(v).trim() : '';
    if (key === 'distance') result[key] = s && Number.isFinite(Number(s)) && Number(s) >= 0 ? s : 'Unavailable';
    else if (key === 'obstacle' || key === 'trapped') result[key] = /^(true|1|yes|detected|trapped)$/i.test(s) ? 'Yes' : /^(false|0|no|clear)$/i.test(s) ? 'No' : 'Unknown';
    else result[key] = s || 'Unknown';
  }
  return result;
}

export function createHold(send: (cmd: Direction | 'S') => boolean) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let held: Direction | undefined;
  function cancel() {
    clearInterval(timer);
    timer = undefined;
    held = undefined;
  }
  return {
    cancel,
    press(cmd: Direction) {
      cancel();
      if (!send(cmd)) return;
      held = cmd;
      timer = setInterval(() => { if (!send(cmd)) cancel(); }, 100);
    },
    stop(cmd?: Direction) {
      if (cmd && held !== cmd) return;
      cancel();
      send('S');
    },
  };
}
