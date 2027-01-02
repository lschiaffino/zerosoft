import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0415-crm-enrich-odd-characters',
  date: '2027-01-02',
  title: {
    en: 'CRM: company enrichment no longer fails on an odd character in the website',
    es: 'CRM: completar los datos de una empresa ya no falla por un carácter raro en su sitio',
    pt: 'CRM: completar os dados de uma empresa não falha mais por um caractere estranho no site',
  },
  items: [
    {
      product: 'crm',
      en: 'If a company\'s website had a broken character code in its title, description or links, filling in the company from its website failed and nothing was saved. Now that character is shown as a replacement sign and the rest of the data (name, description, phone, logo, social links) comes in as usual.',
      es: 'Si el sitio de una empresa tenía un código de carácter roto en el título, la descripción o los links, completar la empresa desde su sitio fallaba y no se guardaba nada. Ahora ese carácter se muestra como un signo de reemplazo y el resto de los datos (nombre, descripción, teléfono, logo, redes) llega como siempre.',
      pt: 'Se o site de uma empresa tinha um código de caractere quebrado no título, na descrição ou nos links, completar a empresa a partir do site falhava e nada era salvo. Agora esse caractere aparece como um sinal de substituição e o resto dos dados (nome, descrição, telefone, logo, redes sociais) chega como sempre.',
    },
  ],
} satisfies ChangelogEntry;
