import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CITY_LAYER_FROM, CITY_LAYER_FULL, cityLayerMix } from './globe';

const SITE = process.cwd();
const globe = readFileSync(join(SITE, 'src/lib/globe.ts'), 'utf8');
const home = readFileSync(join(SITE, 'src/components/GlobeHome.astro'), 'utf8');
const css = readFileSync(join(SITE, 'src/styles/global.css'), 'utf8');

/**
 * 城市层（第 7 条反馈）与「你在这里」（第 5 条反馈）。
 *
 * 城市层这一条被用户反馈了四次「没实现」，前三次都是**画了但看不见**：
 * 光斑落在屏幕上只有 1 个像素、和底图夜景灯光糊在一起。所以这里的断言
 * 盯的是「机制存在且阈值真的能被用户触发」——纯渲染效果无法单测，
 * 但「默认必须是 0、滚一格必须 >0、近景必须满」是可以钉死的。
 */
describe('球体的城市层', () => {
  it('阈值的三个关键点：默认 0、滚一格可见、近景满显', () => {
    const camZ = 3.05;
    const min = 1.55;
    const max = 6.2;
    const zoomAt = (z: number): number => (max - z) / (max - min);

    expect(cityLayerMix(zoomAt(camZ)), '默认视角必须完全关闭').toBe(0);
    // 滚轮一格：camZ 除以 1.22（放大 = 相机靠近）
    const oneStep = cityLayerMix(zoomAt(camZ / 1.22));
    expect(oneStep, `滚一格后混到 ${oneStep.toFixed(2)}，太小会看不见`).toBeGreaterThan(0.35);
    expect(cityLayerMix(1), '放到最大必须满显').toBe(1);
    expect(CITY_LAYER_FULL).toBeGreaterThan(CITY_LAYER_FROM);
  });

  it('城市点是 canvas 覆盖层，不是几百个 DOM 锚点', () => {
    expect(globe).toContain("'globe-city-layer'");
    // 必须紧跟主 canvas 插入：层叠顺序靠 DOM，追加到末尾会盖住钉子与时间卡
    expect(globe).toMatch(/canvas\.insertAdjacentElement\('afterend', dotsCanvas\)/);
    expect(css).toContain('.globe-stage canvas.globe-city-layer');
    // 覆盖层吃 pointer 事件 = 地球拖不动
    expect(css).toMatch(/canvas\.globe-city-layer\s*\{[^}]*pointer-events:\s*none/);
  });

  it('城市点 + 城市名都在，名字有避让且限量', () => {
    expect(globe).toContain('drawCityLayer');
    expect(globe).toContain('NAME_LIMIT');
    expect(globe).toContain('strokeText');
    // 名字宽度要缓存：measureText 是同步布局，每帧几百次会拖垮主线程
    expect(globe).toContain('nameWidth');
  });

  it('主页把点位数据在构建期算好塞进 HTML（不额外拉 all-cities）', () => {
    expect(home).toContain('data-role="globe-city-dots"');
    expect(home).toContain('syncCityDots');
    expect(home).toContain('CITY_DOT_PER_COUNTRY');
    // 客户端脚本块里不许出现 all-cities（ADR 0017 首屏判据：那是 15 KB 懒加载块）
    const clientScript = home.slice(home.lastIndexOf('<script>'));
    expect(clientScript.length, '找不到客户端脚本块').toBeGreaterThan(2000);
    // 允许 `await import('…/all-cities')`（picker 懒加载），不许静态 import
    expect(clientScript).not.toMatch(/^\s*import\s[^;]*all-cities/m);
  });

  it('每帧重绘走同一个 redraw，不会出现「球动了城市层没动」', () => {
    const redrawCalls = (globe.match(/redraw\(/g) ?? []).length;
    expect(redrawCalls, 'redraw 调用点太少，说明还有地方直接 draw()').toBeGreaterThanOrEqual(6);
    expect(globe).toMatch(/const redraw = [\s\S]{0,200}drawCityLayer/);
  });

  /*
   * 实测（1440×900 / dpr 1 / 软渲染）：默认视角球是静止的（mode='follow'，
   * 无拖拽），点层却每帧照画 156 次 arc+fill、52 次文字描边 —— 什么都不做
   * 也在烧 CPU。加相机指纹后静止帧成本归零。这组测试防它被改回去。
   */
  it('点层按相机指纹跳过重画（静止时不许每帧重绘）', () => {
    expect(globe).toContain('let dotsKey =');
    expect(globe).toMatch(/if \(dotsPainted && key === dotsKey\) return;/);
    // 指纹必须包含相机三件套 + 画布尺寸 + 层级混合值
    expect(globe).toMatch(/spin\.toFixed\(4\)/);
    expect(globe).toMatch(/camZ\.toFixed\(4\)/);
    expect(globe).toMatch(/mix\.toFixed\(3\)/);
  });

  it('三个改图层内容的入口都会让指纹失效（否则点亮/定位不刷新）', () => {
    for (const setter of ['setCityDots', 'setPicked', 'setHere']) {
      // 接口里也有一份同名声明，取最后一次出现（实现体）
      const at = globe.lastIndexOf(`${setter}(`);
      expect(at, `找不到 ${setter}`).toBeGreaterThan(0);
      const body = globe.slice(at, at + 400);
      expect(body, `${setter} 没清 dotsKey，改动不会重画`).toContain('dotsKey =');
    }
  });
});

describe('「你在这里」定位标记', () => {
  it('渲染器接受访客位置，且始终可见（不受城市层阈值影响）', () => {
    expect(globe).toContain('setHere(point');
    expect(globe).toMatch(/herePoint === null/);
    // 脉冲环 + 紫色（用户要求：橙色改紫色；与已选城市的薄荷、未选城市的暖黄区分开）
    expect(globe).toContain("const HERE_COLOR = '#b388ff'");
    expect(globe).toContain('HERE_COLOR');
    // 文字标签只在宽屏画：390 宽时那行字会压在东京的时间卡上
    expect(globe).toMatch(/if \(cw >= 480\)/);
    expect(globe).toContain('herePoint.label');
  });

  it('主页自动尝试一次，并用按钮兜底重试', () => {
    expect(home).toContain('navigator.geolocation');
    expect(home).toContain('getCurrentPosition');
    expect(home).toContain('data-role="here-btn"');
    // 自动那次要等进场动画，别和镜头推近抢注意力
    expect(home).toMatch(/setTimeout\(locate, 1600\)/);
    // 定位成功后镜头转过去，否则用户在球背面根本看不到自己
    expect(globe).toContain('focusLng');
  });
});

describe('时间漫游滑条贴右下角', () => {
  it('桌面底边 1.1rem，与 right 对称', () => {
    const block = css.match(/\.time-roam \{([\s\S]*?)\}/)![1];
    expect(block).toContain('bottom: 1.1rem');
    expect(block).toContain('right: 1.1rem');
    // 早先是 var(--dock-clear, 6.4rem)，离底 100px，用户说「不太靠下」
    expect(block).not.toContain('--dock-clear');
  });

  it('窄屏退回 dock 上方（卡片铺满整宽，压上去就是叠字）', () => {
    expect(css).toMatch(/@media \(max-width: 47\.99rem\) \{\s*\/\* 移动端[\s\S]{0,200}\.time-roam \{[\s\S]{0,120}dock-clear/);
  });
});
