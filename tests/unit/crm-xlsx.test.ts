/**
 * Import de Excel del CRM: el .xlsx sale como la misma tabla de texto que el CSV (hojas visibles, primera fila de
 * encabezados, fechas seriales a ISO sin corrimiento de zona, números cortos, booleanos TRUE/FALSE, fórmulas con
 * su último resultado, vacías y filas en blanco afuera) y los archivos que no se leen dan un error claro
 * (.xls viejo, ZIP bomba, demasiadas filas o columnas). Datos inventados.
 */
import { inflateRawSync } from 'zlib';
import { describe, expect, it } from 'vitest';
import {
  XLSX_MAX_COLS,
  XLSX_MAX_ROWS,
  columnIndex,
  formatDateKind,
  isSpreadsheetFile,
  numberText,
  openXlsx,
  serialToText,
  spreadsheetKind,
  xmlText,
} from '@/lib/crm-xlsx';
import { buildXlsx, type FixtureCell } from '@/lib/crm-xlsx-fixture';
import { zipFiles } from '@/lib/wa-lottie-fixtures';
import { zipEntries } from '@/lib/wa-lottie';

const u8 = (b: Buffer) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

async function sheetRows(buf: Buffer, index = 0) {
  const opened = await openXlsx(u8(buf));
  if (!opened.ok) throw new Error(opened.error);
  return opened.book.read(index);
}

describe('openXlsx: un libro con varias hojas', () => {
  const book = buildXlsx([
    {
      name: 'Contacts',
      rows: [
        ['Email', 'First Name', 'Signed up', 'Last call', 'Deal value', 'Score', 'Active', 'Ratio', 'Full name', 'Status', 'Phone'],
        ['ana@example.test', 'Ana', { date: '2026-03-15' }, { date: '2026-03-15T14:30' }, { money: 1250.5 }, 0.1 + 0.2, true, { formula: 'F2/2', value: 0.15 }, { formula: 'B2&" Uno"', value: 'Ana Uno' }, { error: '#N/A' }, 5491100000000],
        ['bruno@example.test', { inline: 'Bruno & <Co>' }, { date: '1999-12-31' }, null, 7, 42, false, null, null, null, null],
        [null, null, null, null, null, null, null, null, null, null, null],
        ['carla@example.test', 'Carla', { date: '2024-02-29' }, null, null, null, null, null, null, null, null],
      ],
      trailingBlankRows: 30,
    },
    { name: 'Hidden', hidden: true, rows: [['x'], ['y']] },
    { name: 'Deals', rows: [['Deal name', 'Amount'], ['Renewal', 900], ['Upsell', 120]] },
  ]);

  it('lista solo las hojas visibles, en orden', async () => {
    const opened = await openXlsx(u8(book));
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(opened.book.sheets).toEqual(['Contacts', 'Deals']);
  });

  it('primera fila de encabezados, valores convertidos y filas vacías afuera', async () => {
    const res = await sheetRows(book, 0);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const [headers, ana, bruno, carla, ...rest] = res.rows;
    expect(headers[0]).toBe('Email');
    expect(headers).toHaveLength(11);
    // Fecha serial → ISO (sin zona: la misma en cualquier huso), fecha con hora, moneda como número, sin ruido de coma flotante.
    expect(ana).toEqual(['ana@example.test', 'Ana', '2026-03-15', '2026-03-15 14:30', '1250.5', '0.3', 'TRUE', '0.15', 'Ana Uno', '', '5491100000000']);
    expect(bruno.slice(0, 7)).toEqual(['bruno@example.test', 'Bruno & <Co>', '1999-12-31', '', '7', '42', 'FALSE']);
    // La fila en blanco del medio y las 30 del final (solo formato) no están.
    expect(carla.slice(0, 3)).toEqual(['carla@example.test', 'Carla', '2024-02-29']);
    expect(rest).toEqual([]);
    // Todas las filas del mismo ancho, como el CSV.
    expect(res.rows.every((r) => r.length === 11)).toBe(true);
  });

  it('la otra hoja se lee aparte', async () => {
    const res = await sheetRows(book, 1);
    expect(res).toEqual({ ok: true, rows: [['Deal name', 'Amount'], ['Renewal', '900'], ['Upsell', '120']] });
  });

  it('la fecha no se corre con la zona horaria del proceso', async () => {
    const prev = process.env.TZ;
    try {
      for (const tz of ['America/Chicago', 'Asia/Tokyo', 'America/Argentina/Buenos_Aires']) {
        process.env.TZ = tz;
        const res = await sheetRows(book, 0);
        expect(res.ok && res.rows[1][2]).toBe('2026-03-15');
      }
    } finally {
      process.env.TZ = prev;
    }
  });

  it('una hoja con solo encabezados es "vacía"', async () => {
    const res = await sheetRows(buildXlsx([{ name: 'S', rows: [['Email']] }]));
    expect(res).toEqual({ ok: false, error: 'empty' });
  });
});

