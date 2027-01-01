import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1730-platform-signup-source',
  date: '2026-12-31',
  title: {
    en: 'zerosoft.ai asks before using an analytics cookie',
    es: 'zerosoft.ai pregunta antes de usar una cookie de analítica',
    pt: 'O zerosoft.ai pergunta antes de usar um cookie de análise',
  },
  items: [
    {
      product: 'platform',
      en: 'The site shows a small notice the first time. If you accept, a cookie of ours notes where you came from (the site and the link), and if you create an account we keep that with it. If you reject, nothing is stored. There are still no advertising cookies or third-party trackers. The privacy policy explains it.',
      es: 'El sitio muestra un aviso chico la primera vez. Si aceptás, una cookie nuestra anota de dónde llegaste (el sitio y el link), y si te creás una cuenta lo guardamos con ella. Si rechazás, no se guarda nada. Sigue sin haber cookies de publicidad ni trackers de terceros. La política de privacidad lo explica.',
      pt: 'O site mostra um aviso pequeno na primeira vez. Se você aceitar, um cookie nosso anota de onde você veio (o site e o link), e se você criar uma conta guardamos isso com ela. Se recusar, nada é guardado. Continua sem cookies de publicidade nem rastreadores de terceiros. A política de privacidade explica.',
    },
  ],
} satisfies ChangelogEntry;
