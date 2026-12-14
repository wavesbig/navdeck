import { describe, expect, it, vi } from 'vitest';
import {
  createPendingDeleteStore,
  EMPTY_PENDING_DELETE_SET,
} from './pending-delete';

describe('createPendingDeleteStore', () => {
  it('连续删除多个项时，先完成项触发对账不会让其余待删项重新显示', () => {
    const store = createPendingDeleteStore();

    expect(store.markPending('card-1')).toBe(true);
    expect(store.markPending('card-2')).toBe(true);
    expect(store.markPending('card-3')).toBe(true);
    // 同一 id 重复标记返回 false，防止重复弹出 toast / 重复发请求
    expect(store.markPending('card-2')).toBe(false);

    // card-1 的 5 秒倒计时先到期并完成 DELETE
    store.markConfirmed('card-1');
    expect(store.hasPending()).toBe(true);
    expect(store.hasConfirmed()).toBe(true);

    // 服务端刷新返回仍包含 card-2 / card-3 的数据
    store.reconcile(['card-2', 'card-3', 'card-4']);

    // card-1 已从服务端消失并完成对账清理，card-2 / card-3 仍被隐藏
    expect([...store.getSnapshot()]).toEqual(['card-2', 'card-3']);
    expect(store.hasConfirmed()).toBe(false);
    expect(store.hasPending()).toBe(true);
  });

  it('并发旧刷新仍包含已确认项时，不提前清理以免短暂闪回', () => {
    const store = createPendingDeleteStore();
    store.markPending('card-1');
    store.markConfirmed('card-1');

    // 在途旧 RSC 刷新先落地，仍带回 card-1
    store.reconcile(['card-1', 'card-2']);
    expect(store.getSnapshot().has('card-1')).toBe(true);

    // 新刷新落地，不再包含 card-1 → 清理
    store.reconcile(['card-2']);
    expect(store.getSnapshot()).toBe(EMPTY_PENDING_DELETE_SET);
    expect(store.hasConfirmed()).toBe(false);
  });

  it('撤销单个项只恢复该项，不影响其他待删项', () => {
    const store = createPendingDeleteStore();
    store.markPending('w-1');
    store.markPending('w-2');

    store.restore('w-1');

    expect(store.getSnapshot().has('w-1')).toBe(false);
    expect(store.getSnapshot().has('w-2')).toBe(true);
  });

  it('markConfirmed 不改变隐藏集合，不触发多余重渲染', () => {
    const store = createPendingDeleteStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.markPending('a');
    expect(listener).toHaveBeenCalledTimes(1);
    const snapBefore = store.getSnapshot();

    store.markConfirmed('a');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(snapBefore);

    // 对账后实际移除才触发通知
    store.reconcile([]);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot()).toBe(EMPTY_PENDING_DELETE_SET);

    unsubscribe();
  });
});
