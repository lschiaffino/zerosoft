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
 * Voice contra Wispr Flow (dictado) y Granola (notas de reunión). Fuente:
 * docs/benchmark/voice.md. Primera versión web (tanda 4b): dictado en toda la
 * suite y notas de reunión. App de escritorio nativa (desktop/, Tauri): dictado en
 * cualquier app hecho en Rust; sin firma de Apple todavía; en Mac graba el audio del sistema (ScreenCaptureKit).
 */
const parity: ProductParity = {
  competitor: 'Wispr Flow + Granola',
  lastReviewed: '2026-12-07',
  areas: [
    { id: 'dictation', label: loc(['Dictation in any app', 'Dictado en cualquier app', 'Ditado em qualquer app']) },
    { id: 'cleanup', label: loc(['AI cleanup and formatting', 'Limpieza y formato con IA', 'Limpeza e formatação com IA']) },
    { id: 'personalization', label: loc(['Dictionary, snippets and styles', 'Diccionario, snippets y estilos', 'Dicionário, snippets e estilos']) },
    { id: 'commands', label: loc(['Voice commands and rewriting', 'Comandos de voz y reescritura', 'Comandos de voz e reescrita']) },
    { id: 'apps', label: loc(['Desktop, mobile and usage', 'Escritorio, móvil y uso', 'Desktop, celular e uso']) },
    { id: 'capture', label: loc(['Meeting capture', 'Captura de reuniones', 'Captura de reuniões']) },
    { id: 'notes', label: loc(['AI notes and summaries', 'Notas y resúmenes con IA', 'Notas e resumos com IA']) },
    { id: 'chat', label: loc(['Chat with meetings', 'Chat con las reuniones', 'Chat com as reuniões']) },
    { id: 'organize', label: loc(['Organize and share', 'Organizar y compartir', 'Organizar e compartilhar']) },
    { id: 'integrations', label: loc(['Integrations and API', 'Integraciones y API', 'Integrações e API']) },
    { id: 'admin', label: loc(['Teams, privacy and admin', 'Equipos, privacidad y admin', 'Equipes, privacidade e admin']) },
  ],
  rows: [
    // Dictado en cualquier app
    row('dictate-any-app', 'dictation', ['Dictate into any text field with a shortcut', 'Dictar en cualquier campo de texto con un atajo', 'Ditar em qualquer campo de texto com um atalho'], 'partial', {
      weight: 2,
      detail: [
        "Hold Alt+Space (or the field button) in any zerosoft field and the clean text is inserted at the cursor. In any other app, the native desktop app (Tauri, Mac and Windows): hold Option + Space on Mac or Ctrl + Alt + Space on Windows (configurable), or tap it to start and stop, and the text is pasted where the cursor is, with the clipboard put back afterwards. A small HUD shows the level and a timer. Shortcuts made only of modifiers (Fn, Control + Option) are not available. Tested with the parts in Rust unit tests; the real paste into other apps and real microphone audio are checked by hand, not automatically",
        "Mantener Alt+Space (o el botón del campo) en cualquier campo de zerosoft inserta el texto limpio donde está el cursor. En cualquier otra app, la app de escritorio nativa (Tauri, Mac y Windows): mantener Option + Espacio en Mac o Ctrl + Alt + Espacio en Windows (configurable), o tocarlo para empezar y terminar, pega el texto donde está el cursor y después devuelve el portapapeles. Un HUD chico muestra el nivel y un reloj. Los atajos de solo modificadores (Fn, Control + Option) no están disponibles. Las piezas tienen tests unitarios en Rust; el pegado real en otras apps y el micrófono real se prueban a mano, no de forma automática",
        "Segurar Alt+Space (ou o botão do campo) em qualquer campo do zerosoft insere o texto limpo no cursor. Em qualquer outro app, o app desktop nativo (Tauri, Mac e Windows): segurar Option + Espaço no Mac ou Ctrl + Alt + Espaço no Windows (configurável), ou tocar para começar e terminar, cola o texto onde está o cursor e depois devolve a área de transferência. Um HUD pequeno mostra o nível e um relógio. Atalhos só de modificadores (Fn, Control + Option) não estão disponíveis. As peças têm testes unitários em Rust; a colagem real em outros apps e o microfone real são testados à mão, não de forma automática",
      ],
    }),
    row('hands-free', 'dictation', ['Hands-free mode', 'Modo manos libres', 'Modo mãos livres'], 'have', {
      detail: [
        "Double tap the shortcut, or click the field button, and Voice listens until you tap again. In the desktop app, a quick tap of the shortcut keeps listening until the next tap, in any app; Esc cancels",
        "Doble toque al atajo, o clic en el botón del campo, y Voice escucha hasta el próximo toque. En la app de escritorio, un toque corto al atajo sigue escuchando hasta el próximo toque, en cualquier app; Esc cancela",
        "Toque duplo no atalho, ou clique no botão do campo, e o Voice ouve até o próximo toque. No app desktop, um toque curto no atalho continua ouvindo até o próximo toque, em qualquer app; Esc cancela",
      ],
    }),
    row('languages', 'dictation', ['More than 100 languages', 'Más de 100 idiomas', 'Mais de 100 idiomas'], 'partial', {
      weight: 2,
      detail: [
        "16 languages to pick in settings, plus automatic detection with whatever the configured provider supports (Whisper, Deepgram or AssemblyAI)",
        "16 idiomas para elegir en ajustes, más la detección automática con lo que soporte el proveedor configurado (Whisper, Deepgram o AssemblyAI)",
        "16 idiomas para escolher nos ajustes, mais a detecção automática com o que o provedor configurado suportar (Whisper, Deepgram ou AssemblyAI)",
      ],
    }),
    row('whisper-mode', 'dictation', ['Whisper mode', 'Modo susurro', 'Modo sussurro'], 'missing', {
      detail: ['Wispr Flow: dictate at low volume in shared spaces', 'Wispr Flow: dictar en voz baja en lugares compartidos', 'Wispr Flow: ditar em voz baixa em lugares compartilhados'],
    }),
    row('paste-last', 'dictation', ['Paste or copy the last dictation', 'Pegar o copiar el último dictado', 'Colar ou copiar o último ditado'], 'have', {
      detail: [
        "Ctrl+Cmd+V (Mac) or Ctrl+Alt+Shift+V pastes the last dictation from the server history, also the ones made in the desktop app; every dictation can be copied again from the history",
        "Ctrl+Cmd+V (Mac) o Ctrl+Alt+Shift+V pega el último dictado del historial del servidor, también los de la app de escritorio; cada dictado se puede volver a copiar desde el historial",
        "Ctrl+Cmd+V (Mac) ou Ctrl+Alt+Shift+V cola o último ditado do histórico do servidor, também os do app desktop; cada ditado pode ser copiado de novo pelo histórico",
      ],
    }),

    // Limpieza y formato
    row('filler-cleanup', 'cleanup', ['Remove filler words and fix grammar and punctuation', 'Sacar muletillas y arreglar gramática y puntuación', 'Tirar vícios de linguagem e corrigir gramática e pontuação'], 'have', {
      weight: 2,
      detail: [
        "AI cleanup of fillers, punctuation and capitals, with a rules fallback when AI is off",
        "Limpieza con IA de muletillas, puntuación y mayúsculas, con limpieza por reglas si la IA está apagada",
        "Limpeza com IA de vícios, pontuação e maiúsculas, com limpeza por regras se a IA estiver desligada",
      ],
    }),
    row('backtrack', 'cleanup', ['Apply spoken self-corrections', 'Aplicar las autocorrecciones dichas', 'Aplicar as autocorreções faladas'], 'partial', {
      detail: [
        "Spoken corrections (\"Monday, no, I mean Tuesday\", \"scratch that\") are applied by the AI prompt and by a rules fallback; the rules cover clear cases only and the AI behaviour has not been measured against real recordings yet",
        "Las correcciones dichas (\"el lunes, no, quise decir el martes\", \"borrá eso\") las aplica la IA y una limpieza por reglas de respaldo; las reglas cubren solo los casos claros y todavía no medimos la IA con grabaciones reales",
        "As correções faladas (\"segunda, não, quis dizer terça\", \"apaga isso\") são aplicadas pela IA e por uma limpeza por regras de reserva; as regras cobrem só os casos claros e ainda não medimos a IA com gravações reais",
      ],
    }),
    row('lists-punctuation', 'cleanup', ['Spoken lists and punctuation', 'Listas y puntuación dictadas', 'Listas e pontuação ditadas'], 'have', {
      detail: [
        "\"A list: eggs, milk and bread\" becomes a bulleted list, \"first… second…\" or \"number one… number two…\" a numbered one. Spoken punctuation (\"colon\", \"comma\", \"open paren\", \"open quote\", \"new paragraph\") turns into the symbol, in English, Spanish and Portuguese. An email gets its greeting and sign-off on their own lines; a chat stays as said",
        "\"Una lista, dos puntos, huevo, carne y leche\" arma una lista con viñetas, \"punto uno… punto dos…\" o \"primero… segundo…\" una numerada. La puntuación dicha (\"dos puntos\", \"coma\", \"abrir paréntesis\", \"abrir comillas\", \"punto y aparte\") queda como el signo, en español, inglés y portugués. Un mail queda con el saludo y la despedida en su línea; un chat queda como se dijo",
        "\"Uma lista, dois pontos, arroz, feijão e café\" vira uma lista com marcadores, \"primeiro… segundo…\" ou \"número um… número dois…\" uma numerada. A pontuação falada (\"dois pontos\", \"vírgula\", \"abre parênteses\", \"abre aspas\", \"novo parágrafo\") vira o sinal, em português, espanhol e inglês. Um e-mail fica com a saudação e a despedida na própria linha; um chat fica como foi dito",
      ],
    }),

    // Diccionario, snippets y estilos
    row('dictionary', 'personalization', ['Personal dictionary', 'Diccionario personal', 'Dicionário pessoal'], 'have', {
      weight: 2,
      detail: [
        'Words to spell right (they also bias the transcription) and replacements; fixing a dictation in the history adds the corrected names and terms by itself, with undo. Fixes made in other apps after pasting are not seen',
        'Palabras para escribir bien (también orientan la transcripción) y reemplazos; corregir un dictado en el historial suma solo los nombres y términos corregidos, con deshacer. No ve lo que se corrige en otras apps después de pegar',
        'Palavras para escrever certo (também orientam a transcrição) e substituições; corrigir um ditado no histórico adiciona sozinho os nomes e termos corrigidos, com desfazer. Não vê o que se corrige em outros apps depois de colar',
      ],
    }),
    row('snippets', 'personalization', ['Voice snippets', 'Snippets por voz', 'Snippets por voz'], 'have', {
      detail: [
        'Wispr Flow: a spoken cue inserts saved text, like a booking link or a frequent answer',
        'Wispr Flow: una frase dicha inserta un texto guardado, como un link de agenda o una respuesta frecuente',
        'Wispr Flow: uma frase falada insere um texto salvo, como um link de agenda ou uma resposta frequente',
      ],
    }),
    row('styles-by-app', 'personalization', ['Tone by app', 'Tono según la app', 'Tom conforme o app'], 'have', {
      detail: [
        "Formal, neutral or casual tone per context (email, chat, note, other), picked from the app and the field. A cleanup mode on top: raw (as spoken), clean, formal everywhere or by app, the same on the web and in the desktop app",
        "Tono formal, neutro o informal por contexto (email, chat, nota, otros), según la app y el campo. Encima, un modo de limpieza: sin limpieza (tal cual), limpio, formal en todas las apps o según la app, el mismo en la web y en la app de escritorio",
        "Tom formal, neutro ou informal por contexto (email, chat, nota, outros), conforme o app e o campo. Por cima, um modo de limpeza: sem limpeza (como falado), limpo, formal em todos os apps ou por app, o mesmo na web e no app desktop",
      ],
    }),
    row('context-names', 'personalization', ['Spell names from screen context', 'Escribir nombres según el contexto de la pantalla', 'Escrever nomes pelo contexto da tela'], 'missing'),
    row('code-mode', 'personalization', ['Dictation for code editors', 'Dictado para editores de código', 'Ditado para editores de código'], 'missing', {
      detail: [
        'Wispr Flow: knows visible variable and function names in Cursor, Windsurf and VS Code, and @-tags files in Cursor and Windsurf chat',
        'Wispr Flow: reconoce variables y funciones visibles en Cursor, Windsurf y VS Code, y etiqueta archivos con @ en el chat de Cursor y Windsurf',
        'Wispr Flow: reconhece variáveis e funções visíveis no Cursor, Windsurf e VS Code, e marca arquivos com @ no chat do Cursor e Windsurf',
      ],
    }),

    // Comandos
    row('command-mode', 'commands', ['Edit selected text by voice', 'Editar el texto seleccionado por voz', 'Editar o texto selecionado por voz'], 'have', {
      detail: [
        'Turn on Command Mode, select text in any zerosoft field, hold the shortcut and say "make it shorter" or "translate it": the selection is replaced. Off by default. Other apps need the desktop app',
        'Con Command Mode prendido, seleccionás texto en cualquier campo de zerosoft, mantenés el atajo y decís "hacelo más corto" o "traducilo": se reemplaza la selección. Apagado por defecto. Las otras apps necesitan la app de escritorio',
        'Com o Command Mode ligado, você seleciona texto em qualquer campo do zerosoft, segura o atalho e diz "deixa mais curto" ou "traduz": a seleção é substituída. Desligado por padrão. Os outros apps precisam do app desktop',
      ],
    }),
    row('transforms', 'commands', ['Saved rewrite prompts', 'Prompts de reescritura guardados', 'Prompts de reescrita salvos'], 'have', {
      detail: [
        'Built-in and saved rewrites (your own or shared with the workspace): select text and pick one from the pencil next to the dictate button, or say its name in Command Mode',
        'Reescrituras de fábrica y guardadas (propias o compartidas con el workspace): seleccionás texto y elegís una desde el lápiz junto al botón de dictar, o decís su nombre en Command Mode',
        'Reescritas de fábrica e salvas (próprias ou compartilhadas com o workspace): selecione texto e escolha uma no lápis ao lado do botão de ditar, ou diga o nome no Command Mode',
      ],
    }),

    // Escritorio, móvil y uso
    row('desktop-apps', 'apps', ['Mac and Windows desktop apps', 'Apps de escritorio para Mac y Windows', 'Apps desktop para Mac e Windows'], 'partial', {
      weight: 2,
      detail: [
        "A native app for Mac and Windows built with Tauri (source in desktop/): the system webview instead of a bundled Chromium, dictation in any app done in Rust (global shortcut, microphone, HUD, paste), a guided first run for the microphone and Accessibility, settings with language, cleanup, dictionary and history (the same ones as Voice on the web), menu bar menu, native notifications and signed updates. Not signed by Apple yet. Meeting notes with system audio are not in this version",
        "Una app nativa para Mac y Windows hecha con Tauri (código en desktop/): el webview del sistema en vez de un Chromium propio, dictado en cualquier app hecho en Rust (atajo global, micrófono, HUD, pegado), primeros pasos guiados para el micrófono y Accesibilidad, ajustes con idioma, limpieza, diccionario e historial (los mismos que Voice en la web), menú en la barra, avisos nativos y actualizaciones firmadas. Todavía sin firma de Apple. Las notas de reuniones con audio del sistema no están en esta versión",
        "Um app nativo para Mac e Windows feito com Tauri (código em desktop/): o webview do sistema em vez de um Chromium próprio, ditado em qualquer app feito em Rust (atalho global, microfone, HUD, colagem), primeiros passos guiados para o microfone e a Acessibilidade, ajustes com idioma, limpeza, dicionário e histórico (os mesmos do Voice na web), menu na barra, avisos nativos e atualizações assinadas. Ainda sem assinatura da Apple. As notas de reuniões com áudio do sistema não estão nesta versão",
      ],
    }),
    row('offline-retry', 'apps', ['Keep dictations without a connection', 'Guardar dictados sin conexión', 'Guardar ditados sem conexão'], 'partial', {
      detail: [
        "In the desktop app, a dictation that cannot reach the server stays on the computer and is sent again from the menu bar or the history. Transcription still needs the server: there is no on-device model",
        "En la app de escritorio, un dictado que no llega al servidor queda en la compu y se manda de nuevo desde la barra de menú o el historial. La transcripción sigue necesitando el servidor: no hay modelo en el dispositivo",
        "No app desktop, um ditado que não chega ao servidor fica no computador e é enviado de novo pela barra de menus ou pelo histórico. A transcrição ainda precisa do servidor: não há modelo no dispositivo",
      ],
    }),
    row('mobile-apps', 'apps', ['iOS and Android', 'iOS y Android', 'iOS e Android'], 'missing', {
      detail: [
        'Wispr Flow keyboard on iPhone and Android; Granola apps for iOS, Android and Apple Watch',
        'Teclado de Wispr Flow en iPhone y Android; apps de Granola para iOS, Android y Apple Watch',
        'Teclado do Wispr Flow no iPhone e Android; apps do Granola para iOS, Android e Apple Watch',
      ],
    }),
    row('device-sync', 'apps', ['Sync across devices', 'Sincronizar entre dispositivos', 'Sincronizar entre dispositivos'], 'partial', {
      detail: [
        "Dictionary, styles and history live on the server, so every browser and the desktop app (with your session) use the same ones. No phone app yet",
        "El diccionario, los estilos y el historial viven en el servidor: cualquier navegador y la app de escritorio (con tu sesión) usan los mismos. Todavía sin app para el teléfono",
        "O dicionário, os estilos e o histórico ficam no servidor: qualquer navegador e o app desktop (com a sua sessão) usam os mesmos. Ainda sem app para o celular",
      ],
    }),
    row('usage-stats', 'apps', ['Usage stats', 'Estadísticas de uso', 'Estatísticas de uso'], 'have', {
      detail: [
        'Words this week, dictations, minutes and the apps where you dictate most, plus an Analytics page with meetings, words per minute, activity per day and by hour against the previous period; admins see a team panel per person (numbers only, never the text)',
        'Palabras de la semana, dictados, minutos y las apps donde más dictás, y una página de Analítica con reuniones, palabras por minuto, actividad por día y por hora contra el período anterior; los admins ven un panel del equipo por persona (solo números, nunca el texto)',
        'Palavras da semana, ditados, minutos e os apps onde você mais dita, e uma página de Análises com reuniões, palavras por minuto, atividade por dia e por hora contra o período anterior; admins veem um painel da equipe por pessoa (só números, nunca o texto)',
      ],
    }),

    // Captura de reuniones
    row('botless-capture', 'capture', ['Record meetings without a bot', 'Grabar reuniones sin bot', 'Gravar reuniões sem bot'], 'partial', {
      weight: 2,
      detail: [
        "No bot: the browser asks to share a tab or the screen with its audio (Meet, Zoom or Teams on the web, or a native call app with the system audio where the browser offers it) and records it next to your mic; the meeting audio is asked by default. The Mac desktop app records the system audio natively with ScreenCaptureKit (macOS 13 or later, Screen & System Audio Recording permission). Tested with fake capture only, not yet with a real call; Windows desktop still goes through the browser share",
        "Sin bot: el navegador pide compartir una pestaña o la pantalla con su audio (Meet, Zoom o Teams web, o una app de llamadas nativa con el audio del sistema donde el navegador lo ofrece) y lo graba junto con tu micrófono; el audio de la reunión se pide por defecto. La app de escritorio de Mac graba el audio del sistema de forma nativa con ScreenCaptureKit (macOS 13 o más, permiso de Grabación de pantalla y audio del sistema). Probado solo con captura simulada, todavía no con una llamada real; el escritorio de Windows sigue por el compartir del navegador",
        "Sem bot: o navegador pede para compartilhar uma aba ou a tela com o áudio (Meet, Zoom ou Teams web, ou um app de chamada nativo com o áudio do sistema onde o navegador oferece) e grava junto com o seu microfone; o áudio da reunião é pedido por padrão. O app desktop do Mac grava o áudio do sistema de forma nativa com ScreenCaptureKit (macOS 13 ou superior, permissão de Gravação de tela e áudio do sistema). Testado só com captura simulada, ainda não com uma chamada real; o desktop do Windows continua pelo compartilhamento do navegador",
      ],
    }),
    row('auto-start', 'capture', ['Starts listening when the meeting opens', 'Empieza a escuchar al abrir la reunión', 'Começa a escutar ao abrir a reunião'], 'have', {
      detail: [
        "New meeting, Take notes on a calendar event or ⌘K open the meeting already recording the microphone (in the desktop app, also the system audio when allowed). Tab audio in the browser needs one more click because the browser asks to pick the tab. A blocked or missing microphone is shown with a retry, and a link never turns the microphone on",
        "Nueva reunión, Tomar notas de un evento del calendario o ⌘K abren la reunión ya grabando el micrófono (en la app de escritorio, también el audio del sistema si tiene permiso). El audio de una pestaña en el navegador necesita un clic más porque el navegador pide elegirla. Un micrófono bloqueado o ausente se avisa con un botón para reintentar, y un link nunca prende el micrófono",
        "Nova reunião, Fazer notas de um evento do calendário ou ⌘K abrem a reunião já gravando o microfone (no app desktop, também o áudio do sistema se tiver permissão). O áudio de uma aba no navegador precisa de mais um clique porque o navegador pede para escolher a aba. Um microfone bloqueado ou ausente é avisado com um botão para tentar de novo, e um link nunca liga o microfone",
      ],
    }),
    row('live-transcript', 'capture', ['Live transcript', 'Transcripción en vivo', 'Transcrição ao vivo'], 'have', {
      weight: 2,
      detail: [
        "Searchable transcript split into Me (mic) and Them (tab), arriving in parts of about 20 seconds",
        "Transcripción con búsqueda separada en Yo (micrófono) y Ellos (pestaña), que llega en partes de unos 20 segundos",
        "Transcrição com busca separada em Eu (microfone) e Eles (aba), que chega em partes de uns 20 segundos",
      ],
    }),
    row('calendar-sync', 'capture', ['Calendar sync and meeting reminders', 'Calendario y aviso al empezar la reunión', 'Calendário e aviso no início da reunião'], 'have', {
      weight: 2,
      detail: [
        'The Cal bookings you host or co-host plus the Google Calendar and Outlook events connected in Cal, with attendees and the call link; take notes from an event and get a reminder a few minutes before (in the page and as a browser notification) while zerosoft is open in a tab. Admins only see their own meetings, not the whole workspace',
        'Las reservas de Cal que atendés o coatendés más los eventos de Google Calendar y Outlook conectados en Cal, con asistentes y link de la llamada; se toman notas desde el evento y llega un aviso unos minutos antes (en la página y como notificación del navegador) mientras zerosoft está abierto en una pestaña. Los admins ven solo sus reuniones, no las de todo el workspace',
        'As reservas do Cal que você atende ou coatende mais os eventos do Google Calendar e do Outlook conectados no Cal, com participantes e link da chamada; dá para fazer notas a partir do evento e chega um aviso minutos antes (na página e como notificação do navegador) enquanto o zerosoft está aberto em uma aba. Admins veem só as próprias reuniões, não as do workspace todo',
      ],
    }),
    row('speaker-names', 'capture', ['Speaker names', 'Nombres de quién habla', 'Nomes de quem fala'], 'partial', {
      detail: [
        "Me and Them by audio source, separate speakers with Deepgram or AssemblyAI, and names set by hand; no names from the call",
        "Yo y Ellos según la fuente de audio, hablantes separados con Deepgram o AssemblyAI y nombres puestos a mano; sin los nombres de la llamada",
        "Eu e Eles pela fonte de áudio, falantes separados com Deepgram ou AssemblyAI e nomes definidos à mão; sem os nomes da chamada",
      ],
    }),
    row('in-person-calls', 'capture', ['In-person meetings and phone calls', 'Reuniones en persona y llamadas de teléfono', 'Reuniões presenciais e ligações'], 'partial', {
      detail: [
        "Microphone mode records in-person meetings from the browser; no phone calls and no mobile app",
        "El modo micrófono graba reuniones en persona desde el navegador; sin llamadas de teléfono ni app móvil",
        "O modo microfone grava reuniões presenciais pelo navegador; sem ligações e sem app móvel",
      ],
    }),

    // Notas y resúmenes
    row('enhanced-notes', 'notes', ['AI notes from your notes and the transcript', 'Notas con IA a partir de lo escrito y la transcripción', 'Notas com IA a partir do que você escreveu e da transcrição'], 'have', {
      weight: 2,
      detail: [
        "AI combines your notes with the transcript and the template in headings and nested bullets; your own lines stay in ink and the AI ones in gray. The note is edited in place like a document (Enter adds a bullet, Tab nests it) and saves itself",
        "La IA combina tus notas con la transcripción y la plantilla en títulos y viñetas anidadas; tus líneas quedan en tinta y las de la IA en gris. La nota se edita en el lugar como un documento (Enter suma una viñeta, Tab la anida) y se guarda sola",
        "A IA junta suas notas com a transcrição e o modelo em títulos e marcadores aninhados; suas linhas ficam em tinta e as da IA em cinza. A nota é editada no lugar como um documento (Enter adiciona um marcador, Tab aninha) e se salva sozinha",
      ],
    }),
    row('note-templates', 'notes', ['Note templates', 'Plantillas de notas', 'Modelos de notas'], 'have', {
      weight: 2,
      detail: [
        "Sales, 1:1, stand-up, interview, customer and general, plus your own",
        "Ventas, 1:1, daily, entrevista, cliente y general, más las propias",
        "Vendas, 1:1, daily, entrevista, cliente e geral, mais os próprios",
      ],
    }),
    row('note-sources', 'notes', ['See where each point came from', 'Ver de dónde sale cada punto', 'Ver de onde vem cada ponto'], 'have', {
      detail: [
        "Each point says whether it came from your notes or from the transcript",
        "Cada punto dice si salió de tus notas o de la transcripción",
        "Cada ponto diz se veio das suas notas ou da transcrição",
      ],
    }),
    row('pre-meeting-brief', 'notes', ['Pre-meeting brief', 'Brief antes de la reunión', 'Brief antes da reunião'], 'have', {
      detail: [
        'Before a meeting, AI sums up what you discussed with the same attendees and what is still open, only from your own meetings, with links to each',
        'Antes de una reunión, la IA resume lo hablado con los mismos asistentes y lo que sigue pendiente, solo con tus reuniones, con links a cada una',
        'Antes de uma reunião, a IA resume o que foi conversado com os mesmos participantes e o que segue pendente, só com as suas reuniões, com links para cada uma',
      ],
    }),
    row('follow-up-email', 'notes', ['Follow-up email', 'Email de seguimiento', 'Email de follow-up'], 'partial', {
      detail: [
        'AI drafts the follow-up from the notes, addressed to the attendees, right from the bar under the notes; you edit it and send it from your connected Gmail or Outlook, copy it, or open it in Gmail or Outlook. Sending was checked end to end with a test Outlook mailbox only',
        'La IA redacta el seguimiento con la nota, dirigido a los asistentes, desde la barra de abajo de las notas; lo editás y lo mandás desde tu Gmail u Outlook conectado, lo copiás o lo abrís en Gmail u Outlook. El envío se probó de punta a punta solo con un buzón de Outlook de prueba',
        'A IA escreve o follow-up com a nota, endereçado aos participantes, direto da barra embaixo das notas; você edita e envia do seu Gmail ou Outlook conectado, copia ou abre no Gmail ou no Outlook. O envio foi testado de ponta a ponta só com uma caixa de Outlook de teste',
      ],
    }),
    row('meeting-people', 'notes', ['Calendar event and attendees on the note', 'Evento del calendario y asistentes en la nota', 'Evento da agenda e participantes na nota'], 'partial', {
      detail: [
        "The date chip on a note picks today's event from the connected calendar (the one happening now is chosen on its own for a new note), adds attendees from the workspace or the CRM, and groups them by company. Checked with a test Google Calendar only",
        'El chip de la fecha en la nota elige el evento de hoy del calendario conectado (en una nota nueva se elige solo el que está pasando), suma asistentes del workspace o del CRM y los agrupa por empresa. Probado solo con un Google Calendar de prueba',
        'O chip da data na nota escolhe o evento de hoje da agenda conectada (numa nota nova, o que está acontecendo é escolhido sozinho), adiciona participantes do workspace ou do CRM e agrupa por empresa. Testado só com um Google Agenda de teste',
      ],
    }),

    // Chat
    row('chat-meeting', 'chat', ['Chat with one meeting', 'Chat sobre una reunión', 'Chat sobre uma reunião'], 'have', {
      weight: 2,
      detail: [
        'An "Ask anything" bar under the notes (⌘J or /) opens the chat during and after the meeting: recipes first, answers that stream in and cite the transcript time, "Say more", separate chats with their history, a fast or thorough model, a text file attached to the question and the question dictated by voice. Checked end to end with a test model; the quality of citations with real models is not measured yet',
        'Una barra "Preguntá lo que quieras" debajo de las notas (⌘J o /) abre el chat durante y después de la reunión: primero los recipes, respuestas que llegan de a pedazos y citan la hora de la transcripción, "Decime más", chats separados con su historial, modelo rápido o a fondo, un archivo de texto adjunto a la pregunta y la pregunta dictada por voz. Probado de punta a punta con un modelo de prueba; la calidad de las citas con modelos reales todavía no está medida',
        'Uma barra "Pergunte o que quiser" embaixo das notas (⌘J ou /) abre o chat durante e depois da reunião: primeiro os recipes, respostas que chegam aos poucos e citam o horário da transcrição, "Fale mais", chats separados com histórico, modelo rápido ou a fundo, um arquivo de texto anexado à pergunta e a pergunta ditada por voz. Testado de ponta a ponta com um modelo de teste; a qualidade das citações com modelos reais ainda não foi medida',
      ],
    }),
    row('chat-across', 'chat', ['Chat across meetings', 'Chat sobre muchas reuniones', 'Chat sobre várias reuniões'], 'partial', {
      weight: 2,
      detail: [
        'Questions across your meetings and the ones teammates shared with you (only what each share lets you see), with follow-ups, dates like "last week" and names of attendees. Answers stream in and link to each meeting and moment. Meetings are picked by words, names and dates, up to six of yours and three shared; there is no semantic search, so a question worded differently from what was said can miss a meeting',
        'Preguntas sobre tus reuniones y las que te compartió el equipo (solo lo que deja ver cada link), con preguntas de seguimiento, fechas como "la semana pasada" y nombres de asistentes. Las respuestas llegan de a pedazos y llevan a cada reunión y momento. Las reuniones se eligen por palabras, nombres y fechas, hasta seis propias y tres compartidas; no hay búsqueda semántica, así que una pregunta dicha con otras palabras puede no encontrar una reunión',
        'Perguntas sobre suas reuniões e as que a equipe compartilhou com você (só o que cada link deixa ver), com perguntas de seguimento, datas como "semana passada" e nomes de participantes. As respostas chegam aos poucos e levam a cada reunião e momento. As reuniões são escolhidas por palavras, nomes e datas, até seis suas e três compartilhadas; não há busca semântica, então uma pergunta dita com outras palavras pode não encontrar uma reunião',
      ],
    }),
    row('recipes', 'chat', ['Saved prompts (recipes)', 'Prompts guardados (recipes)', 'Prompts salvos (recipes)'], 'have', {
      detail: [
        'Built-in recipes (follow-up email, my todos, longer notes, TL;DR and more) and your own, run with / or from the recipe library in the meeting, on one meeting or across meetings. Create and edit them there and share them with the workspace (not by a public link)',
        'Recipes de fábrica (email de seguimiento, mis pendientes, notas más largas, resumen y más) y los propios, que se corren con / o desde la biblioteca de recipes en la reunión, sobre una reunión o sobre varias. Se crean y se editan ahí y se comparten con el workspace (no por link público)',
        'Recipes de fábrica (email de follow-up, minhas tarefas, notas mais longas, resumo e mais) e os seus, que rodam com / ou pela biblioteca de recipes na reunião, em uma reunião ou em várias. São criados e editados ali e compartilhados com o workspace (não por link público)',
      ],
    }),
    row('people-companies', 'chat', ['People and companies from meetings', 'Personas y empresas de las reuniones', 'Pessoas e empresas das reuniões'], 'partial', {
      detail: [
        "A meeting links to a CRM contact (by hand or from the Cal guest email); no automatic directory of people and companies",
        "Una reunión se vincula a un contacto del CRM (a mano o por el email del invitado de Cal); sin directorio automático de personas y empresas",
        "Uma reunião se vincula a um contato do CRM (à mão ou pelo email do convidado do Cal); sem diretório automático de pessoas e empresas",
      ],
    }),

    // Organizar y compartir
    row('share-link', 'organize', ['Share notes by link', 'Compartir notas por link', 'Compartilhar notas por link'], 'have', {
      weight: 2,
      detail: [
        'A read-only link with access for the workspace, for the people you pick or for anyone; the transcript only if you include it; change or revoke it anytime. No collaborator role yet',
        'Un link de solo lectura con acceso para el workspace, para las personas que elijas o para cualquiera; la transcripción solo si la incluís; se cambia o se revoca cuando quieras. Todavía sin rol de colaborador',
        'Um link só de leitura com acesso para o workspace, para as pessoas que você escolher ou para qualquer pessoa; a transcrição só se você incluir; dá para trocar ou revogar quando quiser. Ainda sem papel de colaborador',
      ],
    }),
    row('folders-spaces', 'organize', ['Spaces and folders', 'Espacios y carpetas', 'Espaços e pastas'], 'partial', {
      detail: [
        'Your own folders with one level of subfolders and a "Shared with me" view with what the team shared; no custom spaces with their own members',
        'Carpetas propias con un nivel de subcarpetas y la vista "Compartidas conmigo" con lo que compartió el equipo; sin espacios propios con sus miembros',
        'Pastas próprias com um nível de subpastas e a visão "Compartilhadas comigo" com o que a equipe compartilhou; sem espaços próprios com seus membros',
      ],
    }),
    row('copy-export', 'organize', ['Copy as Markdown and send by email', 'Copiar en Markdown y mandar por email', 'Copiar em Markdown e enviar por email'], 'have', {
      detail: [
        'Copy as Markdown, send to Docs or Notes, and send the follow-up email from your Gmail or Outlook or open it there',
        'Copiar en Markdown, mandar a Docs o Notes y mandar el email de seguimiento desde tu Gmail u Outlook o abrirlo ahí',
        'Copiar em Markdown, enviar para Docs ou Notes e enviar o email de follow-up do seu Gmail ou Outlook ou abrir lá',
      ],
    }),

    // Integraciones y API
    row('slack-notion', 'integrations', ['Send notes to Slack and Notion', 'Mandar notas a Slack y Notion', 'Enviar notas para Slack e Notion'], 'have', {
      detail: [
        'Post the notes to a public Slack channel with the workspace Slack app (installed from Track). Admins also create a Notion page under the page they pick, with a Notion credential saved in Flow; members copy the Markdown instead',
        'Publicar la nota en un canal público de Slack con la app de Slack del workspace (se instala desde Track). Los admins además crean una página de Notion debajo de la que elijan, con una credencial de Notion guardada en Flow; los members copian el Markdown',
        'Publicar a nota em um canal público do Slack com o app do Slack do workspace (instalado pelo Track). Admins também criam uma página do Notion abaixo da que escolherem, com uma credencial do Notion salva no Flow; members copiam o Markdown',
      ],
    }),
    row('crm-sync', 'integrations', ['Send notes to the CRM', 'Mandar notas al CRM', 'Enviar notas para o CRM'], 'have', {
      detail: [
        "The notes land on the zerosoft CRM contact timeline and next steps become CRM tasks",
        "La nota queda en el timeline del contacto del CRM de zerosoft y los próximos pasos pasan a tareas del CRM",
        "A nota fica na linha do tempo do contato do CRM do zerosoft e os próximos passos viram tarefas do CRM",
      ],
    }),
    row('zapier', 'integrations', ['Zapier', 'Zapier', 'Zapier'], 'partial', {
      detail: [
        'No Zapier app; the voice.meeting.completed and voice.notes.ready webhooks work with Zapier "Catch Hook", and Flow covers the same automations',
        'Sin app de Zapier; los webhooks voice.meeting.completed y voice.notes.ready andan con "Catch Hook" de Zapier, y Flow cubre las mismas automatizaciones',
        'Sem app do Zapier; os webhooks voice.meeting.completed e voice.notes.ready funcionam com o "Catch Hook" do Zapier, e o Flow cobre as mesmas automações',
      ],
    }),
    row('mcp-server', 'integrations', ['MCP server for AI assistants', 'Servidor MCP para asistentes de IA', 'Servidor MCP para assistentes de IA'], 'have', {
      detail: [
        'MCP server at /api/v1/voice/mcp with a voice:read key: list and read your meetings (notes and transcript), ask across them and list dictations. It only sees the key owner’s meetings',
        'Servidor MCP en /api/v1/voice/mcp con una key voice:read: listar y leer tus reuniones (nota y transcripción), preguntar sobre ellas y listar dictados. Solo ve las reuniones de quien creó la key',
        'Servidor MCP em /api/v1/voice/mcp com uma key voice:read: listar e ler suas reuniões (nota e transcrição), perguntar sobre elas e listar ditados. Só vê as reuniões de quem criou a key',
      ],
    }),
    row('api-webhooks', 'integrations', ['API and webhooks', 'API y webhooks', 'API e webhooks'], 'partial', {
      detail: [
        'API v1 with voice:read and voice:write (dictate, sessions, audio chunks, dictionary). The voice.meeting.completed and voice.notes.ready webhooks only reach webhooks created by the person who recorded; creating webhooks is for admins, so a member’s meetings do not reach any webhook yet',
        'API v1 con voice:read y voice:write (dictado, sesiones, trozos de audio, diccionario). Los webhooks voice.meeting.completed y voice.notes.ready solo llegan a los webhooks que creó quien grabó; crear webhooks es de los admins, así que las reuniones de un member todavía no llegan a ningún webhook',
        'API v1 com voice:read e voice:write (ditado, sessões, trechos de áudio, dicionário). Os webhooks voice.meeting.completed e voice.notes.ready só chegam aos webhooks criados por quem gravou; criar webhooks é para admins, então as reuniões de um member ainda não chegam a nenhum webhook',
      ],
    }),

    // Equipos, privacidad y admin
    row('team-dictionary', 'admin', ['Team dictionary and snippets', 'Diccionario y snippets del equipo', 'Dicionário e snippets da equipe'], 'have', {
      detail: [
        'Admins add words, replacements and snippets for the whole workspace; everyone uses them next to their own',
        'Los admins suman palabras, reemplazos y snippets para todo el workspace; cada persona los usa junto a los propios',
        'Admins adicionam palavras, substituições e snippets para todo o workspace; cada pessoa usa junto com os próprios',
      ],
    }),
    row('recording-notice', 'admin', ['Recording notice for attendees', 'Aviso de grabación a los asistentes', 'Aviso de gravação aos participantes'], 'partial', {
      detail: [
        "The recorder reminds you to tell attendees; nothing is posted in the call",
        "El grabador te recuerda avisar a los asistentes; no se publica nada en la llamada",
        "O gravador lembra você de avisar os participantes; nada é publicado na chamada",
      ],
    }),
    row('retention', 'admin', ['Retention and auto-deletion', 'Retención y borrado automático', 'Retenção e exclusão automática'], 'have', {
      detail: [
        'The audio is never stored. Meeting transcripts and the raw transcription of dictations are deleted automatically after the days each person picks, with a maximum the admin can set for the workspace; meeting notes and the final text of each dictation stay',
        'El audio nunca se guarda. Las transcripciones de las reuniones y la transcripción cruda de los dictados se borran solas a los días que elige cada persona, con un tope que el admin puede fijar para el workspace; las notas de la reunión y el texto final de cada dictado quedan',
        'O áudio nunca é guardado. As transcrições das reuniões e a transcrição bruta dos ditados são apagadas sozinhas depois dos dias que cada pessoa escolhe, com um limite que o admin pode definir para o workspace; as notas da reunião e o texto final de cada ditado ficam',
      ],
    }),
    row('sso-scim', 'admin', ['SSO and SCIM', 'SSO y SCIM', 'SSO e SCIM'], 'partial', {
      detail: [
        'SAML 2.0 SSO (domains proved by DNS, JIT members, optional required SSO) and SCIM 2.0 provisioning for the workspace (Okta, Entra) with an Enterprise license; no SCIM group push or single logout yet, and not yet tried against a live Okta or Entra tenant. Wispr Flow Growth (SSO) and Enterprise (SCIM); Granola Enterprise',
        'SSO SAML 2.0 (dominios probados por DNS, altas JIT, SSO exigible) y aprovisionamiento SCIM 2.0 del workspace (Okta, Entra) con licencia Enterprise; todavía sin grupos por SCIM ni single logout, y sin probar contra un tenant real de Okta o Entra. Wispr Flow Growth (SSO) y Enterprise (SCIM); Granola Enterprise',
        'SSO SAML 2.0 (domínios comprovados por DNS, membros no primeiro login, SSO obrigatório) e provisionamento SCIM 2.0 do workspace (Okta, Entra) com licença Enterprise; ainda sem grupos por SCIM nem single logout, e sem teste em um tenant real de Okta ou Entra. Wispr Flow Growth (SSO) e Enterprise (SCIM); Granola Enterprise',
      ],
    }),
  ],
};

export default parity;
