'use client';

import {
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  isCategoryDroppableId,
  parseCategoryDroppableId,
} from '@/lib/category-droppable';
import {
  cardPendingDeletes,
  EMPTY_PENDING_DELETE_SET,
} from '@/lib/pending-delete';
import { cardsApi } from '@/services/cards';
import type { Card, CardReorderItem, Category } from '@/types';

const getEmptyHiddenSet = () => EMPTY_PENDING_DELETE_SET;

/** 找到卡片所在分组（categoryId 为 null 表示未分类） */
function locateCard(
  cardId: string,
  categories: Category[],
  unclassified: Card[],
): { categoryId: string | null } | null {
  for (const cat of categories) {
    if (cat.cards?.some((c) => c.id === cardId)) {
      return { categoryId: cat.id };
    }
  }
  if (unclassified.some((c) => c.id === cardId)) {
    return { categoryId: null };
  }
  return null;
}

/** 按 id 查找卡片 */
function findCardById(
  cardId: string,
  categories: Category[],
  unclassified: Card[],
): Card | null {
  for (const cat of categories) {
    const found = cat.cards?.find((c) => c.id === cardId);
    if (found) return found;
  }
  return unclassified.find((c) => c.id === cardId) ?? null;
}

/** 调用 reorder API 持久化，返回是否成功 */
async function persistReorder(items: CardReorderItem[]): Promise<boolean> {
  try {
    await cardsApi.reorder(items);
    return true;
  } catch (e) {
    console.error('reorder failed', e);
    return false;
  }
}

interface UseCardReorderResult {
  localCategories: Category[];
  localUnclassified: Card[];
  activeCard: Card | null;
  sensors: ReturnType<typeof useSensors>;
  handleDragStart: (event: DragStartEvent) => void;
  handleDragEnd: (event: DragEndEvent) => void;
  /** 乐观隐藏卡片（仅 UI，不覆盖其他待删项），重复调用返回 false */
  removeCardOptimistic: (cardId: string) => boolean;
  /** 服务端删除成功后标记为已确认（继续隐藏直到 props 对账移除） */
  confirmCardDeleted: (cardId: string) => void;
  /** 恢复被乐观隐藏的卡片到原分类（原位置仍在时直接显现） */
  restoreCard: (card: Card) => void;
}

/**
 * 卡片拖拽排序 hook
 *
 * - 维护本地分类/未分类状态，prop 变化时通过 effect 同步
 * - 同分类内排序 + 跨分类拖拽（含 categoryId 更新）
 * - 乐观更新本地 state，异步 persistReorder 持久化
 */
