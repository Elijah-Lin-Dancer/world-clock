/**
 * 2D 地球页标签避让测试。
 *
 * 这层的存在理由：`/earth/` 原来把 309 座 featured 城全部常显，标签叠成
 * 白噪，页面基本不可读。所以要钉住三件事——避让生效、预算生效、
 * 球背面与出界的标签不画。
 */
import { describe, expect, it } from 'vitest';
import { layoutEarthLabels, type EarthLabelItem } from './earth-labels';

const item = (
  id: string, x: number, y: number, text: string,
  extra: Partial<EarthLabelItem> = {},
): EarthLabelItem => ({
  id, x, y, text,
  priority: 0,
  visible: true,
  light: 1,
  ...extra,
});

describe('2D 地球标签避让', () => {
  it('挤在一起的城市不会都常显', () => {
    // 20 个城市全在同一个点上 —— 四个候选角位各能挤一个，之后全放不下
    const items = Array.from({ length: 20 }, (_, i) =>
      item(`c${i}`, 200, 200, `城市${i}`, { priority: 20 - i }));
    const out = layoutEarthLabels(items, { width: 400, height: 400, maxShown: 100 });
    const shown = [...out.values()].filter((p) => p.shown).length;
    expect(shown).toBeLessThanOrEqual(4);
    expect(shown).toBeGreaterThan(0);
  });

  it('预算用尽后不再占位（缩小看全局时不标城市）', () => {
    const items = Array.from({ length: 50 }, (_, i) =>
      item(`c${i}`, 20 + (i % 10) * 40, 20 + Math.floor(i / 10) * 40, `城${i}`, { priority: 50 - i }));
    const out = layoutEarthLabels(items, { width: 400, height: 400, maxShown: 5 });
    expect([...out.values()].filter((p) => p.shown).length).toBeLessThanOrEqual(5);
  });

  it('优先级高的先占位', () => {
    const items = [
      item('low', 100, 100, '低', { priority: 1 }),
      item('high', 104, 100, '高', { priority: 99 }),
    ];
    const out = layoutEarthLabels(items, { width: 400, height: 400, maxShown: 1 });
    expect(out.get('high')?.shown).toBe(true);
    expect(out.get('low')?.shown).toBe(false);
  });

  it('球背面的城市不显示', () => {
    const out = layoutEarthLabels(
      [item('back', 200, 200, '背面', { visible: false })],
      { width: 400, height: 400, maxShown: 10 },
    );
    expect(out.get('back')?.shown).toBe(false);
  });

  it('越出画布的标签不放（否则被裁成半截）', () => {
    // 标签比画布的一半还宽：往左往右都放不下，只能不显示
    const out = layoutEarthLabels(
      [item('edge', 200, 200, '非常非常非常长的城市名字', { width: 300 })],
      { width: 400, height: 400, maxShown: 10 },
    );
    expect(out.get('edge')?.shown).toBe(false);
  });

  it('同一个输入两次跑出同样的结果（球自转时标签不会来回跳）', () => {
    const items = Array.from({ length: 30 }, (_, i) =>
      item(`c${i}`, 30 + (i % 6) * 45, 30 + Math.floor(i / 6) * 45, `城市${i}`, { priority: 30 - i }));
    const a = layoutEarthLabels(items, { width: 400, height: 400, maxShown: 8 });
    const b = layoutEarthLabels(items, { width: 400, height: 400, maxShown: 8 });
    for (const [id, pl] of a) {
      expect(b.get(id)).toEqual(pl);
    }
  });

  it('互不重叠的标签都能显示', () => {
    const items = [
      item('a', 40, 40, '甲'),
      item('b', 40, 200, '乙'),
      item('c', 250, 120, '丙'),
    ];
    const out = layoutEarthLabels(items, { width: 400, height: 400, maxShown: 10 });
    expect([...out.values()].filter((p) => p.shown).length).toBe(3);
  });

  it('未常显的项也给出偏移（悬停展开时位置不跳）', () => {
    const items = Array.from({ length: 10 }, (_, i) =>
      item(`c${i}`, 200, 200, `城${i}`, { priority: 10 - i }));
    const out = layoutEarthLabels(items, { width: 400, height: 400, maxShown: 1 });
    for (const pl of out.values()) {
      expect(Number.isFinite(pl.dx)).toBe(true);
      expect(Number.isFinite(pl.dy)).toBe(true);
    }
  });
});
