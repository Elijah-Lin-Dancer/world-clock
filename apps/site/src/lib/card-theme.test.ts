/**
 * 卡片视觉体系（S3 深浅双轨）。
 *
 * 这条约束是被浅色主题的截图打回来的：
 *
 * `.card` 原来只有 `background: linear-gradient(180deg, sheen-a, sheen-b)`，
 * **没有底色**。深色下成立（深底 + 一点白色高光 = 微亮的卡片），
 * 浅色下不成立 —— 卡片底色是从页面背景透出来的，再叠一层深蓝半透明渐变，
 * 卡片反而比页面底色更暗（实测 237 vs 242），读起来像一块脏渍而不是一张卡片。
 * 一屏十几张这样的卡片，浅色主题下整页发灰、没有层次。
 *
 * 这里把三件事钉死：
 *   1. `.card` 必须有面板底色（`var(--color-panel)`），不能只有渐变；
 *   2. 浅色主题必须给卡片投影（白卡压近白底，没有投影就只是一块文本区域）；
 *   3. 深色主题的卡片投影必须接近于零（深色下不需要投影，多加会显脏）。
 *
 * 为什么测源码而不是构建产物：构建产物里 CSS 被压缩成一行，正则容易误判。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/styles/global.css'), 'utf8');

/**
 * 取一个作用域块的正文。
 *
 * 坑：文件头的注释里就出现了 `[data-theme="light"]` 字样，
 * 直接 indexOf 会命中注释而不是规则。这里只接受「选择器独占一行、
 * 后面紧跟 {」的位置。
 */
function scopeBody(selector: string): string {
  const re = new RegExp(`^\\s*${selector.replace(/[[\]]/g, '\\$&')}\\s*\\{`, 'm');
  const m = re.exec(css);
  expect(m, `找不到作用域 ${selector}`).not.toBeNull();
  const open = css.indexOf('{', m!.index);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return '';
}

/**
 * 深色变量定义在 `:root, [data-theme="dark"] { ... }` 里 ——
 * 只按 `[data-theme="dark"]` 找会匹配到文件后部的另一个作用域（球体面板用的），
 * 拿不到变量。所以这里按 `:root` 定位，取它后面第一个闭合块。
 */
function rootScopeBody(): string {
  const re = /^\s*:root\s*,\s*\[data-theme="dark"\]\s*\{/m;
  const m = re.exec(css);
  expect(m, '找不到 :root, [data-theme="dark"] 作用域').not.toBeNull();
  const open = css.indexOf('{', m!.index);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return '';
}

describe('卡片视觉体系', () => {
  it('.card 有面板底色，不能只有渐变（浅色下卡片会比页面底色更暗）', () => {
    const block = css.match(/\n  \.card\s*\{([^}]*)\}/);
    expect(block, '.card 规则应当存在').not.toBeNull();
    const body = block![1];
    expect(body, '.card 必须显式声明底色').toMatch(/background:[^;]*var\(--color-panel\)/);
    expect(body, '.card 的 background 必须同时含面板底色与顶部高光渐变')
      .toMatch(/linear-gradient\([^)]*--wc-sheen-a[^)]*\)/);
  });

  it('浅色主题给卡片投影（白卡压近白底，没有投影就没有纸片感）', () => {
    const light = scopeBody('[data-theme="light"]');
    expect(light, '浅色作用域应当定义 --wc-card-shadow').toMatch(
      /--wc-card-shadow:\s*[^;]*;/,
    );
    const shadow = light.match(/--wc-card-shadow:\s*([^;]+);/)![1];
    // 必须是真投影（带位移与模糊半径），不能是 none
    expect(shadow, '浅色卡片投影不能是 none').not.toMatch(/^\s*none\s*$/);
    // 至少两段偏移（x y），且带 px 单位的模糊半径
    expect(shadow, '浅色卡片投影应带位移').toMatch(/-?\d+(?:\.\d+)?px\s+-?\d+(?:\.\d+)?px/);
    expect(shadow, '浅色卡片投影应带模糊半径').toMatch(/\d+(?:\.\d+)?px\s+\d+(?:\.\d+)?px/);
  });

  it('深色主题的卡片投影接近于零（深色下不需要投影，多加显脏）', () => {
    const dark = rootScopeBody();
    const shadow = dark.match(/--wc-card-shadow:\s*([^;]+);/);
    expect(shadow, '深色作用域应当定义 --wc-card-shadow').not.toBeNull();
    const value = shadow![1];
    // 允许极淡（0.06 左右），但不允许多段阴影或大模糊
    expect(value, '深色卡片投影应只有一层且极淡').not.toMatch(/,/);
    const alpha = value.match(/rgb\(0 0 0 \/ ([\d.]+)\)/);
    if (alpha) {
      expect(Number(alpha[1]), '深色卡片投影透明度应 ≤ 0.1').toBeLessThanOrEqual(0.1);
    }
  });

  it('.card 使用主题化的投影变量，而不是写死一套阴影', () => {
    const block = css.match(/\n  \.card\s*\{([^}]*)\}/)!;
    expect(block[1], '.card 应用 var(--wc-card-shadow)').toMatch(
      /box-shadow:\s*var\(--wc-card-shadow\)/,
    );
  });

  it('嵌套卡片不各自带投影（十几道阴影叠在一起，浅色下尤其脏）', () => {
    const nested = css.match(/\n  \.card \.card\s*\{([^}]*)\}/);
    expect(nested, '.card .card 规则应当存在').not.toBeNull();
    expect(nested![1], '嵌套卡片必须去掉投影').toMatch(/box-shadow:\s*none/);
    expect(nested![1], '嵌套卡片改用底色区分层级').toMatch(/var\(--wc-nested-card\)/);
  });
});
