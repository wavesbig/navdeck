import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  prisma: {
    $transaction: vi.fn((callback) => callback(prisma)),
    card: {
      findMany: vi.fn(),
      aggregate: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock('@/lib/preferences', () => ({
  getUserPreference: vi.fn(),
  setUserPreference: vi.fn(),
}));

vi.mock('@/lib/favicon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/favicon')>();
  return { ...actual, fetchFavicon: vi.fn() };
});

vi.mock('@/lib/favicon-cache', () => ({
  fetchCachedFavicon: vi.fn(),
}));

vi.mock('@/lib/lucky', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/lucky')>();
  return { ...actual, fetchLuckyRules: vi.fn() };
});

vi.mock('@/lib/gately', () => ({ fetchGatelyRules: vi.fn() }));

import { prisma } from '@/lib/db';
import { fetchCachedFavicon } from '@/lib/favicon-cache';
import { fetchGatelyRules } from '@/lib/gately';
import { fetchLuckyRules, type LuckyReverseProxyRule } from '@/lib/lucky';
import { getUserPreference, setUserPreference } from '@/lib/preferences';
import type { LuckyConfig } from '@/types';
import {
  clearLuckyDefaultCategory,
  deleteMissingLuckyCards,
  getLuckyConfig,
  recordDeletedLuckyRules,
  restoreAfterLuckySync,
  startLuckyAutoSync,
  syncLuckyCards,
} from './lucky';

const mockFindMany = vi.mocked(prisma.card.findMany);
const mockAggregate = vi.mocked(prisma.card.aggregate);
const mockCreate = vi.mocked(prisma.card.create);
const mockUpdate = vi.mocked(prisma.card.update);
const mockUpdateMany = vi.mocked(prisma.card.updateMany);
const mockDelete = vi.mocked(prisma.card.delete);
const mockDeleteMany = vi.mocked(prisma.card.deleteMany);
const mockFetchRules = vi.mocked(fetchLuckyRules);
const mockFetchCachedFavicon = vi.mocked(fetchCachedFavicon);
const mockGetUserPreference = vi.mocked(getUserPreference);
const mockSetUserPreference = vi.mocked(setUserPreference);

function mockConfigs(saved: Record<string, LuckyConfig>) {
  mockGetUserPreference.mockImplementation(
    async (key, fallback) => saved[key] ?? fallback,
  );
}

const config: LuckyConfig = {
  enabled: true,
  baseUrl: 'https://lucky.example.com:9527',
  openToken: 'test-token',
  defaultCategoryId: null,
  deletedRuleIds: ['rule:user-deleted'],
  lastSyncAt: null,
};

const activeRule: LuckyReverseProxyRule = {
  ruleId: 'rule:active',
  frontendDomain: 'active.example.com',
  backendLocation: 'http://192.168.1.10:5244',
  serviceType: 'reverseproxy',
};

function luckyCard(id: string, name: string, ruleId: string, missing: boolean) {
  return {
    id,
    name,
    internalUrl: 'http://192.168.1.10:5244',
    externalUrl: 'https://active.example.com:9527',
    lucky: {
      ruleId,
      missing,
      syncedAt: '2026-08-22T00:00:00.000Z',
    },
  };
}

