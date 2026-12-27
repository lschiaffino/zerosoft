import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-crm-record-phone-header',
  date: '2026-12-27',
  title: {
    en: 'CRM: on a phone, a record opens with its name',
    es: 'CRM: en el teléfono, la ficha abre con el nombre',
    pt: 'CRM: no celular, o registro abre com o nome',
  },
  items: [
    {
      product: 'crm',
      en: 'On a phone, contact, company, deal and other record pages now show the name and the quick actions first, and then the buttons that used to sit above it (follow, call, playbooks, book a meeting, more). Before, those buttons took up three rows before you could see whose record it was.',
      es: 'En el teléfono, las fichas de contactos, empresas, deals y otros registros ahora muestran primero el nombre y las acciones rápidas, y después los botones que antes iban arriba (seguir, llamar, playbooks, agendar reunión, más). Antes esos botones ocupaban tres filas antes de que se viera de quién era la ficha.',
      pt: 'No celular, as páginas de contatos, empresas, negócios e outros registros agora mostram primeiro o nome e as ações rápidas, e depois os botões que ficavam em cima (seguir, ligar, playbooks, agendar reunião, mais). Antes esses botões ocupavam três linhas antes de dar para ver de quem era o registro.',
    },
  ],
} satisfies ChangelogEntry;
