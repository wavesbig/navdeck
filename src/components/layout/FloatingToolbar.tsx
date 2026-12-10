'use client';

import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu';
import { HStack } from '@astryxdesign/core/HStack';
import {
  IconButton,
  type IconButtonProps,
} from '@astryxdesign/core/IconButton';
import { useToast } from '@astryxdesign/core/Toast';
import {
  ArrowUpCircle,
  BookOpenText,
  Check,
  CircleUserRound,
  Command,
  Ellipsis,
  Grid2x2,
  Info,
  LayoutTemplate,
  ListChecks,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Settings,
  Star,
  Sun,
} from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { AboutDialog } from '@/components/layout/AboutDialog';
import {
  type AppearancePanelData,
  AppearanceQuickPanel,
} from '@/components/layout/AppearanceQuickPanel';
import {
  BATCH_DELETE_MODE_EVENT,
  CARD_SIMPLE_MODE_EVENT,
} from '@/components/layout/card-view-events';
import { EDIT_MODE_CHANGE_EVENT } from '@/components/layout/edit-mode-event';
import {
  UPDATE_DISMISS_KEY,
  UpdateNotification,
} from '@/components/layout/UpdateNotification';
import { CmdKModal } from '@/components/search/CmdKModal';
import { useTheme } from '@/hooks/useTheme';
import { useWidgetBarVisibility } from '@/hooks/useWidgetBarVisibility';
import {
  NETWORK_MODE_CHANGE_EVENT,
  NETWORK_MODE_META,
  NETWORK_MODE_ORDER,
} from '@/lib/network-mode';
import { preferencesApi, versionApi } from '@/services';
import type { NetworkMode, ThemeMode, VersionUpdateInfo } from '@/types';

interface FloatingToolbarProps {
  networkMode: NetworkMode;
  /** 卡片简洁模式（SSR 初始值） */
  cardSimpleMode: boolean;
  /** 页面有整体最大宽度框架时，相对框架绝对定位而非视口固定。 */
  withinFrame?: boolean;
  /** 外观快捷面板数据包（首页 SSR 取好传入；缺省时菜单不显示外观入口） */
  appearance?: AppearancePanelData;
}

interface ToolbarAction
  extends Pick<
    IconButtonProps,
    'label' | 'icon' | 'variant' | 'tooltip' | 'aria-pressed'
  > {
  id: string;
  onClick: () => void;
}

