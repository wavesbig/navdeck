'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { List, ListItem } from '@astryxdesign/core/List';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { CategorySelector } from '@/components/categories/CategorySelector';
import {
  type FormMessage,
  FormSaveBar,
} from '@/components/settings/FormSaveBar';
import { SettingsSection } from '@/components/settings/SettingsSection';
import {
  DEFAULT_AUTO_SYNC_INTERVAL_MINUTES,
  getAutoSyncIntervalMinutes,
  MIN_AUTO_SYNC_INTERVAL_MINUTES,
} from '@/lib/lucky';
import { ApiError } from '@/lib/request/ApiError';
import { request } from '@/lib/request/request';
import type {
  Category,
  LuckyConfig,
  LuckyDeleteMissingResult,
  LuckyMissingCard,
  LuckyMissingCardsResult,
  LuckySyncResult,
  SyncProvider,
} from '@/types';

interface LuckyConfigFormProps {
  initialProvider: SyncProvider;
  initialConfigs: Record<SyncProvider, LuckyConfig>;
  categories: Category[];
  initialMissingCards: Record<SyncProvider, LuckyMissingCard[]>;
}

const SYNC_PROVIDER_STORAGE_KEY = 'navdeck:sync-provider';

const INTERVAL_OPTIONS = [
  { value: String(MIN_AUTO_SYNC_INTERVAL_MINUTES), label: '15 分钟' },
  { value: '30', label: '30 分钟' },
  {
    value: String(DEFAULT_AUTO_SYNC_INTERVAL_MINUTES),
    label: '1 小时（默认）',
  },
  { value: '180', label: '3 小时' },
  { value: '360', label: '6 小时' },
];