describe('syncLuckyCards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfigs({ lucky: config });
    mockFetchCachedFavicon.mockRejectedValue(new Error('favicon unavailable'));
  });

  it('定时同步默认每小时执行，读取各来源间隔，并与手动同步共用同一轮请求', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T00:00:00Z'));
    try {
      mockFindMany.mockResolvedValue([]);
      mockFetchRules.mockResolvedValue([]);
      startLuckyAutoSync();
      startLuckyAutoSync();
      expect(vi.getTimerCount()).toBe(1);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(mockFetchRules).not.toHaveBeenCalled();

      const autoConfig: LuckyConfig = {
        ...config,
        autoSync: true,
        lastSyncAt: new Date().toISOString(),
      };
      const gatelyConfig: LuckyConfig = {
        ...autoConfig,
        provider: 'gately',
        defaultCategoryId: 'gately-cat',
        autoSyncIntervalMinutes: 120,
      };
      mockConfigs({
        lucky: autoConfig,
        'sync:gately': gatelyConfig,
      });
      vi.mocked(fetchGatelyRules).mockResolvedValue([]);
      await vi.advanceTimersByTimeAsync(59 * 60_000);
      expect(mockFetchRules).not.toHaveBeenCalled();

      let finishFetch!: (rules: LuckyReverseProxyRule[]) => void;
      mockFetchRules.mockReturnValueOnce(
        new Promise((resolve) => {
          finishFetch = resolve;
        }),
      );
      await vi.advanceTimersByTimeAsync(60_000);
      const manualSync = syncLuckyCards('lucky');
      expect(mockFetchRules).toHaveBeenCalledOnce();
      finishFetch([]);
      await expect(manualSync).resolves.toMatchObject({ created: 0 });
      expect(mockFindMany).toHaveBeenCalledOnce();
      expect(fetchGatelyRules).not.toHaveBeenCalled();

      mockConfigs({
        lucky: autoConfig,
        'sync:gately': { ...gatelyConfig, autoSyncIntervalMinutes: 61 },
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mockFindMany).toHaveBeenCalledTimes(2);
      expect(fetchGatelyRules).toHaveBeenCalledOnce();

      mockConfigs({
        lucky: autoConfig,
        'sync:gately': {
          ...gatelyConfig,
          autoSyncIntervalMinutes: 5,
          lastSyncAt: new Date().toISOString(),
        },
      });
      await vi.advanceTimersByTimeAsync(14 * 60_000);
      expect(fetchGatelyRules).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchGatelyRules).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(43 * 60_000);
      expect(mockFetchRules).toHaveBeenCalledOnce();
      mockConfigs({ lucky: { ...autoConfig, enabled: false } });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mockFetchRules).toHaveBeenCalledOnce();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('同步只标记失效卡片，不自动删除', async () => {
    mockFindMany.mockResolvedValue([
      luckyCard('card-active', 'active', 'rule:active', false),
    ] as never);
    mockFetchRules.mockResolvedValue([]);

    const result = await syncLuckyCards('lucky');

    expect(result.markedMissing).toBe(1);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'card-active' },
      data: {
        lucky: {
          ruleId: 'rule:active',
          missing: true,
          syncedAt: expect.any(String),
        },
      },
    });
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockSetUserPreference).toHaveBeenLastCalledWith(
      'sync:lucky',
      expect.objectContaining({ deletedRuleIds: ['rule:user-deleted'] }),
      prisma,
    );
  });

  it('Lucky 规则恢复后把失效卡片标记为可用', async () => {
    mockFindMany.mockResolvedValue([
      luckyCard('card-active', 'active', 'rule:active', true),
    ] as never);
    mockFetchRules.mockResolvedValue([activeRule]);

    const result = await syncLuckyCards('lucky');

    expect(result.updated).toBe(1);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'card-active' },
        data: expect.objectContaining({
          lucky: expect.objectContaining({ missing: false }),
        }),
      }),
    );
  });

  it('切换 Gately 后接续唯一同址的 Lucky 卡片，并仅标记当前来源的规则失效', async () => {
    mockConfigs({ lucky: { ...config, provider: 'gately' } });
    mockFindMany.mockResolvedValue([
      {
        ...luckyCard('migrated', '我的服务', 'rule:active', true),
        icon: '/api/icons/file?path=custom.png',
      },
      {
        ...luckyCard('other-lucky', '旧服务', 'rule:other', false),
        externalUrl: 'https://old.example.com',
      },
      {
        ...luckyCard('removed', '失效 Gately 站点', 'gately:l1:removed', false),
        externalUrl: 'https://removed.example.com',
      },
    ] as never);
    vi.mocked(fetchGatelyRules).mockResolvedValue([
      {
        ...activeRule,
        name: 'Gately 站点名',
        ruleId: 'gately:l1:s1',
        externalUrl: 'https://active.example.com:9527',
        backendLocation: 'http://192.168.1.11:5244',
      },
    ]);

    const result = await syncLuckyCards('gately');

    expect(result).toMatchObject({ created: 0, updated: 1, markedMissing: 1 });
    expect(mockFetchRules).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: 'migrated' },
      data: {
        name: '我的服务',
        internalUrl: 'http://192.168.1.11:5244',
        externalUrl: 'https://active.example.com:9527',
        lucky: {
          ruleId: 'gately:l1:s1',
          missing: false,
          syncedAt: expect.any(String),
        },
      },
    });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'removed' } }),
    );
  });

  it('同时启用时同址规则各自建卡，重复同步只更新对应来源的卡片', async () => {
    mockConfigs({
      lucky: { ...config, defaultCategoryId: 'lucky-cat' },
      'sync:gately': {
        ...config,
        provider: 'gately',
        defaultCategoryId: 'gately-cat',
      },
    });
    mockFetchRules.mockResolvedValue([activeRule]);
    vi.mocked(fetchGatelyRules).mockResolvedValue([
      {
        ...activeRule,
        ruleId: 'gately:l1:s1',
        externalUrl: 'https://active.example.com:9527',
      },
    ]);
    const lucky = {
      ...luckyCard('lucky-card', 'active', activeRule.ruleId, false),
      icon: '/icons/library/custom.svg',
    };
    const gately = {
      ...luckyCard('gately-card', 'active', 'gately:l1:s1', false),
      icon: '/icons/library/custom.svg',
    };
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([lucky] as never);
    mockAggregate.mockResolvedValue({ _max: { order: null } } as never);
    mockCreate
      .mockResolvedValueOnce(lucky as never)
      .mockResolvedValueOnce(gately as never);

    await Promise.all([syncLuckyCards('lucky'), syncLuckyCards('gately')]);

    expect(
      mockCreate.mock.calls.map(([{ data }]) => [
        data.categoryId,
        data.externalUrl,
      ]),
    ).toEqual([
      ['lucky-cat', lucky.externalUrl],
      ['gately-cat', lucky.externalUrl],
    ]);
    expect(mockUpdate).not.toHaveBeenCalled();

    mockFindMany.mockResolvedValue([lucky, gately] as never);
    mockFetchRules.mockResolvedValue([
      { ...activeRule, backendLocation: 'http://lucky.local' },
    ]);
    vi.mocked(fetchGatelyRules).mockResolvedValue([
      {
        ...activeRule,
        ruleId: gately.lucky.ruleId,
        externalUrl: gately.externalUrl,
        backendLocation: 'http://gately.local',
      },
    ]);

    await Promise.all([syncLuckyCards('lucky'), syncLuckyCards('gately')]);

    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(
      mockUpdate.mock.calls.map(([{ where, data }]) => [
        where.id,
        data.internalUrl,
      ]),
    ).toEqual([
      [lucky.id, 'http://lucky.local'],
      [gately.id, 'http://gately.local'],
    ]);
  });

  it('停用 Lucky 后接续原卡片，并将已生成的 Gately 同址卡片标记为待清理', async () => {
    mockConfigs({
      lucky: { ...config, enabled: false },
      'sync:gately': { ...config, provider: 'gately' },
    });
    const sameUrl = 'https://active.example.com:9527';
    const gatelyRuleId = 'gately:l1:s1';
    const oldCard = {
      ...luckyCard('lucky-original', '保留我的名称', 'rule:active', false),
      categoryId: 'old-category',
    };
    const duplicate = luckyCard(
      'gately-duplicate',
      'active',
      gatelyRuleId,
      false,
    );
    mockFindMany.mockResolvedValue([oldCard, duplicate] as never);
    vi.mocked(fetchGatelyRules).mockResolvedValue([
      { ...activeRule, ruleId: gatelyRuleId, externalUrl: sameUrl },
    ]);

    await expect(syncLuckyCards('gately')).resolves.toMatchObject({
      created: 0,
      updated: 1,
      markedMissing: 1,
    });
    expect(mockUpdate).toHaveBeenNthCalledWith(1, {
      where: { id: oldCard.id },
      data: {
        name: oldCard.name,
        internalUrl: oldCard.internalUrl,
        externalUrl: sameUrl,
        lucky: {
          ruleId: gatelyRuleId,
          missing: false,
          syncedAt: expect.any(String),
        },
      },
    });
    expect(mockUpdate).toHaveBeenNthCalledWith(2, {
      where: { id: duplicate.id },
      data: {
        lucky: {
          ruleId: gatelyRuleId,
          missing: true,
          superseded: true,
          syncedAt: expect.any(String),
        },
      },
    });

    const changes = mockUpdate.mock.calls.map(([args]) => args.data);
    mockFindMany.mockResolvedValue([
      { ...oldCard, ...changes[0], icon: '/icons/library/custom.svg' },
      { ...duplicate, ...changes[1] },
    ] as never);
    await expect(syncLuckyCards('gately')).resolves.toMatchObject({
      created: 0,
      updated: 0,
      markedMissing: 0,
    });
    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  it('用户手动删除过的 Lucky 规则仍然永久跳过', async () => {
    mockFindMany.mockResolvedValue([]);
    mockFetchRules.mockResolvedValue([
      { ...activeRule, ruleId: 'rule:user-deleted' },
    ]);

    const result = await syncLuckyCards('lucky');

    expect(result.skipped).toBe(1);
    expect(result.created).toBe(0);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('创建 Lucky 卡片后抓取并缓存默认 favicon', async () => {
    mockFindMany.mockResolvedValue([]);
    mockFetchRules.mockResolvedValue([{ ...activeRule, name: 'Alist 备注名' }]);
    mockAggregate.mockResolvedValue({ _max: { order: -1 } } as never);
    mockCreate.mockResolvedValue({ id: 'card-new' } as never);
    mockFetchCachedFavicon.mockResolvedValue({
      url: '/api/icons/file?path=cards/fallback.ico',
      source: 'direct',
    });

    const result = await syncLuckyCards('lucky');

    expect(result.created).toBe(1);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: 'Alist 备注名' }),
      }),
    );
    expect(mockFetchCachedFavicon).toHaveBeenCalledTimes(1);
    expect(mockFetchCachedFavicon).toHaveBeenCalledWith(
      'http://192.168.1.10:5244',
      'https://active.example.com:9527',
    );
    await vi.waitFor(() =>
      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: {
          id: 'card-new',
          icon: '',
          internalUrl: activeRule.backendLocation,
          externalUrl: 'https://active.example.com:9527',
        },
        data: {
          icon: '/api/icons/file?path=cards/fallback.ico',
        },
      }),
    );
  });

  it('子规则名称为空时用子域名前缀命名卡片', async () => {
    mockFindMany.mockResolvedValue([]);
    mockFetchRules.mockResolvedValue([activeRule]);
    mockAggregate.mockResolvedValue({ _max: { order: -1 } } as never);
    mockCreate.mockResolvedValue({ id: 'card-new' } as never);

    await syncLuckyCards('lucky');

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: 'active' }),
      }),
    );
  });

  it('同步时把旧域名自动命名的卡片改为子规则名称', async () => {
    mockFindMany.mockResolvedValue([
      luckyCard('card-active', 'active', 'rule:active', false),
    ] as never);
    mockFetchRules.mockResolvedValue([{ ...activeRule, name: 'Alist 备注名' }]);

    const result = await syncLuckyCards('lucky');

    expect(result.updated).toBe(1);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: 'Alist 备注名' }),
      }),
    );
  });

  it('同步时不覆盖用户手动修改的卡片名', async () => {
    const card = {
      ...luckyCard('card-active', '手动名称', 'rule:active', false),
      icon: '/icons/library/custom.svg',
    };
    mockFindMany.mockResolvedValue([card] as never);
    mockFetchRules.mockResolvedValue([{ ...activeRule, name: 'Alist 备注名' }]);

    const result = await syncLuckyCards('lucky');

    expect(result.updated).toBe(0);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('同步时清理并重抓 Google S2 存量图标', async () => {
    const card = {
      ...luckyCard('card-active', 'active', 'rule:active', false),
      icon: 'https://www.google.com/s2/favicons?domain=192.168.1.10&sz=64',
    };
    mockFindMany.mockResolvedValue([card] as never);
    mockFetchRules.mockResolvedValue([activeRule]);
    mockFetchCachedFavicon.mockResolvedValueOnce({
      url: '/api/icons/file?path=cards/google-refreshed.ico',
      source: 'direct',
    });

    const result = await syncLuckyCards('lucky');

    expect(result.updated).toBe(1);
    await vi.waitFor(() =>
      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: {
          id: card.id,
          icon: card.icon,
          internalUrl: card.internalUrl,
          externalUrl: card.externalUrl,
        },
        data: {
          icon: '/api/icons/file?path=cards/google-refreshed.ico',
        },
      }),
    );
  });

  it('同步时把旧内网绝对 icon 换成站内缓存', async () => {
    const card = {
      ...luckyCard('card-active', 'active', 'rule:active', false),
      icon: 'http://192.168.1.10:5244/images/icon-192x192.png',
    };
    mockFindMany.mockResolvedValue([card] as never);
    mockFetchRules.mockResolvedValue([activeRule]);
    mockFetchCachedFavicon.mockResolvedValue({
      url: '/api/icons/file?path=cards/internal-refreshed.png',
      source: 'html',
    });

    const result = await syncLuckyCards('lucky');

    expect(result.updated).toBe(1);
    expect(mockFetchCachedFavicon).toHaveBeenCalledWith(
      'http://192.168.1.10:5244',
      'https://active.example.com:9527',
    );
    await vi.waitFor(() =>
      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: {
          id: card.id,
          icon: card.icon,
          internalUrl: card.internalUrl,
          externalUrl: card.externalUrl,
        },
        data: {
          icon: '/api/icons/file?path=cards/internal-refreshed.png',
        },
      }),
    );
  });

  it('图标失败后间隔 24 小时再抓取，地址变化时立即重试', async () => {
    vi.useFakeTimers();
    try {
      const now = new Date('2026-12-10T00:00:00Z');
      vi.setSystemTime(now);
      const card = {
        ...luckyCard('card-active', 'active', 'rule:active', false),
        icon: '',
      };
      mockFindMany.mockResolvedValue([card] as never);
      mockFetchRules.mockResolvedValue([activeRule]);
      await syncLuckyCards('lucky');
      expect(mockFetchCachedFavicon).toHaveBeenCalledOnce();
      const attempted = mockUpdate.mock.calls[0][0].data.lucky;
      mockFindMany.mockResolvedValue([{ ...card, lucky: attempted }] as never);

      vi.setSystemTime(new Date('2026-12-10T23:59:00Z'));
      await expect(syncLuckyCards('lucky')).resolves.toMatchObject({
        updated: 0,
      });
      expect(mockFetchCachedFavicon).toHaveBeenCalledOnce();
      expect(mockUpdate).toHaveBeenCalledOnce();

      vi.setSystemTime(new Date('2026-12-11T00:00:00Z'));
      await syncLuckyCards('lucky');
      expect(mockFetchCachedFavicon).toHaveBeenCalledTimes(2);

      mockFindMany.mockResolvedValue([
        { ...card, lucky: mockUpdate.mock.calls[1][0].data.lucky },
      ] as never);
      mockFetchRules.mockResolvedValue([
        { ...activeRule, backendLocation: 'http://new.example.com' },
      ]);
      await syncLuckyCards('lucky');
      expect(mockFetchCachedFavicon).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('还原备份前等待当前同步及其图标写入，后续同步重新读取配置', async () => {
    const rules = Promise.withResolvers<LuckyReverseProxyRule[]>();
    const favicon =
      Promise.withResolvers<Awaited<ReturnType<typeof fetchCachedFavicon>>>();
    const restore = vi.fn(async () => mockConfigs({}));
    mockFetchRules.mockReturnValueOnce(rules.promise);
    mockFetchCachedFavicon.mockReturnValueOnce(favicon.promise);
    mockFindMany.mockResolvedValue([]);
    mockAggregate.mockResolvedValue({ _max: { order: null } } as never);
    mockCreate.mockResolvedValue({ id: 'card-new' } as never);

    const sync = syncLuckyCards('lucky');
    await vi.waitFor(() => expect(mockFetchRules).toHaveBeenCalledOnce());
    const backup = restoreAfterLuckySync(restore);
    expect(restore).not.toHaveBeenCalled();
    rules.resolve([activeRule]);
    await sync;
    expect(restore).not.toHaveBeenCalled();

    favicon.resolve({
      url: '/api/icons/file?path=cards/saved.png',
      source: 'html',
    });
    await backup;
    expect(mockUpdateMany).toHaveBeenCalledBefore(restore);
    await expect(syncLuckyCards('lucky')).rejects.toThrow('同步未启用');
    expect(mockCreate).toHaveBeenCalledOnce();
  });
});

it('旧 Gately 配置只在 Gately 读取，两种规则的跳过记录各自继承', async () => {
  mockConfigs({
    lucky: {
      ...config,
      provider: 'gately',
      defaultCategoryId: 'old-category',
      deletedRuleIds: ['rule:old', 'gately:l1:old'],
    },
  });

  await expect(getLuckyConfig('gately')).resolves.toMatchObject({
    enabled: true,
    defaultCategoryId: 'old-category',
    deletedRuleIds: ['gately:l1:old'],
  });
  await expect(getLuckyConfig('lucky')).resolves.toMatchObject({
    enabled: false,
    baseUrl: '',
    defaultCategoryId: null,
    deletedRuleIds: ['rule:old'],
  });

  await recordDeletedLuckyRules(['rule:new', 'gately:l1:new']);
  expect(mockSetUserPreference).toHaveBeenCalledWith(
    'sync:lucky',
    expect.objectContaining({ deletedRuleIds: ['rule:old', 'rule:new'] }),
    prisma,
  );
  expect(mockSetUserPreference).toHaveBeenCalledWith(
    'sync:gately',
    expect.objectContaining({
      deletedRuleIds: ['gately:l1:old', 'gately:l1:new'],
    }),
    prisma,
  );
});

describe('deleteMissingLuckyCards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfigs({ lucky: config });
  });

  it('一键删除失效卡片，但不写入永久跳过列表', async () => {
    mockFindMany.mockResolvedValue([
      luckyCard('card-1', 'qb', 'rule:qb', true),
      luckyCard('card-2', 'alist', 'rule:alist', true),
      luckyCard('card-3', 'active', 'rule:active', false),
      { id: 'card-4', name: 'manual', lucky: null },
      luckyCard('card-5', 'gately', 'gately:l1:s1', true),
    ] as never);

    mockDeleteMany.mockResolvedValue({ count: 2 });
    const ids = ['card-1', 'card-2', 'card-3', 'card-4', 'card-5'];
    await expect(deleteMissingLuckyCards('lucky', ids)).resolves.toBe(2);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ids } } }),
    );

    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['card-1', 'card-2'] } },
    });
    expect(mockSetUserPreference).not.toHaveBeenCalled();
  });

  it('没有失效卡片时不触发删除', async () => {
    mockFindMany.mockResolvedValue([
      luckyCard('card-active', 'active', 'rule:active', false),
    ] as never);

    await expect(
      deleteMissingLuckyCards('lucky', ['card-active']),
    ).resolves.toBe(0);
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });
});

describe('clearLuckyDefaultCategory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('匹配时把 defaultCategoryId 置 null 并写入', async () => {
    mockConfigs({
      lucky: { ...config, defaultCategoryId: 'cat-1' },
      'sync:gately': {
        ...config,
        provider: 'gately',
        defaultCategoryId: 'cat-1',
      },
    });

    await clearLuckyDefaultCategory('cat-1');

    expect(mockSetUserPreference).toHaveBeenCalledWith(
      'sync:lucky',
      expect.objectContaining({ defaultCategoryId: null }),
      prisma,
    );
    expect(mockSetUserPreference).toHaveBeenCalledWith(
      'sync:gately',
      expect.objectContaining({ defaultCategoryId: null }),
      prisma,
    );
  });

  it('不匹配时不写入', async () => {
    mockConfigs({ lucky: { ...config, defaultCategoryId: 'cat-1' } });

    await clearLuckyDefaultCategory('cat-other');

    expect(mockSetUserPreference).not.toHaveBeenCalled();
  });
});
