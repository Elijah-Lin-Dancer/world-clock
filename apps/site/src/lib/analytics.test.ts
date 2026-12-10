import { describe, it, expect, vi } from 'vitest';
import {
  normalizeEvent,
  dataPointOf,
  createEventHandler,
  trackEvent,
  type EventsSink,
} from './analytics';

function post(body: string, init?: RequestInit): Request {
  return new Request('https://example.com/api/event', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...init?.headers },
    body,
    ...init,
  });
}

describe('normalizeEvent：白名单校验', () => {
  it('接受合法的 copy_expose / zh', () => {
    expect(normalizeEvent({ kind: 'copy_expose', locale: 'zh' })).toEqual({
      kind: 'copy_expose',
      locale: 'zh',
    });
  });

  it('接受合法的 copy_click / en', () => {
    expect(normalizeEvent({ kind: 'copy_click', locale: 'en' })).toEqual({
      kind: 'copy_click',
      locale: 'en',
    });
  });

  it.each([
    ['未知事件名', { kind: 'page_view', locale: 'zh' }],
    ['未知 locale', { kind: 'copy_click', locale: 'fr' }],
    ['缺字段', { kind: 'copy_click' }],
    ['类型错误', { kind: 1, locale: 'zh' }],
    ['数组', ['copy_click', 'zh']],
    ['null', null],
    ['字符串', 'copy_click'],
  ])('拒绝 %s', (_label, input) => {
    expect(normalizeEvent(input)).toBeNull();
  });

  it('忽略多余字段（不记录、不回显）', () => {
    const result = normalizeEvent({
      kind: 'copy_click',
      locale: 'zh',
      ip: '1.2.3.4',
      uuid: 'abc',
    });
    expect(result).toEqual({ kind: 'copy_click', locale: 'zh' });
    expect(JSON.stringify(result)).not.toContain('1.2.3.4');
  });
});

describe('dataPointOf：隐私三元组', () => {
  it('固定 index + 仅 kind/locale 两个 blob，无任何标识', () => {
    const point = dataPointOf({ kind: 'copy_click', locale: 'en' });
    expect(point).toEqual({ indexes: ['world-clock'], blobs: ['copy_click', 'en'] });
    expect(point.indexes).toHaveLength(1);
    expect(point.blobs).toHaveLength(2);
    const serialized = JSON.stringify(point);
    expect(serialized).not.toMatch(/ip|uuid|cookie|user/i);
  });
});

describe('createEventHandler：Worker /api/event 行为', () => {
  function makeSink() {
    const points: Array<{ indexes: string[]; blobs: string[] }> = [];
    const sink: EventsSink = { writeDataPoint: (p) => points.push(p) };
    return { sink, points };
  }

  it('合法事件 → 204，并写入恰好一个数据点', async () => {
    const { sink, points } = makeSink();
    const handler = createEventHandler({ EVENTS: sink });
    const res = await handler(post('{"kind":"copy_click","locale":"zh"}'));
    expect(res.status).toBe(204);
    expect(points).toHaveLength(1);
    expect(points[0].blobs).toEqual(['copy_click', 'zh']);
  });

  it('非法事件名 / locale / JSON → 400，且不写数据点', async () => {
    const { sink, points } = makeSink();
    const handler = createEventHandler({ EVENTS: sink });
    expect((await handler(post('{"kind":"evil","locale":"zh"}'))).status).toBe(400);
    expect((await handler(post('{"kind":"copy_click","locale":"xx"}'))).status).toBe(400);
    expect((await handler(post('not json'))).status).toBe(400);
    expect(points).toHaveLength(0);
  });

  it('非 POST → 405', async () => {
    const { sink } = makeSink();
    const handler = createEventHandler({ EVENTS: sink });
    const res = await handler(
      new Request('https://example.com/api/event', { method: 'GET' }),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  });

  it('不读任何 request header：带 IP/UA/Cookie 也不进数据点', async () => {
    const { sink, points } = makeSink();
    const handler = createEventHandler({ EVENTS: sink });
    const req = post('{"kind":"copy_click","locale":"en"}', {
      headers: {
        'cf-connecting-ip': '9.9.9.9',
        'user-agent': 'evil-bot',
        cookie: 'uid=secret',
      },
    });
    expect((await handler(req)).status).toBe(204);
    expect(points).toHaveLength(1);
    expect(JSON.stringify(points[0])).not.toContain('9.9.9.9');
    expect(JSON.stringify(points[0])).not.toContain('evil-bot');
    expect(JSON.stringify(points[0])).not.toContain('secret');
    expect(JSON.stringify(points[0])).not.toContain('cookie');
  });

  it('sink 抛错时仍返回 204（埋点失败静默）', async () => {
    const sink: EventsSink = {
      writeDataPoint: () => {
        throw new Error('write failed');
      },
    };
    const handler = createEventHandler({ EVENTS: sink });
    const res = await handler(post('{"kind":"copy_expose","locale":"zh"}'));
    expect(res.status).toBe(204);
  });
});

describe('trackEvent：浏览器端静默降级', () => {
  it('无 navigator.sendBeacon 时不抛错（node 环境即此情形）', () => {
    expect(() => trackEvent('copy_click', 'zh')).not.toThrow();
  });

  it('有 sendBeacon 时发送正确 payload，异常被吞', async () => {
    const beacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon: beacon });
    trackEvent('copy_expose', 'en');
    expect(beacon).toHaveBeenCalledTimes(1);
    const call = beacon.mock.calls[0] as unknown as [string, Blob];
    const [url, blob] = call;
    expect(url).toBe('/api/event');
    expect(blob.type).toBe('application/json');
    expect(JSON.parse(await blob.text())).toEqual({ kind: 'copy_expose', locale: 'en' });
    vi.unstubAllGlobals();
  });

  it('sendBeacon 抛错时静默', () => {
    vi.stubGlobal('navigator', {
      sendBeacon: () => {
        throw new Error('boom');
      },
    });
    expect(() => trackEvent('copy_click', 'zh')).not.toThrow();
    vi.unstubAllGlobals();
  });
});
