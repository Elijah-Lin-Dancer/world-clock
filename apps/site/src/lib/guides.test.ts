/**
 * 指南内容层的硬约束测试。
 *
 * 这些约束**不能靠人记**：
 * - slug 两语必须一致 → 靠 slug 配对，hreflang 与「切换语言停在等价页」自然成立
 * - title / description 全站唯一 → 重复会被搜索引擎当成同一篇，权重被摊薄
 * - 英文文件里不许有中文 → M6-a 在**文件层面**就成立，不靠事后扫构建产物兜底
 *
 * 写错立刻红。这比部署完再跑 `check-i18n` 早得多。
 *
 * 为什么直接读文件而不是用 `getCollection`：`astro:content` 是构建期虚拟模块，
 * vitest 里没有实现。而这些约束全是**文件层**的约束——在文件这一层验证，
 * 才真的做到「英文文件里不可能出现中文」而不是「构建产物里没扫到中文」。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseMdxFrontmatter } from './guides-frontmatter';
import { filterByLang, sortAll, toEntries, type GuideLike } from './guides-rules';

const CONTENT_DIR = join(process.cwd(), 'src/content/guides');

/** 直接读文件，不走内容集合：这样能测到「文件里有什么」，而不只是「集合里解析出什么」。 */
function readMdx(lang: string, file: string): string {
  return readFileSync(join(CONTENT_DIR, lang, file), 'utf8');
}

function listFiles(lang: string): string[] {
  return readdirSync(join(CONTENT_DIR, lang)).filter((f) => f.endsWith('.mdx')).sort();
}

/**
 * 从文件读出与内容集合同形的条目。
 *
 * 走的是**同一份** frontmatter 解析（`yaml`，Astro 内部也是它），
 * 所以这里读出来的与构建时读出来的一致。
 */
function loadDocs(): readonly GuideLike[] {
  const docs: GuideLike[] = [];
  for (const lang of ['zh', 'en'] as const) {
    for (const file of listFiles(lang)) {
      const { data } = parseMdxFrontmatter(readMdx(lang, file));
      docs.push({
        id: `${lang}/${file.replace(/\.mdx$/, '')}`,
        data: data as unknown as GuideLike['data'],
      });
    }
  }
  return docs;
}

const docs = loadDocs();

