/**
 * S6 #14：移动端输入框字号约束。
 *
 * iOS Safari 对 computed font-size < 16px 的 input 会在聚焦时自动放大整个页面，
 * 键盘收起后不还原——这是微信内置浏览器里最常见的「页面突然变大」投诉来源。
 * 清单 `docs/S6-真机复核清单.md` #14 写着「已满足」，但无头浏览器预检实测
 * `.picker-input` 是 0.9375rem（15px），文档与代码不一致——本测试把这条钉死。
 *
 * 为什么测源码而不是构建产物：构建产物里 CSS 被压缩成一行，正则容易误判；
 * 而这条约束本质就是「源码里不许写 <1rem 的 input 字号」，在源码层验证最直接。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/styles/global.css'), 'utf8');

describe('S6 #14 移动端输入框字号', () => {
  it('.picker-input 字号不小于 1rem（16px）', () => {
    const block = css.match(/\.picker-input\s*\{([^}]*)\}/);
    expect(block, '.picker-input 规则应当存在').not.toBeNull();
    const size = block![1].match(/font-size:\s*([^;]+);/);
    expect(size, '.picker-input 应当显式声明 font-size').not.toBeNull();

    // 只接受 rem/px，且换算后 ≥16px
    const value = size![1].trim();
    const rem = value.match(/^([\d.]+)rem$/);
    const px = value.match(/^(\d+)px$/);
    const pixels = rem ? Number(rem[1]) * 16 : px ? Number(px[1]) : NaN;
    expect(Number.isFinite(pixels), `无法识别的字号 ${value}`).toBe(true);
    expect(pixels, `字号 ${value} = ${pixels}px < 16px，会触发 iOS 聚焦缩放`).toBeGreaterThanOrEqual(16);
  });
});
