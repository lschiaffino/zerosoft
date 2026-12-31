import { linkify } from '@/components/groups/wa/format';

/**
 * Los links de un correo en texto de Inbox (y de la burbuja simple de components/inbox/Conversation.tsx), con la misma
 * regla que los chats de WhatsApp de Lines e Inbox: "<https://x.com/a>" (como mandan muchos correos en texto plano) no
 * se lleva el ">", "(ver https://x.com/a)" deja el ")" afuera pero "…/wiki/Mercurio_(planeta)" lo conserva, las
 * comillas tipográficas, el "…" y un emoji pegado cortan el link, y "logo@2x.png" no es un mail.
 * Los teléfonos quedan como texto, como hasta ahora en estos canales. Puro.
 */
export function textLinks(text: string): Array<{ text: string; href?: string }> {
  const out: Array<{ text: string; href?: string }> = [];
  for (const p of linkify(text)) {
    const prev = out[out.length - 1];
    if (p.href) out.push({ text: p.text, href: p.href });
    else if (prev && !prev.href) prev.text += p.text;
    else out.push({ text: p.text });
  }
  return out;
}
