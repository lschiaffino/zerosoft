import { describe, expect, it } from 'vitest';
import { htmlToBlocks } from '@/lib/docs-paste';
import { sanitizeDocsHtml } from '@/lib/docs-sanitize';

/**
 * Pegar desde Word de escritorio: las listas no vienen como <ul>/<li> sino
 * como párrafos con `mso-list` y una viñeta falsa entre `<![if !supportLists]>`
 * (Windows) o `<!--[if !supportLists]-->` (Mac). Antes quedaba el texto
 * "<![if !supportLists]>·" en la página.
 */

const opts = () => {
  let n = 0;
  return { sanitize: sanitizeDocsHtml, newId: () => `n${++n}` };
};
const shape = (html: string) => htmlToBlocks(html, opts()).map((b) => [b.type, b.content, b.indent ?? 0]);

const pad = `<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span>`;
const item = (cls: string, list: string, level: number, marker: string, text: string, ifOpen = '<![if !supportLists]>', ifClose = '<![endif]>') =>
  `<p class=${cls} style='margin-left:${36 * level}.0pt;text-indent:-18.0pt;mso-list:${list} level${level} lfo1'>${ifOpen}<span style='font-family:Symbol'><span style='mso-list:Ignore'>${marker}${pad}</span></span>${ifClose}<span lang=EN-US>${text}</span><o:p></o:p></p>\n`;

describe('pegar listas de Word', () => {
  it('Windows: viñetas anidadas y numeradas, sin texto de condicionales', () => {
    const html =
      `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body lang=EN-US><!--StartFragment-->` +
      item('MsoListParagraphCxSpFirst', 'l0', 1, '·', 'Item <b>one</b>') +
      item('MsoListParagraphCxSpMiddle', 'l0', 2, 'o', 'Sub item') +
      item('MsoListParagraphCxSpLast', 'l0', 3, '§', 'Deep') +
      item('MsoListParagraphCxSpFirst', 'l1', 1, '1.', 'First') +
      item('MsoListParagraphCxSpMiddle', 'l1', 2, 'a)', 'Nested') +
      item('MsoListParagraphCxSpLast', 'l1', 1, '2.', 'Second') +
      `<p class=MsoNormal>Plain text<o:p></o:p></p><!--EndFragment--></body></html>`;
    expect(shape(html)).toEqual([
      ['bulleted_list_item', 'Item <strong>one</strong>', 0],
      ['bulleted_list_item', 'Sub item', 1],
      ['bulleted_list_item', 'Deep', 2],
      ['numbered_list_item', 'First', 0],
      ['numbered_list_item', 'Nested', 1],
      ['numbered_list_item', 'Second', 0],
      ['paragraph', 'Plain text', 0],
    ]);
  });

  it('Mac: los condicionales vienen como comentarios', () => {
    const html =
      item('MsoListParagraphCxSpFirst', 'l0', 1, '•', 'Uno', '<!--[if !supportLists]-->', '<!--[endif]-->') +
      item('MsoListParagraphCxSpLast', 'l0', 1, '•', 'Dos', '<!--[if !supportLists]-->', '<!--[endif]-->');
    expect(shape(html)).toEqual([
      ['bulleted_list_item', 'Uno', 0],
      ['bulleted_list_item', 'Dos', 0],
    ]);
  });

  it('un título numerado de Word conserva su número', () => {
    const html = `<h1 style='margin-left:21.6pt;text-indent:-21.6pt;mso-list:l2 level1 lfo3'><![if !supportLists]><span style='mso-list:Ignore'>1<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>Scope</h1>`;
    expect(shape(html)).toEqual([['heading', '1 Scope', 0]]);
  });

  it('una viñeta sin cerrar no se come los párrafos que siguen', () => {
    const html = `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·&nbsp;Uno</p><p class=MsoNormal>Dos</p>`;
    expect(shape(html).map((b) => b[1])).toContain('Dos');
  });

  it('nunca deja texto de un condicional de Office', () => {
    const html = `<p class=MsoNormal><![if !vml]><img width=10 height=10 src="x.png"><![endif]>Foto<o:p></o:p></p>`;
    expect(shape(html)).toEqual([['paragraph', 'Foto', 0]]);
  });
});
