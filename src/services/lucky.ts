import type { InputJsonValue } from '@prisma/client/runtime/client';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/db';
import { isGoogleFaviconUrl } from '@/lib/favicon';
import { fetchCachedFavicon } from '@/lib/favicon-cache';
import { fetchGatelyRules } from '@/lib/gately';
import {
  buildLuckyExternalUrl,
  DEFAULT_LUCKY_CONFIG,
  fetchLuckyRules,
  getAutoSyncIntervalMinutes,
  getRuleProvider,
  type LuckyReverseProxyRule,
  type LuckyServiceType,
  SYNC_PROVIDERS,
} from '@/lib/lucky';
import { getUserPreference, setUserPreference } from '@/lib/preferences';
import type {
  CardLuckyState,
  LuckyConfig,
  LuckyMissingCard,
  LuckySyncResult,
  SyncProvider,
} from '@/types';

/**
 * Lucky 同步 service
 *
 * 同步流程（手动或定时触发，全量同步）：
 * 1. 拉 Lucky 规则列表
 * 2. 查 NavDeck 所有带 lucky 字段的卡片，建 ruleId → card 映射
 * 3. 逐条 diff：
 *    - Lucky 有 / NavDeck 无 / 不在 deletedRuleIds → 新建卡片
 *    - Lucky 有 / NavDeck 有 / missing=true → 复活（置 false + 更新地址）
 *    - Lucky 有 / NavDeck 有 / missing=false → 更新名称和地址（仅未手动改名）
 *    - Lucky 无 / NavDeck 有 lucky.ruleId → 置 missing=true（等待用户手动清理）
 *    - 在 deletedRuleIds 里 → 跳过，永不拉回
 * 4. 更新 lastSyncAt
 */

/** 同步时只拉这些 serviceType 的规则（默认只同步反代） */
const SYNC_SERVICE_TYPES: LuckyServiceType[] = ['reverseproxy'];

const MINUTE_MS = 60_000;
const ICON_RETRY_MS = 24 * 60 * MINUTE_MS;

const processState = globalThis as typeof globalThis & {
  luckySyncByProvider?: {
    inFlight: Partial<Record<SyncProvider, Promise<LuckySyncResult>>>;
    queue: Promise<unknown>;
    iconWrites: Set<Promise<unknown>>;
    timer?: NodeJS.Timeout;
  };
};
// 启动钩子和路由可能由 Next.js 打进不同的 bundle。
processState.luckySyncByProvider ??= {
  inFlight: {},
  queue: Promise.resolve(),
  iconWrites: new Set(),
};
const syncState = processState.luckySyncByProvider;

export async function getLegacySyncProvider(): Promise<SyncProvider> {
  const legacy = await getUserPreference('lucky', DEFAULT_LUCKY_CONFIG);
  return legacy?.provider === 'gately' ? 'gately' : 'lucky';
}

export async function getLuckyConfig(
  provider: SyncProvider,
  client = prisma as Prisma.TransactionClient,
): Promise<LuckyConfig> {
  const stored = await getUserPreference<LuckyConfig | null>(
    `sync:${provider}`,
    null,
    client,
  );
  if (stored) return { ...stored, provider };

  const legacy = await getUserPreference('lucky', DEFAULT_LUCKY_CONFIG, client);
  return {
    ...DEFAULT_LUCKY_CONFIG,
    ...((legacy?.provider ?? 'lucky') === provider ? legacy : null),
    provider,
    deletedRuleIds: (legacy?.deletedRuleIds ?? []).filter(
      (id) => getRuleProvider(id) === provider,
    ),
  };
}

export async function updateLuckyConfig(
  provider: SyncProvider,
  update: (
    config: LuckyConfig,
    tx: Prisma.TransactionClient,
  ) => LuckyConfig | Promise<LuckyConfig>,
): Promise<LuckyConfig> {
  return prisma.$transaction(async (tx) => {
    const config = await getLuckyConfig(provider, tx);
    const updated = await update(config, tx);
    if (updated !== config)
      await setUserPreference(`sync:${provider}`, updated, tx);
    return updated;
  });
}

