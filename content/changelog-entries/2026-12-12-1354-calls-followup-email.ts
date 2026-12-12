import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1354-calls-followup-email',
  date: '2026-12-12',
  title: {
    en: 'Calls: draft the follow-up email from the call',
    es: 'Calls: el borrador del email de seguimiento sale de la llamada',
    pt: 'Calls: o rascunho do email de acompanhamento sai da chamada',
  },
  items: [
    {
      product: 'calls',
      en: 'A recorded call now has a Follow-up email button. The AI writes a full recap with next steps or a short note, in the language of the call, addressed to the external attendees from the calendar event. If the call has a public link, the draft includes it. Edit it, then open it in your email or copy it. Nothing is sent or saved.',
      es: 'Una llamada grabada ahora tiene el botón Email de seguimiento. La IA escribe un resumen completo con próximos pasos o una nota corta, en el idioma de la llamada, para los invitados de afuera del evento del calendario. Si la llamada tiene link público, el borrador lo suma. Lo editás y lo abrís en tu correo o lo copiás. No se manda ni se guarda nada.',
      pt: 'Uma chamada gravada agora tem o botão Email de acompanhamento. A IA escreve um resumo completo com próximos passos ou uma nota curta, no idioma da chamada, para os convidados de fora do evento da agenda. Se a chamada tem link público, o rascunho o inclui. Você edita e abre no seu email ou copia. Nada é enviado nem salvo.',
    },
  ],
} satisfies ChangelogEntry;
