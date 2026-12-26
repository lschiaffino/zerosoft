import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2308-crew-private-preview',
  date: '2026-12-25',
  title: {
    en: 'Crew: the workspace preview is private',
    es: 'Crew: la vista previa del workspace es privada',
    pt: 'Crew: a pré-visualização do workspace é privada',
  },
  items: [
    {
      product: 'crew',
      en: 'The Preview tab no longer uses a public link. The dev server opens through zerosoft with your session, only for you: anyone else with the address, including people on your team, gets an error. The VM address never reaches the browser, the preview cannot read or set your zerosoft cookies. The dev server no longer needs --host 0.0.0.0.',
      es: 'La pestaña Vista previa ya no usa un link público. El dev server se abre por zerosoft con tu sesión, solo para vos: cualquier otra persona con la dirección, incluida la gente de tu equipo, ve un error. La dirección de la VM nunca llega al navegador, la vista previa no puede leer ni escribir tus cookies de zerosoft. El dev server ya no necesita --host 0.0.0.0.',
      pt: 'A aba Pré-visualização não usa mais um link público. O dev server abre pelo zerosoft com a sua sessão, só para você: qualquer outra pessoa com o endereço, incluindo gente da sua equipe, vê um erro. O endereço da VM nunca chega ao navegador, a pré-visualização não pode ler nem gravar seus cookies do zerosoft. O dev server não precisa mais de --host 0.0.0.0.',
    },
  ],
} satisfies ChangelogEntry;