/** 分类删除后清理默认分类引用，避免同步时外键失败（可传 tx 在事务内执行） */
export async function clearLuckyDefaultCategory(
  categoryId: string,
  tx?: Prisma.TransactionClient,
): Promise<void> {
  const client = tx ?? prisma;
  for (const provider of SYNC_PROVIDERS) {
    const config = await getLuckyConfig(provider, client);
    if (config.defaultCategoryId === categoryId) {
      await setUserPreference(
        `sync:${provider}`,
        { ...config, defaultCategoryId: null },
        client,
      );
    }
  }
}

export async function recordDeletedLuckyRules(
  ruleIds: string[],
): Promise<void> {
  for (const provider of SYNC_PROVIDERS) {
    const ids = ruleIds.filter((id) => getRuleProvider(id) === provider);
    if (ids.length === 0) continue;
    await updateLuckyConfig(provider, (config) => ({
      ...config,
      deletedRuleIds: [...new Set([...config.deletedRuleIds, ...ids])],
    }));
  }
}

// 迁移旧卡片和分配分类内顺序时，两种来源串行写入。
function queueSyncOperation<T>(operation: () => Promise<T>): Promise<T> {
  const pending = syncState.queue.then(operation);
  syncState.queue = pending.catch(() => {});
  return pending;
}

// 等待已启动的图标写入，防止备份还原后旧任务覆盖同 ID 的卡片及文件。
export function restoreAfterLuckySync<T>(
  restore: () => Promise<T>,
): Promise<T> {
  return queueSyncOperation(async () => {
    await Promise.allSettled(syncState.iconWrites);
    return restore();
  });
}

/**
 * 触发一次同步
 *
 * @returns 同步结果统计
 * @throws 配置缺失 / Lucky API 调用失败时抛错
 */
export function syncLuckyCards(
  provider: SyncProvider,
  automatic = false,
): Promise<LuckySyncResult> {
  syncState.inFlight[provider] ??= queueSyncOperation(() =>
    runSync(provider, automatic),
  ).finally(() => {
    delete syncState.inFlight[provider];
  });
  return syncState.inFlight[provider];
}

/** 每分钟检查是否到期，失败后按相同间隔重试。 */
export function startLuckyAutoSync() {
  if (syncState.timer) return;

  const lastAttemptAt = { lucky: 0, gately: 0 };
  const check = async (provider: SyncProvider) => {
    const config = await getLuckyConfig(provider);
    if (
      !config.enabled ||
      !config.autoSync ||
      !config.baseUrl ||
      !config.openToken ||
      syncState.inFlight[provider]
    )
      return;
    const now = Date.now();
    const lastSyncAt = Date.parse(config.lastSyncAt ?? '') || 0;
    const interval = getAutoSyncIntervalMinutes(config) * MINUTE_MS;
    if (now - Math.max(lastSyncAt, lastAttemptAt[provider]) < interval) return;
    lastAttemptAt[provider] = now;
    const result = await syncLuckyCards(provider, true);
    if (result.errors.length > 0)
      console.warn(
        `${provider} 自动同步有 ${result.errors.length} 条规则处理失败`,
      );
  };

  syncState.timer = setInterval(() => {
    for (const provider of SYNC_PROVIDERS) {
      void check(provider).catch(() =>
        console.warn(`${provider} 自动同步失败`),
      );
    }
  }, MINUTE_MS).unref();
}

