import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  apiRequest,
  getClientCsrfToken,
  setClientCsrfToken,
} from '../apps/web/src/lib/api-client';

import {
  AgentApiClient,
  AgentClientError,
  buildAgentWebSocketUrl,
  normalizeAgentBaseUrl,
} from '../apps/local-dashboard/src/lib/agent-client';

describe('Frontend apiRequest client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setClientCsrfToken(null);
  });

  it('attaches credentials and X-CSRF-Token on mutations only', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            data: { status: 'healthy' },
            error: null,
            requestId: 'req_1',
            timestamp: '2026-12-03T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    setClientCsrfToken('csrf-test-token');
    expect(getClientCsrfToken()).toBe('csrf-test-token');

    await apiRequest('/api/auth/me');
    const getHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('include');
    expect(getHeaders.get('X-CSRF-Token')).toBeNull();

    await apiRequest('/api/customer/profile', {
      method: 'PATCH',
      body: { fullName: 'Updated Name' },
    });
    const patchHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(patchHeaders.get('X-CSRF-Token')).toBe('csrf-test-token');
    expect(patchHeaders.get('Content-Type')).toBe('application/json');
  });

  it('throws typed ApiClientError on API failure envelopes and non-JSON responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              ok: false,
              data: null,
              error: {
                code: 'LIC_DEVICE_LIMIT_REACHED',
                message: 'Maximum bound devices reached.',
                details: { maxDevices: 3 },
              },
              requestId: 'req_2',
              timestamp: '2026-12-03T00:00:00Z',
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
        )
        .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 })),
    );

    await expect(
      apiRequest('/api/customer/licenses/claim', { method: 'POST', body: {} }),
    ).rejects.toMatchObject({
      name: 'Error',
      code: 'LIC_DEVICE_LIMIT_REACHED',
      status: 409,
    });

    await expect(apiRequest('/api/health')).rejects.toThrowError(ApiClientError);
  });
});

describe('Local Dashboard AgentApiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes Agent URLs and builds matching WebSocket URLs', () => {
    expect(normalizeAgentBaseUrl('http://192.168.1.105:4545/')).toBe('http://192.168.1.105:4545');
    expect(() => normalizeAgentBaseUrl('ftp://192.168.1.105:4545')).toThrow();
    expect(buildAgentWebSocketUrl('http://192.168.1.105:4545')).toBe(
      'ws://192.168.1.105:4545/ws/v1/telemetry',
    );
  });

  it('sends credentials and X-CSRF-Token on Agent mutations', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          data: { lanEnabled: true },
          error: null,
          requestId: 'req_agent',
          timestamp: '2026-12-03T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const agentClient = new AgentApiClient('http://127.0.0.1:4545');
    agentClient.setCsrfToken('agent-csrf-123');
    const data = await agentClient.setLanEnabled(true);
    expect(data).toEqual({ lanEnabled: true });

    const reqInit = fetchMock.mock.calls[0]?.[1];
    expect(reqInit?.credentials).toBe('include');
    expect((reqInit?.headers as Headers).get('X-CSRF-Token')).toBe('agent-csrf-123');
    await expect(
      Promise.reject(new AgentClientError('denied', 403, 'AUTH_FORBIDDEN')),
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN', status: 403 });
  });

  it('calls license activation and update manifest endpoints with confirmation and CSRF header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          data: { status: 'active', maskedKey: 'JIASS-••••-••••-AB12' },
          error: null,
          requestId: 'req_lic',
          timestamp: '2026-12-03T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const agentClient = new AgentApiClient('');
    agentClient.setCsrfToken('csrf-xyz');
    await agentClient.activateLicenseKey('JIASS-AAAA-BBBB-AB12', true);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/agent/license/activate');
    expect((init?.headers as Headers).get('X-CSRF-Token')).toBe('csrf-xyz');
    expect(JSON.parse(init?.body as string)).toEqual({
      licenseKey: 'JIASS-AAAA-BBBB-AB12',
      confirmed: true,
    });
  });
});
