import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-0025-track-linear-project-dependencies',
  date: '2026-12-19',
  title: {
    en: 'Track: the Linear import brings project dependencies',
    es: 'Track: el import de Linear trae las dependencias entre projects',
    pt: 'Track: a importação do Linear traz as dependências entre projects',
  },
  items: [
    {
      product: 'track',
      en: 'Importing a Linear workspace with its API key now brings the dependencies between projects: the project that blocks another in Linear blocks it in Track, with the same date warning on the project page and the same lines on the roadmap. A dependency anchored to a milestone in Linear stays between the whole projects, since Track does not anchor them to milestones yet. The preview counts them, a repeated one or one that would close a loop is skipped, and importing again does not duplicate them.',
      es: 'Importar un workspace de Linear con su API key ahora trae las dependencias entre projects: el project que bloquea a otro en Linear lo bloquea en Track, con el mismo aviso de fechas en la página del project y las mismas líneas en el roadmap. Una dependencia anclada a un milestone en Linear queda entre los projects enteros, porque Track todavía no las ancla a milestones. La vista previa las cuenta, una repetida o una que cerraría un círculo se saltea, y volver a importar no las duplica.',
      pt: 'Importar um workspace do Linear com a API key agora traz as dependências entre projects: o project que bloqueia outro no Linear o bloqueia no Track, com o mesmo aviso de datas na página do project e as mesmas linhas no roadmap. Uma dependência ancorada a um milestone no Linear fica entre os projects inteiros, porque o Track ainda não as ancora a milestones. A prévia as conta, uma repetida ou uma que fecharia um ciclo é ignorada, e importar de novo não as duplica.',
    },
  ],
} satisfies ChangelogEntry;