export function LuckyConfigForm({
  initialProvider,
  initialConfigs,
  categories,
  initialMissingCards,
}: LuckyConfigFormProps) {
  const [provider, setProvider] = useState(initialProvider);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SYNC_PROVIDER_STORAGE_KEY);
      if (stored === 'lucky' || stored === 'gately') setProvider(stored);
    } catch {
      // 浏览器限制访问本地存储时使用默认来源。
    }
  }, []);

  const selectProvider = (value: string) => {
    if (value !== 'lucky' && value !== 'gately') return;
    setProvider(value);
    try {
      window.localStorage.setItem(SYNC_PROVIDER_STORAGE_KEY, value);
    } catch {
      // 浏览器限制访问本地存储时仍可切换来源。
    }
  };

  const lucky = useProviderSync(
    'lucky',
    initialConfigs.lucky,
    initialMissingCards.lucky,
    provider === 'lucky',
  );
  const gately = useProviderSync(
    'gately',
    initialConfigs.gately,
    initialMissingCards.gately,
    provider === 'gately',
  );
  const {
    config,
    originalConfig,
    isDirty,
    updateField,
    busy,
    saving,
    setConfig,
    msg,
    setMsg,
    handleSave,
    handleToggleEnabled,
    syncing,
    canSync,
    handleSync,
    syncResult,
    syncError,
    handleForceResync,
    cleanupMessage,
    setCleanupMessage,
    missingCards,
    lastSyncAt,
    deletingMissing,
    handleDeleteMissing,
  } = provider === 'gately' ? gately : lucky;
  const isGately = provider === 'gately';
  const providerName = isGately ? 'Gately' : 'Lucky';
  const interval = String(getAutoSyncIntervalMinutes(config));
  const intervalOptions = INTERVAL_OPTIONS.some(
    ({ value }) => value === interval,
  )
    ? INTERVAL_OPTIONS
    : [
        ...INTERVAL_OPTIONS,
        { value: interval, label: `${interval} 分钟（已设置）` },
      ];

  return (
    <VStack gap={6}>
      <SettingsSection
        title="反代规则同步"
        description="Lucky 和 Gately 可同时启用，各自设置新卡片分类"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <VStack gap={5}>
            <FormLayout>
              <SegmentedControl
                label="同步来源"
                value={provider}
                onChange={selectProvider}
              >
                <SegmentedControlItem value="lucky" label="Lucky" />
                <SegmentedControlItem value="gately" label="Gately" />
              </SegmentedControl>
              <Switch
                label="启用规则同步"
                value={config.enabled}
                onChange={handleToggleEnabled}
                isLoading={saving}
                isDisabled={busy}
                description="开启后可手动同步"
                labelPosition="start"
                labelSpacing="spread"
                width="100%"
              />
              <Switch
                label="自动同步"
                value={config.autoSync ?? false}
                onChange={(value) => updateField('autoSync', value)}
                isDisabled={busy || !config.enabled}
                description="开启并保存后，NavDeck 会在后台同步当前来源。"
                labelPosition="start"
                labelSpacing="spread"
                width="100%"
              />
              <Selector
                key={provider}
                label="自动同步间隔"
                options={intervalOptions}
                value={interval}
                onChange={(value) =>
                  updateField('autoSyncIntervalMinutes', Number(value))
                }
                isDisabled={busy || !config.autoSync || !config.enabled}
                width="100%"
              />

              <TextInput
                label={`${providerName} 后台地址`}
                description="内网地址或域名均可"
                value={config.baseUrl}
                onChange={(v) => updateField('baseUrl', v)}
                width="100%"
                placeholder={
                  isGately
                    ? 'http://192.168.1.1:16680'
                    : 'http://192.168.1.1:16601'
                }
                isDisabled={busy}
                hasClear
                isRequired
              />
              <TextInput
                label={isGately ? 'API 令牌' : 'OpenToken'}
                description={
                  isGately
                    ? '在 Gately 后台「系统 → 设置 → API 令牌」新建，Web 服务选「只读」'
                    : 'Lucky 后台「设置」页最底部获取'
                }
                type="password"
                value={config.openToken}
                onChange={(v) => updateField('openToken', v)}
                width="100%"
                placeholder={isGately ? 'gtl_…' : 'Lucky OpenToken'}
                isDisabled={busy}
                hasClear
                isRequired
              />
              <CategorySelector
                categories={categories}
                label="新卡片默认分类"
                description={
                  isGately
                    ? '新建卡片放入所选分类，已有卡片在原分类更新。从 Lucky 迁移时，请先停用 Lucky，再同步 Gately。'
                    : '新建卡片放入所选分类，已有卡片在原分类更新。'
                }
                value={config.defaultCategoryId}
                onChange={(value) =>
                  updateField('defaultCategoryId', value || null)
                }
                isDisabled={busy}
                isOptional
              />
            </FormLayout>

            <FormSaveBar
              message={msg}
              isDirty={isDirty}
              saving={saving}
              onReset={() => {
                setConfig(originalConfig);
                setMsg(null);
              }}
            />
          </VStack>
        </form>
      </SettingsSection>

      <SyncSection
        lastSyncAt={lastSyncAt}
        syncing={syncing}
        canSync={canSync}
        onSync={handleSync}
        syncResult={syncResult}
        syncError={syncError}
        onRestore={() => void handleForceResync()}
      />

      {cleanupMessage && (
        <Banner
          status={cleanupMessage.type}
          title={cleanupMessage.text}
          isDismissable
          onDismiss={() => setCleanupMessage(null)}
        />
      )}

      {missingCards.length > 0 && (
        <MissingCardsSection
          cards={missingCards}
          deleting={deletingMissing}
          isDisabled={busy}
          onDelete={() => void handleDeleteMissing()}
        />
      )}
    </VStack>
  );
}

