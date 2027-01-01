import type { Localized, ParityRow, ParityStatus, ProductParity } from './types';

type L = [en: string, es: string, pt: string];
const loc = ([en, es, pt]: L): Localized => ({ en, es, pt });

function row(
  id: string,
  area: string,
  label: L,
  status: ParityStatus,
  opts: { detail?: L; competitorHas?: boolean; weight?: 1 | 2 } = {},
): ParityRow {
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
 * Send contra DocSend. Fuente: docs/benchmark/send.md (centro de ayuda de
 * Dropbox, leído el 2026-11-02; docsend.com devolvió 403). Lo probado solo con
 * fakes o que pide un servicio externo queda como partial. Los ids son estables.
 */
const parity: ProductParity = {
  competitor: 'DocSend',
  lastReviewed: '2027-01-01',
  areas: [
    { id: 'content', label: loc(['Content', 'Contenido', 'Conteúdo']) },
    { id: 'links', label: loc(['Links', 'Links', 'Links']) },
    { id: 'access', label: loc(['Access and protection', 'Acceso y protección', 'Acesso e proteção']) },
    { id: 'viewer', label: loc(['Viewer', 'Visor', 'Visor']) },
    { id: 'analytics', label: loc(['Analytics', 'Números', 'Números']) },
    { id: 'alerts', label: loc(['Alerts', 'Avisos', 'Avisos']) },
    { id: 'versions', label: loc(['Versions', 'Versiones', 'Versões']) },
    { id: 'spaces', label: loc(['Spaces (data rooms)', 'Espacios (salas de datos)', 'Espaços (salas de dados)']) },
    { id: 'agreements', label: loc(['Agreements and signing', 'Acuerdos y firma', 'Acordos e assinatura']) },
    { id: 'branding', label: loc(['Branding', 'Marca', 'Marca']) },
    { id: 'platform', label: loc(['Team and integrations', 'Equipo e integraciones', 'Equipe e integrações']) },
  ],
  rows: [
    // Contenido
    row('pdf', 'content', ['PDF', 'PDF', 'PDF'], 'partial', {
      weight: 2,
      detail: ['Shown exactly, up to 500 pages like DocSend, but 100 MB per file against their 2 GB', 'Se ve exacto, hasta 500 páginas como DocSend, pero 100 MB por archivo contra sus 2 GB', 'Exibido exatamente, até 500 páginas como o DocSend, mas 100 MB por arquivo contra 2 GB deles'],
    }),
    row('powerpoint', 'content', ['PowerPoint', 'PowerPoint', 'PowerPoint'], 'partial', {
      weight: 2,
      detail: ['.pptx through a built-in renderer: text, images, tables and basic shapes, with a warning. No charts, SmartArt, gradients or animation, and no .ppt', '.pptx con un dibujo propio: texto, imágenes, tablas y formas básicas, con un aviso. Sin gráficos, SmartArt, degradados ni animación, y sin .ppt', '.pptx com um desenho próprio: texto, imagens, tabelas e formas básicas, com um aviso. Sem gráficos, SmartArt, degradês nem animação, e sem .ppt'],
    }),
    row('word', 'content', ['Word', 'Word', 'Word'], 'partial', {
      detail: ['.docx with a simplified layout and a warning, Latin alphabets only. No .doc', '.docx con un diseño simplificado y un aviso, solo alfabetos latinos. Sin .doc', '.docx com layout simplificado e um aviso, só alfabetos latinos. Sem .doc'],
    }),
    row('keynote', 'content', ['Keynote', 'Keynote', 'Keynote'], 'missing'),
    row('excel', 'content', ['Excel and spreadsheets in a viewer', 'Excel y planillas en un visor', 'Excel e planilhas em um visor'], 'missing'),
    row('video', 'content', ['Video', 'Video', 'Vídeo'], 'partial', {
      weight: 2,
      detail: ['MP4, M4V, WebM and MOV up to 1 GB against their 2 GB, played as uploaded with no transcoding', 'MP4, M4V, WebM y MOV hasta 1 GB contra sus 2 GB, se reproduce como se subió, sin transcodificar', 'MP4, M4V, WebM e MOV até 1 GB contra 2 GB deles, reproduzido como enviado, sem transcodificação'],
    }),
    row('audio', 'content', ['Audio', 'Audio', 'Áudio'], 'missing'),
    row('download-only', 'content', ['Download-only files', 'Archivos solo para descargar', 'Arquivos só para download'], 'missing'),
    row('external-url', 'content', ['Share external URLs', 'Compartir URLs externas', 'Compartilhar URLs externas'], 'missing'),
    row('zip', 'content', ['Upload and extract a ZIP', 'Subir y extraer un ZIP', 'Enviar e extrair um ZIP'], 'missing'),
    row('cloud-sources', 'content', ['Upload from Drive, Dropbox and others', 'Subir desde Drive, Dropbox y otros', 'Enviar do Drive, Dropbox e outros'], 'missing'),
    row('password-pdf', 'content', ['PDFs with a password', 'PDF con contraseña', 'PDF com senha'], 'missing', {
      detail: ['Rejected with a message; the link can have its own passcode', 'Se rechazan con un mensaje; el link puede tener su propio código', 'Rejeitados com uma mensagem; o link pode ter seu próprio código'],
    }),
    row('folders', 'content', ['Content folders', 'Carpetas de contenido', 'Pastas de conteúdo'], 'missing'),
    row('in-doc-links', 'content', ['Clickable links inside a document', 'Links clicables dentro de un documento', 'Links clicáveis dentro de um documento'], 'have', {
      detail: ['Links in a PDF, Word or Docs page click through: web and email open in a new tab. Links to another page jump there in PDFs only', 'Los links de un PDF, un Word o una página de Docs se pueden tocar: web y email abren en otra pestaña. Un link a otra página salta ahí solo en un PDF', 'Os links de um PDF, um Word ou uma página do Docs podem ser clicados: web e email abrem em outra aba. Um link para outra página pula para ela só em PDF'],
    }),
    row('in-doc-media', 'content', ['Videos and GIFs inside a document', 'Videos y GIF dentro de un documento', 'Vídeos e GIFs dentro de um documento'], 'missing'),
    row('internal-notes', 'content', ['Internal notes on a document', 'Notas internas en un documento', 'Notas internas em um documento'], 'have', {
      detail: [
        'One note per document, up to 2,000 characters, for whoever in the workspace sees the document. Its first line shows in the list, search finds it, and it never reaches the viewer',
        'Una nota por documento, de hasta 2.000 caracteres, para quien ve el documento en el workspace. Su primera línea aparece en la lista, la búsqueda la encuentra y nunca llega al visor',
        'Uma nota por documento, de até 2.000 caracteres, para quem vê o documento no workspace. A primeira linha aparece na lista, a busca a encontra e ela nunca chega ao visor',
      ],
    }),
    row('in-doc-feedback', 'content', ['Feedback inside a document', 'Comentarios dentro de un documento', 'Comentários dentro de um documento'], 'missing'),
    row('recommendations', 'content', ['Content recommendations', 'Recomendaciones de contenido', 'Recomendações de conteúdo'], 'missing'),
    row('docs-source', 'content', ['Share a Docs page', 'Compartir una página de Docs', 'Compartilhar uma página do Docs'], 'have', {
      competitorHas: false,
      detail: ['A copy as a PDF, with the same permissions as Docs; Latin alphabets only', 'Una copia en PDF, con los permisos de Docs; solo alfabetos latinos', 'Uma cópia em PDF, com as permissões do Docs; só alfabetos latinos'],
    }),

    // Links
    row('many-links', 'links', ['Many links per document, each with a name', 'Muchos links por documento, cada uno con nombre', 'Vários links por documento, cada um com nome'], 'have', { weight: 2 }),
    row('recipient', 'links', ['A link per recipient', 'Un link por destinatario', 'Um link por destinatário'], 'have', {
      detail: ['Optional recipient email, used to spot a forward', 'Email de destinatario opcional, para notar un reenvío', 'Email de destinatário opcional, para notar um encaminhamento'],
    }),
    row('edit-link', 'links', ['Change a link\'s rules later', 'Cambiar las reglas de un link', 'Alterar as regras de um link'], 'have', {
      detail: ['Changing an access rule makes people pass again', 'Cambiar una regla de acceso hace pasar de nuevo a quien ya entró', 'Alterar uma regra de acesso faz quem já entrou passar de novo'],
    }),
    row('disable-link', 'links', ['Disable a link', 'Deshabilitar un link', 'Desabilitar um link'], 'have', {
      weight: 2,
      detail: ['Denies the next request, images and video included. No shared cache', 'Corta el pedido siguiente, imágenes y video incluidos. Sin caché compartido', 'Bloqueia o pedido seguinte, imagens e vídeo incluídos. Sem cache compartilhado'],
    }),
    row('delete-link', 'links', ['Delete a link', 'Borrar un link', 'Excluir um link'], 'have'),
    row('welcome-message', 'links', ['Welcome message', 'Mensaje de bienvenida', 'Mensagem de boas-vindas'], 'have'),
    row('custom-url', 'links', ['Custom link URL', 'URL propia del link', 'URL própria do link'], 'missing', {
      detail: ['Links are random on purpose; DocSend warns custom ones are easier to guess', 'Los links son al azar a propósito; DocSend avisa que los propios se adivinan más fácil', 'Os links são aleatórios de propósito; o DocSend avisa que os próprios são mais fáceis de adivinhar'],
    }),
    row('custom-button', 'links', ['Custom button in the viewer', 'Botón propio en el visor', 'Botão próprio no visor'], 'have', {
      detail: [
        'Text and a web address per link, on documents and spaces. It opens in a new tab, and clicks show in the numbers per document and per visit',
        'Texto y dirección web por link, en documentos y espacios. Abre en otra pestaña, y los clics aparecen en los números por documento y por visita',
        'Texto e endereço web por link, em documentos e espaços. Abre em outra aba, e os cliques aparecem nos números por documento e por visita',
      ],
    }),
    row('embed', 'links', ['Embed a link on a website', 'Incrustar un link en un sitio', 'Incorporar um link em um site'], 'missing', {
      detail: ['The viewer refuses to load inside another site, on purpose for now', 'El visor no carga dentro de otro sitio, a propósito por ahora', 'O visor não carrega dentro de outro site, de propósito por enquanto'],
    }),
    row('contact-card', 'links', ['Contact card and contact the owner', 'Tarjeta de contacto y contactar al dueño', 'Cartão de contato e contatar o dono'], 'have', {
      detail: [
        'Each person turns it on in Send settings: name and photo from the account, title, phone, LinkedIn and email if they choose. Shown on their links after the steps',
        'Cada persona la prende en los ajustes de Send: nombre y foto de la cuenta, cargo, teléfono, LinkedIn y el email si quiere. Sale en sus links después de los pasos',
        'Cada pessoa liga nos ajustes do Send: nome e foto da conta, cargo, telefone, LinkedIn e o email se quiser. Aparece nos seus links depois das etapas',
      ],
    }),
    row('view-as-visitor', 'links', ['See it as a visitor', 'Verlo como visitante', 'Ver como visitante'], 'partial', {
      detail: ['A preview of a document\'s pages, not of a space; to see the gates, open the link in a private window', 'Una vista previa de las páginas de un documento, no de un espacio; para ver los pasos, abrí el link en una ventana privada', 'Uma prévia das páginas de um documento, não de um espaço; para ver as etapas, abra o link em uma janela privada'],
    }),
    row('campaign-links', 'links', ['Campaign links', 'Links de campaña', 'Links de campanha'], 'partial', {
      detail: ['A named link per campaign; no contact variables', 'Un link con nombre por campaña; sin variables de contacto', 'Um link com nome por campanha; sem variáveis de contato'],
    }),
    row('mail-merge', 'links', ['Mail merge links', 'Links para combinación de correspondencia', 'Links para mala direta'], 'missing'),
    row('internal-links', 'links', ['Internal links for the team', 'Links internos para el equipo', 'Links internos para a equipe'], 'missing'),

    // Acceso
    row('require-email', 'access', ['Require an email', 'Pedir un email', 'Pedir um email'], 'have', {
      weight: 2,
      detail: ['Shown as not verified: a typed email is declared, not proven', 'Se muestra sin verificar: un email escrito es declarado, no probado', 'Aparece como não verificado: um email digitado é declarado, não comprovado'],
    }),
    row('verify-email', 'access', ['Verify the email', 'Verificar el email', 'Verificar o email'], 'partial', {
      weight: 2,
      detail: ['6-digit code, 15 minutes, same browser; 5 attempts. Needs an email provider set up, and is checked with captured mail so far', 'Código de 6 dígitos, 15 minutos, mismo navegador; 5 intentos. Pide un proveedor de email configurado, y por ahora se probó con correo capturado', 'Código de 6 dígitos, 15 minutos, mesmo navegador; 5 tentativas. Precisa de um provedor de email configurado, e por enquanto foi testado com correio capturado'],
    }),
    row('passcode', 'access', ['Passcode', 'Código de acceso', 'Código de acesso'], 'have', {
      weight: 2,
      detail: ['Hashed, with a limit per IP (8 tries in 15 minutes) and a cap and a slowdown per link', 'Con hash, con un tope por IP (8 intentos en 15 minutos) y un tope y una demora por link', 'Com hash, com um limite por IP (8 tentativas em 15 minutos) e um limite e uma espera por link'],
    }),
    row('expiry', 'access', ['Expiry date', 'Fecha de vencimiento', 'Data de vencimento'], 'have', { weight: 2 }),
    row('allow-block', 'access', ['Allow or block emails and domains', 'Permitir o bloquear emails y dominios', 'Permitir ou bloquear emails e domínios'], 'have', {
      detail: ['500 entries per link. An allow list needs verification by code, which DocSend only recommends', '500 entradas por link. Una lista de permitidos exige verificación por código, que DocSend solo recomienda', '500 entradas por link. Uma lista de permitidos exige verificação por código, que o DocSend só recomenda'],
    }),
    row('allow-block-csv', 'access', ['Import the list from a CSV', 'Importar la lista de un CSV', 'Importar a lista de um CSV'], 'have', {
      detail: ['Emails and domains from any cell of a file up to 1 MB, added to the list, up to 500', 'Emails y dominios de cualquier celda de un archivo de hasta 1 MB, sumados a la lista, hasta 500', 'Emails e domínios de qualquer célula de um arquivo de até 1 MB, somados à lista, até 500'],
    }),
    row('download-toggle', 'access', ['Allow or block download', 'Permitir o bloquear descarga', 'Permitir ou bloquear download'], 'partial', {
      weight: 2,
      detail: ["Documents reach the browser as page images, not as the file. A streamed video can be saved by someone determined", "Los documentos llegan al navegador como imágenes de las páginas, no como el archivo. Un video transmitido lo puede guardar alguien decidido", "Os documentos chegam ao navegador como imagens das páginas, não como o arquivo. Um vídeo transmitido pode ser salvo por alguém determinado"],
    }),
    row('watermark', 'access', ['Dynamic watermark', 'Watermark dinámico', 'Marca d\'água dinâmica'], 'partial', {
      weight: 2,
      detail: ['Email, date and time, drawn on the server on every page and in downloads. No custom text, IP, position, color or transparency, On video, only the email over the player, and download is turned off', 'Email, fecha y hora, dibujados en el servidor en cada página y en las descargas. Sin texto libre, IP, posición, color ni transparencia, En video, solo el email sobre el reproductor, y la descarga se apaga', 'Email, data e hora, desenhados no servidor em cada página e nos downloads. Sem texto livre, IP, posição, cor nem transparência, Em vídeo, só o email sobre o player, e o download fica desligado'],
    }),
    row('watermark-default', 'access', ['Default watermark for the account', 'Watermark por defecto de la cuenta', 'Marca d\'água padrão da conta'], 'partial', {
      detail: [
        'An admin turns the watermark on for new links in Send settings; whoever creates a link can turn it off. It defaults the switch only: there is no custom text or style to set, which DocSend\'s default includes',
        'Un admin prende el watermark para los links nuevos en los ajustes de Send; quien arma un link lo puede apagar. Define solo el interruptor: no hay texto ni estilo propios para fijar, que el default de DocSend sí trae',
        'Um admin liga a marca d\'água para os links novos nos ajustes do Send; quem cria um link pode desligar. Define só o interruptor: não há texto nem estilo próprios para fixar, que o padrão do DocSend traz',
      ],
    }),
    row('screenshot-protection', 'access', ['Screenshot protection', 'Protección contra capturas', 'Proteção contra prints'], 'missing', {
      detail: ['A web page can\'t stop a screenshot, and we say so where it matters', 'Una página web no puede frenar una captura, y lo decimos donde importa', 'Uma página web não pode impedir um print, e dizemos isso onde importa'],
    }),
    row('atypical-visits', 'access', ['Alert on atypical sources', 'Aviso de fuentes atípicas', 'Aviso de fontes atípicas'], 'missing'),
    row('bot-filter', 'access', ['Bots and previews don\'t count', 'Bots y vistas previas no cuentan', 'Bots e prévias não contam'], 'have', {
      competitorHas: false,
      detail: ['A visit needs a few seconds of reading with a visible tab; known bots and automated browsers are left out', 'Una visita pide unos segundos de lectura con la pestaña visible; quedan afuera los bots conocidos y los navegadores automatizados', 'Uma visita pede alguns segundos de leitura com a aba visível; ficam de fora bots conhecidos e navegadores automatizados'],
    }),

    // Visor
    row('no-account', 'viewer', ['View without an account', 'Ver sin cuenta', 'Ver sem conta'], 'have', { weight: 2 }),
    row('mobile', 'viewer', ['Works on a phone', 'Funciona en el teléfono', 'Funciona no celular'], 'have', { weight: 2 }),
    row('viewer-tools', 'viewer', ['Jump to a page, full screen, zoom', 'Saltar a una página, pantalla completa, zoom', 'Pular para uma página, tela cheia, zoom'], 'have', {
      detail: [
        'Type a page number to jump, previous and next, Home and End, and full screen. Zoom from 50% to 200% on a computer; on a phone, the pinch',
        'Escribir un número de página para saltar, anterior y siguiente, Inicio y Fin, y pantalla completa. Zoom de 50 % a 200 % en la computadora; en el teléfono, con los dedos',
        'Digitar um número de página para pular, anterior e próxima, Home e End, e tela cheia. Zoom de 50% a 200% no computador; no celular, com os dedos',
      ],
    }),
    row('video-player', 'viewer', ['Video player', 'Reproductor de video', 'Player de vídeo'], 'partial', {
      detail: ['The browser\'s, with its speed and keys', 'El del navegador, con su velocidad y su teclado', 'O do navegador, com sua velocidade e teclado'],
    }),
    row('video-rules', 'viewer', ['Block seeking, speed changes, pause in background', 'Bloquear saltos y velocidad, pausar en segundo plano', 'Bloquear saltos e velocidade, pausar em segundo plano'], 'missing'),

    // Números
    row('who-opened', 'analytics', ['Who opened it and when', 'Quién lo abrió y cuándo', 'Quem abriu e quando'], 'have', { weight: 2 }),
    row('time-per-page', 'analytics', ['Time per page per visit', 'Tiempo por página de cada visita', 'Tempo por página de cada visita'], 'have', {
      weight: 2,
      detail: ['From the reader\'s browser. Pauses with a hidden tab and, unlike DocSend, after 2 minutes idle', 'Desde el navegador de quien lee. Frena con la pestaña oculta y, a diferencia de DocSend, tras 2 minutos sin actividad', 'Do navegador de quem lê. Para com a aba oculta e, ao contrário do DocSend, após 2 minutos sem atividade'],
    }),
    row('completion', 'analytics', ['Percentage viewed', 'Porcentaje visto', 'Percentual visto'], 'have', { weight: 2 }),
    row('dropoff', 'analytics', ['Average time per page and drop-off', 'Tiempo promedio por página y abandono', 'Tempo médio por página e abandono'], 'have', { weight: 2 }),
    row('return-visits', 'analytics', ['Return visits', 'Visitas de vuelta', 'Visitas de volta'], 'have'),
    row('device', 'analytics', ['Device, system and browser', 'Dispositivo, sistema y navegador', 'Dispositivo, sistema e navegador'], 'have'),
    row('location', 'analytics', ['Location', 'Ubicación', 'Localização'], 'partial', {
      detail: ['City and country from the IP, approximate, with no map', 'Ciudad y país por IP, aproximados, sin mapa', 'Cidade e país pelo IP, aproximados, sem mapa'],
    }),
    row('per-link', 'analytics', ['Numbers per link', 'Números por link', 'Números por link'], 'have'),
    row('forwarded', 'analytics', ['Forwards through the email gate', 'Reenvíos por el pedido de email', 'Encaminhamentos pelo pedido de email'], 'have', {
      detail: ['Another email on a recipient\'s link is marked as possibly forwarded. It\'s a hint, not proof', 'Otro email en el link de un destinatario se marca como posible reenvío. Es un indicio, no una prueba', 'Outro email no link de um destinatário é marcado como possível encaminhamento. É um indício, não uma prova'],
    }),
    row('video-analytics', 'analytics', ['Video analytics', 'Números de video', 'Números de vídeo'], 'partial', {
      detail: ['Time per stretch of the video and % watched. No engagement score', 'Tiempo por tramo del video y % visto. Sin puntaje de atención', 'Tempo por trecho do vídeo e % visto. Sem pontuação de atenção'],
    }),
    row('csv-export', 'analytics', ['Export visits as CSV', 'Exportar visitas a CSV', 'Exportar visitas em CSV'], 'have', {
      detail: ['Admins only, the latest 500 visits, with the seconds per page and the version of each visit', 'Solo admins, las últimas 500 visitas, con los segundos por página y la versión de cada visita', 'Só admins, as últimas 500 visitas, com os segundos por página e a versão de cada visita'],
    }),
    row('link-clicks', 'analytics', ['Clicks on links inside the document', 'Clics en links del documento', 'Cliques em links do documento'], 'have', {
      detail: ['Per document and per visit, with the page it was on. PowerPoint links are not kept yet', 'Por documento y por visita, con la página donde estaba. Los links de PowerPoint todavía no se guardan', 'Por documento e por visita, com a página onde estava. Os links de PowerPoint ainda não são guardados'],
    }),
    row('visit-map', 'analytics', ['Visit map', 'Mapa de visitas', 'Mapa de visitas'], 'missing'),
    row('contacts-page', 'analytics', ['A page per contact, across documents', 'Una página por contacto, entre documentos', 'Uma página por contato, entre documentos'], 'partial', {
      detail: [
        'Contacts lists the latest 500 emails that opened a document you can see, with search; each has a page with the documents they opened and their latest 100 visits, and a link to the CRM contact when verified. No archiving, editing or signed documents on it yet',
        'Contactos lista los últimos 500 emails que abrieron un documento que podés ver, con búsqueda; cada uno tiene una página con los documentos que abrió y sus últimas 100 visitas, y un link al contacto del CRM si se verificó. Todavía sin archivar, editar ni documentos firmados',
        'Contatos lista cada email que abriu um link, com busca; cada um tem uma página com os documentos que abriu e as últimas 100 visitas, e um link para o contato do CRM quando verificado. Ainda sem arquivar, editar nem documentos assinados',
      ],
    }),
    row('enrichment', 'analytics', ['Enrich contacts with public data', 'Completar contactos con datos públicos', 'Completar contatos com dados públicos'], 'missing'),
    row('accounts', 'analytics', ['Accounts and company visits', 'Cuentas y visitas de empresa', 'Contas e visitas de empresa'], 'missing'),
    row('dashboard', 'analytics', ['Dashboard across all content', 'Tablero de todo el contenido', 'Painel de todo o conteúdo'], 'have', {
      detail: ['An Analytics page across all documents: visits, people, average time, percentage read and downloads against the previous period, per day, top documents, countries, devices and a day-and-hour heatmap, filterable by document', 'Una página de Analítica de todos los documentos: visitas, personas, tiempo promedio, porcentaje leído y descargas contra el período anterior, por día, documentos más vistos, países, dispositivos y un mapa de día y hora, filtrable por documento', 'Uma página de Análises de todos os documentos: visitas, pessoas, tempo médio, percentual lido e downloads contra o período anterior, por dia, documentos mais vistos, países, dispositivos e um mapa de dia e hora, filtrável por documento'],
    }),

    // Avisos
    row('email-alert', 'alerts', ['Email when someone opens it', 'Email cuando alguien lo abre', 'Email quando alguém abre'], 'partial', {
      weight: 2,
      detail: ["Sent when a real visit starts, up to 3 an hour per link and the rest in a digest. Needs an email provider set up, and is checked with captured mail so far", "Sale cuando empieza una visita real, hasta 3 por hora por link y el resto en un resumen. Pide un proveedor de email configurado, y por ahora se probó con correo capturado", "Sai quando começa uma visita real, até 3 por hora por link e o resto em um resumo. Precisa de um provedor de email configurado, e por enquanto foi testado com correio capturado"],
    }),
    row('in-app-alert', 'alerts', ['Live "someone is reading" alert', 'Aviso en vivo de "alguien está leyendo"', 'Aviso ao vivo de "alguém está lendo"'], 'have', {
      detail: ['In the notification bell and on the document page. DocSend\'s are desktop notifications', 'En la campana de avisos y en la página del documento. Los de DocSend son notificaciones de escritorio', 'No sino de avisos e na página do documento. Os do DocSend são notificações de desktop'],
    }),
    row('unauthorized-alert', 'alerts', ['Alert on an unauthorized email', 'Aviso de un email no autorizado', 'Aviso de um email não autorizado'], 'partial', {
      detail: ['In the bell of whoever made the link and in the activity list; no email of its own yet, and no one-click grant', 'En la campana de quien armó el link y en la actividad; todavía sin email propio ni permiso en un clic', 'No sino de quem criou o link e na atividade; ainda sem email próprio nem permissão em um clique'],
    }),
    row('disabled-alert', 'alerts', ['Alert when a disabled link is opened', 'Aviso al abrir un link deshabilitado', 'Aviso ao abrir um link desabilitado'], 'have', {
      detail: [
        'In the bell and by email, for disabled and expired links, once a day per person, with the email if they had entered one. Link previews and bots do not count. It also shows in the document activity',
        'En la campana y por email, para links deshabilitados y vencidos, una vez por día por persona, con el email si lo había escrito. Las vistas previas de links y los bots no cuentan. También aparece en la actividad del documento',
        'No sino e por email, para links desativados e expirados, uma vez por dia por pessoa, com o email se a pessoa o tinha digitado. Prévias de links e bots não contam. Também aparece na atividade do documento',
      ],
    }),
    row('digests', 'alerts', ['Daily and weekly digests', 'Resúmenes diarios y semanales', 'Resumos diários e semanais'], 'missing', {
      detail: ['Only an hourly summary of the alerts past 3 an hour per link', 'Solo un resumen por hora de los avisos que pasan de 3 por hora por link', 'Só um resumo por hora dos avisos que passam de 3 por hora por link'],
    }),
    row('notify-team', 'alerts', ['Notify teammates of a visit', 'Avisar a compañeros de una visita', 'Avisar colegas de uma visita'], 'partial', {
      detail: ['The document owner and the person who made the link (the space owner for a closed link); an unauthorized email alerts only whoever made the link', 'El dueño del documento y quien armó el link (el dueño del espacio para un link cerrado); un email no autorizado avisa solo a quien armó el link', 'O dono do documento e quem criou o link (o dono do espaço para um link fechado); um email não autorizado avisa só quem criou o link'],
    }),

    // Versiones
    row('replace-file', 'versions', ['Replace a file, keep its links', 'Reemplazar un archivo sin tocar los links', 'Substituir um arquivo mantendo os links'], 'have', {
      weight: 2,
      detail: ['Links switch when the new file is ready. The type can change', 'Los links cambian cuando el archivo nuevo está listo. El tipo puede cambiar', 'Os links mudam quando o arquivo novo está pronto. O tipo pode mudar'],
    }),
    row('version-analytics', 'versions', ['Numbers per version', 'Números por versión', 'Números por versão'], 'have', { weight: 2 }),
    row('cloud-refresh', 'versions', ['Refresh from Dropbox or Drive', 'Actualizar desde Dropbox o Drive', 'Atualizar do Dropbox ou Drive'], 'missing'),

    // Espacios
    row('space-create', 'spaces', ['Several documents behind one link', 'Varios documentos detrás de un link', 'Vários documentos atrás de um link'], 'have', { weight: 2 }),
    row('space-analytics', 'spaces', ['Numbers per document and per visitor', 'Números por documento y por persona', 'Números por documento e por pessoa'], 'have', { weight: 2 }),
    row('space-access', 'spaces', ['Access per person', 'Acceso por persona', 'Acesso por pessoa'], 'have', {
      detail: ["By email, with a verified address: anyone not listed stays out, and each person sees only their documents", "Por email, con la dirección verificada: quien no figura queda afuera, y cada persona ve solo sus documentos", "Por email, com o endereço verificado: quem não está na lista fica de fora, e cada pessoa vê só seus documentos"],
    }),
    row('space-csv', 'spaces', ['Export the space\'s visits', 'Exportar las visitas del espacio', 'Exportar as visitas do espaço'], 'partial', {
      detail: [
        'Admins only. The latest 100 visits, with document, link, email, seconds and % viewed. No time per page',
        'Solo admins. Las últimas 100 visitas, con documento, link, email, segundos y % visto. Sin tiempo por página',
        'Só admins. As últimas 100 visitas, com documento, link, email, segundos e % visto. Sem tempo por página',
      ],
    }),
    row('space-folders', 'spaces', ['Folders', 'Carpetas', 'Pastas'], 'partial', {
      detail: ['One level, as a label on each document. 2,000 documents, no per-folder permissions', 'Un nivel, como etiqueta de cada documento. 2.000 documentos, sin permisos por carpeta', 'Um nível, como rótulo de cada documento. 2.000 documentos, sem permissões por pasta'],
    }),
    row('space-customize', 'spaces', ['Title, subtitle and header image', 'Título, subtítulo e imagen de cabecera', 'Título, subtítulo e imagem de cabeçalho'], 'partial', {
      detail: ['Title, description and the workspace brand; no header image', 'Título, descripción y marca del workspace; sin imagen de cabecera', 'Título, descrição e marca do workspace; sem imagem de cabeçalho'],
    }),
    row('space-collaborators', 'spaces', ['Collaborators on a space', 'Colaboradores en un espacio', 'Colaboradores em um espaço'], 'partial', {
      detail: ['Owner and admins; others can\'t be added one by one', 'Dueño y admins; no se pueden sumar personas de a una', 'Dono e admins; não dá para adicionar pessoas uma a uma'],
    }),
    row('space-granular', 'spaces', ['Granular per link: visible, downloadable', 'Permisos por link: visible, descargable', 'Permissões por link: visível, baixável'], 'missing'),
    row('space-groups', 'spaces', ['Visitor groups with email invites', 'Grupos de visitantes con invitación por email', 'Grupos de visitantes com convite por email'], 'missing'),
    row('space-index', 'spaces', ['Numbered index', 'Índice numerado', 'Índice numerado'], 'have', {
      detail: ['Turn on numbering per space: 1, 2, 2.1 on folders and documents, the same for every visitor. The owner and visitors download the index as CSV (number, folder, name, type, pages); a visitor gets only the documents they can open', 'Numeración por espacio: 1, 2, 2.1 en carpetas y documentos, iguales para cada visitante. El dueño y quien visita bajan el índice en CSV (número, carpeta, nombre, tipo, páginas); quien visita recibe solo los documentos que puede abrir', 'Numeração por espaço: 1, 2, 2.1 em pastas e documentos, iguais para cada visitante. O dono e quem visita baixam o índice em CSV (número, pasta, nome, tipo, páginas); quem visita recebe só os documentos que pode abrir'],
    }),
    row('space-audit', 'spaces', ['Audit log', 'Registro de auditoría', 'Registro de auditoria'], 'missing'),
    row('space-qa', 'spaces', ['Questions and answers', 'Preguntas y respuestas', 'Perguntas e respostas'], 'missing'),
    row('space-diligence', 'spaces', ['Diligence tracker', 'Seguimiento de due diligence', 'Acompanhamento de due diligence'], 'missing'),
    row('space-duplicate', 'spaces', ['Duplicate and templates', 'Duplicar y plantillas', 'Duplicar e modelos'], 'have', {
      detail: ['Duplicate a space with its description, documents, order and folders, to use one as a template. Links, the access list and visits start empty', 'Duplicar un espacio con su descripción, documentos, orden y carpetas, para usar uno de plantilla. Los links, la lista de acceso y las visitas arrancan vacíos', 'Duplicar um espaço com sua descrição, documentos, ordem e pastas, para usar um como modelo. Os links, a lista de acesso e as visitas começam vazios'],
    }),
    row('space-notify', 'spaces', ['Notify a space\'s visitors', 'Avisar a los visitantes del espacio', 'Avisar os visitantes do espaço'], 'missing'),
    row('space-tags', 'spaces', ['Tags on spaces', 'Etiquetas en los espacios', 'Etiquetas nos espaços'], 'missing'),
    row('file-requests', 'spaces', ['File requests', 'Pedidos de archivos', 'Pedidos de arquivos'], 'missing'),
    row('ai-organize', 'spaces', ['Organize a space with AI', 'Ordenar un espacio con IA', 'Organizar um espaço com IA'], 'missing'),

    // Acuerdos
    row('nda-gate', 'agreements', ['Signed NDA before viewing', 'NDA firmado antes de ver', 'NDA assinado antes de ver'], 'partial', {
      weight: 2,
      detail: ["Through a Sign template with one signer and a verified email: each person signs a copy. Not per folder", "Con una plantilla de Sign con un firmante y el email verificado: cada persona firma su copia. Sin acuerdo por carpeta", "Com um modelo do Sign com um signatário e o email verificado: cada pessoa assina sua cópia. Sem acordo por pasta"],
    }),
    row('one-click-nda', 'agreements', ['One-click agreement', 'Acuerdo de un clic', 'Acordo de um clique'], 'partial', {
      detail: [
        'Text up to 5,000 characters per link, accepted with "I agree" after the email. The time and the email stay on each visit and in the CSV; changing the text or the email asks again. Typed text, not an uploaded file. No name and no signed copy, which DocSend adds',
        'Texto de hasta 5.000 caracteres por link, aceptado con "Acepto" después del email. La hora y el email quedan en cada visita y en el CSV; cambiar el texto o el email lo vuelve a pedir. Texto escrito, no un archivo subido. Sin nombre ni copia firmada, que DocSend sí suma',
        'Texto de até 5.000 caracteres por link, aceito com "Aceito" depois do email. A hora e o email ficam em cada visita e no CSV; mudar o texto ou o email pede de novo. Texto digitado, não um arquivo enviado. Sem nome nem cópia assinada, que o DocSend inclui',
      ],
    }),
    row('certificate', 'agreements', ['Certificate and audit trail', 'Certificado y auditoría', 'Certificado e auditoria'], 'have', {
      detail: ['Sign\'s certificate of completion', 'El certificado de finalización de Sign', 'O certificado de conclusão do Sign'],
    }),
    row('signable-docs', 'agreements', ['Signable documents', 'Documentos firmables', 'Documentos assináveis'], 'have', {
      detail: ['In the Sign app, with more field types and several signers', 'En la app Sign, con más tipos de campo y varios firmantes', 'No app Sign, com mais tipos de campo e vários signatários'],
    }),
    row('nda-badge', 'agreements', ['See who signed from the visit', 'Ver quién firmó desde la visita', 'Ver quem assinou a partir da visita'], 'partial', {
      detail: [
        'A one-click agreement shows as "Agreed" on the visitor, with the time. An NDA signed in Sign does not show on the visit yet',
        'Un acuerdo de un clic aparece como "Aceptó" en la persona, con la hora. Un NDA firmado en Sign todavía no aparece en la visita',
        'Um acordo de um clique aparece como "Aceitou" na pessoa, com a hora. Um NDA assinado no Sign ainda não aparece na visita',
      ],
    }),

    // Marca
    row('brand-logo-color', 'branding', ['Logo, color and website link', 'Logo, color y link al sitio', 'Logo, cor e link para o site'], 'partial', {
      detail: ['The logo goes by URL, with no upload yet', 'El logo va por URL, todavía sin subida', 'O logo vai por URL, ainda sem upload'],
    }),
    row('brand-per-link', 'branding', ['Turn the brand off per link', 'Apagar la marca por link', 'Desligar a marca por link'], 'have', { competitorHas: false }),
    row('subdomain', 'branding', ['Custom subdomain', 'Subdominio propio', 'Subdomínio próprio'], 'missing'),

    // Plataforma
    row('roles', 'platform', ['Roles', 'Roles', 'Papéis'], 'have', {
      detail: ['Workspace roles and access per app. A member sees theirs and what\'s shared', 'Roles del workspace y acceso por app. Un member ve lo suyo y lo compartido', 'Papéis do workspace e acesso por app. Um member vê o seu e o compartilhado'],
    }),
    row('crm-timeline', 'platform', ['Visits on the CRM contact', 'Visitas en el contacto del CRM', 'Visitas no contato do CRM'], 'have', {
      detail: ["With zerosoft's CRM, when a verified email matches. Typed emails stay in Send. DocSend does it with Salesforce", "Con el CRM de zerosoft, cuando coincide un email verificado. Los emails escritos se quedan en Send. DocSend lo hace con Salesforce", "Com o CRM da zerosoft, quando um email verificado coincide. Emails digitados ficam no Send. O DocSend faz isso com o Salesforce"],
    }),
    row('salesforce', 'platform', ['Salesforce', 'Salesforce', 'Salesforce'], 'missing'),
    row('zapier', 'platform', ['Zapier and IFTTT', 'Zapier e IFTTT', 'Zapier e IFTTT'], 'missing'),
    row('browser-email-addins', 'platform', ['Chrome, Gmail and Outlook add-ins', 'Complementos de Chrome, Gmail y Outlook', 'Complementos de Chrome, Gmail e Outlook'], 'missing'),
    row('mcp', 'platform', ['MCP server', 'Servidor MCP', 'Servidor MCP'], 'partial', {
      detail: [
        'Reads documents, spaces, links, live readers and numbers (CSV too), shares a Docs page, creates or duplicates a space, renames documents, edits their internal note and changes who sees them, and deletes documents, links and spaces. Making or changing a link, editing a space or its access, replacing a file, the brand, the default watermark and the contact card stay on the web',
        'Lee documentos, espacios, links, quién está leyendo y números (también en CSV), comparte una página de Docs, crea o duplica un espacio, renombra documentos, edita su nota interna y cambia quién los ve, y borra documentos, links y espacios. Crear o cambiar un link, editar un espacio o su acceso, reemplazar un archivo, la marca, el watermark por defecto y la tarjeta de contacto quedan en la web',
        'Lê documentos, espaços, links, quem está lendo e números (também em CSV), compartilha uma página do Docs, cria ou duplica um espaço, renomeia documentos, edita a nota interna e muda quem os vê, e apaga documentos, links e espaços. Criar ou mudar um link, editar um espaço ou seu acesso, substituir um arquivo, a marca, a marca d\'água padrão e o cartão de contato ficam na web',
      ],
    }),
    row('subteams', 'platform', ['Sub-teams and folder access', 'Subequipos y acceso por carpeta', 'Subequipes e acesso por pasta'], 'missing'),
    row('transfer', 'platform', ['Transfer someone\'s content', 'Transferir el contenido de alguien', 'Transferir o conteúdo de alguém'], 'partial', {
      detail: [
        'When someone leaves, their links pass to the owner. Documents can\'t be handed to another person',
        'Cuando alguien se va, sus links pasan al owner. Los documentos no se pueden pasar a otra persona',
        'Quando alguém sai, os links passam para o owner. Os documentos não podem ser passados para outra pessoa',
      ],
    }),
    row('self-host', 'platform', ['Run it on your own server', 'Correrlo en tu servidor', 'Rodar no seu servidor'], 'have', { competitorHas: false }),
  ],
};

export default parity;
