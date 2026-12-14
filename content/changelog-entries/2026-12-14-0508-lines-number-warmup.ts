import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0508-lines-number-warmup',
  date: '2026-12-14',
  title: {
    en: 'Lines: warm-up advice for a newly linked number',
    es: 'Lines: consejo de calentamiento para un número recién vinculado',
    pt: 'Lines: conselho de aquecimento para um número recém-vinculado',
  },
  items: [
    {
      product: 'groups',
      en: 'A number that sends hundreds of messages on its first day can be banned by WhatsApp. For two weeks after you link a line by QR, Settings › Numbers shows how many broadcast messages a day we suggest for it (20 the first days, then 50, then 100), and a new broadcast warns you when it goes to more recipients than that, so you can split it over several days. Nothing is blocked.',
      es: 'Un número que manda cientos de mensajes el primer día puede quedar bloqueado por WhatsApp. Durante dos semanas desde que vinculás una línea por QR, Ajustes › Números muestra cuántos mensajes masivos por día te sugerimos (20 los primeros días, después 50, después 100), y un envío masivo nuevo te avisa si va a más destinatarios, para que lo repartas en varios días. No se frena nada.',
      pt: 'Um número que envia centenas de mensagens no primeiro dia pode ser banido pelo WhatsApp. Durante duas semanas depois que você vincula uma linha por QR, Configurações › Números mostra quantas mensagens em massa por dia sugerimos (20 nos primeiros dias, depois 50, depois 100), e um novo envio em massa avisa quando vai para mais destinatários, para você dividir em vários dias. Nada é bloqueado.',
    },
  ],
} satisfies ChangelogEntry;
