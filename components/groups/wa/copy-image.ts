/**
 * "Copiar foto" del menú de un mensaje, en Lines (components/groups/ChatThread.tsx) e Inbox
 * (components/inbox/wa/WaConversation.tsx), como la app de escritorio de WhatsApp: pone la foto en el portapapeles
 * para pegarla en otro chat, un mail o un documento. El portapapeles solo acepta PNG en todos los navegadores, así que
 * un JPEG o un WebP se pasa a PNG antes.
 *
 * El ClipboardItem se arma enseguida con la promesa de la imagen (no después de bajarla): Safari solo deja escribir
 * dentro del gesto de la persona.
 */

/** Hay portapapeles de imágenes (Chrome, Edge, Safari, Firefox 127+); sin él la opción no se muestra. */
export function canCopyImage(): boolean {
  return typeof window !== 'undefined' && typeof window.ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
}

/** Una URL que el navegador puede bajar (no "evo:<id>" ni vacía, que todavía no son un archivo). */
export function copyableImageUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^(\/|https?:|blob:|data:image\/)/.test(url);
}

async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no_canvas');
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no_png'))), 'image/png'));
  } finally {
    bitmap.close();
  }
}

/** Copia la foto de `url` al portapapeles como PNG. Se rechaza si no baja o el navegador no deja escribir. */
export async function copyImage(url: string): Promise<void> {
  const png = fetch(url, { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error(`http_${r.status}`);
      return r.blob();
    })
    .then(toPng);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}
