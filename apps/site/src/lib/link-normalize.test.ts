import { describe, expect, it } from 'vitest';
import { normalizeInternalHref } from '../integrations/trailing-slash-links';

describe('构建产物站内链接尾斜杠', () => {
  it('目录页补斜杠，文件与外链不动', () => {
    expect(normalizeInternalHref('/cities')).toBe('/cities/');
    expect(normalizeInternalHref('/city/shenzhen?x=1#top')).toBe('/city/shenzhen/?x=1#top');
    expect(normalizeInternalHref('/city/shenzhen/')).toBe('/city/shenzhen/');
    expect(normalizeInternalHref('/sitemap.xml')).toBe('/sitemap.xml');
    expect(normalizeInternalHref('/city-photos/x.webp')).toBe('/city-photos/x.webp');
    expect(normalizeInternalHref('https://example.com/a')).toBe('https://example.com/a');
    expect(normalizeInternalHref('/404')).toBe('/404');
    expect(normalizeInternalHref('/')).toBe('/');
  });
});
