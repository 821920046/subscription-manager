import { Subscription, Env } from '../types';
import { lunarBiz, lunarCalendar, LUNAR_MAX_YEAR } from '../utils/lunar';
import { getConfig } from '../utils/config';
import { getCurrentTimeInTimezone, createDayDiffer } from '../utils/date';
import { getZonedParts, zonedToUtc } from '../utils/timezone';
import { collectSlots, readSlots, writeSlots } from '../utils/reminderTimes';
import { CONFIG } from '../config/constants';

/**
 * Calculate the next expiry date based on period
 *
 * 农历分支必须按**配置时区**取日期部分再换算：`expiryDate` 存的是 UTC 零点，
 * 直接 `getFullYear()` 拿的是 UTC 日历日，对非 UTC 用户可能差一天。
 */
function calculateNextExpiryDate(
  currentExpiry: Date,
  periodValue: number,
  periodUnit: 'day' | 'month' | 'year',
  useLunar: boolean,
  targetDate: Date,
  timezone = 'UTC'
): Date {
  let nextExpiry = new Date(currentExpiry);

  // If date is already in future (>= target), no need to calculate
  if (nextExpiry >= targetDate) return nextExpiry;

  if (useLunar) {
    const zoned = getZonedParts(nextExpiry, timezone);
    let lunarData = lunarCalendar.solar2lunar(zoned.year, zoned.month, zoned.day);
    // If lunar conversion fails, return original to avoid infinite loops or errors
    if (!lunarData) return nextExpiry;

    while (nextExpiry < targetDate) {
      const nextLunar = lunarBiz.addLunarPeriod(lunarData, periodValue, periodUnit);
      const solar = lunarBiz.lunar2solar(nextLunar);
      if (!solar) break;
      // 显式用 UTC 构造：new Date(y, m, d) 依赖运行时本地时区，
      // 在非 UTC 环境（本地测试、Node 脚本）会整体偏移一天。
      nextExpiry = new Date(Date.UTC(solar.year, solar.month - 1, solar.day));
      // Update lunarData for next iteration
      lunarData = { ...nextLunar, yearStr: '', monthStr: '', dayStr: '', fullStr: '' };
    }
  } else {
    while (nextExpiry < targetDate) {
      // 同上：日期推进一律走 UTC 方法，保证与存储格式（UTC 午夜）一致
      if (periodUnit === 'day') {
        nextExpiry.setUTCDate(nextExpiry.getUTCDate() + periodValue);
      } else if (periodUnit === 'month') {
        nextExpiry.setUTCMonth(nextExpiry.getUTCMonth() + periodValue);
      } else if (periodUnit === 'year') {
        nextExpiry.setUTCFullYear(nextExpiry.getUTCFullYear() + periodValue);
      }
    }
  }
  return nextExpiry;
}

export class SubscriptionService {
  constructor(private env: Env) {}

  /**
   * 获取所有订阅。
   * 读取热路径只用 KV get（索引 + 各条目），**不在热路径使用 KV list**，
   * 以符合免费套餐“每日 1000 次 list”限制（定时任务每分钟触发时尤为关键）。
   * 仅当索引缺失（首次/迁移）时才用一次 list 重建并持久化索引。
   */
  async getAllSubscriptions(): Promise<Subscription[]> {
    if (!this.env.SUBSCRIPTIONS_KV) return [];
    const ids = await this.getOrRebuildIndexIds();
    const { subscriptions, missingIds } = await this.getByIds(ids);
    // 读时自愈：索引里有、数据已不存在的孤儿条目顺手剔除（只多 1 次写，且仅异常时发生）
    if (missingIds.length > 0) {
      const alive = new Set(ids);
      for (const id of missingIds) alive.delete(id);
      await this.env.SUBSCRIPTIONS_KV.put('subscriptions:index', JSON.stringify([...alive]));
    }
    return subscriptions;
  }

