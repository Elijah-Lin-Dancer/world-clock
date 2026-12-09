/**
 * sitemap.xml —— 静态端点，构建时生成。
 *
 * 为什么手写而不是用 `@astrojs/sitemap`：站点只有两种页面（首页、城市页），
 * 而每个城市页必须带**成对的 hreflang**（`/city/x` ↔ `/en/city/x`），
 * 这正好是「比竞品多出来的那 610 个 URL 能被正确索引」的关键。手写 30 行，
 * 换来完全可控的输出，比装一个插件再跟它的默认行为搏斗便宜。
 */
import type { APIRoute } from 'astro';
import { allCitySlugs } from '@world-clock/tz-core';
import { SITE_URL } from '../config';

const abs = (path: string): string => new URL(path, SITE_URL).href;

export const GET: APIRoute = () => {
  const rows: string[] = [];

  const pair = (zhPath: string, enPath: string, priority: string, changefreq: string): void => {
    for (const path of [zhPath, enPath]) {
      rows.push(
        [
          '  <url>',
          `    <loc>${abs(path)}</loc>`,
          `    <xhtml:link rel="alternate" hreflang="zh-CN" href="${abs(zhPath)}"/>`,
          `    <xhtml:link rel="alternate" hreflang="en" href="${abs(enPath)}"/>`,
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(zhPath)}"/>`,
          `    <changefreq>${changefreq}</changefreq>`,
          `    <priority>${priority}</priority>`,
          '  </url>',
        ].join('\n'),
      );
    }
  };

  pair('/', '/en/', '1.0', 'hourly');
  pair('/cities', '/en/cities', '0.8', 'weekly');
  for (const { slug } of allCitySlugs()) {
    pair(`/city/${slug}`, `/en/city/${slug}`, '0.6', 'daily');
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...rows,
    '</urlset>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
