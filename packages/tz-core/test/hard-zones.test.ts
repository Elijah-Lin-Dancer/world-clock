import { describe, expect, it } from 'vitest';
import { asInstant, zonedAt } from '../src/index';

/** 构造一个绝对时刻：UTC 的 y-m-d h:min。 */
const at = (y: number, m: number, d: number, h: number, min = 0) =>
  asInstant(Date.UTC(y, m - 1, d, h, min));

/**
 * 难度时区。全部预期值来自 2026-12 对 Node 22.23.5（tzdata 2026e）的实测，
 * **不是照记忆写的**。换 Node 大版本或 tzdata 更新后，重跑本文件即可发现漂移。
 */
describe('难度时区：偏移与跨日', () => {
  it('Pacific/Kiritimati +14：UTC 中午已是当地次日凌晨', () => {
    const t = zonedAt('Pacific/Kiritimati', at(2026, 1, 15, 12));
    expect(t.utcOffsetMinutes).toBe(840); // +14
    expect(t.local.day).toBe(16);
    expect(t.local.hour).toBe(2);
    expect(t.isDST).toBe(false);
  });

  it('Pacific/Pago_Pago -11：UTC 中午还是当地凌晨 1 点', () => {
    const t = zonedAt('Pacific/Pago_Pago', at(2026, 1, 15, 12));
    expect(t.utcOffsetMinutes).toBe(-660);
    expect(t.local.day).toBe(15);
    expect(t.local.hour).toBe(1);
    expect(t.isDST).toBe(false);
  });

  it('Asia/Kathmandu +5:45：45 分钟偏移不能被取整吃掉', () => {
    const t = zonedAt('Asia/Kathmandu', at(2026, 1, 15, 12));
    expect(t.utcOffsetMinutes).toBe(345);
    expect(t.local.hour).toBe(17);
    expect(t.local.minute).toBe(45);
    expect(t.isDST).toBe(false);
  });
});

describe('难度时区：半小时夏令时', () => {
  it('Australia/Lord_Howe 1 月为 +11（夏令时）', () => {
    const t = zonedAt('Australia/Lord_Howe', at(2026, 1, 15, 12));
    expect(t.utcOffsetMinutes).toBe(660);
    expect(t.isDST).toBe(true);
  });

  it('Australia/Lord_Howe 6 月回到 +10:30（标准时）', () => {
    const t = zonedAt('Australia/Lord_Howe', at(2026, 6, 15, 12));
    expect(t.utcOffsetMinutes).toBe(630);
    expect(t.local.minute).toBe(30);
    expect(t.isDST).toBe(false);
  });
});

describe('难度时区：非常规夏令时', () => {
  it('Africa/Casablanca 斋月回拨到 +0，平月为 +1', () => {
    // 2026 年斋月落在 2 月中至 3 月中
    const ramadan = zonedAt('Africa/Casablanca', at(2026, 3, 8, 7, 30));
    const normal = zonedAt('Africa/Casablanca', at(2026, 6, 15, 12));

    expect(ramadan.utcOffsetMinutes).toBe(0);
    expect(normal.utcOffsetMinutes).toBe(60);
    // 同一墙上小时，斋月期间的实际偏移不同——这正是「不能只存偏移」的原因
    expect(ramadan.local.hour).toBe(7);
    expect(normal.local.hour).toBe(13);
  });

  it('Europe/Dublin 冬季 +0、夏季 +1（负夏令时语义下面另有说明）', () => {
    const winter = zonedAt('Europe/Dublin', at(2026, 1, 15, 12));
    const summer = zonedAt('Europe/Dublin', at(2026, 6, 15, 12));

    expect(winter.utcOffsetMinutes).toBe(0);
    expect(winter.isDST).toBe(false);
    expect(summer.utcOffsetMinutes).toBe(60);
    expect(summer.isDST).toBe(true);
  });
});
