#!/usr/bin/env node
/**
 * 构建产物内链检查：每个 `<a href>` 指向的站内地址都必须真的有文件。
 *
 * 为什么单独一支：`check-seo.mjs` 只看 canonical，`check-redirects.mjs` 只看
 * `_redirects` 的源与目标；两者都不会发现「页面正文里链接到不存在的城市页」。
 * 时区页曾经把 `/city/asia-shanghai/` 当成城市链接，10,112 条 404 就是这样漏出去的。
 *
 * 规则：
 * - 只查站内链接；`http(s)://` 外链、`mailto:`、`tel:`、`javascript:`、纯锚点跳过
 * - 目标可以是文件（`/sitemap.xml`）、目录页（`/city/shanghai/`）或 `.html`
 * - `_redirects` 里的源路径算有效（301 后能到真页）
 *
 * 用法：node scripts/check-links.mjs [--dist apps/site/dist] [--json]
 * 退出码：0 全过；1 有坏链。
 */
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const DIST = argOf('--dist', 'apps/site/dist');
const AS_JSON = args.includes('--json');

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(relative(DIST, full).split(sep).join('/'));
  }
  return out;
}

const files = new Set(await walk(DIST));
const htmlFiles = [...files].filter((f) => f.endsWith('index.html')).sort();

/** `_redirects` 的源路径（只取站内路径，去掉查询串与尾部斜杠差异）。 */
const redirects = new Set();
if (existsSync(join(DIST, '_redirects'))) {
  const text = await readFile(join(DIST, '_redirects'), 'utf8');
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const source = line.split(/\s+/)[0];
    if (!source || !source.startsWith('/')) continue;
    redirects.add(source.replace(/\/+$/, '') || '/');
  }
}

/** URL 路径 → dist 里真实存在的文件？ */
function exists(pathname) {
  const p = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  if (p === '') return files.has('index.html');
  const candidates = [p];
  if (!/\.[a-z0-9]+$/i.test(p)) {
    candidates.push(`${p}.html`, `${p}/index.html`);
  } else {
    candidates.push(`${p}/index.html`);
  }
  return candidates.some((c) => files.has(c));
}

const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

const failures = [];
let checked = 0;

for (const file of htmlFiles) {
  const urlPath = '/' + file.replace(/index\.html$/, '');
  const html = await readFile(join(DIST, file), 'utf8');
  for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi)) {
    const raw = decode(match[1]).trim();
    if (
      raw === '' ||
      raw.startsWith('#') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('tel:') ||
      raw.startsWith('javascript:') ||
      raw.startsWith('data:') ||
      raw.startsWith('//')
    ) {
      continue;
    }
    let target;
    try {
      target = new URL(raw, `https://world-clock.invalid${urlPath}`);
    } catch {
      failures.push({ page: urlPath, href: raw, why: '不是合法 URL' });
      continue;
    }
    if (target.origin !== 'https://world-clock.invalid') continue;
    if (target.pathname.startsWith('/cdn-cgi/')) continue;

    let pathname;
    try {
      pathname = decodeURIComponent(target.pathname);
    } catch {
      pathname = target.pathname;
    }
    checked += 1;
    // 目录页必须带尾斜杠：`/city/shenzhen` 在 trailingSlash:'always' 下会 301，
    // 旧实现先把斜杠剥掉再找文件，所以这类链接一直显示全绿。
    const asDir = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
    if (
      pathname !== '/' &&
      !pathname.endsWith('/') &&
      asDir !== '' &&
      !/\.[a-z0-9]+$/i.test(asDir) &&
      files.has(`${asDir}/index.html`)
    ) {
      failures.push({ page: urlPath, href: raw, why: `${pathname} 缺尾斜杠，会触发 301` });
      continue;
    }
    const normalized = pathname.replace(/\/+$/, '') || '/';
    if (redirects.has(normalized)) continue;
    if (!exists(pathname)) {
      failures.push({ page: urlPath, href: raw, why: `${pathname} 在 dist 中不存在` });
    }
  }
}

if (AS_JSON) {
  console.log(JSON.stringify({ checked, failures }, null, 2));
} else {
  console.log(`内链检查：${htmlFiles.length} 个页面，${checked} 条站内链接`);
  if (failures.length === 0) {
    console.log('✓ 全部站内链接都有对应文件');
  } else {
    for (const f of failures) console.log(`✗ ${f.page} → ${f.href}（${f.why}）`);
    console.log(`✗ ${failures.length} 条坏链`);
  }
}

process.exit(failures.length === 0 ? 0 : 1);
