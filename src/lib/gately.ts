import { z } from 'zod';
import type { LuckyReverseProxyRule } from './lucky';

const siteSchema = z.object({
  key: z.string(),
  name: z.string().optional(),
  enable: z.boolean(),
  type: z.string().optional(),
  domains: z.array(z.string()).nullish(),
  targets: z.array(z.string()).nullish(),
});

const listenersSchema = z.array(
  z.object({
    key: z.string().min(1),
    enable: z.boolean(),
    tls: z.boolean(),
    port: z.number().int().min(1).max(65535),
    accessScheme: z.enum(['', 'http', 'https']).optional(),
    accessPort: z.number().int().min(0).max(65535).optional(),
    sites: z.array(siteSchema.extend({ key: z.string().min(1) })).nullish(),
    default: siteSchema.nullish(),
  }),
);

export async function fetchGatelyRules(
  baseUrl: string,
  token: string,
): Promise<LuckyReverseProxyRule[]> {
  const url = URL.parse(baseUrl.trim());
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Gately 后台地址仅支持 http/https');
  }
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/webservice/listeners`;
  url.search = '';
  url.hash = '';

  const signal = AbortSignal.timeout(10_000);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token.trim()}` },
    cache: 'no-store',
    redirect: 'error',
    signal,
  }).catch(() => {
    throw new Error(
      signal.aborted ? 'Gately API 请求超时' : 'Gately API 请求失败',
    );
  });
  if (response.status === 401) throw new Error('Gately API 令牌无效或已过期');
  if (response.status === 403) {
    throw new Error('Gately Web 服务未开启或令牌缺少 webservice:read 权限');
  }
  if (!response.ok)
    throw new Error(`Gately API 响应错误（${response.status}）`);

  const data = await response.json().catch(() => {
    throw new Error(
      signal.aborted ? 'Gately API 请求超时' : 'Gately API 响应无法解析',
    );
  });
  const parsed = listenersSchema.safeParse(data);
  if (!parsed.success) throw new Error('Gately API 返回了无效的监听列表');

  const rules: LuckyReverseProxyRule[] = [];
  for (const listener of parsed.data) {
    if (!listener.enable) continue;
    const scheme = listener.accessScheme || (listener.tls ? 'https' : 'http');
    const port = listener.accessPort || listener.port;
    const sites = listener.default
      ? [...(listener.sites ?? []), listener.default]
      : (listener.sites ?? []);

    for (const site of sites) {
      if (!site.enable || (site.type && site.type !== 'proxy')) continue;
      const domain = site.domains?.find(
        (domain) => domain && !domain.includes('*'),
      );
      // 后端地址可以附带负载均衡参数，卡片只使用 URL。
      const target = site.targets?.[0]?.trim().split(/\s+/)[0];
      if (!domain || !target) continue;
      const backend = URL.parse(target);
      if (!backend || !['http:', 'https:'].includes(backend.protocol)) continue;
      const hasCredentials = backend.username || backend.password;
      backend.username = '';
      backend.password = '';
      const host = domain.includes(':') ? `[${domain}]` : domain;
      const externalUrl = URL.parse(`${scheme}://${host}:${port}`)?.origin;
      if (!externalUrl) continue;
      rules.push({
        ruleId: `gately:${listener.key}:${site.key}`,
        name: site.name,
        frontendDomain: domain,
        backendLocation: hasCredentials ? backend.href : target,
        externalUrl,
        serviceType: 'reverseproxy',
      });
    }
  }
  return rules;
}
