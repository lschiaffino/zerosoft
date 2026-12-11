import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0455-crm-meetings-cmdk-edit',
  date: '2026-12-11',
  title: {
    en: 'CRM Meetings: find them with Cmd+K and edit them',
    es: 'Reuniones del CRM: encontralas con Cmd+K y editalas',
    pt: 'Reuniões do CRM: encontre com Cmd+K e edite',
  },
  items: [
    {
      product: 'crm',
      en: 'Cmd+K now finds meetings by title, including those with no contact, company or deal, and opens them in CRM › Meetings ready to edit. Every meeting has an edit button to change its title, start, duration, outcome and owner; a meeting with no associated record opens the same editor from its title.',
      es: 'Cmd+K ahora encuentra reuniones por título, también las que no tienen contacto, empresa ni deal, y las abre en CRM › Reuniones listas para editar. Cada reunión tiene un botón para editar su título, inicio, duración, resultado y responsable; una reunión sin registro asociado abre la misma edición desde su título.',
      pt: 'O Cmd+K agora encontra reuniões pelo título, também as que não têm contato, empresa nem negócio, e as abre em CRM › Reuniões prontas para editar. Cada reunião tem um botão para editar título, início, duração, resultado e responsável; uma reunião sem registro associado abre a mesma edição pelo título.',
    },
  ],
} satisfies ChangelogEntry;
