import { Card } from '@astryxdesign/core/Card';
import type { ContextMenuOption } from '@astryxdesign/core/ContextMenu';
import { ContextMenu } from '@astryxdesign/core/ContextMenu';
import { useToast } from '@astryxdesign/core/Toast';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { AppWindow, Check, Copy, Link2Off, Pencil, Trash2 } from 'lucide-react';
import { memo, useState } from 'react';
import { CardPreviewDialog } from '@/components/cards/CardPreviewDialog';
import { StatusDot } from '@/components/cards/StatusDot';
import { IconImage } from '@/components/icons/IconImage';
import type { CardStatus, Card as CardType } from '@/types';

/** 卡片视觉宽度，拖拽预览与网格间距计算共用 */
export const CARD_WIDTH = 80;

interface CardItemProps {
  card: CardType;
  status?: CardStatus;
  /**
   * 点击卡片跳转的 URL（由父组件根据网络模式决定）。
   * 仅在 interactive=true（默认）时使用；interactive=false 时可不传。
   */
  href?: string;
  /** 点击卡片时触发（fire-and-forget 单卡片探测） */
  onClick?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** 简洁模式：仅图标，不显示标题 */
  simple?: boolean;
  /** 是否显示右上角状态徽章（默认显示） */
  showStatus?: boolean;
  /** 批量选择模式：卡片不可交互，点击切换选中 */
  selectionMode?: boolean;
  /** 批量选择模式下是否已选中（仅 selectionMode 时使用） */
  selected?: boolean;
  /** 批量选择模式下点击卡片回调（参数 = 是否按住 Shift，用于范围选择） */
  onToggleSelect?: (shiftKey: boolean) => void;
  /**
   * 是否可交互（默认 true）。
   * - true：渲染 <a href> + 右键菜单 + 点击跳转
   * - false：渲染 <div>，无 href、无右键菜单、无跳转，
   *   用于排序模式与拖拽预览，避免 href="#" 之类的 dead link
   */
  interactive?: boolean;
}

/** 卡片右键菜单项（编辑 / 复制 URL / 删除），模块级以降低组件分支复杂度 */
function buildCardMenuItems({
  href,
  onEdit,
  onDelete,
  onOpenDialog,
  showToast,
}: {
  href?: string;
  onEdit?: () => void;
  onDelete?: () => void;
  onOpenDialog?: () => void;
  showToast: (opts: { body: string; type: 'info' | 'error' }) => void;
}): ContextMenuOption[] {
  if (!onEdit && !onDelete && !onOpenDialog) return [];
  return [
    ...(onEdit
      ? [
          {
            label: '编辑卡片',
            icon: <Pencil size={14} />,
            onClick: onEdit,
          },
          { type: 'divider' as const },
        ]
      : []),
    ...(onOpenDialog
      ? [
          {
            label: '弹框打开',
            icon: <AppWindow size={14} />,
            onClick: onOpenDialog,
          },
        ]
      : []),
    {
      label: '复制 URL',
      icon: <Copy size={14} />,
      onClick: async () => {
        if (!href) return;
        try {
          await navigator.clipboard.writeText(href);
          showToast({ body: '已复制链接', type: 'info' });
        } catch {
          showToast({ body: '复制失败', type: 'error' });
        }
      },
    },
    ...(onDelete
      ? [
          { type: 'divider' as const },
          {
            label: '删除卡片',
            icon: <Trash2 size={14} />,
            onClick: onDelete,
          },
        ]
      : []),
  ];
}

/**
 * 单个服务卡片
 *
 * 视觉规范（ui-spec §4.5）：
 * - 卡片本体 80×80px（仅图标 + 右上角状态灯）
 * - 标题在卡片下方独立区域
 * - 圆角 18px（--radius-widget，与 widget 栏统一）
 * - 边框 hair + 背景 paper-1
 * - hover：上浮 -2px + 阴影
 * - 状态徽章 10px 圆点（带描边环）在右上角，「未知」态不渲染
 * - 标题 13px / 字重 500，最多 2 行（line-clamp-2，长名字如 Audiobookshelf 可完整显示）
 *
 * 交互：
 * - 左键点击 → 新标签页打开 href
 * - 右键 → ContextMenu（编辑卡片 / 复制 URL / 删除卡片），遵循交互规范 §3
 *   好处：不占用卡片视觉空间，避免误触，符合桌面端操作习惯
 */