function useProviderSync(
  provider: SyncProvider,
  initialConfig: LuckyConfig,
  initialMissingCards: LuckyMissingCard[],
  isActive: boolean,
) {
  const [config, setConfig] = useState<LuckyConfig>(initialConfig);
  const [originalConfig, setOriginalConfig] =
    useState<LuckyConfig>(initialConfig);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<FormMessage | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<LuckySyncResult | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [deletingMissing, setDeletingMissing] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState<FormMessage | null>(
    null,
  );

  const isDirty = JSON.stringify(config) !== JSON.stringify(originalConfig);
  const busy = saving || syncing || deletingMissing;
  const configUrl = `/api/lucky/config?provider=${provider}`;
  const missingUrl = `/api/lucky/missing-cards?provider=${provider}`;
  const { mutate } = useSWRConfig();
  const { data: status } = useSWR<LuckyMissingCardsResult>(
    isActive ? missingUrl : null,
    { refreshInterval: 60_000 },
  );
  const missingCards = status?.cards ?? initialMissingCards;

  /** 更新单个字段 */
  const updateField = <K extends keyof LuckyConfig>(
    key: K,
    value: LuckyConfig[K],
  ) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  /** 启用开关：即时保存（Switch 语义） */
  const handleToggleEnabled = async (checked: boolean) => {
    const newConfig = { ...config, enabled: checked };
    setConfig(newConfig);
    setSaving(true);
    setMsg(null);
    try {
      const saved = await request<LuckyConfig>(configUrl, {
        method: 'PATCH',
        body: { enabled: checked },
      });
      setOriginalConfig(saved);
      setConfig({
        ...newConfig,
        lastSyncAt: saved.lastSyncAt,
        deletedRuleIds: saved.deletedRuleIds,
      });
      setMsg({ type: 'success', text: '已保存' });
    } catch (e) {
      if (e instanceof ApiError && e.isNetworkError) {
        setMsg({ type: 'error', text: '网络错误' });
      } else {
        setMsg({ type: 'error', text: '保存失败' });
      }
      updateField('enabled', originalConfig.enabled);
    } finally {
      setSaving(false);
    }
  };

  /** 保存配置（baseUrl / openToken / defaultCategoryId） */
  const handleSave = async () => {
    if (!isDirty) return;
    setSaving(true);
    setMsg(null);
    try {
      const { baseUrl, openToken, defaultCategoryId, autoSync } = config;
      const saved = await request<LuckyConfig>(configUrl, {
        method: 'PATCH',
        body: {
          baseUrl,
          openToken,
          defaultCategoryId,
          autoSync,
          autoSyncIntervalMinutes: getAutoSyncIntervalMinutes(config),
        },
      });
      if (
        saved.baseUrl !== originalConfig.baseUrl ||
        saved.openToken !== originalConfig.openToken
      ) {
        setSyncResult(null);
        setSyncError(null);
      }
      setConfig(saved);
      setOriginalConfig(saved);
      void mutate(missingUrl);
      setMsg({ type: 'success', text: '已保存' });
    } catch (e) {
      if (e instanceof ApiError && e.isNetworkError) {
        setMsg({ type: 'error', text: '网络错误' });
      } else {
        setMsg({
          type: 'error',
          text: e instanceof ApiError ? e.message : '保存失败',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  /** 触发同步 */
  const handleSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    setSyncError(null);
    setCleanupMessage(null);
    try {
      const result = await request<LuckySyncResult>(
        `/api/lucky/sync?provider=${provider}`,
        {
          method: 'POST',
        },
      );
      setSyncResult(result);
      // 同步后重新拉取配置（更新 lastSyncAt）
      try {
        const [fresh] = await Promise.all([
          request<LuckyConfig>(configUrl),
          mutate(missingUrl),
        ]);
        setConfig(fresh);
        setOriginalConfig(fresh);
      } catch {
        // 拉取失败不影响同步结果展示
      }
    } catch (e) {
      if (e instanceof ApiError) {
        setSyncError(e.message);
      } else {
        setSyncError('同步失败');
      }
    } finally {
      setSyncing(false);
    }
  };

  /** 手动一键删除 Lucky 失效卡片，不记录永久跳过，规则恢复后可重建 */
  const handleDeleteMissing = async () => {
    setDeletingMissing(true);
    setCleanupMessage(null);
    try {
      const result = await request<LuckyDeleteMissingResult>(missingUrl, {
        method: 'DELETE',
        body: { ids: missingCards.map((card) => card.id) },
      });
      setCleanupMessage({
        type: 'success',
        text:
          result.deleted > 0
            ? `已删除 ${result.deleted} 张失效卡片`
            : '所选卡片已无需清理',
      });
      await mutate(missingUrl).catch(() => {});
    } catch (e) {
      setCleanupMessage({
        type: 'error',
        text: e instanceof ApiError ? e.message : '删除失效卡片失败',
      });
    } finally {
      setDeletingMissing(false);
    }
  };

  /** 恢复跳过的规则：清空跳过列表并立即重新同步 */
  const handleForceResync = async () => {
    setSyncing(true);
    try {
      const saved = await request<LuckyConfig>(configUrl, {
        method: 'PATCH',
        body: { restoreSkipped: true },
      });
      setConfig(saved);
      setOriginalConfig(saved);
      await handleSync();
    } catch (e) {
      setSyncResult(null);
      setSyncError(e instanceof ApiError ? e.message : '恢复跳过数据失败');
    } finally {
      setSyncing(false);
    }
  };

  const canSync =
    config.enabled &&
    !!config.baseUrl &&
    !!config.openToken &&
    !busy &&
    !isDirty;

  return {
    config,
    originalConfig,
    isDirty,
    updateField,
    busy,
    saving,
    setConfig,
    msg,
    setMsg,
    handleSave,
    handleToggleEnabled,
    syncing,
    canSync,
    handleSync,
    syncResult,
    syncError,
    handleForceResync,
    cleanupMessage,
    setCleanupMessage,
    missingCards,
    lastSyncAt: status ? status.lastSyncAt : config.lastSyncAt,
    deletingMissing,
    handleDeleteMissing,
  };
}

interface SyncSectionProps {
  /** 上次同步时间（ISO 字符串） */
  lastSyncAt: string | null;
  syncing: boolean;
  canSync: boolean;
  onSync: () => void;
  syncResult: LuckySyncResult | null;
  syncError: string | null;
  onRestore: () => void;
}

/** 手动同步操作 + 结果展示区块 */
function SyncSection({
  lastSyncAt,
  syncing,
  canSync,
  onSync,
  syncResult,
  syncError,
  onRestore,
}: SyncSectionProps) {
  return (
    <SettingsSection
      title="手动同步"
      description={
        lastSyncAt
          ? `上次同步：${new Date(lastSyncAt).toLocaleString('zh-CN', {
              timeZone: 'Asia/Shanghai',
            })}（上海时间）`
          : '尚未同步'
      }
      actions={
        <Button
          label={syncing ? '同步中…' : '立即同步'}
          variant="secondary"
          size="sm"
          isDisabled={!canSync}
          isLoading={syncing}
          onClick={onSync}
          icon={<RefreshCw size={14} strokeWidth={1.5} />}
        />
      }
    >
      <VStack gap={4}>
        {syncResult && (
          <Banner
            collapsible={false}
            status={syncResult.errors.length > 0 ? 'warning' : 'success'}
            title={
              syncResult.errors.length > 0 ? '部分规则同步失败' : '同步完成'
            }
            description={`新建 ${syncResult.created} · 更新 ${syncResult.updated} · 标记失效 ${syncResult.markedMissing} · 跳过 ${syncResult.skipped}`}
          >
            {(syncResult.updated > 0 ||
              syncResult.errors.length > 0 ||
              syncResult.skipped > 0) && (
              <VStack gap={2}>
                {syncResult.updated > 0 && (
                  <Text type="supporting">
                    已更新的卡片仍在原分类。要调整分类，可回到首页进入编辑模式，将卡片拖到目标分类。
                  </Text>
                )}
                {syncResult.errors.length > 0 && (
                  <VStack gap={1}>
                    {syncResult.errors.map((error) => (
                      <Text key={error} type="supporting">
                        {error}
                      </Text>
                    ))}
                  </VStack>
                )}

                {syncResult.skipped > 0 && (
                  <Button
                    label="恢复跳过数据"
                    variant="secondary"
                    size="sm"
                    isDisabled={!canSync}
                    onClick={onRestore}
                  />
                )}
              </VStack>
            )}
          </Banner>
        )}

        {syncError && (
          <Banner status="error" title="同步失败" description={syncError} />
        )}
      </VStack>
    </SettingsSection>
  );
}

interface MissingCardsSectionProps {
  cards: LuckyMissingCard[];
  deleting: boolean;
  isDisabled: boolean;
  onDelete: () => void;
}

/** Lucky 失效卡片列表 + 一键删除操作 */
function MissingCardsSection({
  cards,
  deleting,
  isDisabled,
  onDelete,
}: MissingCardsSectionProps) {
  return (
    <SettingsSection
      title="失效卡片"
      description="包括来源规则已失效的卡片，以及迁移时留下的重复卡片。"
      actions={
        <Button
          label={`删除 ${cards.length} 张`}
          variant="destructive"
          size="sm"
          isDisabled={isDisabled}
          isLoading={deleting}
          onClick={onDelete}
          icon={<Trash2 size={14} strokeWidth={1.5} />}
        />
      }
    >
      <List density="compact" hasDividers>
        {cards.map((card) => (
          <ListItem
            key={card.id}
            label={card.name}
            description={card.superseded ? '迁移产生的重复卡片' : card.ruleId}
          />
        ))}
      </List>
    </SettingsSection>
  );
}
