export type PendingDeleteStatus = 'pending' | 'confirmed';

export interface PendingDeleteStore {
  /** 标记 id 进入待删态（已在集合中时返回 false，防止重复触发删除） */
  markPending: (id: string) => boolean;
  /** 服务端删除成功后标记为已确认，继续隐藏直到权威数据不再包含该 id */
  markConfirmed: (id: string) => void;
  /** 撤销或删除失败时恢复可见 */
  restore: (id: string) => void;
  /** 服务端权威列表到达时，清理已确认且已不在服务端列表中的 id */
  reconcile: (serverIds: Iterable<string>) => void;
  /** 是否仍有尚未提交到服务端的待删项 */
  hasPending: () => boolean;
  /** 是否仍有已提交但尚未与服务端数据对账完成的项 */
  hasConfirmed: () => boolean;
  /** 当前应隐藏的全部 id（引用稳定的只读集合，供 useSyncExternalStore 消费） */
  getSnapshot: () => ReadonlySet<string>;
  /** 订阅隐藏集合变化 */
  subscribe: (listener: () => void) => () => void;
  /** 重置内部状态（仅测试用） */
  reset: () => void;
}

/** SSR 阶段的空集合快照（引用稳定，避免 useSyncExternalStore 无限重渲染） */
export const EMPTY_PENDING_DELETE_SET: ReadonlySet<string> = new Set();

/**
 * 可撤销删除的「待删隐藏集」状态机
 *
 * 解决连续右键删除多个项时的跳动问题：
 * - 待删项（5 秒撤销窗口内或 DELETE 请求进行中）保持 `pending`，
 *   任何 router.refresh() / SWR 重验证返回的旧服务端数据都不会让它跳回 UI；
 * - 删除请求成功后转为 `confirmed`，继续隐藏直到权威数据里确实不再包含该 id
 *   （避免并发在途的旧刷新把刚删完的项刷回来），随后由 reconcile 自动清理；
 * - 撤销或删除失败时调用 restore(id)，只恢复这一个项，不影响其他待删项。
 */
export function createPendingDeleteStore(): PendingDeleteStore {
  const entries = new Map<string, PendingDeleteStatus>();
  const listeners = new Set<() => void>();
  let snapshot: ReadonlySet<string> = EMPTY_PENDING_DELETE_SET;

  const rebuildSnapshot = () => {
    snapshot =
      entries.size === 0 ? EMPTY_PENDING_DELETE_SET : new Set(entries.keys());
    for (const listener of listeners) listener();
  };

  return {
    markPending(id: string): boolean {
      if (entries.has(id)) return false;
      entries.set(id, 'pending');
      rebuildSnapshot();
      return true;
    },

    markConfirmed(id: string): void {
      if (!entries.has(id)) return;
      entries.set(id, 'confirmed');
      // 隐藏 id 集合本身未变化，无需通知重渲染
    },

    restore(id: string): void {
      if (!entries.delete(id)) return;
      rebuildSnapshot();
    },

    reconcile(serverIds: Iterable<string>): void {
      if (entries.size === 0) return;
      const present = new Set(serverIds);
      let changed = false;
      for (const [id, status] of entries) {
        if (status === 'confirmed' && !present.has(id)) {
          entries.delete(id);
          changed = true;
        }
      }
      if (changed) rebuildSnapshot();
    },

    hasPending(): boolean {
      for (const status of entries.values()) {
        if (status === 'pending') return true;
      }
      return false;
    },

    hasConfirmed(): boolean {
      for (const status of entries.values()) {
        if (status === 'confirmed') return true;
      }
      return false;
    },

    getSnapshot(): ReadonlySet<string> {
      return snapshot;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset(): void {
      if (entries.size === 0) return;
      entries.clear();
      rebuildSnapshot();
    },
  };
}

/** 首页卡片待删隐藏集（跨组件 / 重挂载共享，与 Toast 撤销窗口生命周期对齐） */
export const cardPendingDeletes = createPendingDeleteStore();

/** Widget 实例待删隐藏集（防止 SWR 聚焦重验证把撤销窗口内的 widget 刷回来） */
export const widgetPendingDeletes = createPendingDeleteStore();
