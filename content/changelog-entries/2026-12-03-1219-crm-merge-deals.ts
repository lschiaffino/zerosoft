import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-03-1219-crm-merge-deals',
  date: '2026-12-03',
  title: {
    en: 'CRM: merge two deals',
    es: 'CRM: fusionar dos deals',
    pt: 'CRM: mesclar dois negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'On a deal, More › Merge deal lets you pick a duplicate and fold it into the one you are on. Contacts, companies, notes, tasks, line items, quotes and files move over, and empty properties are filled from the other deal. The merged deal goes to the recycle bin, where it shows what it was merged into and can be restored for 90 days.',
      es: 'En un deal, Más › Fusionar deal te deja elegir un duplicado y sumarlo al deal en el que estás. Contactos, empresas, notas, tareas, líneas, cotizaciones y archivos pasan al deal que queda, y las propiedades vacías se completan con las del otro. El deal fusionado va a la papelera, donde muestra en cuál se fusionó y se puede restaurar durante 90 días.',
      pt: 'Em um negócio, Mais › Mesclar negócio deixa você escolher um duplicado e juntá-lo ao negócio em que você está. Contatos, empresas, notas, tarefas, itens, cotações e arquivos passam para o negócio que fica, e as propriedades vazias são preenchidas com as do outro. O negócio mesclado vai para a lixeira, onde mostra em qual foi mesclado e pode ser restaurado por 90 dias.',
    },
  ],
} satisfies ChangelogEntry;
