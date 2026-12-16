import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-1634-crm-data-quality',
  date: '2026-12-16',
  title: {
    en: 'CRM: a data quality page to clean up records',
    es: 'CRM: una página de calidad de datos para limpiar registros',
    pt: 'CRM: uma página de qualidade de dados para limpar registros',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins get CRM › Data quality, opened from Settings › Data, like the data quality tools in HubSpot. It lists formatting issues in contacts and companies (extra spaces, names in all lowercase or all capitals, emails with capitals or without a valid address, domains with http://, www or a path) with the suggested fix: apply it to one record or to every record with that issue, and the change shows in each property history. The page also counts duplicate contacts and companies and links to their merge pages, shows which custom properties nobody fills in, and lists recent imports with rows that did not come in, with their error file.',
      es: 'Los admins tienen CRM › Calidad de datos, que se abre desde Ajustes › Datos, como las herramientas de calidad de datos de HubSpot. Lista los problemas de formato de contactos y empresas (espacios de más, nombres todo en minúsculas o mayúsculas, emails con mayúsculas o sin una dirección válida, dominios con http://, www o una ruta) con la corrección sugerida: se aplica a un registro o a todos los que tienen ese problema, y el cambio queda en el historial de cada propiedad. La página también cuenta los contactos y empresas duplicados y lleva a sus páginas para fusionar, muestra qué propiedades propias no completa nadie y lista los imports recientes con filas que no entraron, con su archivo de errores.',
      pt: 'Os admins têm CRM › Qualidade de dados, que abre em Configurações › Dados, como as ferramentas de qualidade de dados do HubSpot. Ela lista os problemas de formatação de contatos e empresas (espaços a mais, nomes todo em minúsculas ou maiúsculas, emails com maiúsculas ou sem um endereço válido, domínios com http://, www ou um caminho) com a correção sugerida: aplique a um registro ou a todos que têm esse problema, e a mudança fica no histórico de cada propriedade. A página também conta os contatos e empresas duplicados e leva às páginas de mesclagem, mostra quais propriedades próprias ninguém preenche e lista as importações recentes com linhas que não entraram, com o arquivo de erros.',
    },
  ],
} satisfies ChangelogEntry;
