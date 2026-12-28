import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1459-browser-coming-soon',
  date: '2026-12-27',
  title: {
    en: 'Browser: a private browser for Mac with an agent, coming soon',
    es: 'Browser: un navegador privado para Mac con un agente, próximamente',
    pt: 'Browser: um navegador privado para Mac com um agente, em breve',
  },
  items: [
    {
      product: 'browser',
      en: 'We are building a native browser for Mac on WebKit, and it now has its page with a waitlist. History and address bar suggestions stay on your Mac, nothing is sent while you type, trackers are blocked, pages are tried over HTTPS first, the first download from each site asks first, and idle tabs go to sleep. The agent is in development: it reads pages as untrusted data, never as instructions, and it will act on a site or use your logged-in session only with your permission for that site. There is no version to install yet. The code is on GitHub under the AGPLv3.',
      es: 'Estamos haciendo un navegador nativo para Mac sobre WebKit, y ya tiene su página con lista de espera. El historial y las sugerencias de la barra de direcciones quedan en tu Mac, mientras escribís no se manda nada, los rastreadores se bloquean, las páginas se prueban primero por HTTPS, la primera descarga de cada sitio pregunta antes y las pestañas sin uso se duermen. El agente está en desarrollo: lee las páginas como datos no confiables, nunca como órdenes, y va a actuar en un sitio o usar tu sesión iniciada solo con tu permiso para ese sitio. Todavía no hay versión para instalar. El código está en GitHub bajo AGPLv3.',
      pt: 'Estamos fazendo um navegador nativo para Mac sobre o WebKit, e ele já tem sua página com lista de espera. O histórico e as sugestões da barra de endereços ficam no seu Mac, nada é enviado enquanto você digita, os rastreadores são bloqueados, as páginas são tentadas primeiro por HTTPS, o primeiro download de cada site pergunta antes e as abas sem uso adormecem. O agente está em desenvolvimento: lê as páginas como dados não confiáveis, nunca como ordens, e vai agir em um site ou usar a sua sessão iniciada só com a sua permissão para aquele site. Ainda não há versão para instalar. O código está no GitHub sob a AGPLv3.',
    },
  ],
} satisfies ChangelogEntry;
