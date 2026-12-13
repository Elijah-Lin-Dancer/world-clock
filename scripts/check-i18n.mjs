#!/usr/bin/env node
/**
 * M6「双语完整」取证脚本 —— 扫 `dist/` 出三项判据的通过数与失败清单。
 *
 * 为什么必须是**构建产物**扫描而不是源码扫描：源码里出现中文字符串可能是注释、
 * 可能是字典键，都不影响用户；只有进了 HTML、被浏览器渲染出来的才是「英文页里夹中文」。
 * 所以这里读的是 `dist/**\/*.html`，剥掉 `<script>` 与标签后只看可见文本。
 *
 * 三项（对应 docs/ACCEPTANCE.md M6-a/b/c）：
 *   a 英文页正文 CJK 字符数为 0（白名单 ≤10 项）
 *   b 路由等价：`/x` ↔ `/zh/x` 成对；`<html lang>` 正确；hreflang 双向 + x-default；
 *     语言切换链接指向等价页（不是回首页）
 *   c 内容覆盖：两语页面成对比例
 *
 * 用法：node scripts/check-i18n.mjs [--dist apps/site/dist] [--json]
 * 退出码：0 全过；1 有失败项（可直接挂 CI）。
 */
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const DIST = argOf('--dist', 'apps/site/dist');
const AS_JSON = args.includes('--json');

/**
 * 白名单：英文页里**允许**出现的中文。
 *
 * 判据只允许 ≤10 项，且必须在验收记录里列出。这里只有一项：语言切换按钮上的
 * 「中文」——它是给中文用户指路的，翻成 "Chinese" 反而让目标读者少认一半。
 * 每加一项都要问：这是专有名词，还是在给漏翻打补丁？
 */
const CJK_ALLOW = new Set(['中文']);

/**
 * `/lab/` 是隔离的动效实验区：英文单语、noindex、不链入生产导航，
 * 也不参与 sitemap。它不该被「双语完整」门禁要求配一份 `/zh/lab/`。
 * 只跳过 `/lab/` 前缀，不扩大到其他 noindex 页（如 `/play/` 仍要双语）。
 */
const isLabPage = (url) => url === '/lab/' || url.startsWith('/lab/');

const CJK = /[\u4e00-\u9fff]+/g;

/** 递归找所有 html，返回相对 dist 的 POSIX 路径（`city/tokyo/index.html` 或 `zh/city/tokyo/index.html`）。 */
async function walkHtml(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkHtml(full)));
    else if (entry.name === 'index.html') out.push(relative(DIST, full).split(sep).join('/'));
  }
  return out.sort();
}

/**
 * 人的姓名是**专有名词**，不翻译：Wikimedia Commons 的作者名有中文、日文、西里尔文，
 * 英文页上照写原名才是正确的署名（CC BY 要求署真名，不是给它编个英文）。
 * 这类内容在 HTML 里用 `<span data-foreign-name lang="zh-Hans">` 标出来，
 * 扫描时跳过——但**只跳过短片段**，防止有人拿这个口子塞整段中文。
 *
 * 上限从 16 提到 40、再加一条「不含句读标点」：Wikimedia 的作者字段常是
 * 「機構名（17 字）」或「毛貓大少爺 from Taipei, Taiwan」，16 字装不下，
 * 于是两页高雄/台中的署名被误报成 CJK 残留。人名/机构名里不会出现
 * 「。，；：！？」这类标点，用这条判据比单纯数长度更准。
 */
const FOREIGN_NAME = /<([a-z][a-z0-9]*)\b[^>]*\bdata-foreign-name\b[^>]*>([\s\S]*?)<\/\1>/gi;
const FOREIGN_NAME_MAX = 40;
const SENTENCE_PUNCT = /[。，；：！？、]/;

/** 页面 URL 路径：`city/tokyo/index.html` → `/city/tokyo/`。 */
const urlOf = (file) => '/' + file.replace(/index\.html$/, '');

/** 剥掉 script/style 与标签，留可见文本。 */
function visibleText(html) {
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? '';
  return body
    .replace(FOREIGN_NAME, (m, _tag, inner) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      // 短 → 当作人名，**整段丢掉**（不参与 CJK 统计）；
      // 超过上限就不是「一个名字」了，原样留着，让 CJK 检查照常报出来
      const looksLikeName = plain.length <= FOREIGN_NAME_MAX && !SENTENCE_PUNCT.test(plain);
      return looksLikeName ? ' ' : m;
    })
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<template[\s\S]*?<\/template>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

const attr = (html, re) => html.match(re)?.[1]?.trim() ?? null;
const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

const failures = { a: [], b: [], c: [] };
const files = await walkHtml(DIST);
const pages = new Map(); // urlPath -> {file, html}

for (const file of files) {
  const html = await readFile(join(DIST, file), 'utf8');
  pages.set(urlOf(file), { file, html });
}

