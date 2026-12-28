import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0301-crm-contact-prop-columns',
  date: '2026-12-05',
  title: {
    en: 'CRM: address, mobile phone and time zone columns in the contacts table',
    es: 'CRM: columnas de dirección, celular y zona horaria en la tabla de contactos',
    pt: 'CRM: colunas de endereço, celular e fuso horário na tabela de contatos',
  },
  items: [
    {
      product: 'crm',
      en: 'Mobile phone, street address, state or region, postal code, time zone and LinkedIn can now be added as columns of the contacts table from Edit columns. You can edit them in the cell, sort by them (empty values go last), filter from the column header, and they keep the name you gave them in Settings › Data.',
      es: 'El celular, la dirección, la provincia o estado, el código postal, la zona horaria y LinkedIn ahora se pueden sumar como columnas de la tabla de contactos desde Editar columnas. Se editan en la celda, se ordenan (los vacíos al final), se filtran desde el encabezado y llevan el nombre que les diste en Ajustes › Datos.',
      pt: 'O celular, o endereço, o estado ou região, o CEP, o fuso horário e o LinkedIn agora podem ser adicionados como colunas da tabela de contatos em Editar colunas. São editados na célula, ordenados (os vazios por último), filtrados pelo cabeçalho e levam o nome que você deu em Ajustes › Dados.',
    },
  ],
} satisfies ChangelogEntry;
