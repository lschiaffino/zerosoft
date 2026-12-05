import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1420-inbox-availability',
  date: '2026-12-05',
  title: {
    en: 'Inbox: insert your availability in an email',
    es: 'Inbox: insertá tu disponibilidad en un correo',
    pt: 'Inbox: insira sua disponibilidade num e-mail',
  },
  items: [
    {
      product: 'inbox',
      en: 'When you reply to an email, the calendar button in the field (or /availability) pastes your free times for the next working days, between 9:00 and 18:00 in your time zone, read from the calendar you connected in Cal. Up to three days with up to three times each. You can edit the text before sending.',
      es: 'Al responder un correo, el botón de calendario del campo (o /disponibilidad) pega tus horarios libres de los próximos días hábiles, entre las 9:00 y las 18:00 de tu zona, leídos del calendario que conectaste en Cal. Hasta tres días con hasta tres horarios cada uno. Podés editar el texto antes de mandarlo.',
      pt: 'Ao responder um e-mail, o botão de agenda do campo (ou /disponibilidade) cola seus horários livres dos próximos dias úteis, entre 9:00 e 18:00 no seu fuso, lidos da agenda que você conectou no Cal. Até três dias com até três horários cada. Você pode editar o texto antes de enviar.',
    },
  ],
} satisfies ChangelogEntry;