/** ESC 逐层退出画布模式：批量删除 → 编辑模式（统一管理，HomeContent/WidgetBar 不再各自监听 ESC） */
function useEscapeExitModes(
  editMode: boolean,
  batchMode: boolean,
  dispatchEditModeChange: (value: boolean) => void,
  dispatchBatchModeChange: (value: boolean) => void,
) {
  useEffect(() => {
    if (!editMode && !batchMode) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        // 逐层退出：先批量删除，再编辑模式
        if (batchMode) {
          dispatchBatchModeChange(false);
        } else if (editMode) {
          dispatchEditModeChange(false);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [editMode, batchMode, dispatchEditModeChange, dispatchBatchModeChange]);
}

function useToolbarUpdate() {
  /** 有新版本时的展示状态：update + 是否已被用户关闭（一次 setState 原子落定，无闪烁） */
  const [updateState, setUpdateState] = useState<{
    update: VersionUpdateInfo;
    dismissed: boolean;
  } | null>(null);
  // 挂载时检查更新：服务端 24h 节流，命中缓存无额外开销；失败静默
  useEffect(() => {
    let cancelled = false;
    versionApi
      .check()
      .then((result) => {
        if (!cancelled && result.updateAvailable && result.update) {
          const tag = result.update.tag;
          let dismissed = false;
          try {
            dismissed = window.localStorage.getItem(UPDATE_DISMISS_KEY) === tag;
          } catch {}
          setUpdateState({ update: result.update, dismissed });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 提示状态机：浮层（强提醒）与工具栏图标（常驻入口）互斥
  const activeUpdate =
    updateState !== null && !updateState.dismissed ? updateState.update : null;
  const dismissedUpdate = updateState?.dismissed ? updateState.update : null;

  const handleUpdateDismiss = (tag: string) => {
    try {
      window.localStorage.setItem(UPDATE_DISMISS_KEY, tag);
    } catch {}
    setUpdateState((previous) =>
      previous && previous.update.tag === tag
        ? { ...previous, dismissed: true }
        : previous,
    );
  };

  return {
    update: updateState?.update ?? null,
    activeUpdate,
    dismissedUpdate,
    handleUpdateDismiss,
  };
}

export function FloatingToolbar({
  networkMode,
  cardSimpleMode,
  withinFrame = false,
  appearance,
}: FloatingToolbarProps) {
  const [cmdKOpen, setCmdKOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [simpleMode, setSimpleMode] = useState(cardSimpleMode);
  const [netMode, setNetMode] = useState<NetworkMode>(networkMode);
  const { mode, resolved, setMode } = useTheme();
  const { visible: widgetBarVisible, setVisible: setWidgetBarVisible } =
    useWidgetBarVisibility();
  const showToast = useToast();
  const { update, activeUpdate, dismissedUpdate, handleUpdateDismiss } =
    useToolbarUpdate();
  // 批量删除仅作用于主页卡片，设置页不显示入口
  const pathname = usePathname();

  // dispatch 编辑模式变更（同时通知 HomeContent + WidgetBar）
  const dispatchEditModeChange = useCallback((value: boolean) => {
    setEditMode(value);
    window.dispatchEvent(
      new CustomEvent(EDIT_MODE_CHANGE_EVENT, { detail: value }),
    );
  }, []);

  // dispatch 批量删除模式变更（通知 HomeContent 进入卡片多选态）
  const dispatchBatchModeChange = useCallback((value: boolean) => {
    setBatchMode(value);
    window.dispatchEvent(
      new CustomEvent(BATCH_DELETE_MODE_EVENT, { detail: value }),
    );
  }, []);

  // 监听外部触发的编辑模式变更（如 WidgetBar 添加 widget 后自动进入编辑态）
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') setEditMode(detail);
    };
    window.addEventListener(EDIT_MODE_CHANGE_EVENT, handler);
    return () => window.removeEventListener(EDIT_MODE_CHANGE_EVENT, handler);
  }, []);

  // 监听外部触发的批量删除模式变更（如 HomeContent 底部操作条「取消」）
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') setBatchMode(detail);
    };
    window.addEventListener(BATCH_DELETE_MODE_EVENT, handler);
    return () => window.removeEventListener(BATCH_DELETE_MODE_EVENT, handler);
  }, []);

  // 监听外部触发的简洁模式变更（如外观快捷面板切换），保持工具栏按钮同步
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') setSimpleMode(detail);
    };
    window.addEventListener(CARD_SIMPLE_MODE_EVENT, handler);
    return () => window.removeEventListener(CARD_SIMPLE_MODE_EVENT, handler);
  }, []);

  // ESC 逐层退出画布模式：批量删除 → 编辑模式（统一管理，HomeContent/WidgetBar 不再各自监听 ESC）
  useEscapeExitModes(
    editMode,
    batchMode,
    dispatchEditModeChange,
    dispatchBatchModeChange,
  );

  // 监听设置页触发的网络模式变更，保持工具栏同步
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<NetworkMode>).detail;
      if (detail) setNetMode(detail);
    };
    window.addEventListener(NETWORK_MODE_CHANGE_EVENT, handler);
    return () => window.removeEventListener(NETWORK_MODE_CHANGE_EVENT, handler);
  }, []);

  // 切换卡片简洁模式：持久化 + 通知 HomeContent 即时生效
  const handleToggleSimpleMode = () => {
    const next = !simpleMode;
    setSimpleMode(next);
    void preferencesApi.update('cardSimpleMode', next).catch(() => {
      showToast({ body: '简洁模式未保存到服务端', type: 'error' });
    });
    window.dispatchEvent(
      new CustomEvent(CARD_SIMPLE_MODE_EVENT, { detail: next }),
    );
  };

  // 全局 Cmd+K / Ctrl+K 快捷键监听
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCmdKOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // 网络模式循环切换：auto → internal → external（原 NetworkToggle 逻辑）
  const handleCycleNetworkMode = async () => {
    const idx = NETWORK_MODE_ORDER.indexOf(netMode);
    const next = NETWORK_MODE_ORDER[(idx + 1) % NETWORK_MODE_ORDER.length];
    setNetMode(next);
    try {
      await preferencesApi.update('networkMode', next);
    } catch (e) {
      console.error('保存网络模式失败', e);
    }
    // 通知主页重新探测状态灯
    window.dispatchEvent(
      new CustomEvent(NETWORK_MODE_CHANGE_EVENT, { detail: next }),
    );
  };

  // 主题三态循环：明亮 → 暗黑 → 跟随系统（与设置页 ThemeForm 选项一致）
  const handleCycleTheme = () => {
    const next: ThemeMode =
      mode === 'light' ? 'dark' : mode === 'dark' ? 'system' : 'light';
    setMode(next);
    void preferencesApi.update('theme', next).catch(() => {
      showToast({ body: '主题未保存到服务端', type: 'error' });
    });
  };

  const network = NETWORK_MODE_META[netMode];
  const NetworkIcon = network.Icon;
  const themeLabel =
    mode === 'system' ? '跟随系统' : mode === 'dark' ? '暗黑' : '明亮';
  const ThemeIcon =
    mode === 'system' ? Monitor : resolved === 'dark' ? Moon : Sun;

  const environmentActions: ToolbarAction[] = [
    {
      id: 'network',
      label: `网络模式：${network.label}`,
      icon: <NetworkIcon size={16} />,
      variant: 'ghost',
      tooltip: `网络模式：${network.label}（点击切换）`,
      onClick: () => void handleCycleNetworkMode(),
    },
    {
      id: 'theme',
      label: `主题：${themeLabel}`,
      icon: <ThemeIcon size={16} />,
      variant: 'ghost',
      tooltip: `主题：${themeLabel}（点击循环切换）`,
      onClick: handleCycleTheme,
    },
  ];
  const viewActions: ToolbarAction[] = [
    {
      id: 'launcher',
      label: '快捷启动器',
      icon: <Command size={16} />,
      variant: 'ghost',
      tooltip: 'Cmd+K',
      onClick: () => setCmdKOpen(true),
    },
    {
      id: 'widgets',
      label: widgetBarVisible ? '隐藏 Widget' : '显示 Widget',
      icon: <Grid2x2 size={16} />,
      variant: widgetBarVisible ? 'secondary' : 'ghost',
      tooltip: widgetBarVisible ? '隐藏 Widget 横条' : '显示 Widget 横条',
      'aria-pressed': widgetBarVisible,
      onClick: () => setWidgetBarVisible(!widgetBarVisible),
    },
    {
      id: 'simple',
      label: simpleMode ? '退出简洁模式' : '卡片简洁模式',
      icon: <LayoutTemplate size={16} />,
      variant: simpleMode ? 'secondary' : 'ghost',
      tooltip: simpleMode ? '退出简洁模式' : '卡片简洁模式（仅图标）',
      'aria-pressed': simpleMode,
      onClick: handleToggleSimpleMode,
    },
  ];
  const editAction: ToolbarAction = {
    id: 'edit',
    label: editMode ? '完成' : '编辑',
    icon: editMode ? <Check size={16} /> : <Pencil size={16} />,
    variant: editMode ? 'primary' : 'ghost',
    tooltip: editMode ? '完成编辑（ESC）' : '编辑模式',
    onClick: () => {
      if (editMode && batchMode) dispatchBatchModeChange(false);
      dispatchEditModeChange(!editMode);
    },
  };
  const batchAction: ToolbarAction = {
    id: 'batch',
    label: batchMode ? '退出批量删除' : '批量删除卡片',
    icon: <ListChecks size={16} />,
    variant: batchMode ? 'secondary' : 'ghost',
    tooltip: batchMode ? '退出批量删除（ESC）' : '批量删除卡片',
    'aria-pressed': batchMode,
    onClick: () => dispatchBatchModeChange(!batchMode),
  };
  const modeActions =
    pathname === '/' ? [editAction, batchAction] : [editAction];
  const exitAction = batchMode ? batchAction : editMode ? editAction : null;
  const updateAction: ToolbarAction | null = dismissedUpdate && {
    id: 'update',
    label: `新版本 ${dismissedUpdate.tag} 可用`,
    icon: <ArrowUpCircle size={16} />,
    variant: 'secondary',
    tooltip: `新版本 ${dismissedUpdate.tag} 可用，点击查看更新日志`,
    onClick: () => setAboutOpen(true),
  };
  const desktopGroups = [environmentActions, viewActions, modeActions];
  if (updateAction) desktopGroups.push([updateAction]);

  return (
    <>
      <ToolbarControls
        withinFrame={withinFrame}
        desktopGroups={desktopGroups}
        menuActions={[
          ...modeActions.filter((action) => action !== exitAction),
          ...environmentActions,
          ...viewActions,
          ...(updateAction ? [updateAction] : []),
        ]}
        exitAction={exitAction}
        onOpenAbout={() => setAboutOpen(true)}
        onOpenAppearance={
          appearance ? () => setAppearanceOpen(true) : undefined
        }
      />

      <CmdKModal isOpen={cmdKOpen} onOpenChange={setCmdKOpen} />
      <AboutDialog
        isOpen={aboutOpen}
        onOpenChange={setAboutOpen}
        update={update}
      />
      {appearance && (
        <AppearanceQuickPanel
          isOpen={appearanceOpen}
          onOpenChange={setAppearanceOpen}
          data={appearance}
          cardSimpleMode={simpleMode}
        />
      )}
      {activeUpdate && (
        <UpdateNotification
          update={activeUpdate}
          onDismiss={handleUpdateDismiss}
        />
      )}
    </>
  );
}

