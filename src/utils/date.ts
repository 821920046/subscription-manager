/**
 * 日期 / 时区工具
 *
 * 设计要点（第一性原则）：
 * - Cloudflare Workers 运行在 UTC；`new Date()` 本身是一个绝对时刻（时区无关）。
 * - “还剩多少天到期”属于日历天数计算，必须在用户配置的时区下按自然日（午夜到午夜）比较，
 *   否则对于非 UTC 用户会出现±1 天的偏差（例如本应“今天到期”却显示“明天”）。
 * - 时区换算只有一处实现（`utils/timezone.ts` 的 `getZonedParts`），本文件只做日历运算。
 */

import { getZonedParts } from './timezone';

/**
 * 获取当前绝对时刻。
 * 时区转换统一在具体的日历计算/格式化环节处理，这里只返回真实时刻。
 */
export function getCurrentTimeInTimezone(_timezone = 'UTC'): Date {
  return new Date();
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 某个时刻在指定时区下的自然日，表示为「UTC 午夜的毫秒数」。
 *
 * 关键：时区换算统一走 `utils/timezone.ts` 的 `getZonedParts`，那里对
 * `Intl.DateTimeFormat` 做了实例缓存。
 *
 * 为什么这很重要：`new Intl.DateTimeFormat()` 单次约 0.093 ms，而真正的
 * `formatToParts` 只要 0.005 ms —— 95% 的开销花在重复初始化 ICU 数据上。
 * 早期实现在每条订阅上新建两个 formatter，导致 200 条订阅的日期差要 40 ms，
 * 直接把免费档 10 ms 的 CPU 预算撑爆。
 */
function ymdToDayMs(time: string | number | Date, timezone: string): number {
  const parts = getZonedParts(new Date(time), timezone);
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

/**
 * 以“时区本地自然日”为单位计算 target 相对于 base 的天数差。
 * 返回正数表示 target 在 base 之后。
 *
 * 单条调用场景（零散比较）用这个；批量场景请用 `createDayDiffer`，
 * 它把 base 的换算提到循环外，只算一次。
 */
export function dayDiffInTimezone(
  target: string | number | Date,
  base: string | number | Date,
  timezone = 'UTC'
): number {
  return Math.round((ymdToDayMs(target, timezone) - ymdToDayMs(base, timezone)) / DAY_MS);
}

/**
 * 创建批量日期差函数：`base` 只换算一次，返回的函数可对任意多条订阅复用。
 *
 * 列表页与定时提醒都是「同一个 base（现在）、N 个 target（各订阅到期日）」，
 * 用这个可以把 base 侧的时区换算从 O(N) 降到 O(1)。
 */
export function createDayDiffer(
  base: string | number | Date,
  timezone = 'UTC'
): (target: string | number | Date) => number {
  const baseDayMs = ymdToDayMs(base, timezone);
  return (target) => Math.round((ymdToDayMs(target, timezone) - baseDayMs) / DAY_MS);
}

export function formatTimeInTimezone(
  time: string | number | Date,
  timezone = 'UTC',
  format = 'full'
): string {
  try {
    const date = new Date(time);
    if (format === 'date') {
      return date.toLocaleDateString('zh-CN', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } else if (format === 'datetime') {
      return date.toLocaleString('zh-CN', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    }
    return date.toLocaleString('zh-CN', { timeZone: timezone });
  } catch (error) {
    console.error('时间格式化错误:', error instanceof Error ? error.message : error);
    return new Date(time).toISOString();
  }
}

export function getTimezoneOffset(timezone = 'UTC'): number {
  try {
    const now = new Date();
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = dtf.formatToParts(now);
    const get = (type: string): number => Number(parts.find((x) => x.type === type)?.value);
    let hour = get('hour');
    // Intl 在部分环境中可能把午夜输出为 24
    if (hour === 24) hour = 0;
    const target = Date.UTC(
      get('year'),
      get('month') - 1,
      get('day'),
      hour,
      get('minute'),
      get('second')
    );
    const utc = now.getTime();
    return Math.round((target - utc) / (1000 * 60 * 60));
  } catch (error) {
    console.error('获取时区偏移量错误:', error instanceof Error ? error.message : error);
    return 0;
  }
}

export function formatTimezoneDisplay(timezone = 'UTC'): string {
  try {
    const offset = getTimezoneOffset(timezone);
    const offsetStr = offset >= 0 ? `+${offset}` : `${offset}`;
    const timezoneNames: { [key: string]: string } = {
      UTC: '世界标准时间',
      'Asia/Shanghai': '中国标准时间',
      'Asia/Hong_Kong': '香港时间',
      'Asia/Taipei': '台北时间',
      'Asia/Singapore': '新加坡时间',
      'Asia/Tokyo': '日本时间',
      'Asia/Seoul': '韩国时间',
      'America/New_York': '美国东部时间',
      'America/Los_Angeles': '美国太平洋时间',
      'America/Chicago': '美国中部时间',
      'America/Denver': '美国山地时间',
      'Europe/London': '英国时间',
      'Europe/Paris': '巴黎时间',
      'Europe/Berlin': '柏林时间',
      'Europe/Moscow': '莫斯科时间',
      'Australia/Sydney': '悉尼时间',
      'Australia/Melbourne': '墨尔本时间',
      'Pacific/Auckland': '奥克兰时间',
    };
    const timezoneName = timezoneNames[timezone] || timezone;
    return `${timezoneName} (UTC${offsetStr})`;
  } catch (error) {
    console.error('格式化时区显示失败:', error instanceof Error ? error.message : error);
    return timezone;
  }
}
