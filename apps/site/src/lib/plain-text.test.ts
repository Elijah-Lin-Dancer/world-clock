import { describe, expect, it } from 'vitest';
import { plainText } from './plain-text';

describe('plainText · Commons 署名', () => {
  it('剥掉标签并把空白折叠成一个空格', () => {
    expect(plainText('<ul><li><a href="#">A</a></li> <li>B</li></ul>')).toBe('A B');
  });

  it('还原 HTML 实体，避免页面上出现 &amp;amp;', () => {
    expect(plainText('Brigitte &amp; Heinz')).toBe('Brigitte & Heinz');
    expect(plainText('R&amp;F Malaysia')).toBe('R&F Malaysia');
  });

  it('先剥标签再还原实体，实体不会被当成标签', () => {
    expect(plainText('&lt;b&gt;name&lt;/b&gt;')).toBe('<b>name</b>');
  });
});
