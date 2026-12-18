/**
 * Link para chatear con un número de WhatsApp (el "link corto" y el código QR de WhatsApp Business): wa.me con el
 * número en formato internacional, solo dígitos, y si hace falta un mensaje que ya aparece escrito en el chat. Lo usan
 * Lines (por línea) e Inbox (por número de WhatsApp), components/groups/ChatLinkPanel.tsx.
 */

/** Largo máximo del mensaje escrito de antemano (WhatsApp corta los links muy largos). */
export const CHAT_LINK_TEXT_MAX = 500;

/** Los dígitos del número, o '' si no parece un número de teléfono (sin número todavía, o un id que no es un teléfono). */
export function chatLinkDigits(phone: string | null | undefined): string {
  const raw = String(phone ?? '').trim();
  // "5491100000000@s.whatsapp.net" y parecidos: el número es lo de antes de la arroba.
  const digits = raw.split('@')[0].replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : '';
}

/** https://wa.me/<dígitos>[?text=...], o '' sin número. El texto va recortado y sin espacios en los bordes. */
export function chatLink(phone: string | null | undefined, text = ''): string {
  const digits = chatLinkDigits(phone);
  if (!digits) return '';
  const msg = text.trim().slice(0, CHAT_LINK_TEXT_MAX);
  return msg ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : `https://wa.me/${digits}`;
}

/** Nombre de archivo para descargar el QR: el nombre de la línea sin caracteres raros, o los últimos dígitos. */
export function chatLinkFileName(name: string, phone: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40);
  return `whatsapp-qr-${base || chatLinkDigits(phone).slice(-4) || 'chat'}.png`;
}