/* ── a：英文页 CJK 残留 ───────────────────────────── */
let enPages = 0;
let zhPages = 0;
for (const [url, { html }] of pages) {
  if (isLabPage(url)) continue;
  const isZh = url === '/zh/' || url.startsWith('/zh/');
  if (isZh) zhPages++;
  else enPages++;
  const text = visibleText(html);
  if (isZh) continue;
  for (const hit of text.match(CJK) ?? []) {
    if (!CJK_ALLOW.has(hit)) failures.a.push({ url, text: hit });
  }
}

/* ── b：路由等价 / html lang / hreflang / 语言切换 ── */
// 英文是默认语言，放在根路径；中文统一在 /zh。
const langOfUrl = (url) => (url === '/zh/' || url.startsWith('/zh/') ? 'zh' : 'en');
const bareOf = (url) => (url === '/zh/' ? '/' : url.replace(/^\/zh(?=\/)/, ''));
const expectLang = { zh: 'zh-CN', en: 'en' };
// noindex 页（如挑战页）同样要有双语，但允许它的链接不参与导航检查
let pairs = 0;
for (const [url, { html }] of pages) {
  if (isLabPage(url)) continue;
  const lang = langOfUrl(url);
  const bare = bareOf(url);
  // 同一份内容的两个地址：hreflang 描述的是「哪种语言在哪个地址」，
  // 与当前页是哪一种语言无关 —— 英文页上的 hreflang="en" 也指向它自己。
  const enPath = bare;
  const zhPath = bare === '/' ? '/zh/' : `/zh${bare}`;
  const twin = lang === 'zh' ? enPath : zhPath;

  if (pages.has(twin)) {
    if (lang === 'en') pairs++; // 只在默认语言侧计数，否则一对算两次
  } else {
    failures.b.push({ url, why: `缺等价页 ${twin}` });
  }

  const htmlLang = attr(html, /<html[^>]*\slang="([^"]+)"/i);
  if (htmlLang !== expectLang[lang]) {
    failures.b.push({ url, why: `<html lang> 是 ${htmlLang ?? '缺失'}，应为 ${expectLang[lang]}` });
  }

  // hreflang：本语言 + 另一语言 + x-default，且互相指向
  const alts = [...html.matchAll(/<link[^>]+rel="alternate"[^>]*>/gi)].map((m) => ({
    hreflang: attr(m[0], /hreflang="([^"]+)"/i),
    href: attr(m[0], /href="([^"]+)"/i),
  }));
  const byLang = new Map(alts.map((a) => [a.hreflang, a.href]));
  for (const need of ['zh-CN', 'en', 'x-default']) {
    if (!byLang.has(need)) failures.b.push({ url, why: `缺 hreflang=${need}` });
  }
  for (const [hl, href] of byLang) {
    const path = href ? new URL(href, 'https://x.invalid').pathname : null;
    if (!path) {
      failures.b.push({ url, why: `hreflang=${hl} 的 href 不是绝对地址` });
      continue;
    }
    // en 与 x-default 都落在无前缀地址，zh-CN 落在 /zh 地址
    const want = hl === 'zh-CN' ? zhPath : enPath;
    if (path !== want) failures.b.push({ url, why: `hreflang=${hl} 指向 ${path}，应为 ${want}` });
  }

  // 语言切换链接：带 hreflang 且不是当前语言的那个 <a>，必须落在等价页
  const switchers = [...html.matchAll(/<a[^>]+hreflang="([^"]+)"[^>]*>/gi)]
    .map((m) => ({ hl: m[1], href: attr(m[0], /href="([^"]+)"/) }))
    .filter((a) => a.hl !== expectLang[lang]);
  for (const s of switchers) {
    if (!s.href) continue;
    const path = new URL(s.href, 'https://x.invalid').pathname;
    if (path !== twin) {
      failures.b.push({ url, why: `语言切换指向 ${path}，应为 ${twin}` });
    }
  }
}

/* ── c：覆盖率 ─────────────────────────────────────── */
const coverage = enPages === 0 ? 0 : pairs / enPages;
failures.c = coverage === 1 ? [] : [{ why: `成对 ${pairs} / 默认语言页 ${enPages}` }];

/* ── d：死键检测 ───────────────────────────────────
 *
 * 为什么加这条：字典里的键如果没人用，翻译就是白做的——英文侧会多出一堆
 * 永远不会显示的文案，而两份字典还必须保持一致。本轮就删过两个这样的键
 * （`copy.none` / `overlap.noneHint`）。不自动查出来，它们只会慢慢攒。
 */
const SRC_ROOT = new URL('../apps/site/src/', import.meta.url);
const dictZh = JSON.parse(
  await readFile(new URL('../apps/site/src/i18n/zh.json', import.meta.url), 'utf8'),
);
const dictEn = JSON.parse(
  await readFile(new URL('../apps/site/src/i18n/en.json', import.meta.url), 'utf8'),
);

async function collectSource(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir);
    if (entry.isDirectory()) await collectSource(full, out);
    else if (/\.(ts|astro|tsx|js|mjs)$/.test(entry.name)) out.push(await readFile(full, 'utf8'));
  }
  return out;
}

