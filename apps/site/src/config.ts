/**
 * 站点级常量。部署后**只需要改这一处**（astro.config.mjs 也从这里读）。
 *
 * TODO(部署): 换成真实的 workers.dev 子域或自有域名。
 * 当前用 `.example` 保留域名占位——它不可能被真实解析，避免误以为是线上地址。
 */
export const SITE_URL = 'https://world-clock.example.workers.dev';
