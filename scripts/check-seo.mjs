#!/usr/bin/env node
/**
 * M7「可被抓取、可被分享」取证脚本 —— 扫 `dist/` 出重复清单与缺失项。
 *
 * 为什么每个站点都该有这么一支脚本：标题重复是最常见的 SEO 事故，而它**肉眼看不见**——
 * 309 个城市页里混进两条同名，你翻十页也发现不了；脚本跑一次就能确定。
 * 这里把 ACCEPTANCE M7 的五条判据逐条变成断言，改版后重跑即可。
 *
 * 判据：
 *   1 title 唯一非空 / description 唯一非空
 *   2 canonical 自指（同域、去掉 index.html 后与本页路径相同）
 *   3 sitemap 条数与可索引页数一致，且不指向不存在的页
 *   4 结构化数据：JSON-LD 可解析、有 @type、@graph 内 @id 不重复
 *   5 分享卡：og:title/description/url/type/image/locale + twitter:card 齐备
 * 另查：每页恰好一个 h1；noindex 页不得进 sitemap。
 *
 * 用法：node scripts/check-seo.mjs [--dist apps/site/dist] [--json]
 * 退出码：0 全过；1 有失败项。
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const DIST = argOf('--dist', 'apps/site/dist');
/** 城市对页必须挂自己的分享卡；列表与页面同源（JSON 是唯一事实）。 */
const PAIRS = JSON.parse(
  await readFile(new URL('../apps/site/src/data/meeting-pairs.json', import.meta.url), 'utf8'),
).pairs;
const AS_JSON = args.includes('--json');

async function walkHtml(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkHtml(full)));
    else if (entry.name === 'index.html') out.push(relative(DIST, full).split(sep).join('/'));
  }
  return out.sort();
}

