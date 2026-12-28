import { expect, test, type APIRequestContext } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; indent?: number };

async function content(request: APIRequestContext, id: string): Promise<Block[]> {
  return ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;
}

// Lo que deja Word de escritorio en el portapapeles al copiar una lista: párrafos
// con mso-list y una viñeta falsa entre condicionales de Office, más el texto plano.
const pad = `<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span>`;
const item = (list: string, level: number, marker: string, text: string) =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${36 * level}.0pt;text-indent:-18.0pt;mso-list:${list} level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${marker}${pad}</span></span><![endif]>${text}<o:p></o:p></p>`;
const WORD_HTML =
  `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body lang=EN-US><!--StartFragment-->` +
  item('l0', 1, '·', 'Apples') +
  item('l0', 2, 'o', 'Green') +
  item('l1', 1, '1.', 'Wash') +
  item('l1', 1, '2.', 'Slice') +
  `<!--EndFragment--></body></html>`;
const WORD_TEXT = '·\tApples\no\tGreen\n1.\tWash\n2.\tSlice\n';

test('Docs: pegar una lista copiada de Word arma viñetas y números, sin texto de Office', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Word ${uid()}` } })).json()) as { id: string };
  await request.patch(`/api/docs/pages/${doc.id}`, { data: { content: [{ id: 'a', type: 'paragraph', content: '' }] } });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.locator('.docs-blocks .docs-editable').first().click();
  await page.evaluate(
    ([html, text]) => {
      const dt = new DataTransfer();
      dt.setData('text/html', html);
      dt.setData('text/plain', text);
      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    [WORD_HTML, WORD_TEXT],
  );
  await expect
    .poll(async () => (await content(request, doc.id)).map((b) => [b.type, b.content, b.indent ?? 0]), { timeout: 10_000 })
    .toEqual([
      ['bulleted_list_item', 'Apples', 0],
      ['bulleted_list_item', 'Green', 1],
      ['numbered_list_item', 'Wash', 0],
      ['numbered_list_item', 'Slice', 0],
    ]);
  await expect(page.locator('.docs-blocks')).not.toContainText('supportLists');
});
