/**
 * 时区换算与"下一次提醒时刻"计算
 *
 * 设计要点：
 * - Workers 运行在 UTC，`Date` 是绝对时刻。提醒时刻（HH:mm）属于"某个时区的墙上时间"，
 *   因此需要把"本地 HH:mm"换算回绝对时刻，才能精确 `setAlarm()`。
 * - 只用 `Intl.DateTimeFormat` 做时区换算（不引入时区库）：先猜一个 UTC 时刻，
 *   取该时刻在目标时区的偏移量修正，再迭代一次以覆盖夏令时切换日。
 * - `Intl.DateTimeFormat` 实例按需缓存：定时任务与页面渲染会高频调用，构造开销不低。
 */

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** 取某个绝对时刻在指定时区下的墙上时间；时区非法时回退到 UTC。 */
export function getZonedParts(instant: number | Date, timeZone: string): ZonedParts {
  const date = typeof instant === 'number' ? new Date(instant) : instant;
  try {
    const parts = getFormatter(timeZone).formatToParts(date);
    const pick = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return {
      year: pick('year'),
      month: pick('month'),
      day: pick('day'),
      // 个别环境把午夜格式化为 24
      hour: pick('hour') % 24,
      minute: pick('minute'),
      second: pick('second'),
    };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
    };
  }
}

/** 指定时刻上，目标时区相对 UTC 的偏移量（毫秒，东为正）。 */
export function getTimeZoneOffsetMs(instant: number, timeZone: string): number {
  const p = getZonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** 把"某时区的墙上时间"换算为绝对时刻（毫秒）。 */
export function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  // 两次迭代足以覆盖夏令时切换带来的偏移跳变
  let offset = getTimeZoneOffsetMs(guess, timeZone);
  let utc = guess - offset;
  offset = getTimeZoneOffsetMs(utc, timeZone);
  utc = guess - offset;
  return utc;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 当前时刻在该时区下的 `HH:mm`。 */
export function currentSlot(timeZone: string, instant: number = Date.now()): string {
  const p = getZonedParts(instant, timeZone);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** 该时刻在目标时区下的自然日（`YYYY-MM-DD`），用于幂等标记。 */
export function zonedDateKey(timeZone: string, instant: number): string {
  const p = getZonedParts(instant, timeZone);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function parseSlot(slot: string): { hour: number; minute: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(slot);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/** 严格晚于 `afterMs` 的下一个该 `HH:mm` 时刻。 */
export function nextInstantForSlot(slot: string, timeZone: string, afterMs: number): number | null {
  const parsed = parseSlot(slot);
  if (!parsed) return null;

  const base = getZonedParts(afterMs, timeZone);
  for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
    const at = zonedToUtc(
      base.year,
      base.month,
      base.day + dayOffset,
      parsed.hour,
      parsed.minute,
      timeZone
    );
    if (at > afterMs) return at;
  }
  return null;
}

/** 一组提醒时刻中，严格晚于 `afterMs` 的最近一次触发。 */
export function nextReminderInstant(
  slots: string[],
  timeZone: string,
  afterMs: number
): { at: number; slot: string } | null {
  let best: { at: number; slot: string } | null = null;
  for (const slot of slots) {
    const at = nextInstantForSlot(slot, timeZone, afterMs);
    if (at === null) continue;
    if (!best || at < best.at) best = { at, slot };
  }
  return best;
}

/**
 * 过去 `windowMs` 内已经到点的提醒时刻（含恰好到点）。
 * 用于 alarm 迟到后的补发：迟到不超过窗口仍按原时刻发，避免"跨分钟即漏发"。
 */
export function slotsWithinWindow(
  slots: string[],
  timeZone: string,
  nowMs: number,
  windowMs: number
): Array<{ slot: string; at: number }> {
  const hits: Array<{ slot: string; at: number }> = [];
  for (const slot of slots) {
    const parsed = parseSlot(slot);
    if (!parsed) continue;
    const base = getZonedParts(nowMs, timeZone);
    for (let dayOffset = -1; dayOffset <= 0; dayOffset++) {
      const at = zonedToUtc(
        base.year,
        base.month,
        base.day + dayOffset,
        parsed.hour,
        parsed.minute,
        timeZone
      );
      const delta = nowMs - at;
      if (delta >= 0 && delta <= windowMs) {
        hits.push({ slot, at });
        break;
      }
    }
  }
  // 越接近现在的越靠后
  hits.sort((a, b) => a.at - b.at);
  return hits;
}