export function useCardReorder(
  categories: Category[],
  unclassifiedCards: Card[],
): UseCardReorderResult {
  // 本地副本：拖拽时乐观更新（立即响应 + 异步 persist），prop 变化时同步
  // 不能用 useMemo：拖拽 mutation 需要写入本地临时状态，useMemo 只能派生不能修改
  const [localCategories, setLocalCategories] =
    useState<Category[]>(categories);
  const [localUnclassified, setLocalUnclassified] =
    useState<Card[]>(unclassifiedCards);
  const [activeCard, setActiveCard] = useState<Card | null>(null);

  const hiddenCardIds = useSyncExternalStore(
    cardPendingDeletes.subscribe,
    cardPendingDeletes.getSnapshot,
    getEmptyHiddenSet,
  );

  // prop 变化时同步本地状态，并与已确认删除项对账（未到期的待删项继续保持隐藏）
  useEffect(() => {
    setLocalCategories(categories);
    setLocalUnclassified(unclassifiedCards);
    const serverIds: string[] = [];
    for (const cat of categories) {
      for (const card of cat.cards ?? []) serverIds.push(card.id);
    }
    for (const card of unclassifiedCards) serverIds.push(card.id);
    cardPendingDeletes.reconcile(serverIds);
  }, [categories, unclassifiedCards]);

  // 派生可见列表：任何时候都过滤掉待删/已确认未对账的卡片，避免刷新时跳回 UI
  const visibleCategories = useMemo(
    () =>
      hiddenCardIds.size === 0
        ? localCategories
        : localCategories.map((c) => ({
            ...c,
            cards: c.cards?.filter((card) => !hiddenCardIds.has(card.id)) ?? [],
          })),
    [localCategories, hiddenCardIds],
  );
  const visibleUnclassified = useMemo(
    () =>
      hiddenCardIds.size === 0
        ? localUnclassified
        : localUnclassified.filter((c) => !hiddenCardIds.has(c.id)),
    [localUnclassified, hiddenCardIds],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    const id = event.active.id as string;
    const card = findCardById(id, visibleCategories, visibleUnclassified);
    setActiveCard(card);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveCard(null);

    if (!over || active.id === over.id) return;

    const activeId = active.id as string;
    const overId = over.id as string;

    const activeLoc = locateCard(
      activeId,
      visibleCategories,
      visibleUnclassified,
    );

    if (!activeLoc) return;

    // over 是分类区域 droppable：跨分类拖到空白区域，把卡片放到目标分类末尾
    if (isCategoryDroppableId(overId)) {
      const targetCategoryId = parseCategoryDroppableId(overId);

      // 同分类拖到自身区域：忽略
      if (activeLoc.categoryId === targetCategoryId) return;

      const fromCards =
        activeLoc.categoryId === null
          ? [...visibleUnclassified]
          : [
              ...(visibleCategories.find((c) => c.id === activeLoc.categoryId)
                ?.cards ?? []),
            ];
      const toCards =
        targetCategoryId === null
          ? [...visibleUnclassified]
          : [
              ...(visibleCategories.find((c) => c.id === targetCategoryId)
                ?.cards ?? []),
            ];

      const fromIndex = fromCards.findIndex((c) => c.id === activeId);
      if (fromIndex === -1) return;

      const [moved] = fromCards.splice(fromIndex, 1);
      const updatedMoved: Card = { ...moved, categoryId: targetCategoryId };
      toCards.push(updatedMoved);

      if (activeLoc.categoryId === null) {
        setLocalUnclassified(fromCards);
      } else {
        setLocalCategories((prev) =>
          prev.map((c) =>
            c.id === activeLoc.categoryId ? { ...c, cards: fromCards } : c,
          ),
        );
      }

      if (targetCategoryId === null) {
        setLocalUnclassified(toCards);
      } else {
        setLocalCategories((prev) =>
          prev.map((c) =>
            c.id === targetCategoryId ? { ...c, cards: toCards } : c,
          ),
        );
      }

      // 合并 from + to 为一次 API 调用（避免并发 persist 导致顺序不一致）
      const allItems: CardReorderItem[] = [
        ...fromCards.map(
          (c, i): CardReorderItem => ({
            id: c.id,
            order: i,
            categoryId: activeLoc.categoryId,
          }),
        ),
        ...toCards.map(
          (c, i): CardReorderItem => ({
            id: c.id,
            order: i,
            categoryId: targetCategoryId,
          }),
        ),
      ];
      void persistReorder(allItems).then((ok) => {
        if (!ok) {
          // 持久化失败：回滚到 prop 原始状态
          setLocalCategories(categories);
          setLocalUnclassified(unclassifiedCards);
        }
      });
      return;
    }

    const overLoc = locateCard(overId, visibleCategories, visibleUnclassified);

    if (!overLoc) return;

    if (activeLoc.categoryId === overLoc.categoryId) {
      // 同分类内排序
      const cards =
        activeLoc.categoryId === null
          ? [...visibleUnclassified]
          : [
              ...(visibleCategories.find((c) => c.id === activeLoc.categoryId)
                ?.cards ?? []),
            ];

      const oldIndex = cards.findIndex((c) => c.id === activeId);
      const newIndex = cards.findIndex((c) => c.id === overId);

      if (oldIndex === -1 || newIndex === -1) return;

      const [moved] = cards.splice(oldIndex, 1);
      cards.splice(newIndex, 0, moved);

      if (activeLoc.categoryId === null) {
        setLocalUnclassified(cards);
      } else {
        setLocalCategories((prev) =>
          prev.map((c) =>
            c.id === activeLoc.categoryId ? { ...c, cards } : c,
          ),
        );
      }

      void persistReorder(
        cards.map(
          (c, i): CardReorderItem => ({
            id: c.id,
            order: i,
            categoryId: activeLoc.categoryId,
          }),
        ),
      ).then((ok) => {
        if (!ok) {
          // 持久化失败：回滚到 prop 原始状态
          setLocalCategories(categories);
          setLocalUnclassified(unclassifiedCards);
        }
      });
    } else {
      // 跨分类拖拽：从 activeLoc 移到 overLoc
      const fromCards =
        activeLoc.categoryId === null
          ? [...visibleUnclassified]
          : [
              ...(visibleCategories.find((c) => c.id === activeLoc.categoryId)
                ?.cards ?? []),
            ];
      const toCards =
        overLoc.categoryId === null
          ? [...visibleUnclassified]
          : [
              ...(visibleCategories.find((c) => c.id === overLoc.categoryId)
                ?.cards ?? []),
            ];

      const fromIndex = fromCards.findIndex((c) => c.id === activeId);
      const overIndex = toCards.findIndex((c) => c.id === overId);

      if (fromIndex === -1) return;

      const [moved] = fromCards.splice(fromIndex, 1);
      const updatedMoved: Card = { ...moved, categoryId: overLoc.categoryId };

      // 判断鼠标在 over 卡片左半还是右半，决定前/后插入
      // 右半部分 → 插入到 over 卡片后面；左半部分 → 插入到 over 卡片前面
      const overRect = over.rect;
      const activeRect = active.rect.current.translated;
      const activeCenterX = activeRect
        ? activeRect.left + activeRect.width / 2
        : 0;
      const overCenterX = overRect ? overRect.left + overRect.width / 2 : 0;
      const insertAfter = activeCenterX > overCenterX;
      const insertIndex =
        overIndex === -1
          ? toCards.length
          : insertAfter
            ? overIndex + 1
            : overIndex;
      toCards.splice(insertIndex, 0, updatedMoved);

      if (activeLoc.categoryId === null) {
        setLocalUnclassified(fromCards);
      } else {
        setLocalCategories((prev) =>
          prev.map((c) =>
            c.id === activeLoc.categoryId ? { ...c, cards: fromCards } : c,
          ),
        );
      }

      if (overLoc.categoryId === null) {
        setLocalUnclassified(toCards);
      } else {
        setLocalCategories((prev) =>
          prev.map((c) =>
            c.id === overLoc.categoryId ? { ...c, cards: toCards } : c,
          ),
        );
      }

      // 合并 from + to 为一次 API 调用（避免并发 persist 导致顺序不一致）
      const crossItems: CardReorderItem[] = [
        ...fromCards.map(
          (c, i): CardReorderItem => ({
            id: c.id,
            order: i,
            categoryId: activeLoc.categoryId,
          }),
        ),
        ...toCards.map(
          (c, i): CardReorderItem => ({
            id: c.id,
            order: i,
            categoryId: overLoc.categoryId,
          }),
        ),
      ];
      void persistReorder(crossItems).then((ok) => {
        if (!ok) {
          // 持久化失败：回滚到 prop 原始状态
          setLocalCategories(categories);
          setLocalUnclassified(unclassifiedCards);
        }
      });
    }
  };

  /** 乐观隐藏卡片（仅 UI 不持久化），无本地列表闭包依赖，避免 CardItem memo 读到陈旧状态 */
  const removeCardOptimistic = useCallback((cardId: string): boolean => {
    return cardPendingDeletes.markPending(cardId);
  }, []);

  /** 服务端删除成功后标记为已确认 */
  const confirmCardDeleted = useCallback((cardId: string) => {
    cardPendingDeletes.markConfirmed(cardId);
  }, []);

  /** 恢复被乐观隐藏的卡片（原位置仍在时直接显现；若期间被拖拽重排覆盖则补回末尾） */
  const restoreCard = useCallback((card: Card) => {
    cardPendingDeletes.restore(card.id);
    if (card.categoryId === null) {
      setLocalUnclassified((prev) =>
        prev.some((c) => c.id === card.id) ? prev : [...prev, card],
      );
    } else {
      setLocalCategories((prev) =>
        prev.map((c) => {
          if (c.id !== card.categoryId) return c;
          const existing = c.cards ?? [];
          return existing.some((item) => item.id === card.id)
            ? c
            : { ...c, cards: [...existing, card] };
        }),
      );
    }
  }, []);

  return {
    localCategories: visibleCategories,
    localUnclassified: visibleUnclassified,
    activeCard,
    sensors,
    handleDragStart,
    handleDragEnd,
    removeCardOptimistic,
    confirmCardDeleted,
    restoreCard,
  };
}
