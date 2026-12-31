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

/** Groups contra Periskope. Fuente: docs/benchmark/groups.md, revisado contra el código de esta rama. */
const parity: ProductParity = {
  competitor: 'Periskope',
  lastReviewed: '2026-12-31',
  areas: [
    { id: 'numbers', label: loc(['Numbers and connection', 'Números y conexión', 'Números e conexão']) },
    { id: 'inbox', label: loc(['Shared inbox', 'Bandeja compartida', 'Caixa compartilhada']) },
    { id: 'groups', label: loc(['Group management', 'Gestión de grupos', 'Gestão de grupos']) },
    { id: 'organize', label: loc(['Labels, properties and contacts', 'Etiquetas, propiedades y contactos', 'Etiquetas, propriedades e contatos']) },
    { id: 'tickets', label: loc(['Tickets and SLA', 'Tickets y SLA', 'Tickets e SLA']) },
    { id: 'broadcasts', label: loc(['Broadcasts and scheduling', 'Envíos masivos y programados', 'Envios em massa e agendados']) },
    { id: 'automation', label: loc(['Automation and AI', 'Automatización y AI', 'Automação e IA']) },
    { id: 'integrations', label: loc(['Integrations and API', 'Integraciones y API', 'Integrações e API']) },
    { id: 'admin', label: loc(['Permissions and privacy', 'Permisos y privacidad', 'Permissões e privacidade']) },
    { id: 'reports', label: loc(['Reports and export', 'Reportes y export', 'Relatórios e exportação']) },
    { id: 'apps', label: loc(['Mobile and desktop', 'Mobile y escritorio', 'Mobile e desktop']) },
  ],
  rows: [
    // Números
    row('line-selector', 'inbox', ['Pick a line or see all lines together', 'Elegir una línea o ver todas juntas', 'Escolher uma linha ou ver todas juntas'], 'have', {
      detail: [
        'A selector in the inbox switches between one line and all lines (a badge shows the line of each chat). The choice is remembered per person',
        'Un selector en la bandeja cambia entre una línea y todas (una etiqueta muestra la línea de cada chat). La elección se recuerda por persona',
        'Um seletor na caixa alterna entre uma linha e todas (uma etiqueta mostra a linha de cada conversa). A escolha é lembrada por pessoa',
      ],
    }),
    row('same-chat-lines', 'inbox', ['The same chat on several lines, listed once', 'El mismo chat en varias líneas, una sola vez', 'A mesma conversa em várias linhas, uma vez só'], 'have', {
      detail: [
        'A group or contact that talks to two or more of your lines is one row with the unread of all of them. Opening it shows the messages of every line in order, without the copies a group sends to each line, and each message says which line it came in on. Reading, archiving, snoozing or closing the row applies to every line. Only the lines a person can see count',
        'Un grupo o contacto que habla con dos o más de tus líneas es una sola fila con los no leídos de todas. Al abrirlo se ven los mensajes de todas las líneas en orden, sin las copias que un grupo manda a cada línea, y cada mensaje dice por qué línea entró. Leer, archivar, posponer o cerrar la fila vale para todas las líneas. Solo cuentan las líneas que la persona puede ver',
        'Um grupo ou contato que fala com duas ou mais das suas linhas é uma linha só na lista, com as não lidas de todas. Ao abrir, aparecem as mensagens de todas as linhas em ordem, sem as cópias que um grupo manda para cada linha, e cada mensagem diz por qual linha chegou. Ler, arquivar, adiar ou fechar vale para todas as linhas. Só contam as linhas que a pessoa pode ver',
      ],
    }),
    row('reply-from', 'inbox', ['Reply from another line', 'Responder desde otra línea', 'Responder de outra linha'], 'have', {
      detail: [
        'A chat that is on several lines shows Reply from in the composer, on the line of the last message by default. Everything you send goes out on the line you pick, and lines that are disconnected or left the group can not be picked. A 1:1 can only be answered from lines that already have that chat',
        'Un chat que está en varias líneas muestra Responder desde en el campo de escribir, por defecto en la línea del último mensaje. Todo lo que mandes sale por la línea elegida, y no se pueden elegir líneas desconectadas o que salieron del grupo. Un 1:1 solo se responde por líneas que ya tienen ese chat',
        'Uma conversa que está em várias linhas mostra Responder de no campo de escrever, por padrão na linha da última mensagem. Tudo o que você manda sai pela linha escolhida, e não dá para escolher linhas desconectadas ou que saíram do grupo. Uma conversa 1:1 só é respondida por linhas que já têm essa conversa',
      ],
    }),
    row('drafts-view', 'inbox', ['Drafts', 'Borradores', 'Rascunhos'], 'have', {
      competitorHas: false,
      detail: [
        'Drafts in the sidebar lists every chat where you wrote something and did not send it in this tab, with the text and the chat. Open puts you in the chat with the text in the field; Discard removes it (with Undo); sending it or clearing the field takes it off the list. Drafts stay in the browser tab, like the draft in each chat',
        'Borradores en la barra lateral lista cada chat donde escribiste algo y no lo mandaste en esta pestaña, con el texto y el chat. Abrir te lleva al chat con el texto en el campo; Descartar lo borra (con Deshacer); mandarlo o vaciar el campo lo saca de la lista. Los borradores quedan en la pestaña del navegador, como el borrador de cada chat',
        'Rascunhos na barra lateral lista cada conversa em que você escreveu algo e não enviou nesta aba, com o texto e a conversa. Abrir leva para a conversa com o texto no campo; Descartar apaga (com Desfazer); enviar ou apagar o campo tira da lista. Os rascunhos ficam na aba do navegador, como o rascunho de cada conversa',
      ],
    }),
    row('sent-view', 'inbox', ['Sent', 'Enviados', 'Enviados'], 'have', {
      competitorHas: false,
      detail: [
        'Sent in the sidebar (and in ⌘K) lists the chats where you wrote from zerosoft, by hand or scheduled, newest message first, with what you sent and Awaiting reply in 1:1 chats until the contact answers. Each person sees their own, only in chats they can see. Bulk sends, the AI and messages sent from the phone are not listed, because they have no author in zerosoft',
        'Enviados en la barra lateral (y en ⌘K) lista los chats donde escribiste desde zerosoft, a mano o programado, del último mensaje al más viejo, con lo que mandaste y Espera respuesta en los chats 1:1 hasta que el contacto contesta. Cada persona ve los suyos, solo en los chats que ve. No aparecen los envíos masivos, la IA ni lo mandado desde el teléfono, porque no tienen autor en zerosoft',
        'Enviados na barra lateral (e no ⌘K) lista as conversas em que você escreveu pelo zerosoft, à mão ou programado, da mensagem mais recente para a mais antiga, com o que você enviou e Aguarda resposta nas conversas 1:1 até o contato responder. Cada pessoa vê as suas, só nas conversas que vê. Envios em massa, a IA e o que foi enviado pelo celular não aparecem, porque não têm autor no zerosoft',
      ],
    }),
    row('line-colors', 'inbox', ['Color per line', 'Color por línea', 'Cor por linha'], 'have', {
      detail: [
        'Each line can have a color, picked in Settings › Numbers from a short palette. The chat list shows a dot in that color on each chat, one per line when a chat is on several lines, and so do the line selector and Reply from',
        'Cada línea puede tener un color, elegido en Ajustes › Números de una paleta corta. La lista de chats muestra un punto de ese color en cada chat, uno por línea cuando el chat está en varias, y también el selector de línea y Responder desde',
        'Cada linha pode ter uma cor, escolhida em Configurações › Números numa paleta curta. A lista de conversas mostra um ponto dessa cor em cada conversa, um por linha quando a conversa está em várias, e também o seletor de linha e Responder de',
      ],
    }),
    row('numbers-table', 'inbox', ['Lines table with status, last message and open chats', 'Tabla de líneas con estado, último mensaje y chats abiertos', 'Tabela de linhas com status, última mensagem e conversas abertas'], 'have', {
      detail: [
        'Settings › Numbers lists every line in one row: name, number, owner, status, the time of its last message (no content) and how many chats it has open, with a header that stays in place while the table scrolls. Search and sort by any column, rename a line in its row, pick the owner there (admins) and open a row for its details, warnings and actions. On a phone each line is a compact row. Admins assign an owner to every line without one in a single step, and a line above the table says which lines you see (personal space, workspace admin or member)',
        'Ajustes › Números lista cada línea en una fila: nombre, número, dueño, estado, la hora de su último mensaje (sin contenido) y cuántos chats tiene abiertos, con la cabecera fija mientras la tabla scrollea. Buscá y ordená por cualquier columna, cambiá el nombre de una línea en su fila, elegí ahí el dueño (admins) y abrí una fila para ver su detalle, avisos y acciones. En el teléfono cada línea es un renglón compacto. Los admins asignan dueño a todas las líneas sin dueño de una vez, y una línea arriba de la tabla dice qué líneas ves (espacio personal, admin o member del workspace)',
        'Configurações › Números lista cada linha em uma fileira: nome, número, dono, status, a hora da última mensagem (sem conteúdo) e quantas conversas estão abertas, com o cabeçalho fixo enquanto a tabela rola. Busque e ordene por qualquer coluna, renomeie uma linha na própria fileira, escolha ali o dono (admins) e abra uma fileira para ver detalhes, avisos e ações. No celular cada linha é uma fileira compacta. Os admins atribuem dono a todas as linhas sem dono de uma vez, e uma linha acima da tabela diz quais linhas você vê (espaço pessoal, admin ou member do workspace)',
      ],
    }),
    row('shared-folders', 'organize', ['Team and personal chat folders', 'Carpetas de chats del equipo y personales', 'Pastas de conversas da equipe e pessoais'], 'have', {
      detail: [
        'Two kinds of folders side by side, each with subfolders and unread counts. Team folders: admins create, rename and delete them, everyone in the workspace sees them, and anyone who can edit a chat can put it in one (one team folder per chat, the same for everyone). Personal folders: each person has their own, which nobody else sees, except people covering a line in their name (see Cover a line). A chat can be in a team folder and in your own folder at once. Counts and lists only include chats on lines you can see. Hold a chat (or a selection) and drop it on any folder, with undo, or use Move to folder. "No folder" at the top of the tree lists the chats that are in none',
        'Dos tipos de carpetas, una al lado de la otra, cada una con subcarpetas y no leídos. Del equipo: las crean, renombran y borran los admins, las ve todo el workspace y cualquiera que puede editar un chat lo pone en una (una carpeta del equipo por chat, la misma para todos). Personales: cada persona tiene las suyas, que nadie más ve, salvo quien cubre una línea a su nombre (ver Cubrir una línea). Un chat puede estar en una del equipo y en una tuya a la vez. Los conteos y las listas solo incluyen chats de líneas que ves. Mantené apretado un chat (o una selección) y soltalo en cualquier carpeta, con deshacer, o usá Mover a carpeta. "Sin carpeta" arriba del árbol lista los chats que no están en ninguna',
        'Dois tipos de pastas, lado a lado, cada uma com subpastas e não lidas. Da equipe: os admins criam, renomeiam e excluem, todo o workspace vê e qualquer pessoa que pode editar uma conversa a coloca numa (uma pasta da equipe por conversa, a mesma para todos). Pessoais: cada pessoa tem as suas, que ninguém mais vê, a não ser quem cobre uma linha no nome dela (ver Cobrir uma linha). Uma conversa pode estar numa pasta da equipe e numa sua ao mesmo tempo. As contagens e listas só incluem conversas de linhas que você vê. Segure uma conversa (ou uma seleção) e solte em qualquer pasta, com desfazer, ou use Mover para pasta. "Sem pasta" no topo da árvore lista as conversas que não estão em nenhuma',
      ],
    }),
    row('cover-line', 'organize', ['Cover a line as its owner organizes it', 'Cubrir una línea como la organiza su dueño', 'Cobrir uma linha como o dono organiza'], 'have', {
      competitorHas: false,
      detail: [
        'When someone covers for the owner of a line (a vacation, a leave), the Filters panel of the inbox offers "View as they organize it": the owner\'s private lists for that line and their personal folders with chats on that line, read-only. From the same panel, "Save to my lists" makes their own copy (lists and folders that belong to them) and change it freely: the owner\'s setup is never written. Only people who can see the line today get this, checked on the server on every request; lists and folders about other lines, notes and the owner\'s Inbox never show. Periskope does not have this',
        'Cuando alguien cubre a quien tiene una línea a su nombre (vacaciones, licencia), el panel de Filtros de la bandeja ofrece "Ver como la organiza": las listas privadas de esa persona para esa línea y sus carpetas personales con chats de esa línea, solo para leer. Desde el mismo panel, "Guardar en mis listas" hace su copia (listas y carpetas que pasan a ser suyas) y cambiarla a gusto: lo de esa persona no se escribe nunca. Solo lo recibe quien ve la línea hoy, y se mira en el servidor en cada pedido; las listas y carpetas de otras líneas, las notas y el Inbox de esa persona no se muestran nunca. Periskope no lo tiene',
        'Quando alguém cobre quem tem uma linha no seu nome (férias, licença), o painel de Filtros da caixa oferece "Ver como organiza": as listas privadas dessa pessoa para essa linha e as pastas pessoais com conversas dessa linha, só para leitura. No mesmo painel, "Salvar nas minhas listas" faz a sua cópia (listas e pastas que passam a ser suas) e mudar à vontade: a organização dessa pessoa nunca é escrita. Só recebe quem vê a linha hoje, e isso é conferido no servidor a cada pedido; as listas e pastas de outras linhas, as notas e o Inbox dessa pessoa nunca aparecem. O Periskope não tem isso',
      ],
    }),
    row('qr-connect', 'numbers', ['Connect a number with a QR code', 'Conectar un número con QR', 'Conectar um número com QR'], 'partial', {
      weight: 2,
      detail: [
        'Scan from the phone on our Evolution API server, or with your own WAHA or Evolution API gateway: the QR refreshes by itself, the status follows the phone and groups come in on connect. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Escanear desde el teléfono en nuestro servidor de Evolution API, o con tu propio gateway WAHA o Evolution API: el QR se actualiza solo, el estado sigue al teléfono y los grupos llegan al conectar. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Escanear pelo celular no nosso servidor de Evolution API, ou com seu próprio gateway WAHA ou Evolution API: o QR se atualiza sozinho, o status acompanha o telefone e os grupos chegam ao conectar. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),
    row('pairing-code', 'numbers', ['Link a number with a code instead of the QR', 'Vincular un número con un código en vez del QR', 'Conectar um número com um código em vez do QR'], 'partial', {
      detail: [
        'Next to the QR, Link with phone number instead: type the number of that phone, get the 8 character code and type it in WhatsApp on the phone, for when the phone is not in front of the screen. On our server, WAHA and Evolution API. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Junto al QR, Vincular con el número de teléfono: se escribe el número de ese teléfono, se pide el código de 8 caracteres y se lo escribe en WhatsApp en el teléfono, para cuando el teléfono no está frente a la pantalla. En nuestro servidor, WAHA y Evolution API. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Junto ao QR, Conectar com número de telefone: escreve-se o número desse celular, pede-se o código de 8 caracteres e digita-se no WhatsApp do celular, para quando o celular não está diante da tela. No nosso servidor, WAHA e Evolution API. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),
    row('multi-number', 'numbers', ['Several numbers in one inbox', 'Varios números en una bandeja', 'Vários números em uma caixa'], 'have', {
      weight: 2,
      detail: ['Up to 50 numbers per workspace, filter by number', 'Hasta 50 números por workspace, filtro por número', 'Até 50 números por workspace, filtro por número'],
    }),
    row('official-api', 'numbers', ['Official WhatsApp Cloud API numbers', 'Números de la API oficial (Cloud API)', 'Números da API oficial (Cloud API)'], 'partial', {
      competitorHas: false,
      detail: [
        'Webhook with signature check, media and templates; Periskope does not accept official API numbers. Tested against a simulated API; not yet tried with real WhatsApp',
        'Webhook con firma verificada, media y plantillas; Periskope no acepta números de la API oficial. Probado contra una API simulada; falta probarlo con WhatsApp real',
        'Webhook com assinatura verificada, mídia e templates; o Periskope não aceita números da API oficial. Testado contra uma API simulada; falta testar com WhatsApp real',
      ],
    }),
    row('number-ops', 'numbers', ['Reconnect, resync groups and remove a number', 'Reconectar, resincronizar grupos y borrar un número', 'Reconectar, ressincronizar grupos e remover um número'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'] }),
    row('history-older', 'numbers', ['Load older messages from the phone, on demand', 'Cargar mensajes anteriores desde el teléfono, a pedido', 'Carregar mensagens anteriores do celular, sob demanda'], 'partial', {
      detail: [
        'A "Load older messages" chip at the top of a chat, once what we have stored runs out. It asks the phone for the 50 messages before the oldest one we have; they come in as history, without duplicates, and what you were reading stays in place. It says when the phone has no more, lets you retry after an error and is disabled with the reason while the line is disconnected. One request per chat at a time and a cap per line per hour. Tested with the fake server; with real WhatsApp it needs the phone online, and after linking a line again it needs our WhatsApp server image with patch 0006',
        'Una ficha "Cargar mensajes anteriores" arriba del chat, cuando lo que tenemos guardado se termina. Le pide al teléfono los 50 mensajes anteriores al más viejo que tenemos; entran como historial, sin repetidos, y lo que estabas leyendo queda en su lugar. Dice cuando el teléfono no tiene más, deja reintentar después de un error y queda deshabilitada con el motivo mientras la línea está desconectada. Un pedido por chat a la vez y un tope por línea por hora. Probado con el servidor falso; con WhatsApp real necesita el teléfono en línea y, después de volver a vincular una línea, la imagen de nuestro servidor de WhatsApp con el parche 0006',
        'Uma ficha "Carregar mensagens anteriores" no topo da conversa, quando o que temos guardado acaba. Pede ao celular as 50 mensagens anteriores à mais antiga que temos; entram como histórico, sem repetidas, e o que você estava lendo fica no lugar. Avisa quando o celular não tem mais, deixa tentar de novo depois de um erro e fica desabilitada com o motivo enquanto a linha está desconectada. Um pedido por conversa por vez e um limite por linha por hora. Testado com o servidor falso; com o WhatsApp real precisa do celular online e, depois de vincular uma linha de novo, da imagem do nosso servidor de WhatsApp com o patch 0006',
      ],
    }),
    row('history-missing', 'numbers', ['Fetch missing messages from the phone', 'Traer mensajes que faltan desde el teléfono', 'Buscar mensagens que faltam no celular'], 'partial', {
      detail: [
        '"Fetch missing messages" in the chat menu asks the phone for the messages before the last one, around the gaps WhatsApp reported and a bit further back (up to three requests of 50). What comes back is stored as history without duplicates, and a strip at the top of the chat says what happened: how many came, that nothing was missing, that the phone did not answer (with retry), that the line is disconnected or at its hourly cap. Tested with the fake server; with real WhatsApp it needs the phone online, and on lines linked again it needs our WhatsApp server image with patch 0006',
        '"Traer mensajes que faltan" en el menú del chat le pide al teléfono los mensajes anteriores al último, alrededor de los huecos que avisó WhatsApp y un poco más atrás (hasta tres pedidos de 50). Lo que vuelve se guarda como historial sin repetidos, y una franja arriba del chat dice qué pasó: cuántos llegaron, que no faltaba nada, que el teléfono no respondió (con reintentar), que la línea está desconectada o llegó a su tope por hora. Probado con el servidor falso; con WhatsApp real necesita el teléfono en línea y, en líneas vinculadas de nuevo, la imagen de nuestro servidor de WhatsApp con el parche 0006',
        '"Buscar mensagens que faltam" no menu da conversa pede ao celular as mensagens anteriores à última, em volta das lacunas que o WhatsApp avisou e um pouco mais para trás (até três pedidos de 50). O que volta é guardado como histórico sem repetidas, e uma faixa no topo da conversa diz o que aconteceu: quantas vieram, que não faltava nada, que o celular não respondeu (com tentar de novo), que a linha está desconectada ou chegou ao limite por hora. Testado com o servidor falso; com o WhatsApp real precisa do celular online e, em linhas vinculadas de novo, da imagem do nosso servidor de WhatsApp com o patch 0006',
      ],
    }),
    row('history-import', 'numbers', ['Import chats and their full history when a number connects', 'Importar chats y todo su historial al conectar un número', 'Importar conversas e todo o histórico ao conectar um número'], 'partial', {
      detail: [
        'Chats, groups, contacts, names, photos, unread counts and every message the WhatsApp server kept (the latest of each chat first, the rest in the background), in resumable batches and without triggering rules or notifications. Names, contact info, group subjects, descriptions, members and photos are refreshed once a day. QR and Evolution only; how far back it goes depends on what the phone sends when linking. Tested against a simulated Evolution with 200 chats; payload shapes checked against a real instance.',
        'Chats, grupos, contactos, nombres, fotos, no leídos y todos los mensajes que guardó el servidor de WhatsApp (primero los últimos de cada chat, el resto en segundo plano), en tandas que se retoman y sin disparar reglas ni avisos. Nombres, info de los contactos, asuntos, descripciones, miembros y fotos de los grupos se repasan una vez por día. Solo por QR y Evolution; hasta dónde llega depende de lo que el teléfono manda al vincular. Probado contra un Evolution simulado con 200 chats; los formatos se verificaron contra una instancia real.',
        'Conversas, grupos, contatos, nomes, fotos, não lidas e todas as mensagens que o servidor do WhatsApp guardou (primeiro as últimas de cada conversa, o resto em segundo plano), em lotes retomáveis e sem disparar regras nem avisos. Nomes, recado dos contatos, assuntos, descrições, membros e fotos dos grupos são atualizados uma vez por dia. Só por QR e Evolution; até onde chega depende do que o celular envia ao vincular. Testado contra um Evolution simulado com 200 conversas; os formatos foram conferidos com uma instância real.',
      ],
      weight: 2,
    }),
    row('self-host', 'numbers', ['Self-hosted, your data on your server', 'Self-host, los datos en tu servidor', 'Self-host, os dados no seu servidor'], 'better', { competitorHas: false }),

    // Bandeja
    row('chats-and-groups', 'inbox', ['1:1 chats and groups in one list', 'Chats 1:1 y grupos en una lista', 'Chats 1:1 e grupos em uma lista'], 'partial', {
      detail: [
        'A group that arrives without its subject asks WhatsApp for it right away, like Inbox, and shows "Group" until it comes; never the raw id. A one to one chat without a saved name shows the number formatted, like Inbox and WhatsApp Web (+54 9 11 5555-0000), in the list, the chat and its details. Below the group name, its members like WhatsApp Web: names first, then numbers, and You last instead of the number of the line, like Inbox; until WhatsApp sends the member list, the people who wrote, and with nobody to name, "click here for group info" as on WhatsApp Web, in both apps. In the list, the last message of a group starts with the whole name of who sent it ("Ana: …"), like WhatsApp Web. A last message without text shows the icon of its kind, like WhatsApp Web and Inbox: photo, video, document (with its name), sticker, location, contact and poll (with its question, also for a poll that arrives from WhatsApp). A contact that WhatsApp sends once under a hidden id and once under its phone is one chat: when both have the same profile photo the two chats are joined, without losing messages, notes, labels or assignments. Someone who wrote in a group and is not in the contacts of the line shows "~" before their profile name, like WhatsApp Web; someone saved shows the saved name, in the chat and in the member list, like Inbox. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Un grupo que llega sin asunto se lo pide a WhatsApp en el momento, como Inbox, y dice "Grupo" hasta que llega; nunca el id crudo. Un chat 1:1 sin nombre guardado muestra el número con formato, como Inbox y WhatsApp Web (+54 9 11 5555-0000), en la lista, el chat y sus detalles. Debajo del nombre del grupo, sus miembros como en WhatsApp Web: primero los nombres, después los números y Vos al final en lugar del número de la línea, como Inbox; hasta que WhatsApp manda la lista de miembros, quienes escribieron, y sin nadie a quien nombrar, "tocá acá para ver la info del grupo" como en WhatsApp Web, en las dos apps. En la lista, el último mensaje de un grupo empieza con el nombre entero de quien lo mandó ("Ana: …"), como WhatsApp Web. Un último mensaje sin texto muestra el ícono de su tipo, como WhatsApp Web e Inbox: foto, video, documento (con su nombre), sticker, ubicación, contacto y encuesta (con su pregunta, también una encuesta que llega de WhatsApp). Un contacto que WhatsApp manda una vez con un id oculto y otra con su teléfono es un solo chat: si los dos tienen la misma foto de perfil, los chats se juntan sin perder mensajes, notas, etiquetas ni asignaciones. Quien escribió en un grupo y no está en los contactos de la línea muestra "~" antes de su nombre de perfil, como WhatsApp Web; a quien está agendado se lo ve con el nombre agendado, en el chat y en la lista de miembros, como Inbox. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Um grupo que chega sem assunto pede ao WhatsApp na hora, como no Inbox, e mostra "Grupo" até chegar; nunca o id cru. Uma conversa 1:1 sem nome salvo mostra o número formatado, como no Inbox e no WhatsApp Web (+54 9 11 5555-0000), na lista, na conversa e nos detalhes. Abaixo do nome do grupo, os membros como no WhatsApp Web: primeiro os nomes, depois os números e Você no final no lugar do número da linha, como no Inbox; até o WhatsApp mandar a lista de membros, quem escreveu, e sem ninguém para nomear, "toque aqui para ver os dados do grupo" como no WhatsApp Web, nos dois apps. Na lista, a última mensagem de um grupo começa com o nome inteiro de quem enviou ("Ana: …"), como no WhatsApp Web. Uma última mensagem sem texto mostra o ícone do tipo, como no WhatsApp Web e no Inbox: foto, vídeo, documento (com o nome), figurinha, localização, contato e enquete (com a pergunta, também uma enquete que chega do WhatsApp). Um contato que o WhatsApp manda uma vez com um id oculto e outra com o telefone é uma conversa só: se os dois têm a mesma foto de perfil, as conversas se juntam sem perder mensagens, notas, etiquetas nem atribuições. Quem escreveu em um grupo e não está nos contatos da linha mostra "~" antes do nome de perfil, como no WhatsApp Web; quem está salvo aparece com o nome salvo, na conversa e na lista de membros, como no Inbox. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
      weight: 2,
    }),
    row('new-chat', 'inbox', ['New chat like WhatsApp Web: search, frequently contacted, all contacts A to Z', 'Chat nuevo como WhatsApp Web: buscador, contactados con frecuencia, todos los contactos de la A a la Z', 'Nova conversa como o WhatsApp Web: pesquisa, contatos frequentes, todos os contatos de A a Z'], 'partial', {
      detail: [
        'New in the sidebar opens it directly; names without accents and numbers in any format; New group goes to the group form; keyboard and phone layout. Tested with the fake provider; not yet tried with real WhatsApp',
        'Nuevo del lateral lo abre directo; nombres sin tildes y números escritos como sea; Grupo nuevo lleva a crear el grupo; teclado y teléfono. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Novo da barra lateral abre direto; nomes sem acento e números em qualquer formato; Novo grupo leva ao formulário de grupo; teclado e celular. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('reply-from-app', 'inbox', ['Reply without the phone, media and replies', 'Responder sin el teléfono, con media y respuestas citadas', 'Responder sem o telefone, com mídia e respostas citadas'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'], weight: 2 }),
    row('offline-queue', 'inbox', ['Write without a connection: messages queue and send on their own', 'Escribir sin conexión: los mensajes quedan en cola y salen solos', 'Escrever sem conexão: as mensagens ficam na fila e saem sozinhas'], 'have', {
      detail: [
        'Chats you opened open without a connection. A text, photo, video, document or voice note sent offline shows in the chat with the clock, survives a reload (files stay saved in this browser until they go out), can be deleted before it goes, and sends in order and once when the connection is back (also with two tabs open); if the server rejects it, it stays as not sent with retry. Tested with the fake provider',
        'Los chats que abriste se abren sin conexión. Un texto, una foto, un video, un documento o una nota de voz mandados sin red aparecen en el chat con el reloj, sobreviven a recargar (los archivos quedan guardados en este navegador hasta que salen), se pueden borrar antes de que salgan y salen en orden y una sola vez al volver la conexión (también con dos pestañas abiertas); si el servidor lo rechaza, queda como no enviado con reintentar. Probado con el proveedor falso',
        'As conversas que você abriu abrem sem conexão. Um texto, uma foto, um vídeo, um documento ou uma nota de voz enviados sem conexão aparecem na conversa com o relógio, sobrevivem a recarregar (os arquivos ficam salvos neste navegador até saírem), podem ser apagados antes de sair e saem em ordem e uma única vez quando a conexão volta (também com duas abas abertas); se o servidor recusar, fica como não enviado com tentar de novo. Testado com o provedor falso',
      ],
    }),
    row('share-availability', 'inbox', ['Share your availability in a message', 'Compartir tu disponibilidad en un mensaje', 'Compartilhar sua disponibilidade numa mensagem'], 'better', {
      competitorHas: false,
      detail: [
        'Share availability in the + menu of a chat or with /availability: the free times of your next working days, from 9:00 to 18:00 without what is busy in the calendars you connected in Cal and your Cal bookings. Pick some, see the text, and Insert puts it in the field with your time zone; nothing is sent on its own. The same in Inbox. Tested with Cal blocks and a simulated Google Calendar',
        'Compartir disponibilidad en el menú + de un chat o con /disponibilidad: los horarios libres de tus próximos días hábiles, de 9 a 18 sin lo ocupado en los calendarios que conectaste en Cal ni tus reservas de Cal. Elegís algunos, mirás el texto e Insertar lo pone en el campo con tu zona horaria; no sale nada solo. Lo mismo en Inbox. Probado con bloqueos de Cal y un Google Calendar simulado',
        'Compartilhar disponibilidade no menu + de uma conversa ou com /disponibilidade: os horários livres dos seus próximos dias úteis, das 9 às 18 sem o que está ocupado nas agendas que você conectou no Cal nem suas reservas do Cal. Você escolhe alguns, vê o texto e Inserir coloca no campo com o seu fuso horário; nada sai sozinho. O mesmo no Inbox. Testado com bloqueios do Cal e um Google Agenda simulado',
      ],
    }),
    row('sign-messages', 'inbox', ['Sign messages with your name', 'Firmar los mensajes con tu nombre', 'Assinar as mensagens com seu nome'], 'have', {
      detail: [
        'Off by default; turn it on in Settings › Appearance › Display (per person, the same in Inbox). What you send on WhatsApp goes out with your name in bold on the first line ("*Ana:*"), so the customer knows who on the team is answering: texts, captions of files and scheduled messages. The name starts as your first name and can be changed there; internal notes, stickers and voice notes are not signed. Undo send gives back the text without the signature',
        'Apagada por defecto; se prende en Ajustes › Apariencia › Visualización (por persona, la misma en Inbox). Lo que mandás por WhatsApp sale con tu nombre en negrita en la primera línea ("*Ana:*"), así el cliente sabe quién del equipo le responde: textos, pies de archivos y mensajes programados. El nombre arranca con tu primer nombre y se cambia ahí; las notas internas, los stickers y las notas de voz no se firman. Deshacer envío devuelve el texto sin la firma',
        'Desligada por padrão; ative em Configurações › Aparência › Visualização (por pessoa, a mesma no Inbox). O que você envia pelo WhatsApp sai com seu nome em negrito na primeira linha ("*Ana:*"), assim o cliente sabe quem da equipe está respondendo: textos, legendas de arquivos e mensagens agendadas. O nome começa com seu primeiro nome e pode ser mudado ali; notas internas, figurinhas e notas de voz não são assinadas. Desfazer envio devolve o texto sem a assinatura',
      ],
    }),
    row('send-close', 'inbox', ['Send and close a chat', 'Enviar y cerrar un chat', 'Enviar e fechar uma conversa'], 'have', {
      detail: [
        'Like Send and archive in Front: Ctrl+Alt+Enter (⌘⌥Enter on a Mac) in the field sends and closes the chat, with Undo in the notice. A chat already closed only sends. In the shortcut list. Tested with the fake provider',
        'Como Enviar y archivar de Front: Ctrl+Alt+Enter (⌘⌥Enter en Mac) en el campo manda y cierra el chat, con Deshacer en el aviso. Un chat ya cerrado solo manda. En la lista de atajos. Probado con el proveedor falso',
        'Como Enviar e arquivar do Front: Ctrl+Alt+Enter (⌘⌥Enter no Mac) no campo envia e fecha a conversa, com Desfazer no aviso. Uma conversa já fechada só envia. Na lista de atalhos. Testado com o provedor falso',
      ],
    }),
    row('undo-send', 'inbox', ['Undo send', 'Deshacer envío', 'Desfazer envio'], 'better', {
      competitorHas: false,
      detail: [
        'Off by default; pick 5, 10, 20 or 30 seconds in Settings › Appearance › Display (per person, the same in Inbox). A text shows in the chat right away and waits; a bar above the field counts down with Undo (the text and its quote go back to the field and nothing reaches WhatsApp), Send now, and Ctrl or ⌘+Z with the field empty. Files, voice notes, stickers and internal notes send right away. Closing the tab while something waits asks first',
        'Apagado por defecto; elegí 5, 10, 20 o 30 segundos en Ajustes › Apariencia › Visualización (por persona, el mismo en Inbox). Un texto aparece en el chat ya y espera; una barra arriba del campo cuenta los segundos con Deshacer (el texto y su cita vuelven al campo y a WhatsApp no llega nada), Enviar ya, y Ctrl o ⌘+Z con el campo vacío. Archivos, notas de voz, stickers y notas internas salen al instante. Cerrar la pestaña con algo esperando pide confirmación',
        'Desligado por padrão; escolha 5, 10, 20 ou 30 segundos em Configurações › Aparência › Exibição (por pessoa, o mesmo no Inbox). Um texto aparece na conversa na hora e espera; uma barra acima do campo conta os segundos com Desfazer (o texto e a citação voltam para o campo e nada chega ao WhatsApp), Enviar agora, e Ctrl ou ⌘+Z com o campo vazio. Arquivos, notas de voz, figurinhas e notas internas saem na hora. Fechar a aba com algo esperando pede confirmação',
      ],
    }),
    row('phone-read-sync', 'inbox', ['Read on the phone, read here', 'Leído en el teléfono, leído acá', 'Lido no celular, lido aqui'], 'partial', {
      detail: [
        'Opening a 1:1 chat on the phone clears its unread count here, live, and "Mark as read" or "Mark as unread" on the phone does the same for chats and groups. Not yet: a group you only read on the phone stays unread here until you open or answer it (WhatsApp does not report it to linked devices through the gateway). Tested against a simulated gateway; not yet tried with a real number.',
        'Abrir un chat 1:1 en el teléfono le saca los no leídos acá, en vivo, y "Marcar como leído" o "Marcar como no leído" en el teléfono hace lo mismo en chats y grupos. Todavía no: un grupo que solo leíste en el teléfono sigue sin leer acá hasta que lo abrís o lo respondés (WhatsApp no lo avisa a los dispositivos vinculados por el gateway). Probado con un gateway simulado; todavía no con un número real.',
        'Abrir uma conversa 1:1 no celular zera as não lidas aqui, ao vivo, e "Marcar como lida" ou "Marcar como não lida" no celular faz o mesmo em conversas e grupos. Ainda não: um grupo que você só leu no celular continua não lido aqui até abrir ou responder (o WhatsApp não avisa os dispositivos vinculados pelo gateway). Testado com um gateway simulado; ainda não com um número real.',
      ],
    }),
    row('reactions', 'inbox', ['Reactions', 'Reacciones', 'Reações'], 'partial', {
      detail: [
        'Any emoji, and a click on the reactions shows who reacted (photo, name, number hidden for people who cannot see numbers) and removes your own; the box and the phone sheet follow the five looks (glass in Liquid, a square window in Retro). When the last thing in a chat is a reaction, the chat list shows it instead of the last message, like WhatsApp ("Ana reacted 👍 to …"), without moving the chat up; removing it or a new message brings back the last message. Same in Inbox. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Cualquier emoji, y un clic en las reacciones muestra quién reaccionó (foto, nombre, número oculto para quien no puede ver números) y saca la propia; el cuadro y la hoja del teléfono siguen los cinco aspectos (vidrio en Líquido, ventana cuadrada en Retro). Cuando lo último del chat es una reacción, la lista la muestra en lugar del último mensaje, como WhatsApp ("Ana reaccionó con 👍 a …"), sin subir el chat; sacarla o un mensaje nuevo vuelven a mostrar el último mensaje. Igual en Inbox. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Qualquer emoji, e um clique nas reações mostra quem reagiu (foto, nome, número oculto para quem não pode ver números) e remove a sua; o quadro e a folha do celular seguem os cinco visuais (vidro no Líquido, janela quadrada no Retrô). Quando a última coisa da conversa é uma reação, a lista a mostra no lugar da última mensagem, como o WhatsApp ("Ana reagiu com 👍 a …"), sem subir a conversa; removê-la ou uma mensagem nova voltam a mostrar a última mensagem. Igual no Inbox. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),
    row('wa-mention-jump', 'inbox', ['Jump to unread mentions in a group (@)', 'Ir a las menciones sin leer de un grupo (@)', 'Ir para as menções não lidas de um grupo (@)'], 'partial', {
      competitorHas: false,
      detail: [
        'Like WhatsApp: when a group has unread messages that mention you (or the line) or reply to one of your messages, an @ above the button to go to the latest message takes you to each one, oldest first, and marks it; the number on it says how many are left. A mention you scroll past, reaching the end of the chat or sending a message clears them. Tested with the fake provider; not yet tried with real WhatsApp',
        'Como WhatsApp: cuando un grupo tiene sin leer mensajes que te mencionan (o a la línea) o responden a uno tuyo, una @ arriba del botón para ir al último mensaje lleva a cada uno, del más viejo al más nuevo, y lo marca; el número dice cuántos quedan. Una mención que pasa por la pantalla, llegar al final del chat o mandar un mensaje las da por leídas. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Como no WhatsApp: quando um grupo tem mensagens não lidas que mencionam você (ou a linha) ou respondem a uma mensagem sua, um @ acima do botão de ir para a última mensagem leva a cada uma, da mais antiga para a mais nova, e a destaca; o número diz quantas faltam. Uma menção que passa pela tela, chegar ao fim da conversa ou enviar uma mensagem as dá por lidas. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('edit-delete-forward', 'inbox', ['Edit, delete, forward and pin messages', 'Editar, borrar, reenviar y fijar mensajes', 'Editar, apagar, encaminhar e fixar mensagens'], 'partial', {
      detail: [
        'The message menu follows the WhatsApp order, with an icon on each option, and a click outside an open menu (message, chat ⋯ or attach) only closes it, as on WhatsApp Web. The menu also has, in groups, has Reply privately (the one on one chat on the same line opens replying, with the group in the quote) and Message plus the name of the sender. Delete is a single option, as on WhatsApp Web: a dialog offers Delete for me and, on your own message while it can still be done, Delete for everyone. After Delete for me the notice has Undo, like WhatsApp, and the message comes back in its place (also for several selected at once in Inbox). Edit (15 min) and delete for everyone on WAHA and Evolution numbers, also when it happens on the phone. Pins go to WhatsApp for 30 days on WAHA and on Evolution once the gateway runs patch 0016 (until then, and on the Cloud API, they stay in Lines), and a pin made on the phone or by someone else in the chat shows in the pinned strip of the open chat too; when a pin expires on WhatsApp it stays in Lines. Forward is native on WAHA and a copy elsewhere, for any message: a voice note goes as a voice note with its length, and what arrived through Evolution is copied too. On Evolution it reaches the other phone with the Forwarded label (Forwarded many times from five), as from the phone, once the gateway runs patch 0013. Select messages from the menu to star, copy, forward or delete several at once. Delete for me hides a message only for you, in the chat and in its search; the rest of the team still sees it. Report on a received message marks it with a flag and in the chat log, and can also block the contact or leave the group; it does not reach WhatsApp, because no line provider exposes reports. The Cloud API cannot edit or delete. Pin asks how long it lasts, as on WhatsApp: 24 hours, 7 days or 30 days, and the pin expires on its own. Tested against a simulated gateway; not yet tried with real WhatsApp. Copy photo in the menu of a photo message puts it on the clipboard, as in the WhatsApp desktop app (not for view once).',
        'El menú del mensaje sigue el orden de WhatsApp, con un ícono en cada opción, y un clic afuera de un menú abierto (el del mensaje, el ⋯ del chat o el de adjuntar) solo lo cierra, como en WhatsApp Web. El menú también tiene, en grupos, tiene Responder en privado (el chat individual en la misma línea se abre respondiendo, con el grupo en la cita) y Enviar mensaje con el nombre de quien escribió. Borrar es una sola opción, como en WhatsApp Web: un diálogo ofrece Borrar para mí y, en un mensaje propio mientras se puede, Borrar para todos. Después de Borrar para mí el aviso trae Deshacer, como WhatsApp, y el mensaje vuelve a su lugar (también varios elegidos a la vez en Inbox). Editar (15 min) y borrar para todos en números WAHA y Evolution, también cuando pasa desde el teléfono. Fijar llega a WhatsApp por 30 días en WAHA y en Evolution una vez que el gateway tiene el parche 0016 (hasta entonces, y en la Cloud API, queda en Lines), y lo que se fija desde el teléfono o lo fija otra persona del chat también aparece en la franja de fijados del chat abierto; cuando un fijado vence en WhatsApp sigue en Lines. Reenviar es nativo en WAHA y una copia en el resto, para cualquier mensaje: una nota de voz sale como nota de voz con su duración, y lo que llegó por Evolution también se copia. En Evolution llega al otro teléfono con la marca de Reenviado (Reenviado muchas veces desde cinco), como desde el teléfono, una vez que el gateway tiene el parche 0013. Seleccionar mensajes desde el menú para destacar, copiar, reenviar o borrar varios a la vez. Borrar para mí oculta un mensaje solo para vos, en el chat y en su búsqueda; el resto del equipo lo sigue viendo. Reportar un mensaje recibido lo marca con una banderita y en el log del chat, y puede también bloquear al contacto o salir del grupo; no llega a WhatsApp, porque ningún proveedor de la línea expone el reporte. La Cloud API no deja editar ni borrar. Fijar pregunta cuánto dura, como en WhatsApp: 24 horas, 7 días o 30 días, y el pin vence solo. Probado contra un gateway simulado; falta probarlo con WhatsApp real. Copiar foto en el menú de un mensaje con foto la pone en el portapapeles, como en la app de escritorio de WhatsApp (no en "ver una vez").',
        'O menu da mensagem segue a ordem do WhatsApp, com um ícone em cada opção, e um clique fora de um menu aberto (o da mensagem, o ⋯ da conversa ou o de anexar) só o fecha, como no WhatsApp Web. O menu também tem, em grupos, tem Responder em particular (a conversa individual na mesma linha abre respondendo, com o grupo na citação) e Enviar mensagem com o nome de quem escreveu. Apagar é uma opção só, como no WhatsApp Web: um diálogo oferece Apagar para mim e, numa mensagem sua enquanto ainda dá, Apagar para todos. Depois de Apagar para mim o aviso traz Desfazer, como no WhatsApp, e a mensagem volta ao seu lugar (também várias selecionadas de uma vez no Inbox). Editar (15 min) e apagar para todos em números WAHA e Evolution, também quando acontece no telefone. Fixar chega ao WhatsApp por 30 dias no WAHA e no Evolution quando o gateway tiver o patch 0016 (até lá, e na Cloud API, fica no Lines), e o que se fixa pelo celular ou outra pessoa da conversa fixa também aparece na faixa de fixadas da conversa aberta; quando uma fixação vence no WhatsApp ela continua no Lines. Encaminhar é nativo no WAHA e uma cópia nos outros, para qualquer mensagem: uma nota de voz sai como nota de voz com sua duração, e o que chegou pelo Evolution também é copiado. No Evolution chega ao outro telefone com a marca de Encaminhada (Encaminhada com frequência a partir de cinco), como pelo celular, quando o gateway tiver o patch 0013. Selecionar mensagens pelo menu para favoritar, copiar, encaminhar ou apagar várias de uma vez. Apagar para mim esconde uma mensagem só para você, na conversa e na pesquisa dela; o resto da equipe continua vendo. Denunciar uma mensagem recebida marca ela com uma bandeirinha e no log da conversa, e também pode bloquear o contato ou sair do grupo; não chega ao WhatsApp, porque nenhum provedor da linha expõe a denúncia. A Cloud API não deixa editar nem apagar. Fixar pergunta quanto tempo dura, como no WhatsApp: 24 horas, 7 dias ou 30 dias, e a mensagem deixa de estar fixada sozinha. Testado contra um gateway simulado; falta testar com WhatsApp real. Copiar foto no menu de uma mensagem com foto a coloca na área de transferência, como no app de desktop do WhatsApp (não na visualização única).',
      ],
    }),
    row('assignment', 'inbox', ['Assign chats', 'Asignar chats', 'Atribuir chats'], 'have', {
      weight: 2,
      detail: [
        'To a person and a team, Mine, Unassigned and team filters, history in the thread and in the chat details (who, to whom, when and why, also by API) and a notification to the assignee',
        'A una persona y a un equipo, filtros Míos, Sin asignar y por equipo, historial en el hilo y en los detalles del chat (quién, a quién, cuándo y por qué, también por API) y aviso a quien lo recibe',
        'A uma pessoa e a uma equipe, filtros Minhas, Sem atribuição e por equipe, histórico no fio e nos detalhes do chat (quem, para quem, quando e por quê, também por API) e aviso para quem recebe',
      ],
    }),
    row('private-notes', 'inbox', ['Internal notes', 'Notas internas', 'Notas internas'], 'have', {
      detail: [
        '@mentions with autocomplete and a notification, edit and delete, marked as internal in the thread',
        '@menciones con autocompletado y aviso, editar y borrar, marcadas como internas en el hilo',
        '@menções com autocompletar e aviso, editar e apagar, marcadas como internas no fio',
      ],
    }),
    row('collision-detection', 'inbox', ['See who else has a chat open and who is replying', 'Ver quién más tiene un chat abierto y quién está respondiendo', 'Ver quem mais está com uma conversa aberta e quem está respondendo'], 'have', {
      detail: [
        'Like Front and Missive: above the composer, who else on the team has the chat open, and a warning when one of them is writing a reply. An internal note counts as viewing, and the same chat on another line counts as the same chat',
        'Como Front y Missive: arriba del campo, quién más del equipo tiene el chat abierto, y un aviso cuando alguien está escribiendo una respuesta. Una nota interna cuenta como mirar, y el mismo chat en otra línea cuenta como el mismo chat',
        'Como Front e Missive: acima do campo, quem mais da equipe está com a conversa aberta, e um aviso quando alguém está escrevendo uma resposta. Uma nota interna conta como ver, e a mesma conversa em outra linha conta como a mesma conversa',
      ],
    }),
    row('whatsapp-look', 'inbox', ['Looks and works like WhatsApp Web (bubbles, ticks, media, voice notes, drag and drop)', 'Se ve y se usa como WhatsApp Web (burbujas, tildes, media, notas de voz, arrastrar y soltar)', 'Parece e funciona como o WhatsApp Web (balões, tiques, mídia, mensagens de voz, arrastar e soltar)'], 'have', {
      detail: [
        'WhatsApp events show as a card (name, when, where, call link, description; struck through if canceled) with Add to calendar (.ics), and the chat list shows them with the calendar icon; who is going (going, maybe, not going, with names) shows on the card once our WhatsApp server runs patch 0019, answers that arrive with the history after linking or relinking count too, even when the event comes in a later part of the history or after the answer (the newest answer of each person wins), and Going, Maybe and Not going on the card answer from here, with your answer marked (needs patch 0020; without it the buttons stay disabled with a note to answer from the phone; tested with the fake provider and the encryption checked against Baileys, not yet with a real phone); an event changed or canceled on the phone after sending updates its card here too (new name, time or place, struck through if canceled) once our WhatsApp server runs patch 0021 (tested with the fake provider and the decryption checked against the whatsmeow scheme, not yet with a real phone). The quote of a reply shows up to 3 lines and ends in … when the message goes on. Photos and videos sent together show as one album. Voice notes and files show in the chat as soon as you send them and upload in the background. Any file type can be sent, like WhatsApp (a .gs, code, an .exe): it goes out as a document with its name, and what we cannot preview always downloads. Link previews like WhatsApp (large image, compact, while typing) and a personal Display setting (text size, list density, media size, previews, chat background and its color) with a live preview, opened from the chat menu. Search messages inside a chat from the magnifier in the header (or Ctrl+Shift+F), on every line the chat is on: the results show the date, who wrote it and the text with the match marked, and a click takes you to the message even when it is older than what is loaded. A very long message shows cut with Read more, like WhatsApp Web, and opens whole when a search, quote or pin takes you to it. Phone numbers in international format, as on WhatsApp Web (+54 9 11 5555-0000). The chat follows the look chosen in Settings › Appearance (Current, Lines, Classic, Liquid or Retro), in light and dark mode: list, bubbles, panels, emoji panel and menus. A quote starts with the icon of what it quotes (photo, video, voice note, document, sticker, location, contact, poll) and shows the thumbnail of a photo, video or sticker on the right, also in the reply bar. Opening a chat with unread messages shows "N unread messages" before the first one and, when they do not fit on the screen, starts there; while you read further up, the button to go to the latest message counts what arrives. A link in a message wraps like WhatsApp: when it fits on a line it moves whole to the next one, and only a link longer than the bubble is cut. Locations look like WhatsApp: a named place shows the map, its name and address; a dropped pin shows only the map, and neither shows the coordinates. The day chip stuck on top shows only while you scroll, not when a chat opens, as in WhatsApp Web. Emoji-only messages (one to three) show large and without a bubble, as on WhatsApp: one emoji largest, then two, then three, with flags and joined emojis counted as one. A phone number written in a message is a link, as on WhatsApp Web: Chat with opens its chat on the same line and Copy number copies it. A quote keeps WhatsApp’s formatting: bold in the quoted text is bold in the color of the text, and only the author goes in their color.',
        'Los eventos de WhatsApp se ven como una tarjeta (nombre, cuándo, dónde, link de la llamada, descripción; tachada si se canceló) con Agregar al calendario (.ics), y la lista de chats los muestra con el ícono del calendario; quién va (va, quizás, no va, con nombres) se ve en la tarjeta cuando nuestro servidor de WhatsApp tiene el parche 0019, las respuestas que llegan con el historial al vincular o re-vincular también cuentan, aunque el evento llegue en otra parte del historial o después de la respuesta (gana la respuesta más nueva de cada persona), y Voy, Quizás y No voy en la tarjeta responden desde acá, con la respuesta propia marcada (necesita el parche 0020; sin él los botones quedan deshabilitados con un aviso para responder desde el teléfono; probado con el proveedor falso y el cifrado comprobado contra Baileys, falta con un teléfono real); un evento cambiado o cancelado en el teléfono después de mandarlo también actualiza su tarjeta acá (otro nombre, hora o lugar, tachada si se canceló) cuando nuestro servidor de WhatsApp tiene el parche 0021 (probado con el proveedor falso y el descifrado comprobado con el esquema de whatsmeow, falta con un teléfono real). La cita de una respuesta muestra hasta 3 líneas y termina en … cuando el mensaje sigue. Las fotos y videos mandados juntos se ven en un álbum. Las notas de voz y los archivos aparecen en el chat al mandarlos y se suben por detrás. Se puede mandar cualquier tipo de archivo, como en WhatsApp (un .gs, código, un .exe): sale como documento con su nombre, y lo que no se puede previsualizar siempre se descarga. Vista previa de links como WhatsApp (imagen grande, compacta, al escribir) y una Visualización por persona (tamaño del texto, densidad de la lista, tamaño de la media, vistas previas, fondo del chat y su color) con vista previa en vivo, desde el menú del chat. Búsqueda de mensajes dentro de un chat con la lupa de la cabecera (o Ctrl+Mayús+F), en todas las líneas donde está el chat: los resultados muestran la fecha, quién lo escribió y el texto con lo encontrado marcado, y un clic lleva al mensaje aunque sea más viejo que lo cargado. Un mensaje muy largo se ve cortado con Leer más, como en WhatsApp Web, y se abre entero cuando una búsqueda, una cita o un fijado lleva a él. Teléfonos en formato internacional, como en WhatsApp Web (+54 9 11 5555-0000). El chat sigue el aspecto elegido en Ajustes › Apariencia (Actual, Líneas, Clásico, Líquido o Retro), en modo claro y oscuro: lista, burbujas, paneles, panel de emojis y menús. Una cita empieza con el ícono de lo que cita (foto, video, nota de voz, documento, sticker, ubicación, contacto, encuesta) y muestra la miniatura de una foto, un video o un sticker a la derecha, también en la barra de respuesta. Al abrir un chat con mensajes sin leer, "N mensajes sin leer" va antes del primero y, si no entran en pantalla, la conversación arranca ahí; leyendo más arriba, el botón para ir al último mensaje cuenta lo que llega. Un link en un mensaje corta como en WhatsApp: si entra en un renglón pasa entero al siguiente, y solo se corta un link más largo que la burbuja. Las ubicaciones se ven como en WhatsApp: un lugar con nombre muestra el mapa, el nombre y la dirección; un pin suelto, solo el mapa, y ninguna muestra las coordenadas. La fecha que queda fija arriba se ve solo mientras desplazás, no al abrir un chat, como en WhatsApp Web. Los mensajes de solo emojis (uno a tres) se ven grandes y sin burbuja, como en WhatsApp: un emoji el más grande, después dos, después tres, con banderas y emojis unidos contados como uno. Un teléfono escrito en un mensaje es un link, como en WhatsApp Web: Chatear con abre su chat en la misma línea y Copiar número lo copia. Una cita conserva el formato de WhatsApp: la negrita del texto citado va en negrita y en el color del texto, y solo el nombre de quien escribió va en su color.',
        'Os eventos do WhatsApp aparecem como um cartão (nome, quando, onde, link da chamada, descrição; riscado se foi cancelado) com Adicionar à agenda (.ics), e a lista de conversas mostra o ícone do calendário; quem vai (vai, talvez, não vai, com nomes) aparece no cartão quando o nosso servidor de WhatsApp tem o patch 0019, as respostas que chegam com o histórico ao vincular ou revincular também contam, mesmo quando o evento chega em outra parte do histórico ou depois da resposta (vale a resposta mais nova de cada pessoa), e Vou, Talvez e Não vou no cartão respondem daqui, com a sua resposta marcada (precisa do patch 0020; sem ele os botões ficam desativados com um aviso para responder pelo celular; testado com o provedor falso e a cifragem conferida com o Baileys, falta com um celular real); um evento alterado ou cancelado no celular depois do envio também atualiza o cartão aqui (outro nome, horário ou lugar, riscado se cancelado) quando nosso servidor de WhatsApp tiver o patch 0021 (testado com o provedor falso e a decifragem conferida com o esquema do whatsmeow, falta com um celular real). A citação de uma resposta mostra até 3 linhas e termina em … quando a mensagem continua. Fotos e vídeos enviados juntos aparecem num álbum. Notas de voz e arquivos aparecem na conversa assim que são enviados e sobem em segundo plano. Dá para enviar qualquer tipo de arquivo, como no WhatsApp (um .gs, código, um .exe): sai como documento com o nome, e o que não dá para pré-visualizar sempre é baixado. Prévia de links como no WhatsApp (imagem grande, compacta, ao digitar) e uma Visualização por pessoa (tamanho do texto, densidade da lista, tamanho da mídia, prévias, fundo da conversa e sua cor) com prévia ao vivo, pelo menu da conversa. Pesquisa de mensagens dentro de uma conversa pela lupa do cabeçalho (ou Ctrl+Shift+F), em todas as linhas onde a conversa está: os resultados mostram a data, quem escreveu e o texto com o trecho encontrado marcado, e um clique leva à mensagem mesmo quando é mais antiga do que o que está carregado. Uma mensagem muito longa aparece cortada com Ler mais, como no WhatsApp Web, e abre inteira quando uma pesquisa, uma citação ou uma fixada leva até ela. Telefones em formato internacional, como no WhatsApp Web (+54 9 11 5555-0000). A conversa segue o aspecto escolhido em Configurações › Aparência (Atual, Linhas, Clássico, Líquido ou Retrô), no modo claro e escuro: lista, balões, painéis, painel de emojis e menus. Uma citação começa com o ícone do que cita (foto, vídeo, nota de voz, documento, figurinha, localização, contato, enquete) e mostra a miniatura de uma foto, um vídeo ou uma figurinha à direita, também na barra de resposta. Ao abrir uma conversa com mensagens não lidas, "N mensagens não lidas" aparece antes da primeira e, se não cabem na tela, a conversa começa ali; lendo mais acima, o botão para ir à última mensagem conta o que chega. Um link numa mensagem quebra como no WhatsApp: se cabe numa linha passa inteiro para a seguinte, e só se corta um link mais longo que o balão. As localizações aparecem como no WhatsApp: um lugar com nome mostra o mapa, o nome e o endereço; um pin solto, só o mapa, e nenhuma mostra as coordenadas. A data que fica fixa no topo aparece só enquanto você rola, não ao abrir uma conversa, como no WhatsApp Web. As mensagens só com emojis (um a três) aparecem grandes e sem balão, como no WhatsApp: um emoji o maior, depois dois, depois três, com bandeiras e emojis unidos contados como um. Um telefone escrito em uma mensagem é um link, como no WhatsApp Web: Conversar com abre a conversa na mesma linha e Copiar número copia. Uma citação mantém a formatação do WhatsApp: o negrito do texto citado fica em negrito e na cor do texto, e só o nome de quem escreveu fica na sua cor.',
      ],
    }),
    row('wa-voice-notes', 'inbox', ['Voice notes: speed, waveform, resume, play in a row', 'Notas de voz: velocidad, forma de onda, seguir, una detrás de otra', 'Notas de voz: velocidade, forma de onda, continuar, uma depois da outra'], 'have', {
      detail: [
        '1×, 1.5× and 2× (the choice is kept and applies to every voice note), the waveform WhatsApp sends, and an audio resumes where you left it in this browser. Voice notes in a row play one after another until a message of another kind, as on WhatsApp. Tested with the fake provider',
        '1×, 1,5× y 2× (queda elegida y vale para todas las notas de voz), la forma de onda que manda WhatsApp, y un audio sigue donde lo dejaste en este navegador. Las notas de voz seguidas suenan una detrás de otra hasta un mensaje de otro tipo, como en WhatsApp. Probado con el proveedor falso',
        '1×, 1,5× e 2× (a escolha fica e vale para todas as mensagens de voz), a forma de onda que o WhatsApp envia, e um áudio continua de onde você parou neste navegador. Mensagens de voz seguidas tocam uma depois da outra até uma mensagem de outro tipo, como no WhatsApp. Testado com o provedor simulado',
      ],
    }),
    row('wa-stickers', 'inbox', ['Stickers and GIFs: see, send, favorites', 'Stickers y GIF: verlos, mandarlos, favoritos', 'Figurinhas e GIFs: ver, enviar, favoritas'], 'partial', {
      detail: [
        'Received stickers show small and without a bubble (animated ones move), GIFs play inside the bubble. The Stickers tab of the emoji panel shows yours first, like WhatsApp: Recent (what you sent from that number, also from the phone), Favorites and Created by you, with received stickers folded under "From your chats"; one collection per number (each chat shows the stickers of its own number); WhatsApp does not let linked devices read the stickers saved on the phone, so the collection is built from the stickers in the chats of that number (imported on their own the first time you open the tab, then it stays up to date) and from images you turn into stickers. Lottie stickers (the animated ones made in WhatsApp) play too, with lottie-web loaded only when one shows up, still on the first frame with reduced motion and the sticker placeholder if the file cannot be opened. Tested with the fake provider; Lottie stickers from a real phone are not checked yet',
        'Los stickers que llegan se ven chicos y sin burbuja (los animados se mueven) y los GIF se reproducen en la burbuja. La pestaña Stickers del panel de emojis muestra primero lo tuyo, como WhatsApp: Recientes (lo que mandaste desde ese número, también desde el teléfono), Favoritos y Creados por vos, con los recibidos plegados en "De tus chats"; una colección por número (cada chat muestra los stickers de su número); WhatsApp no deja que los dispositivos vinculados lean los stickers guardados en el teléfono, así que la colección se arma con los stickers de los chats de ese número (se importan solos la primera vez que abrís la pestaña y después se mantiene sola) y con imágenes que convertís en sticker. Los stickers Lottie (los animados hechos en WhatsApp) también se reproducen, con lottie-web cargado solo cuando aparece uno, quietos en el primer cuadro con movimiento reducido y con el lugar del sticker si el archivo no se puede abrir. Probado con el proveedor falso; los stickers Lottie de un teléfono real todavía no se probaron',
        'As figurinhas recebidas aparecem pequenas e sem balão (as animadas se mexem) e os GIFs tocam no balão. A aba Figurinhas do painel de emojis mostra primeiro as suas, como o WhatsApp: Recentes (o que você enviou desse número, também pelo celular), Favoritas e Criadas por você, com as recebidas recolhidas em "Das suas conversas"; uma coleção por número (cada conversa mostra as figurinhas do seu número); o WhatsApp não deixa aparelhos vinculados lerem as figurinhas salvas no celular, então a coleção é montada com as figurinhas das conversas desse número (importadas sozinhas na primeira vez que você abre a aba e depois se atualiza sozinha) e com imagens que você transforma em figurinha. As figurinhas Lottie (as animadas feitas no WhatsApp) também tocam, com o lottie-web carregado só quando aparece uma, paradas no primeiro quadro com movimento reduzido e com o espaço da figurinha se o arquivo não abrir. Testado com o provedor falso; figurinhas Lottie de um celular real ainda não foram testadas',
      ],
    }),
    row('wa-gifs', 'inbox', ['Search and send GIFs', 'Buscar y mandar GIF', 'Pesquisar e enviar GIFs'], 'partial', {
      detail: [
        'GIFs tab in the emoji panel, between Emoji and Stickers: trending when empty, categories like WhatsApp (Haha, Sad, Love...), search in your language, and a click sends it as a WhatsApp GIF (MP4 that plays muted on a loop). Needs a GIPHY or Tenor key on the server. On lines connected by QR it goes out as a GIF once our WhatsApp server runs patch 0018 (Evolution 2.3.7 on its own sends it as a regular video). Tested with sample GIFs and the fake provider; not yet tried with a real phone',
        'Pestaña GIF en el panel de emojis, entre Emoji y Stickers: tendencias al abrirla, categorías como WhatsApp (Jaja, Triste, Amor...), búsqueda en tu idioma, y un clic lo manda como GIF de WhatsApp (MP4 que se reproduce sin sonido y en bucle). Necesita una clave de GIPHY o Tenor en el servidor. En las líneas conectadas por QR sale como GIF cuando nuestro servidor de WhatsApp tiene el parche 0018 (Evolution 2.3.7 solo lo manda como video común). Probado con GIF de ejemplo y el proveedor falso; falta probarlo con un teléfono real',
        'Aba GIFs no painel de emojis, entre Emoji e Figurinhas: em alta ao abrir, categorias como no WhatsApp (Haha, Triste, Amor...), pesquisa no seu idioma, e um clique envia como GIF do WhatsApp (MP4 que toca sem som e em loop). Precisa de uma chave do GIPHY ou do Tenor no servidor. Nas linhas conectadas por QR sai como GIF quando o nosso servidor de WhatsApp tem o patch 0018 (o Evolution 2.3.7 sozinho envia como vídeo comum). Testado com GIFs de exemplo e o provedor falso; falta testar com um celular real',
      ],
    }),
    row('wa-photos', 'inbox', ['Profile photos of chats and group members', 'Fotos de perfil de chats y miembros de grupos', 'Fotos de perfil de conversas e membros de grupos'], 'partial', {
      detail: [
        'Chats and every group member (next to their messages, in the member list and when mentioning), fetched a few at a time, stored so they do not expire and checked again every week. Tested with the fake provider',
        'Los chats y cada miembro de un grupo (al lado de sus mensajes, en la lista de miembros y al mencionar), pedidas de a pocas, guardadas para que no venzan y revisadas cada semana. Probado con el proveedor falso',
        'As conversas e cada membro de um grupo (ao lado das mensagens, na lista de membros e ao mencionar), buscadas poucas por vez, guardadas para não expirar e conferidas toda semana. Testado com o provedor falso',
      ],
    }),
    row('wa-contact-info', 'inbox', ['Contact info of a group member', 'Info del contacto de un miembro del grupo', 'Dados do contato de um membro do grupo'], 'partial', {
      detail: [
        'The photo or name of a sender, or a member in the chat details, opens their contact info like WhatsApp: photo, name, number, about, admin badge, Message (opens or starts the chat on the same line), shared media, links and docs, starred messages, mute and block of that chat (block also from the info panel of a one-to-one chat, on lines connected through Evolution or WAHA; a WAHA engine without blocking says so), and groups in common on the line. No calls. Tested with the fake provider; blocking not yet tried with real WhatsApp',
        'La foto o el nombre de quien escribió, o un miembro en los detalles del chat, abre su info del contacto como en WhatsApp: foto, nombre, número, info, si es admin, Mensaje (abre o empieza el chat en la misma línea), archivos, enlaces y documentos, destacados, silenciar y bloquear ese chat (bloquear también desde la info de un chat 1:1, en líneas conectadas con Evolution o WAHA; un motor de WAHA sin bloqueo lo avisa), y los grupos en común de la línea. Sin llamadas. Probado con el proveedor falso; bloquear falta probarlo con WhatsApp real',
        'A foto ou o nome de quem escreveu, ou um membro nos detalhes da conversa, abre os dados do contato como no WhatsApp: foto, nome, número, recado, se é admin, Mensagem (abre ou começa a conversa na mesma linha), mídia, links e docs, favoritas, silenciar e bloquear essa conversa (bloquear também pelos dados de uma conversa 1:1, em linhas conectadas pelo Evolution ou pelo WAHA; um motor do WAHA sem bloqueio avisa), e os grupos em comum da linha. Sem chamadas. Testado com o provedor falso; bloquear falta testar com WhatsApp real',
      ],
    }),
    row('chat-details-tabs', 'inbox', ['Chat details in tabs, like Periskope', 'Detalles del chat en pestañas, como Periskope', 'Detalhes da conversa em abas, como o Periskope'], 'have', {
      detail: [
        'The panel next to a chat has tabs with icon and name: Info (name, description, labels, properties, agent, settings, history), Members (groups), Files (photos and videos, docs, links and starred messages), Notes (the internal notes of the chat from every line it is on that you can see, each with its line, newest first, a click takes you to the note), Tasks (tasks, tickets and scheduled messages), CRM (linked CRM contact and company, their deals with stage and amount, and HubSpot) and AI (catch up on the chat with a summary, open questions, commitments, suggested replies and mood). Deals follow the CRM visibility of whoever looks. Your last tab is kept per person; arrow keys, Home and End move between tabs; on a phone it is a full-screen sheet',
        'El panel al lado de un chat tiene pestañas con ícono y nombre: Info (nombre, descripción, etiquetas, propiedades, agente, ajustes, historial), Miembros (grupos), Archivos (fotos y videos, documentos, links y destacados), Notas (las notas internas del chat de todas las líneas donde está y que ves, cada una con su línea, las últimas primero, un toque lleva a la nota), Tareas (tareas, tickets y mensajes programados), CRM (contacto y empresa del CRM vinculados, sus negocios con etapa y monto, y HubSpot) e IA (ponerse al día con un resumen, preguntas sin responder, compromisos, respuestas sugeridas y ánimo). Los negocios siguen la visibilidad del CRM de quien mira. La última pestaña queda guardada por persona; las flechas, Inicio y Fin pasan de una a otra; en el teléfono es una hoja a pantalla completa',
        'O painel ao lado de uma conversa tem abas com ícone e nome: Info (nome, descrição, etiquetas, propriedades, agente, configurações, histórico), Membros (grupos), Arquivos (fotos e vídeos, documentos, links e favoritas), Notas (as notas internas da conversa de todas as linhas em que ela está e que você vê, cada uma com a sua linha, as mais novas primeiro, um toque leva à nota), Tarefas (tarefas, tickets e mensagens agendadas), CRM (contato e empresa do CRM vinculados, seus negócios com etapa e valor, e HubSpot) e IA (colocar a conversa em dia com resumo, perguntas sem resposta, compromissos, respostas sugeridas e ânimo). Os negócios seguem a visibilidade do CRM de quem olha. A última aba fica salva por pessoa; as setas, Home e End passam de uma a outra; no celular é uma folha em tela cheia',
      ],
    }),
    row('wa-mentions', 'inbox', ['@mentions in groups that notify on WhatsApp', '@menciones en grupos que avisan en WhatsApp', '@menções em grupos que avisam no WhatsApp'], 'partial', {
      detail: [
        'Type @ to pick a group member, the mention shows in green in the field and goes out as a real WhatsApp mention. Clicking a received mention opens that contact info. Messages sent later and recurring messages to one group keep their mentions, and so do the captions of photos, videos and documents. In the chat list, a group with an unread message that mentions the line or replies to one of its messages shows @ next to the unread count, like WhatsApp. Members without a visible number (WhatsApp shows them only with a private id) are listed by the name in the line\'s contacts, never with a number, also to people who don\'t see numbers, and the mention goes out with that id like WhatsApp does. Members with no known name (they never wrote and WhatsApp did not send their name) are listed too, after the rest, as Member 1, Member 2 and so on, with their photo if there is one; a mention of them reads the same in the chat. Lines connected through WAHA list them as well, from the group participants. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Con @ se elige a alguien del grupo, la mención se ve en verde en el campo y sale como mención real de WhatsApp. Una mención recibida abre la info del contacto. Los mensajes programados y los recurrentes a un solo grupo mantienen sus menciones, y también el pie de fotos, videos y documentos. En la lista de chats, un grupo con un no leído que menciona a la línea o responde a un mensaje suyo muestra @ junto a los no leídos, como WhatsApp. Quien no tiene el número visible (WhatsApp lo muestra solo con un id privado) aparece con el nombre de los contactos de la línea, nunca con un número, tampoco para quien no ve teléfonos, y la mención sale con ese id como en WhatsApp. Quien no tiene ningún nombre conocido (nunca escribió y WhatsApp no mandó su nombre) también aparece, después del resto, como Miembro 1, Miembro 2 y así, con su foto si tiene; una mención suya se lee igual en el chat. Las líneas conectadas por WAHA también los listan, desde los participantes del grupo. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Com @ se escolhe alguém do grupo, a menção aparece em verde no campo e sai como menção real do WhatsApp. Uma menção recebida abre os dados do contato. As mensagens agendadas e as recorrentes para um só grupo mantêm as menções, e também a legenda de fotos, vídeos e documentos. Na lista de conversas, um grupo com uma mensagem não lida que menciona a linha ou responde a uma mensagem dela mostra @ ao lado das não lidas, como no WhatsApp. Quem não tem o número visível (o WhatsApp mostra só com um id privado) aparece com o nome dos contatos da linha, nunca com um número, nem para quem não vê telefones, e a menção sai com esse id como no WhatsApp. Quem não tem nenhum nome conhecido (nunca escreveu e o WhatsApp não mandou o nome) também aparece, depois dos demais, como Membro 1, Membro 2 e assim por diante, com a foto se tiver; uma menção a essa pessoa se lê igual na conversa. As linhas conectadas pelo WAHA também os listam, a partir dos participantes do grupo. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),
    row('wa-search-kinds', 'inbox', ['Search by type: photos, videos, links, audio, documents', 'Buscar por tipo: fotos, videos, links, audio, documentos', 'Pesquisar por tipo: fotos, vídeos, links, áudio, documentos'], 'have', {
      detail: [
        'Like the WhatsApp search filters: while you search the chat list, Photos, Videos, Links, Audio and Documents show below the field. One shows that type from every chat, newest first (photos and videos as a grid), narrowed by what you type (text, file name or chat), and a click opens the chat at that message. Esc or the arrow goes back to the chats. No GIF or poll filter yet. Tested with the fake provider',
        'Como los filtros del buscador de WhatsApp: al buscar en la lista de chats, debajo del campo aparecen Fotos, Videos, Links, Audio y Documentos. Uno muestra eso de todos los chats, lo más nuevo primero (fotos y videos en cuadrícula), filtrado por lo que escribís (texto, nombre del archivo o chat), y un clic abre el chat en ese mensaje. Esc o la flecha vuelven a los chats. Todavía sin filtro de GIF ni de encuestas. Probado con el proveedor de prueba',
        'Como os filtros da pesquisa do WhatsApp: ao pesquisar na lista de conversas, abaixo do campo aparecem Fotos, Vídeos, Links, Áudio e Documentos. Um mostra esse tipo de todas as conversas, do mais novo ao mais antigo (fotos e vídeos em grade), filtrado pelo que você digita (texto, nome do arquivo ou conversa), e um clique abre a conversa nessa mensagem. Esc ou a seta voltam às conversas. Ainda sem filtro de GIF nem de enquetes. Testado com o provedor falso',
      ],
    }),
    row('wa-video-pip', 'inbox', ['Picture in picture for videos', 'Imagen en imagen para videos', 'Imagem em imagem para vídeos'], 'have', {
      detail: [
        'A video open in the viewer goes to a floating window with a button (or the browser control), as in WhatsApp for desktop: the viewer closes and the video keeps playing while you read, answer or open another chat; closing the window stops it. Chrome, Edge and Safari; Firefox has no picture in picture API',
        'Un video abierto en el visor pasa a una ventanita flotante con un botón (o el control del navegador), como en WhatsApp de escritorio: el visor se cierra y el video sigue sonando mientras leés, respondés o abrís otro chat; al cerrar la ventanita se para. Chrome, Edge y Safari; Firefox no tiene la API de imagen en imagen',
        'Um vídeo aberto no visualizador vai para uma janelinha flutuante com um botão (ou o controle do navegador), como no WhatsApp para desktop: o visualizador fecha e o vídeo continua tocando enquanto você lê, responde ou abre outra conversa; ao fechar a janelinha ele para. Chrome, Edge e Safari; o Firefox não tem a API de imagem em imagem',
      ],
      competitorHas: false,
    }),
    row('wa-viewer-copy-photo', 'inbox', ['Copy a photo from the media viewer', 'Copiar una foto desde el visor', 'Copiar uma foto pelo visualizador'], 'have', {
      detail: [
        'The Copy photo button in the viewer header (or Cmd+C or Ctrl+C) puts the photo on screen on the clipboard as PNG, as in the WhatsApp desktop app, and a notice inside the viewer says it was copied. Videos and view once photos do not have it. Tested with the fake provider',
        'El botón Copiar foto en la cabecera del visor (o ⌘C o Ctrl+C) pone la foto que se ve en el portapapeles como PNG, como en la app de escritorio de WhatsApp, y un aviso dentro del visor dice que se copió. Los videos y las fotos de ver una vez no lo tienen. Probado con el proveedor falso',
        'O botão Copiar foto no cabeçalho do visualizador (ou ⌘C ou Ctrl+C) coloca a foto que está na tela na área de transferência como PNG, como no app de desktop do WhatsApp, e um aviso dentro do visualizador diz que foi copiada. Vídeos e fotos de visualização única não têm a opção. Testado com o provedor falso',
      ],
      competitorHas: false,
    }),
    row('wa-viewer-star-forward', 'inbox', ['Star and forward from the media viewer', 'Destacar y reenviar desde el visor', 'Favoritar e encaminhar pelo visualizador'], 'have', {
      detail: [
        'Like the WhatsApp Web viewer, the header has Star (filled when starred, the viewer stays open) and Forward, which closes the viewer and leaves that photo or video picked to forward, as Forward in the message menu. On a phone the buttons fit and the name is cut. Tested with the fake provider',
        'Como el visor de WhatsApp Web, la cabecera tiene Destacar (llena si está destacada, el visor sigue abierto) y Reenviar, que cierra el visor y deja esa foto o video elegido para reenviar, como Reenviar en el menú del mensaje. En el teléfono los botones entran y el nombre se corta. Probado con el proveedor falso',
        'Como o visualizador do WhatsApp Web, o cabeçalho tem Favoritar (cheia quando favoritada, o visualizador continua aberto) e Encaminhar, que fecha o visualizador e deixa essa foto ou vídeo selecionado para encaminhar, como Encaminhar no menu da mensagem. No celular os botões cabem e o nome é cortado. Testado com o provedor falso',
      ],
      competitorHas: false,
    }),
    row('wa-mention-all', 'inbox', ['@all in groups: mention everyone', '@all en grupos: mencionar a todos', '@all em grupos: mencionar todos'], 'partial', {
      detail: [
        'Type @ in a group and Everyone comes first: it writes @all (@todos in Spanish and Portuguese, both words work) and every member of the group gets notified. Also in photo, video and document captions, scheduled and recurring messages to one group, and in sends to many chats (broadcasts and recurring), where it notifies everyone in each group and is left out of one-on-one chats. Lines connected with the Cloud API have no groups, so the option is not there. Internal notes keep mentioning teammates. Tested with the fake provider; not yet tried with real WhatsApp',
        'Con @ en un grupo aparece primero Todos: escribe @todos (@all en inglés, valen las dos palabras) y le llega el aviso a cada miembro del grupo. También en el pie de fotos, videos y documentos, y en mensajes programados y recurrentes a un solo grupo, y en los envíos a varios chats (masivos y que se repiten), donde avisa a todos en cada grupo y no sale en los chats 1:1. Las líneas conectadas con la Cloud API no tienen grupos, así que ahí no aparece. Las notas internas siguen mencionando al equipo. Probado con el proveedor falso; falta probarlo con WhatsApp real.',
        'Com @ em um grupo aparece primeiro Todos: escreve @todos (@all em inglês, as duas palavras valem) e cada membro do grupo recebe o aviso. Também na legenda de fotos, vídeos e documentos, e em mensagens agendadas e recorrentes para um só grupo, e nos envios para várias conversas (em massa e recorrentes), onde avisa todos em cada grupo e não sai nas conversas individuais. As linhas conectadas pela Cloud API não têm grupos, então ali não aparece. As notas internas continuam mencionando a equipe. Testado com o provedor falso; falta testar com WhatsApp real.',
      ],
    }),
    row('clear-chat', 'inbox', ['Clear chat', 'Vaciar chat', 'Limpar conversa'], 'have', {
      detail: [
        'In the row menu, the right click menu and the menu of the open chat, like WhatsApp: deletes the messages and leaves the chat in the list, read, with Keep starred messages on by default; team notes stay. It clears it for the whole team, so it is for admins and goes to the activity log. The phone of the line and the other person keep the messages. Tested with the fake provider',
        'En el menú de la fila, el clic derecho y el menú del chat abierto, como WhatsApp: borra los mensajes y deja el chat en la lista, leído, con Conservar mensajes destacados marcado; las notas del equipo se quedan. Lo vacía para todo el equipo, así que es de admins y queda en el registro de actividad. El teléfono de la línea y la otra persona siguen teniendo los mensajes. Probado con el proveedor falso',
        'No menu da linha, no clique direito e no menu da conversa aberta, como no WhatsApp: apaga as mensagens e deixa a conversa na lista, lida, com Manter mensagens favoritas marcado; as notas da equipe ficam. Limpa para toda a equipe, então é de admins e fica no registro de atividade. O celular da linha e a outra pessoa continuam com as mensagens. Testado com o provedor falso',
      ],
    }),
    row('archive', 'inbox', ['Archive chats and an Archived section, delete a chat from the list and restore it from Deleted', 'Archivar chats con la sección Archivados, eliminar un chat de la lista y recuperarlo desde Eliminados', 'Arquivar conversas com a seção Arquivadas, apagar uma conversa da lista e recuperá-la em Apagadas'], 'have', {
      detail: [
        'Synced with the phone both ways. Sending a message to an archived chat unarchives it, like on WhatsApp, and Keep archived holds a chosen chat in Archived',
        'Sincronizado con el teléfono en los dos sentidos. Mandar un mensaje a un chat archivado lo desarchiva, como en WhatsApp, y Mantener archivado deja un chat elegido en Archivados',
        'Sincronizado com o celular nos dois sentidos. Enviar uma mensagem para uma conversa arquivada a desarquiva, como no WhatsApp, e Manter arquivada deixa uma conversa escolhida em Arquivadas',
      ],
    }),
    row('get-to-zero', 'inbox', ['Get to zero (archive older chats at once)', 'Llegar a cero (archivar lo viejo de una vez)', 'Zerar a caixa (arquivar o antigo de uma vez)'], 'have', {
      competitorHas: false,
      detail: [
        'When selecting chats, a button archives every chat in the open list (with its line, folder and filters) older than a day, a week or a month, or all of them, saying how many first. Pinned chats stay. Up to 500 per run, with Undo; the phone gets the archives at the paced rate of Archive. The same as in Inbox, from Superhuman. Tested with the sample data and the fake WhatsApp',
        'Al elegir chats, un botón archiva todos los chats de la lista abierta (con su línea, carpeta y filtros) más viejos que un día, una semana o un mes, o todos, y antes dice cuántos. Los fijados quedan. Hasta 500 por vez, con Deshacer; al teléfono le llegan al ritmo pausado de Archivar. Lo mismo que en Inbox, el de Superhuman. Probado con los datos de ejemplo y el WhatsApp de prueba',
        'Ao selecionar conversas, um botão arquiva todas as conversas da lista aberta (com sua linha, pasta e filtros) mais antigas que um dia, uma semana ou um mês, ou todas, e antes diz quantas. As fixadas ficam. Até 500 por vez, com Desfazer; o celular recebe os arquivamentos no ritmo pausado de Arquivar. O mesmo que no Inbox, o do Superhuman. Testado com os dados de exemplo e o WhatsApp de teste',
      ],
    }),
    row('snooze', 'inbox', ['Snooze a chat', 'Posponer un chat', 'Adiar uma conversa'], 'have', {
      competitorHas: false,
      detail: [
        'From the chat menu, with options that fit the moment or a day and time from a calendar. The chat waits in Archived (on the phone too) and comes back when the time is up or a new message arrives',
        'Desde el menú del chat, con opciones según el momento o un día y hora del calendario. El chat espera en Archivados (también en el teléfono) y vuelve a la hora o cuando llega un mensaje',
        'Pelo menu da conversa, com opções conforme o momento ou um dia e hora do calendário. A conversa espera em Arquivadas (no celular também) e volta na hora ou quando chega uma mensagem',
      ],
    }),
    row('first-up', 'inbox', ['First up: the three chats waiting on you most', 'Lo primero: los tres chats que más te esperan', 'Primeiro: as três conversas que mais esperam por você'], 'have', {
      competitorHas: false,
      detail: [
        'Like Superhuman Mail Home, in the right pane when no chat is open: of the unanswered chats and groups that are yours or nobody\'s, the three that waited longest, with VIPs, yours and questions ahead. Close takes one out with Undo, and clicking one opens it. Not on the phone, where only the list shows',
        'Como el Home de Superhuman Mail, en el panel de la derecha sin chat abierto: de los chats y grupos sin responder que son tuyos o de nadie, los tres que más esperan, con los VIP, los tuyos y las preguntas adelante. Cerrar saca uno con Deshacer y tocar uno lo abre. En el teléfono no está, ahí se ve solo la lista',
        'Como o Home do Superhuman Mail, no painel da direita sem conversa aberta: das conversas e grupos sem resposta que são seus ou de ninguém, os três que mais esperam, com os VIP, os seus e as perguntas na frente. Fechar tira um com Desfazer e tocar num o abre. No celular não aparece, ali só se vê a lista',
      ],
    }),
    row('mute-durations', 'inbox', ['Mute a chat for 8 hours, 1 week or always', 'Silenciar un chat 8 horas, 1 semana o siempre', 'Silenciar uma conversa por 8 horas, 1 semana ou sempre'], 'have', {
      detail: [
        'The WhatsApp Web choice, from the chat menu, the list, the shortcut, /mute and a switch in the chat details that says until when. Notifications come back on their own when the time is up. Muting stays in zerosoft: it does not reach the phone',
        'La elección de WhatsApp Web, desde el menú del chat, la lista, el atajo, /mute y una llave en los detalles del chat que dice hasta cuándo. Los avisos vuelven solos al cumplirse el plazo. El silencio queda en zerosoft: no llega al teléfono',
        'A escolha do WhatsApp Web, pelo menu da conversa, pela lista, pelo atalho, por /mute e por uma chave nos detalhes da conversa que diz até quando. Os avisos voltam sozinhos quando o prazo acaba. O silêncio fica no zerosoft: não chega ao celular',
      ],
    }),
    row('presence', 'inbox', ['Typing, recording, online and last seen', 'Escribiendo, grabando, en línea y últ. vez', 'Digitando, gravando, online e visto por último'], 'have', {
      detail: [
        'QR lines (Evolution). A 1:1 shows "last seen today at 14:05" in the header once WhatsApp says the contact went offline, like WhatsApp Web and Inbox. 1:1 chats that WhatsApp identifies only by a hidden id do not show it',
        'Líneas por QR (Evolution). Un 1 a 1 muestra "últ. vez hoy a las 14:05" en la cabecera cuando WhatsApp avisa que el contacto se fue, como WhatsApp Web e Inbox. Los 1 a 1 que WhatsApp identifica solo con un id oculto no lo muestran',
        'Linhas por QR (Evolution). Uma conversa 1 a 1 mostra "visto por último hoje às 14:05" no cabeçalho quando o WhatsApp avisa que o contato saiu, como no WhatsApp Web e no Inbox. Conversas 1 a 1 que o WhatsApp identifica só por um id oculto não mostram',
      ],
    }),
    row('read-receipts', 'inbox', ['Mark chats as read on WhatsApp when the team reads them (optional)', 'Marcar leído en WhatsApp cuando el equipo lee (opcional)', 'Marcar como lida no WhatsApp quando a equipe lê (opcional)'], 'have'),
    row('send-contact', 'inbox', ['Send contact cards', 'Mandar tarjetas de contacto', 'Enviar cartões de contato'], 'have'),
    row('wa-image-editor', 'inbox', ['Edit a photo before sending (crop, draw, text, sticker, blur, filters, HD)', 'Editar una foto antes de mandarla (recortar, dibujar, texto, sticker, desenfocar, filtros, HD)', 'Editar uma foto antes de enviar (cortar, desenhar, texto, figurinha, desfoque, filtros, HD)'], 'have', {
      detail: [
        'Same editor as Inbox: crop and rotate, emoji or sticker, colored text, pencil, blur brush, color filters (Pop, B&W, Cool, Chrome, Film), undo, caption emoji and HD. Tested with the fake provider',
        'El mismo editor que Inbox: recortar y rotar, emoji o sticker, texto de color, lápiz, pincel para desenfocar, filtros de color (Pop, B&N, Frío, Cromo, Película), deshacer, emoji en el comentario y HD. Probado con el proveedor falso',
        'O mesmo editor do Inbox: cortar e girar, emoji ou figurinha, texto colorido, lápis, pincel de desfoque, filtros de cor (Pop, P&B, Frio, Cromo, Filme), desfazer, emoji na legenda e HD. Testado com o provedor falso',
      ],
    }),
    row('wa-attach-menu', 'inbox', ['Attach menu like WhatsApp (camera, poll, event, new sticker)', 'Menú de adjuntar como WhatsApp (cámara, encuesta, evento, sticker nuevo)', 'Menu de anexar como o WhatsApp (câmera, enquete, evento, nova figurinha)'], 'partial', {
      detail: [
        'Document, photos and videos, camera (the computer camera too), audio, contact, poll, event and new sticker, in the WhatsApp order with colored icons; poll, contact and event only show when the line can send them. Event asks for the name, description, start, an optional end and the place, and the sent event shows as its card in the chat. Help me write, dictate, send later and commands go below a line. Edit event on the card of an event the line sent (from here or from the phone) changes its name, description, time or place, or cancels it after a confirmation, like on the phone; the card updates at once and the change reaches WhatsApp once our WhatsApp server runs patch 0022 (without it the dialog says to change it from the phone). Events need our WhatsApp server updated with patch 0015; until then the dialog says so and nothing is sent. Tested with the fake provider; sending or editing an event with a real phone is not tested yet',
        'Documento, fotos y videos, cámara (también la de la computadora), audio, contacto, encuesta, evento y sticker nuevo, en el orden de WhatsApp con íconos de color; encuesta, contacto y evento aparecen solo si la línea los puede mandar. Evento pide el nombre, la descripción, el inicio, un fin opcional y el lugar, y el evento mandado se ve como su tarjeta en el chat. Ayudame a escribir, dictar, enviar más tarde y comandos van debajo de una línea. Editar evento en la tarjeta de un evento que mandó la línea (desde acá o desde el teléfono) cambia el nombre, la descripción, la hora o el lugar, o lo cancela después de confirmar, como en el teléfono; la tarjeta se actualiza al instante y el cambio llega a WhatsApp cuando nuestro servidor de WhatsApp tiene el parche 0022 (sin él, el diálogo avisa que se cambia desde el teléfono). Los eventos necesitan nuestro servidor de WhatsApp actualizado con el parche 0015; hasta entonces el diálogo lo avisa y no se manda nada. Probado con el proveedor falso; mandar o editar un evento con un teléfono real todavía no está probado',
        'Documento, fotos e vídeos, câmera (também a do computador), áudio, contato, enquete, evento e nova figurinha, na ordem do WhatsApp com ícones coloridos; enquete, contato e evento só aparecem se a linha pode enviá-los. Evento pede o nome, a descrição, o início, um fim opcional e o local, e o evento enviado aparece como o seu cartão na conversa. Me ajude a escrever, ditar, enviar depois e comandos ficam abaixo de uma linha. Editar evento no cartão de um evento que a linha enviou (daqui ou do celular) muda o nome, a descrição, o horário ou o local, ou o cancela depois de confirmar, como no celular; o cartão se atualiza na hora e a mudança chega ao WhatsApp quando o nosso servidor de WhatsApp tem o patch 0022 (sem ele, o diálogo avisa que é preciso mudar pelo celular). Os eventos precisam do nosso servidor de WhatsApp atualizado com o patch 0015; até lá o diálogo avisa e nada é enviado. Testado com o provedor falso; enviar ou editar um evento com um celular real ainda não foi testado',
      ],
    }),
    row('line-health', 'numbers', ['Warning when a line disconnects, with QR re-scan', 'Aviso cuando una línea se desconecta, con QR de nuevo', 'Aviso quando uma linha desconecta, com QR de novo'], 'have'),
    row('quick-replies', 'inbox', ['Quick replies with /shortcut', 'Respuestas rápidas con /atajo', 'Respostas rápidas com /atalho'], 'have', {
      detail: [
        'In the / menu of the message field, next to the commands of the chat (assign, close, label, note, ticket, send later and more). Like WhatsApp Business, a quick reply can carry a photo, video or document (up to 4 MB) that opens in the attachment preview with the text as caption',
        'En el menú / del campo de mensaje, junto a los comandos del chat (asignar, cerrar, etiqueta, nota, ticket, enviar más tarde y más). Como en WhatsApp Business, una respuesta rápida puede llevar una foto, un video o un documento (hasta 4 MB) que se abre en la vista previa de adjuntos con el texto como pie',
        'No menu / do campo de mensagem, junto aos comandos da conversa (atribuir, fechar, etiqueta, nota, ticket, enviar mais tarde e mais). Como no WhatsApp Business, uma resposta rápida pode levar uma foto, um vídeo ou um documento (até 4 MB) que abre na prévia de anexos com o texto como legenda',
      ],
    }),
    row('catalog', 'inbox', ['Product catalog to send in a chat', 'Catálogo de productos para mandar en un chat', 'Catálogo de produtos para enviar numa conversa'], 'have', {
      competitorHas: false,
      detail: [
        'Like the WhatsApp Business catalog: in Settings › Catalog the team keeps one list of products with name, price, description, link and a photo (up to 4 MB). In a chat, Attach › Catalog opens it with a search; the chosen product goes to the attachment preview as its photo, with the name in bold, price, description and link as the caption, ready to review and send (without a photo, that text goes to the field). The same in Inbox, with a catalog of your own. Not a native WhatsApp catalog message: it goes out as a photo with a caption',
        'Como el catálogo de WhatsApp Business: en Ajustes › Catálogo el equipo arma una lista de productos con nombre, precio, descripción, link y una foto (hasta 4 MB). En un chat, Adjuntar › Catálogo la abre con búsqueda; el producto elegido va a la vista previa de adjuntos como su foto, con el nombre en negrita, el precio, la descripción y el link como pie, listo para revisar y mandar (sin foto, ese texto va al campo). Lo mismo en Inbox, con un catálogo propio. No es el mensaje de catálogo nativo de WhatsApp: sale como foto con pie',
        'Como o catálogo do WhatsApp Business: em Configurações › Catálogo a equipe monta uma lista de produtos com nome, preço, descrição, link e uma foto (até 4 MB). Numa conversa, Anexar › Catálogo abre a lista com busca; o produto escolhido vai para a prévia de anexos como sua foto, com o nome em negrito, o preço, a descrição e o link como legenda, pronto para revisar e enviar (sem foto, esse texto vai para o campo). O mesmo no Inbox, com um catálogo próprio. Não é a mensagem de catálogo nativa do WhatsApp: sai como foto com legenda',
      ],
    }),
    row('filters', 'inbox', ['Filters: unread, unanswered, mine, label', 'Filtros: sin leer, sin responder, míos, etiqueta', 'Filtros: não lidas, sem resposta, minhas, etiqueta'], 'have'),
    row('jump-to-date', 'inbox', ['Go to a date in a chat', 'Ir a una fecha en un chat', 'Ir para uma data numa conversa'], 'have', {
      detail: [
        'The calendar next to the field in Search messages (as in WhatsApp Web) takes you to the first message of the day you pick, loading older messages if needed. A day with no messages says so. On a phone the panel closes when you get there. Tested with the fake WhatsApp',
        'El calendario al lado del campo en Buscar mensajes (como en WhatsApp Web) lleva al primer mensaje del día que elegís, trayendo los anteriores si hace falta. Un día sin mensajes lo dice. En el teléfono el panel se cierra al llegar. Probado con el WhatsApp de prueba',
        'O calendário ao lado do campo em Buscar mensagens (como no WhatsApp Web) leva à primeira mensagem do dia que você escolhe, trazendo as anteriores se for preciso. Um dia sem mensagens avisa. No celular o painel fecha ao chegar. Testado com o WhatsApp de teste',
      ],
    }),
    row('starred-all', 'inbox', ['Starred messages from every chat', 'Mensajes destacados de todos los chats', 'Mensagens favoritas de todas as conversas'], 'have', {
      detail: [
        'Like Starred messages in WhatsApp Web: the star next to the list search opens the starred messages of every chat you can see, newest first, with a filter. A click opens the chat at that message; the star on each row unstars it. The same in Inbox',
        'Como Mensajes destacados de WhatsApp Web: la estrella junto al buscador de la lista abre los destacados de todos los chats que ves, lo más nuevo primero, con un filtro. Un clic abre el chat en ese mensaje; la estrella de cada fila le quita el destacado. Lo mismo en Inbox',
        'Como Mensagens favoritas do WhatsApp Web: a estrela ao lado da busca da lista abre as favoritas de todas as conversas que você vê, as mais novas primeiro, com um filtro. Um clique abre a conversa nessa mensagem; a estrela de cada linha desfavorita. O mesmo no Inbox',
      ],
    }),
    row('message-search', 'inbox', ['Search chats and message text', 'Buscar chats y texto de mensajes', 'Buscar chats e texto das mensagens'], 'have', {
      detail: [
        'The inbox search shows up to five matching messages per chat (the newest on the chat row, the others under it) and opens the chat on the one you pick, loading older history to reach it; for more than five in one chat, search inside the chat. Search messages inside a chat opens on the side like WhatsApp Web when there is room: the conversation narrows and you can keep reading and typing. On a phone it covers the chat and closes when you pick a result',
        'La búsqueda de la bandeja muestra hasta cinco mensajes que coinciden por chat (el más nuevo en la fila del chat, los otros debajo) y abre el chat en el que elegís, cargando el historial anterior hasta llegar; para más de cinco en un chat, la búsqueda de adentro del chat. Buscar mensajes dentro de un chat se abre al costado como en WhatsApp Web cuando hay lugar: la conversación se angosta y se puede seguir leyendo y escribiendo. En el teléfono tapa el chat y se cierra al elegir un resultado',
        'A busca da caixa mostra até cinco mensagens que coincidem por conversa (a mais nova na linha da conversa, as outras abaixo) e abre a conversa na que você escolhe, carregando o histórico anterior até chegar; para mais de cinco em uma conversa, a busca de dentro da conversa. Buscar mensagens dentro de uma conversa abre ao lado como no WhatsApp Web quando há espaço: a conversa fica mais estreita e dá para continuar lendo e escrevendo. No celular cobre a conversa e fecha ao escolher um resultado',
      ],
    }),
    row('copy-chat-link', 'inbox', ['Copy link to a chat for the team', 'Copiar link a un chat para el equipo', 'Copiar link de uma conversa para a equipe'], 'have', {
      detail: [
        'Like Front and Missive: Copy link to chat in the right-click menu of a chat and in the menu of the open chat, to paste in a note, a task or another app. Whoever opens it needs access to the chat. The same in Inbox',
        'Como Front y Missive: Copiar link al chat en el menú de clic derecho de un chat y en el menú del chat abierto, para pegarlo en una nota, una tarea u otra app. Quien lo abre necesita acceso al chat. Lo mismo en Inbox',
        'Como no Front e no Missive: Copiar link da conversa no menu de clique direito de uma conversa e no menu da conversa aberta, para colar numa nota, numa tarefa ou em outro app. Quem abre precisa ter acesso à conversa. O mesmo no Inbox',
      ],
    }),
    row('kanban-inbox', 'inbox', ['Kanban view of the inbox', 'Vista kanban de la bandeja', 'Visualização kanban da caixa'], 'better', {
      competitorHas: false,
      detail: [
        'Chats as cards in columns: team stages set by an admin, your own private stages, or the options of a HubSpot company property (moving a card writes it to HubSpot). Filters, search, folders and lines apply to the board',
        'Los chats como tarjetas en columnas: etapas del equipo que define un admin, tus etapas privadas o las opciones de una propiedad de la empresa de HubSpot (mover una tarjeta la escribe en HubSpot). Filtros, búsqueda, carpetas y líneas valen en el tablero',
        'As conversas como cartões em colunas: etapas da equipe definidas por um admin, suas etapas privadas ou as opções de uma propriedade da empresa no HubSpot (mover um cartão grava no HubSpot). Filtros, busca, pastas e linhas valem no quadro',
      ],
    }),
    row('close-reopen', 'inbox', ['Close, reopen and mark as read', 'Cerrar, reabrir y marcar leído', 'Fechar, reabrir e marcar como lida'], 'have', {
      detail: [
        'Close, reopen, read or unread and pin chats to the top, one by one or in bulk, with E, U, P and X. Replying, from Lines or from the phone, marks the chat as read, like WhatsApp and Inbox. Mark all as read in the Unread tab, like WhatsApp Web, keeping the line, folder and filters, with Undo',
        'Cerrar, reabrir, leído o no leído y fijar chats arriba, de a uno o en masa, con E, U, P y X. Responder, desde Lines o desde el teléfono, deja el chat leído, como WhatsApp e Inbox. Marcar todo como leído en la pestaña No leídos, como WhatsApp Web, con la línea, la carpeta y los filtros elegidos, y Deshacer',
        'Fechar, reabrir, lida ou não lida e fixar chats no topo, um por um ou em massa, com E, U, P e X. Responder, pelo Lines ou pelo celular, deixa a conversa lida, como o WhatsApp e o Inbox. Marcar tudo como lido na aba Não lidas, como o WhatsApp Web, com a linha, a pasta e os filtros escolhidos, e Desfazer',
      ],
    }),
    row('keyboard-inbox', 'inbox', ['Keyboard-first inbox', 'Bandeja manejable con teclado', 'Caixa operável pelo teclado'], 'better', {
      competitorHas: false,
      detail: [
        'The WhatsApp Web shortcuts too (Ctrl+Alt+Shift+U, P, E, M and F, Ctrl+Alt+/, Ctrl+Alt+N, Ctrl+Alt+Tab, and Ctrl+Alt+E, G and S for the emoji, GIF and sticker panels), also while typing. J/K, R, N, E, A, T and Cmd+K across the suite. With a chat open, Cmd+K lists the actions of that chat first (assign, team, close, label, note, ticket, mute, pin, archive, details and more, with their options), the same as the / menu, plus Search messages',
        'También los atajos de WhatsApp Web (Ctrl+Alt+Shift+U, P, E, M y F, Ctrl+Alt+/, Ctrl+Alt+N, Ctrl+Alt+Tab, y Ctrl+Alt+E, G y S para los paneles de emojis, GIF y stickers), también mientras escribís. J/K, R, N, E, A, T y Cmd+K en toda la suite. Con un chat abierto, Cmd+K muestra primero las acciones de ese chat (asignar, equipo, cerrar, etiqueta, nota, ticket, silenciar, fijar, archivar, detalles y más, con sus opciones), las mismas del menú /, y Buscar mensajes',
        'Também os atalhos do WhatsApp Web (Ctrl+Alt+Shift+U, P, E, M e F, Ctrl+Alt+/, Ctrl+Alt+N, Ctrl+Alt+Tab, e Ctrl+Alt+E, G e S para os painéis de emojis, GIFs e figurinhas), também enquanto você digita. J/K, R, N, E, A, T e Cmd+K em toda a suíte. Com uma conversa aberta, o Cmd+K mostra primeiro as ações dessa conversa (atribuir, equipe, fechar, etiqueta, nota, ticket, silenciar, fixar, arquivar, detalhes e mais, com suas opções), as mesmas do menu /, e Pesquisar mensagens',
      ],
    }),
    row('tab-unread-sound', 'inbox', ['Unread count on the tab and a sound for new messages', 'Cuenta de no leídos en la pestaña y sonido de mensaje nuevo', 'Contagem de não lidas na aba e som de mensagem nova'], 'have', {
      detail: [
        'Like WhatsApp Web with the tab in the background: the unread count in the tab title and on its icon, and a short tone when a message arrives in a chat that is not muted. The tone can be turned off per browser (Settings › Apps). Each chat can have its own tone, as in the custom notifications of WhatsApp on the phone: Notification tone in the chat details offers five tones (each plays once when picked) or None, which stays silent without muting the chat. Saved in this browser.',
        'Como WhatsApp Web con la pestaña atrás: la cuenta de no leídos en el título de la pestaña y sobre su ícono, y un tono corto cuando llega un mensaje a un chat que no está silenciado. El tono se apaga por navegador (Ajustes › Apps). Cada chat puede tener su tono, como las notificaciones personalizadas de WhatsApp en el teléfono: Tono de notificación en los detalles del chat ofrece cinco tonos (cada uno suena una vez al elegirlo) o Ninguno, que no suena sin silenciar el chat. Queda guardado en este navegador.',
        'Como o WhatsApp Web com a aba em segundo plano: a contagem de não lidas no título da aba e sobre o ícone, e um tom curto quando chega uma mensagem em uma conversa que não está silenciada. O tom se desliga por navegador (Ajustes › Apps). Cada conversa pode ter o seu tom, como as notificações personalizadas do WhatsApp no celular: Tom de notificação nos detalhes da conversa oferece cinco tons (cada um toca uma vez ao escolher) ou Nenhum, que não toca sem silenciar a conversa. Fica salvo neste navegador.',
      ],
    }),
    row('wa-notification-previews', 'inbox', ['Notifications without previews', 'Avisos sin vista previa', 'Avisos sem prévia'], 'have', {
      detail: [
        'Like Settings › Notifications › Show previews in WhatsApp Web: turned off, the push notification of a new message says which chat it is from but not what it says. Per browser, in Settings (Apps in Lines, Notifications in Inbox). Notifications of the other apps keep their text.',
        'Como Ajustes › Notificaciones › Mostrar vistas previas de WhatsApp Web: apagado, el aviso push de un mensaje nuevo dice de qué chat es pero no lo que dice. Por navegador, en Ajustes (Apps en Lines, Notificaciones en Inbox). Los avisos de las otras apps siguen con su texto.',
        'Como Configurações › Notificações › Mostrar prévias do WhatsApp Web: desligado, o aviso push de uma mensagem nova diz de qual conversa é, mas não o que ela diz. Por navegador, em Ajustes (Apps no Lines, Notificações no Inbox). Os avisos dos outros apps continuam com o texto.',
      ],
    }),
    row('calls', 'inbox', ['Voice calls with recording', 'Llamadas de voz con grabación', 'Chamadas de voz com gravação'], 'partial', {
      weight: 2,
      detail: [
        'Call log in the chat: incoming, outgoing, missed and declined, with duration on the Cloud API (Calling API). Calling from Lines and recordings are not available: the providers do not expose the call audio',
        'Registro de llamadas en el chat: entrantes, salientes, perdidas y rechazadas, con duración en la Cloud API (Calling API). Llamar desde Lines y grabar no están: los proveedores no dan el audio de la llamada',
        'Registro de chamadas no chat: recebidas, feitas, perdidas e recusadas, com duração na Cloud API (Calling API). Ligar pelo Lines e gravar não estão disponíveis: os provedores não entregam o áudio da chamada',
      ],
    }),
    row('translation', 'inbox', ['Message translation', 'Traducción de mensajes', 'Tradução de mensagens'], 'have', {
      detail: [
        "Incoming messages in your language with L, cached per message, with the original one click away",
        'Los mensajes entrantes en tu idioma con L, cacheados por mensaje y con el original a un clic',
        'As mensagens recebidas no seu idioma com L, em cache por mensagem e com o original a um clique',
      ],
    }),

    // Grupos
    row('create-group', 'groups', ['Create a group', 'Crear un grupo', 'Criar um grupo'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'], weight: 2 }),
    row('group-events', 'groups', ['Group notices: created, added, left, admins', 'Avisos del grupo: creado, agregó, salió, admins', 'Avisos do grupo: criado, adicionou, saiu, admins'], 'partial', {
      detail: [
        'A new group, or one the line was added to, shows in the inbox right away with its notice as the preview. Adds, removals, leaves, invite link joins, admin changes, name, description and photo changes and group settings (who sends messages, who edits the info, disappearing messages) made from zerosoft show as centered lines. Changes of name, description, icon or settings made on the phone arrive once the updated WhatsApp server is deployed. Tested against a simulated gateway',
        'Un grupo nuevo, o uno al que agregaron a la línea, aparece en la bandeja en el momento con su aviso de vista previa. Agregados, sacados, salidas, entradas con el link, cambios de admin, de nombre, descripción y foto y de los ajustes del grupo (quién escribe, quién edita la info, mensajes temporales) hechos desde zerosoft se ven como líneas centradas. Los cambios de nombre, descripción, foto o ajustes hechos en el teléfono llegan cuando se despliegue el servidor de WhatsApp actualizado. Probado contra un gateway simulado',
        'Um grupo novo, ou um ao qual a linha foi adicionada, aparece na caixa na hora com seu aviso como prévia. Adições, remoções, saídas, entradas pelo link, mudanças de admin, de nome, descrição e foto e das configurações do grupo (quem envia mensagens, quem edita os dados, mensagens temporárias) feitas pelo zerosoft aparecem como linhas centralizadas. Mudanças de nome, descrição, foto ou configurações feitas no celular chegam quando o servidor do WhatsApp atualizado for implantado. Testado contra um gateway simulado',
      ],
    }),
    row('bulk-create', 'groups', ['Create many groups from a CSV', 'Crear muchos grupos desde un CSV', 'Criar muitos grupos a partir de um CSV'], 'partial', {
      competitorHas: false,
      detail: ['Up to 50 per run with result per row. Tested against a simulated gateway; not yet tried with real WhatsApp', 'Hasta 50 por vez con resultado por fila. Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Até 50 por vez com resultado por linha. Testado contra um gateway simulado; falta testar com WhatsApp real'],
    }),
    row('bulk-members', 'groups', ['Add and remove members in many groups', 'Agregar y quitar miembros en muchos grupos', 'Adicionar e remover membros em muitos grupos'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'], weight: 2 }),
    row('admins', 'groups', ['Promote and demote admins in bulk', 'Promover y degradar admins en masa', 'Promover e rebaixar admins em massa'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'] }),
    row('invite-links', 'groups', ['Invite link and reset', 'Link de invitación y regenerarlo', 'Link de convite e redefinir'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'] }),
    row('group-members-panel', 'groups', ['Add members and change admins from the chat', 'Agregar miembros y cambiar admins desde el chat', 'Adicionar membros e mudar admins pela conversa'], 'partial', {
      detail: [
        'Members sits near the top of the group details: Add members (several at once, from the line contacts or a typed number), Invite via link, and a menu on each member to make or dismiss a group admin, remove them or message them. Anyone who can see the chat can use it. If the line is not an admin of the group the actions show disabled with the reason; WhatsApp refusals show per person, with an option to send the invite link. Tested with the fake provider; not yet tried with real WhatsApp',
        'Miembros está arriba en los detalles del grupo: Agregar miembros (varios a la vez, de los contactos de la línea o un número escrito), Invitar con link, y un menú en cada miembro para hacerlo admin o quitarle el admin, sacarlo o mandarle un mensaje. Lo puede usar quien ve el chat. Si la línea no es admin del grupo, las acciones se ven deshabilitadas con el motivo; los rechazos de WhatsApp se ven por persona, con la opción de mandar el link. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Membros fica no topo dos detalhes do grupo: Adicionar membros (vários de uma vez, dos contatos da linha ou um número digitado), Convidar via link e um menu em cada membro para torná-lo admin ou tirar o admin, removê-lo ou mandar mensagem. Quem vê a conversa pode usar. Se a linha não é admin do grupo, as ações aparecem desabilitadas com o motivo; as recusas do WhatsApp aparecem por pessoa, com a opção de enviar o link. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('group-settings', 'groups', ['Group settings (name, description, who can write or edit)', 'Ajustes del grupo (nombre, descripción, quién escribe o edita)', 'Configurações do grupo (nome, descrição, quem escreve ou edita)'], 'partial', {
      detail: [
        'Name, description, photo, admin-only messages and edits, invite link; disappearing messages with Evolution API. The group name changes right in the chat info, like WhatsApp: a click on the name or its pencil, Enter saves and Esc cancels; the new name shows at once in the header and the info, the list follows when WhatsApp takes it, and if WhatsApp refuses it goes back with the reason. The group photo too, like WhatsApp Web and Inbox: a click on the big photo of the info opens View photo, Upload photo and Remove photo (where the WhatsApp server can remove it), and the new one shows at once; without permission to change it, the click only shows it. Each change leaves the WhatsApp notice in the chat, and changes made on the phone arrive with the updated WhatsApp server. If the line is not an admin, the admin settings show disabled with the reason, and when only admins can send messages the message field is replaced by "Only admins can send messages" (internal notes still work). Same settings in Inbox. Tested against a simulated gateway and the fake provider; not yet tried with real WhatsApp',
        'Nombre, descripción, foto, solo admins escriben y editan, link de invitación; mensajes temporales con Evolution API. El nombre del grupo se cambia ahí mismo, en la info del chat, como en WhatsApp: un clic en el nombre o en su lápiz, Enter guarda y Esc cancela; el nombre nuevo se ve enseguida en el encabezado y la info, la lista lo toma cuando WhatsApp lo acepta, y si WhatsApp no lo acepta vuelve el de antes con el motivo. La foto del grupo también, como en WhatsApp Web e Inbox: un clic en la foto grande de la info abre Ver foto, Subir foto y Sacar la foto (si el servidor de WhatsApp puede sacarla), y la nueva se ve enseguida; sin permiso para cambiarla, el clic solo la muestra. Cada cambio deja el aviso de WhatsApp en el chat, y los hechos en el teléfono llegan con el servidor de WhatsApp actualizado. Si la línea no es admin, los ajustes de admin se ven deshabilitados con el motivo, y cuando solo los admins escriben, en lugar del campo de mensaje dice "Solo los admins pueden enviar mensajes" (las notas internas siguen). Los mismos ajustes en Inbox. Probado contra un gateway simulado y el proveedor falso; falta probarlo con WhatsApp real',
        'Nome, descrição, foto, só admins escrevem e editam, link de convite; mensagens temporárias com Evolution API. O nome do grupo muda ali mesmo, nas informações da conversa, como no WhatsApp: um clique no nome ou no lápis, Enter salva e Esc cancela; o nome novo aparece na hora no cabeçalho e nas informações, a lista acompanha quando o WhatsApp aceita, e se o WhatsApp recusa volta o anterior com o motivo. A foto do grupo também, como no WhatsApp Web e no Inbox: um clique na foto grande das informações abre Ver foto, Enviar foto e Remover foto (quando o servidor do WhatsApp consegue remover), e a nova aparece na hora; sem permissão para mudar, o clique só mostra a foto. Cada mudança deixa o aviso do WhatsApp na conversa, e as feitas no celular chegam com o servidor do WhatsApp atualizado. Se a linha não é admin, as configurações de admin aparecem desabilitadas com o motivo, e quando só admins enviam mensagens, no lugar do campo de mensagem aparece "Somente admins podem enviar mensagens" (as notas internas continuam). As mesmas configurações no Inbox. Testado contra um gateway simulado e o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('group-templates', 'groups', ['Group templates with preset members', 'Plantillas de grupo con miembros fijos', 'Modelos de grupo com membros predefinidos'], 'partial', {
      detail: [
        'Fixed members and admins, name with variables, labels, settings and a welcome message; one group or many from a CSV. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Miembros y admins fijos, nombre con variables, etiquetas, ajustes y mensaje de bienvenida; un grupo o varios desde un CSV. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Membros e admins fixos, nome com variáveis, etiquetas, configurações e mensagem de boas-vindas; um grupo ou vários de um CSV. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),
    row('sync-groups', 'groups', ['Refresh groups and members from WhatsApp', 'Refrescar grupos y miembros desde WhatsApp', 'Atualizar grupos e membros pelo WhatsApp'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'] }),
    row('groups-table', 'groups', ['Groups table with columns, filters and sorting', 'Tabla de grupos con columnas, filtros y orden', 'Tabela de grupos com colunas, filtros e ordenação'], 'have', {
      detail: [
        'Pick the columns (group, zerosoft properties, HubSpot company properties, company owner, deal and deal stage), add your own, edit them in the cell (labels, status, zerosoft properties and HubSpot company properties, written to HubSpot), sort by any of them and filter by one, several or all numbers. A group that several of your numbers are in is one row that lists those numbers, with one HubSpot company, which you link, change or unlink right in the cell by searching HubSpot as you type (the Contacts table does the same with the HubSpot contact). The header and the name stay in place while you scroll, and arrow keys move between cells',
        'Elegís las columnas (del grupo, propiedades de zerosoft, de la empresa en HubSpot, dueño, negocio y etapa), agregás las tuyas, las editás en la celda (etiquetas, estado, propiedades de zerosoft y de la empresa en HubSpot, que se escriben en HubSpot), ordenás por cualquiera y filtrás por una, varias o todas las líneas. Un grupo en el que están varias de tus líneas es una sola fila que dice en cuáles está, con una sola empresa de HubSpot, que se vincula, cambia o desvincula en la misma celda buscando en HubSpot mientras escribís (la tabla de Contactos hace lo mismo con el contacto de HubSpot). La cabecera y el nombre quedan fijos al scrollear, y las flechas pasan de celda en celda',
        'Escolha as colunas (do grupo, propriedades do zerosoft, da empresa no HubSpot, dono, negócio e etapa), adicione as suas, edite na célula (etiquetas, status, propriedades do zerosoft e da empresa no HubSpot, gravadas no HubSpot), ordene por qualquer uma e filtre por uma, várias ou todas as linhas. Um grupo em que estão várias das suas linhas é uma só linha da tabela que mostra em quais está, com uma só empresa do HubSpot, que se vincula, troca ou desvincula na própria célula buscando no HubSpot enquanto você digita (a tabela de Contatos faz o mesmo com o contato do HubSpot). O cabeçalho e o nome ficam fixos ao rolar, e as setas passam de célula em célula',
      ],
    }),
    row('leave-join', 'groups', ['Join by invite and leave a group', 'Entrar por invitación y salir de un grupo', 'Entrar por convite e sair de um grupo'], 'partial', {
      detail: [
        'Join with the invite link, or with Join group on an invite card in a chat (after a confirmation), and the group arrives with its members; leaving keeps the history read only, with "You left" and the WhatsApp notice in place of the message field (internal notes still work), and being removed from the phone does the same. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Entrar con el link de invitación, o con Unirme al grupo en la tarjeta de una invitación en un chat (después de confirmar), trae el grupo con sus miembros; salir conserva el historial de solo lectura, con "Saliste" y el aviso de WhatsApp en lugar del campo de mensaje (las notas internas siguen), y que te saquen desde el teléfono hace lo mismo. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Entrar com o link de convite, ou com Entrar no grupo no cartão de um convite numa conversa (depois de confirmar), traz o grupo com os membros; sair mantém o histórico somente leitura, com "Você saiu" e o aviso do WhatsApp no lugar do campo de mensagem (as notas internas continuam), e ser removido pelo celular faz o mesmo. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),

    // Organización
    row('internal-contacts', 'organize', ['Internal contacts (your team and company numbers)', 'Contactos internos (el equipo y los números de la empresa)', 'Contatos internos (a equipe e os números da empresa)'], 'have', {
      detail: [
        'Admins mark teammates and company numbers as internal in Settings or from a contact info, and the numbers connected in Lines count as internal unless that rule is off; a contact can also be marked as not internal. What an internal contact writes counts as a reply from the team (the chat stops waiting and an open ticket gets its first response; adding a teammate also clears the groups where they had already replied), does not open keyword tickets and stays out of Reports. Internal shows next to their name in group messages and in the member list, and a filter separates one to one chats with them. The same list applies in Inbox. A number counts with or without the 9 (Argentina) or the 1 (Mexico), and WhatsApp\'s private ids (lid) count when the line\'s contacts tie them to that number.',
        'Los admins marcan a las personas del equipo y los números de la empresa como internos en Ajustes o desde la info de un contacto, y los números conectados en Lines cuentan como internos salvo que se apague esa regla; también se puede marcar a alguien como no interno. Lo que escribe un contacto interno cuenta como respuesta del equipo (el chat deja de esperar y un ticket abierto toma su primera respuesta; sumar a alguien también deja atendidos los grupos donde ya había respondido), no abre tickets por palabra clave y queda fuera de Reportes. Interno se ve al lado de su nombre en los mensajes de un grupo y en la lista de miembros, y un filtro separa los chats 1:1 con ellos. La misma lista vale en Inbox. Un número cuenta con o sin el 9 (Argentina) o el 1 (México), y los ids privados de WhatsApp (lid) cuentan cuando los contactos de la línea los unen a ese número.',
        'Os admins marcam as pessoas da equipe e os números da empresa como internos em Ajustes ou pelos dados de um contato, e os números conectados no Lines contam como internos a menos que essa regra seja desligada; também dá para marcar alguém como não interno. O que um contato interno escreve conta como resposta da equipe (a conversa deixa de esperar e um ticket aberto recebe a primeira resposta; adicionar alguém também deixa atendidos os grupos onde já tinha respondido), não abre tickets por palavra-chave e fica fora dos Relatórios. Interno aparece ao lado do nome nas mensagens de um grupo e na lista de membros, e um filtro separa as conversas 1:1 com eles. A mesma lista vale no Inbox. Um número conta com ou sem o 9 (Argentina) ou o 1 (México), e os ids privados do WhatsApp (lid) contam quando os contatos da linha os ligam a esse número.',
      ],
    }),
    row('labels', 'organize', ['Colored labels on chats', 'Etiquetas con color en chats', 'Etiquetas coloridas nos chats'], 'have', {
      detail: [
        'Each label has a name and a color, and shows in the chat list under the last message. In the Retro look, the labels of the open chat stay readable on the blue selection',
        'Cada etiqueta tiene nombre y color, y se ve en la lista de chats debajo del último mensaje. En el aspecto Retro, las etiquetas del chat abierto se siguen leyendo sobre la selección azul',
        'Cada etiqueta tem nome e cor, e aparece na lista de conversas embaixo da última mensagem. No visual Retrô, as etiquetas da conversa aberta continuam legíveis sobre a seleção azul',
      ],
    }),
    row('custom-properties', 'organize', ['Custom properties on chats and groups', 'Propiedades propias en chats y grupos', 'Propriedades próprias em chats e grupos'], 'have', {
      detail: [
        'Text, number, option, multi-select, date, checkbox, link, file and dependent dropdowns up to 3 levels; filters, list columns and CSV',
        'Texto, número, opción, multiselección, fecha, casilla, link, archivo y desplegables dependientes de hasta 3 niveles; filtros, columnas y CSV',
        'Texto, número, opção, seleção múltipla, data, caixa, link, arquivo e listas dependentes de até 3 níveis; filtros, colunas e CSV',
      ],
    }),
    row('contacts-crm', 'organize', ['Contacts', 'Contactos', 'Contatos'], 'better', {
      detail: [
        'Chats and groups link to CRM contacts and companies, with messages and tickets on the record. A Contacts section lists each person once across lines (phone and WhatsApp id joined), with their lines, groups, last message and HubSpot contact and company; create in HubSpot looks the phone up first and adds the contact to the company of their groups. Tested with the fake provider and a simulated HubSpot',
        'Chats y grupos se vinculan a contactos y empresas del CRM, con mensajes y tickets en la ficha. Una sección Contactos muestra cada persona una vez entre líneas (teléfono e id de WhatsApp unidos), con sus líneas, grupos, último mensaje y su contacto y empresa de HubSpot; crear en HubSpot busca el teléfono antes y suma el contacto a la empresa de sus grupos. Probado con el proveedor falso y un HubSpot simulado',
        'Chats e grupos se vinculam a contatos e empresas do CRM, com mensagens e tickets na ficha. Uma seção Contatos mostra cada pessoa uma vez entre linhas (telefone e id do WhatsApp unidos), com linhas, grupos, última mensagem e o contato e a empresa no HubSpot; criar no HubSpot busca o telefone antes e coloca o contato na empresa dos grupos dele. Testado com o provedor falso e um HubSpot simulado',
      ],
    }),
    row('favorites', 'organize', ['Favorites, like the WhatsApp list', 'Favoritos, como la lista de WhatsApp', 'Favoritos, como a lista do WhatsApp'], 'better', {
      competitorHas: false,
      detail: [
        'A Favorites tab in the chat list, next to Unread and Groups. Add or remove a chat or group from its ⋯ menu or the row menu; the whole team sees the same Favorites, and the same chat on several lines counts once. They stay in Lines and do not sync to the phone',
        'Una pestaña Favoritos en la lista de chats, al lado de No leídos y Grupos. Agregar o quitar un chat o grupo desde su menú ⋯ o el menú de la fila; todo el equipo ve los mismos Favoritos, y el mismo chat en varias líneas cuenta una vez. Quedan en Lines y no se sincronizan con el teléfono',
        'Uma aba Favoritos na lista de conversas, ao lado de Não lidas e Grupos. Adicionar ou remover uma conversa ou grupo pelo menu ⋯ ou pelo menu da linha; toda a equipe vê os mesmos Favoritos, e a mesma conversa em várias linhas conta uma vez. Ficam no Lines e não sincronizam com o celular',
      ],
    }),
    row('vip', 'organize', ['VIP people with their own tab', 'Personas VIP con su pestaña', 'Pessoas VIP com sua aba'], 'better', {
      competitorHas: false,
      detail: [
        'Mark the person of a one to one chat as VIP from its ⋯ menu or the row menu. The VIP tab, and the VIP filter in the panel, list their chats on every line, for the whole team. Groups are not marked',
        'Marcar como VIP a la persona de un chat 1:1 desde su menú ⋯ o el menú de la fila. La pestaña VIP, y el filtro VIP del panel, listan sus chats de todas las líneas, para todo el equipo. Los grupos no se marcan',
        'Marcar como VIP a pessoa de uma conversa 1:1 pelo menu ⋯ ou pelo menu da linha. A aba VIP, e o filtro VIP do painel, listam as conversas dela em todas as linhas, para toda a equipe. Os grupos não são marcados',
      ],
    }),
    row('saved-lists', 'organize', ['Saved chat lists', 'Listas guardadas de chats', 'Listas salvas de chats'], 'have', {
      detail: [
        'Filters by tab, label, type, assignee and property; shared or personal, in the sidebar and ⌘K, and as a broadcast audience',
        'Filtros por pestaña, etiqueta, tipo, asignado y propiedad; compartidas o personales, en el sidebar y ⌘K, y como audiencia de envíos',
        'Filtros por aba, etiqueta, tipo, responsável e propriedade; compartilhadas ou pessoais, na barra lateral e no ⌘K, e como público de envios',
      ],
    }),
    row('migrate-from-periskope', 'organize', ['Move from Periskope', 'Migrar de Periskope', 'Migrar do Periskope'], 'partial', {
      competitorHas: false,
      detail: [
        'With a Periskope API key: chat labels, assignee and custom properties (missing properties are created with their options), contact labels, tickets with status, priority, assignee and original date, and private notes with their author, on the chats already in Lines. Preview first; importing again does not duplicate; the key is not saved. Labels and quick replies also from CSV (Periskope has no API for quick replies), and chat labels and properties from any spreadsheet, with a preview of what changes in each chat. Built on the published Periskope API and tested against a simulated account; not yet tried with a real one',
        'Con una clave de API de Periskope: etiquetas, asignado y propiedades de los chats (las propiedades que faltan se crean con sus opciones), etiquetas de contactos, tickets con estado, prioridad, asignado y fecha original, y notas privadas con su autor, sobre los chats que ya están en Lines. Primero una vista previa; volver a importar no duplica; la clave no se guarda. Etiquetas y respuestas rápidas también por CSV (Periskope no tiene API de respuestas rápidas), y etiquetas y propiedades de los chats desde cualquier planilla, con una vista previa de qué cambia en cada chat. Hecho sobre la API publicada de Periskope y probado contra una cuenta simulada; falta probarlo con una real',
        'Com uma chave de API do Periskope: etiquetas, responsável e propriedades dos chats (as propriedades que faltam são criadas com as opções), etiquetas de contatos, tickets com status, prioridade, responsável e data original, e notas privadas com o autor, nos chats que já estão no Lines. Primeiro uma prévia; importar de novo não duplica; a chave não é salva. Etiquetas e respostas rápidas também por CSV (o Periskope não tem API de respostas rápidas), e etiquetas e propriedades das conversas a partir de qualquer planilha, com uma prévia do que muda em cada conversa. Feito sobre a API publicada do Periskope e testado contra uma conta simulada; falta testar com uma real',
      ],
    }),

    // Tickets
    row('ticket-from-message', 'tickets', ['Ticket from a message', 'Ticket desde un mensaje', 'Ticket a partir de uma mensagem'], 'have', { weight: 2 }),
    row('emoji-ticket', 'tickets', ['Ticket by emoji reaction', 'Ticket por reacción con emoji', 'Ticket por reação com emoji'], 'have', {
      weight: 2,
      detail: ['From Lines or from the phone, one ticket per message', 'Desde Lines o desde el teléfono, un ticket por mensaje', 'Pelo Lines ou pelo telefone, um ticket por mensagem'],
    }),
    row('keyword-ticket', 'tickets', ['Ticket by keyword', 'Ticket por palabra clave', 'Ticket por palavra-chave'], 'have'),
    row('ticket-fields', 'tickets', ['Status, priority, assignee and due time', 'Estado, prioridad, asignado y vencimiento', 'Status, prioridade, responsável e vencimento'], 'have'),
    row('sla', 'tickets', ['First response and resolution SLA', 'SLA de primera respuesta y resolución', 'SLA de primeira resposta e resolução'], 'have'),
    row('unanswered-flag', 'tickets', ['Flag unanswered messages', 'Marcar mensajes sin responder', 'Marcar mensagens sem resposta'], 'have', {
      weight: 2,
      detail: [
        'By time or with AI that tells questions from comments, with your own rules. A reply clears it on its own: sent from Lines, from the phone of any connected line, or by a teammate\'s number in a group (also when that reply arrives late from WhatsApp), and the open chat updates without reloading. A ticket or a click also clears it',
        'Por tiempo o con AI que separa preguntas de comentarios, con reglas propias. Una respuesta lo desmarca sola: desde Lines, desde el teléfono de cualquier línea conectada o del número de alguien del equipo en un grupo (también si esa respuesta llega tarde de WhatsApp), y el chat abierto se actualiza sin recargar. También lo desmarca un ticket o un clic',
        'Por tempo ou com IA que separa perguntas de comentários, com regras próprias. Uma resposta desmarca sozinha: pelo Lines, pelo telefone de qualquer linha conectada ou do número de alguém da equipe em um grupo (também se essa resposta chega atrasada do WhatsApp), e a conversa aberta se atualiza sem recarregar. Também desmarca com um ticket ou um clique',
      ],
    }),
    row('phone-replies-count', 'tickets', ['Replies from the phone count as answered', 'Lo respondido desde el teléfono cuenta como respuesta', 'O respondido pelo telefone conta como resposta'], 'better', { competitorHas: false }),
    row('sla-email', 'tickets', ['Email when an SLA is breached', 'Email cuando vence un SLA', 'Email quando um SLA vence'], 'have', {
      detail: [
        'To the assignee, the admins or other addresses, once per breach, plus webhooks and Flow',
        'A la persona asignada, los admins u otras direcciones, una vez por vencimiento, además de webhooks y Flow',
        'Para o responsável, os admins ou outros endereços, uma vez por vencimento, além de webhooks e Flow',
      ],
    }),
    row('ticket-custom-fields', 'tickets', ['Custom fields on tickets', 'Campos propios en tickets', 'Campos próprios em tickets'], 'have', {
      detail: [
        'Same field types as chats, required to close, filters and CSV export',
        'Los mismos tipos que en los chats, obligatorios al cerrar, filtros y export CSV',
        'Os mesmos tipos dos chats, obrigatórios para fechar, filtros e exportação CSV',
      ],
    }),
    row('remind-if-no-reply', 'tickets', ['Remind me if there is no reply', 'Recordame si no responde', 'Lembrar se não responder'], 'have', {
      detail: [
        'Like Front and the reminder of Inbox: a task from a chat or a message can be Only if they do not reply. If the chat writes after it was created, the task is marked done (Done: they replied) and nobody gets the reminder; in a group any member counts. Also from the API (unlessReply). Tested with the fake provider',
        'Como Front y el recordatorio de Inbox: una tarea desde un chat o un mensaje puede ser Solo si no responde. Si el chat escribe después de crearla, la tarea queda hecha (Hecha: respondió) y nadie recibe el aviso; en un grupo cuenta cualquier miembro. También desde la API (unlessReply). Probado con el proveedor falso',
        'Como o Front e o lembrete do Inbox: uma tarefa de uma conversa ou mensagem pode ser Só se não responder. Se a conversa escrever depois de criada, a tarefa fica concluída (Concluída: respondeu) e ninguém recebe o aviso; num grupo vale qualquer membro. Também pela API (unlessReply). Testado com o provedor falso',
      ],
    }),
    row('tasks-reminders', 'tickets', ['Tasks and reminders from a chat', 'Tareas y recordatorios desde el chat', 'Tarefas e lembretes pelo chat'], 'have', {
      detail: [
        'From any message, with an in-app and email reminder on time; they are CRM tasks too, with a link back to the chat, and the chat shows the CRM tasks of its contact or company',
        'Desde cualquier mensaje, con aviso en la app y por email a la hora; también son tareas del CRM, con link de vuelta al chat, y el chat muestra las tareas del CRM de su contacto o empresa',
        'De qualquer mensagem, com aviso no app e por email no horário; também são tarefas do CRM, com link de volta ao chat, e o chat mostra as tarefas do CRM do seu contato ou empresa',
      ],
    }),
    row('promise-reminder', 'tickets', ['Reminder for what you promised', 'Recordatorio de lo que prometiste', 'Lembrete do que você prometeu'], 'have', {
      competitorHas: false,
      detail: [
        'When your last message in a chat promises something for a date ("I will send it tomorrow", "te confirmo el viernes"), a card above the field shows the sentence and Remind me, which creates a chat task due that morning. Reads English, Spanish and Portuguese in the browser, skips questions and negations; the X hides it for that message. In a 1:1 chat whose last message is a promise from the other person, the card says They promised and the task is due at 5 PM that day. Idea from Superhuman Mail Home',
        'Cuando tu último mensaje en un chat promete algo para una fecha ("mañana te paso los planos", "I will send it on Friday"), una tarjeta arriba del campo muestra la frase y Recordarme, que crea una tarea del chat para esa mañana. Entiende español, inglés y portugués en el navegador, deja afuera preguntas y negaciones; la X la saca para ese mensaje. En un chat 1:1 cuyo último mensaje es una promesa de la otra persona, la tarjeta dice Te prometió y la tarea queda para las 17 de ese día. Idea del Home de Superhuman Mail',
        'Quando a sua última mensagem em uma conversa promete algo para uma data ("amanhã te mando", "I will send it on Friday"), um cartão acima do campo mostra a frase e Lembrar, que cria uma tarefa da conversa para aquela manhã. Entende português, espanhol e inglês no navegador, ignora perguntas e negações; o X esconde o cartão para essa mensagem. Numa conversa 1:1 cuja última mensagem é uma promessa da outra pessoa, o cartão diz Prometeram a você e a tarefa fica para as 17h desse dia. Ideia do Home do Superhuman Mail',
      ],
    }),

    // Envíos
    row('broadcast', 'broadcasts', ['Broadcast to many groups and chats', 'Envío a muchos grupos y chats', 'Envio para muitos grupos e chats'], 'partial', { detail: ['Tested against a simulated gateway; not yet tried with real WhatsApp', 'Probado contra un gateway simulado; falta probarlo con WhatsApp real', 'Testado contra um gateway simulado; falta testar com WhatsApp real'], weight: 2 }),
    row('check-numbers', 'broadcasts', ['Check which numbers in a list have WhatsApp', 'Comprobar qué números de una lista tienen WhatsApp', 'Verificar quais números de uma lista têm WhatsApp'], 'partial', {
      detail: [
        'Add by phone number in a new broadcast: paste up to 100 numbers, see which have WhatsApp on the chosen line without sending anything, copy the ones that do not and add the rest as recipients. Lines connected by QR with Evolution; WAHA and the Meta Cloud API do not offer it. Tested with the fake provider; not yet tried with real WhatsApp',
        'Agregar por número en un envío masivo: pegar hasta 100 números, ver cuáles tienen WhatsApp en la línea elegida sin mandar nada, copiar los que no y sumar el resto como destinatarios. Líneas conectadas por QR con Evolution; WAHA y la Cloud API de Meta no lo ofrecen. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Adicionar por número em um envio em massa: colar até 100 números, ver quais têm WhatsApp na linha escolhida sem enviar nada, copiar os que não têm e somar o resto como destinatários. Linhas conectadas por QR com Evolution; o WAHA e a Cloud API da Meta não oferecem isso. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('warmup', 'broadcasts', ['Warm-up advice for a newly linked number', 'Consejo de calentamiento para un número recién vinculado', 'Conselho de aquecimento para um número recém-vinculado'], 'better', {
      competitorHas: false,
      detail: [
        'For two weeks after a line is linked by QR, Numbers shows how many broadcast messages a day we suggest (20, then 50, then 100), and a new broadcast warns when it goes to more recipients than that. It is advice: nothing is blocked',
        'Durante dos semanas desde que se vincula una línea por QR, Números muestra cuántos mensajes masivos por día sugerimos (20, después 50, después 100), y un envío masivo nuevo avisa si va a más destinatarios. Es un consejo: no frena nada',
        'Durante duas semanas depois que uma linha é vinculada por QR, Números mostra quantas mensagens em massa por dia sugerimos (20, depois 50, depois 100), e um novo envio em massa avisa se vai para mais destinatários. É um conselho: nada é bloqueado',
      ],
    }),
    row('variables', 'broadcasts', ['Variables in the message', 'Variables en el mensaje', 'Variáveis na mensagem'], 'have'),
    row('throttle', 'broadcasts', ['Pace between messages', 'Ritmo entre mensajes', 'Ritmo entre mensagens'], 'have', {
      detail: ['Per broadcast and a cap per number', 'Por envío y un tope por número', 'Por envio e um teto por número'],
    }),
    row('scheduled', 'broadcasts', ['Scheduled messages', 'Mensajes programados', 'Mensagens agendadas'], 'have', {
      detail: [
        'Send later from the message box with options that fit the moment (working hours, Monday morning on a Friday) or a day and time from a calendar; the pending message stays in the chat, where you can send it now, change the time, edit or cancel it; one view lists them across chats. A voice note can be scheduled from the recording bar: it shows with its length and a play button, and goes out as a voice note (tested with the fake provider)',
        'Enviar más tarde desde el cuadro con opciones según el momento (horario de trabajo, el lunes a la mañana si es viernes) o un día y hora del calendario; el pendiente queda en el chat, donde se envía ahora, se le cambia la hora, se edita o se cancela; una vista los lista de todos los chats. Una nota de voz se programa desde la barra de grabación: se ve con su duración y un botón para escucharla, y sale como nota de voz (probado con el proveedor falso)',
        'Enviar mais tarde pela caixa com opções conforme o momento (horário comercial, segunda de manhã se for sexta) ou um dia e hora do calendário; a pendente fica na conversa, onde dá para enviar agora, mudar o horário, editar ou cancelar; uma tela lista as de todas as conversas. Uma mensagem de voz pode ser agendada pela barra de gravação: aparece com a duração e um botão para ouvir, e sai como mensagem de voz (testado com o provedor falso)',
      ],
    }),
    row('stop-on-reply', 'broadcasts', ['Cancel a scheduled message if the chat replies', 'Cancelar un programado si el chat responde', 'Cancelar uma agendada se a conversa responder'], 'better', {
      competitorHas: false,
      detail: [
        'Like sequences in Front: a Cancel if they reply box on each scheduled message, in the chat and in the list of all of them. A chat that writes after it was scheduled does not get it; sent to several chats, the others still do. In a group any member counts. Tested with the fake provider',
        'Como las secuencias de Front: la casilla Cancelar si responde en cada programado, en el chat y en la lista de todos. A un chat que escribe después de programarlo no le sale; si va a varios chats, a los demás sí. En un grupo cuenta cualquier miembro. Probado con el proveedor falso',
        'Como as sequências do Front: a caixa Cancelar se responder em cada agendada, na conversa e na lista de todas. Uma conversa que escreve depois do agendamento não recebe; se vai para várias, as outras recebem. Num grupo vale qualquer membro. Testado com o provedor falso',
      ],
    }),
    row('recurring', 'broadcasts', ['Recurring messages', 'Mensajes recurrentes', 'Mensagens recorrentes'], 'have', {
      detail: [
        'Daily, weekly by day, monthly or cron, with time zone and end date, to chats and groups; pause, edit and next runs visible; each run goes out with the broadcast pace',
        'Diario, semanal por días, mensual o cron, con zona horaria y fecha de fin, a chats y grupos; pausar, editar y próximas corridas a la vista; cada corrida sale con el ritmo de los envíos',
        'Diário, semanal por dias, mensal ou cron, com fuso e data de fim, para chats e grupos; pausar, editar e próximas execuções visíveis; cada execução sai no ritmo dos envios',
      ],
    }),
    row('delivery-log', 'broadcasts', ['Live status per recipient', 'Estado en vivo por destinatario', 'Status ao vivo por destinatário'], 'have'),
    row('polls', 'broadcasts', ['Polls in broadcasts', 'Encuestas en envíos', 'Enquetes nos envios'], 'partial', {
      detail: [
        'In chats, broadcasts and recurring messages, with live results and who voted (masked numbers for people who can’t see phones). Anyone who can see the chat votes as the line from the poll itself on WAHA lines (WEBJS and GOWS engines) and on lines connected by QR (Evolution, with our patch 0017: the vote is encrypted like WhatsApp Web and counts as confirmed when the server accepts it; if the server is not updated yet, the first vote goes back and the poll shows the note to vote from the phone). On sample lines the options show disabled with that note. Votes arrive from WAHA and from Evolution when the gateway decrypts them; the Meta Cloud API has no polls. Tested with the fake provider, a mocked WAHA and the vote encryption checked against Baileys; not yet tried with real WhatsApp',
        'En chats, envíos y recurrentes, con resultados en vivo y quién votó (números enmascarados para quien no ve teléfonos). Quien ve el chat vota como la línea desde la encuesta en las líneas WAHA (motores WEBJS y GOWS) y en las conectadas por QR (Evolution, con nuestro parche 0017: el voto se cifra como WhatsApp Web y queda confirmado cuando el servidor lo acepta; si el servidor todavía no está actualizado, el primer voto vuelve atrás y la encuesta muestra el aviso para votar desde el teléfono). En las líneas de ejemplo las opciones se ven deshabilitadas con ese aviso. Los votos llegan de WAHA y de Evolution cuando el gateway los descifra; la Cloud API de Meta no tiene encuestas. Probado con el proveedor falso, un WAHA simulado y el cifrado del voto comprobado contra Baileys; falta probarlo con WhatsApp real',
        'Em conversas, envios e recorrentes, com resultados ao vivo e quem votou (números mascarados para quem não vê telefones). Quem vê a conversa vota como a linha pela própria enquete nas linhas WAHA (motores WEBJS e GOWS) e nas conectadas por QR (Evolution, com o nosso patch 0017: o voto é cifrado como no WhatsApp Web e fica confirmado quando o servidor o aceita; se o servidor ainda não foi atualizado, o primeiro voto volta atrás e a enquete mostra o aviso para votar pelo celular). Nas linhas de exemplo as opções aparecem desativadas com esse aviso. Os votos chegam do WAHA e do Evolution quando o gateway os decifra; a Cloud API da Meta não tem enquetes. Testado com o provedor falso, um WAHA simulado e a cifragem do voto conferida com o Baileys; falta testar com WhatsApp real',
      ],
    }),
    row('no-send-credits', 'broadcasts', ['No per-seat send credits', 'Sin créditos de envío por licencia', 'Sem créditos de envio por licença'], 'better', { competitorHas: false }),

    // Automatización y AI
    row('rules-engine', 'automation', ['Automation rules on WhatsApp events', 'Reglas sobre eventos de WhatsApp', 'Regras sobre eventos de WhatsApp'], 'have', {
      detail: ['Flow triggers for message received and ticket created or updated, with no rule cap', 'Disparadores de Flow para mensaje recibido y ticket creado o actualizado, sin tope de reglas', 'Gatilhos do Flow para mensagem recebida e ticket criado ou atualizado, sem limite de regras'],
    }),
    row('send-action', 'automation', ['Send a WhatsApp message from an automation', 'Mandar un WhatsApp desde una automatización', 'Enviar um WhatsApp por uma automação'], 'have'),
    row('auto-messages', 'automation', ['Greeting and away messages per line', 'Mensajes de bienvenida y ausencia por línea', 'Mensagens de saudação e ausência por linha'], 'have', {
      detail: [
        'Like WhatsApp Business, in Settings › Quick replies: a greeting for people who write to the line for the first time or after 14 days without messages, and an away message always, outside business hours (per day, in your time zone) or between two dates, once per chat every 12 hours. Only 1:1 chats, never groups, internal contacts or blocked chats, and not if someone on the team already replied. The chat keeps waiting for the team, and the thread marks the message as automatic. Tested with the fake WhatsApp',
        'Como en WhatsApp Business, en Ajustes › Respuestas rápidas: una bienvenida para quien escribe a la línea por primera vez o después de 14 días sin mensajes, y un mensaje de ausencia siempre, fuera del horario de atención (por día, en tu zona horaria) o entre dos fechas, una vez por chat cada 12 horas. Solo chats 1:1, nunca grupos, contactos internos ni chats bloqueados, y no si alguien del equipo ya contestó. El chat sigue esperando al equipo y el hilo marca el mensaje como automático. Probado con el WhatsApp falso',
        'Como no WhatsApp Business, em Configurações › Respostas rápidas: uma saudação para quem escreve para a linha pela primeira vez ou depois de 14 dias sem mensagens, e uma mensagem de ausência sempre, fora do horário de atendimento (por dia, no seu fuso horário) ou entre duas datas, uma vez por conversa a cada 12 horas. Só conversas 1:1, nunca grupos, contatos internos nem conversas bloqueadas, e não se alguém da equipe já respondeu. A conversa continua esperando a equipe e o histórico marca a mensagem como automática. Testado com o WhatsApp falso',
      ],
    }),
    row('chat-link', 'automation', ['Chat link and QR code per line', 'Link y código QR para chatear por línea', 'Link e código QR para conversar por linha'], 'have', {
      detail: [
        'Like the short link in WhatsApp Business, in Settings › Quick replies: each line has its wa.me link, with an optional message that shows up already written (saved on the device), to copy or open, and a QR code to download as PNG',
        'Como el link corto de WhatsApp Business, en Ajustes › Respuestas rápidas: cada línea tiene su link wa.me, con un mensaje opcional que ya aparece escrito (guardado en el dispositivo), para copiar o abrir, y un código QR para descargar en PNG',
        'Como o link curto do WhatsApp Business, em Configurações › Respostas rápidas: cada linha tem o seu link wa.me, com uma mensagem opcional que já aparece escrita (salva no dispositivo), para copiar ou abrir, e um código QR para baixar em PNG',
      ],
    }),
    row('auto-assign', 'automation', ['Round-robin auto assignment', 'Asignación automática round-robin', 'Atribuição automática round-robin'], 'have', {
      detail: [
        'Rules by number, label or chat type that rotate among a team or some people who are online (online, away or offline status). A rule can hand the open chats of someone who goes offline to the people online',
        'Reglas por número, etiqueta o tipo de chat que rotan entre un equipo o algunas personas en línea (estado en línea, ausente o desconectado). Una regla puede pasar los chats abiertos de quien se desconecta a quienes están en línea',
        'Regras por número, etiqueta ou tipo de chat que revezam entre uma equipe ou algumas pessoas online (status online, ausente ou offline). Uma regra pode passar os chats abertos de quem fica offline para quem está online',
      ],
    }),
    row('ai-summary', 'automation', ['AI summary of a chat', 'Resumen AI de un chat', 'Resumo IA de um chat'], 'have', {
      detail: [
        "The AI tab of the chat panel catches you up since you last read the chat or over the last 24 hours, 7 or 30 days: a summary, open questions, pending commitments, suggested replies you insert into the message field (never sent) and the contact's mood. It uses only the messages you can see (your lines and labels, phones hidden if you don't see them, no internal notes) and saves nothing. With AI off in the workspace the tab says so. Tested with the fake model",
        'La pestaña IA del panel del chat te pone al día desde la última vez que lo leíste o con las últimas 24 horas, 7 o 30 días: un resumen, las preguntas sin responder, los compromisos pendientes, respuestas sugeridas que insertás en el campo (nunca se mandan) y el ánimo del contacto. Usa solo los mensajes que ves (tus líneas y etiquetas, teléfonos ocultos si no los ves, sin notas internas) y no guarda nada. Con la IA apagada en el workspace, la pestaña lo dice. Probado con el modelo falso',
        'A aba IA do painel da conversa coloca você em dia desde a última leitura ou com as últimas 24 horas, 7 ou 30 dias: um resumo, as perguntas sem resposta, os compromissos pendentes, respostas sugeridas que você insere no campo (nunca são enviadas) e o ânimo do contato. Usa só as mensagens que você vê (suas linhas e etiquetas, telefones ocultos se você não os vê, sem notas internas) e não salva nada. Com a IA desligada no workspace, a aba avisa. Testado com o modelo falso',
      ],
    }),
    row('ai-chat-tab', 'automation', ['AI tab in the chat: questions and proposed tickets', 'Pestaña IA del chat: preguntas y tickets propuestos', 'Aba IA da conversa: perguntas e tickets propostos'], 'partial', {
      detail: [
        "In the AI tab of the chat panel: ask about the chat (or tap a suggested question) and the answer uses only the latest messages you can see, with hidden phones kept hidden; answers stay in the tab and are not saved. The summary shows the mood of the contact and proposes follow-ups: you edit the title and notes, pick task, ticket or Track issue (in the Track team you choose, with a link back to the chat) and press Create, or dismiss it. Nothing is created until you approve it. On request, not automatic on every chat. Tested with the fake model",
        'En la pestaña IA del panel del chat: preguntá sobre el chat (o tocá una pregunta sugerida) y la respuesta usa solo los últimos mensajes que ves, con los teléfonos ocultos si los ves ocultos; las respuestas quedan en la pestaña y no se guardan. El resumen muestra el ánimo del contacto y propone seguimientos: editás el título y las notas, elegís tarea, ticket o issue de Track (en el team de Track que elijas, con un link al chat) y tocás Crear, o lo descartás. No se crea nada hasta que lo aprobás. A pedido, no automático en cada chat. Probado con el modelo falso',
        'Na aba IA do painel da conversa: pergunte sobre a conversa (ou toque numa pergunta sugerida) e a resposta usa só as últimas mensagens que você vê, com os telefones ocultos se você os vê ocultos; as respostas ficam na aba e não são salvas. O resumo mostra o ânimo do contato e propõe acompanhamentos: você edita o título e as notas, escolhe tarefa, ticket ou issue do Track (no time do Track que escolher, com um link para a conversa) e toca em Criar, ou descarta. Nada é criado até você aprovar. Sob demanda, não automático em cada conversa. Testado com o modelo falso',
      ],
    }),
    row('ai-agent', 'automation', ['AI agent that answers in chats and groups', 'Agente AI que responde en chats y grupos', 'Agente IA que responde em chats e grupos'], 'have', {
      detail: ['Any agent from Agents, with its knowledge, tools and handoff', 'Cualquier agente de Agents, con su conocimiento, herramientas y derivación', 'Qualquer agente do Agents, com seu conhecimento, ferramentas e transferência'],
    }),
    row('assistant-actions', 'automation', ['The assistant acts on chats, with your approval', 'El asistente actúa sobre los chats, con tu aprobación', 'O assistente age nas conversas, com a sua aprovação'], 'partial', {
      competitorHas: false,
      detail: [
        'Ask the assistant (⌘J) to find a chat, summarize it, draft a reply, assign it, add a label, close or archive it, add an internal note, create a task or a ticket, or schedule a WhatsApp message (one per chat for a broadcast), only on chats you can see. Every change comes as one card with what, where and the text; nothing changes until you click Confirm, and access is checked again then. A draft goes to the message field of the chat (never sent); a scheduled message needs the red button and is never sent right away. Tested with the fake model',
        'Pedile al asistente (⌘J) que encuentre un chat, lo resuma, escriba un borrador, lo asigne, le sume una etiqueta, lo cierre o lo archive, deje una nota interna, cree una tarea o un ticket, o programe un mensaje de WhatsApp (uno por chat para una difusión), solo en chats que ves. Cada cambio llega en una tarjeta con qué, dónde y el texto; nada cambia hasta que hacés clic en Confirmar, y ahí se vuelve a mirar el acceso. Un borrador va al campo del mensaje del chat (nunca se manda); un programado se confirma con el botón rojo y nunca sale en el acto. Probado con el modelo falso',
        'Peça ao assistente (⌘J) para encontrar uma conversa, resumi-la, escrever um rascunho, atribuí-la, adicionar uma etiqueta, fechá-la ou arquivá-la, deixar uma nota interna, criar uma tarefa ou um ticket, ou agendar uma mensagem de WhatsApp (uma por conversa para uma transmissão), só em conversas que você vê. Cada mudança chega num cartão com o quê, onde e o texto; nada muda até você clicar em Confirmar, e aí o acesso é conferido de novo. Um rascunho vai para o campo da mensagem da conversa (nunca é enviado); uma agendada pede o botão vermelho e nunca sai na hora. Testado com o modelo falso',
      ],
    }),
    row('folders-json', 'automation', ['Folders from a JSON or a spreadsheet with the assistant', 'Carpetas desde un JSON o una planilla con el asistente', 'Pastas a partir de um JSON ou de uma planilha com o assistente'], 'partial', {
      competitorHas: false,
      detail: [
        'Paste a JSON exported from another tool, or a spreadsheet (CSV or cells copied from Excel or Google Sheets with a folder column and a chat column), and the assistant plans your folders and which chats go in each, only with chats you can see. Chats already in another folder stay there unless you ask to move them; you confirm before anything changes. It cannot create chats that are not on a line yet. Tested with the fake model',
        'Pegá un JSON exportado de otra herramienta, o una planilla (CSV o celdas copiadas de Excel o Google Sheets con una columna de carpeta y una del chat), y el asistente arma el plan de tus carpetas y qué chats van en cada una, solo con los chats que ves. Los que ya están en otra carpeta se quedan ahí salvo que pidas moverlos; confirmás antes de que cambie algo. No puede crear chats que todavía no están en una línea. Probado con el modelo falso',
        'Cole um JSON exportado de outra ferramenta, ou uma planilha (CSV ou células copiadas do Excel ou do Google Sheets com uma coluna de pasta e uma da conversa), e o assistente monta o plano das suas pastas e quais conversas vão em cada uma, só com as conversas que você vê. As que já estão em outra pasta ficam lá a menos que você peça para movê-las; você confirma antes de qualquer mudança. Não consegue criar conversas que ainda não estão numa linha. Testado com o modelo falso',
      ],
    }),
    row('instant-reply', 'automation', ['Quick replies suggested by AI (Instant Reply)', 'Respuestas rápidas sugeridas por la IA (Instant Reply)', 'Respostas rápidas sugeridas pela IA (Instant Reply)'], 'have', {
      competitorHas: false,
      detail: [
        'When the last message is from the customer, click into the empty message field (or reach it with Tab) and three short replies show above it, in the language of the chat; in a group they answer the last message someone else wrote. Click one, or press the up arrow, move with the arrows and press Enter, and it goes into the field to edit before sending. Nothing is sent on its own, opening a chat does not ask for them, they are asked once per message and never in an internal note. Same as in Inbox. Tested with the fake model',
        'Cuando el último mensaje es del cliente, tocá el campo vacío (o llegá con Tab) y aparecen arriba tres respuestas cortas, en el idioma del chat; en un grupo responden al último mensaje que escribió otra persona. Hacé clic en una, o apretá la flecha arriba, movete con las flechas y apretá Enter, y queda en el campo para editarla antes de mandar. Nada sale solo, abrir un chat no las pide, se piden una vez por mensaje y nunca en una nota interna. Igual que en Inbox. Probado con el modelo falso',
        'Quando a última mensagem é do cliente, toque no campo vazio (ou chegue com Tab) e aparecem acima três respostas curtas, no idioma da conversa; num grupo elas respondem à última mensagem que outra pessoa escreveu. Clique em uma, ou aperte a seta para cima, mova-se com as setas e aperte Enter, e ela vai para o campo para editar antes de enviar. Nada é enviado sozinho, abrir uma conversa não as pede, são pedidas uma vez por mensagem e nunca numa nota interna. Igual ao Inbox. Testado com o modelo falso',
      ],
    }),
    row('ai-drafts', 'automation', ['AI drafts and translation of replies', 'Borradores y traducción AI de respuestas', 'Rascunhos e tradução IA de respostas'], 'have', {
      detail: [
        "Help me write: describe the message and it is drafted from the chat, quick replies and the chat agent's knowledge or public Docs. Review it before it reaches the message field, refine it (shorter, longer, tone, grammar, your own change), translate it to the customer's language, insert it and undo. Tested with the fake model",
        'Ayudame a escribir: describís el mensaje y se redacta con el chat, las respuestas rápidas y el conocimiento del agente del chat o las páginas públicas de Docs. Lo revisás antes de que llegue al campo del mensaje, lo ajustás (más corto, más largo, tono, gramática, un cambio propio), lo traducís al idioma del cliente, lo insertás y podés deshacer. Probado con el modelo falso',
        'Ajude-me a escrever: você descreve a mensagem e ela é redigida com a conversa, as respostas rápidas e o conhecimento do agente da conversa ou as páginas públicas do Docs. Você revisa antes de chegar ao campo da mensagem, ajusta (mais curto, mais longo, tom, gramática, uma mudança sua), traduz para o idioma do cliente, insere e pode desfazer. Testado com o modelo falso',
      ],
    }),

    // Integraciones
    row('crm-native', 'integrations', ['CRM link with timeline', 'Vínculo con el CRM y timeline', 'Vínculo com o CRM e timeline'], 'better', {
      weight: 2,
      detail: ['Native: the CRM record shows the WhatsApp messages and open tickets', 'Nativo: la ficha del CRM muestra los mensajes de WhatsApp y los tickets abiertos', 'Nativo: a ficha do CRM mostra as mensagens de WhatsApp e os tickets abertos'],
    }),
    row('hubspot', 'integrations', ['HubSpot: chats linked to companies and deals', 'HubSpot: chats vinculados a empresas y negocios', 'HubSpot: conversas vinculadas a empresas e negócios'], 'partial', {
      weight: 2,
      detail: [
        'Connect with a HubSpot service key or the token of an existing private app; link each chat or group to a HubSpot company, deal and contact, with a suggestion by phone number, a daily note on the linked records and an inbox filter. All the company properties (custom ones too) are imported and synced both ways, editable from a HubSpot panel on the chat that can be pinned next to the conversation, usable as inbox filters, and there is a view to link groups in bulk. Each person picks which company, contact and deal properties they see, and the panel shows every contact and deal property (custom ones too), editable from Lines. A 1:1 chat creates its HubSpot contact with one click, or by itself when it comes in (an opt-in setting), after checking the phone is not there yet. A chat or a Lines ticket creates a HubSpot ticket (subject, description, priority, pipeline and stage) associated with the linked company, contact and deal, and the Lines ticket keeps the link. A HubSpot workflow sends WhatsApp to the chats linked to its record, or to the phone of the contact, with the "Send a webhook" action (POST /api/v1/groups/hubspot/send). Linked contacts and deals that change in HubSpot are refreshed every minute and deleted ones are marked every hour; when HubSpot merges two companies, the groups move to the one that remains. Tested against a simulated HubSpot; not yet tried with a real account',
        'Se conecta con una service key de HubSpot o el token de una private app que ya existe; cada chat o grupo se vincula a una empresa, un negocio y un contacto de HubSpot, con sugerencia por teléfono, una nota diaria en los registros vinculados y un filtro en la bandeja. Todas las propiedades de la empresa (también las propias) se importan y se sincronizan en los dos sentidos, se editan desde un panel de HubSpot en el chat que se puede fijar al costado de la conversación, sirven como filtros de la bandeja, y hay una vista para vincular grupos de a muchos. Cada persona elige qué propiedades de la empresa, del contacto y del negocio ve, y el panel muestra todas las del contacto y del negocio (también las propias), editables desde Lines. Un chat 1:1 crea su contacto en HubSpot con un clic, o solo al entrar (un ajuste opcional), después de revisar que el teléfono no esté. Un chat o un ticket de Lines crea un ticket de HubSpot (asunto, descripción, prioridad, pipeline y etapa) asociado a la empresa, el contacto y el negocio vinculados, y el ticket de Lines guarda el link. Un workflow de HubSpot manda WhatsApp a los chats vinculados a su registro, o al teléfono del contacto, con la acción "Send a webhook" (POST /api/v1/groups/hubspot/send). Los contactos y negocios vinculados que cambian en HubSpot se refrescan cada minuto y los borrados se marcan cada hora; cuando HubSpot fusiona dos empresas, los grupos pasan a la que queda. Probado contra un HubSpot simulado; falta probarlo con una cuenta real',
        'Conecta com uma service key do HubSpot ou o token de um private app que já existe; cada conversa ou grupo se vincula a uma empresa, um negócio e um contato do HubSpot, com sugestão por telefone, uma nota diária nos registros vinculados e um filtro na caixa. Todas as propriedades da empresa (também as personalizadas) são importadas e sincronizadas nos dois sentidos, editadas em um painel do HubSpot na conversa que pode ficar fixo ao lado dela, usadas como filtros da caixa, e há uma visão para vincular grupos em massa. Cada pessoa escolhe quais propriedades da empresa, do contato e do negócio vê, e o painel mostra todas as do contato e do negócio (também as personalizadas), editáveis pelo Lines. Uma conversa 1:1 cria o contato no HubSpot com um clique, ou sozinha quando chega (um ajuste opcional), depois de conferir que o telefone ainda não está lá. Uma conversa ou um ticket do Lines cria um ticket do HubSpot (assunto, descrição, prioridade, pipeline e etapa) associado à empresa, ao contato e ao negócio vinculados, e o ticket do Lines guarda o link. Um workflow do HubSpot envia WhatsApp para os chats vinculados ao registro, ou para o telefone do contato, com a ação "Send a webhook" (POST /api/v1/groups/hubspot/send). Os contatos e negócios vinculados que mudam no HubSpot são atualizados a cada minuto e os apagados são marcados a cada hora; quando o HubSpot funde duas empresas, os grupos passam para a que fica. Testado contra um HubSpot simulado; falta testar com uma conta real',
      ],
    }),
    row('webhooks', 'integrations', ['Outgoing webhooks', 'Webhooks salientes', 'Webhooks de saída'], 'have', {
      detail: [
        '13 events (messages in and out, chat created, assigned and closed, members in and out, tickets, SLA, poll votes), HMAC signature, retries with backoff, delivery log and resend; Periskope also sends message edits, deletions and number status',
        '13 eventos (mensajes entrantes y salientes, chat creado, asignado y cerrado, miembros que entran y salen, tickets, SLA, votos), firma HMAC, reintentos con backoff, log de entregas y reenvío; Periskope además manda ediciones, borrados y estado del número',
        '13 eventos (mensagens recebidas e enviadas, chat criado, atribuído e fechado, membros que entram e saem, tickets, SLA, votos), assinatura HMAC, novas tentativas com backoff, log de entregas e reenvio; o Periskope também manda edições, exclusões e status do número',
      ],
    }),
    row('public-api', 'integrations', ['Public REST API', 'API REST pública', 'API REST pública'], 'have', {
      detail: [
        'Chats, messages (text, media, polls), groups, members and invite links, tickets, labels, numbers, broadcasts and recurring messages, with scoped API keys; no contacts or custom property endpoints yet',
        'Chats, mensajes (texto, media, encuestas), grupos, miembros y links de invitación, tickets, etiquetas, números, envíos y recurrentes, con API keys por scope; sin endpoints de contactos ni de propiedades por ahora',
        'Chats, mensagens (texto, mídia, enquetes), grupos, membros e links de convite, tickets, etiquetas, números, envios e recorrentes, com API keys por scope; sem endpoints de contatos nem de propriedades por enquanto',
      ],
    }),
    row('helpdesk-integrations', 'integrations', ['Freshdesk, Zoho, Slack and Zapier', 'Freshdesk, Zoho, Slack y Zapier', 'Freshdesk, Zoho, Slack e Zapier'], 'have', {
      detail: [
        'Slack channel alerts; Freshdesk and Zoho Desk tickets created from ours with status synced both ways (each workspace pastes its own keys, stored encrypted); Zapier through webhooks and the API, with no app in the Zapier directory',
        'Avisos en un canal de Slack; tickets de Freshdesk y Zoho Desk creados desde los nuestros con el estado sincronizado en los dos sentidos (cada workspace pega sus claves, guardadas cifradas); Zapier por webhooks y la API, sin app en el directorio de Zapier',
        'Avisos em um canal do Slack; tickets do Freshdesk e do Zoho Desk criados a partir dos nossos com status sincronizado nos dois sentidos (cada workspace cola suas chaves, guardadas criptografadas); Zapier por webhooks e a API, sem app no diretório do Zapier',
      ],
    }),
    row('mcp', 'integrations', ['MCP server', 'Servidor MCP', 'Servidor MCP'], 'have', {
      detail: [
        'The suite MCP (OAuth or an API key with MCP access) reaches every Lines operation by search and run, and every one that creates or changes something has its exact input schema (types, allowed values and limits), checked against the code by a test. Named tools for the most used: list chats, read messages, send a message or note, and assign or update a chat. Lines also has its own MCP endpoint for API keys, with 9 tools (chats, messages, send, polls, update a chat, labels and tickets). Periskope lists 56 named tools',
        'El MCP de la suite (OAuth o una API key con acceso al MCP) llega a todas las operaciones de Lines buscando y ejecutando, y cada una que crea o cambia algo tiene su esquema de entrada exacto (tipos, valores posibles y límites), chequeado contra el código por un test. Herramientas con nombre para lo más usado: listar chats, leer mensajes, mandar un mensaje o una nota y asignar o actualizar un chat. Lines tiene además su propio endpoint MCP para API keys, con 9 herramientas (chats, mensajes, mandar, encuestas, actualizar un chat, etiquetas y tickets). Periskope lista 56 herramientas con nombre',
        'O MCP da suíte (OAuth ou uma API key com acesso ao MCP) chega a todas as operações do Lines buscando e executando, e cada uma que cria ou muda algo tem o esquema de entrada exato (tipos, valores possíveis e limites), verificado contra o código por um teste. Ferramentas com nome para o mais usado: listar conversas, ler mensagens, enviar uma mensagem ou nota e atribuir ou atualizar uma conversa. O Lines tem também o próprio endpoint MCP para API keys, com 9 ferramentas (conversas, mensagens, enviar, enquetes, atualizar uma conversa, etiquetas e tickets). O Periskope lista 56 ferramentas com nome',
      ],
    }),

    // Permisos
    row('roles', 'admin', ['Admin and member roles', 'Roles admin y miembro', 'Papéis admin e membro'], 'have', {
      detail: ['Admins connect numbers and change rules; members work the inbox', 'Admins conectan números y cambian reglas; miembros atienden la bandeja', 'Admins conectam números e mudam regras; membros atendem a caixa'],
    }),
    row('member-connect-numbers', 'admin', ['Let a member connect numbers without being admin', 'Dejar que un miembro conecte números sin ser admin', 'Deixar um membro conectar números sem ser admin'], 'have', {
      detail: [
        'An admin turns on "Can connect numbers in Lines" for one member in Members and permissions. The member manages only the numbers they add, which start private. Covered by unit and e2e tests against the test provider; not yet tried by a real team',
        'Un admin le activa "Puede conectar números en Lines" a un miembro en Miembros y permisos. El miembro administra solo los números que agrega, que nacen privados. Cubierto con tests unitarios y e2e contra el proveedor de prueba; falta probarlo con un equipo real',
        'Um admin ativa "Pode conectar números no Lines" para um membro em Membros e permissões. O membro administra só os números que adiciona, que nascem privados. Coberto com testes unitários e e2e contra o provedor de teste; falta testar com uma equipe real',
      ],
    }),
    row('member-invite', 'admin', ['Let a member invite people to Lines', 'Dejar que un miembro invite gente a Lines', 'Deixar um membro convidar pessoas para o Lines'], 'have', {
      competitorHas: false,
      detail: [
        'An admin turns on "Can invite to Lines" for one member in Members and permissions. That member gets an Invite tab in the Lines settings (email or link); whoever joins comes in as a member with Lines only. Without the permission the tab is disabled with the reason. Every invite and every change of the permission goes to the change log. Covered by unit and e2e tests; not yet tried by a real team',
        'Un admin le activa "Puede invitar a Lines" a un miembro en Miembros y permisos. Ese miembro tiene la pestaña Invitar en los ajustes de Lines (email o link); quien entra lo hace como miembro y solo con Lines. Sin el permiso la pestaña se ve deshabilitada con el motivo. Cada invitación y cada cambio del permiso van al registro de cambios. Cubierto con tests unitarios y e2e; falta probarlo con un equipo real',
        'Um admin ativa "Pode convidar para o Lines" para um membro em Membros e permissões. Esse membro tem a aba Convidar nas configurações do Lines (email ou link); quem entra vem como membro e só com o Lines. Sem a permissão a aba aparece desabilitada com o motivo. Cada convite e cada mudança da permissão vão para o registro de alterações. Coberto com testes unitários e e2e; falta testar com uma equipe real',
      ],
    }),
    row('label-access', 'admin', ['Members see only chats with their labels', 'Miembros ven solo chats con sus etiquetas', 'Membros veem só chats com suas etiquetas'], 'have', {
      detail: [
        'Per label, who sees it; members also see the chats assigned to them; applies to inbox, search, Cmd+K, reports, export, API and MCP',
        'Por etiqueta, quién la ve; los miembros ven además los chats que tienen asignados; aplica en bandeja, búsqueda, Cmd+K, reportes, export, API y MCP',
        'Por etiqueta, quem a vê; os membros também veem os chats atribuídos a eles; vale na caixa, na busca, no Cmd+K, nos relatórios, no export, na API e no MCP',
      ],
    }),
    row('line-owner-visibility', 'admin', ['Line owner and who can see each line', 'Dueño de cada línea y quién la ve', 'Dono de cada linha e quem a vê'], 'have', {
      detail: [
        'Each line has an owner and can be limited to chosen people or teams; admins and the owner always see it. Lines can be put in groups (Sales, Operations) and a whole group given to people or teams, including the lines added to it later; the inbox selector lists lines under their group and filters by group. Chats, messages, search, Cmd+K, the API, MCP, CRM and notifications all follow it. Covered by unit tests; not yet tried by a real team',
        'Cada línea tiene un dueño y se puede limitar a personas o equipos elegidos; admins y dueño siempre la ven. Las líneas se pueden poner en grupos (Ventas, Operaciones) y darle un grupo entero a personas o equipos, también con las líneas que se sumen después; el selector de la bandeja lista las líneas debajo de su grupo y filtra por grupo. Chats, mensajes, búsqueda, Cmd+K, API, MCP, CRM y avisos la respetan. Cubierto con tests unitarios; falta probarlo con un equipo real',
        'Cada linha tem um dono e pode ser limitada a pessoas ou equipes escolhidas; admins e dono sempre a veem. As linhas podem ficar em grupos (Vendas, Operações) e um grupo inteiro pode ser dado a pessoas ou equipes, também com as linhas adicionadas depois; o seletor da caixa lista as linhas abaixo do grupo e filtra por grupo. Conversas, mensagens, busca, Cmd+K, API, MCP, CRM e avisos a respeitam. Coberto com testes unitários; falta testar com uma equipe real',
      ],
    }),
    row('masking', 'admin', ['Phone number masking', 'Ocultar números de teléfono', 'Ocultar números de telefone'], 'have', {
      detail: [
        'Per role (members, admins); hidden in the app, CSV export, API, MCP and push notifications',
        'Por rol (miembros, admins); ocultos en la app, el export CSV, la API, el MCP y las notificaciones',
        'Por papel (membros, admins); ocultos no app, no export CSV, na API, no MCP e nas notificações',
      ],
    }),
    row('ai-access', 'admin', ['Choose who can use AI on chats', 'Elegir quién usa la IA en los chats', 'Escolher quem usa a IA nas conversas'], 'have', {
      detail: [
        'Everyone, only the owner and admins, or nobody: covers the AI tab, Help me write, summary, translation, the daily digest and the assistant with Lines chats, and the server refuses them too',
        'Todos, solo el dueño y los admins, o nadie: vale para la pestaña IA, Ayudame a escribir, el resumen, la traducción, el resumen del día y el asistente con los chats de Lines, y el servidor también los rechaza',
        'Todos, só o dono e os admins, ou ninguém: vale para a aba IA, Me ajude a escrever, o resumo, a tradução, o resumo do dia e o assistente com as conversas do Lines, e o servidor também os recusa',
      ],
    }),
    row('encrypted-credentials', 'admin', ['Provider credentials encrypted at rest', 'Credenciales del proveedor cifradas', 'Credenciais do provedor criptografadas'], 'have'),
    row('audit-log', 'admin', ['Audit log per chat', 'Log de auditoría por chat', 'Log de auditoria por chat'], 'have', {
      detail: [
        'Who assigned, closed, labeled, renamed, exported, removed or changed members and tickets, from the app, API or MCP; in each chat and for the whole workspace, filterable by action and person',
        'Quién asignó, cerró, etiquetó, renombró, exportó, sacó o cambió miembros y tickets, desde la app, la API o el MCP; en cada chat y para todo el workspace, filtrable por acción y persona',
        'Quem atribuiu, fechou, etiquetou, renomeou, exportou, removeu ou mudou membros e tickets, pelo app, pela API ou pelo MCP; em cada chat e para todo o workspace, filtrável por ação e pessoa',
      ],
    }),

    // Reportes
    row('daily-brief', 'reports', ['Daily brief for each person', 'Resumen del día de cada persona', 'Resumo do dia de cada pessoa'], 'have', {
      competitorHas: false,
      detail: [
        'Off by default: turn it on in Settings › Notifications › Daily brief › Advanced. A card at the top of the inbox with what is waiting on you today: chats assigned to you waiting for a reply, unassigned groups without an answer, tickets close to their SLA, new tickets, your tasks for today and mentions in notes, only from chats you can see. Hide it until tomorrow, or get it by email every morning (Settings › Notifications); the card and the email carry counts and chat names only. On request, the card summarizes the chats of the day with AI: an overview and, per chat, what happened, what is pending and the mood of the contact, from the messages of today you can see (up to the 12 most recent chats, phones hidden if you see them hidden, no internal notes), not saved and not in the email. Tested with the fake model',
        'Arranca apagada: se prende en Ajustes › Avisos › Resumen del día › Avanzado. Una tarjeta arriba de la bandeja con lo que te espera hoy: chats asignados a vos que esperan respuesta, grupos sin asignar sin respuesta, tickets cerca de su SLA, tickets nuevos, tus tareas de hoy y menciones en notas, solo de chats que ves. Se oculta hasta mañana, o te llega por email cada mañana (Ajustes › Avisos); la tarjeta y el email llevan solo cuentas y nombres de chats. A pedido, la tarjeta resume con IA los chats del día: un panorama y, por chat, qué pasó, qué quedó pendiente y el ánimo del contacto, con los mensajes de hoy que ves (hasta los 12 chats más recientes, teléfonos ocultos si los ves ocultos, sin notas internas), sin guardarlo y sin mandarlo por email. Probado con el modelo falso',
        'Desligado por padrão: liga em Ajustes › Avisos › Resumo do dia › Avançado. Um cartão no topo da caixa com o que espera por você hoje: conversas atribuídas a você esperando resposta, grupos sem atribuição sem resposta, tickets perto do SLA, tickets novos, suas tarefas de hoje e menções em notas, só de conversas que você vê. Dá para ocultar até amanhã, ou receber por e-mail toda manhã (Ajustes › Avisos); o cartão e o e-mail levam só contagens e nomes de conversas. Sob demanda, o cartão resume com IA as conversas do dia: um panorama e, por conversa, o que aconteceu, o que ficou pendente e o ânimo do contato, com as mensagens de hoje que você vê (até as 12 conversas mais recentes, telefones ocultos se você os vê ocultos, sem notas internas), sem salvar e sem enviar por e-mail. Testado com o modelo falso',
      ],
    }),
    row('response-metrics', 'reports', ['Messages, active chats and first response time', 'Mensajes, chats activos y tiempo de primera respuesta', 'Mensagens, chats ativos e tempo de primeira resposta'], 'have', {
      detail: [
        'Median and 9 out of 10, per day and by how fast the reply was; chats waiting now by how long; new chats; received by weekday and hour',
        'Mediana y 9 de cada 10, por día y según qué tan rápido se respondió; chats esperando ahora según hace cuánto; chats nuevos; recibidos por día de la semana y hora',
        'Mediana e 9 em cada 10, por dia e pela rapidez da resposta; chats esperando agora por tempo de espera; chats novos; recebidas por dia da semana e hora',
      ],
    }),
    row('report-dashboard', 'reports', ['Dashboard with tabs, charts and comparison with the previous period', 'Tablero con pestañas, gráficos y comparación con el período anterior', 'Painel com abas, gráficos e comparação com o período anterior'], 'have', {
      detail: [
        'Overview, Conversations, Response, Team, Groups, Broadcasts, Tickets and tasks, Labels; each number shows its change against the same number of days before',
        'Resumen, Conversaciones, Respuesta, Equipo, Grupos, Envíos, Tickets y tareas, Etiquetas; cada número muestra el cambio contra la misma cantidad de días anteriores',
        'Resumo, Conversas, Resposta, Equipe, Grupos, Envios, Tickets e tarefas, Etiquetas; cada número mostra a variação contra a mesma quantidade de dias anteriores',
      ],
    }),
    row('ticket-metrics', 'reports', ['Ticket and resolution metrics', 'Métricas de tickets y resolución', 'Métricas de tickets e resolução'], 'have'),
    row('per-agent', 'reports', ['By person, by line, by group and by label', 'Por persona, por línea, por grupo y por etiqueta', 'Por pessoa, por linha, por grupo e por etiqueta'], 'have'),
    row('broadcast-metrics', 'reports', ['Broadcast delivery: sent, delivered, read and replied', 'Entrega de los envíos: enviados, entregados, leídos y respondidos', 'Entrega dos envios: enviadas, entregues, lidas e respondidas'], 'have'),
    row('report-filters', 'reports', ['Filter reports by line, assigned person, label and date range', 'Filtrar reportes por línea, persona asignada, etiqueta y rango', 'Filtrar relatórios por linha, responsável, etiqueta e período'], 'have', {
      detail: [
        '7, 30 or 90 days or any date range up to a year, in your time zone',
        '7, 30 o 90 días o cualquier rango de fechas de hasta un año, en tu zona horaria',
        '7, 30 ou 90 dias ou qualquer período de até um ano, no seu fuso horário',
      ],
    }),
    row('csv-export', 'reports', ['CSV export of chats, messages, tickets and each report tab', 'Export CSV de chats, mensajes, tickets y cada pestaña de los reportes', 'Exportar CSV de chats, mensagens, tickets e cada aba dos relatórios'], 'have'),
    row('export-chat', 'reports', ['Export a chat as text, like WhatsApp', 'Exportar un chat como texto, como WhatsApp', 'Exportar uma conversa como texto, como o WhatsApp'], 'have', {
      detail: [
        'Export chat in the menu of the open chat or of a chat in the list: a .txt in the WhatsApp format, without internal notes and with hidden numbers kept hidden. Admins only, recorded in the audit log. The same in Inbox',
        'Exportar chat en el menú del chat abierto o de un chat de la lista: un .txt con el formato de WhatsApp, sin las notas internas y con los números ocultos todavía ocultos. Solo admins, queda en el registro de auditoría. Lo mismo en Inbox',
        'Exportar conversa no menu da conversa aberta ou de uma conversa da lista: um .txt no formato do WhatsApp, sem as notas internas e com os números ocultos ainda ocultos. Só admins, fica no registro de auditoria. O mesmo no Inbox',
      ],
    }),

    row('scheduled-exports', 'reports', ['Scheduled exports by email', 'Exportaciones programadas por mail', 'Exportações agendadas por e-mail'], 'have', {
      detail: [
        'Settings › Exports: a CSV of chats, tickets or tasks by email every day, week or month at the chosen time, like Periskope scheduled exports. Admins pick which admins get it; each one gets what they can see in Lines when it goes out, and someone who stops being an admin stops getting it. Send now, edit and delete from the list, which shows the next run and how the last one went. The same CSVs download on the spot',
        'Ajustes › Exportaciones: un CSV de chats, tickets o tareas por mail cada día, semana o mes a la hora elegida, como las exportaciones programadas de Periskope. Los admins eligen a qué admins va; cada uno recibe lo que ve en Lines en el momento en que sale, y quien deja de ser admin deja de recibirla. Mandar ahora, editar y borrar desde la lista, que muestra la próxima corrida y cómo salió la última. Los mismos CSV se bajan en el momento',
        'Ajustes › Exportações: um CSV de conversas, tickets ou tarefas por e-mail todo dia, semana ou mês no horário escolhido, como as exportações agendadas do Periskope. Os admins escolhem para quais admins vai; cada um recebe o que vê no Lines no momento do envio, e quem deixa de ser admin deixa de receber. Enviar agora, editar e apagar pela lista, que mostra a próxima execução e como saiu a última. Os mesmos CSV podem ser baixados na hora',
      ],
    }),

    // Apps
    row('mobile-app', 'apps', ['Mobile app', 'App mobile', 'App mobile'], 'partial', {
      detail: [
        'Installable app (PWA, the same one as the CRM) on Android and iPhone with push notifications for assigned chats. It is not in the App Store or Google Play; Periskope has native apps',
        'App instalable (PWA, la misma del CRM) en Android y iPhone con notificaciones push de los chats asignados. No está en App Store ni Google Play; Periskope tiene apps nativas',
        'App instalável (PWA, o mesmo do CRM) no Android e no iPhone com notificações push dos chats atribuídos. Não está na App Store nem no Google Play; o Periskope tem apps nativos',
      ],
    }),
    row('desktop-app', 'apps', ['Desktop app', 'App de escritorio', 'App desktop'], 'partial', {
      detail: [
        'The installable app (PWA) in Chrome or Edge, with its own window and notifications. The zerosoft app for Mac and Windows shows up on /download with its first published release',
        'La app instalable (PWA) en Chrome o Edge, con ventana propia y avisos. La app de zerosoft para Mac y Windows aparece en /download con su primera versión publicada',
        'O app instalável (PWA) no Chrome ou Edge, com janela própria e avisos. O app do zerosoft para Mac e Windows aparece em /download com a primeira versão publicada',
      ],
    }),
    row('chat-lock', 'inbox', ['Lock a chat', 'Bloquear un chat', 'Trancar uma conversa'], 'partial', {
      detail: [
        'Like Chat lock in WhatsApp: from the chat menu, a chat leaves your list, search and counters and goes to Locked chats, at the top of the list, which opens only with your PIN (4 to 12 digits, saved as a hash, the same one in Inbox; 5 tries every 15 minutes). Opening a locked chat by its link asks for the PIN too, and its push notifications say neither who wrote nor what. The lock is yours: teammates still see a shared chat as usual. Forgot PIN unlocks every chat and deletes the PIN, without deleting messages. It uses a PIN of its own, not a passkey or Face ID, and notices of an assignment still show the chat name. Tested with the fake provider',
        'Como Bloquear chat de WhatsApp: desde el menú del chat, el chat sale de tu lista, de la búsqueda y de los contadores y va a Chats bloqueados, arriba de la lista, que se abre solo con tu PIN (de 4 a 12 dígitos, guardado con hash, el mismo que en Inbox; 5 intentos cada 15 minutos). Abrir un chat bloqueado por su link también pide el PIN, y sus avisos push no dicen quién escribió ni qué. El bloqueo es tuyo: el equipo sigue viendo un chat compartido como siempre. Olvidé el PIN desbloquea todos los chats y borra el PIN, sin borrar mensajes. Usa un PIN propio, no una passkey ni Face ID, y los avisos de una asignación siguen mostrando el nombre del chat. Probado con el proveedor falso',
        'Como Trancar conversa do WhatsApp: pelo menu da conversa, ela sai da sua lista, da busca e dos contadores e vai para Conversas trancadas, no topo da lista, que só abre com o seu PIN (de 4 a 12 dígitos, salvo com hash, o mesmo do Inbox; 5 tentativas a cada 15 minutos). Abrir uma conversa trancada pelo link também pede o PIN, e os avisos push não dizem quem escreveu nem o quê. A trava é sua: a equipe continua vendo uma conversa compartilhada como sempre. Esqueci o PIN destranca todas as conversas e apaga o PIN, sem apagar mensagens. Usa um PIN próprio, não uma passkey nem Face ID, e os avisos de uma atribuição continuam mostrando o nome da conversa. Testado com o provedor falso',
      ],
    }),
    row('wa-keyboard-settings', 'inbox', ['Keyboard settings: Enter sends, text to emoji, spell check', 'Ajustes del teclado: Enter manda, texto a emoji, ortografía', 'Ajustes do teclado: Enter envia, texto para emoji, ortografia'], 'have', {
      detail: [
        'Like Settings › Chats in WhatsApp Web, in Settings › Display › Keyboard: "Enter sends the message" (off, Enter adds a new line and you send with the button or ⌘/Ctrl+Enter), "Replace text with emoji" (:) becomes 🙂 as you type; :D or <3 after the space; off by default) and spell check. One setting per person for Lines and Inbox, in the chat box and in photo captions',
        'Como Ajustes › Chats de WhatsApp Web, en Ajustes › Visualización › Teclado: "Enter manda el mensaje" (apagado, Enter hace un renglón nuevo y se manda con el botón o con ⌘/Ctrl+Enter), "Reemplazar texto por emojis" (:) se vuelve 🙂 mientras escribís; :D o <3 después del espacio; apagado de entrada) y ortografía. Un ajuste por persona para Lines e Inbox, en el campo del chat y en el texto de las fotos',
        'Como Configurações › Conversas do WhatsApp Web, em Ajustes › Visualização › Teclado: "Enter envia a mensagem" (desligado, Enter cria uma nova linha e você envia com o botão ou com ⌘/Ctrl+Enter), "Substituir texto por emojis" (:) vira 🙂 enquanto você digita; :D ou <3 depois do espaço; desligado no início) e ortografia. Um ajuste por pessoa para Lines e Inbox, no campo da conversa e na legenda das fotos',
      ],
    }),
    row('wa-profile', 'inbox', ['Your WhatsApp profile: photo, name and about', 'Tu perfil de WhatsApp: foto, nombre e info', 'Seu perfil do WhatsApp: foto, nome e recado'], 'partial', {
      detail: [
        'Like Settings › Profile in WhatsApp Web, from Settings › Numbers, in the detail of each connected line: change the photo (cropped square in the browser, and it can be removed), the name (up to 25 characters) and the about (up to 139), each with its pencil; Enter saves and Esc leaves the edit. Read from and saved to the WhatsApp of that number. Tested with the fake provider; not yet tried with a real phone',
        'Como Ajustes › Perfil de WhatsApp Web, desde Ajustes › Números, en el detalle de cada línea conectada: cambiar la foto (se recorta cuadrada en el navegador y se puede sacar), el nombre (hasta 25 caracteres) y la info (hasta 139), cada uno con su lápiz; Enter guarda y Esc deja la edición. Se lee y se guarda en el WhatsApp de ese número. Probado con el proveedor falso; todavía no con un teléfono real',
        'Como Configurações › Perfil do WhatsApp Web, a partir de Ajustes › Números, no detalhe de cada linha conectada: mudar a foto (cortada quadrada no navegador, e pode ser removida), o nome (até 25 caracteres) e o recado (até 139), cada um com seu lápis; Enter salva e Esc sai da edição. Lido e salvo no WhatsApp desse número. Testado com o provedor falso; ainda não com um celular real',
      ],
    }),
    row('wa-blocked-contacts', 'inbox', ['Blocked contacts list', 'Lista de contactos bloqueados', 'Lista de contatos bloqueados'], 'partial', {
      detail: [
        'Like Settings › Privacy › Blocked contacts in WhatsApp, from Settings › Numbers › a line: who you blocked on that line, Unblock on each one, and Add blocked contact, which searches the line\'s 1:1 chats by name or number. WhatsApp doesn\'t share the phone\'s list with linked devices, so it shows who was blocked from zerosoft. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Como Ajustes › Privacidad › Contactos bloqueados de WhatsApp, desde Ajustes › Números › una línea: a quiénes bloqueaste en esa línea, Desbloquear en cada uno y Agregar contacto bloqueado, que busca entre los chats 1:1 de la línea por nombre o número. WhatsApp no le pasa la lista del teléfono a los dispositivos vinculados, así que muestra a quienes se bloqueó desde zerosoft. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Como Configurações › Privacidade › Contatos bloqueados do WhatsApp, em Ajustes › Números › uma linha: quem você bloqueou nessa linha, Desbloquear em cada um e Adicionar contato bloqueado, que pesquisa as conversas 1:1 da linha por nome ou número. O WhatsApp não passa a lista do celular para os dispositivos conectados, então mostra quem foi bloqueado pelo zerosoft. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),
    row('wa-privacy', 'inbox', ['Privacy: last seen, online, profile photo, about, groups and read receipts', 'Privacidad: última vez, en línea, foto, info, grupos y confirmaciones de lectura', 'Privacidade: visto por último, online, foto, recado, grupos e confirmações de leitura'], 'partial', {
      detail: [
        'Like Settings › Privacy in WhatsApp Web, from Settings › Numbers › a line: each setting with what is set now, its options one tap away, and read receipts as a switch. Each change goes to WhatsApp at once. "My contacts except" stays if it was set on the phone, but its list is picked there. Tested against a simulated gateway; not yet tried with real WhatsApp',
        'Como Ajustes › Privacidad de WhatsApp Web, desde Ajustes › Números › una línea: cada ajuste con lo que está puesto, sus opciones a un toque y las confirmaciones de lectura como interruptor. Cada cambio va a WhatsApp en el acto. "Mis contactos, excepto" queda si se puso en el teléfono, pero su lista se elige ahí. Probado contra un gateway simulado; falta probarlo con WhatsApp real',
        'Como Configurações › Privacidade do WhatsApp Web, em Ajustes › Números › uma linha: cada ajuste com o que está definido, suas opções a um toque e as confirmações de leitura como chave. Cada mudança vai para o WhatsApp na hora. "Meus contatos, exceto" fica se foi definido no celular, mas a lista é escolhida lá. Testado contra um gateway simulado; falta testar com WhatsApp real',
      ],
    }),
  ],
};

export default parity;
