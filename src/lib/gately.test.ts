import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchGatelyRules } from './gately';

const site = {
  key: 'site-1',
  name: '媒体服务',
  type: 'proxy',
  enable: true,
  domains: ['*.example.com', 'media.example.com'],
  targets: ['http://192.168.1.20:8096 weight=3'],
};
const listener = {
  key: 'listener-1',
  enable: true,
  tls: false,
  port: 8080,
  accessScheme: 'https',
  accessPort: 443,
  default: { ...site, key: '', domains: null },
};

describe('fetchGatelyRules', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('使用 Bearer 认证，只导入启用的反代站点并优先采用公网访问设置', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json([
        {
          ...listener,
          sites: [
            site,
            { ...site, key: 'disabled', enable: false },
            { ...site, key: 'redirect', type: 'redirect' },
            { ...site, key: 'wildcard', domains: ['*.example.net'] },
          ],
        },
        { ...listener, key: 'listener-2', enable: false, sites: [site] },
        {
          ...listener,
          key: 'listener-3',
          accessScheme: '',
          accessPort: 0,
          sites: [{ ...site, domains: ['2001:db8::1'] }],
        },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      fetchGatelyRules('https://gateway.example.com:16680/admin/', 'gtl_test'),
    ).resolves.toEqual([
      {
        ruleId: 'gately:listener-1:site-1',
        name: '媒体服务',
        frontendDomain: 'media.example.com',
        backendLocation: 'http://192.168.1.20:8096',
        externalUrl: 'https://media.example.com',
        serviceType: 'reverseproxy',
      },
      expect.objectContaining({ externalUrl: 'http://[2001:db8::1]:8080' }),
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      new URL(
        'https://gateway.example.com:16680/admin/api/webservice/listeners',
      ),
      expect.objectContaining({
        headers: { Authorization: 'Bearer gtl_test' },
      }),
    );
  });

  it('区分缺少权限、异常响应和有效空列表', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({}, { status: 403 }))
      .mockResolvedValueOnce(Response.json([{}]))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetchMock);

    const load = () => fetchGatelyRules('http://127.0.0.1:16680', 'gtl_test');
    await expect(load()).rejects.toThrow('webservice:read');
    await expect(load()).rejects.toThrow('无效的监听列表');
    await expect(load()).resolves.toEqual([]);
  });
});
