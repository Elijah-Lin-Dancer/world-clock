/**
 * Workers 入口：静态资源优先直出（run_worker_first=false），
 * 仅 /api/event 未匹配静态资源时唤醒本脚本（ADR 0016）。
 */
import { createEventHandler, type TrackEnv } from './apps/site/src/lib/analytics';

interface Env extends TrackEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/event') {
      return createEventHandler(env)(request);
    }
    return env.ASSETS.fetch(request);
  },
};