async function runSync(
  provider: SyncProvider,
  automatic: boolean,
): Promise<LuckySyncResult> {
  const config = await getLuckyConfig(provider);
  const providerName = provider === 'gately' ? 'Gately' : 'Lucky';

  if (!config.enabled || (automatic && !config.autoSync)) {
    throw new Error(`${providerName} 同步未启用`);
  }
  if (!config.baseUrl || !config.openToken) {
    throw new Error(`${providerName} 配置不完整，请填写后台地址和令牌`);
  }

  const fetchRules = provider === 'gately' ? fetchGatelyRules : fetchLuckyRules;
  const allRules = await fetchRules(config.baseUrl, config.openToken);
  const rules = allRules.filter((r) =>
    SYNC_SERVICE_TYPES.includes(r.serviceType),
  );

  const latestConfig = await getLuckyConfig(provider);
  if (
    !latestConfig.enabled ||
    (automatic && !latestConfig.autoSync) ||
    latestConfig.baseUrl !== config.baseUrl ||
    latestConfig.openToken !== config.openToken
  ) {
    throw new Error('同步配置已变更，请重新同步');
  }

  // 2. 查 NavDeck 已有 lucky 卡片，建 ruleId → card 映射
  // 不用 where 过滤 lucky（JsonNullableFilter 的 null 查询在 Prisma 7 + SQLite 较繁琐），
  // 单用户场景卡片数量有限，全量查后在应用层过滤即可
  const [allCards, luckyEnabled] = await Promise.all([
    prisma.card.findMany(),
    provider === 'gately' &&
      getLuckyConfig('lucky').then((lucky) => lucky.enabled),
  ]);
  const ruleIdToCard = new Map<string, (typeof allCards)[number]>();
  const legacyCardsByUrl = new Map<string, (typeof allCards)[number] | null>();
  for (const card of allCards) {
    if (!card.lucky) continue;
    const state = card.lucky as unknown as CardLuckyState;
    if (!state.ruleId || state.superseded) continue;
    const cardProvider = getRuleProvider(state.ruleId);
    if (cardProvider === provider) {
      ruleIdToCard.set(state.ruleId, card);
    } else if (provider === 'gately' && !luckyEnabled && card.externalUrl) {
      const url = URL.parse(card.externalUrl)?.href;
      if (url) {
        legacyCardsByUrl.set(url, legacyCardsByUrl.has(url) ? null : card);
      }
    }
  }

  // Gately 导入 Lucky 规则时会分配新 ID，仅在外网地址一对一匹配时沿用旧卡片。
  const ruleCountsByUrl = new Map<string, number>();
  if (legacyCardsByUrl.size > 0) {
    for (const rule of rules) {
      if (!rule.externalUrl) continue;
      const url = new URL(rule.externalUrl).href;
      ruleCountsByUrl.set(url, (ruleCountsByUrl.get(url) ?? 0) + 1);
    }
  }

  const deletedSet = new Set(latestConfig.deletedRuleIds);
  const syncedAt = Date.now();
  const now = new Date(syncedAt).toISOString();
  const result: LuckySyncResult = {
    created: 0,
    updated: 0,
    markedMissing: 0,
    skipped: 0,
    errors: [],
  };

  // 3. 逐条 diff（Lucky 侧有的规则）
  const seenRuleIds = new Set<string>();
  for (const rule of rules) {
    seenRuleIds.add(rule.ruleId);

    // 在已删除列表里 → 跳过
    if (deletedSet.has(rule.ruleId)) {
      result.skipped++;
      continue;
    }

    // URL 构建可能因畸形规则域名抛 TypeError，纳入单条规则隔离，
    // 避免一条坏规则中断整轮同步（已建卡片结果丢失、lastSyncAt 不更新）
    let externalUrl: string;
    try {
      externalUrl =
        rule.externalUrl ??
        buildLuckyExternalUrl(
          rule.frontendDomain,
          config.baseUrl,
          rule.listenPort,
          rule.enableTLS,
        );
    } catch (e) {
      result.errors.push(
        `规则 ${rule.ruleId}（${rule.frontendDomain}）URL 构建失败: ${e instanceof Error ? e.message : String(e)}`,
      );
      continue;
    }
    const currentCard = ruleIdToCard.get(rule.ruleId);
    const gatelyUrl = rule.externalUrl && new URL(rule.externalUrl).href;
    const migratedCard =
      gatelyUrl &&
      ruleCountsByUrl.get(gatelyUrl) === 1 &&
      (!currentCard || URL.parse(currentCard.externalUrl)?.href === gatelyUrl)
        ? legacyCardsByUrl.get(gatelyUrl)
        : null;
    const existing = migratedCard ?? currentCard;
    const preferredName = deriveCardName(rule.frontendDomain, rule.name);
    const legacyName = deriveCardName(rule.frontendDomain);
    const needsRename =
      provider === 'lucky' &&
      Boolean(rule.name?.trim()) &&
      existing?.name === legacyName &&
      preferredName !== legacyName;

    if (!existing) {
      // 新建卡片
      try {
        await createLuckyCard(rule, externalUrl, latestConfig, now);
        result.created++;
      } catch (e) {
        result.errors.push(
          `新建 ${rule.frontendDomain} 失败: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    } else {
      // 已有卡片：更新地址 + 复活（若 missing=true）
      const state = existing.lucky as unknown as CardLuckyState;
      const wasMissing = state.missing;
      const urlsChanged =
        existing.internalUrl !== rule.backendLocation ||
        existing.externalUrl !== externalUrl;
      const needsIconRefresh =
        !migratedCard &&
        hasAutoFavicon(existing, [
          existing.internalUrl,
          existing.externalUrl,
        ]) &&
        (urlsChanged ||
          syncedAt - (Date.parse(state.iconAttemptedAt ?? '') || 0) >=
            ICON_RETRY_MS);
      const needsUpdate =
        migratedCard ||
        needsRename ||
        wasMissing ||
        needsIconRefresh ||
        urlsChanged;

      if (needsUpdate) {
        try {
          const update = {
            where: { id: existing.id },
            data: {
              name: needsRename ? preferredName : existing.name,
              internalUrl: rule.backendLocation,
              externalUrl,
              lucky: {
                ...state,
                ruleId: rule.ruleId,
                missing: false,
                syncedAt: now,
                ...(needsIconRefresh && { iconAttemptedAt: now }),
              } as unknown as InputJsonValue,
            },
          };
          if (migratedCard && currentCard) {
            await prisma.$transaction(async (tx) => {
              await tx.card.update(update);
              await tx.card.update({
                where: { id: currentCard.id },
                data: {
                  lucky: {
                    ruleId: rule.ruleId,
                    missing: true,
                    superseded: true,
                    syncedAt: now,
                  },
                },
              });
            });
            result.markedMissing++;
          } else {
            await prisma.card.update(update);
          }
          result.updated++;
          if (needsIconRefresh) {
            refreshCardIcon(
              existing.id,
              existing.icon,
              rule.backendLocation,
              externalUrl,
            );
          }
        } catch (e) {
          result.errors.push(
            `更新 ${rule.frontendDomain} 失败: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
    }
  }

  // 4. 标记失效：NavDeck 有但 Lucky 侧已删除或禁用的规则
  for (const [ruleId, card] of ruleIdToCard) {
    if (seenRuleIds.has(ruleId)) continue;
    // 在已删除列表里 → 不处理（这是用户手动删过的卡片）
    if (deletedSet.has(ruleId)) continue;

    const state = card.lucky as unknown as CardLuckyState;
    if (state.missing) continue; // 已标记过

    try {
      await prisma.card.update({
        where: { id: card.id },
        data: {
          lucky: {
            ...state,
            missing: true,
            syncedAt: now,
          } as unknown as InputJsonValue,
        },
      });
      result.markedMissing++;
    } catch (e) {
      result.errors.push(
        `标记失效 ${ruleId} 失败: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  // 5. 更新 lastSyncAt
  // 重新读取最新配置再更新（避免覆盖同步过程中用户的配置变更）
  await updateLuckyConfig(provider, (fresh) =>
    fresh.baseUrl === config.baseUrl && fresh.openToken === config.openToken
      ? { ...fresh, lastSyncAt: now }
      : fresh,
  );

  return result;
}

/** 查询 Lucky 已标记失效的卡片 */
export async function getMissingLuckyCards(
  provider: SyncProvider,
  ids?: string[],
): Promise<LuckyMissingCard[]> {
  const allCards = await prisma.card.findMany({
    where: ids ? { id: { in: ids } } : undefined,
    select: { id: true, name: true, lucky: true },
  });

  return allCards.flatMap((card) => {
    if (!card.lucky) return [];
    const state = card.lucky as unknown as CardLuckyState;
    if (
      !state.missing ||
      !state.ruleId ||
      getRuleProvider(state.ruleId) !== provider
    ) {
      return [];
    }

    return [
      {
        id: card.id,
        name: card.name,
        ruleId: state.ruleId,
        ...(state.superseded && { superseded: true }),
      },
    ];
  });
}

/**
 * 手动删除已失效的 Lucky 卡片
 *
 * 不写入 deletedRuleIds：若 Lucky 规则后续恢复，下次同步会重新创建。
 */
export function deleteMissingLuckyCards(
  provider: SyncProvider,
  ids: string[],
): Promise<number> {
  return queueSyncOperation(async () => {
    if (ids.length === 0) return 0;
    const missingCards = await getMissingLuckyCards(provider, ids);
    if (missingCards.length === 0) return 0;

    const { count } = await prisma.card.deleteMany({
      where: { id: { in: missingCards.map((card) => card.id) } },
    });
    return count;
  });
}

/**
 * 创建 Lucky 同步卡片
 *
 * - name：从子域名前缀生成（alist.example.com → "alist"）
 * - icon：异步抓 favicon，失败用空字符串（前端展示占位符）
 * - categoryId：用配置的默认分类
 */
async function createLuckyCard(
  rule: LuckyReverseProxyRule,
  externalUrl: string,
  config: LuckyConfig,
  syncedAt: string,
): Promise<void> {
  const name = deriveCardName(rule.frontendDomain, rule.name);

  // 新卡片 order = 同分类下最大 order + 1
  const maxOrder = await prisma.card.aggregate({
    _max: { order: true },
    where: { categoryId: config.defaultCategoryId ?? null },
  });
  const order = (maxOrder._max.order ?? -1) + 1;

  const luckyState: CardLuckyState = {
    ruleId: rule.ruleId,
    missing: false,
    syncedAt,
    iconAttemptedAt: syncedAt,
  };

  // 先创建卡片（icon 空字符串），favicon 异步抓取后更新
  // 避免串行抓取 N 个 favicon 阻塞同步流程（每个最多 5s 超时）
  const card = await prisma.card.create({
    data: {
      name,
      internalUrl: rule.backendLocation,
      externalUrl,
      icon: '',
      description: null,
      categoryId: config.defaultCategoryId ?? null,
      order,
      lucky: luckyState as unknown as InputJsonValue,
    },
  });

  refreshCardIcon(card.id, '', rule.backendLocation, externalUrl);
}

function refreshCardIcon(
  id: string,
  previousIcon: string,
  internalUrl: string,
  externalUrl: string,
) {
  const pending = fetchCachedFavicon(internalUrl, externalUrl)
    .then((favicon) => {
      if (favicon) {
        return prisma.card.updateMany({
          where: { id, icon: previousIcon, internalUrl, externalUrl },
          data: { icon: favicon.url },
        });
      }
    })
    .catch(() => {
      // 保留现有图标，退避后再尝试。
    })
    .finally(() => syncState.iconWrites.delete(pending));
  syncState.iconWrites.add(pending);
}

/**
 * 从子域名生成卡片名
 *
 * 优先使用 Lucky 子规则名称；否则用子域名前缀。
 * alist.example.com → "alist"
 * www.example.com → "www"（这种情况下用户大概率会手动改名）
 *
 * 冲突处理留给调用方（多条规则前缀相同时，由 DB unique 约束兜底失败，
 * 当前实现暂不自动追加域名后缀，保持简单）。
 */
function deriveCardName(frontendDomain: string, subRuleName?: string): string {
  const name = subRuleName?.trim();
  if (name) return name;

  // IP 地址（含端口）：用完整地址作为名字（避免 "192" 这种无意义前缀）
  if (/^\d+\.\d+\.\d+\.\d+/.test(frontendDomain)) {
    return frontendDomain;
  }
  const firstDot = frontendDomain.indexOf('.');
  if (firstDot <= 0) return frontendDomain;
  return frontendDomain.slice(0, firstDot);
}

/**
 * 判断 Lucky 自动同步卡片的 icon 是否仍是自动抓取结果。
 *
 * 空值和旧 Google S2 图标一定刷新；与内/外网同源的绝对 favicon 是旧版
 * 同步留下的内网地址，也刷新。上传 / 图标库等用户选择不会被覆盖。
 */
function hasAutoFavicon(
  card: { icon: string },
  sourceUrls: [string, string],
): boolean {
  if (!card.icon || isGoogleFaviconUrl(card.icon)) return true;
  if (!/^https?:\/\//i.test(card.icon)) return false;

  try {
    const iconOrigin = new URL(card.icon).origin;
    return sourceUrls.some((sourceUrl) => {
      try {
        return new URL(sourceUrl).origin === iconOrigin;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}