const sourceText = (await collectSource(SRC_ROOT)).join('\n');

const used = new Set();
for (const m of sourceText.matchAll(/['"`]([a-z][a-zA-Z0-9]*\.[a-zA-Z0-9_.]+)['"`]/g)) {
  used.add(m[1]);
}
// 动态键：`faq.q${i}` 这类拼出来的，前缀以下的都算用过
for (const m of sourceText.matchAll(/`([a-z][a-zA-Z0-9]*\.[a-zA-Z0-9_]*)\$\{/g)) {
  const prefix = `${m[1]}.`;
  for (const key of Object.keys(dictZh)) {
    if (key.startsWith(prefix)) used.add(key);
  }
}

const deadZh = Object.keys(dictZh).filter((k) => !used.has(k));
const deadEn = Object.keys(dictEn).filter((k) => !used.has(k));
const missingEn = Object.keys(dictZh).filter((k) => !(k in dictEn));
const missingZh = Object.keys(dictEn).filter((k) => !(k in dictZh));

failures.d = [];
for (const k of deadZh) failures.d.push({ key: k, why: 'zh 字典里没有代码引用（死键）' });
for (const k of deadEn) failures.d.push({ key: k, why: 'en 字典里没有代码引用（死键）' });
for (const k of missingEn) failures.d.push({ key: k, why: 'zh 有这个键，en 缺' });
for (const k of missingZh) failures.d.push({ key: k, why: 'en 有这个键，zh 缺' });

/* ── e：必需页存在性 ─────────────────────────────────
 *
 * 为什么加这条（#044 欠账）：c 只查「成对比例」，缺的是「成对缺失」的盲区——
 * 中英都不存在某页时，既不进分子也不进分母，全绿照样过。M6-c 的语义是
 * 「v1.0 的 100% 双语核心页」，这些页必须**存在**，而不只是「存在的都成对」。
 * 清单与总计划 v1.1 的双语核心页集合一致；每加一个新核心页，同步补这里。
 */
const REQUIRED_PAGES = [
  '/',
  '/guides/',
  '/cities/',
  '/zones/',
  '/countries/',
  '/play/',
  '/about/',
  '/facts/',
  '/converter/',
  '/meeting/',
  '/earth/',
];

failures.e = [];
for (const bare of REQUIRED_PAGES) {
  const enPath = bare;
  const zhPath = bare === '/' ? '/zh/' : `/zh${bare}`;
  for (const p of [zhPath, enPath]) {
    if (!pages.has(p)) failures.e.push({ url: p, why: '双语核心页缺失' });
  }
}

/* ── 报告 ─────────────────────────────────────────── */
const ok = (n) => failures[n].length === 0;
const report = {
  pages: pages.size,
  enPages,
  cjkAllow: [...CJK_ALLOW],
  a: { pass: ok('a'), failures: failures.a.slice(0, 40), count: failures.a.length },
  b: { pass: ok('b'), failures: failures.b.slice(0, 40), count: failures.b.length },
  c: { pass: ok('c'), pairs, coverage: Number(coverage.toFixed(4)), failures: failures.c },
  d: { pass: ok('d'), failures: failures.d.slice(0, 40), count: failures.d.length },
  e: { pass: ok('e'), failures: failures.e.slice(0, 40), count: failures.e.length },
};

if (AS_JSON) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`M6 双语完整 · 页面 ${report.pages}（默认英文 ${enPages} / 中文 ${zhPages}）· dist=${DIST}\n`);
  const line = (id, title, pass, detail) =>
    console.log(`${pass ? '✅' : '❌'} ${id} ${title}${detail ? `  ${detail}` : ''}`);
  line('M6-a', '英文页无 CJK 残留', ok('a'),
    failures.a.length ? `${failures.a.length} 处` : `白名单 ${CJK_ALLOW.size} 项`);
  for (const f of report.a.failures) console.log(`     ${f.url}  「${f.text}」`);
  line('M6-b', '路由等价 / hreflang / 语言切换', ok('b'),
    failures.b.length ? `${failures.b.length} 处` : `${pairs} 对`);
  for (const f of report.b.failures) console.log(`     ${f.url}  ${f.why}`);
  line('M6-c', '内容覆盖', ok('c'), `${(coverage * 100).toFixed(1)}%（${pairs}/${enPages}）`);
  line('M6-d', '字典无死键、两语齐平', ok('d'),
    failures.d.length ? `${failures.d.length} 处` : `${Object.keys(dictZh).length} 键全部在用`);
  for (const f of report.d.failures) console.log(`     ${f.key}  ${f.why}`);
  line('M6-e', '双语核心页存在性', ok('e'),
    failures.e.length ? `${failures.e.length} 处缺失` : `${REQUIRED_PAGES.length} 页 × 2 语全在`);
  for (const f of report.e.failures) console.log(`     ${f.url}  ${f.why}`);
  console.log();
}

process.exit(ok('a') && ok('b') && ok('c') && ok('d') && ok('e') ? 0 : 1);
