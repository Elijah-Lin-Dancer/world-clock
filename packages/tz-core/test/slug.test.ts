import { describe, expect, it } from 'vitest';
import { citySlug } from '../src/index';
// ADR 0017：扩展城也占用 slug 空间，重名/往返断言必须走全量入口（模块加载即注册）
import { allCityEntries, citySlugOf, zoneBySlug } from '../src/all-cities';

/**
 * slug 是**对外承诺的地址**，测试要钉的是「稳定」，不只是「能用」。
 * 尤其是重名城市那一组：数据升级后任一组的胜负翻转，就会有一批外链 404，
 * 却不会有任何报错——只有这里会红。
 */
describe('citySlug：英文名 → URL 片段', () => {
  it('去重音、小写、非字母数字折成连字符', () => {
    expect(citySlug('São Paulo')).toBe('sao-paulo');
    expect(citySlug('Zürich')).toBe('zurich');
    expect(citySlug('Ciudad Juárez')).toBe('ciudad-juarez');
    expect(citySlug('New York')).toBe('new-york');
  });

  it('撇号与句点直接删掉，不留连字符', () => {
    expect(citySlug("St. John's")).toBe('st-johns');
    expect(citySlug("Nuku'alofa")).toBe('nukualofa');
  });

  it('首尾没有连字符，连续分隔符只留一个', () => {
    expect(citySlug('  --Foo   Bar-- ')).toBe('foo-bar');
  });
});

describe('全部城市的 slug 索引', () => {
  // ADR 0017：slug 以城市为键，一个 zone 可有多城（深圳/北京同 zone 不同 slug）。
  // 不变量改为：featured 每 zone 恰好一个 slug；全量 slug 仍然唯一。
  const entries = allCityEntries();

  it('featured 每个时区恰好一个 slug，全量 slug 唯一', () => {
    const featured = entries.filter((e) => e.featured);
    expect(featured.length).toBeGreaterThan(300);
    expect(new Set(featured.map((e) => e.zone)).size).toBe(featured.length);
    expect(new Set(entries.map((e) => e.slug)).size).toBe(entries.length);
  });

  it('slug 全是 ASCII 字母数字与连字符（否则 URL 会被百分号编码）', () => {
    for (const e of entries) expect(e.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it('featured 城 slug → zone → slug 可往返', () => {
    for (const e of entries.filter((x) => x.featured)) {
      expect(zoneBySlug(e.slug)).toBe(e.zone);
      expect(citySlugOf(e.zone)).toBe(e.slug);
    }
  });

  it('未知 slug 返回 undefined 而不是抛错', () => {
    expect(zoneBySlug('atlantis')).toBeUndefined();
    expect(citySlugOf('Mars/Olympus')).toBeUndefined();
  });
});

describe('重名城市：干净地址给人多的那个', () => {
  // 这 4 组是 305 个城市里全部的重名。期望值是**产品决定**，不是巧合：
  // 智利的圣地亚哥、牙买加的金斯敦才是用户搜「Santiago」「Kingston」时要的那个。
  // ADR 0017 后 slug 以城市为键；扩展城进入同一竞争池但永不挤占 featured 的干净地址。
  // 变化：吉隆坡（zone 名城市优先修正）拿回 george-town？不——featured 恒赢，
  // 开曼乔治敦保住干净地址，马来乔治敦成为扩展城 george-town-my；
  // 玻利维亚圣克鲁斯同样降为扩展城 santa-cruz-bo。
  const pinned: [string, string, string][] = [
    ['santiago', 'America/Santiago', 'santiago-do'],
    ['kingston', 'America/Jamaica', 'kingston-nf'],
    ['george-town', 'America/Cayman', 'george-town-my'],
    ['santa-cruz', 'Pacific/Galapagos', 'santa-cruz-bo'],
  ];

  for (const [slug, winner, runnerUp] of pinned) {
    it(`${slug} 归 ${winner}，重名的另一家是 ${runnerUp}`, () => {
      expect(zoneBySlug(slug)).toBe(winner);
      expect(zoneBySlug(runnerUp)).not.toBe(winner);
      expect(zoneBySlug(runnerUp)).toBeDefined();
    });
  }
});

describe('分解不出来的字母', () => {
  // 这几个不走 NFD：ø/æ/ß/ș 本身就是一个字母，不处理会被当成标点删掉，
  // 得到 `k-benhavn`、`troms` 这种既难看又难猜的地址。
  it('北欧与东欧的特殊字母转写而不是丢弃', () => {
    expect(citySlug('København')).toBe('kobenhavn');
    expect(citySlug('Tromsø')).toBe('tromso');
    expect(citySlug('Chișinău')).toBe('chisinau');
    expect(citySlug('Ærøskøbing')).toBe('aeroskobing');
  });

  it('这些城市在真实数据里的 slug', () => {
    // ADR 0017 代表城修正：København → Copenhagen（zone 名字面城市）
    expect(citySlugOf('Europe/Copenhagen')).toBe('copenhagen');
    expect(citySlugOf('Europe/Oslo')).toBe('oslo');
  });
});
