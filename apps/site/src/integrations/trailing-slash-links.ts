import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import type { AstroIntegration } from 'astro';

/**
 * 给构建产物里的站内链接补尾斜杠。
 *
 * 站点是 `trailingSlash: 'always'`：canonical、sitemap 都是 `/city/shenzhen/`，
 * 但模板里手写的 `/city/shenzhen` 会多一次 301。逐个模板补太容易漏，
 * 这里在 `astro:build:done` 统一处理 HTML 里的 `<a href>`：
 *
 * - 只改站内绝对路径（`/...`），不碰外链、锚点、mailto / tel；
 * - 带扩展名的文件（`/sitemap.xml`、`/city-photos/x.webp`）不动；
 * - 查询串与 hash 原样保留；
 * - `/404` 是错误页本身，不做目录化。
 */
export function normalizeInternalHref(raw: string): string {
  if (!raw.startsWith('/') || raw.startsWith('//')) return raw;
  const match = /^([^?#]*)([?#].*)?$/.exec(raw);
  if (!match) return raw;
  const path = match[1] ?? '';
  const rest = match[2] ?? '';
  if (path === '' || path === '/' || path === '/404') return raw;
  if (path.endsWith('/')) return raw;
  const last = path.slice(path.lastIndexOf('/') + 1);
  if (/\.[a-z0-9]{1,12}$/i.test(last)) return raw;
  return `${path}/${rest}`;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

export default function trailingSlashLinks(): AstroIntegration {
  return {
    name: 'world-clock:trailing-slash-links',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        let changed = 0;
        for (const file of await walk(root)) {
          const html = await readFile(file, 'utf8');
          const next = html.replace(
            /(<a\b[^>]*\bhref=")([^"]*)(")/gi,
            (_whole, before: string, href: string, after: string) => {
              const normalized = normalizeInternalHref(href);
              if (normalized !== href) changed += 1;
              return `${before}${normalized}${after}`;
            },
          );
          if (next !== html) await writeFile(file, next);
        }
        logger.info(`站内链接补尾斜杠：${changed} 处（${relative(process.cwd(), root)}）`);
      },
    },
  };
}
