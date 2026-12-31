import { describe, expect, it } from 'vitest';
import { pasteTakesFiles } from '@/lib/docs-files';

const png = [{ name: 'image.png', type: 'image/png' }];

describe('pasteTakesFiles', () => {
  it('no files: the text path handles it', () => {
    expect(pasteTakesFiles([], '', 'hello')).toBe(false);
    expect(pasteTakesFiles([], '<img src="https://example.com/a.png">', '')).toBe(false);
  });

  it('a screenshot or a Finder file (no HTML) uploads', () => {
    expect(pasteTakesFiles(png, '', '')).toBe(true);
    expect(pasteTakesFiles(png, '', 'image.png')).toBe(true);
  });

  it('"Copy image" in a browser (only an <img> in the HTML) uploads the image', () => {
    expect(pasteTakesFiles(png, `<meta charset='utf-8'><img src="https://example.com/a.png" alt="">`, '')).toBe(true);
    expect(pasteTakesFiles(png, '<html><body><!--StartFragment--><img src="https://example.com/a.png"><!--EndFragment--></body></html>', '')).toBe(true);
    expect(pasteTakesFiles(png, '<p>&nbsp;</p><img src="x">', '  ')).toBe(true);
  });

  it('Word, Excel or a web selection with text keeps the text', () => {
    expect(pasteTakesFiles(png, '<table><tr><td>Price</td><td>10</td></tr></table>', 'Price\t10')).toBe(false);
    expect(pasteTakesFiles(png, '<p class="MsoNormal">Hello</p>', 'Hello')).toBe(false);
    // HTML with text but an empty text/plain: still text.
    expect(pasteTakesFiles(png, '<p>Hello <img src="x"></p>', '')).toBe(false);
    // Text hidden in <style>/<title> does not count.
    expect(pasteTakesFiles(png, '<style>p{color:red}</style><title>Doc</title><img src="x">', '')).toBe(true);
  });
});