describe('topes y archivos que no se leen', () => {
  it('más de XLSX_MAX_ROWS filas de datos', async () => {
    const rows: FixtureCell[][] = [['Email']];
    for (let i = 0; i <= XLSX_MAX_ROWS; i++) rows.push([`p${i}@example.test`]);
    expect(await sheetRows(buildXlsx([{ name: 'S', rows }]))).toEqual({ ok: false, error: 'too_many_rows' });
    // Justo en el tope, entra.
    const ok = await sheetRows(buildXlsx([{ name: 'S', rows: rows.slice(0, XLSX_MAX_ROWS + 1) }]));
    expect(ok.ok && ok.rows.length).toBe(XLSX_MAX_ROWS + 1);
  });

  it('datos más allá de la columna XLSX_MAX_COLS', async () => {
    const wide: FixtureCell[] = Array.from({ length: XLSX_MAX_COLS + 1 }, (_, i) => `c${i}`);
    expect(await sheetRows(buildXlsx([{ name: 'S', rows: [wide, wide] }]))).toEqual({ ok: false, error: 'too_many_cols' });
  });

  it('el .xls viejo (o un .xlsx con contraseña) se reconoce y se pide guardarlo como .xlsx', async () => {
    const cfb = new Uint8Array(512);
    cfb.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(spreadsheetKind(cfb)).toBe('cfb');
    expect(await openXlsx(cfb)).toEqual({ ok: false, error: 'legacy' });
  });

  it('un archivo que no es una planilla, o un ZIP sin libro', async () => {
    expect(await openXlsx(new TextEncoder().encode('email,name\na@b.c,A'))).toEqual({ ok: false, error: 'invalid' });
    expect(await openXlsx(u8(zipFiles([{ name: 'hola.txt', data: 'hola' }], { deflate: true })))).toEqual({ ok: false, error: 'invalid' });
  });

  it('una hoja con datos rotos es "no se pudo leer", no "demasiado grande"', async () => {
    const good = buildXlsx([{ name: 'S', rows: [['Email'], ['a@example.test']] }]);
    const sheet = zipEntries(u8(good))!.find((e) => e.name === 'xl/worksheets/sheet1.xml')!;
    // 0xff: un bloque deflate de tipo 3, que no existe.
    good.fill(0xff, sheet.dataStart, sheet.dataStart + sheet.compressedSize);
    const opened = await openXlsx(u8(good));
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(await opened.book.read(0)).toEqual({ ok: false, error: 'invalid' });
  });

  it('ZIP bomba: corta al pasar el tope aunque el ZIP declare un tamaño chico', async () => {
    const huge = '<row>' + 'A'.repeat(70 * 1024 * 1024) + '</row>';
    const good = buildXlsx([{ name: 'S', rows: [['Email'], ['a@example.test']] }]);
    // El mismo libro con la hoja cambiada por 70 MB de relleno (comprime a casi nada).
    const opened = await openXlsx(u8(good));
    expect(opened.ok).toBe(true);
    const bomb = zipFiles(
      zipEntries(u8(good))!.map((e) => ({
        name: e.name,
        data:
          e.name === 'xl/worksheets/sheet1.xml'
            ? huge
            : Buffer.from(inflateRawSync(good.subarray(e.dataStart, e.dataStart + e.compressedSize))),
      })),
      { deflate: true },
    );
    // El tamaño declarado miente (dice 100 bytes).
    const view = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength);
    const entries = zipEntries(u8(bomb))!;
    let p = view.getUint32(bomb.length - 22 + 16, true);
    for (const e of entries) {
      if (e.name === 'xl/worksheets/sheet1.xml') view.setUint32(p + 24, 100, true);
      p += 46 + Buffer.byteLength(e.name);
    }
    const res = await openXlsx(u8(bomb));
    expect(res.ok).toBe(true);
    if (res.ok) expect(await res.book.read(0)).toEqual({ ok: false, error: 'too_big' });
  });
});

