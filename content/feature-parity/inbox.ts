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
 * Inbox contra Superhuman (correo), mirando también WhatsApp Web (chats) y la
 * app local inbox-zero que reemplaza. Lo probado solo con proveedores falsos
 * (WhatsApp por QR, Gmail, IA) queda como partial hasta pasarlo con cuentas
 * reales. Los ids son estables.
 */
const parity: ProductParity = {
  competitor: 'Superhuman',
  alsoCompared: ['WhatsApp Web', 'inbox-zero'],
  lastReviewed: '2026-12-07',
  areas: [
    { id: 'channels', label: loc(['Accounts', 'Cuentas', 'Contas']) },
    { id: 'triage', label: loc(['Triage', 'Ordenar', 'Triagem']) },
    { id: 'writing', label: loc(['Writing', 'Escribir', 'Escrita']) },
    { id: 'navigation', label: loc(['Keyboard and search', 'Teclado y búsqueda', 'Teclado e busca']) },
    { id: 'platform', label: loc(['Platform', 'Plataforma', 'Plataforma']) },
    { id: 'whatsapp', label: loc(['WhatsApp Web', 'WhatsApp Web', 'WhatsApp Web']) },
  ],
  rows: [
    // Cuentas
    row('gmail', 'channels', ['Gmail', 'Gmail', 'Gmail'], 'partial', {
      weight: 2,
      detail: [
        'Google sign-in, threads from the last 60 days and changes every two minutes. Received emails read as text (without their own formatting); replies and new emails go out formatted, with the account signature. Received attachments show in the email with type, name and size: download them, or open larger ones (over 4 MB) in Gmail. Replies and new emails carry attachments too (up to 10 files and 17 MB). Tested against a mocked Gmail API',
        'Entrar con Google, hilos de los últimos 60 días y cambios cada dos minutos. Los correos recibidos se leen como texto (sin su formato); las respuestas y los correos nuevos salen con formato y con la firma de la cuenta. Los adjuntos recibidos se ven en el correo con su tipo, nombre y tamaño: se bajan, o los más grandes (de más de 4 MB) se abren en Gmail. Las respuestas y los correos nuevos también llevan adjuntos (hasta 10 archivos y 17 MB). Probado contra la API de Gmail simulada',
        'Entrar com o Google, conversas dos últimos 60 dias e mudanças a cada dois minutos. Os e-mails recebidos são lidos como texto (sem a formatação deles); as respostas e os e-mails novos saem formatados, com a assinatura da conta. Os anexos recebidos aparecem no e-mail com tipo, nome e tamanho: dá para baixar, ou abrir no Gmail os maiores (acima de 4 MB). As respostas e os e-mails novos também levam anexos (até 10 arquivos e 17 MB). Testado contra a API do Gmail simulada',
      ],
    }),
    row('outlook', 'channels', ['Outlook and Microsoft 365', 'Outlook y Microsoft 365', 'Outlook e Microsoft 365'], 'partial', {
      detail: [
        'Microsoft sign-in, threads (Outlook conversations) of the inbox from the last 60 days and changes every two minutes. Done moves the email to the Archive folder in Outlook and back; read and unread stay the same on both sides. Received emails read as text, with their own formatting on request; received attachments download, larger ones (over 4 MB) open in Outlook on the web. Replies and new emails go out with the account signature and attachments (up to 10 files and 17 MB; files over 3 MB go up in parts). Bringing all your older mail, as Gmail does, is not there yet. Tested against a mocked Microsoft Graph; not yet tried with a real Microsoft 365 account',
        'Entrar con Microsoft, hilos (las conversaciones de Outlook) de la bandeja de los últimos 60 días y cambios cada dos minutos. Hecho mueve el correo a la carpeta Archivo de Outlook y lo trae de vuelta; leído y no leído quedan iguales en los dos lados. Los correos recibidos se leen como texto, y con su formato si se pide; los adjuntos recibidos se bajan, y los más grandes (de más de 4 MB) se abren en Outlook en la web. Las respuestas y los correos nuevos salen con la firma de la cuenta y adjuntos (hasta 10 archivos y 17 MB; los de más de 3 MB suben en partes). Traer todo el correo viejo, como con Gmail, todavía no está. Probado contra Microsoft Graph simulado; falta probarlo con una cuenta real de Microsoft 365',
        'Entrar com a Microsoft, conversas da caixa de entrada do Outlook dos últimos 60 dias e mudanças a cada dois minutos. Feito move o e-mail para a pasta Arquivo do Outlook e de volta; lido e não lido ficam iguais nos dois lados. Os e-mails recebidos são lidos como texto, e com a formatação deles se pedir; os anexos recebidos são baixados, e os maiores (acima de 4 MB) abrem no Outlook na web. As respostas e os e-mails novos saem com a assinatura da conta e anexos (até 10 arquivos e 17 MB; os acima de 3 MB sobem em partes). Trazer todo o e-mail antigo, como no Gmail, ainda não existe. Testado contra o Microsoft Graph simulado; falta testar com uma conta real do Microsoft 365',
      ],
    }),
    row('multi-account', 'channels', ['Several accounts', 'Varias cuentas', 'Várias contas'], 'partial', {
      detail: [
        'Several Gmail and Outlook accounts and up to three WhatsApp numbers in the same list (New message asks which email account to write from), each number with its own QR, sync again, unlink and remove. New chat and New message ask which number to write from, like Lines, and the list shows all numbers (each chat with the last digits of its number) or one; each new number brings its own history when it is linked. Importing a JSON from another inbox goes to the first number. Tested with the fake provider; not yet tried with two real numbers',
        'Varios Gmail y Outlook y hasta tres números de WhatsApp en la misma lista (Mensaje nuevo pregunta desde qué cuenta de correo escribir), cada número con su QR, volver a sincronizar, desvincular y quitar. Chat nuevo y Mensaje nuevo preguntan desde qué número escribir, como en Lines, y la lista muestra todos los números (cada chat con los últimos dígitos del suyo) o uno; cada número nuevo trae su historial al vincularlo. Importar un JSON de otra bandeja va al primer número. Probado con el proveedor falso; falta probarlo con dos números reales',
        'Vários Gmail e Outlook e até três números do WhatsApp na mesma lista (Nova mensagem pergunta de qual conta de e-mail escrever), cada número com seu QR, sincronizar de novo, desvincular e remover. Nova conversa e Nova mensagem perguntam de qual número escrever, como no Lines, e a lista mostra todos os números (cada conversa com os últimos dígitos do seu) ou um; cada número novo traz seu histórico ao ser vinculado. Importar um JSON de outra caixa vai para o primeiro número. Testado com o provedor falso; falta testar com dois números reais',
      ],
    }),
    row('whatsapp', 'channels', ['Personal WhatsApp by QR', 'WhatsApp personal por QR', 'WhatsApp pessoal por QR'], 'partial', {
      competitorHas: false,
      detail: [
        'Linked like WhatsApp Web on our WhatsApp server: text, photos, audio, documents of any type, groups, delivery ticks and recent history. Tested with the fake provider and in use with a real account',
        'Vinculado como WhatsApp Web en nuestro servidor de WhatsApp: texto, fotos, audios, documentos de cualquier tipo, grupos, tildes de entrega e historial reciente. Probado con el proveedor falso y en uso con una cuenta real',
        'Vinculado como o WhatsApp Web no nosso servidor de WhatsApp: texto, fotos, áudios, documentos de qualquer tipo, grupos, confirmações de entrega e histórico recente. Testado com o provedor falso e em uso com uma conta real',
      ],
    }),

    // Ordenar
    row('done', 'triage', ['Mark done (archive)', 'Marcar hecho (archivar)', 'Concluir (arquivar)'], 'have', {
      weight: 2,
      detail: [
        'E, from the list or the conversation. In Gmail it removes the thread from the inbox. On WhatsApp, sending a message brings the chat back to the list, like on the phone, except for chats set to Keep archived',
        'E, desde la lista o la conversación. En Gmail saca el hilo de la bandeja. En WhatsApp, mandar un mensaje devuelve el chat a la lista, como en el teléfono, salvo en los chats con Mantener archivado',
        'E, da lista ou da conversa. No Gmail tira a conversa da caixa. No WhatsApp, enviar uma mensagem devolve a conversa para a lista, como no celular, salvo nas conversas marcadas como Manter arquivada',
      ],
    }),
    row('snooze', 'triage', ['Snooze (remind me)', 'Posponer', 'Adiar'], 'have', {
      weight: 2,
      detail: [
        'H with options that fit the moment (tomorrow morning, this weekend…) or a day and time from a calendar. The chat waits in Archived (on the phone too) and comes back when the time is up. A new message brings it back early',
        'H con opciones según el momento (mañana a la mañana, este fin de semana…) o un día y hora del calendario. El chat espera en Archivados (también en el teléfono) y vuelve a la hora. Un mensaje nuevo lo trae antes',
        'H com opções conforme o momento (amanhã de manhã, neste fim de semana…) ou um dia e hora do calendário. A conversa espera em Arquivadas (no celular também) e volta na hora. Uma mensagem nova traz de volta antes',
      ],
    }),
    row('follow-up', 'triage', ['Remind me if there is no reply', 'Recordame si no contesta', 'Lembrar se não responder'], 'have', {
      detail: ['F. If they reply in the meantime the reminder clears by itself', 'F. Si contesta antes, el recordatorio se borra solo', 'F. Se responderem antes, o lembrete some sozinho'],
    }),
    row('splits', 'triage', ['Split inbox', 'Bandeja dividida (splits)', 'Caixa dividida (splits)'], 'have', {
      weight: 2,
      detail: [
        'Fixed views (to reply, waiting, unread, WhatsApp, email, groups, favorites, internal for your team) and your folders with rules by channel, kind and name. A VIP split: mark a person as VIP from the chat menu and the VIP tab lists their WhatsApp chats on any account and their emails. A Calendar split with a Gmail account: only the emails with a calendar invitation, with the .ics to download (also when it comes inside the message). No newsletter split',
        'Vistas fijas (por responder, esperando, no leídos, WhatsApp, correo, grupos, favoritos, internos de tu equipo) y tus carpetas con reglas por canal, tipo y nombre. Un split VIP: marcás a una persona como VIP desde el menú del chat y la pestaña VIP lista sus chats de WhatsApp de cualquier cuenta y sus correos. Un split Calendario con una cuenta de Gmail: solo los correos con una invitación de calendario, con el .ics para bajar (también cuando viene dentro del mensaje). Sin split de newsletters',
        'Visões fixas (para responder, aguardando, não lidos, WhatsApp, e-mail, grupos, favoritos, internos da sua equipe) e suas pastas com regras por canal, tipo e nome. Um split VIP: você marca uma pessoa como VIP pelo menu da conversa e a aba VIP lista as conversas de WhatsApp dela em qualquer conta e os e-mails dela. Um split Calendário com uma conta do Gmail: só os e-mails com um convite de calendário, com o .ics para baixar (também quando vem dentro da mensagem). Sem split de newsletters',
      ],
    }),
    row('folders', 'triage', ['Folders and subfolders', 'Carpetas y subcarpetas', 'Pastas e subpastas'], 'have', {
      detail: [
        'Nested folders in the sidebar that collapse, unread counts that add up to the parent, hold a chat (or a selection) and drop it on a folder with undo, and drag folders to sort or nest them. "No folder" at the top of the tree lists the chats that are in none, to file them. V and Alt+arrows from the keyboard',
        'Carpetas anidadas en la barra que se pliegan, no leídos que suben al padre, mantener apretado un chat (o una selección) y soltarlo en una carpeta con deshacer, y arrastrar carpetas para ordenarlas o anidarlas. "Sin carpeta" arriba del árbol lista los chats que no están en ninguna, para ordenarlos. V y Alt+flechas desde el teclado',
        'Pastas aninhadas na barra que recolhem, não lidos que sobem para a pasta mãe, segurar uma conversa (ou uma seleção) e soltar numa pasta com desfazer, e arrastar pastas para ordenar ou aninhar. "Sem pasta" no topo da árvore lista as conversas que não estão em nenhuma, para organizá-las. V e Alt+setas pelo teclado',
      ],
    }),
    row('auto-labels', 'triage', ['AI labels and auto-archive', 'Etiquetas por IA y archivado automático', 'Etiquetas por IA e arquivamento automático'], 'partial', {
      detail: [
        'A folder with a plain-language description sorts new email by itself, with skip inbox and mark as read. Labels show in the list and the thread, and taking an email out by hand sticks. Email only; tested with the test Gmail account and test AI',
        'Una carpeta con una descripción en lenguaje común ordena sola el correo nuevo, con saltear la bandeja y marcar leído. Las etiquetas se ven en la lista y en el hilo, y sacar un correo a mano queda así. Solo correo; probado con la cuenta de Gmail y la IA de prueba',
        'Uma pasta com uma descrição em linguagem comum organiza sozinha o e-mail novo, com pular a caixa de entrada e marcar como lido. As etiquetas aparecem na lista e na conversa, e tirar um e-mail à mão fica assim. Só e-mail; testado com a conta de Gmail e a IA de teste',
      ],
    }),
    row('bulk', 'triage', ['Act on several at once', 'Varios a la vez', 'Vários de uma vez'], 'have', {
      detail: ['X or Shift+click to select, then done, snooze or folder', 'X o Shift+clic para elegir, después hecho, posponer o carpeta', 'X ou Shift+clique para selecionar, depois concluir, adiar ou pasta'],
    }),
    row('undo', 'triage', ['Undo', 'Deshacer', 'Desfazer'], 'have', {
      detail: ['Z or the toast button undoes the last action', 'Z o el botón del aviso deshace lo último', 'Z ou o botão do aviso desfaz a última ação'],
    }),
    row('read-state', 'triage', ['Read and unread', 'Leído y no leído', 'Lido e não lido'], 'have', {
      detail: ['U. Mirrored in Gmail; on WhatsApp it stays in Inbox', 'U. Se refleja en Gmail; en WhatsApp queda en Inbox', 'U. Espelhado no Gmail; no WhatsApp fica no Inbox'],
    }),
    row('daily-brief', 'triage', ['Daily brief', 'Resumen del día', 'Resumo do dia'], 'have', {
      competitorHas: false,
      detail: [
        'A card at the top of the inbox with your chats to reply (internal contacts excluded), reminders due, groups with unread messages and mentions of you in groups, from your own Inbox only. Hide it until tomorrow, or get it by email every morning together with Lines (Settings › Notifications). On request, the card summarizes your WhatsApp chats of today with AI: an overview and, per chat, what happened, what is pending and the mood of the contact (up to the 12 most recent chats, not saved and not in the email; email threads stay out). Tested with the fake model',
        'Una tarjeta arriba de la bandeja con tus chats por responder (sin los contactos internos), recordatorios vencidos, grupos con mensajes sin leer y menciones a vos en grupos, solo de tu Inbox. Se oculta hasta mañana, o te llega por email cada mañana junto con Lines (Ajustes › Avisos). A pedido, la tarjeta resume con IA tus chats de WhatsApp de hoy: un panorama y, por chat, qué pasó, qué quedó pendiente y el ánimo del contacto (hasta los 12 chats más recientes, sin guardarlo y sin mandarlo por email; los hilos de correo quedan afuera). Probado con el modelo falso',
        'Um cartão no topo da caixa com suas conversas para responder (sem os contatos internos), lembretes vencidos, grupos com mensagens não lidas e menções a você em grupos, só do seu Inbox. Dá para ocultar até amanhã, ou receber por e-mail toda manhã junto com o Lines (Ajustes › Avisos). Sob demanda, o cartão resume com IA as suas conversas de WhatsApp de hoje: um panorama e, por conversa, o que aconteceu, o que ficou pendente e o ânimo do contato (até as 12 conversas mais recentes, sem salvar e sem enviar por e-mail; os fios de e-mail ficam de fora). Testado com o modelo falso',
      ],
    }),
    row('internal-contacts', 'triage', ['Internal contacts out of To reply', 'Contactos internos fuera de Por responder', 'Contatos internos fora de Por responder'], 'have', {
      competitorHas: false,
      detail: [
        'The workspace admins mark teammates and company numbers (the same list as Lines, also from a contact info or in Inbox Settings), and email addresses at the company domains count too. Chats with them stay in the inbox but not in To reply or Waiting on others, have their own Internal view, show Internal next to their name in groups and stay out of Analytics. Also with or without the 9 (Argentina) or the 1 (Mexico), and the assistant\'s list of chats to reply leaves them out too.',
        'Los admins del workspace marcan a las personas del equipo y los números de la empresa (la misma lista que Lines, también desde la info de un contacto o en Ajustes de Inbox), y cuentan también los correos de los dominios de la empresa. Los chats con ellos siguen en la bandeja pero no en Por responder ni en Esperando, tienen su vista Internos, muestran Interno al lado del nombre en los grupos y quedan fuera de Analítica. También con o sin el 9 (Argentina) o el 1 (México), y la lista de chats por responder del asistente también los deja afuera.',
        'Os admins do workspace marcam as pessoas da equipe e os números da empresa (a mesma lista do Lines, também pelos dados de um contato ou em Ajustes do Inbox), e os e-mails dos domínios da empresa também contam. As conversas com eles continuam na caixa mas não em Por responder nem em Esperando, têm sua vista Internos, mostram Interno ao lado do nome nos grupos e ficam fora da Análise. Também com ou sem o 9 (Argentina) ou o 1 (México), e a lista de conversas para responder do assistente também os deixa de fora.',
      ],
    }),
    row('pin-mute', 'triage', ['Pin and mute', 'Fijar y silenciar', 'Fixar e silenciar'], 'have', { competitorHas: false }),

    // Escribir
    row('send-later', 'writing', ['Send later', 'Enviar más tarde', 'Enviar mais tarde'], 'have', {
      weight: 2,
      detail: [
        'From the reply field, one message or a sequence where each one is its own bubble, with waits between them and a file (WhatsApp). Edit, send now or cancel. Sent by the server even with the tab closed. A voice note can be scheduled from the recording bar: it shows with its length and a play button, and goes out as a voice note (tested with the fake provider)',
        'Desde el campo, un mensaje o una secuencia donde cada uno es su burbuja, con esperas entre ellos y un archivo (WhatsApp). Editar, enviar ya o cancelar. Lo manda el servidor aunque cierres la pestaña. Una nota de voz se programa desde la barra de grabación: se ve con su duración y un botón para escucharla, y sale como nota de voz (probado con el proveedor falso)',
        'Pelo campo, uma mensagem ou uma sequência em que cada uma é sua bolha, com esperas entre elas e um arquivo (WhatsApp). Editar, enviar agora ou cancelar. O servidor envia mesmo com a aba fechada. Uma mensagem de voz pode ser agendada pela barra de gravação: aparece com a duração e um botão para ouvir, e sai como mensagem de voz (testado com o provedor falso)',
      ],
    }),
    row('snippets', 'writing', ['Snippets', 'Snippets', 'Snippets'], 'have', {
      detail: ['; and the shortcut (or / and the shortcut), with the chat name as a variable. Not shared with a team', '; y el atajo (o / y el atajo), con el nombre del chat como variable. Sin compartir con un equipo', '; e o atalho (ou / e o atalho), com o nome da conversa como variável. Sem compartilhar com uma equipe'],
    }),
    row('ai-write', 'writing', ['Write with AI', 'Escribir con IA', 'Escrever com IA'], 'partial', {
      weight: 2,
      detail: [
        'Help me write, in WhatsApp chats, email threads and New message: describe the message and it is drafted in your tone (learned from what you send) for that channel, with a subject on a new email. Review it before it reaches the field, refine it (shorter, longer, tone, grammar, your own change), translate it, insert it and undo. With text already typed it improves that text. The text streams in. Tested with the fake model',
        'Ayudame a escribir, en chats de WhatsApp, hilos de correo y Mensaje nuevo: describís el mensaje y se redacta con tu tono (aprendido de lo que enviás) para ese canal, con asunto en un correo nuevo. Lo revisás antes de que llegue al campo, lo ajustás (más corto, más largo, tono, gramática, un cambio propio), lo traducís, lo insertás y podés deshacer. Con texto ya escrito, mejora ese texto. El texto llega de a poco. Probado con el modelo falso',
        'Ajude-me a escrever, em conversas do WhatsApp, fios de e-mail e Nova mensagem: você descreve a mensagem e ela é redigida no seu tom (aprendido do que você envia) para esse canal, com assunto num e-mail novo. Você revisa antes de chegar ao campo, ajusta (mais curto, mais longo, tom, gramática, uma mudança sua), traduz, insere e pode desfazer. Com texto já escrito, melhora esse texto. O texto chega aos poucos. Testado com o modelo falso',
      ],
    }),
    row('dictation', 'writing', ['Dictation', 'Dictado', 'Ditado'], 'better', {
      competitorHas: false,
      detail: ['Voice dictation in any field (Alt+Space) and from the reply field', 'Dictado de Voice en cualquier campo (Alt+Espacio) y desde el campo de respuesta', 'Ditado do Voice em qualquer campo (Alt+Espaço) e pelo campo de resposta'],
    }),
    row('undo-send', 'writing', ['Undo send', 'Deshacer envío', 'Desfazer envio'], 'have', {
      detail: [
        'Off by default; pick 5, 10, 20 or 30 seconds in Settings › Display (per person, the same in Lines). A WhatsApp text shows in the chat right away and waits; a reply or an email waits with the text in the field. A bar above the field counts down with Undo (the text goes back to the field and nothing is sent), Send now, and Ctrl or ⌘+Z with the field empty. Files, voice notes and stickers send right away. Esc on the bar sends right away. Closing the tab while something waits asks first; if you leave anyway, an email does not go out and its text stays as the thread draft',
        'Apagado por defecto; elegí 5, 10, 20 o 30 segundos en Ajustes › Visualización (por persona, el mismo en Lines). Un texto de WhatsApp aparece en el chat ya y espera; una respuesta o un correo esperan con el texto en el campo. Una barra arriba del campo cuenta los segundos con Deshacer (el texto vuelve al campo y no sale nada), Enviar ya, y Ctrl o ⌘+Z con el campo vacío. Archivos, notas de voz y stickers salen al instante. Esc en la barra lo manda ya. Cerrar la pestaña con algo esperando pide confirmación; si igual te vas, un correo no sale y su texto queda como borrador del hilo',
        'Desligado por padrão; escolha 5, 10, 20 ou 30 segundos em Configurações › Exibição (por pessoa, o mesmo no Lines). Um texto de WhatsApp aparece na conversa na hora e espera; uma resposta ou um e-mail esperam com o texto no campo. Uma barra acima do campo conta os segundos com Desfazer (o texto volta para o campo e nada é enviado), Enviar agora, e Ctrl ou ⌘+Z com o campo vazio. Arquivos, notas de voz e figurinhas saem na hora. Esc na barra envia na hora. Fechar a aba com algo esperando pede confirmação; se você sair mesmo assim, um e-mail não sai e o texto fica como rascunho da conversa',
      ],
    }),
    row('read-receipts', 'writing', ['Email read receipts', 'Confirmación de lectura en correos', 'Confirmação de leitura em e-mails'], 'partial', {
      detail: [
        'Off by default; turn it on per Gmail account in Settings › Accounts, next to the signature. Replies, new emails and scheduled emails then carry a 1x1 image from zerosoft (a random token, nothing about you or your workspace in the link). The email in the thread shows Opened with the time since the first open (how many times and the last one on hover) or Not opened yet. Scanners, the first seconds after sending, a webmail image proxy right after sending, repeats within a minute and opens from the IP you sent from do not count. Known false opens: Apple Mail Privacy Protection loads images on arrival, and looking at your own Sent folder in Gmail after a few minutes counts. Blocked images never show an open. No alert when it is opened and no per-email switch yet. Tested with the fake Gmail',
        'Apagado por defecto; se prende por cuenta de Gmail en Ajustes › Cuentas, al lado de la firma. Las respuestas, los correos nuevos y los programados llevan entonces una imagen de 1x1 de zerosoft (un token al azar, nada tuyo ni de tu workspace en el link). El correo en el hilo muestra Abierto con el tiempo desde la primera apertura (cuántas veces y la última al pasar el mouse) o Sin abrir todavía. No cuentan los scanners, los primeros segundos después de mandarlo, el proxy de imágenes de un webmail justo después de mandarlo, las repeticiones dentro de un minuto ni las aperturas desde la IP desde la que lo mandaste. Aperturas falsas conocidas: la Protección de privacidad de Apple Mail carga las imágenes al recibir el correo, y mirar tu carpeta de Enviados en Gmail pasados unos minutos cuenta. Con las imágenes bloqueadas no se ve la apertura. Todavía sin aviso cuando se abre ni interruptor por correo. Probado con el Gmail falso',
        'Desligado por padrão; liga-se por conta do Gmail em Configurações › Contas, ao lado da assinatura. As respostas, os e-mails novos e os agendados passam a levar uma imagem de 1x1 do zerosoft (um token aleatório, nada seu nem do seu workspace no link). O e-mail na conversa mostra Aberto com o tempo desde a primeira abertura (quantas vezes e a última ao passar o mouse) ou Ainda não aberto. Não contam scanners, os primeiros segundos depois do envio, o proxy de imagens de um webmail logo depois do envio, repetições dentro de um minuto nem aberturas do IP de onde você enviou. Aberturas falsas conhecidas: a Proteção de Privacidade do Apple Mail carrega as imagens ao receber o e-mail, e olhar sua pasta de Enviados no Gmail depois de alguns minutos conta. Com as imagens bloqueadas a abertura não aparece. Ainda sem aviso quando é aberto nem chave por e-mail. Testado com o Gmail falso',
      ],
    }),
    row('rich-email', 'writing', ['Formatting, signatures and attachments', 'Formato, firmas y adjuntos', 'Formatação, assinaturas e anexos'], 'partial', {
      detail: [
        'Bold, italic, links and lists from buttons or ⌘B / ⌘I, sent as a formatted email with a plain-text copy. A signature per Gmail account, added at the end of replies and new emails. Attachments: see and download the ones you receive, and send files with a reply or a new email. Received emails show with their own formatting in an isolated frame (no scripts, outside images only after Load images; images that come inside the email, like a signature logo, show right away), or as text',
        'Negrita, cursiva, links y listas con botones o ⌘B / ⌘I, que salen como correo con formato y una copia en texto. Una firma por cuenta de Gmail, al final de las respuestas y los correos nuevos. Adjuntos: ver y bajar los que llegan, y mandar archivos con una respuesta o un correo nuevo. Los correos recibidos se ven con su formato en un marco aislado (sin scripts, las imágenes de afuera solo con Cargar imágenes), o como texto',
        'Negrito, itálico, links e listas com botões ou ⌘B / ⌘I, enviados como e-mail formatado com uma cópia em texto. Uma assinatura por conta do Gmail, no fim das respostas e dos e-mails novos. Anexos: ver e baixar os que chegam, e enviar arquivos com uma resposta ou um e-mail novo. Os e-mails recebidos aparecem com a formatação deles em um quadro isolado (sem scripts, imagens externas só com Carregar imagens), ou como texto',
      ],
    }),

    // Teclado y búsqueda
    row('shortcuts', 'navigation', ['Keyboard shortcuts', 'Atajos de teclado', 'Atalhos de teclado'], 'have', {
      weight: 2,
      detail: [
        'J, K, E, H, F, R, C, U, P, V, X, Z, /, g + letter and ? for the list. Also the WhatsApp Web ones on the open chat (Ctrl+Alt+Shift+U, P, E, M and F, Ctrl+Alt+/, Ctrl+Alt+N and Ctrl+Alt+Tab), also while typing',
        'J, K, E, H, F, R, C, U, P, V, X, Z, /, g + letra y ? para la lista. También los de WhatsApp Web sobre el chat abierto (Ctrl+Alt+Shift+U, P, E, M y F, Ctrl+Alt+/, Ctrl+Alt+N y Ctrl+Alt+Tab), también mientras escribís',
        'J, K, E, H, F, R, C, U, P, V, X, Z, /, g + letra e ? para a lista. Também os do WhatsApp Web na conversa aberta (Ctrl+Alt+Shift+U, P, E, M e F, Ctrl+Alt+/, Ctrl+Alt+N e Ctrl+Alt+Tab), também enquanto você digita',
      ],
    }),
    row('command', 'navigation', ['Command palette', 'Paleta de comandos', 'Paleta de comandos'], 'have', {
      detail: [
        'Cmd+K finds your chats and Inbox views across the suite. With a chat open it lists the actions of that chat first, the same as the / menu of its message field (done, snooze, remind, folder, read, pin, archive, mute with its options, info, rename, attach) plus Search messages, with their shortcuts',
        'Cmd+K encuentra tus chats y vistas de Inbox en toda la suite. Con un chat abierto muestra primero las acciones de ese chat, las mismas del menú / de su campo de mensaje (hecho, posponer, recordar, carpeta, leído, fijar, archivar, silenciar con sus opciones, info, renombrar, adjuntar) y Buscar mensajes, con sus atajos',
        'Cmd+K encontra suas conversas e visões do Inbox em toda a suíte. Com uma conversa aberta mostra primeiro as ações dessa conversa, as mesmas do menu / do campo de mensagem (feito, adiar, lembrar, pasta, lida, fixar, arquivar, silenciar com suas opções, dados, renomear, anexar) e Pesquisar mensagens, com seus atalhos',
      ],
    }),
    row('search', 'navigation', ['Search', 'Búsqueda', 'Busca'], 'have', {
      detail: [
        'Full-text search over every message (text, transcribed audio, file names and senders) with highlighted results that jump to the message, plus from:, in:, has:, before: and after: filters. Also from Cmd+K. The field has the magnifier on the left, like WhatsApp Web and Lines',
        'Texto completo en todos los mensajes (texto, audios transcriptos, nombres de archivo y quién escribió), con resultados resaltados que llevan al mensaje y filtros from:, in:, has:, before: y after:. También desde Cmd+K. El campo lleva la lupa a la izquierda, como WhatsApp Web y Lines',
        'Texto completo em todas as mensagens (texto, áudios transcritos, nomes de arquivo e quem escreveu), com resultados destacados que levam à mensagem e filtros from:, in:, has:, before: e after:. Também pelo Cmd+K. O campo tem a lupa à esquerda, como o WhatsApp Web e o Lines',
      ],
    }),
    row('contact-context', 'navigation', ['Context about the person', 'Contexto de la persona', 'Contexto da pessoa'], 'have', {
      detail: [
        'An email thread opens a panel about the other person: address, their company (name, what it does, size, city and its social links, read from its website), the LinkedIn, X, GitHub or Calendly links and phone from the signature of their emails (the phone opens a WhatsApp chat), emails each way and since when, and the other threads with them. Notes and CRM tabs (suggested by email address), like the info panel of a WhatsApp chat. Without a people-data provider, so the panel has no photo or job title for the person',
        'Un hilo de correo abre un panel sobre la otra persona: dirección, su empresa (nombre, a qué se dedica, tamaño, ciudad y sus redes, leídos de su sitio), los links de LinkedIn, X, GitHub o Calendly y el teléfono de la firma de sus correos (el teléfono abre un chat de WhatsApp), los correos de cada lado y desde cuándo, y los otros hilos con ella. Pestañas Notas y CRM (sugerido por la dirección), como el panel de info de un chat de WhatsApp. Sin un proveedor de datos de personas: el panel no tiene la foto ni el cargo de la persona',
        'Uma conversa de e-mail abre um painel sobre a outra pessoa: endereço, a empresa (nome, o que faz, tamanho, cidade e as redes, lidos do site), os links de LinkedIn, X, GitHub ou Calendly e o telefone da assinatura dos e-mails (o telefone abre uma conversa no WhatsApp), os e-mails de cada lado e desde quando, e as outras conversas com ela. Abas Notas e CRM (sugerido pelo endereço), como o painel de dados de uma conversa do WhatsApp. Sem um provedor de dados de pessoas: o painel não tem a foto nem o cargo da pessoa',
      ],
    }),
    row('wa-contacts', 'navigation', ['Contacts list', 'Lista de contactos', 'Lista de contatos'], 'partial', {
      detail: [
        'Contacts lists each person of your WhatsApp accounts once (phone and WhatsApp id joined), with their accounts, groups and last message, filters by account and chat, and their HubSpot contact and company from the workspace connection. A 1:1 chat shows the HubSpot contact, its company and its deal with the properties you pick for each, creates the contact with one click or by itself for new chats (opt-in), and opens the HubSpot panel, which can stay pinned next to the chat. Tested with the fake provider and a simulated HubSpot',
        'Contactos muestra cada persona de tus cuentas de WhatsApp una vez (teléfono e id de WhatsApp unidos), con sus cuentas, grupos y último mensaje, filtros por cuenta y por chat, y su contacto y empresa de HubSpot de la conexión del workspace. Un chat 1:1 muestra el contacto de HubSpot, su empresa y su negocio con las propiedades que elijas para cada uno, crea el contacto con un clic o solo para los chats nuevos (opcional) y abre el panel de HubSpot, que puede quedar fijo al lado del chat. Probado con el proveedor falso y un HubSpot simulado',
        'Contatos mostra cada pessoa das suas contas de WhatsApp uma vez (telefone e id do WhatsApp unidos), com contas, grupos e última mensagem, filtros por conta e por chat, e o contato e a empresa no HubSpot da conexão do workspace. Uma conversa 1:1 mostra o contato do HubSpot, a empresa e o negócio dele com as propriedades que você escolher para cada um, cria o contato com um clique ou sozinha para conversas novas (opcional) e abre o painel do HubSpot, que pode ficar fixo ao lado da conversa. Testado com o provedor falso e um HubSpot simulado',
      ],
    }),
    row('calendar', 'navigation', ['Calendar in the inbox', 'Calendario en la bandeja', 'Calendário na caixa'], 'partial', {
      detail: [
        'An Agenda button next to the search shows your day, day by day: the Google Calendar or Outlook you connected in Cal and the Cal bookings you host, with the video call link, and all-day events on top (until when, if they last several days). With nothing open, the agenda sits in the right pane. An email with an invitation shows a card with when and where, the events it overlaps and Yes, Maybe and No, which answer in that calendar. Only you see yours. Share availability (the + menu of a chat, next to the reply field of an email, or /availability) lists the free times of your next working days, from 9:00 to 18:00 without what is busy in those calendars and your Cal bookings; pick some and Insert puts them in the field as text with your time zone, nothing is sent on its own. If a calendar does not answer in time, the times show anyway with a notice and Try again. Tested with a simulated Google Calendar; answering in Outlook is untested',
        'Un botón Agenda al lado de la búsqueda muestra tu día, día por día: el Google Calendar o el Outlook que conectaste en Cal y las reservas de Cal que atendés, con el link de la videollamada, y arriba los eventos de todo el día (hasta cuándo, si duran varios días). Sin nada abierto, la agenda está en el panel de la derecha. Un correo con una invitación muestra una tarjeta con cuándo y dónde, los eventos con los que se pisa y Sí, Quizás y No, que responden en ese calendario. Solo vos ves la tuya. Compartir disponibilidad (el menú + de un chat, al lado del campo de respuesta de un correo o /disponibilidad) muestra los horarios libres de tus próximos días hábiles, de 9 a 18 sin lo ocupado en esos calendarios ni tus reservas de Cal; elegís algunos e Insertar los pone en el campo como texto con tu zona horaria, sin mandar nada solo. Si un calendario no contesta a tiempo, los horarios se muestran igual con un aviso y Reintentar. Probado con un Google Calendar simulado; responder en Outlook no está probado',
        'Um botão Agenda ao lado da busca mostra o seu dia, dia a dia: o Google Agenda ou o Outlook que você conectou no Cal e as reservas do Cal que você atende, com o link da videochamada, e em cima os eventos de dia inteiro (até quando, se duram vários dias). Sem nada aberto, a agenda fica no painel da direita. Um e-mail com convite mostra um cartão com quando e onde, os eventos com que coincide e Sim, Talvez e Não, que respondem nessa agenda. Só você vê a sua. Compartilhar disponibilidade (o menu + de uma conversa, ao lado do campo de resposta de um e-mail ou /disponibilidade) mostra os horários livres dos seus próximos dias úteis, das 9 às 18 sem o que está ocupado nessas agendas nem suas reservas do Cal; você escolhe alguns e Inserir coloca no campo como texto com o seu fuso horário, sem enviar nada sozinho. Se uma agenda não responde a tempo, os horários aparecem mesmo assim com um aviso e Tentar de novo. Testado com um Google Agenda simulado; responder no Outlook não foi testado',
      ],
    }),

    // Plataforma
    row('mobile', 'platform', ['Mobile apps', 'Apps móviles', 'Apps móveis'], 'partial', {
      detail: [
        'The web app works at phone width, one panel at a time, and installs as the zerosoft app (PWA) with notifications for new WhatsApp messages (Settings › Notifications; muted chats do not notify). Tested with a simulated push service. No native app',
        'La web funciona en el teléfono, un panel por vez, y se instala como la app de zerosoft (PWA) con avisos de los mensajes nuevos de WhatsApp (Ajustes › Avisos; los chats silenciados no avisan). Probado con un servicio de push simulado. Sin app nativa',
        'A web funciona no celular, um painel por vez, e se instala como o app do zerosoft (PWA) com notificações das mensagens novas do WhatsApp (Ajustes › Notificações; conversas silenciadas não avisam). Testado com um serviço de push simulado. Sem app nativo',
      ],
    }),
    row('insights', 'platform', ['Inbox analytics', 'Analítica del Inbox', 'Análise do Inbox'], 'have', {
      detail: [
        'Received and sent per day by channel (WhatsApp, email, groups), your first response time, chats to reply and waiting, done and archived, when messages arrive. Only you see it',
        'Recibidos y enviados por día y canal (WhatsApp, email, grupos), tu tiempo de primera respuesta, chats por responder y esperando, hechos y archivados, cuándo llegan los mensajes. Solo lo ves vos',
        'Recebidas e enviadas por dia e canal (WhatsApp, email, grupos), seu tempo de primeira resposta, conversas para responder e aguardando, feitas e arquivadas, quando as mensagens chegam. Só você vê',
      ],
    }),
    row('team', 'platform', ['Share and comment with a team', 'Compartir y comentar con un equipo', 'Compartilhar e comentar com uma equipe'], 'partial', {
      detail: [
        'The Team tab of an email thread or a WhatsApp chat shares it, person by person, with people from your workspace; only its owner shares it and stopping removes it. They find it in Shared with me, read the messages and comment with @mentions; mentions and new comments arrive as notices. Comments live apart from the messages: they never go to the customer and the AI does not use them. In Lines every chat is already shared with the team, with internal notes and @mentions. People who receive a thread see text and attachment names, without images or previews, and cannot reply or draft for the owner; comments show up after reopening the thread',
        'La pestaña Equipo de un hilo de correo o un chat de WhatsApp lo comparte, persona por persona, con gente de tu workspace; solo quien es dueño lo comparte y dejar de compartir lo saca. Lo encuentran en Compartidos conmigo, leen los mensajes y comentan con @menciones; las menciones y los comentarios nuevos llegan como avisos. Los comentarios van aparte de los mensajes: nunca le llegan al cliente y la IA no los usa. En Lines cada chat ya es del equipo, con notas internas y @menciones. Quien recibe un hilo ve el texto y el nombre de los adjuntos, sin imágenes ni vistas previas, y no puede responder ni dejar un borrador para el dueño; los comentarios aparecen al volver a abrir el hilo',
        'A aba Equipe de um e-mail ou de uma conversa do WhatsApp compartilha, pessoa por pessoa, com gente do seu workspace; só quem é dono compartilha e parar de compartilhar remove o acesso. Elas encontram em Compartilhados comigo, leem as mensagens e comentam com @menções; menções e comentários novos chegam como avisos. Os comentários ficam separados das mensagens: nunca chegam ao cliente e a IA não os usa. No Lines cada conversa já é da equipe, com notas internas e @menções. Quem recebe vê o texto e o nome dos anexos, sem imagens nem prévias, e não pode responder nem deixar um rascunho para o dono; os comentários aparecem ao abrir a conversa de novo',
      ],
    }),
    row('privacy', 'platform', ['Private to the person', 'Privado de la persona', 'Privado da pessoa'], 'better', {
      competitorHas: false,
      detail: ['Belongs to your user, not the workspace; no admin view, no API keys or MCP. Tokens encrypted', 'Es de tu usuario, no del workspace; sin vista de admin, API keys ni MCP. Tokens cifrados', 'É do seu usuário, não do workspace; sem visão de admin, API keys nem MCP. Tokens criptografados'],
    }),
    row('deleted-kept', 'platform', ['Messages deleted for everyone stay visible', 'Los mensajes borrados para todos se siguen viendo', 'Mensagens apagadas para todos continuam visíveis'], 'have', { competitorHas: false }),
    row('removed-restore', 'triage', ['Restore a chat removed from Inbox', 'Recuperar un chat sacado de Inbox', 'Recuperar uma conversa removida do Inbox'], 'have', {
      detail: [
        'Removed chats wait 30 days in Removed from Inbox (under Archived), keep receiving messages silently and come back where they were; then they are deleted for good, or sooner by hand',
        'Los chats sacados esperan 30 días en Sacados de Inbox (dentro de Archivados), siguen recibiendo mensajes sin avisar y vuelven a donde estaban; después se borran del todo, o antes a mano',
        'As conversas removidas esperam 30 dias em Removidos do Inbox (dentro de Arquivadas), continuam recebendo mensagens sem avisar e voltam para onde estavam; depois são apagadas de vez, ou antes à mão',
      ],
    }),
    row('import', 'platform', ['Import from inbox-zero', 'Importar desde inbox-zero', 'Importar do inbox-zero'], 'have', {
      competitorHas: false,
      detail: [
        'Folders, scheduled, drafts, snoozes, notes and saved history from the local inbox.db, plus the full WhatsApp Desktop history of that Mac. Large files upload directly and keep importing in the background; importing twice never duplicates',
        'Carpetas, programados, borradores, pospuestos, notas e historial guardado del inbox.db local, más la historia completa de WhatsApp Desktop de esa Mac. Los archivos grandes suben directo y siguen importándose en segundo plano; importar dos veces no duplica',
        'Pastas, agendadas, rascunhos, adiadas, notas e histórico salvo do inbox.db local, mais o histórico completo do WhatsApp Desktop desse Mac. Arquivos grandes sobem direto e continuam importando em segundo plano; importar duas vezes não duplica',
      ],
    }),
    row('folders-json', 'platform', ['Folders from another inbox with the assistant', 'Carpetas de otra bandeja con el asistente', 'Pastas de outra caixa com o assistente'], 'partial', {
      competitorHas: false,
      detail: [
        'Paste or attach the JSON exported from another inbox and ask the assistant (⌘J) to create the folders and subfolders and put the chats in them. It finds chats by name, phone, WhatsApp id or email, shows the plan with the chats it could not find and their closest names, and changes nothing until you click Confirm. Running it again only does what is missing. Tested with the fake model',
        'Pegá o adjuntá el JSON exportado de otra bandeja y pedile al asistente (⌘J) que cree las carpetas y subcarpetas y ponga los chats. Encuentra los chats por nombre, teléfono, id de WhatsApp o email, muestra el plan con los que no encontró y los nombres más parecidos, y no cambia nada hasta que tocás Confirmar. Repetirlo solo hace lo que falta. Probado con el modelo falso',
        'Cole ou anexe o JSON exportado de outra caixa e peça ao assistente (⌘J) para criar as pastas e subpastas e colocar as conversas. Ele encontra as conversas por nome, telefone, id do WhatsApp ou e-mail, mostra o plano com as que não encontrou e os nomes mais parecidos, e não muda nada até você clicar em Confirmar. Repetir só faz o que falta. Testado com o modelo falso',
      ],
    }),
    row('assistant-behind', 'platform', ['Assistant: what you are behind on', 'Asistente: qué tenés atrasado', 'Assistente: o que está atrasado'], 'partial', {
      competitorHas: false,
      detail: [
        'Ask the assistant (⌘J) what you are behind on: chats waiting for your reply and for how long, overdue reminders, back from snooze and important unread, from names and times only. It reads messages only after you allow it (this time or always, revocable in Settings), and suggests reply drafts, snooze, reminders, archive, done, folders, a note on the chat or a scheduled message in one card that shows what, where and the text. Nothing changes or goes out until you click Confirm; a scheduled message needs the red button and is never sent right away. It can also find a chat by name or phone. Tested with the fake model',
        'Preguntale al asistente (⌘J) qué tenés atrasado: chats que esperan tu respuesta y hace cuánto, recordatorios vencidos, los que volvieron de posponer y no leídos importantes, solo con nombres y horarios. Lee mensajes solo si lo permitís (esta vez o siempre, se apaga en Ajustes) y propone borradores, posponer, recordatorios, archivar, hecho, carpetas, una nota en el chat o un mensaje programado en una tarjeta que dice qué, dónde y el texto. Nada cambia ni sale hasta que hacés clic en Confirmar; un programado se confirma con el botón rojo y nunca sale en el acto. También encuentra un chat por nombre o teléfono. Probado con el modelo falso',
        'Pergunte ao assistente (⌘J) o que está atrasado: conversas esperando sua resposta e há quanto tempo, lembretes vencidos, as que voltaram do adiamento e não lidas importantes, só com nomes e horários. Ele lê mensagens só se você permitir (desta vez ou sempre, desligável em Configurações) e sugere rascunhos, adiar, lembretes, arquivar, feito, pastas, uma nota na conversa ou uma mensagem agendada num cartão que mostra o quê, onde e o texto. Nada muda nem sai até você clicar em Confirmar; uma agendada pede o botão vermelho e nunca sai na hora. Também encontra uma conversa por nome ou telefone. Testado com o modelo falso',
      ],
    }),
    row('history-import', 'platform', ['Full WhatsApp history', 'Todo el historial de WhatsApp', 'Todo o histórico do WhatsApp'], 'partial', {
      competitorHas: false,
      detail: [
        'Brings every chat and every message the WhatsApp server stored, page by page, with progress, pause and resume. It starts by itself when WhatsApp is linked; how far back it goes depends on what the phone sends when linking. Gmail brings all the mail of the account the same way. Tested with the fake server',
        'Trae todos los chats y todos los mensajes que guardó el servidor de WhatsApp, página por página, con avance, pausa y seguir. Arranca sola al vincular WhatsApp; hasta dónde llega depende de lo que el teléfono manda al vincular. Gmail trae todo el correo de la cuenta de la misma forma. Probado con el servidor falso',
        'Traz todas as conversas e todas as mensagens que o servidor do WhatsApp guardou, página por página, com progresso, pausa e continuar. Começa sozinha ao vincular o WhatsApp; até onde chega depende do que o celular envia ao vincular. O Gmail traz todo o e-mail da conta do mesmo jeito. Testado com o servidor falso',
      ],
    }),
    row('history-older', 'platform', ['Load older messages from the phone, on demand', 'Cargar mensajes anteriores desde el teléfono, a pedido', 'Carregar mensagens anteriores do celular, sob demanda'], 'partial', {
      detail: [
        'A "Load older messages" chip at the top of a chat, once what we have stored runs out. It asks the phone for the 50 messages before the oldest one we have; they come in as history, without duplicates, and what you were reading stays in place. It says when the phone has no more, lets you retry after an error and is disabled with the reason while the line is disconnected. One request per chat at a time and a cap per line per hour. Tested with the fake server; with real WhatsApp it needs the phone online, and after linking a line again it needs our WhatsApp server image with patch 0006',
        'Una ficha "Cargar mensajes anteriores" arriba del chat, cuando lo que tenemos guardado se termina. Le pide al teléfono los 50 mensajes anteriores al más viejo que tenemos; entran como historial, sin repetidos, y lo que estabas leyendo queda en su lugar. Dice cuando el teléfono no tiene más, deja reintentar después de un error y queda deshabilitada con el motivo mientras la línea está desconectada. Un pedido por chat a la vez y un tope por línea por hora. Probado con el servidor falso; con WhatsApp real necesita el teléfono en línea y, después de volver a vincular una línea, la imagen de nuestro servidor de WhatsApp con el parche 0006',
        'Uma ficha "Carregar mensagens anteriores" no topo da conversa, quando o que temos guardado acaba. Pede ao celular as 50 mensagens anteriores à mais antiga que temos; entram como histórico, sem repetidas, e o que você estava lendo fica no lugar. Avisa quando o celular não tem mais, deixa tentar de novo depois de um erro e fica desabilitada com o motivo enquanto a linha está desconectada. Um pedido por conversa por vez e um limite por linha por hora. Testado com o servidor falso; com o WhatsApp real precisa do celular online e, depois de vincular uma linha de novo, da imagem do nosso servidor de WhatsApp com o patch 0006',
      ],
    }),
    row('history-missing', 'platform', ['Fetch missing messages from the phone', 'Traer mensajes que faltan desde el teléfono', 'Buscar mensagens que faltam no celular'], 'partial', {
      detail: [
        '"Fetch missing messages" in the chat menu asks the phone for the messages before the last one, around the gaps WhatsApp reported and a bit further back (up to three requests of 50). What comes back is stored as history without duplicates, and a strip at the top of the chat says what happened: how many came, that nothing was missing, that the phone did not answer (with retry), that the line is disconnected or at its hourly cap. Tested with the fake server; with real WhatsApp it needs the phone online, and on lines linked again it needs our WhatsApp server image with patch 0006',
        '"Traer mensajes que faltan" en el menú del chat le pide al teléfono los mensajes anteriores al último, alrededor de los huecos que avisó WhatsApp y un poco más atrás (hasta tres pedidos de 50). Lo que vuelve se guarda como historial sin repetidos, y una franja arriba del chat dice qué pasó: cuántos llegaron, que no faltaba nada, que el teléfono no respondió (con reintentar), que la línea está desconectada o llegó a su tope por hora. Probado con el servidor falso; con WhatsApp real necesita el teléfono en línea y, en líneas vinculadas de nuevo, la imagen de nuestro servidor de WhatsApp con el parche 0006',
        '"Buscar mensagens que faltam" no menu da conversa pede ao celular as mensagens anteriores à última, em volta das lacunas que o WhatsApp avisou e um pouco mais para trás (até três pedidos de 50). O que volta é guardado como histórico sem repetidas, e uma faixa no topo da conversa diz o que aconteceu: quantas vieram, que não faltava nada, que o celular não respondeu (com tentar de novo), que a linha está desconectada ou chegou ao limite por hora. Testado com o servidor falso; com o WhatsApp real precisa do celular online e, em linhas vinculadas de novo, da imagem do nosso servidor de WhatsApp com o patch 0006',
      ],
    }),
    row('self-host', 'platform', ['Run it on your own server', 'Correrlo en tu servidor', 'Rodar no seu servidor'], 'have', { competitorHas: false }),

    // WhatsApp Web (la lista, la conversación y la info del contacto, como en WhatsApp)
    row('wa-names', 'whatsapp', ['Real chat names', 'Nombres reales de los chats', 'Nomes reais das conversas'], 'partial', {
      detail: [
        'Group subject and contact profile from the WhatsApp server, refreshed every three days; never the raw id. Without a saved name, the number in international format, as on WhatsApp Web. Tested with the fake provider and the real payload shapes',
        'Asunto del grupo y perfil del contacto desde el servidor de WhatsApp, renovados cada tres días; nunca el id crudo. Sin nombre guardado, el número en formato internacional, como en WhatsApp Web. Probado con el proveedor falso y la forma real de los datos',
        'Assunto do grupo e perfil do contato vindos do servidor do WhatsApp, renovados a cada três dias; nunca o id cru. Sem nome salvo, o número em formato internacional, como no WhatsApp Web. Testado com o provedor falso e o formato real dos dados',
      ],
    }),
    row('wa-photos', 'whatsapp', ['Profile photos', 'Fotos de perfil', 'Fotos de perfil'], 'partial', {
      detail: [
        'Contacts and groups, served with your session and cached privately in the browser; an expired link is renewed. In groups, every participant has their photo (next to their messages, in the participant list and when mentioning), fetched a few at a time, stored so it does not expire and checked again every week. Tested with the fake provider',
        'Contactos y grupos, servidas con tu sesión y guardadas en la caché privada del navegador; un link vencido se renueva. En los grupos, cada participante tiene su foto (al lado de sus mensajes, en la lista de participantes y al mencionar), pedida de a pocas, guardada para que no venza y revisada cada semana. Probado con el proveedor falso',
        'Contatos e grupos, servidas com sua sessão e guardadas no cache privado do navegador; um link vencido é renovado. Nos grupos, cada participante tem sua foto (ao lado das mensagens, na lista de participantes e ao mencionar), buscada poucas por vez, guardada para não expirar e conferida toda semana. Testado com o provedor falso',
      ],
    }),
    row('wa-list', 'whatsapp', ['Chat list like WhatsApp', 'Lista de chats como WhatsApp', 'Lista de conversas como o WhatsApp'], 'have', {
      detail: [
        'Photo, name, time, ticks, sender in groups ("Ana: …", the whole name even when the message is long), media icon, typing, muted, unread (a round green counter, like WhatsApp and Lines) and pinned. Filter tabs like WhatsApp: All, Unread, Favorites and Groups, plus WhatsApp and Email, written like WhatsApp (not in capitals). Add or remove a chat from Favorites in its ⋯ menu or with a right click on the row; Favorites stay in Inbox and do not sync to the phone. Your own lists are folders',
        'Foto, nombre, hora, tildes, quién mandó en grupos ("Ana: …", el nombre entero aunque el mensaje sea largo), ícono de media, escribiendo, silenciado, no leídos (un contador verde redondo, como WhatsApp y Lines) y fijado. Pestañas de filtro como WhatsApp: Todos, No leídos, Favoritos y Grupos, más WhatsApp y Correo, escritas como en WhatsApp (sin mayúsculas). Agregar o quitar un chat de Favoritos desde su menú ⋯ o con clic derecho en la fila; los Favoritos quedan en Inbox y no se sincronizan con el teléfono. Las listas propias son las carpetas',
        'Foto, nome, hora, confirmações, quem enviou em grupos ("Ana: …", o nome inteiro mesmo com a mensagem longa), ícone de mídia, digitando, silenciado, não lidas (um contador verde redondo, como o WhatsApp e o Lines) e fixada. Abas de filtro como o WhatsApp: Todas, Não lidas, Favoritos e Grupos, mais WhatsApp e E-mail, escritas como no WhatsApp (sem maiúsculas). Adicionar ou remover uma conversa dos Favoritos pelo menu ⋯ dela ou com o clique direito na linha; os Favoritos ficam no Inbox e não sincronizam com o celular. As listas próprias são as pastas',
      ],
    }),
    row('wa-conversation', 'whatsapp', ['Conversation like WhatsApp Web', 'Conversación como WhatsApp Web', 'Conversa como o WhatsApp Web'], 'have', {
      detail: [
        'Wallpaper, bubbles with tails, grouped messages, day chips, sender names in color, quotes of up to 3 lines that end in … when the message goes on, ticks, edited, forwarded and deleted, in light and dark. Pinned messages (up to 3, from the message menu) show in a strip on top that jumps to each one, also older ones; with the current WhatsApp server they stay pinned here, not on the phone. Search messages inside the chat from the magnifier in the header (or Ctrl+Shift+F): results show the date, who wrote it and the match marked, and a click takes you to the message even when it is older than what is loaded. A very long message shows cut with Read more, like WhatsApp Web, and opens whole when a search, quote or pin takes you to it. A quote starts with the icon of what it quotes (photo, video, voice note, document, sticker, location, contact, poll) and shows the thumbnail of a photo, video or sticker on the right, also in the reply bar.',
        'Fondo, burbujas con cola, mensajes agrupados, separadores de día, nombres de color, citas de hasta 3 líneas que terminan en … cuando el mensaje sigue, tildes, editado, reenviado y borrado, en claro y oscuro. Los mensajes fijados (hasta 3, desde el menú del mensaje) van en una franja arriba que lleva a cada uno, también a los viejos; con el servidor de WhatsApp actual quedan fijados acá, no en el teléfono. Buscar mensajes dentro del chat con la lupa de la cabecera (o Ctrl+Mayús+F): los resultados muestran la fecha, quién lo escribió y lo encontrado marcado, y un clic lleva al mensaje aunque sea más viejo que lo cargado. Un mensaje muy largo se ve cortado con Leer más, como en WhatsApp Web, y se abre entero cuando una búsqueda, una cita o un fijado lleva a él. Una cita empieza con el ícono de lo que cita (foto, video, nota de voz, documento, sticker, ubicación, contacto, encuesta) y muestra la miniatura de una foto, un video o un sticker a la derecha, también en la barra de respuesta.',
        'Fundo, balões com ponta, mensagens agrupadas, separadores de dia, nomes coloridos, citações de até 3 linhas que terminam em … quando a mensagem continua, confirmações, editada, encaminhada e apagada, no claro e no escuro. As mensagens fixadas (até 3, pelo menu da mensagem) ficam numa faixa no topo que leva a cada uma, também às antigas; com o servidor de WhatsApp atual ficam fixadas aqui, não no celular. Pesquisar mensagens dentro da conversa pela lupa do cabeçalho (ou Ctrl+Shift+F): os resultados mostram a data, quem escreveu e o trecho encontrado marcado, e um clique leva à mensagem mesmo quando é mais antiga do que o que está carregado. Uma mensagem muito longa aparece cortada com Ler mais, como no WhatsApp Web, e abre inteira quando uma pesquisa, uma citação ou uma fixada leva até ela. Uma citação começa com o ícone do que cita (foto, vídeo, nota de voz, documento, figurinha, localização, contato, enquete) e mostra a miniatura de uma foto, um vídeo ou uma figurinha à direita, também na barra de resposta.',
      ],
    }),
    row('wa-message-actions', 'whatsapp', ['Reply, react, forward, copy, edit, delete, star, pin, select, report', 'Responder, reaccionar, reenviar, copiar, editar, borrar, destacar, fijar, seleccionar, reportar', 'Responder, reagir, encaminhar, copiar, editar, apagar, favoritar, fixar, selecionar, denunciar'], 'partial', {
      detail: [
        'From the arrow menu, right click or a long press, in the WhatsApp order. In groups, Reply privately (the one on one chat opens replying, the quote shows the group like on WhatsApp) and Message plus the name of the sender. Download for photos, videos and files. Pin (up to 3, shown in a strip on top) and Select messages, to star, copy, forward or delete several at once. Report on a received message marks it in the chat with a flag and can also block the contact or exit the group, like WhatsApp; the report does not reach WhatsApp, because the linked WhatsApp server has no report, so the dialog says to report it from the phone too. Forwarding sends a copy of any message (text, photo, video, document, sticker, audio; a voice note goes as a voice note) to up to 5 chats, marked "Forwarded" here but not on the other phone, because our WhatsApp server has no native forward. View once messages are not forwarded. Message info opens beside the message: in a one to one chat, delivered and read with their time; in a group, who read it and who received it, each with the time, when the line reports it',
        'Desde la flecha, el clic derecho o un toque largo, en el orden de WhatsApp. En grupos, Responder en privado (el chat individual se abre respondiendo y la cita muestra el grupo como en WhatsApp) y Enviar mensaje con el nombre de quien escribió. Descargar para fotos, videos y archivos. Fijar (hasta 3, en una franja arriba) y Seleccionar mensajes, para destacar, copiar, reenviar o borrar varios a la vez. Reportar un mensaje recibido lo marca en el chat con una banderita y puede también bloquear al contacto o salir del grupo, como WhatsApp; el reporte no llega a WhatsApp, porque el servidor de WhatsApp vinculado no tiene reporte, así que el aviso dice que se reporte también desde el teléfono. Reenviar manda una copia de cualquier mensaje (texto, foto, video, documento, sticker, audio; una nota de voz sale como nota de voz) a hasta 5 chats, marcada "Reenviado" acá pero no en el teléfono de quien la recibe, porque nuestro servidor de WhatsApp no tiene reenvío nativo. Los de ver una vez no se reenvían. La info del mensaje se abre al lado del mensaje: en un chat individual, entregado y leído con su hora; en un grupo, quién lo leyó y quién lo recibió, cada uno con su hora, cuando la línea lo informa',
        'Pela seta, clique direito ou toque longo, na ordem do WhatsApp. Em grupos, Responder em particular (a conversa individual abre respondendo e a citação mostra o grupo como no WhatsApp) e Enviar mensagem com o nome de quem escreveu. Baixar para fotos, vídeos e arquivos. Fixar (até 3, numa faixa no topo) e Selecionar mensagens, para favoritar, copiar, encaminhar ou apagar várias de uma vez. Denunciar uma mensagem recebida marca ela na conversa com uma bandeirinha e também pode bloquear o contato ou sair do grupo, como no WhatsApp; a denúncia não chega ao WhatsApp, porque o servidor de WhatsApp vinculado não tem denúncia, então o aviso diz para denunciar também pelo celular. Encaminhar envia uma cópia de qualquer mensagem (texto, foto, vídeo, documento, figurinha, áudio; uma nota de voz sai como nota de voz) para até 5 conversas, marcada "Encaminhada" aqui mas não no telefone de quem recebe, porque nosso servidor de WhatsApp não tem encaminhamento nativo. As de visualização única não são encaminhadas. Os dados da mensagem abrem ao lado da mensagem: numa conversa individual, entregue e lida com o horário; num grupo, quem leu e quem recebeu, cada um com o horário, quando a linha informa',
      ],
    }),
    row('wa-media-view', 'whatsapp', ['Photos, video, voice notes, documents, stickers, locations, contacts, polls', 'Fotos, video, notas de voz, documentos, stickers, ubicaciones, contactos, encuestas', 'Fotos, vídeo, notas de voz, documentos, figurinhas, localizações, contatos, enquetes'], 'partial', {
      detail: [
        'Viewer for photos and videos, photos sent together grouped in an album, voice notes with speed control. Polls show live vote counts and who voted, but you vote on the phone: our WhatsApp server has no way to send a vote, so the options show disabled with that note (voting from the app is built and tested only with the fake provider). View once is not delivered to linked devices',
        'Visor de fotos y videos, fotos mandadas juntas en un álbum, notas de voz con velocidad. Las encuestas muestran los votos en vivo y quién votó, pero se vota en el teléfono: nuestro servidor de WhatsApp no tiene cómo mandar un voto, así que las opciones se ven deshabilitadas con ese aviso (votar desde la app está hecho y probado solo con el proveedor falso). "Ver una vez" no llega a los dispositivos vinculados',
        'Visualizador de fotos e vídeos, fotos enviadas juntas num álbum, notas de voz com velocidade. As enquetes mostram os votos ao vivo e quem votou, mas se vota no celular: nosso servidor de WhatsApp não tem como enviar um voto, então as opções aparecem desativadas com esse aviso (votar pelo app está pronto e testado só com o provedor falso). "Visualização única" não chega aos aparelhos vinculados',
      ],
    }),
    row('wa-stickers', 'whatsapp', ['Stickers and GIFs: see, send, favorites', 'Stickers y GIF: verlos, mandarlos, favoritos', 'Figurinhas e GIFs: ver, enviar, favoritas'], 'partial', {
      detail: [
        'Received stickers show small and without a bubble (animated ones move), GIFs play inside the bubble. The Stickers tab of the emoji panel shows yours first, like WhatsApp: Recent (what you sent from that number, also from the phone), Favorites and Created by you, with received stickers folded under "From your chats"; one collection per number (each chat shows the stickers of its own number); WhatsApp does not let linked devices read the stickers saved on the phone, so the collection is built from the stickers in the chats of that number (imported on their own the first time you open the tab, then it stays up to date) and from images you turn into stickers. Lottie stickers (the animated ones made in WhatsApp) play too, with lottie-web loaded only when one shows up, still on the first frame with reduced motion and the sticker placeholder if the file cannot be opened. Tested with the fake provider; Lottie stickers from a real phone are not checked yet',
        'Los stickers que llegan se ven chicos y sin burbuja (los animados se mueven) y los GIF se reproducen en la burbuja. La pestaña Stickers del panel de emojis muestra primero lo tuyo, como WhatsApp: Recientes (lo que mandaste desde ese número, también desde el teléfono), Favoritos y Creados por vos, con los recibidos plegados en "De tus chats"; una colección por número (cada chat muestra los stickers de su número); WhatsApp no deja que los dispositivos vinculados lean los stickers guardados en el teléfono, así que la colección se arma con los stickers de los chats de ese número (se importan solos la primera vez que abrís la pestaña y después se mantiene sola) y con imágenes que convertís en sticker. Los stickers Lottie (los animados hechos en WhatsApp) también se reproducen, con lottie-web cargado solo cuando aparece uno, quietos en el primer cuadro con movimiento reducido y con el lugar del sticker si el archivo no se puede abrir. Probado con el proveedor falso; los stickers Lottie de un teléfono real todavía no se probaron',
        'As figurinhas recebidas aparecem pequenas e sem balão (as animadas se mexem) e os GIFs tocam no balão. A aba Figurinhas do painel de emojis mostra primeiro as suas, como o WhatsApp: Recentes (o que você enviou desse número, também pelo celular), Favoritas e Criadas por você, com as recebidas recolhidas em "Das suas conversas"; uma coleção por número (cada conversa mostra as figurinhas do seu número); o WhatsApp não deixa aparelhos vinculados lerem as figurinhas salvas no celular, então a coleção é montada com as figurinhas das conversas desse número (importadas sozinhas na primeira vez que você abre a aba e depois se atualiza sozinha) e com imagens que você transforma em figurinha. As figurinhas Lottie (as animadas feitas no WhatsApp) também tocam, com o lottie-web carregado só quando aparece uma, paradas no primeiro quadro com movimento reduzido e com o espaço da figurinha se o arquivo não abrir. Testado com o provedor falso; figurinhas Lottie de um celular real ainda não foram testadas',
      ],
    }),
    row('wa-gifs', 'whatsapp', ['Search and send GIFs', 'Buscar y mandar GIF', 'Pesquisar e enviar GIFs'], 'partial', {
      detail: [
        'GIFs tab in the emoji panel, between Emoji and Stickers: trending when empty, categories like WhatsApp (Haha, Sad, Love...), search in your language, and a click sends it as a WhatsApp GIF (MP4 that plays muted on a loop). Needs a GIPHY or Tenor key on the server. With Evolution 2.3.7 and earlier it arrives as a regular video, because that version does not pass gifPlayback. Tested with sample GIFs and the fake provider',
        'Pestaña GIF en el panel de emojis, entre Emoji y Stickers: tendencias al abrirla, categorías como WhatsApp (Jaja, Triste, Amor...), búsqueda en tu idioma, y un clic lo manda como GIF de WhatsApp (MP4 que se reproduce sin sonido y en bucle). Necesita una clave de GIPHY o Tenor en el servidor. Con Evolution 2.3.7 o anterior llega como video común, porque esa versión no pasa gifPlayback. Probado con GIF de ejemplo y el proveedor falso',
        'Aba GIFs no painel de emojis, entre Emoji e Figurinhas: em alta ao abrir, categorias como no WhatsApp (Haha, Triste, Amor...), pesquisa no seu idioma, e um clique envia como GIF do WhatsApp (MP4 que toca sem som e em loop). Precisa de uma chave do GIPHY ou do Tenor no servidor. Com o Evolution 2.3.7 ou anterior chega como vídeo comum, porque essa versão não repassa gifPlayback. Testado com GIFs de exemplo e o provedor falso',
      ],
    }),
    row('wa-image-editor', 'whatsapp', ['Edit a photo before sending (crop, draw, text, sticker, blur, filters, HD)', 'Editar una foto antes de mandarla (recortar, dibujar, texto, sticker, desenfocar, filtros, HD)', 'Editar uma foto antes de enviar (cortar, desenhar, texto, figurinha, desfoque, filtros, HD)'], 'have', {
      detail: [
        'In the preview, for photos picked, dropped or pasted: crop and rotate, emoji or sticker on top, colored text, pencil with colors and sizes, a blur brush, color filters (Pop, B&W, Cool, Chrome, Film), undo, an emoji button for the caption and HD (standard quality otherwise, up to 1600 px like WhatsApp). Several photos, each with its own edits. Tested with the fake provider',
        'En la vista previa, para fotos elegidas, soltadas o pegadas: recortar y rotar, emoji o sticker encima, texto de color, lápiz con colores y grosores, pincel para desenfocar, filtros de color (Pop, B&N, Frío, Cromo, Película), deshacer, botón de emoji para el comentario y HD (si no, calidad estándar, hasta 1600 px como WhatsApp). Varias fotos, cada una con sus cambios. Probado con el proveedor falso',
        'Na pré-visualização, para fotos escolhidas, soltas ou coladas: cortar e girar, emoji ou figurinha por cima, texto colorido, lápis com cores e espessuras, pincel de desfoque, filtros de cor (Pop, P&B, Frio, Cromo, Filme), desfazer, botão de emoji para a legenda e HD (senão, qualidade padrão, até 1600 px como no WhatsApp). Várias fotos, cada uma com suas edições. Testado com o provedor falso',
      ],
    }),
    row('wa-attach-menu', 'whatsapp', ['Attach menu: document, photos, camera, audio, contact, poll, new sticker', 'Menú de adjuntar: documento, fotos, cámara, audio, contacto, encuesta, sticker nuevo', 'Menu de anexar: documento, fotos, câmera, áudio, contato, enquete, nova figurinha'], 'partial', {
      detail: [
        'The + menu has the WhatsApp options in the WhatsApp order, with colored icons: camera opens the computer camera (or the phone camera), contact sends up to 5 contact cards, poll sends a WhatsApp poll, and new sticker turns an image into a sticker and sends it. Help me write, dictate and commands go below a line. Events are missing: our WhatsApp server cannot send them yet. Tested with the fake provider',
        'El menú + tiene las opciones de WhatsApp en el orden de WhatsApp, con íconos de color: cámara abre la de la computadora (o la del teléfono), contacto manda hasta 5 tarjetas, encuesta manda una encuesta de WhatsApp y sticker nuevo convierte una imagen en sticker y lo manda. Ayudame a escribir, dictar y comandos van debajo de una línea. Faltan los eventos: nuestro servidor de WhatsApp todavía no los puede mandar. Probado con el proveedor falso',
        'O menu + tem as opções do WhatsApp na ordem do WhatsApp, com ícones coloridos: câmera abre a do computador (ou a do celular), contato envia até 5 cartões, enquete envia uma enquete do WhatsApp e nova figurinha transforma uma imagem em figurinha e envia. Me ajude a escrever, ditar e comandos ficam abaixo de uma linha. Faltam os eventos: nosso servidor de WhatsApp ainda não consegue enviá-los. Testado com o provedor falso',
      ],
    }),
    row('wa-send-media', 'whatsapp', ['Send files, drag and drop, paste', 'Mandar archivos, arrastrar y pegar', 'Enviar arquivos, arrastar e colar'], 'partial', {
      detail: [
        'Several files at once with a caption each and a preview before sending (paste more images into the preview; the same one twice goes in once); voice notes from the microphone. Files and voice notes show in the chat as soon as you send, with the clock, and upload in the background. Over 4 MB needs Blob storage on the server. Tested with the fake provider',
        'Varios archivos juntos, con un comentario cada uno y vista previa antes de enviar (se pueden pegar más imágenes en la vista previa; la misma dos veces entra una vez); notas de voz con el micrófono. Archivos y notas de voz aparecen en el chat al mandarlos, con el reloj, y se suben por detrás. Más de 4 MB necesita Blob en el servidor. Probado con el proveedor falso',
        'Vários arquivos de uma vez, com legenda em cada um e prévia antes de enviar (dá para colar mais imagens na prévia; a mesma duas vezes entra uma vez); notas de voz pelo microfone. Arquivos e notas de voz aparecem na conversa assim que são enviados, com o relógio, e sobem em segundo plano. Mais de 4 MB precisa de Blob no servidor. Testado com o provedor falso',
      ],
    }),
    row('offline-queue', 'whatsapp', ['Write without a connection: messages queue and send on their own', 'Escribir sin conexión: los mensajes quedan en cola y salen solos', 'Escrever sem conexão: as mensagens ficam na fila e saem sozinhas'], 'have', {
      detail: [
        'Chats you opened open without a connection. A text, photo, video, document or voice note sent offline shows in the chat with the clock, survives a reload (files stay saved in this browser until they go out), can be deleted before it goes, and sends in order and once when the connection is back (also with two tabs open); if the server rejects it, it stays as not sent with retry. Tested with the fake provider',
        'Los chats que abriste se abren sin conexión. Un texto, una foto, un video, un documento o una nota de voz mandados sin red aparecen en el chat con el reloj, sobreviven a recargar (los archivos quedan guardados en este navegador hasta que salen), se pueden borrar antes de que salgan y salen en orden y una sola vez al volver la conexión (también con dos pestañas abiertas); si el servidor lo rechaza, queda como no enviado con reintentar. Probado con el proveedor falso',
        'As conversas que você abriu abrem sem conexão. Um texto, uma foto, um vídeo, um documento ou uma nota de voz enviados sem conexão aparecem na conversa com o relógio, sobrevivem a recarregar (os arquivos ficam salvos neste navegador até saírem), podem ser apagados antes de sair e saem em ordem e uma única vez quando a conexão volta (também com duas abas abertas); se o servidor recusar, fica como não enviado com tentar de novo. Testado com o provedor falso',
      ],
    }),
    row('wa-mentions', 'whatsapp', ['Mentions in groups', 'Menciones en grupos', 'Menções em grupos'], 'partial', {
      detail: [
        'Type @ to pick a member (photo, name and number); the mention shows in green in the field and goes out as a WhatsApp mention, so the person gets notified. Received mentions show the name (or the number) also when WhatsApp sends an anonymous id, using the contacts of the account, and clicking one opens that contact info. The caption of a photo, video or document mentions too. In the chat list, a group with an unread message that mentions you or replies to one of your messages shows @ next to the unread count, like WhatsApp. Members without a visible number (WhatsApp shows them only with a private id) are listed by the name in your contacts or of your chat with them, without a number, and the mention goes out with that id like WhatsApp does; members with no known name are not listed yet. Tested with the fake provider; not yet tried with real WhatsApp',
        'Con @ se elige a alguien del grupo (foto, nombre y número); la mención se ve en verde en el campo y sale como mención de WhatsApp, así a la persona le llega el aviso. Las menciones que llegan muestran el nombre (o el número) también cuando WhatsApp manda un id anónimo, con los contactos de la cuenta, y hacer clic en una abre la info del contacto. El pie de una foto, un video o un documento también menciona. En la lista de chats, un grupo con un no leído que te menciona o responde a un mensaje tuyo muestra @ junto a los no leídos, como WhatsApp. Quien no tiene el número visible (WhatsApp lo muestra solo con un id privado) aparece con el nombre de tus contactos o de tu chat con esa persona, sin número, y la mención sale con ese id como en WhatsApp; quien no tiene ningún nombre conocido todavía no aparece. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Com @ se escolhe alguém do grupo (foto, nome e número); a menção aparece em verde no campo e sai como menção do WhatsApp, e a pessoa recebe o aviso. As menções recebidas mostram o nome (ou o número) também quando o WhatsApp envia um id anônimo, com os contatos da conta, e clicar em uma abre os dados do contato. A legenda de uma foto, um vídeo ou um documento também menciona. Na lista de conversas, um grupo com uma mensagem não lida que menciona você ou responde a uma mensagem sua mostra @ ao lado das não lidas, como no WhatsApp. Quem não tem o número visível (o WhatsApp mostra só com um id privado) aparece com o nome dos seus contatos ou da sua conversa com essa pessoa, sem número, e a menção sai com esse id como no WhatsApp; quem não tem nenhum nome conhecido ainda não aparece. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('wa-mention-all', 'whatsapp', ['@all in groups', '@all en grupos', '@all em grupos'], 'partial', {
      detail: [
        'Type @ in a group and Everyone comes first: it writes @all (@todos in Spanish and Portuguese, both words work) and every member of the group gets notified, also in a photo, video or document caption and in a message sent later. Tested with the fake provider; not yet tried with real WhatsApp',
        'Con @ en un grupo aparece primero Todos: escribe @todos (@all en inglés, valen las dos palabras) y le llega el aviso a cada miembro del grupo, también en el pie de una foto, un video o un documento y en un mensaje programado. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Com @ em um grupo aparece primeiro Todos: escreve @todos (@all em inglês, as duas palavras valem) e cada membro do grupo recebe o aviso, também na legenda de uma foto, um vídeo ou um documento e em uma mensagem agendada. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('wa-link-previews', 'whatsapp', ['Link previews', 'Vista previa de links', 'Prévia de links'], 'partial', {
      detail: [
        'Like WhatsApp: a large image on top for pages with a big image, a small thumbnail for logos, text only without an image, with the domain and the site icon. Read on our server (never from the browser) and cached for a week. While typing, the preview shows above the field and can be removed before sending. Large, compact or off in Display. A WhatsApp group invite gets its own card (round group photo, name, Join group with a confirmation, Open in WhatsApp). Tested with the fake reader and provider; not yet tried with real WhatsApp',
        'Como WhatsApp: la imagen grande arriba en páginas con una imagen grande, miniatura chica con logos, solo texto sin imagen, con el dominio y el ícono del sitio. Leída en nuestro servidor (nunca desde el navegador) y guardada una semana. Al escribir, la vista previa aparece arriba del campo y se puede sacar antes de mandar. Grande, compacta o ninguna en Visualización. Una invitación a un grupo de WhatsApp tiene su tarjeta (foto redonda del grupo, nombre, Unirme al grupo con confirmación, Abrir en WhatsApp). Probado con el lector y el proveedor falsos; falta probarlo con WhatsApp real',
        'Como no WhatsApp: a imagem grande em cima em páginas com uma imagem grande, miniatura pequena com logos, só texto sem imagem, com o domínio e o ícone do site. Lida no nosso servidor (nunca pelo navegador) e guardada por uma semana. Ao digitar, a prévia aparece acima do campo e pode ser tirada antes de enviar. Grande, compacta ou nenhuma em Visualização. Um convite para grupo do WhatsApp tem seu cartão (foto redonda do grupo, nome, Entrar no grupo com confirmação, Abrir no WhatsApp). Testado com o leitor e o provedor falsos; falta testar com WhatsApp real',
      ],
    }),
    row('wa-display', 'whatsapp', ['Personal chat display', 'Visualización de los chats por persona', 'Visualização das conversas por pessoa'], 'have', {
      detail: [
        'Text size, chat list density, photo and video size, link previews, message width, background and sender photos in groups. A live preview (chat list and a group chat) shows every option as you pick it. Opened from the menu of any chat or from settings, and shared with Lines. The chat follows the look chosen in Settings › Appearance (Current, Lines, Classic, Liquid or Retro), in light and dark mode: list, bubbles, panels, emoji panel and menus.',
        'Tamaño del texto, densidad de la lista, tamaño de fotos y videos, vista previa de links, ancho de los mensajes, fondo y fotos de quien escribe en grupos. Una vista previa en vivo (lista de chats y un chat de grupo) muestra cada opción al elegirla. Se abre desde el menú de cualquier chat o desde los ajustes, y vale también para Lines. El chat sigue el aspecto elegido en Ajustes › Apariencia (Actual, Líneas, Clásico, Líquido o Retro), en modo claro y oscuro: lista, burbujas, paneles, panel de emojis y menús.',
        'Tamanho do texto, densidade da lista, tamanho de fotos e vídeos, prévia de links, largura das mensagens, fundo e fotos de quem escreve nos grupos. Uma prévia ao vivo (lista de conversas e uma conversa de grupo) mostra cada opção ao escolher. Abre pelo menu de qualquer conversa ou pelas configurações, e vale também para o Lines. A conversa segue o aspecto escolhido em Configurações › Aparência (Atual, Linhas, Clássico, Líquido ou Retrô), no modo claro e escuro: lista, balões, painéis, painel de emojis e menus.',
      ],
    }),
    row('wa-voice-notes', 'whatsapp', ['Voice notes: speed, waveform, resume', 'Notas de voz: velocidad, forma de onda, seguir', 'Notas de voz: velocidade, forma de onda, continuar'], 'have', {
      detail: [
        '1×, 1.5× and 2× (the choice is kept), the waveform WhatsApp sends, and an audio resumes where you left it in this browser',
        '1×, 1,5× y 2× (queda elegida), la forma de onda que manda WhatsApp, y un audio sigue donde lo dejaste en este navegador',
        '1×, 1,5× e 2× (a escolha fica), a forma de onda que o WhatsApp envia, e um áudio continua de onde você parou neste navegador',
      ],
    }),
    row('wa-transcripts', 'whatsapp', ['Audio transcription and summary', 'Transcripción y resumen de audios', 'Transcrição e resumo de áudios'], 'better', {
      competitorHas: false,
      detail: [
        'Every audio is transcribed with Voice when you see it and the text sits under the bubble; long ones get an AI summary. Saved once and only for you. Tested with the fake transcriber',
        'Cada audio se transcribe con Voice al verlo y el texto queda debajo de la burbuja; los largos llevan un resumen con IA. Se guarda una vez y solo para vos. Probado con el transcriptor falso',
        'Cada áudio é transcrito com o Voice ao ser visto e o texto fica embaixo do balão; os longos ganham um resumo com IA. Salvo uma vez e só para você. Testado com o transcritor falso',
      ],
    }),
    row('wa-new-chat', 'whatsapp', ['New chat like WhatsApp Web: message yourself, new group, all contacts A to Z', 'Chat nuevo como WhatsApp Web: mandate un mensaje, grupo nuevo, todos los contactos de la A a la Z', 'Nova conversa como o WhatsApp Web: mensagem para você, novo grupo, todos os contatos de A a Z'], 'partial', {
      detail: [
        'Search by name or number, frequently contacted, new WhatsApp group with members and a name, New email for Gmail. No communities. Tested with the fake provider; not yet tried with real WhatsApp',
        'Búsqueda por nombre o número, contactados con frecuencia, grupo nuevo de WhatsApp con participantes y nombre, Correo nuevo para Gmail. Sin comunidades. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Pesquisa por nome ou número, contatos frequentes, novo grupo do WhatsApp com participantes e nome, Novo e-mail para o Gmail. Sem comunidades. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('wa-group-events', 'whatsapp', ['Group notices: created, added, left, admins', 'Avisos del grupo: creado, agregó, salió, admins', 'Avisos do grupo: criado, adicionou, saiu, admins'], 'partial', {
      detail: [
        'A new group shows at the top of the list right away, with "You created group" or "Ana added you" as its preview and a card in the empty chat. Adds, removals, leaves, invite link joins, admin changes and group settings changes (who sends messages, who edits the info, disappearing messages) show as centered lines and as the preview when they are the latest. Name, description, icon and settings changes made on the phone arrive once the updated WhatsApp server is deployed, and notices from before this change cannot be recovered. Tested with the fake provider and simulated gateway payloads',
        'Un grupo nuevo aparece arriba de la lista en el momento, con "Creaste el grupo" o "Ana te agregó" de vista previa y una tarjeta en el chat vacío. Agregados, sacados, salidas, entradas con el link, cambios de admin y de los ajustes del grupo (quién escribe, quién edita la info, mensajes temporales) se ven como líneas centradas y como vista previa si son lo último. Los cambios de nombre, descripción, foto o ajustes hechos en el teléfono llegan cuando se despliegue el servidor de WhatsApp actualizado, y los avisos anteriores a este cambio no se pueden recuperar. Probado con el proveedor falso y avisos simulados del gateway',
        'Um grupo novo aparece no topo da lista na hora, com "Você criou o grupo" ou "Ana adicionou você" como prévia e um cartão na conversa vazia. Adições, remoções, saídas, entradas pelo link, mudanças de admin e das configurações do grupo (quem envia mensagens, quem edita os dados, mensagens temporárias) aparecem como linhas centralizadas e como prévia quando são o último. Mudanças de nome, descrição, foto ou configurações feitas no celular chegam quando o servidor do WhatsApp atualizado for implantado, e os avisos anteriores a esta mudança não podem ser recuperados. Testado com o provedor falso e avisos simulados do gateway',
      ],
    }),
    row('wa-contact-info', 'whatsapp', ['Contact and group info', 'Info del contacto y del grupo', 'Dados do contato e do grupo'], 'partial', {
      detail: [
        'The info panel has tabs like Lines: Info, Members (groups), Files, Notes (your own notes about the chat, which only you see), CRM (the zerosoft CRM contact and company you link, suggested by phone in one on one chats, with their deals, following the CRM visibility you have; plus HubSpot in one on one chats) and AI (summary and catch-up). Photo, name, number or members with admins, about or description, shared photos, documents and links, starred messages, groups in common, mute and block. The photo or name of anyone in a group, or a participant, opens their contact info with Message (opens or starts the one on one chat). No audio or video calls. A click on the group name (or its pencil) edits it right there and the new name shows at once in the header and the list; the pencil next to the description changes it. Both go to WhatsApp, with the notice in the chat (tested with the fake provider). Exit group leaves it on WhatsApp: the chat stays as read-only history with "You left" and, in place of the message field, the notice that you are no longer a member, as on WhatsApp; being removed from the phone does the same and being added back opens it again (tested with the fake provider). Group settings, like on WhatsApp: whether members can send messages, whether they can edit the info, and disappearing messages; a click on the group photo uploads a new one. Each change goes to WhatsApp with its notice in the chat, and when only admins can send messages and your number is not an admin, the message field is replaced by "Only admins can send messages" (tested with the fake provider)',
        'El panel de info tiene pestañas como Lines: Info, Miembros (grupos), Archivos, Notas (tus notas del chat, que solo ves vos), CRM (el contacto y la empresa del CRM de zerosoft que vincules, sugeridos por teléfono en los chats 1:1, con sus negocios, según la visibilidad del CRM que tenés; y HubSpot en los chats 1:1) e IA (resumen y ponerse al día). Foto, nombre, número o integrantes con sus admins, info o descripción, fotos, documentos y enlaces compartidos, destacados, grupos en común, silenciar y bloquear. La foto o el nombre de alguien en un grupo, o un participante, abre su info del contacto con Mensaje (abre o empieza el chat individual). Sin llamadas de audio ni video. Un clic en el nombre del grupo (o su lápiz) lo cambia ahí mismo y el nombre nuevo se ve enseguida en el encabezado y la lista; el lápiz de la descripción la cambia. Los dos van a WhatsApp, con el aviso en el chat (probado con el proveedor falso). Salir del grupo sale en WhatsApp: el chat queda como historial de solo lectura con "Saliste" y, en lugar del campo de mensaje, el aviso de que ya no sos miembro, como en WhatsApp; que te saquen desde el teléfono hace lo mismo y que te vuelvan a agregar lo abre (probado con el proveedor falso). Ajustes del grupo, como en WhatsApp: si los miembros pueden mandar mensajes, si pueden editar la info y los mensajes temporales; un clic en la foto del grupo sube una nueva. Cada cambio va a WhatsApp con su aviso en el chat, y si solo los admins escriben y tu número no es admin, en lugar del campo de mensaje dice "Solo los admins pueden enviar mensajes" (probado con el proveedor falso)',
        'O painel de dados tem abas como o Lines: Info, Membros (grupos), Arquivos, Notas (suas notas da conversa, que só você vê), CRM (o contato e a empresa do CRM do zerosoft que você vincular, sugeridos pelo telefone nas conversas 1:1, com os negócios, conforme a visibilidade do CRM que você tem; e HubSpot nas conversas 1:1) e IA (resumo e colocar em dia). Foto, nome, número ou membros com os admins, recado ou descrição, fotos, documentos e links compartilhados, favoritas, grupos em comum, silenciar e bloquear. A foto ou o nome de alguém em um grupo, ou um participante, abre os dados do contato com Mensagem (abre ou começa a conversa individual). Sem chamadas de áudio ou vídeo. Um clique no nome do grupo (ou no lápis) o muda ali mesmo e o nome novo aparece na hora no cabeçalho e na lista; o lápis da descrição muda a descrição. Os dois vão para o WhatsApp, com o aviso na conversa (testado com o provedor falso). Sair do grupo sai no WhatsApp: a conversa fica como histórico somente leitura com "Você saiu" e, no lugar do campo de mensagem, o aviso de que você não é mais membro, como no WhatsApp; ser removido pelo celular faz o mesmo e ser adicionado de novo reabre (testado com o provedor falso). Configurações do grupo, como no WhatsApp: se os membros podem enviar mensagens, se podem editar os dados e as mensagens temporárias; um clique na foto do grupo envia uma nova. Cada mudança vai para o WhatsApp com o aviso na conversa, e se só admins enviam mensagens e o seu número não é admin, no lugar do campo de mensagem aparece "Somente admins podem enviar mensagens" (testado com o provedor falso)',
      ],
    }),
    row('wa-group-members', 'whatsapp', ['Add members and change group admins', 'Agregar miembros y cambiar admins del grupo', 'Adicionar membros e mudar admins do grupo'], 'partial', {
      detail: [
        'In the group info: Add members (several at once, from your contacts or a typed number), Invite via link, and a menu on each member to make or dismiss a group admin, remove them or message them. If your number is not an admin of the group the actions show disabled with the reason. When WhatsApp refuses someone (privacy settings) you can send them the invite link. Tested with the fake provider; not yet tried with real WhatsApp',
        'En la info del grupo: Agregar miembros (varios a la vez, de tus contactos o un número escrito), Invitar con link, y un menú en cada miembro para hacerlo admin o quitarle el admin, sacarlo o mandarle un mensaje. Si tu número no es admin del grupo, las acciones se ven deshabilitadas con el motivo. Si WhatsApp rechaza a alguien (su privacidad), le podés mandar el link. Probado con el proveedor falso; falta probarlo con WhatsApp real',
        'Nos dados do grupo: Adicionar membros (vários de uma vez, dos seus contatos ou um número digitado), Convidar via link e um menu em cada membro para torná-lo admin ou tirar o admin, removê-lo ou mandar mensagem. Se o seu número não é admin do grupo, as ações aparecem desabilitadas com o motivo. Se o WhatsApp recusa alguém (privacidade), você pode enviar o link. Testado com o provedor falso; falta testar com WhatsApp real',
      ],
    }),
    row('wa-ai-summary', 'whatsapp', ['AI summary of a chat', 'Resumen con IA de un chat', 'Resumo com IA de uma conversa'], 'better', {
      competitorHas: false,
      detail: [
        'In the AI tab of the info panel: the relationship and what is pending with a contact, or the recent activity of a group, made from that chat and your notes and saved until there are new messages. Below it, catch up since you last read the chat or over the last 24 hours, 7 or 30 days: a summary, open questions, pending commitments, suggested replies you insert into the message field (never sent) and the mood of the contact, only from that chat and not saved. Tested with the fake model',
        'En la pestaña IA del panel de info: la relación y lo pendiente con un contacto, o lo último de un grupo, hecho con ese chat y tus notas y guardado hasta que haya mensajes nuevos. Abajo, ponerte al día desde la última vez que lo leíste o con las últimas 24 horas, 7 o 30 días: un resumen, las preguntas sin responder, los compromisos pendientes, respuestas sugeridas que insertás en el campo (nunca se mandan) y el ánimo del contacto, solo con ese chat y sin guardar nada. Probado con el modelo falso',
        'Na aba IA do painel de dados: a relação e o que está pendente com um contato, ou o que rolou num grupo, feito com essa conversa e suas notas e salvo até chegarem mensagens novas. Abaixo, colocar em dia desde a última leitura ou com as últimas 24 horas, 7 ou 30 dias: um resumo, as perguntas sem resposta, os compromissos pendentes, respostas sugeridas que você insere no campo (nunca são enviadas) e o ânimo do contato, só com essa conversa e sem salvar nada. Testado com o modelo falso',
      ],
    }),
    row('wa-ai-ask', 'whatsapp', ['AI tab in the chat: questions and proposed tasks or issues', 'Pestaña IA del chat: preguntas y tareas o issues propuestos', 'Aba IA da conversa: perguntas e tarefas ou issues propostos'], 'partial', {
      competitorHas: false,
      detail: [
        'In the AI tab of the info panel: ask about the chat (or tap a suggested question) using only its latest messages; answers stay in the tab and are not saved. Each summary also proposes follow-ups you edit and approve one by one, into CRM › Tasks assigned to you (when you use the CRM) or as a Track issue in the team you pick, with a link back to the chat. Nothing is created or sent on its own. On request, not automatic on every chat. Tested with the fake model',
        'En la pestaña IA del panel de info: preguntá sobre el chat (o tocá una pregunta sugerida) solo con sus últimos mensajes; las respuestas quedan en la pestaña y no se guardan. Cada resumen también propone seguimientos que editás y aprobás de a uno, a CRM › Tareas a tu nombre (si usás el CRM) o como issue de Track en el team que elijas, con un link al chat. No se crea ni se manda nada solo. A pedido, no automático en cada chat. Probado con el modelo falso',
        'Na aba IA do painel de dados: pergunte sobre a conversa (ou toque numa pergunta sugerida) só com as últimas mensagens dela; as respostas ficam na aba e não são salvas. Cada resumo também propõe acompanhamentos que você edita e aprova um a um, para CRM › Tarefas atribuídos a você (se você usa o CRM) ou como issue do Track no time que escolher, com um link para a conversa. Nada é criado nem enviado sozinho. Sob demanda, não automático em cada conversa. Testado com o modelo falso',
      ],
    }),
    row('wa-mobile', 'whatsapp', ['Phone gestures', 'Gestos del teléfono', 'Gestos do celular'], 'partial', {
      detail: [
        'Swipe a message right to reply, swipe a chat right for read and pin or left for archive and more (also with the mouse), hold it to drop it on a folder. In the browser, not a native app',
        'Deslizar un mensaje a la derecha para responder, un chat a la derecha para leído y fijar o a la izquierda para archivar y más (también con el mouse), mantenerlo apretado para soltarlo en una carpeta. En el navegador, no es una app nativa',
        'Deslizar uma mensagem para a direita para responder, uma conversa para a direita para lida e fixar ou para a esquerda para arquivar e mais (também com o mouse), segurar para soltar numa pasta. No navegador, não é um app nativo',
      ],
    }),
    row('wa-reactions-live', 'whatsapp', ['Reactions and typing arrive live', 'Reacciones y "escribiendo" en vivo', 'Reações e "digitando" ao vivo'], 'have', {
      detail: [
        "With the chat open, a reaction from WhatsApp shows on its message as soon as it arrives, without reloading (the live channel the chat list uses), and one removed on the phone goes away the same way. Clicking the reactions shows who reacted with what (photo, name, number) and removes your own, as in WhatsApp. Typing shows when WhatsApp sends the contact's presence, as on WhatsApp Web. The same in Lines. Tested with the fake provider",
        'Con el chat abierto, una reacción de WhatsApp aparece en su mensaje apenas llega, sin recargar (por el canal en vivo que usa la lista de chats), y una que se saca desde el teléfono se va igual. Un clic en las reacciones muestra quién reaccionó y con qué (foto, nombre, número) y saca la propia, como en WhatsApp. "Escribiendo" aparece cuando WhatsApp manda la presencia del contacto, como en WhatsApp Web. Lo mismo en Lines. Probado con el proveedor falso',
        'Com a conversa aberta, uma reação do WhatsApp aparece na mensagem assim que chega, sem recarregar (pelo canal ao vivo que a lista de conversas usa), e uma removida pelo celular some do mesmo jeito. Um clique nas reações mostra quem reagiu e com o quê (foto, nome, número) e remove a sua, como no WhatsApp. "Digitando" aparece quando o WhatsApp envia a presença do contato, como no WhatsApp Web. O mesmo no Lines. Testado com o provedor falso',
      ],
    }),
  ],
};

export default parity;