function ToolbarControls({
  withinFrame,
  desktopGroups,
  menuActions,
  exitAction,
  ...menuHandlers
}: {
  withinFrame: boolean;
  desktopGroups: ToolbarAction[][];
  menuActions: ToolbarAction[];
  exitAction: ToolbarAction | null;
  onOpenAbout: () => void;
  onOpenAppearance?: () => void;
}) {
  const moreButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <HStack
      gap={1}
      align="center"
      className={`${withinFrame ? 'absolute' : 'fixed'} top-6 right-4 md:right-6 z-chrome rounded-full bg-surface/80 backdrop-blur-md border border-border shadow-float ${exitAction ? 'max-lg:p-1' : ''} lg:px-3 lg:py-1`}
    >
      <HStack gap={1} align="center" className="max-lg:hidden">
        {desktopGroups.map((group, index) => (
          <Fragment key={group[0].id}>
            {index > 0 && (
              <Divider
                orientation="vertical"
                className="mx-2 h-5"
                aria-hidden
              />
            )}
            {group.map(({ id, ...action }) => (
              <IconButton key={id} {...action} />
            ))}
          </Fragment>
        ))}
        <ToolbarUserMenu {...menuHandlers} />
      </HStack>
      <HStack gap={1} align="center" className="lg:hidden">
        {exitAction && (
          <Button
            label={exitAction.label}
            icon={exitAction.icon}
            variant={exitAction.variant}
            className="min-h-11 rounded-full!"
            onClick={() => {
              exitAction.onClick();
              moreButtonRef.current?.focus();
            }}
          />
        )}
        <ToolbarUserMenu
          {...menuHandlers}
          moreButtonRef={moreButtonRef}
          actions={menuActions}
        />
      </HStack>
    </HStack>
  );
}