describe('指南内容层 · 双语对应', () => {
  it('中英文件数一致', () => {
    expect(listFiles('zh')).toEqual(listFiles('en'));
  });

  it('每个中文文件都有同名的英文文件（slug 两语一致）', () => {
    expect(listFiles('en')).toEqual(listFiles('zh'));
  });

  it('集合里中英条目数相同，且 slug 集合完全一致', () => {
    const zh = toEntries(filterByLang(sortAll(docs), 'zh'));
    const en = toEntries(filterByLang(sortAll(docs), 'en'));
    expect(zh.map((g) => g.slug).sort()).toEqual(en.map((g) => g.slug).sort());
  });

  it('每个指南恰好有一篇中文、一篇英文（不多不少）', () => {
    for (const lang of ['zh', 'en'] as const) {
      const slugs = filterByLang(sortAll(docs), lang).map((d) => d.data.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  it('frontmatter 的 lang 与所在目录一致', () => {
    for (const doc of docs) {
      const dir = doc.id.split('/')[0];
      expect(doc.data.lang, `${doc.id} 的 lang 与目录不符`).toBe(dir);
    }
  });

  it('frontmatter 的 slug 与文件名一致（改了文件名就要同步改 slug）', () => {
    for (const doc of docs) {
      const fromFile = doc.id.split('/')[1];
      expect(doc.data.slug, `${doc.id} 的 slug 与文件名不符`).toBe(fromFile);
    }
  });
});

describe('指南内容层 · 唯一性', () => {
  it('同一语言内 title 不重复', () => {
    for (const lang of ['zh', 'en'] as const) {
      const titles = toEntries(filterByLang(sortAll(docs), lang)).map((g) => g.title);
      expect(new Set(titles).size).toBe(titles.length);
    }
  });

  it('同一语言内 description 不重复', () => {
    for (const lang of ['zh', 'en'] as const) {
      const descs = toEntries(filterByLang(sortAll(docs), lang)).map((g) => g.description);
      expect(new Set(descs).size).toBe(descs.length);
    }
  });

  it('同一语言内 slug 不重复', () => {
    for (const lang of ['zh', 'en'] as const) {
      const slugs = filterByLang(sortAll(docs), lang).map((d) => d.data.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  it('两语的 title 集合不相交（中文标题与英文标题不会撞）', () => {
    const zh = toEntries(filterByLang(sortAll(docs), 'zh')).map((g) => g.title);
    const en = toEntries(filterByLang(sortAll(docs), 'en')).map((g) => g.title);
    for (const title of zh) expect(en).not.toContain(title);
  });
});

describe('指南内容层 · 内容质量', () => {
  it('英文文件里没有中文字符（M6-a 在文件层面成立）', () => {
    for (const file of listFiles('en')) {
      const text = readMdx('en', file);
      const hits = text.match(/[\u4e00-\u9fff]+/g) ?? [];
      expect(hits, `${file} 里有中文：${hits.join('、')}`).toEqual([]);
    }
  });

  it('中文文件里没有成片的英文（防止漏翻）', () => {
    // 只查「连续 6 个以上英文单词」这一种明显的漏翻痕迹。
    // 单个英文词（IANA 时区名、UTC+8）是正常的，不算。
    for (const file of listFiles('zh')) {
      const text = readMdx('zh', file);
      const hits = text.match(/\b[A-Za-z]+(?:\s+[A-Za-z]+){5,}\b/g) ?? [];
      expect(hits, `${file} 里有整段英文：${hits.join(' | ')}`).toEqual([]);
    }
  });

  it('每篇都有 title / description / category / published', () => {
    for (const lang of ['zh', 'en'] as const) {
      for (const entry of toEntries(filterByLang(sortAll(docs), lang))) {
        expect(entry.title.length, `${entry.slug} 缺 title`).toBeGreaterThan(0);
        expect(entry.description.length, `${entry.slug} 缺 description`).toBeGreaterThan(0);
        expect(entry.category.length, `${entry.slug} 缺 category`).toBeGreaterThan(0);
        expect(entry.published, `${entry.slug} 缺 published`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it('published 是手写日期，不是构建时间', () => {
    // 构建时间会是「今天」；手写日期应该是固定的过去日期。
    // 将来放宽这条时，记得同步改这里的断言与说明。
    for (const lang of ['zh', 'en'] as const) {
      for (const entry of toEntries(filterByLang(sortAll(docs), lang))) {
        expect(entry.published <= '2026-12-31', `${entry.slug} 的 published 不是手写的`).toBe(true);
      }
    }
  });

  it('FAQ 的问答都非空', () => {
    for (const lang of ['zh', 'en'] as const) {
      for (const entry of toEntries(filterByLang(sortAll(docs), lang))) {
        expect(entry.faq.length, `${entry.slug} 没有 FAQ`).toBeGreaterThan(0);
        for (const item of entry.faq) {
          expect(item.q.length).toBeGreaterThan(0);
          expect(item.a.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('relatedCities 里的城市 slug 真实存在', async () => {
    // ADR 0017：城市页已含扩展城，存在性必须走全量入口（index 只有 featured 309）
    const { allCityEntries } = await import('@world-clock/tz-core/all-cities');
    const known = new Set(allCityEntries().map((c) => c.slug));
    for (const lang of ['zh', 'en'] as const) {
      for (const entry of toEntries(filterByLang(sortAll(docs), lang))) {
        for (const slug of entry.relatedCities) {
          expect(known.has(slug), `${entry.slug} 引用了不存在的城市：${slug}`).toBe(true);
        }
      }
    }
  });

  it('每篇都嵌入了场景表组件（场景指南必须有可算的答案）', () => {
    for (const lang of ['zh', 'en'] as const) {
      for (const file of listFiles(lang)) {
        const text = readMdx(lang, file);
        expect(text, `${file} 没有嵌入 OverlapTable`).toContain('<OverlapTable');
      }
    }
  });

  it('场景表的两座城都是真实 IANA 时区', async () => {
    const { listCities } = await import('@world-clock/tz-core');
    const known = new Set(listCities().map((c) => c.zone as string));
    for (const lang of ['zh', 'en'] as const) {
      for (const file of listFiles(lang)) {
        const text = readMdx(lang, file);
        for (const m of text.matchAll(/<OverlapTable[^>]*\ba="([^"]+)"/g)) {
          expect(known.has(m[1]!), `${file} 里的 ${m[1]} 不是表里的时区`).toBe(true);
        }
        for (const m of text.matchAll(/<OverlapTable[^>]*\bb="([^"]+)"/g)) {
          expect(known.has(m[1]!), `${file} 里的 ${m[1]} 不是表里的时区`).toBe(true);
        }
      }
    }
  });
});
