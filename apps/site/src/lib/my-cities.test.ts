import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MY_CITIES_KEY,
  MY_CITIES_MAX,
  addMyCity,
  clearMyCities,
  moveMyCity,
  readMyCities,
  removeMyCity,
} from './my-cities';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
});

describe('我的城市存储', () => {
  beforeEach(() => store.clear());

  it('添加去重、上限 8 个', () => {
    for (let i = 0; i < MY_CITIES_MAX + 3; i += 1) addMyCity(`city-${i}`);
    expect(readMyCities()).toHaveLength(MY_CITIES_MAX);
    addMyCity('city-0');
    expect(readMyCities().filter((s) => s === 'city-0')).toHaveLength(1);
  });

  it('排序、删除、清空', () => {
    addMyCity('tokyo');
    addMyCity('london');
    expect(moveMyCity('london', -1)).toEqual(['london', 'tokyo']);
    expect(removeMyCity('tokyo')).toEqual(['london']);
    expect(clearMyCities()).toEqual([]);
  });

  it('坏存档不弄崩页面', () => {
    store.set(MY_CITIES_KEY, '{not json');
    expect(readMyCities()).toEqual([]);
    store.set(MY_CITIES_KEY, JSON.stringify(['ok', 3, 'Bad Slug', 'ok']));
    expect(readMyCities()).toEqual(['ok']);
  });
});
