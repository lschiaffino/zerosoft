import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0617-crm-dashboard-send-now',
  date: '2026-12-16',
  title: {
    en: 'CRM dashboards: send a dashboard by email once, right now',
    es: 'Dashboards del CRM: mandar un dashboard por email una vez, ahora',
    pt: 'Dashboards do CRM: enviar um dashboard por email uma vez, agora',
  },
  items: [
    {
      product: 'crm',
      en: 'Email this dashboard now has Once, now next to daily, weekly and monthly, like the one-time send in HubSpot. Pick the people, add a note if you want and press Send now: each recipient gets the numbers they can see, right away, and nothing stays scheduled. The same rules apply as for scheduled emails: only people who can see the dashboard, and someone who can only view it sends it to themselves.',
      es: 'Enviar por email ahora tiene Una vez, ahora junto a diario, semanal y mensual, como el envío único de HubSpot. Elegís las personas, sumás una nota si querés y tocás Mandar ahora: cada destinatario recibe en el momento los números que puede ver, y no queda nada programado. Valen las mismas reglas que en los envíos programados: solo personas que ven el dashboard, y quien solo lo mira se lo manda a sí.',
      pt: 'Enviar por email agora tem Uma vez, agora junto com diário, semanal e mensal, como o envio único do HubSpot. Escolha as pessoas, adicione uma nota se quiser e toque em Enviar agora: cada destinatário recebe na hora os números que pode ver, e nada fica agendado. Valem as mesmas regras dos envios agendados: só pessoas que veem o dashboard, e quem só o visualiza envia para si.',
    },
  ],
} satisfies ChangelogEntry;