describe('piezas', () => {
  it('formatos de número: fecha, fecha con hora, hora o nada', () => {
    expect(formatDateKind('yyyy-mm-dd')).toBe('date');
    expect(formatDateKind('[$-409]d/m/yyyy')).toBe('date');
    expect(formatDateKind('mmmm')).toBe('date');
    expect(formatDateKind('dd/mm/yyyy\\ hh:mm')).toBe('datetime');
    expect(formatDateKind('h:mm AM/PM')).toBe('time');
    expect(formatDateKind('[h]:mm:ss')).toBe('time');
    expect(formatDateKind('mm:ss')).toBe('time');
    expect(formatDateKind('General')).toBeNull();
    expect(formatDateKind('#,##0.00')).toBeNull();
    expect(formatDateKind('0.00E+00')).toBeNull();
    expect(formatDateKind('"$"#,##0.00;[Red]\\-"$"#,##0.00')).toBeNull();
    expect(formatDateKind('#,##0 "days"')).toBeNull();
    expect(formatDateKind('@')).toBeNull();
  });

  it('seriales: 1900 (con el 29/2/1900 de Excel), 1904, horas redondeadas al segundo', () => {
    expect(serialToText(1, 'date')).toBe('1900-01-01');
    expect(serialToText(59, 'date')).toBe('1900-02-28');
    expect(serialToText(61, 'date')).toBe('1900-03-01');
    expect(serialToText(46096, 'date')).toBe('2026-03-15');
    expect(serialToText(46096.6041666, 'datetime')).toBe('2026-03-15 14:30');
    expect(serialToText(46096, 'datetime')).toBe('2026-03-15');
    expect(serialToText(0.5, 'time')).toBe('12:00');
    expect(serialToText(0.50001, 'time')).toBe('12:00:01');
    expect(serialToText(0, 'date', true)).toBe('1904-01-01');
  });

  it('números, columnas, texto de XML y nombres de archivo', () => {
    expect(numberText('0.30000000000000004')).toBe('0.3');
    expect(numberText('4.4000000000000004')).toBe('4.4');
    expect(numberText('1234567890123')).toBe('1234567890123');
    expect(numberText('1E-3')).toBe('0.001');
    expect(columnIndex('A1')).toBe(0);
    expect(columnIndex('AB12')).toBe(27);
    expect(columnIndex('$C$3')).toBe(2);
    expect(xmlText('a &amp; b &lt;c&gt; &#233; &#x41; line_x000D_')).toBe('a & b <c> é A line\r');
    expect(isSpreadsheetFile('Contacts.xlsx')).toBe(true);
    expect(isSpreadsheetFile('old.XLS')).toBe(true);
    expect(isSpreadsheetFile('blob', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(true);
    expect(isSpreadsheetFile('contacts.csv', 'text/csv')).toBe(false);
  });
});
