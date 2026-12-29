import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1415-hiring-embed-jobs',
  date: '2026-12-28',
  title: {
    en: 'Hiring: show your open jobs on your own website',
    es: 'Hiring: mostrá tus puestos abiertos en tu propio sitio',
    pt: 'Hiring: mostre suas vagas abertas no seu próprio site',
  },
  items: [
    {
      product: 'hiring',
      en: 'Hiring settings now give you a short code to paste on your website. It lists the published jobs, grouped by department, with a link to each job on your careers page. It uses your site\'s fonts and colors, and updates on its own when you publish or close a job. Add data-group="location" to group by location instead, or data-group="none" for a single list. Confidential jobs never show up.',
      es: 'Los ajustes de Hiring ahora te dan un código corto para pegar en tu sitio. Lista los puestos publicados, agrupados por área, con un link a cada aviso en tu página de empleos. Usa las fuentes y los colores de tu sitio, y se actualiza solo cuando publicás o cerrás un puesto. Agregá data-group="location" para agrupar por ubicación, o data-group="none" para una sola lista. Los puestos confidenciales nunca aparecen.',
      pt: 'Os ajustes do Hiring agora dão um código curto para colar no seu site. Ele lista as vagas publicadas, agrupadas por área, com um link para cada vaga na sua página de vagas. Usa as fontes e as cores do seu site, e se atualiza sozinho quando você publica ou fecha uma vaga. Adicione data-group="location" para agrupar por local, ou data-group="none" para uma lista única. Vagas confidenciais nunca aparecem.',
    },
  ],
} satisfies ChangelogEntry;
