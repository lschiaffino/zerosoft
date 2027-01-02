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
 * Crew contra Orca (Stably AI, github.com/stablyai/orca, MIT), el IDE de escritorio para correr muchos agentes de
 * código en paralelo, cada uno en su worktree. También se miraron Conductor (Mac, agentes en worktrees) y los
 * background agents de Cursor (agentes en VMs en la nube que abren PRs), que es lo más cercano a Crew por correr en
 * la nube. Benchmark: docs/benchmark/crew.md. Revisado contra el código de main el 2026-12-26.
 */
const parity: ProductParity = {
  competitor: 'Orca',
  alsoCompared: ['Conductor', 'Cursor background agents'],
  lastReviewed: '2027-01-02',
  areas: [
    { id: 'tasks', label: loc(['Parallel agents', 'Agentes en paralelo', 'Agentes em paralelo']) },
    { id: 'review', label: loc(['Review and git', 'Revisión y git', 'Revisão e git']) },
    { id: 'workspace', label: loc(['Workspace', 'Espacio de trabajo', 'Espaço de trabalho']) },
    { id: 'automation', label: loc(['Bots and automation', 'Bots y automatización', 'Bots e automação']) },
    { id: 'platform', label: loc(['Platform', 'Plataforma', 'Plataforma']) },
  ],
  rows: [
    // Agentes en paralelo
    row('parallel-isolated', 'tasks', ['Several agents at once, each isolated (worktree or VM)', 'Varios agentes a la vez, cada uno aislado (worktree o VM)', 'Vários agentes ao mesmo tempo, cada um isolado (worktree ou VM)'], 'have', {
      weight: 2,
      detail: [
        'Each workspace is a persistent Vercel Sandbox VM with its own branch, up to 6 live per person; tasks that run on their own get a VM each',
        'Cada workspace es una VM persistente de Vercel Sandbox con su rama, hasta 6 vivos por persona; las tareas que corren solas tienen una VM cada una',
        'Cada workspace é uma VM persistente do Vercel Sandbox com seu branch, até 6 ativos por pessoa; as tarefas que rodam sozinhas têm uma VM cada',
      ],
    }),
    row('own-branch', 'tasks', ['Each agent on its own branch', 'Cada agente en su propia rama', 'Cada agente no seu próprio branch'], 'have', { weight: 2 }),
    row('agents-supported', 'tasks', ['Choice of coding agent', 'Elegir el agente de código', 'Escolher o agente de código'], 'partial', {
      weight: 2,
      detail: [
        'Tasks: Claude Code, Codex and Gemini CLI. Workspaces: Claude Code, Codex, OpenCode and Amp. Orca runs any CLI agent (Grok, Cursor, Copilot and more)',
        'Tareas: Claude Code, Codex y Gemini CLI. Workspaces: Claude Code, Codex, OpenCode y Amp. Orca corre cualquier agente de terminal (Grok, Cursor, Copilot y más)',
        'Tarefas: Claude Code, Codex e Gemini CLI. Workspaces: Claude Code, Codex, OpenCode e Amp. O Orca roda qualquer agente de terminal (Grok, Cursor, Copilot e mais)',
      ],
    }),
    row('model-per-task', 'tasks', ['Pick the model for each task', 'Elegir el modelo de cada tarea', 'Escolher o modelo de cada tarefa'], 'have', {
      detail: [
        'Opus, Sonnet or Haiku for Claude Code, Pro, Flash or Flash-Lite for Gemini CLI, the reasoning level for Codex; each follow-up can switch it',
        'Opus, Sonnet o Haiku para Claude Code, Pro, Flash o Flash-Lite para Gemini CLI, el nivel de razonamiento para Codex; cada seguimiento lo puede cambiar',
        'Opus, Sonnet ou Haiku para Claude Code, Pro, Flash ou Flash-Lite para Gemini CLI, o nível de raciocínio para Codex; cada acompanhamento pode trocar',
      ],
    }),
    row('own-subscription', 'tasks', ['Use your own agent subscription', 'Usar tu propia suscripción del agente', 'Usar sua própria assinatura do agente'], 'have', {
      detail: [
        "In a workspace the agent uses the workspace's own key or you sign in with your own account in its terminal. The server's key never enters a workspace",
        'En un workspace el agente usa la clave propia del workspace o entrás con tu cuenta en su terminal. La clave del servidor nunca entra a un workspace',
        'Num workspace o agente usa a chave própria do workspace ou você entra com sua conta no terminal dele. A chave do servidor nunca entra num workspace',
      ],
    }),
    row('live-status', 'tasks', ['Task list with live status', 'Lista de tareas con estado en vivo', 'Lista de tarefas com status ao vivo'], 'have', {
      weight: 2,
      detail: [
        'Repos with their workspaces, each marked working, waiting for you or done from what its terminals print; bold when something happened while you looked elsewhere. In the task list, tasks that finished since you last opened them are marked new until you open them or mark them as seen. Mark a task as unread (Shift+U, or several at once) to come back to it. N, or "Next new" on a task, opens the next one still new to you',
        'Repos con sus workspaces, cada uno marcado trabajando, te espera o terminó según lo que imprimen sus terminales; en negrita si pasó algo mientras mirabas otro. En la lista de tareas, las que terminaron desde la última vez que las abriste se marcan como nuevas hasta que las abrís o las marcás como vistas. Marcá una tarea como no leída (Shift+U, o varias a la vez) para volver a ella. N, o "Siguiente nueva" en una tarea, abre la próxima que sigue nueva para vos',
        'Repos com seus workspaces, cada um marcado trabalhando, esperando você ou terminou pelo que os terminais imprimem; em negrito se algo aconteceu enquanto você olhava outro. Na lista de tarefas, as que terminaram desde a última vez que você as abriu ficam marcadas como novas até você abrir ou marcar como vistas. Marque uma tarefa como não lida (Shift+U, ou várias de uma vez) para voltar a ela. N, ou "Próxima nova" numa tarefa, abre a próxima que ainda é nova para você',
      ],
    }),
    row('archive', 'tasks', ['Archive finished tasks and workspaces', 'Archivar tareas y workspaces terminados', 'Arquivar tarefas e workspaces terminados'], 'have', {
      detail: [
        'From the row, the task page, or several at once (Shift-click picks a range), always with Undo; archived ones leave the list for an Archived view with everything intact. Unarchive or a follow-up brings a task back',
        'Desde la fila, la página de la tarea o varias a la vez (Shift + clic elige un rango), siempre con Deshacer; las archivadas salen de la lista y quedan en Archivadas con todo intacto. Desarchivar o un seguimiento trae de vuelta la tarea',
        'Pela linha, pela página da tarefa ou várias de uma vez (Shift + clique seleciona um intervalo), sempre com Desfazer; as arquivadas saem da lista e ficam em Arquivadas com tudo intacto. Desarquivar ou um acompanhamento traz a tarefa de volta',
      ],
    }),
    row('terminal', 'tasks', ["Live terminal output of each agent", 'Salida de la terminal de cada agente en vivo', 'Saída do terminal de cada agente ao vivo'], 'have', {
      weight: 2,
      detail: [
        'An interactive terminal (xterm.js) on the VM with colors, Ctrl+C and resizing; each tab is a tmux session, so reconnecting picks it up',
        'Una terminal interactiva (xterm.js) en la VM con colores, Ctrl+C y cambio de tamaño; cada pestaña es una sesión de tmux y al reconectar sigue',
        'Um terminal interativo (xterm.js) na VM com cores, Ctrl+C e mudança de tamanho; cada aba é uma sessão do tmux e ao reconectar continua',
      ],
    }),
    row('chat-agent', 'tasks', ['Talk to a running agent (chat or terminal input)', 'Hablarle a un agente que corre (chat o terminal)', 'Falar com um agente rodando (chat ou terminal)'], 'have', {
      weight: 2,
      detail: [
        'You type into Claude Code or Codex in its terminal, or in a Chat tab that shows the same session as messages (your requests, its replies, the tools it used and the diff of each edit). You can read past sessions there and resume one in a new agent tab',
        'Le escribís a Claude Code o a Codex en su terminal, o en una pestaña Chat que muestra la misma sesión como mensajes (tus pedidos, sus respuestas, las herramientas que usó y el diff de cada edición). Ahí podés leer sesiones anteriores y retomar una en una pestaña de agente nueva',
        'Você escreve para o Claude Code ou o Codex no terminal dele, ou numa aba Chat que mostra a mesma sessão como mensagens (seus pedidos, as respostas, as ferramentas que ele usou e o diff de cada edição). Ali você lê sessões anteriores e retoma uma numa nova aba de agente',
      ],
    }),
    row('follow-up', 'tasks', ['Follow-up prompts on the same workspace', 'Pedidos de seguimiento en el mismo espacio', 'Pedidos de acompanhamento no mesmo espaço'], 'have', {
      weight: 2,
      detail: [
        'Same branch and changes, in a new VM with the earlier requests. New changes go to the open PR as another commit. A follow-up you start writing stays in your browser until you send it. A failed round shows where to fix the cause and "Try again" runs it once more in the same task',
        'Misma rama y mismos cambios, en una VM nueva con los pedidos anteriores. Lo nuevo sube al PR abierto como otro commit. Un seguimiento a medio escribir queda en tu navegador hasta que lo mandás. Una ronda que falló muestra dónde se arregla la causa y "Volver a intentar" la corre otra vez en la misma tarea',
        'Mesmo branch e mesmas mudanças, numa VM nova com os pedidos anteriores. O novo sobe ao PR aberto como outro commit. Um acompanhamento escrito pela metade fica no seu navegador até você enviar. Uma rodada que falhou mostra onde corrigir a causa e "Tentar de novo" roda ela outra vez na mesma tarefa',
      ],
    }),
    row('orchestration', 'tasks', ['A coordinator agent that splits work into workers', 'Un agente coordinador que reparte el trabajo en otros', 'Um agente coordenador que divide o trabalho em outros'], 'partial', {
      detail: [
        'Split into tasks: a model reads the request and the repo file list and proposes 2 to 6 parts; you edit them and each runs in parallel on its own branch, with a group view. When they finish, one click joins their changes in a single pull request (a 3-way merge that stops and names the files if two parts changed the same lines). Orca’s coordinator is an agent that stays alive and integrates the work itself',
        'Repartir en tareas: un modelo lee el pedido y la lista de archivos del repo y propone de 2 a 6 partes; las editás y cada una corre en paralelo en su rama, con una vista del grupo. Al terminar, un clic junta sus cambios en un solo pull request (un merge de 3 vías que frena y nombra los archivos si dos partes cambiaron las mismas líneas). El coordinador de Orca es un agente que sigue vivo e integra el trabajo él mismo',
        'Dividir em tarefas: um modelo lê o pedido e a lista de arquivos do repo e propõe de 2 a 6 partes; você edita e cada uma roda em paralelo no seu branch, com uma visão do grupo. Ao terminar, um clique junta as mudanças em um único pull request (um merge de 3 vias que para e mostra os arquivos se duas partes mudaram as mesmas linhas). O coordenador do Orca é um agente que continua vivo e integra o trabalho sozinho',
      ],
    }),
    row('needs-you', 'tasks', ['Notice when an agent needs you', 'Aviso cuando un agente te necesita', 'Aviso quando um agente precisa de você'], 'have', {
      detail: [
        'A notice in the suite inbox (and as a browser notification if you turned them on) when a task is ready or fails (you choose ready or failed, only failed, or never); in workspaces, "Waiting for you" and bold in the list, and the same notice when the agent starts waiting or finishes while you are in another tab or app (the browser tab has to stay open)',
        'Un aviso en la bandeja de la suite (y del navegador si los prendiste) cuando una tarea está lista o falla (elegís lista o falla, solo falla, o nunca); en los workspaces, "Te espera" y negrita en la lista, y el mismo aviso cuando el agente pasa a esperarte o termina mientras estás en otra pestaña u otra app (la pestaña del navegador tiene que seguir abierta)',
        'Um aviso na caixa de entrada da suíte (e do navegador se você ativou) quando uma tarefa fica pronta ou falha (você escolhe pronta ou falha, só falha, ou nunca); nos workspaces, "Esperando você" e negrito na lista, e o mesmo aviso quando o agente passa a esperar você ou termina enquanto você está em outra aba ou outro app (a aba do navegador precisa continuar aberta)',
      ],
    }),
    row('usage', 'tasks', ['Agent usage and limits per account', 'Uso y límites del agente por cuenta', 'Uso e limites do agente por conta'], 'have', {
      detail: [
        'What each task and round cost, the month total and a monthly spend limit for the workspace',
        'Lo que costó cada tarea y cada ronda, el total del mes y un tope de gasto mensual del workspace',
        'O que cada tarefa e cada rodada custou, o total do mês e um limite de gasto mensal do workspace',
      ],
    }),

    // Revisión y git
    row('diff', 'review', ['Diff of the changes, file by file', 'Diff de los cambios, archivo por archivo', 'Diff das alterações, arquivo por arquivo'], 'have', {
      weight: 2,
      detail: [
        'Mark each file as viewed to fold it, with a count of how many are left. After a follow-up, files the agent changed again come back open with a notice, and the rest stay viewed. "Last round" shows only the files the last follow-up changed, and lists the ones it put back as they were. Between changes, show 20 more unchanged lines at a time, or all of them',
        'Marcá cada archivo como visto para plegarlo, con la cuenta de cuántos faltan. Después de un seguimiento, los archivos que el agente volvió a cambiar vuelven abiertos con un aviso, y el resto sigue visto. "Última ronda" muestra solo los archivos que cambió el último seguimiento, y nombra los que dejó como estaban. Entre cambios, mostrás de a 20 líneas más sin cambios, o todas',
        'Marque cada arquivo como visto para recolhê-lo, com a contagem de quantos faltam. Depois de um acompanhamento, os arquivos que o agente mudou de novo voltam abertos com um aviso, e o resto continua visto. "Última rodada" mostra só os arquivos que o último acompanhamento mudou, e lista os que ele deixou como estavam. Entre mudanças, mostre mais 20 linhas sem mudanças por vez, ou todas',
      ],
    }),
    row('open-pr', 'review', ['Open a pull request from the app', 'Abrir un pull request desde la app', 'Abrir um pull request pelo app'], 'have', {
      weight: 2,
      detail: ['Commit, branch and PR created with your GitHub account from the server', 'Commit, rama y PR creados con tu cuenta de GitHub desde el servidor', 'Commit, branch e PR criados com sua conta do GitHub a partir do servidor'],
    }),
    row('local-patch', 'review', ['Take the changes to your own computer', 'Llevarte los cambios a tu máquina', 'Levar as mudanças para o seu computador'], 'have', {
      detail: [
        'Download or copy the diff as a .patch with its git apply command, or, once the PR is open, copy the command that gets the branch and switches to it',
        'Bajá o copiá el diff como .patch con su comando git apply o, con el PR abierto, copiá el comando que trae la rama y te pasa a ella',
        'Baixe ou copie o diff como .patch com o comando git apply ou, com o PR aberto, copie o comando que traz o branch e muda para ele',
      ],
    }),
    row('diff-notes', 'review', ['Notes on diff lines sent back to the agent', 'Notas en líneas del diff que vuelven al agente', 'Notas em linhas do diff enviadas de volta ao agente'], 'have', {
      weight: 2,
      detail: [
        'A note on any line of the diff or on a range of lines in a row (drag the + with the mouse, hold and slide it with a finger, or Shift + click), sent with the next follow-up on the same branch, with or without text. A note with unsaved text isn\'t lost to a stray Esc or a click on another line',
        'Una nota en cualquier línea del diff o sobre varias líneas seguidas (arrastrando el + con el mouse, dejando el dedo y deslizándolo, o con Shift + clic), que sale con el próximo seguimiento en la misma rama, con o sin texto. Una nota con texto sin guardar no se pierde por un Esc de más ni por tocar otra línea',
        'Uma nota em qualquer linha do diff ou sobre várias linhas seguidas (arrastando o + com o mouse, segurando e deslizando com o dedo, ou com Shift + clique), enviada com o próximo acompanhamento no mesmo branch, com ou sem texto. Uma nota com texto não salvo não se perde por um Esc a mais nem por tocar em outra linha',
      ],
    }),
    row('commit-message', 'review', ['Drafted commit message and PR description', 'Mensaje de commit y descripción del PR redactados', 'Mensagem de commit e descrição do PR redigidas'], 'have', {
      detail: [
        'The model writes the PR title and description, or the commit message of a follow-up, from the diff; you review and edit them before opening or pushing',
        'El modelo redacta el título y la descripción del PR, o el mensaje del commit de un seguimiento, desde el diff; los revisás y editás antes de abrir o subir',
        'O modelo escreve o título e a descrição do PR, ou a mensagem do commit de um acompanhamento, a partir do diff; você revisa e edita antes de abrir ou enviar',
      ],
    }),
    row('ci-feedback', 'review', ['Send failing checks or review comments back to the agent', 'Mandar checks en rojo o comentarios del review al agente', 'Enviar checks falhando ou comentários do review ao agente'], 'have', {
      weight: 2,
      detail: [
        'Failing Actions jobs with the end of their log, other failing checks and the PR comments; you pick which go with the next follow-up on the same branch',
        'Jobs de Actions en rojo con el final del log, otros checks en rojo y los comentarios del PR; elegís cuáles salen con el próximo seguimiento en la misma rama',
        'Jobs do Actions falhando com o final do log, outros checks falhando e os comentários do PR; você escolhe quais vão com o próximo acompanhamento no mesmo branch',
      ],
    }),
    row('edit-files', 'review', ['Edit files yourself in the workspace', 'Editar archivos vos mismo en el espacio', 'Editar arquivos você mesmo no espaço'], 'have', {
      detail: [
        'A Files tab lists the repo, filters it and edits text files (Cmd/Ctrl+S saves). It never overwrites a file the agent changed after you opened it. Plain text area, no syntax highlighting yet',
        'Una pestaña Archivos lista el repo, lo filtra y edita archivos de texto (Cmd/Ctrl+S guarda). Nunca pisa un archivo que el agente cambió después de que lo abriste. Un área de texto simple, todavía sin resaltado de sintaxis',
        'Uma aba Arquivos lista o repo, filtra e edita arquivos de texto (Cmd/Ctrl+S salva). Nunca sobrescreve um arquivo que o agente mudou depois que você abriu. Uma área de texto simples, ainda sem destaque de sintaxe',
      ],
    }),

    // Espacio de trabajo
    row('browser', 'workspace', ['Embedded browser and design mode', 'Navegador embebido y modo diseño', 'Navegador embutido e modo design'], 'partial', {
      detail: [
        "A Preview tab shows the dev server running in the workspace's VM, on the port you choose, inside a pane (reload, open in a new tab, turn off). It is private: only you can open it, through zerosoft with your session, and the VM address is never shown. No design mode yet",
        'Una pestaña Vista previa muestra el dev server que corre en la VM del workspace, en el puerto que elijas, dentro de un panel (recargar, abrir en otra pestaña, apagar). Es privada: solo vos la abrís, por zerosoft con tu sesión, y la dirección de la VM nunca se muestra. Todavía sin modo diseño',
        'Uma aba Pré-visualização mostra o dev server que roda na VM do workspace, na porta que você escolher, dentro de um painel (recarregar, abrir em outra aba, desligar). É privada: só você abre, pelo zerosoft com a sua sessão, e o endereço da VM nunca aparece. Ainda sem modo design',
      ],
    }),
    row('splits', 'workspace', ['Split panes for agents, terminals, browser and diffs', 'Paneles divididos para agentes, terminales, navegador y diffs', 'Painéis divididos para agentes, terminais, navegador e diffs'], 'have', {
      weight: 2,
      detail: [
        'Agent, terminal, changes, pull request and preview tabs in a split tree per workspace (drag a tab to an edge to split), saved in your browser',
        'Pestañas de agente, terminal, cambios, pull request y vista previa en un árbol de paneles por workspace (arrastrás una pestaña a un borde para dividir), guardado en tu navegador',
        'Abas de agente, terminal, alterações, pull request e pré-visualização numa árvore de painéis por workspace (arraste uma aba para uma borda para dividir), salva no seu navegador',
      ],
    }),
    row('issues', 'workspace', ['Start a task from a GitHub or Linear issue', 'Arrancar una tarea desde un issue de GitHub o Linear', 'Iniciar uma tarefa a partir de uma issue do GitHub ou Linear'], 'have', {
      detail: [
        "From the repository's GitHub issues (search or number) or from a Track issue (the suite's Linear), for a task or a workspace (the agent starts with the issue). The PR closes the issue when it merges",
        'Desde los issues de GitHub del repo (con búsqueda o por número) o desde un issue de Track (el Linear de la suite), para una tarea o un workspace (el agente arranca con el issue). El PR cierra el issue al mergearse',
        'A partir das issues do GitHub do repositório (com busca ou pelo número) ou de uma issue do Track (o Linear da suíte), para uma tarefa ou um workspace (o agente começa com a issue). O PR fecha a issue quando é mergeado',
      ],
    }),
    row('quick-open', 'workspace', ['Jump to any task', 'Saltar a cualquier tarea', 'Pular para qualquer tarefa'], 'have', {
      detail: [
        'Ctrl/Cmd+J jumps to a workspace, Cmd+K finds workspaces and tasks, Alt+Shift shortcuts for tabs, panes and workspaces. Task search looks at the title, request and follow-ups (any word order, accents ignored, #123 for a PR or issue), and the task list filters by repository. From a task, J and K go to the next and previous one in the list',
        'Ctrl/Cmd+J salta a un workspace, Cmd+K encuentra workspaces y tareas, atajos con Alt+Shift para pestañas, paneles y workspaces. La búsqueda de tareas mira el título, el pedido y los seguimientos (en cualquier orden, sin importar acentos, #123 para un PR o issue), y la lista filtra por repositorio. Desde una tarea, J y K van a la siguiente y a la anterior de la lista',
        'Ctrl/Cmd+J vai para um workspace, Cmd+K encontra workspaces e tarefas, atalhos com Alt+Shift para abas, painéis e workspaces. A busca de tarefas olha o título, o pedido e os acompanhamentos (em qualquer ordem, sem ligar para acentos, #123 para um PR ou issue), e a lista filtra por repositório. De uma tarefa, J e K vão para a próxima e a anterior da lista',
      ],
    }),
    row('previews', 'workspace', ['Previews of images, PDFs and Markdown', 'Vistas previas de imágenes, PDFs y Markdown', 'Pré-visualização de imagens, PDFs e Markdown'], 'have', {
      detail: [
        'In the Files tab: images (up to 2 MB), PDFs (up to 3 MB, every page, drawn without running anything in the file) and Markdown (rendered safely, with Edit and Preview)',
        'En la pestaña Archivos: imágenes (hasta 2 MB), PDFs (hasta 3 MB, todas las páginas, dibujadas sin ejecutar nada del archivo) y Markdown (render seguro, con Editar y Vista previa)',
        'Na aba Arquivos: imagens (até 2 MB), PDFs (até 3 MB, todas as páginas, desenhadas sem executar nada do arquivo) e Markdown (render seguro, com Editar e Pré-visualização)',
      ],
    }),
    row('remote', 'workspace', ['Runs when your laptop sleeps', 'Sigue corriendo con la laptop dormida', 'Continua rodando com o laptop dormindo'], 'better', {
      detail: ['Every task runs in the cloud. Orca needs a remote server or an SSH host for that', 'Toda tarea corre en la nube. Orca necesita un servidor remoto o un host SSH para eso', 'Toda tarefa roda na nuvem. O Orca precisa de um servidor remoto ou um host SSH para isso'],
    }),

    // Bots y automatización
    row('bots', 'automation', ['Bots you ask from Slack, Linear or GitHub', 'Bots a los que pedís desde Slack, Linear o GitHub', 'Bots que você aciona pelo Slack, Linear ou GitHub'], 'missing'),
    row('schedules', 'automation', ['Scheduled and triggered runs', 'Corridas programadas o por evento', 'Execuções agendadas ou por evento'], 'partial', {
      detail: [
        'A Flow step starts a Crew task on a schedule or on any Flow trigger. Orca also triggers on a new PR or a failing check of the same repository',
        'Un paso de Flow empieza una tarea de Crew con un horario o con cualquier disparador de Flow. Orca además dispara al abrirse un PR o al fallar un check del mismo repo',
        'Um passo do Flow inicia uma tarefa do Crew com um horário ou com qualquer gatilho do Flow. O Orca também dispara quando abre um PR ou falha um check do mesmo repositório',
      ],
    }),
    row('cli', 'automation', ['CLI to drive everything', 'CLI para manejar todo', 'CLI para controlar tudo'], 'missing'),

    // Plataforma
    row('share', 'platform', ['Share a task with your team, read-only', 'Compartir una tarea con tu equipo, en solo lectura', 'Compartilhar uma tarefa com sua equipe, só leitura'], 'better', { competitorHas: false }),
    row('secrets', 'platform', ['Your Git token never reaches the agent', 'Tu token de Git nunca llega al agente', 'Seu token do Git nunca chega ao agente'], 'better', { competitorHas: false }),
    row('web', 'platform', ['Works in the browser, no install', 'Anda en el navegador, sin instalar', 'Funciona no navegador, sem instalar'], 'better', { competitorHas: false }),
    row('mobile', 'platform', ['Mobile app with notifications', 'App para el teléfono con avisos', 'App de celular com notificações'], 'missing'),
    row('plugins', 'platform', ['Plugins and themes', 'Plugins y temas', 'Plugins e temas'], 'partial', {
      detail: ['The five zerosoft looks, light and dark. No plugins', 'Los cinco aspectos de zerosoft, claro y oscuro. Sin plugins', 'Os cinco visuais do zerosoft, claro e escuro. Sem plugins'],
    }),
    row('open-source', 'platform', ['Open source and self-hostable', 'Open source y para tu propio servidor', 'Open source e para seu próprio servidor'], 'have'),
  ],
};

export default parity;
