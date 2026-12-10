import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { getLegacySyncProvider } from '@/services/lucky';
import type { SyncProvider } from '@/types';

export function withSyncProvider(
  handler: (provider: SyncProvider, request: Request) => Promise<Response>,
) {
  return withAuth(async (_session, request) => {
    const provider = new URL(request.url).searchParams.get('provider');
    if (provider === null)
      return handler(await getLegacySyncProvider(), request);
    if (provider !== 'lucky' && provider !== 'gately') {
      return NextResponse.json({ error: '同步来源不合法' }, { status: 400 });
    }
    return handler(provider, request);
  });
}
