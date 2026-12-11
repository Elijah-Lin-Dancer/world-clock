/**
 * 主页球体「球上点 ↔ 悬浮时间卡」连线的源码契约。
 *
 * 历史事故两次：
 *   ① 批次2：21px / 1.5px 细线 + 9 条齐闪 → 被发光球面吞掉＝看不见。
 *   ② 批次1 重做：CSS 伪元素 14px / opacity 0.34 淡线 → 仍然看不见。
 * 根因是「固定长度 + 低透明度」，不是代码不存在。本轮彻底换成 stage 级 SVG：
 *   每帧从 anchor 真实连线到时间卡边缘最近点，2px 常驻可见，hover 跑光点一次。
 *
 * 本测试把「连线必须是真实几何 + 明显 + 二级页零命中」钉在源码层，防止回退：
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/styles/global.css'), 'utf8');
const home = readFileSync(join(process.cwd(), 'src/components/GlobeHome.astro'), 'utf8');

describe('主页球体连线（SVG 真实几何）源码契约', () => {
  it('主页有独立连线 SVG 层（data-role="globe-links"），二级页没有', () => {
    expect(home).toContain('data-role="globe-links"');
    expect(home).toMatch(/class="globe-links"[^>]*data-role="globe-links"/);
  });

  it('旧的隐身 CSS beam 已彻底移除（防止回退到固定淡线）', () => {
    expect(home).not.toContain('class="beam"');
    expect(home).not.toContain('beam-dot');
    expect(css).not.toMatch(/\.globe-label \.beam/);
    expect(css).not.toMatch(/@keyframes beam-run/);
  });

  it('按「钉子」分件：锥形钉身 / 光点 / 钉帽，不再有第二个球面圆点', () => {
    expect(home).toContain("mk('link-base')");
    expect(home).toContain("mk('link-flow')");
    expect(home).toContain("line('link-cap')");
    expect(css).toMatch(/\.globe-links \.link-base\s*\{/);
    expect(css).toMatch(/\.globe-links \.link-flow\s*\{/);
    // 钉帽是「一横」而不是又一个圆点：形状必须与球面圆点区分开
    expect(css).toMatch(/\.globe-links \.link-cap\s*\{/);
    expect(css).toMatch(/\.globe-links \.link-cap-rim\s*\{/);
    expect(home).toMatch(/PIN_HEAD_HALF\s*=/);
    /* 关键回归点：上一版在球面端又画了一个 SVG 圆（link-from），
     * 与标签自带的实心点重叠成「两个点」，用户的原话是「两个点都在悬浮」。
     * 球面端只能有一个点，且必须是 .globe-label::before 那颗（同一套投影）。 */
    expect(home).not.toContain("'link-from'");
    expect(css).not.toMatch(/\.globe-links \.link-from/);
  });

  it('钉身是锥形多边形（近大远小），不是等宽直线', () => {
    expect(home).toMatch(/PIN_HALF_TIP\s*=\s*[\d.]+/);
    expect(home).toMatch(/PIN_HALF_HEAD\s*=\s*[\d.]+/);
    const tip = Number(home.match(/PIN_HALF_TIP\s*=\s*([\d.]+)/)?.[1]);
    const head = Number(home.match(/PIN_HALF_HEAD\s*=\s*([\d.]+)/)?.[1]);
    expect(head, '钉帽端必须比钉尖端粗，否则又变回一根等宽直线').toBeGreaterThan(tip);
    // 闭合多边形（Z 收尾）而不是两点一线
    expect(home).toMatch(/Z`/);
  });

  it('钉尖（球上实心点）带接触阴影，读作压在球面上', () => {
    const dot = css.match(/\.globe-label::before\s*\{[^}]*\}/)?.[0] ?? '';
    expect(dot).toMatch(/box-shadow/);
    // 深色环把点从球面「抠」出来，向下的软阴影给它重量
    expect(dot).toMatch(/0 0 0 1\.5px/);
    expect(dot).toMatch(/0 1\.5px 4px/);
  });

  it('悬停展开的标签同样有钉子（否则那个标签就凭空浮着）', () => {
    expect(home).toMatch(/\.globe-anchor\[data-shown="1"\],\s*\.globe-anchor\[data-hover="1"\]/);
  });

  it('连线接进每帧循环（跟随自转/拖拽/缩放），不是静态一次画', () => {
    expect(home).toMatch(/function arcsLoop\(\)[\s\S]{0,160}renderLinks\(\)/);
    expect(home).toContain('function renderLinks()');
  });

  it('线连到"卡片矩形最近边缘点"而非固定长度穿角', () => {
    // clamp 到矩形四边的算法在：Math.max(l, Math.min(r, px)) / Math.max(t, Math.min(btm, py))
    expect(home).toMatch(/Math\.max\(l,\s*Math\.min\(r, px\)\)/);
    expect(home).toMatch(/Math\.max\(t,\s*Math\.min\(btm, py\)\)/);
  });

  it('钉身足够明显（有填色、无低透明度），光点只跑一次', () => {
    const base = css.match(/\.globe-links \.link-base\s*\{[^}]*\}/)?.[0] ?? '';
    expect(base).toMatch(/fill:/);
    expect(base).not.toMatch(/opacity:\s*0\.[0-2]\b/); // 不是 0.2 以下的隐身值
    const run = css.match(/animation:\s*link-run[^;]+;/)?.[0] ?? '';
    expect(run).toContain('1');
    expect(run).not.toMatch(/infinite/);
    expect(css).toMatch(/@keyframes link-run/);
  });

  it('reduced-motion 关掉光点动画，二级页零命中的前提：样式全限定在 .globe-links', () => {
    expect(css).toMatch(/\.globe-links \.link-flow\s*\{\s*animation:\s*none/);
    // 所有连线样式都以 .globe-links 开头，不会误伤二级页的 .globe-label
    const linkRules = css.match(/\.globe-links[^{]*\{/g) ?? [];
    expect(linkRules.length).toBeGreaterThan(4);
    expect(css).not.toMatch(/(^|\n)\.globe-label\s*\{[^}]*animation:[^}]*\}/);
  });
});
