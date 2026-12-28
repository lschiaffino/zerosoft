import type { Localized, ParityRow, ParityStatus, ProductParity } from './types';

type L = [en: string, es: string, pt: string];
const loc = ([en, es, pt]: L): Localized => ({ en, es, pt });

function row(id: string, area: string, label: L, status: ParityStatus, opts: { detail?: L; competitorHas?: boolean; weight?: 1 | 2 } = {}): ParityRow {
  return {
    id,
    area,
    label: loc(label),
    ...(opts.detail ? { detail: loc(opts.detail) } : {}),
    status,
    competitorHas: opts.competitorHas ?? true,
    ...(opts.weight ? { weight: opts.weight } : {}),
  };
}

/**
 * Browser (app de Mac, en desarrollo) contra Chrome. Revisado contra el código de
 * github.com/lschiaffino/zerosoft-browser (README y PERF.md) el 2026-12-27. Los ids son estables.
 */
const parity: ProductParity = {
  competitor: 'Chrome',
  alsoCompared: ['Safari'],
  lastReviewed: '2026-12-27',
  areas: [
    { id: 'browsing', label: loc(['Browsing', 'Navegar', 'Navegar']) },
    { id: 'privacy', label: loc(['Privacy and security', 'Privacidad y seguridad', 'Privacidade e segurança']) },
    { id: 'agent', label: loc(['Agent', 'Agente', 'Agente']) },
    { id: 'more', label: loc(['Extensions, sync and platforms', 'Extensiones, sincronización y plataformas', 'Extensões, sincronização e plataformas']) },
  ],
  rows: [
    // Navegar
    row('tabs', 'browsing', ['Tabs with keyboard shortcuts and reopen closed tab', 'Pestañas con atajos de teclado y reabrir la pestaña cerrada', 'Abas com atalhos de teclado e reabrir a aba fechada'], 'have', {
      weight: 2,
      detail: ['⌘1 to ⌘9, ⌃Tab, and ⌘⇧T brings the last closed tab back with its history', '⌘1 a ⌘9, ⌃Tab, y ⌘⇧T trae la última pestaña cerrada con su historial', '⌘1 a ⌘9, ⌃Tab, e ⌘⇧T traz de volta a última aba fechada com seu histórico'],
    }),
    row('session-restore', 'browsing', ['Windows and tabs come back after quitting', 'Ventanas y pestañas vuelven después de cerrar', 'Janelas e abas voltam depois de fechar'], 'have', {
      detail: ['Also after a crash or a restart. Restored tabs stay asleep until you click them', 'También después de un cierre inesperado o un reinicio. Las pestañas vuelven dormidas hasta que las tocás', 'Também depois de uma falha ou reinício. As abas voltam adormecidas até você clicar nelas'],
    }),
    row('tab-sleeping', 'browsing', ['Sleeping tabs to save memory', 'Pestañas dormidas para ahorrar memoria', 'Abas adormecidas para economizar memória'], 'have', {
      detail: ['After 10 idle minutes or when macOS runs low on memory. A sleeping tab used about 1 MB instead of about 31 MB in our measurements', 'A los 10 minutos sin uso o cuando a macOS le falta memoria. Una pestaña dormida usó cerca de 1 MB en vez de cerca de 31 MB en nuestras mediciones', 'Depois de 10 minutos sem uso ou quando falta memória no macOS. Uma aba adormecida usou cerca de 1 MB em vez de cerca de 31 MB nas nossas medições'],
    }),
    row('history', 'browsing', ['History', 'Historial', 'Histórico'], 'have', {
      detail: ['Kept only on the Mac for 90 days, with Clear History by time range', 'Se guarda solo en la Mac por 90 días, con Borrar historial por período', 'Fica só no Mac por 90 dias, com Limpar histórico por período'],
    }),
    row('address-bar', 'browsing', ['Address bar suggestions', 'Sugerencias en la barra de direcciones', 'Sugestões na barra de endereços'], 'partial', {
      weight: 2,
      detail: ['From your own history, computed on the Mac. No search suggestions while you type, so nothing is sent until you press Return', 'Salen de tu historial y se calculan en la Mac. Sin sugerencias del buscador mientras escribís, así que no se manda nada hasta que apretás Enter', 'Vêm do seu histórico e são calculadas no Mac. Sem sugestões do buscador enquanto você digita, então nada é enviado até apertar Enter'],
    }),
    row('downloads', 'browsing', ['Downloads', 'Descargas', 'Downloads'], 'have', {
      detail: ['The first download from each site asks first. Files are checked by macOS before they open and never open by themselves', 'La primera descarga de cada sitio pregunta antes. macOS revisa los archivos antes de abrirlos y nunca se abren solos', 'O primeiro download de cada site pergunta antes. O macOS verifica os arquivos antes de abrir e eles nunca abrem sozinhos'],
    }),
    row('bookmarks', 'browsing', ['Bookmarks', 'Marcadores', 'Favoritos'], 'missing', { weight: 2 }),
    row('translate', 'browsing', ['Translate pages', 'Traducir páginas', 'Traduzir páginas'], 'missing'),

    // Privacidad y seguridad
    row('https-first', 'privacy', ['HTTPS first, asking before an insecure page', 'HTTPS primero, y pregunta antes de una página insegura', 'HTTPS primeiro, e pergunta antes de uma página insegura'], 'have', { weight: 2 }),
    row('site-security', 'privacy', ['Connection and certificate details in the address bar', 'Conexión y certificado en la barra de direcciones', 'Conexão e certificado na barra de endereços'], 'have'),
    row('safe-browsing', 'privacy', ['Warnings for phishing and malware sites', 'Avisos de sitios de phishing y malware', 'Avisos de sites de phishing e malware'], 'missing', { weight: 2 }),
    row('tracker-blocking', 'privacy', ['Tracker and ad blocking built in', 'Bloqueo de rastreadores y anuncios incluido', 'Bloqueio de rastreadores e anúncios incluído'], 'better', {
      competitorHas: false,
      detail: ['A starter list that runs inside WebKit. Larger lists come later', 'Una lista inicial que corre dentro de WebKit. Las listas grandes vienen después', 'Uma lista inicial que roda dentro do WebKit. As listas grandes vêm depois'],
    }),
    row('no-telemetry', 'privacy', ['No usage data sent to us', 'No nos manda datos de uso', 'Não nos envia dados de uso'], 'better', { competitorHas: false }),

    // Agente
    row('agent', 'agent', ['Built-in AI agent', 'Agente de IA incluido', 'Agente de IA incluído'], 'partial', {
      weight: 2,
      detail: ['In development: it reads the open tab as untrusted data and shows which steps it would run, ask about or block. It does not act on pages yet', 'En desarrollo: lee la pestaña abierta como datos no confiables y muestra qué pasos correría, cuáles preguntaría y cuáles bloquearía. Todavía no actúa sobre las páginas', 'Em desenvolvimento: lê a aba aberta como dados não confiáveis e mostra quais passos rodaria, quais perguntaria e quais bloquearia. Ainda não age nas páginas'],
    }),
    row('agent-hidden-text', 'agent', ['The agent ignores text hidden from you', 'El agente ignora el texto que vos no ves', 'O agente ignora o texto escondido de você'], 'have', {
      competitorHas: false,
      detail: ['0 of 42 hidden-text tricks reached the agent in our test pages', '0 de 42 trucos de texto oculto llegaron al agente en nuestras páginas de prueba', '0 de 42 truques de texto oculto chegaram ao agente nas nossas páginas de teste'],
    }),

    // Extensiones, sincronización y plataformas
    row('extensions', 'more', ['Extensions', 'Extensiones', 'Extensões'], 'missing', { weight: 2 }),
    row('sync', 'more', ['Sync across devices', 'Sincronizar entre dispositivos', 'Sincronizar entre dispositivos'], 'missing', { weight: 2 }),
    row('passwords', 'more', ['Password manager', 'Gestor de contraseñas', 'Gerenciador de senhas'], 'missing', { weight: 2 }),
    row('autofill', 'more', ['Autofill for addresses and cards', 'Autocompletar direcciones y tarjetas', 'Preenchimento automático de endereços e cartões'], 'missing'),
    row('profiles', 'more', ['Separate profiles', 'Perfiles separados', 'Perfis separados'], 'missing'),
    row('platforms', 'more', ['Windows, Linux, iPhone and Android', 'Windows, Linux, iPhone y Android', 'Windows, Linux, iPhone e Android'], 'missing', { weight: 2 }),
  ],
};

export default parity;
