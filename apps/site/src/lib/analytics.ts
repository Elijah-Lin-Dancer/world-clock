/**
 * M3 埋点：前后端共享的最小事件模型（ADR 0016）。
 *
 * 隐私红线（改本文件前先读 ADR 0016 §3）：
 * - 只记录固定三元组 index='world-clock' / blobs=[kind, locale]，不含时间戳以外的任何字段；
 * - 不读、不存任何 request header（IP / UA / 指纹一律不碰）；
 * - 不写 cookie、不生成或持久化任何用户标识；
 * - 埋点失败一律静默，绝不影响核心闭环。
 *
 * 本模块无顶层副作用，前端与 Worker 各自 tree-shake 取所需，不互相打包。
 */

export const EVENT_KINDS = ['copy_expose', 'copy_click'] as const;
export const LOCALES = ['zh', 'en'] as const;

export type EventKind = (typeof EVENT_KINDS)[number];
export type Locale = (typeof LOCALES)[number];

export interface TrackEvent {
  kind: EventKind;
  locale: Locale;
}

/** Analytics Engine 写入端的最小接口（避免引入 Cloudflare 类型依赖）。 */
export interface EventsSink {
  writeDataPoint(data: { indexes: string[]; blobs: string[] }): void;
}

/** Worker 侧环境的最小接口。 */
export interface TrackEnv {
  EVENTS: EventsSink;
}

const KIND_SET = new Set<string>(EVENT_KINDS);
const LOCALE_SET = new Set<string>(LOCALES);

/**
 * 校验并归一化外部输入。任何不合规字段返回 null（调用方回 400）。
 * 只读取 kind / locale 两个字段，其余字段一律忽略、不记录、不回显。
 */
export function normalizeEvent(input: unknown): TrackEvent | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const obj = input as Record<string, unknown>;
  if (typeof obj.kind !== 'string' || !KIND_SET.has(obj.kind)) return null;
  if (typeof obj.locale !== 'string' || !LOCALE_SET.has(obj.locale)) return null;
  return { kind: obj.kind as EventKind, locale: obj.locale as Locale };
}

/**
 * 构造写入 AE 的固定三元组。
 * index 故意用常量而非用户标识 —— 避免 AE 按标识采样（ADR 0016 §3）。
 */
export function dataPointOf(event: TrackEvent): { indexes: string[]; blobs: string[] } {
  return { indexes: ['world-clock'], blobs: [event.kind, event.locale] };
}

/**
 * 生成 /api/event 的请求处理器（供 Worker 入口委托，也供测试直接调用）。
 * 只处理 POST，其他方法 405；不读任何 header。
 */
export function createEventHandler(env: TrackEnv): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response('invalid json', { status: 400 });
    }

    const event = normalizeEvent(body);
    if (event === null) return new Response('invalid event', { status: 400 });

    try {
      env.EVENTS.writeDataPoint(dataPointOf(event));
    } catch {
      // 埋点写失败不影响客户端：仍返回成功，静默吞掉。
    }
    return new Response(null, { status: 204 });
  };
}

/** 浏览器端上报：fire-and-forget，任何异常静默。 */
export function trackEvent(kind: EventKind, locale: Locale): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
    const blob = new Blob([JSON.stringify({ kind, locale })], { type: 'application/json' });
    navigator.sendBeacon('/api/event', blob);
  } catch {
    // 埋点绝不影响核心闭环（ADR 0008 写盘失败静默的同款原则）。
  }
}
