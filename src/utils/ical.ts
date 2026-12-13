/**
 * iCalendar 订阅源生成
 *
 * 把订阅的到期日展开成 VEVENT：
 * - 公历订阅按周期推进生成未来 N 次；
 * - 农历订阅先把每个农历到期日换算成公历，再写入 VEVENT（日历 App 不认识农历）。
 *
 * 不访问网络、不读写 KV，是纯函数，便于穷举测试。
 */

import { Subscription } from '../types';
import { lunarBiz, lunarCalendar } from './lunar';
import { addPeriodClamped } from './period';

export interface CalendarEvent {
  uid: string;
  summary: string;
  description: string;
  startDate: string; // YYYY-MM-DD
  reminderDays: number;
}

const ICAL_ESCAPE: Record<string, string> = {
  '\\': '\\\\',
  ';': '\\;',
  ',': '\\,',
  '\n': '\\n',
};

/**
 * RFC 5545 文本转义：反斜杠、分号、逗号、换行。
 * 先把回车统一成换行：裸回车会被日历客户端当成行结束，残留会破坏整个文件的结构。
 */
export function escapeIcsText(value: string): string {
  return value.replace(/\r\n?/g, '\n').replace(/[\\;,\n]/g, (ch) => ICAL_ESCAPE[ch]);
}

/** YYYY-MM-DD -> YYYYMMDD（DTSTART 用 VALUE=DATE，全天事件） */
export function toIcsDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function formatYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 展开一个订阅未来的到期日（含首个）。
 *
 * 农历分支逐次换算：solar2lunar(当前公历日) -> addLunarPeriod -> lunar2solar(下一次)。
 * 超出农历表范围时停止，不静默返回错误日期。
 */
export function expandExpiryDates(sub: Subscription, count = 12): string[] {
  const dates: string[] = [];
  let current = new Date(sub.expiryDate);
  if (Number.isNaN(current.getTime())) return dates;
  dates.push(formatYmd(current));

  const value = sub.periodValue && sub.periodValue > 0 ? Math.trunc(sub.periodValue) : 1;
  const unit = sub.periodUnit || 'month';
  // 连续推进时沿用首次到期日的"日"：1-31 → 2-28 → 3-31
  const anchorDay = current.getUTCDate();

  for (let i = 1; i < count; i++) {
    if (sub.useLunar) {
      const lunar = lunarCalendar.solar2lunar(
        current.getUTCFullYear(),
        current.getUTCMonth() + 1,
        current.getUTCDate()
      );
      if (!lunar) break;
      const next = lunarBiz.addLunarPeriod(lunar, value, unit);
      const solar = lunarBiz.lunar2solar(next);
      if (!solar) break;
      current = new Date(Date.UTC(solar.year, solar.month - 1, solar.day));
    } else {
      current = addPeriodClamped(current, unit, value, anchorDay);
    }
    dates.push(formatYmd(current));
  }
  return dates;
}

/**
 * 把订阅列表展开成日历事件（停用的订阅不进日历）。
 * defaultCurrency 是基础货币：订阅没填币种时按它显示金额。
 */
export function buildCalendarEvents(
  subscriptions: Subscription[],
  count = 12,
  defaultCurrency = 'CNY'
): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const sub of subscriptions) {
    if (sub.isActive === false) continue;
    const dates = expandExpiryDates(sub, count);
    const descriptionParts: string[] = [];
    if (sub.customType) descriptionParts.push(`类型: ${sub.customType}`);
    if (sub.country) descriptionParts.push(`运营商: ${sub.country}`);
    if (typeof sub.price === 'number') {
      const code = (sub.currency || defaultCurrency).toUpperCase();
      descriptionParts.push(`金额: ${code === 'CNY' ? '¥' : `${code} `}${sub.price}`);
    }
    if (sub.useLunar) descriptionParts.push('农历周期');
    const description = descriptionParts.join(' · ');

    for (const date of dates) {
      events.push({
        uid: `${sub.id}-${date}@subscription-manager`,
        summary: `${sub.name} 到期`,
        description,
        startDate: date,
        reminderDays: sub.reminderDays ?? 0,
      });
    }
  }
  return events;
}

/**
 * 生成 VCALENDAR 文本。
 * CRLF 换行、按到期日排序；每个事件带一个提前 N 天的 VALARM（N=0 时当天提醒）。
 */
export function buildIcs(events: CalendarEvent[], calName = '订阅到期提醒'): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//subscription-manager//Calendar//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
  ];

  const sorted = [...events].sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (const event of sorted) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `DTSTAMP:${toIcsDate(event.startDate)}T000000Z`,
      `DTSTART;VALUE=DATE:${toIcsDate(event.startDate)}`,
      `SUMMARY:${escapeIcsText(event.summary)}`,
      `DESCRIPTION:${escapeIcsText(event.description)}`,
      'BEGIN:VALARM',
      `TRIGGER:-P${Math.max(0, event.reminderDays)}D`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(event.summary)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
