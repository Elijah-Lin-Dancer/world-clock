import type { APIRoute } from 'astro';
import { SITE_URL } from '../config';

/** 静态 robots.txt。sitemap 地址从 `config.ts` 推出来，换域名不会漏改这一处 */
export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', SITE_URL).href}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
