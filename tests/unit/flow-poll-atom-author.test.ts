import { describe, expect, it } from 'vitest';
import { parseFeed } from '@/lib/flow-poll';

// En Atom (YouTube, GitHub, Blogger) el autor trae elementos adentro:
// el disparador tiene que dar el nombre, no el XML crudo.
describe('Flow: autor de un feed', () => {
  it('Atom: toma el <name> del <author>', () => {
    const atom =
      '<feed><entry><id>e1</id><title>Release</title>' +
      '<author><name>Ana &amp; Co</name><uri>https://a.test/ana</uri></author></entry></feed>';
    expect(parseFeed(atom)[0].author).toBe('Ana & Co');
    // Decodifica una sola vez.
    const escaped = '<feed><entry><id>e3</id><author><name>a &amp;lt;b&amp;gt;</name></author></entry></feed>';
    expect(parseFeed(escaped)[0].author).toBe('a &lt;b&gt;');
  });

  it('Atom: con CDATA en el nombre', () => {
    const atom = '<feed><entry><id>e2</id><author>\n  <name><![CDATA[Bea]]></name>\n</author></entry></feed>';
    expect(parseFeed(atom)[0].author).toBe('Bea');
  });

  it('RSS: el autor de texto queda igual', () => {
    const rss = '<rss><channel><item><guid>1</guid><author>ana@a.test (Ana)</author></item></channel></rss>';
    expect(parseFeed(rss)[0].author).toBe('ana@a.test (Ana)');
    const dc = '<rss><channel><item><guid>2</guid><dc:creator><![CDATA[Ana]]></dc:creator></item></channel></rss>';
    expect(parseFeed(dc)[0].author).toBe('Ana');
  });
});