/** 窄屏下在用户菜单中合并工具栏快捷操作。 */
function ToolbarUserMenu({
  onOpenAbout,
  onOpenAppearance,
  actions,
  moreButtonRef,
}: {
  onOpenAbout: () => void;
  onOpenAppearance?: () => void;
  actions?: ToolbarAction[];
  moreButtonRef?: React.Ref<HTMLButtonElement>;
}) {
  const router = useRouter();

  return (
    <DropdownMenu
      hasChevron={false}
      alignment="end"
      menuWidth={200}
      menuMaxHeight={actions ? 560 : undefined}
      button={{
        label: actions ? '更多操作' : '用户菜单',
        variant: 'ghost',
        size: actions ? 'lg' : 'md',
        isIconOnly: true,
        icon: actions ? <Ellipsis size={20} /> : <CircleUserRound size={16} />,
        className: actions ? 'min-h-11 min-w-11 rounded-full!' : undefined,
        ref: moreButtonRef,
      }}
    >
      {onOpenAppearance && (
        <DropdownMenuItem
          icon={<Palette size={16} />}
          label="外观"
          style={{ paddingInline: 12 }}
          onClick={onOpenAppearance}
        />
      )}
      <DropdownMenuItem
        icon={<Settings size={16} />}
        label="设置"
        style={{ paddingInline: 12 }}
        onClick={() => router.push('/settings')}
      />
      {actions && (
        <>
          <DropdownMenuDivider />
          {actions.map(({ id, label, icon, onClick }) => (
            <DropdownMenuItem
              key={id}
              label={label}
              icon={icon}
              onClick={onClick}
            />
          ))}
          <DropdownMenuDivider />
        </>
      )}
      <DropdownMenuItem
        icon={<BookOpenText size={16} />}
        label="使用帮助"
        style={{ paddingInline: 12 }}
        onClick={() =>
          window.open(
            'https://github.com/wavesbig/navdeck/blob/main/docs/manual.md',
            '_blank',
            'noopener',
          )
        }
      />
      <DropdownMenuItem
        icon={<Star size={16} />}
        label="点亮 Star"
        style={{ paddingInline: 12 }}
        onClick={() =>
          window.open(
            'https://github.com/wavesbig/navdeck',
            '_blank',
            'noopener',
          )
        }
      />
      <DropdownMenuItem
        icon={<LogOut size={16} />}
        label="退出登录"
        style={{ paddingInline: 12 }}
        onClick={() => {
          // NextAuth 返回的 url 依赖反代 Host；退出后用浏览器当前 origin 跳相对路径
          void signOut({ redirect: false, redirectTo: '/login' }).then(() => {
            router.replace('/login');
          });
        }}
      />
      <DropdownMenuDivider />
      <DropdownMenuItem
        icon={<Info size={16} />}
        label="关于"
        style={{ paddingInline: 12 }}
        onClick={onOpenAbout}
      />
    </DropdownMenu>
  );
}
