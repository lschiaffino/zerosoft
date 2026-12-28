/**
 * Un .xlsx chico armado a mano, como lo guarda Excel (textos compartidos, estilos con formatos de fecha, fórmulas
 * con su último resultado, celdas vacías con formato), para los tests del import de Excel del CRM
 * (tests/unit/crm-xlsx.test.ts y tests/e2e/crm-import-xlsx.spec.ts). Solo para tests: datos inventados.
 */

import { zipFiles } from './wa-lottie-fixtures';

export type FixtureCell =
  | string
  | number
  | boolean
  | null
  /** Fecha ('YYYY-MM-DD') o fecha con hora ('YYYY-MM-DDTHH:MM'), guardada como número serial con formato de fecha. */
  | { date: string }
  /** Fórmula con el último resultado que guardó Excel. */
  | { formula: string; value: string | number }
  /** Texto en la celda (inlineStr) en vez de en la tabla compartida. */
  | { inline: string }
  /** Número con formato de moneda. */
  | { money: number }
  /** Celda de error (#N/A). */
  | { error: string };

export interface FixtureSheet {
  name: string;
  rows: FixtureCell[][];
  hidden?: boolean;
  /** Filas vacías con formato al final (Excel las guarda si alguien las formateó). */
  trailingBlankRows?: number;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function colName(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 'YYYY-MM-DD[THH:MM]' → número serial de Excel (sistema 1900, fechas desde marzo de 1900). */
function serial(iso: string): number {
  const [d, t] = iso.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const days = (Date.UTC(y, m - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000;
  if (!t) return days;
  const [hh, mm] = t.split(':').map(Number);
  return days + (hh * 60 + mm) / 1440;
}

/** Arma el .xlsx. Estilos: 0 general, 1 fecha (numFmtId 14), 2 fecha y hora (formato propio), 3 moneda. */
export function buildXlsx(sheets: FixtureSheet[]): Buffer {
  const shared: string[] = [];
  const sharedIdx = new Map<string, number>();
  const sst = (s: string) => {
    let i = sharedIdx.get(s);
    if (i === undefined) {
      i = shared.length;
      shared.push(s);
      sharedIdx.set(s, i);
    }
    return i;
  };

  const sheetXml = sheets.map((sheet) => {
    const rows = sheet.rows.map((cells, ri) => {
      const r = ri + 1;
      const xml = cells
        .map((cell, ci) => {
          const ref = `${colName(ci)}${r}`;
          if (cell === null) return `<c r="${ref}" s="1"/>`;
          if (typeof cell === 'string') return `<c r="${ref}" t="s"><v>${sst(cell)}</v></c>`;
          if (typeof cell === 'number') return `<c r="${ref}"><v>${cell}</v></c>`;
          if (typeof cell === 'boolean') return `<c r="${ref}" t="b"><v>${cell ? 1 : 0}</v></c>`;
          if ('date' in cell) return `<c r="${ref}" s="${cell.date.includes('T') ? 2 : 1}"><v>${serial(cell.date)}</v></c>`;
          if ('formula' in cell) {
            const str = typeof cell.value === 'string';
            return `<c r="${ref}"${str ? ' t="str"' : ''}><f>${esc(cell.formula)}</f><v>${esc(String(cell.value))}</v></c>`;
          }
          if ('inline' in cell) return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(cell.inline)}</t></is></c>`;
          if ('money' in cell) return `<c r="${ref}" s="3"><v>${cell.money}</v></c>`;
          return `<c r="${ref}" t="e"><v>${esc(cell.error)}</v></c>`;
        })
        .join('');
      return `<row r="${r}" spans="1:${Math.max(1, cells.length)}">${xml}</row>`;
    });
    for (let i = 0; i < (sheet.trailingBlankRows ?? 0); i++) {
      const r = sheet.rows.length + i + 1;
      rows.push(`<row r="${r}" s="1" customFormat="1"><c r="A${r}" s="1"/><c r="B${r}" s="1"/></row>`);
    }
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<dimension ref="A1"/><sheetData>${rows.join('')}</sheetData></worksheet>`
    );
  });

  const ns = 'http://schemas.openxmlformats.org';
  const rel = `${ns}/officeDocument/2006/relationships`;
  const files: Array<{ name: string; data: string }> = [
    {
      name: '[Content_Types].xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="${ns}/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${rel}"><workbookPr defaultThemeVersion="166925"/><sheets>` +
        sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('') +
        '</sheets></workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${ns}/package/2006/relationships">` +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/>` +
        `<Relationship Id="rId${sheets.length + 2}" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/>` +
        '</Relationships>',
    },
    {
      name: 'xl/styles.xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="${ns}/spreadsheetml/2006/main">` +
        '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/><numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/></numFmts>' +
        '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
        '</styleSheet>',
    },
    ...sheetXml.map((data, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data })),
  ];
  // Los textos compartidos se conocen después de armar las hojas.
  files.push({
    name: 'xl/sharedStrings.xml',
    data:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="${ns}/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">` +
      shared.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('') +
      '</sst>',
  });
  return zipFiles(files, { deflate: true });
}
