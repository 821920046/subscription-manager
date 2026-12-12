/**
 * 通知格式化的固定输入（供快照生成与回归对照共用）
 */
import { Config, Subscription } from '../../src/types';

export const FORMAT_CONFIG: Config = {
  timezone: 'Asia/Shanghai',
  showLunarGlobal: true,
  enabledNotifiers: ['notifyx'],
};

export const FORMAT_SUBS: Subscription[] = [
  {
    id: 'a',
    name: 'Netflix 高级会员',
    customType: '影视会员',
    expiryDate: '2026-12-20T00:00:00.000Z',
    periodValue: 1,
    periodUnit: 'month',
    reminderDays: 7,
    notes: '家庭共享',
    isActive: true,
    autoRenew: true,
    useLunar: false,
    daysRemaining: 7,
  },
  {
    id: 'b',
    name: '中国移动 保号套餐',
    customType: '流量保号',
    expiryDate: '2026-12-13T00:00:00.000Z',
    periodValue: 1,
    periodUnit: 'month',
    reminderDays: 3,
    notes: '',
    isActive: true,
    autoRenew: false,
    useLunar: true,
    daysRemaining: 0,
  },
  {
    id: 'c',
    name: 'iCloud+ 200G',
    customType: '',
    expiryDate: '2026-12-01T00:00:00.000Z',
    periodValue: 1,
    periodUnit: 'year',
    reminderDays: 7,
    notes: '年付',
    isActive: true,
    autoRenew: false,
    useLunar: false,
    daysRemaining: -12,
  },
];

/** 快照生成时冻结的时刻 */
export const FORMAT_NOW = '2026-12-13T02:30:00.000Z';