  /** 按 id 批量读取订阅（仅使用 KV get）；同时回报索引中已无数据的 id */
  private async getByIds(
    ids: string[]
  ): Promise<{ subscriptions: Subscription[]; missingIds: string[] }> {
    const subscriptions: Subscription[] = [];
    const missingIds: string[] = [];
    const BATCH_SIZE = CONFIG.BATCH.SUBSCRIPTION_BATCH_SIZE;
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const batch = ids.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map((id) => this.env.SUBSCRIPTIONS_KV.get('subscription:' + id))
      );
      for (let j = 0; j < results.length; j++) {
        const result = results[j];
        if (result === null) {
          missingIds.push(batch[j]);
          continue;
        }
        try {
          subscriptions.push(JSON.parse(result) as Subscription);
        } catch {
          missingIds.push(batch[j]);
        }
      }
    }
    return { subscriptions, missingIds };
  }

  /**
   * 读取订阅索引；若索引缺失则重建并持久化（这是唯一会用到 KV list 的地方，仅偶发触发）。
   * 兼容两类历史数据：旧版 'subscriptions' 大对象，以及 v2.2.x 无索引的 subscription:* 键。
   */
  private async getOrRebuildIndexIds(): Promise<string[]> {
    const indexStr = await this.env.SUBSCRIPTIONS_KV.get('subscriptions:index');
    if (indexStr) {
      try {
        const ids = JSON.parse(indexStr) as string[];
        if (Array.isArray(ids)) return ids;
      } catch {
        // 索引损坏，走下方重建
      }
    }

    // 迁移旧版 'subscriptions' 大对象
    const legacy = await this.env.SUBSCRIPTIONS_KV.get('subscriptions');
    if (legacy) {
      let list: Subscription[] = [];
      try {
        list = JSON.parse(legacy) as Subscription[];
      } catch {
        list = [];
      }
      const ids = list.map((s) => s.id);
      for (const s of list) {
        await this.env.SUBSCRIPTIONS_KV.put('subscription:' + s.id, JSON.stringify(s));
      }
      await this.env.SUBSCRIPTIONS_KV.put('subscriptions:index', JSON.stringify(ids));
      return ids;
    }

    // 索引缺失：通过前缀 list 重建一次，之后都走 get 索引
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const res = await this.env.SUBSCRIPTIONS_KV.list({ prefix: 'subscription:', cursor });
      for (const k of res.keys) keys.push(k.name);
      cursor = res.list_complete ? undefined : res.cursor;
    } while (cursor);
    const ids = keys.map((k) => k.slice('subscription:'.length));
    await this.env.SUBSCRIPTIONS_KV.put('subscriptions:index', JSON.stringify(ids));
    return ids;
  }

  /** 强制用 KV list 重建索引（管理员手动自愈用，单次调用仅 1 次 list） */
  async reindex(): Promise<number> {
    if (!this.env.SUBSCRIPTIONS_KV) return 0;
    await this.env.SUBSCRIPTIONS_KV.delete('subscriptions:index');
    const ids = await this.getOrRebuildIndexIds();
    return ids.length;
  }

  async getSubscription(id: string): Promise<Subscription | undefined> {
    if (!this.env.SUBSCRIPTIONS_KV) return undefined;
    const raw = await this.env.SUBSCRIPTIONS_KV.get('subscription:' + id);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as Subscription;
    } catch {
      return undefined;
    }
  }

  /**
   * 重算并落盘提醒时刻集合（`reminder:times`）。
   * 在配置保存、订阅增删改/启停后调用；写路径本来就要读配置与索引，代价可接受。
   */
  async syncReminderSlots(): Promise<string[]> {
    if (!this.env.SUBSCRIPTIONS_KV) return [];
    const [config, subscriptions] = await Promise.all([
      getConfig(this.env),
      this.getAllSubscriptions(),
    ]);
    return writeSlots(this.env.SUBSCRIPTIONS_KV, collectSlots(config, subscriptions));
  }

  /** 读取提醒时刻集合；缺失时按当前数据重建一次（自愈）。 */
  async getReminderSlots(): Promise<string[]> {
    if (!this.env.SUBSCRIPTIONS_KV) return [];
    const cached = await readSlots(this.env.SUBSCRIPTIONS_KV);
    if (cached) return cached;
    return this.syncReminderSlots();
  }

  /**
   * 列表页数据：附带服务端按配置时区算出的剩余天数。
   * 客户端算会因为浏览器时区与配置时区不一致而差 1 天。
   */
  async listWithDaysRemaining(): Promise<Subscription[]> {
    const [subscriptions, config] = await Promise.all([
      this.getAllSubscriptions(),
      getConfig(this.env),
    ]);
    const timezone = config.timezone || 'UTC';
    const now = getCurrentTimeInTimezone(timezone);
    // base（现在）只做一次时区换算，避免每条订阅重复构造 Intl 实例
    const dayDiff = createDayDiffer(now, timezone);
    return subscriptions.map((sub) => ({
      ...sub,
      daysRemaining: dayDiff(sub.expiryDate),
    }));
  }

  async createSubscription(
    subscription: Partial<Subscription>
  ): Promise<{ success: boolean; message?: string; subscription?: Subscription }> {
    try {
      const config = await getConfig(this.env);
      const timezone = config.timezone || 'UTC';
      const currentTime = getCurrentTimeInTimezone(timezone);

      if (!subscription.name || !subscription.expiryDate) {
        return { success: false, message: '缺少必填字段' };
      }

      let expiryDate = new Date(subscription.expiryDate);
      const useLunar = !!subscription.useLunar;

      if (useLunar) {
        // 与提醒/列表保持同一口径：按配置时区取日历日，而不是运行时本地时区
        const zoned = getZonedParts(expiryDate, timezone);
        const lunar = lunarCalendar.solar2lunar(zoned.year, zoned.month, zoned.day);
        if (!lunar) {
          return { success: false, message: `农历日期超出支持范围（1900-${LUNAR_MAX_YEAR}年）` };
        }
      }

      if (subscription.periodValue && subscription.periodUnit) {
        expiryDate = calculateNextExpiryDate(
          expiryDate,
          subscription.periodValue,
          subscription.periodUnit,
          useLunar,
          currentTime,
          timezone
        );
        subscription.expiryDate = expiryDate.toISOString();
      }

      const newSubscription: Subscription = {
        id:
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : Date.now().toString(),
        name: subscription.name,
        customType: subscription.customType || '',
        country: subscription.country || '',
        phone: subscription.phone || '',
        startDate: subscription.startDate || null,
        expiryDate: subscription.expiryDate,
        cancelByDate: subscription.cancelByDate || null,
        periodValue: subscription.periodValue || 1,
        periodUnit: subscription.periodUnit || 'month',
        price: subscription.price !== undefined ? Number(subscription.price) : undefined,
        currency: subscription.currency || undefined,
        reminderDays: subscription.reminderDays !== undefined ? subscription.reminderDays : 7,
        dailyReminderTimes: Array.isArray(subscription.dailyReminderTimes)
          ? subscription.dailyReminderTimes
          : undefined,
        notes: subscription.notes || '',
        isActive: subscription.isActive !== false,
        autoRenew: subscription.autoRenew !== false,
        useLunar: useLunar,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // 写入订阅键并更新索引（读取热路径依赖索引，从而避免每次 list）
      const ids = await this.getOrRebuildIndexIds();
      await this.env.SUBSCRIPTIONS_KV.put(
        'subscription:' + newSubscription.id,
        JSON.stringify(newSubscription)
      );
      if (!ids.includes(newSubscription.id)) {
        ids.push(newSubscription.id);
        await this.env.SUBSCRIPTIONS_KV.put('subscriptions:index', JSON.stringify(ids));
      }
      await this.syncReminderSlots();
      return { success: true, subscription: newSubscription };
    } catch (error: unknown) {
      console.error('创建订阅异常：', error);
      const errorMessage = error instanceof Error ? error.message : '未知错误';
      return { success: false, message: errorMessage };
    }
  }

  async updateSubscription(
    id: string,
    subscription: Partial<Subscription>
  ): Promise<{ success: boolean; message?: string; subscription?: Subscription }> {
    try {
      const current = await this.getSubscription(id);
      if (!current) {
        return { success: false, message: '订阅不存在' };
      }

      if (!subscription.name || !subscription.expiryDate) {
        return { success: false, message: '缺少必填字段' };
      }

      let expiryDate = new Date(subscription.expiryDate);
      const config = await getConfig(this.env);
      const timezone = config.timezone || 'UTC';
      const currentTime = getCurrentTimeInTimezone(timezone);

      const useLunar = !!subscription.useLunar;
      if (useLunar) {
        // 与提醒/列表保持同一口径：按配置时区取日历日，而不是运行时本地时区
        const zoned = getZonedParts(expiryDate, timezone);
        const lunar = lunarCalendar.solar2lunar(zoned.year, zoned.month, zoned.day);
        if (!lunar) return { success: false, message: '农历日期超出支持范围' };
      }

      if (expiryDate < currentTime && subscription.periodValue && subscription.periodUnit) {
        expiryDate = calculateNextExpiryDate(
          expiryDate,
          subscription.periodValue,
          subscription.periodUnit,
          useLunar,
          currentTime,
          timezone
        );
        subscription.expiryDate = expiryDate.toISOString();
      }

      const updated: Subscription = {
        ...current,
        name: subscription.name,
        customType: subscription.customType || current.customType || '',
        country: subscription.country !== undefined ? subscription.country : current.country,
        phone: subscription.phone !== undefined ? subscription.phone : current.phone,
        startDate: subscription.startDate || current.startDate,
        expiryDate: subscription.expiryDate,
        cancelByDate:
          subscription.cancelByDate !== undefined
            ? subscription.cancelByDate
            : current.cancelByDate,
        periodValue: subscription.periodValue || current.periodValue || 1,
        periodUnit: subscription.periodUnit || current.periodUnit || 'month',
        price: subscription.price !== undefined ? Number(subscription.price) : current.price,
        currency: subscription.currency !== undefined ? subscription.currency : current.currency,
        reminderDays:
          subscription.reminderDays !== undefined
            ? subscription.reminderDays
            : current.reminderDays,
        dailyReminderTimes: Array.isArray(subscription.dailyReminderTimes)
          ? subscription.dailyReminderTimes
          : current.dailyReminderTimes,
        notes: subscription.notes || '',
        isActive: subscription.isActive !== undefined ? subscription.isActive : current.isActive,
        autoRenew:
          subscription.autoRenew !== undefined ? subscription.autoRenew : current.autoRenew,
        useLunar: useLunar,
        updatedAt: new Date().toISOString(),
      };

      await this.env.SUBSCRIPTIONS_KV.put('subscription:' + id, JSON.stringify(updated));
      await this.syncReminderSlots();
      return { success: true, subscription: updated };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : '更新订阅失败';
      return { success: false, message: errorMessage };
    }
  }

  async deleteSubscription(id: string): Promise<{ success: boolean; message?: string }> {
    try {
      const ids = await this.getOrRebuildIndexIds();
      const existing = await this.env.SUBSCRIPTIONS_KV.get('subscription:' + id);
      if (!existing && !ids.includes(id)) {
        return { success: false, message: '订阅不存在' };
      }
      await this.env.SUBSCRIPTIONS_KV.delete('subscription:' + id);
      const newIds = ids.filter((x) => x !== id);
      await this.env.SUBSCRIPTIONS_KV.put('subscriptions:index', JSON.stringify(newIds));
      await this.syncReminderSlots();
      return { success: true };
    } catch (error: unknown) {
      return { success: false, message: '删除订阅失败' };
    }
  }

  async toggleSubscriptionStatus(
    id: string,
    isActive: boolean
  ): Promise<{ success: boolean; message?: string; subscription?: Subscription }> {
    try {
      const current = await this.getSubscription(id);
      if (!current) return { success: false, message: '订阅不存在' };
      const updated: Subscription = {
        ...current,
        isActive: isActive,
        updatedAt: new Date().toISOString(),
      };
      await this.env.SUBSCRIPTIONS_KV.put('subscription:' + id, JSON.stringify(updated));
      await this.syncReminderSlots();
      return { success: true, subscription: updated };
    } catch (error: unknown) {
      return { success: false, message: '更新状态失败' };
    }
  }

  async checkExpiringSubscriptions(): Promise<{
    notifications: {
      subscription: Subscription;
      daysUntil: number;
      reason?: 'expiry' | 'cancel';
    }[];
  }> {
    const subscriptions = await this.getAllSubscriptions();
    const config = await getConfig(this.env);
    const timezone = config.timezone || 'UTC';
    const currentTime = getCurrentTimeInTimezone(timezone);

    // 续期基准取"配置时区的当天零点"，与提醒判定保持同一套日历口径。
    // 旧实现用 setHours(0,0,0,0)，那是运行时本地时区（Workers 即 UTC）的零点，
    // 对 Asia/Shanghai 相当于 08:00、对美洲时区则是前一天，续期会多推或少推一个周期。
    const zonedNow = getZonedParts(currentTime, timezone);
    const today = new Date(zonedToUtc(zonedNow.year, zonedNow.month, zonedNow.day, 0, 0, timezone));

    // base 只换算一次：定时提醒对每条订阅都要算日期差，重复构造 Intl 会把 CPU 撑爆
    const dayDiff = createDayDiffer(currentTime, timezone);

    const notifications: {
      subscription: Subscription;
      daysUntil: number;
      reason?: 'expiry' | 'cancel';
    }[] = [];

    for (let i = 0; i < subscriptions.length; i++) {
      const sub = subscriptions[i];
      if (!sub.isActive) continue;

      const expiryDate = new Date(sub.expiryDate);

      // 按配置时区的自然日计算剩余天数，避免非 UTC 用户出现 ±1 天偏差
      const daysRemaining = dayDiff(expiryDate);

      // 最晚取消日：在提醒窗口内时单独提醒一次，避免用户看到到期提醒时已过取消时限。
      // 与到期提醒互不排斥（同一订阅可能两件事都临近），但各自只在窗口内出现。
      if (sub.cancelByDate) {
        const cancelDate = new Date(sub.cancelByDate);
        if (!Number.isNaN(cancelDate.getTime())) {
          const daysToCancel = dayDiff(cancelDate);
          if (daysToCancel >= 0 && daysToCancel <= (sub.reminderDays ?? 7)) {
            notifications.push({
              subscription: { ...sub, cancelDue: true },
              daysUntil: daysToCancel,
              reason: 'cancel',
            });
          }
        }
      }

      // Check for auto-renewal if expired
      if (daysRemaining < 0 && sub.autoRenew) {
        // Auto-renew logic
        console.log(`[AutoRenew] Renewing subscription: ${sub.name}`);

        // Calculate next expiry date based on period
        const nextExpiry = calculateNextExpiryDate(
          expiryDate,
          sub.periodValue || 1,
          sub.periodUnit || 'month',
          !!sub.useLunar,
          today,
          timezone
        );
        sub.expiryDate = nextExpiry.toISOString();

        sub.updatedAt = new Date().toISOString();
        await this.env.SUBSCRIPTIONS_KV.put('subscription:' + sub.id, JSON.stringify(sub));

        // 续期后按同一口径重算剩余天数
        const newDaysRemaining = dayDiff(sub.expiryDate);

        if (newDaysRemaining <= (sub.reminderDays || 7) && newDaysRemaining >= 0) {
          notifications.push({ subscription: sub, daysUntil: newDaysRemaining });
        }
      } else {
        // Regular check
        if (daysRemaining <= (sub.reminderDays || 7) && daysRemaining >= 0) {
          notifications.push({ subscription: sub, daysUntil: daysRemaining });
        } else if (daysRemaining < 0) {
          // Expired and not auto-renewed
          notifications.push({ subscription: sub, daysUntil: daysRemaining });
        }
      }
    }

    return { notifications };
  }
}