const urlOf = (file) => '/' + file.replace(/index\.html$/, '');
const decode = (s) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const meta = (html, prop) =>
  decode(
    html.match(new RegExp(`<meta[^>]+(?:property|name)="${prop}"[^>]+content="([^"]*)"`, 'i'))?.[1] ??
      html.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="${prop}"`, 'i'))?.[1] ??
      '',
  );

const files = await walkHtml(DIST);
const rows = [];
for (const file of files) {
  const html = await readFile(join(DIST, file), 'utf8');
  rows.push({
    file,
    url: urlOf(file),
    html,
    title: decode(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim(),
    description: meta(html, 'description').trim(),
    canonical: html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i)?.[1] ?? '',
    noindex: /<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(html),
    h1: [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].length,
  });
}

const fails = [];
const warns = [];
const fail = (check, page, why) => fails.push({ check, page, why });

/* ── 1 title / description 唯一性 ─────────────────── */
const dupOf = (key, label) => {
  const groups = new Map();
  for (const r of rows) {
    if (!r[key]) {
      fail('1', r.url, `缺 ${label}`);
      continue;
    }
    const k = r[key];
    groups.set(k, [...(groups.get(k) ?? []), r.url]);
  }
  for (const [value, urls] of groups) {
    if (urls.length > 1) fail('1', urls.join(' '), `${label}重复 ${urls.length} 次：「${value}」`);
  }
  return groups;
};
const titles = dupOf('title', 'title');
const descs = dupOf('description', 'description');

// 长度只提醒不拦截：中文 20 字与英文 60 字符的「理想长度」本就不是一个尺度
for (const r of rows) {
  if (r.title.length > 65) warns.push(`${r.url}  title ${r.title.length} 字符，可能被截断`);
  if (r.description.length > 180) warns.push(`${r.url}  description ${r.description.length} 字符，可能被截断`);
}

/* ── 2 canonical 自指 ─────────────────────────────── */
const originOf = (u) => {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
};
const origins = new Set();
for (const r of rows) {
  if (!r.canonical) {
    fail('2', r.url, '缺 canonical');
    continue;
  }
  let parsed;
  try {
    parsed = new URL(r.canonical);
  } catch {
    fail('2', r.url, `canonical 不是绝对地址：${r.canonical}`);
    continue;
  }
  origins.add(parsed.origin);
  if (parsed.pathname !== r.url) fail('2', r.url, `canonical 指向 ${parsed.pathname}，应为 ${r.url}`);
}
if (origins.size > 1) fail('2', '全站', `canonical 出现多个域名：${[...origins].join(' ')}`);

/* ── 3 sitemap ────────────────────────────────────── */
let sitemapUrls = [];
try {
  const xml = await readFile(join(DIST, 'sitemap.xml'), 'utf8');
  sitemapUrls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
} catch {
  fail('3', '/sitemap.xml', '缺 sitemap.xml');
}
const indexable = rows.filter((r) => !r.noindex).map((r) => r.url);
const sitemapSet = new Set(sitemapUrls);
for (const u of indexable) if (!sitemapSet.has(u)) fail('3', u, '可索引页不在 sitemap 里');
for (const u of sitemapUrls) {
  if (!rows.some((r) => r.url === u)) fail('3', u, 'sitemap 指向不存在的页');
  const row = rows.find((r) => r.url === u);
  if (row?.noindex) fail('3', u, 'noindex 页出现在 sitemap 里');
}

/* ── 4 结构化数据 ─────────────────────────────────── */
const types = new Map(); // @type -> 出现页数
for (const r of rows) {
  const blocks = [...r.html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  if (blocks.length === 0) {
    fail('4', r.url, '缺 JSON-LD');
    continue;
  }
  const ids = new Set();
  const walk = (node, where) => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, where));
    if (!node || typeof node !== 'object') return;
    // `{"@id": "..."}` 是**引用**，不是定义：schema.org 允许用纯 @id 指向本图内别的节点。
    // 它不该有 @type，也不该参与「@id 重复」判定——否则每个 isPartOf 都会被误报。
    const keys = Object.keys(node);
    if (keys.length === 1 && keys[0] === '@id') return;

    if (!node['@type']) fail('4', r.url, `${where} 节点缺 @type`);
    else {
      const list = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
      for (const t of list) types.set(t, (types.get(t) ?? 0) + 1);
    }
    if (node['@id']) {
      if (ids.has(node['@id'])) fail('4', r.url, `@id 重复：${node['@id']}`);
      ids.add(node['@id']);
    }
    for (const [k, v] of Object.entries(node)) if (k !== '@type') walk(v, `${where}.${k}`);
  };
  for (const [, raw] of blocks) {
    try {
      const doc = JSON.parse(raw);
      // `{"@context","@graph":[…]}` 的外层不是实体，不需要 @type；从 @graph 开始查。
      if (doc && Array.isArray(doc['@graph'])) doc['@graph'].forEach((n) => walk(n, '@graph'));
      else walk(doc, 'root');
    } catch (e) {
      fail('4', r.url, `JSON-LD 解析失败：${e.message}`);
    }
  }
}

/* ── 5 分享卡 ─────────────────────────────────────── */
const OG = ['og:title', 'og:description', 'og:url', 'og:type', 'og:image', 'og:locale', 'og:site_name'];
const ogImageRefs = new Set();
for (const r of rows) {
  for (const key of OG) {
    const value = meta(r.html, key);
    if (!value) fail('5', r.url, `缺 ${key}`);
    else if (key === 'og:image') ogImageRefs.add(value);
  }
  if (!meta(r.html, 'twitter:card')) fail('5', r.url, '缺 twitter:card');
  const ogUrl = meta(r.html, 'og:url');
  if (ogUrl) {
    try {
      if (new URL(ogUrl).pathname !== r.url) fail('5', r.url, `og:url 指向 ${new URL(ogUrl).pathname}`);
    } catch {
      fail('5', r.url, `og:url 不是绝对地址：${ogUrl}`);
    }
  }
}

// 会议页必须有会议专属卡：退回全站默认卡时链接预览看不出「会议时间」
for (const [path, expected] of [
  ['/meeting/', '/og-meeting-en.png'],
  ['/zh/meeting/', '/og-meeting-zh.png'],
]) {
  const row = rows.find((r) => r.url === path);
  const image = row ? meta(row.html, 'og:image') : '';
  if (image && !image.endsWith(expected)) fail('5', path, `会议页分享卡应指向 ${expected}，实际 ${image}`);
}

// 城市对页：每页指向自己的卡，防止模板回退到全站默认图
for (const pair of PAIRS) {
  for (const lang of ['en', 'zh']) {
    const path = lang === 'en' ? `/meeting/${pair.slug}/` : `/zh/meeting/${pair.slug}/`;
    const row = rows.find((r) => r.url === path);
    const image = row ? meta(row.html, 'og:image') : '';
    const expected = `/og-pair-${pair.slug}-${lang}.png`;
    if (image && !image.endsWith(expected)) fail('5', path, `城市对分享卡应指向 ${expected}，实际 ${image}`);
  }
}

// og:image 必须真的存在（分享卡最丢人的失败是图 404）
for (const ref of ogImageRefs) {
  const local = join(DIST, new URL(ref, 'https://x.invalid').pathname);
  try {
    const s = await stat(local);
    if (s.size < 5000) fails.push({ check: '5', page: ref, why: `og:image 只有 ${s.size} 字节，像是占位` });
  } catch {
    fail('5', ref, 'og:image 文件不存在');
  }
}

/* ── 6 h1 ─────────────────────────────────────────── */
for (const r of rows) if (r.h1 !== 1) fail('6', r.url, `h1 数量 ${r.h1}，应为 1`);

/* ── 报告 ─────────────────────────────────────────── */
const checks = {
  1: '标题与描述唯一',
  2: 'canonical 自指',
  3: 'sitemap 与页面一致',
  4: '结构化数据可解析',
  5: '分享卡（OG/Twitter）齐备',
  6: 'h1 唯一',
};
const count = (id) => fails.filter((f) => f.check === id).length;
const pass = (id) => count(id) === 0;

if (AS_JSON) {
  console.log(JSON.stringify({ pages: rows.length, sitemap: sitemapUrls.length, checks,
    types: Object.fromEntries(types), failures: fails, warnings: warns.slice(0, 50) }, null, 2));
} else {
  console.log(`M7 可抓取可分享 · 页面 ${rows.length} · sitemap ${sitemapUrls.length} 条 · dist=${DIST}\n`);
  for (const [id, label] of Object.entries(checks)) {
    const n = count(id);
    console.log(`${pass(id) ? '✅' : '❌'} ${id} ${label}${n ? `  ${n} 处` : ''}`);
    for (const f of fails.filter((x) => x.check === id).slice(0, 8)) {
      console.log(`     ${f.page}  ${f.why}`);
    }
    if (n > 8) console.log(`     ……另有 ${n - 8} 处`);
  }
  console.log(`\n结构化数据：${[...types].map(([t, n]) => `${t}×${n}`).join(' ') || '（无）'}`);
  if (warns.length) {
    console.log(`\n提醒 ${warns.length} 条（不拦截）：`);
    for (const w of warns.slice(0, 10)) console.log(`  · ${w}`);
    if (warns.length > 10) console.log(`  · ……另有 ${warns.length - 10} 条`);
  }
  console.log();
}

process.exit(fails.length === 0 ? 0 : 1);
