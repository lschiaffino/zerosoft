import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0610-link-fractional-page',
  date: '2026-12-27',
  title: {
    en: 'Link: listing links with a decimal page or page size no longer fails',
    es: 'Link: listar links con una página o un tamaño de página con decimales ya no falla',
    pt: 'Link: listar links com uma página ou um tamanho de página com decimais não falha mais',
  },
  items: [
    {
      product: 'link',
      en: 'A page or page size with decimals (page=1.5, pageSize=2.5) in GET /api/v1/links, in the links list or in the list_links MCP tool returned a server error. Now it is rounded down to a whole number and the list loads.',
      es: 'Una página o un tamaño de página con decimales (page=1.5, pageSize=2.5) en GET /api/v1/links, en la lista de links o en la herramienta list_links del MCP daba un error del servidor. Ahora se redondea hacia abajo a un número entero y la lista carga.',
      pt: 'Uma página ou um tamanho de página com decimais (page=1.5, pageSize=2.5) em GET /api/v1/links, na lista de links ou na ferramenta list_links do MCP dava um erro do servidor. Agora é arredondado para baixo até um número inteiro e a lista carrega.',
    },
  ],
} satisfies ChangelogEntry;
