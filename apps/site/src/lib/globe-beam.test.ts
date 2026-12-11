/**
 * 主页球体「球上点 ↔ 悬浮时间卡」连线的源码契约。
 *
 * 历史事故：批次2 做的连线是一条 21px、1.5px 粗的细线，配 9 条齐闪，
 * 落在发光球面上肉眼几乎不可见——代码在、提交在，但用户看到的是「没实现」。
 * 本测试把「连线必须真的是三层可见结构」钉在源码层，防止再回退成隐身线：
 *   常驻淡线（.beam::before）+ 时间卡端落点环（.beam-dot）
 *   + hover 时滑一次的光点（@keyframes beam-run 挂在 .beam::after）
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/styles/global.css'), 'utf8');
const home = readFileSync(join(process.cwd(), 'src/components/GlobeHome.astro'), 'utf8');

describe('主页球体连线（beam）源码契约', () => {
  it('GlobeHome 为每个标签注入 .beam 容器 + .beam-dot 落点环', () => {
    expect(home).toContain('class="beam"');
    expect(home).toContain('class="beam-dot"');
  });

  it('三层视觉结构都在：常驻线 / 落点环 / 光点伪元素', () => {
    expect(css).toMatch(/\.globe-label \.beam::before\s*\{/); // 常驻淡线
    expect(css).toMatch(/\.globe-label \.beam-dot\s*\{/);     // 时间卡端落点环
    expect(css).toMatch(/\.globe-label \.beam::after\s*\{/);  // 滑行光点
  });

  it('光点动画只跑一次（一闪一熄灭，不是 9 条齐闪的 infinite）', () => {
    expect(css).toMatch(/@keyframes beam-run/);
    const runBlock = css.match(/animation:\s*beam-run[^;]+;/);
    expect(runBlock, 'beam-run 动画声明应存在').not.toBeNull();
    expect(runBlock![0]).toContain('1');               // iteration-count = 1
    expect(runBlock![0]).not.toMatch(/infinite/);
    expect(css).not.toMatch(/@keyframes beam-blink/);  // 旧的齐闪动画应已移除
  });

  it('四个方向都能转向（--a 由 data-place 0/1/2/3 驱动）', () => {
    for (const place of ['0', '1', '2', '3']) {
      expect(css).toContain(`[data-place="${place}"] .beam`);
    }
  });

  it('reduced-motion 下光点动画被关掉', () => {
    expect(css).toMatch(/\.globe-label \.beam::after\s*\{\s*animation:\s*none/);
  });

  it('二级页零改动的前提：连线选择器全部限定在 .beam 内', () => {
    // 二级页标签没有 .beam 子元素；任何裸 .globe-label 的 beam 动画都会命中二级页
    expect(css).not.toMatch(/(^|\n)\.globe-label\s*\{[^}]*animation:[^}]*\}/);
    expect(css).not.toMatch(/(^|\n)\.globe-anchor\[[^\]]*\]\s*\{[^}]*animation:[^}]*\}/);
  });
});
