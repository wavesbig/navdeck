import { NextResponse } from 'next/server';
import { validateBody } from '@/lib/api';
import { deleteMissingSyncCardsSchema } from '@/lib/validation';
import {
  deleteMissingLuckyCards,
  getLuckyConfig,
  getMissingLuckyCards,
} from '@/services/lucky';
import { withSyncProvider } from '../with-sync-provider';

/**
 * Lucky 失效卡片 API
 * - GET: 查询已标记失效的卡片
 * - DELETE: 手动一键删除失效卡片
 */
export const GET = withSyncProvider(async (provider) => {
  try {
    const [{ lastSyncAt }, cards] = await Promise.all([
      getLuckyConfig(provider),
      getMissingLuckyCards(provider),
    ]);
    return NextResponse.json({ cards, lastSyncAt });
  } catch (e) {
    const message = e instanceof Error ? e.message : '查询失效卡片失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
});

export const DELETE = withSyncProvider(async (provider, request) => {
  const parsed = validateBody(
    deleteMissingSyncCardsSchema,
    await request.json().catch(() => null),
  );
  if (!parsed.ok) return parsed.response;
  try {
    const deleted = await deleteMissingLuckyCards(provider, parsed.data.ids);
    return NextResponse.json({ deleted });
  } catch (e) {
    const message = e instanceof Error ? e.message : '删除失效卡片失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
});
