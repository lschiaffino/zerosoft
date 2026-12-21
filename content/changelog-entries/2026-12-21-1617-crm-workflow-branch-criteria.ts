import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1617-crm-workflow-branch-criteria',
  date: '2026-12-21',
  title: {
    en: 'CRM: workflow branches that each look at their own property',
    es: 'CRM: ramas de workflow que miran cada una su propiedad',
    pt: 'CRM: ramos de workflow que olham cada um sua propriedade',
  },
  items: [
    {
      product: 'crm',
      en: 'A workflow branch with several branches has a new type, Several branches (each with its own property), like the AND/OR filter branch in HubSpot. Each branch picks its own property of the record or its contact, company or deal and its own condition: for example, contacts from one city go one way and contacts whose company is in one industry go another. Branches are still checked in order, the record follows the first one that matches or None met, and the actions below keep the branch they ran in when you switch from a branch on one property.',
      es: 'Una rama de workflow con varias ramas tiene un tipo nuevo, Varias ramas (cada una con su propiedad), como la rama de filtro Y/O de HubSpot. Cada rama elige su propia propiedad del registro o de su contacto, empresa o deal y su condición: por ejemplo, los contactos de una ciudad van por un lado y los contactos cuya empresa es de un rubro van por otro. Las ramas se siguen revisando en orden, el registro sigue por la primera que se cumple o por Ninguna se cumplió, y las acciones de abajo mantienen su rama cuando pasás desde una rama sobre una sola propiedad.',
      pt: 'Um ramo de workflow com vários ramos tem um tipo novo, Vários ramos (cada um com sua propriedade), como o ramo de filtro E/OU do HubSpot. Cada ramo escolhe sua própria propriedade do registro ou do seu contato, empresa ou negócio e sua condição: por exemplo, os contatos de uma cidade vão por um caminho e os contatos cuja empresa é de um setor vão por outro. Os ramos continuam sendo verificados em ordem, o registro segue pelo primeiro que é atendido ou por Nenhum foi atendido, e as ações abaixo mantêm seu ramo quando você muda de um ramo sobre uma só propriedade.',
    },
  ],
} satisfies ChangelogEntry;