function CardItemImpl({
  card,
  status = 'unknown',
  href,
  onClick,
  onEdit,
  onDelete,
  simple = false,
  showStatus = true,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  interactive = true,
}: CardItemProps) {
  const showToast = useToast();
  // 弹框预览开关（点击 openInDialog 卡片 / 右键「弹框打开」）
  const [previewOpen, setPreviewOpen] = useState(false);

  const cardVisual = (
    <CardItemVisual
      card={card}
      status={status}
      showStatus={showStatus}
      selectionMode={selectionMode}
      selected={selected}
      simple={simple}
      interactive={interactive}
    />
  );

  if (selectionMode) {
    return (
      <button
        type="button"
        aria-pressed={selected}
        onClick={(e) => onToggleSelect?.(e.shiftKey)}
        className="group flex flex-col items-center gap-1.5 w-full sm:w-[80px] cursor-pointer focus:outline-none"
      >
        {cardVisual}
      </button>
    );
  }

  // 非交互模式：渲染 <div>，用于排序模式与拖拽预览，避免 dead link
  if (!interactive) {
    return (
      <div className="group flex flex-col items-center gap-1.5 w-full sm:w-[80px] cursor-grab active:cursor-grabbing">
        {cardVisual}
      </div>
    );
  }

  // 交互模式：渲染 <a href>，左键打开新标签页，右键 ContextMenu

  const openPreview = () => {
    if (!href) return;
    setPreviewOpen(true);
  };

  const items = buildCardMenuItems({
    href,
    onEdit,
    onDelete,
    showToast,
    onOpenDialog: href ? openPreview : undefined,
  });

  const cardContent = (
    <a
      href={href ?? '#'}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        // 弹框模式：点击不跳转，弹框 iframe 打开
        if (card.openInDialog && href) {
          e.preventDefault();
          setPreviewOpen(true);
        }
        onClick?.();
      }}
      className="group flex flex-col items-center gap-1.5 w-full sm:w-[80px] focus:outline-none"
    >
      {cardVisual}
    </a>
  );

  // 无回调时不启用 ContextMenu，直接返回卡片（保留默认右键菜单）
  // 仅打开时挂载：Dialog 关闭不卸载内容，iframe 会常驻加载（含未开启弹框打开的卡片）
  const previewDialog =
    href && previewOpen ? (
      <CardPreviewDialog
        isOpen
        onOpenChange={setPreviewOpen}
        name={card.name}
        href={href}
      />
    ) : null;

  if (items.length === 0) {
    return (
      <>
        {cardContent}
        {previewDialog}
      </>
    );
  }

  return (
    <>
      <ContextMenu
        items={items}
        menuWidth={180}
        label={`卡片：${card.name}`}
        presentation="adaptive"
      >
        {cardContent}
      </ContextMenu>
      {previewDialog}
    </>
  );
}

interface CardItemVisualProps {
  card: CardItemProps['card'];
  status: CardItemProps['status'];
  showStatus: boolean;
  selectionMode: boolean;
  selected: boolean;
  interactive: boolean;
  simple: boolean;
}

