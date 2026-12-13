/**
 * 订阅服务测试
 */

import { SubscriptionService } from '../../src/services/subscription';
import { Env, Subscription } from '../../src/types';

// 创建模拟 KV命名空间
function createMockKV() {
    const store = new Map<string, string>();

    return {
        async get(key: string): Promise<string | null> {
            return store.get(key) || null;
        },
        async put(key: string, value: string): Promise<void> {
            store.set(key, value);
        },
        async delete(key: string): Promise<void> {
            store.delete(key);
        },
        async list(options?: { prefix?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean }> {
            const prefix = options?.prefix || '';
            const keys = Array.from(store.keys())
                .filter((k) => k.startsWith(prefix))
                .map((name) => ({ name }));
            return { keys, list_complete: true };
        },
    };
}

describe('Subscription Service', () => {
    let service: SubscriptionService;
    let mockEnv: Env;

    beforeEach(() => {
        mockEnv = {
            SUBSCRIPTIONS_KV: createMockKV(),
        };
        service = new SubscriptionService(mockEnv);
    });

    describe('createSubscription', () => {
        it('应该成功创建订阅', async () => {
            const subscription: Partial<Subscription> = {
                name: 'Netflix',
                expiryDate: '2024-12-31T00:00:00.000Z',
                isActive: true,
                autoRenew: true,
            };

            const result = await service.createSubscription(subscription);

            expect(result.success).toBe(true);
            expect(result.subscription).toBeDefined();
            expect(result.subscription?.name).toBe('Netflix');
        });

        it('月末到期的月付订阅，自动续期后始终落在月末而不是漂到下月初', async () => {
            const result = await service.createSubscription({
                name: '月末订阅',
                expiryDate: '2026-01-31T00:00:00.000Z',
                periodValue: 1,
                periodUnit: 'month',
                autoRenew: true,
            } as Partial<Subscription>);

            expect(result.success).toBe(true);
            const next = new Date(result.subscription!.expiryDate!);
            // 续期到"不早于现在的第一个到期日"
            expect(next.getTime()).toBeGreaterThanOrEqual(Date.now());
            // 该日必须是当月最后一天（修复前会停在每月 3 号）
            const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0));
            expect(next.getUTCDate()).toBe(lastDay.getUTCDate());
        });

        it('周期值非法（小数）时按 1 推进，不会卡死', async () => {
            const result = await service.createSubscription({
                name: '脏数据订阅',
                expiryDate: '2026-01-31T00:00:00.000Z',
                periodValue: 0.5,
                periodUnit: 'month',
                autoRenew: true,
            } as Partial<Subscription>);

            expect(result.success).toBe(true);
            expect(new Date(result.subscription!.expiryDate!).getTime()).toBeGreaterThanOrEqual(
                Date.now()
            );
        });

        it('应该拒绝缺少必填字段的订阅', async () => {
            const subscription: Partial<Subscription> = {
                name: 'Netflix',
                // 缺少 expiryDate
            };

            const result = await service.createSubscription(subscription);

            expect(result.success).toBe(false);
            expect(result.message).toBeDefined();
        });
    });

    describe('checkExpiringSubscriptions 的最晚取消日提醒', () => {
        it('取消日进入提醒窗口时单独提醒并标注 cancelDue', async () => {
            const today = new Date();
            const cancelBy = new Date(today.getTime() + 3 * 86400000);
            const expiry = new Date(today.getTime() + 90 * 86400000);
            const ymd = (d: Date) => d.toISOString();

            await mockEnv.SUBSCRIPTIONS_KV.put(
                'subscription:c1',
                JSON.stringify({
                    id: 'c1',
                    name: '手动取消的订阅',
                    expiryDate: ymd(expiry),
                    cancelByDate: ymd(cancelBy),
                    reminderDays: 7,
                    isActive: true,
                    autoRenew: true,
                })
            );
            await mockEnv.SUBSCRIPTIONS_KV.put('subscriptions:index', JSON.stringify(['c1']));

            const { notifications } = await service.checkExpiringSubscriptions();
            const hit = notifications.find((n) => n.subscription.id === 'c1');
            expect(hit).toBeDefined();
            expect(hit!.reason).toBe('cancel');
            expect(hit!.subscription.cancelDue).toBe(true);
            expect(hit!.daysUntil).toBe(3);
        });

        it('取消日已过或未进窗口时不触发取消提醒', async () => {
            const today = new Date();
            const farPast = new Date(today.getTime() - 30 * 86400000);
            const farFuture = new Date(today.getTime() + 200 * 86400000);
            const expiry = new Date(today.getTime() + 90 * 86400000);

            await mockEnv.SUBSCRIPTIONS_KV.put(
                'subscription:c2',
                JSON.stringify({
                    id: 'c2',
                    name: '取消日已过',
                    expiryDate: expiry.toISOString(),
                    cancelByDate: farPast.toISOString(),
                    reminderDays: 7,
                    isActive: true,
                    autoRenew: false,
                })
            );
            await mockEnv.SUBSCRIPTIONS_KV.put(
                'subscription:c3',
                JSON.stringify({
                    id: 'c3',
                    name: '取消日很远',
                    expiryDate: expiry.toISOString(),
                    cancelByDate: farFuture.toISOString(),
                    reminderDays: 7,
                    isActive: true,
                    autoRenew: false,
                })
            );
            await mockEnv.SUBSCRIPTIONS_KV.put('subscriptions:index', JSON.stringify(['c2', 'c3']));

            const { notifications } = await service.checkExpiringSubscriptions();
            for (const n of notifications) {
                expect(n.reason).not.toBe('cancel');
            }
        });
    });

    describe('getAllSubscriptions', () => {
        it('读取热路径不应重复调用 KV list（免费额度）', async () => {
            const store = new Map<string, string>();
            let listCount = 0;
            const kv = {
                async get(k: string) { return store.get(k) ?? null; },
                async put(k: string, v: string) { store.set(k, v); },
                async delete(k: string) { store.delete(k); },
                async list(o?: { prefix?: string }) {
                    listCount++;
                    const p = o?.prefix || '';
                    return { keys: [...store.keys()].filter((k) => k.startsWith(p)).map((name) => ({ name })), list_complete: true };
                },
            };
            const svc = new SubscriptionService({ SUBSCRIPTIONS_KV: kv } as never);
            store.set('subscription:a', JSON.stringify({ id: 'a', name: 'A', expiryDate: '2030-01-01T00:00:00.000Z', isActive: true, autoRenew: true }));
            await svc.getAllSubscriptions(); // 首次重建索引（1 次 list）
            listCount = 0;
            await svc.getAllSubscriptions();
            await svc.getAllSubscriptions();
            expect(listCount).toBe(0);
        });

        it('应该返回空数组当没有订阅时', async () => {
            const subscriptions = await service.getAllSubscriptions();
            expect(subscriptions).toEqual([]);
        });

        it('应该返回所有订阅', async () => {
            await service.createSubscription({
                name: 'Netflix',
                expiryDate: '2024-12-31T00:00:00.000Z',
                isActive: true,
                autoRenew: true,
            });

            const subscriptions = await service.getAllSubscriptions();
            expect(subscriptions).toHaveLength(1);
            expect(subscriptions[0].name).toBe('Netflix');
        });
    });

    describe('updateSubscription', () => {
        it('应该成功更新订阅', async () => {
            const created = await service.createSubscription({
                name: 'Netflix',
                expiryDate: '2024-12-31T00:00:00.000Z',
                isActive: true,
                autoRenew: true,
            });

            const updated = await service.updateSubscription(created.subscription!.id, {
                name: 'Netflix Premium',
                expiryDate: '2024-12-31T00:00:00.000Z',
            });

            expect(updated.success).toBe(true);
            expect(updated.subscription?.name).toBe('Netflix Premium');
        });
    });

    describe('deleteSubscription', () => {
        it('应该成功删除订阅', async () => {
            const created = await service.createSubscription({
                name: 'Netflix',
                expiryDate: '2024-12-31T00:00:00.000Z',
                isActive: true,
                autoRenew: true,
            });

            const result = await service.deleteSubscription(created.subscription!.id);

            expect(result.success).toBe(true);

            const subscriptions = await service.getAllSubscriptions();
            expect(subscriptions).toHaveLength(0);
        });
    });
});
