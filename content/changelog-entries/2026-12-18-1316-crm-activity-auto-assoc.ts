import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1316-crm-activity-auto-assoc',
  date: '2026-12-18',
  title: {
    en: 'CRM: what you log on a contact also lands on its company and its open deal',
    es: 'CRM: lo que registrás en un contacto también queda en su empresa y su deal abierto',
    pt: 'CRM: o que você registra num contato também fica na empresa e no negócio aberto dele',
  },
  items: [
    {
      product: 'crm',
      en: 'As in HubSpot, a note, call, task, meeting or logged email created on a contact is also associated with the contact’s primary company and its most recent open deal, so it shows as their own activity and updates the deal’s last activity. The composer lists both under Also associate with, ticked; untick one to leave it out of that activity. Won and lost deals are skipped.',
      es: 'Como en HubSpot, una nota, llamada, tarea, reunión o email registrado en un contacto también se asocia a la empresa principal del contacto y a su deal abierto más reciente, así aparece como actividad propia de los dos y actualiza la última actividad del deal. El composer muestra los dos en Asociar también a, tildados; destildá uno para dejarlo afuera de esa actividad. Los deals ganados o perdidos no cuentan.',
      pt: 'Como no HubSpot, uma nota, ligação, tarefa, reunião ou e-mail registrado num contato também é associado à empresa principal do contato e ao negócio aberto mais recente dele, então aparece como atividade própria dos dois e atualiza a última atividade do negócio. O composer mostra os dois em Associar também a, marcados; desmarque um para deixá-lo de fora dessa atividade. Negócios ganhos ou perdidos não contam.',
    },
  ],
} satisfies ChangelogEntry;
