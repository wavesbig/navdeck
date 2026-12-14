'use client';

import { Button } from '@astryxdesign/core/Button';
import { useToast } from '@astryxdesign/core/Toast';
import { RotateCcw } from 'lucide-react';
import { useCallback } from 'react';

interface UndoableDeleteOptions {
  /** 被删除项的显示名称 */
  label: string;
  /** 5 秒超时后执行的实际删除（持久化） */
  onConfirm: () => void | Promise<void>;
  /** 用户点击撤销时执行的恢复操作 */
  onUndo: () => void;
}

/**
 * 可撤销删除 hook
 *
 * 基于 Astryx Toast 的 endContent 实现撤销按钮：
 * 1. 调用 scheduleDelete → 显示 toast「已删除「xxx」 [撤销]」
 * 2. 5 秒超时 → onConfirm（持久化删除）
 * 3. 点击撤销 → onUndo（恢复 UI）→ 关闭 toast
 * 4. 5 秒内刷新/关闭页面 → pagehide 时立即 flush 所有待确认的 onConfirm
 *
 * 调用方负责乐观更新（立即从 UI 移除）和恢复（撤销时放回去）。
 */
/**
 * 待确认删除注册表（模块级，跨组件共享）
 *
 * 5 秒撤销计时器挂在 toast 生命周期上，页面刷新/关闭会把计时器一起销毁，
 * 导致删除请求从未发出（用户感知：删了一刷新又回来）。
 * pagehide 时统一 flush 所有待确认的删除，配合请求层 keepalive 保证发完。
 */
interface PendingDeleteEntry {
  /** 仅提交持久化删除（用于 toast 自然消失、手动关闭或 pagehide flush） */
  confirm: () => void;
  /** 挤出可视栈上限时：立即提交删除并关闭对应 toast，避免被 ToastViewport 卸载后又复活 */
  flush: () => void;
}

/** 与 Astryx ToastViewport 默认 maxVisible=5 对齐 */
const MAX_CONCURRENT_UNDO_TOASTS = 5;

const pendingEntries = new Set<PendingDeleteEntry>();
let flushListenerRegistered = false;

function registerFlushListener() {
  if (flushListenerRegistered || typeof window === 'undefined') return;
  flushListenerRegistered = true;
  window.addEventListener('pagehide', () => {
    for (const entry of [...pendingEntries]) entry.confirm();
  });
}

export function useUndoableDelete() {
  const showToast = useToast();

  const scheduleDelete = useCallback(
    (options: UndoableDeleteOptions) => {
      registerFlushListener();
      // 超过 ToastViewport 可见上限时，先立即提交并关闭最早一条撤销 toast，
      // 避免旧 toast 被 ToastViewport 挤出可视区卸载、计时暂停后又重新弹出
      while (pendingEntries.size >= MAX_CONCURRENT_UNDO_TOASTS) {
        const oldest = pendingEntries.values().next().value;
        if (!oldest) break;
        oldest.flush();
      }

      // settled 保证 confirm/undo 只生效一次（toast 超时、撤销、挤出 flush、pagehide 互斥）
      let settled = false;
      let dismiss: (() => void) | null = null;
      const entry: PendingDeleteEntry = {
        confirm: () => {
          if (settled) return;
          settled = true;
          pendingEntries.delete(entry);
          options.onConfirm();
        },
        flush: () => {
          entry.confirm();
          dismiss?.();
        },
      };
      pendingEntries.add(entry);

      dismiss = showToast({
        body: `已删除「${options.label}」`,
        type: 'info',
        isAutoHide: true,
        autoHideDuration: 5000,
        endContent: (
          <Button
            label="撤销"
            size="sm"
            variant="ghost"
            icon={<RotateCcw size={12} />}
            onClick={() => {
              if (settled) return;
              settled = true;
              pendingEntries.delete(entry);
              options.onUndo();
              dismiss?.();
            }}
          />
        ),
        onHide: () => {
          // 超时（auto）与手动关闭（manual）都提交删除；
          // 撤销路径已 settled，confirm 幂等，此处兜底保证删除必然持久化
          entry.confirm();
        },
      });
    },
    [showToast],
  );

  return { scheduleDelete };
}