function CardItemVisual({
  card,
  status = 'unknown',
  showStatus,
  selectionMode,
  selected,
  simple,
  interactive = true,
}: CardItemVisualProps) {
  // 卡片视觉主体（由 <a> / <button> / <div> 包裹）
  return (
    <>
      <Card
        padding={0}
        className={`widget-card relative w-full aspect-square sm:w-[80px] sm:h-[80px] overflow-hidden transition-[translate,box-shadow] duration-200 ${interactive ? 'hover:-translate-y-px hover:shadow-md active:translate-y-0' : ''} group-focus-visible:ring-2 group-focus-visible:ring-accent ${card.lucky?.missing ? 'opacity-60' : ''} ${selected ? 'ring-2 ring-accent' : ''}`}
      >
        {/* 批量选择勾选框（左上角，与右上角状态徽章对称） */}
        {selectionMode && (
          <span
            className={`absolute top-2.5 left-2.5 z-selected flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-colors ${
              selected
                ? 'border-accent bg-accent text-on-accent'
                : 'border-border bg-surface/80'
            }`}
          >
            {selected && <Check size={9} strokeWidth={3} />}
          </span>
        )}

        {/* 右上角状态徽章：可配置显隐；「未知」不渲染，避免探测完成前满屏灰点噪音 */}
        {showStatus && status !== 'unknown' && (
          <span className="absolute top-2.5 right-2.5 z-raised flex">
            <StatusDot status={status} />
          </span>
        )}

        {/* 反代规则失效标记 */}
        {card.lucky?.missing && (
          <Tooltip content="反代规则已失效">
            <button
              type="button"
              aria-label="反代规则已失效"
              className="absolute top-1.5 left-1.5 z-raised text-warning focus-ring"
            >
              <Link2Off size={12} strokeWidth={1.5} />
            </button>
          </Tooltip>
        )}

        {/* 图标居中 */}
        <div className="w-full h-full flex items-center justify-center p-2 sm:p-2.5">
          <IconImage
            icon={card.icon}
            name={card.name}
            imageClassName="rounded-widget max-w-full max-h-full aspect-square"
            fallbackClassName="rounded-widget bg-accent/10 text-accent max-w-full max-h-full aspect-square"
          />
        </div>
      </Card>

      {/* 标题在卡片下方，允许 2 行截断以适配长名字（如 Audiobookshelf） */}
      {!simple && (
        <span
          title={card.name}
          className="block w-full sm:w-[80px] text-center text-xs font-medium leading-tight [overflow-wrap:anywhere] line-clamp-2 min-h-[1.75rem]"
        >
          {card.name}
        </span>
      )}
    </>
  );

  // 批量选择模式：渲染切换按钮（button 保证键盘可达），点击切换选中
}

/**
 * memo + 自定义比较器：拖拽时 dnd-kit 的 context 每帧变化会让所有
 * SortableCardItem 重渲染，CardItem 本体较重（ContextMenu/Tooltip 等），
 * 用「数据 props 逐个比较、回调 props 忽略」的比较器跳过无变化卡片。
 * 回调行为只依赖 card.id / props 数据（编辑、删除、点击探测），
 * 行为变化必然伴随数据 props 变化（如 selected / selectionMode），
 * 因此忽略回调是安全的。
 */
function areCardItemPropsEqual(a: CardItemProps, b: CardItemProps): boolean {
  return (
    a.card === b.card &&
    a.status === b.status &&
    a.href === b.href &&
    a.simple === b.simple &&
    a.showStatus === b.showStatus &&
    a.selectionMode === b.selectionMode &&
    a.selected === b.selected &&
    a.interactive === b.interactive
  );
}

export const CardItem = memo(CardItemImpl, areCardItemPropsEqual);

/** 参与比较的数据 props（回调 props 刻意忽略，行为只依赖数据 props） */
type ComparedDataProps =
  | 'card'
  | 'status'
  | 'href'
  | 'simple'
  | 'showStatus'
  | 'selectionMode'
  | 'selected'
  | 'interactive';

// 编译期守护：CardItemProps 去掉「已比较 prop + 已知回调」后必须为空，
// 否则说明新增了数据 prop 但比较器未同步，memo 会静默跳过渲染导致 UI 不更新
type AssertComparatorCoversAllDataProps =
  Exclude<
    keyof CardItemProps,
    ComparedDataProps | 'onClick' | 'onEdit' | 'onDelete' | 'onToggleSelect'
  > extends never
    ? true
    : ['areCardItemPropsEqual 未覆盖新增的数据 prop，请同步维护比较器'];

// 值恒为 true 即通过；新增未同步的 prop 时此行类型报错
const comparatorCoverageCheck: AssertComparatorCoversAllDataProps = true;
void comparatorCoverageCheck;
