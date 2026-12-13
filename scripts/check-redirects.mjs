#!/usr/bin/env node
/**
 * M2-② 验收脚本：别名 301 重定向的**逐条**核对（ADR 0012 验收判据 4 与 8）。
 *
 * ## 为什么要单独一个脚本，而不是只靠单测
 *
 * 单测能验证「别名 → canonical 的映射是对的」，但验证不了
 * 「生成的 `_redirects` 里的目标 URL 在 `dist/` 里真的有页面」。
 *
 * 这两件事之间隔着一层：`_redirects` 里的路径是 **slug**，
 * 而别名表里是 **IANA 标识**。中间那一步 slug 推导一旦写错，
 * 映射表再对，重定向也会指向不存在的地址——
 * 而这种错误的外部表现是「用户点了旧链接，404」，很难自己发现。
 *
 * 所以这里直接读构建产物，逐条检查：
 * 1. 每条规则的源路径**没有**对应页面（否则这条规则是死规则，还会遮住真页面）
 * 2. 每条规则的目标路径**有**对应 `index.html`
 * 3. 目标页确实是 canonical（不是另一个别名）
 *
 * 用法：`node scripts/check-redirects.mjs [--dist apps/site/dist]`
 * 退出码：0 全过；1 有失败项。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const distArg = args.indexOf('--dist');
const distDir = resolve(
  distArg >= 0 && args[distArg + 1] ? args[distArg + 1] : 'apps/site/dist',
);

/** `dist/zone/asia-tokyo/` → `dist/zone/asia-tokyo/index.html` */
function pagePath(urlPath) {
  return join(distDir, urlPath.replace(/^\//, ''), 'index.html');
}

const redirectsFile = join(distDir, '_redirects');
if (!existsSync(redirectsFile)) {
  console.error(`✗ 找不到 ${redirectsFile}——构建没生成 _redirects？`);
  process.exit(1);
}

const lines = readFileSync(redirectsFile, 'utf8').split('\n');
const rules = [];
const malformed = [];

for (const raw of lines) {
  const line = raw.trim();
  if (line === '' || line.startsWith('#')) continue;
  const parts = line.split(/\s+/);
  if (parts.length !== 3 || parts[2] !== '301') {
    malformed.push(line);
    continue;
  }
  rules.push({ from: parts[0], to: parts[1], line });
}

const failures = [];

/** 通配规则（`/en/*` → `/:splat`）无法按单页核对，跳过页面存在性与成链检查。 */
const isWildcard = (path) => path.includes('*') || path.includes(':');

// 判据 1：格式
if (malformed.length > 0) {
  failures.push(`${malformed.length} 条规则格式不对（应为「源 目标 301」）：`);
  for (const l of malformed.slice(0, 5)) failures.push(`    ${l}`);
}

// 判据 2：目标页存在
const missingTarget = rules.filter((r) => !isWildcard(r.to) && !existsSync(pagePath(r.to)));
if (missingTarget.length > 0) {
  failures.push(`${missingTarget.length} 条规则的目标页不存在：`);
  for (const r of missingTarget.slice(0, 10)) failures.push(`    ${r.line}`);
}

// 判据 3：源路径不应有页面（有就是规则遮住了真页面，或者 slug 撞了）
const sourceHasPage = rules.filter((r) => !isWildcard(r.from) && existsSync(pagePath(r.from)));
if (sourceHasPage.length > 0) {
  failures.push(`${sourceHasPage.length} 条规则的源路径**已经有页面**（规则会遮住它）：`);
  for (const r of sourceHasPage.slice(0, 10)) failures.push(`    ${r.line}`);
}

// 判据 4：目标不能是另一个别名（不能成环或形成链）
const sources = new Set(rules.map((r) => r.from));
const chains = rules.filter((r) => !isWildcard(r.from) && !isWildcard(r.to) && sources.has(r.to));
if (chains.length > 0) {
  failures.push(`${chains.length} 条规则的目标也是另一条规则的源（会形成链）：`);
  for (const r of chains.slice(0, 10)) failures.push(`    ${r.line}`);
}

// 判据 5：每条目标路径都要有语言配对
const zhOnly = rules.filter((r) => r.from.startsWith('/zh/zone/') && !r.to.startsWith('/zh/zone/'));
const enOnly = rules.filter((r) => r.from.startsWith('/zone/') && !r.to.startsWith('/zone/'));
if (zhOnly.length > 0 || enOnly.length > 0) {
  failures.push(`语言前缀不匹配：${zhOnly.length} 条中文规则 + ${enOnly.length} 条英文规则`);
}

// 判据 6：Cloudflare 上限
const LIMIT = 2000;
if (rules.length > LIMIT) {
  failures.push(`规则数 ${rules.length} 超过 Cloudflare 的 ${LIMIT} 条上限`);
}

// 判据 7：每条规则不超过 1000 字符
const tooLong = rules.filter((r) => r.line.length > 1000);
if (tooLong.length > 0) {
  failures.push(`${tooLong.length} 条规则超过 1000 字符`);
}

// 判据 8：源与目标的 slug 不应相同（自己 redirect 自己）
const selfLoop = rules.filter((r) => r.from === r.to);
if (selfLoop.length > 0) {
  failures.push(`${selfLoop.length} 条规则指向自己`);
}

if (failures.length > 0) {
  console.error('✗ 重定向核对未通过：\n');
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}

// 统计：源路径集合 = 别名 slug 的两语版本
const enRules = rules.filter((r) => r.from.startsWith('/zone/')).length;
const zhRules = rules.filter((r) => r.from.startsWith('/zh/zone/')).length;

console.log('✓ 重定向核对全过');
console.log(`  ${rules.length} 条 301 规则（英文 ${enRules} / 中文 ${zhRules}，另有 /en/* 兼容跳转）`);
console.log(`  目标页全部存在，源路径全部无页面，无链无环`);
console.log(`  上限 ${LIMIT} 条，余量 ${LIMIT - rules.length}`);
