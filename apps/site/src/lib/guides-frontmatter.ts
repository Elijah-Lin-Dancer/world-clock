/**
 * MDX frontmatter 的解析（**只给测试用**）。
 *
 * 为什么需要它：Astro 的 `astro:content` 是**构建期虚拟模块**，
 * 在 vitest 里没有对应实现，`import { getCollection } from 'astro:content'` 会直接抛
 * 「Cannot find package 'astro:content'」。
 *
 * 而指南的硬约束（slug 两语对应、title 唯一、英文无 CJK）恰恰是**文件层**的约束——
 * 它们必须在文件这一层被验证，而不是等构建产物出来再扫一遍才发现。
 *
 * 所以测试用这个模块把 mdx 文件读成和内容集合一样的形状，
 * 生产环境仍然走 Astro 自己的 loader（`content.config.ts`）。
 *
 * 解析器用 `yaml` 包 —— 与 Astro 内部用的是同一个，
 * 所以「测试里解析出来的」和「构建时解析出来的」不会不一致。
 */
import { parse } from 'yaml';

export interface ParsedFrontmatter {
  readonly data: Record<string, unknown>;
  readonly body: string;
}

/**
 * 拆出 MDX 的 frontmatter 与正文。
 *
 * 边界情况都按「如实报错」处理，不做兜底：
 * frontmatter 缺失或格式不对时抛异常 —— 那种文件本来就该构建失败，
 * 悄悄当成空 frontmatter 只会让问题拖到构建期才暴露。
 */
export function parseMdxFrontmatter(source: string): ParsedFrontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
  if (!match) {
    throw new Error('MDX 缺少 frontmatter（文件必须以 --- 开头）');
  }
  const data = parse(match[1] ?? '') as Record<string, unknown>;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('MDX frontmatter 必须是一个对象');
  }
  return { data, body: match[2] ?? '' };
}
