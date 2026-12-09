import { describe, expect, it } from 'vitest';
import { circularMeanLng, focusSpinLng } from './geo';

/**
 * 地球「转向哪」的数学。
 *
 * 唯一想钉住的一条：**两城近似对跖时不许给出角度**。
 * 合成向量趋近 0 时 atan2 由浮点噪声决定，同样的输入能给出相反的转向，
 * 表现是地球莫名其妙甩一下——这种缺陷只在特定城市组合下出现，
 * 靠手点是点不出来的。
 */

const lon = (...lngs: number[]) => lngs.map((lng) => ({ lng }));

describe('circularMeanLng · 能同屏时取共同中点', () => {
  it('北京与东京取两者之间的经线', () => {
    const mean = circularMeanLng([116.4, 139.7]);
    expect(mean).toBeCloseTo(128.05, 1);
  });

  it('北京与伦敦落在欧亚大陆中间', () => {
    const mean = circularMeanLng([116.4, -0.13]);
    expect(mean).toBeCloseTo(58.1, 0);
  });

  it('跨日界线走短弧：北京与洛杉矶的中点落在日界线附近，不是大西洋', () => {
    // 算术平均给 −0.9（大西洋），那是长弧；短弧从 116.4 向东跨太平洋到 −118.2 只有 125.4°，
    // 中点 179.1 贴着日界线——两城都还勉强看得见边缘
    const mean = circularMeanLng([116.4, -118.2]);
    expect(mean).not.toBeNull();
    expect(mean!).toBeCloseTo(179.1, 0);
    expect(Math.abs(mean!)).toBeGreaterThan(170);
  });

  it('单点返回自身', () => {
    expect(circularMeanLng([139.7])).toBeCloseTo(139.7, 6);
  });
});

describe('circularMeanLng · 对跖时返回 null', () => {
  it('北京 116.4 与 116.4−180 的精确对跖点', () => {
    expect(circularMeanLng([116.4, 116.4 - 180])).toBeNull();
  });

  it('北京 × 纽约（短弧 169.6°）同样放弃，而不是给一个随机角度', () => {
    expect(circularMeanLng([116.4, -74.0])).toBeNull();
  });

  it('阈值边界：160° 还能算，165° 放弃', () => {
    expect(circularMeanLng([0, 160])).not.toBeNull();
    expect(circularMeanLng([0, 165])).toBeNull();
  });

  it('空数组返回 null，不返回 0（0 会被当成一条合法的经线）', () => {
    expect(circularMeanLng([])).toBeNull();
  });
});

describe('focusSpinLng · 对跖时退化到第一座城', () => {
  it('北京 × 纽约：转到北京，用户刚点的那座在正面', () => {
    expect(focusSpinLng(lon(116.4, -74))).toBeCloseTo(116.4, 6);
  });

  it('能同屏时仍取中点，不受退化影响', () => {
    expect(focusSpinLng(lon(116.4, 139.7))).toBeCloseTo(128.05, 1);
  });

  it('顺序决定退化目标：先纽约就转到纽约', () => {
    expect(focusSpinLng(lon(-74, 116.4))).toBeCloseTo(-74, 6);
  });

  it('空列表返回 null，让调用方保持当前自转（而不是归零）', () => {
    expect(focusSpinLng([])).toBeNull();
  });
});
