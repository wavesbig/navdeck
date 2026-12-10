import { NextResponse } from 'next/server';
import { validateBody } from '@/lib/api';
import { syncConfigUpdateSchema } from '@/lib/validation';
import { getLuckyConfig, updateLuckyConfig } from '@/services/lucky';
import { withSyncProvider } from '../with-sync-provider';

class SyncCategoryNotFoundError extends Error {}

export const GET = withSyncProvider(async (provider) => {
  return NextResponse.json(await getLuckyConfig(provider));
});

export const PATCH = withSyncProvider(async (provider, request) => {
  const parsed = validateBody(
    syncConfigUpdateSchema,
    await request.json().catch(() => null),
  );
  if (!parsed.ok) return parsed.response;
  const { restoreSkipped, ...changes } = parsed.data;

  try {
    const updated = await updateLuckyConfig(provider, async (config, tx) => {
      if (changes.defaultCategoryId) {
        const category = await tx.category.findUnique({
          where: { id: changes.defaultCategoryId },
          select: { id: true },
        });
        if (!category) throw new SyncCategoryNotFoundError();
      }

      return {
        ...config,
        ...changes,
        ...(restoreSkipped ? { deletedRuleIds: [] } : {}),
        ...((changes.baseUrl !== undefined &&
          changes.baseUrl !== config.baseUrl) ||
        (changes.openToken !== undefined &&
          changes.openToken !== config.openToken)
          ? { lastSyncAt: null }
          : {}),
      };
    });
    return NextResponse.json(updated);
  } catch (error) {
    if (!(error instanceof SyncCategoryNotFoundError)) throw error;
    return NextResponse.json(
      {
        error: '分类不存在',
        fieldErrors: { defaultCategoryId: ['分类不存在'] },
      },
      { status: 400 },
    );
  }
});
