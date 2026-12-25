import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-email-signature-formatting',
  date: '2026-12-25',
  title: {
    en: 'CRM: formatting in your email signature',
    es: 'CRM: formato en tu firma de email',
    pt: 'CRM: formatação na sua assinatura de email',
  },
  items: [
    {
      product: 'crm',
      en: 'Your email signature (CRM › Settings › Integrations) now takes bold, italics and links with text, for example a link to your booking page. The composer shows it the way it will go out. A signature you already had stays the same until you edit it.',
      es: 'Tu firma de email (CRM › Ajustes › Integraciones) ahora lleva negrita, cursiva y links con texto, por ejemplo un link a tu página de reservas. El composer la muestra como va a salir. La firma que ya tenías queda igual hasta que la edites.',
      pt: 'Sua assinatura de email (CRM › Ajustes › Integrações) agora aceita negrito, itálico e links com texto, por exemplo um link para sua página de agendamento. O compositor mostra como ela vai sair. A assinatura que você já tinha continua igual até você editar.',
    },
  ],
} satisfies ChangelogEntry;
