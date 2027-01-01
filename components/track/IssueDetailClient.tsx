'use client';

import LocalText from '@/components/ui/LocalText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { issueKeyAction, issueKeyHint } from '@/lib/track-keys';
import { formatDate, relDate } from '@/lib/utils';
import type { CommandAction } from '@/lib/cmdk-context';
import { openCommandMenu } from '@/lib/cmdk-context';
import IssueActivityTimeline from './IssueActivityTimeline';
import IssueFlowRuns from './IssueFlowRuns';
import InlineCommentComposer from './InlineCommentComposer';
import { normalizeQuote, useInlineHighlights, type InlineAnchor } from './inlineComments';
import IssueAttachments from './IssueAttachments';
import dynamic from 'next/dynamic';
import { IssueGithubPanel, useIssueGithub } from './IssueGithub';
import IssueCrew, { crewStartHref, crewWorkspaceHref } from './IssueCrew';
import { IssueLinksPanel } from './IssueLinks';
import { IssueRequesterPanel } from './IssueRequester';
import { Popover, TrackToast, useToday } from './InlineEditors';
import { branchNameFor } from '@/lib/track-branch';
import { branchCopied } from './trackPrefs';
import { TriageBanner } from './TriagePanel';
import { IssueMainExtras, IssueSideExtras } from './triage/IssueExtras';
import RichEditor, { type UploadResult } from './RichEditor';
import TrackIcon from './TrackIcon';
import IssueSubscription from './IssueSubscription';
import IssueReminder from './IssueReminder';
import IssueSidebar from './IssueSidebar';
import SubIssues, { ProgressRing } from './SubIssues';
import { labelsForTeam, useWorkspaceLabels } from './LabelPicker';
import { applyIssuePatch, findDoneStatus, findOpenStatus, formatDay, inversePatch, type IssuePatch } from '@/lib/track-tasks';
import { useIssueStore, type ProjectContext } from './useIssueStore';
import { issueHref, isTypingTarget as isTextTarget, rowTargetId, useTrackCommands } from './trackCommands';
import { readListNav } from './trackNav';
import { noteOpenIssue, restoreCursorOnReturn } from './kbCursor';
import { TRACK_ISSUE_SERVER_CHANGED, TRACK_VIEWS_CHANGED } from './trackEvents';
import { dropUndo, pushNotice, pushUndo, scheduleDelete } from './trackUndo';
import { issueCopyDefaults } from './issueCopy';
import { requestRename } from './InlineTitleEdit';
import { fetchDuplicateMark, requestMarkDuplicate, requestUnmarkDuplicate, undoMarkDuplicate } from './duplicateApi';
import type { DuplicateMarkView } from '@/lib/track-duplicates';
import { inboxListHref } from '@/lib/track-inbox-panel';
import { useTrackLive } from './useTrackLive';
import { useReleases } from './useReleases';
import type { TrackUiLabels } from './ui-labels';
import type { TrackCycleRow, TrackStatusRow } from '@/lib/db';
import type { CommentReaction, IssueReaction } from '@/lib/track-ux';
import IssueReactions from './IssueReactions';
import type {
  IssueParentSummary,
  ProjectMember,
  TrackIssueAttachmentWithAuthor,
  TrackIssueActivityWithAuthor,
  TrackIssueRelationWithTarget,
  TrackIssueWithStatus,
} from '@/lib/track-data';
import { projectPath, teamKeyOf, teamPath } from '@/lib/track-routes';
import { requestConvertToProject } from './convertToProjectApi';
import { TRACK_MARKDOWN_MAX } from '@/lib/track-markdown';
import { offlineFetch, offlineOwner, pendingWrites } from '@/lib/offline-fetch';

const QuickIssueModal = dynamic(() => import('./QuickIssueModal'));
const DescriptionHistoryDialog = dynamic(() => import('./DescriptionHistoryDialog'));

interface DetailLabels {
  back: string;
  properties: {
    status: string;
    priority: string;
    assignee: string;
    cycle: string;
    estimate: string;
    dueDate: string;
    labels: string;
    noAssignee: string;
    none: string;
    title: string;
    estimatePlaceholder: string;
    estimateUnit: string;
  };
  priorities: Array<{ value: string; label: string }>;
  subtasks: {
    title: string;
    add: string;
    empty: string;
    hasSubtasks: string;
  };
  attachments: {
    title: string;
    upload: string;
    drop: string;
    empty: string;
    delete: string;
    size: string;
    tooLarge: string;
    typeNotAllowed: string;
    uploadError: string;
  };
  activity: {
    title: string;
    created: string;
    statusChange: string;
    assigneeChange: string;
    priorityChange: string;
    cycleChange: string;
    dueDateChange: string;
    estimateChange: string;
    titleChange: string;
    descriptionChange: string;
    relationAdded: string;
    relationRemoved: string;
    attachmentAdded: string;
    subtaskAdded: string;
    closed: string;
    reopened: string;
    commented: string;
    from: string;
    to: string;
    unassigned: string;
    addComment: string;
    submitComment: string;
    empty: string;
    editComment: string;
    deleteComment: string;
    deleteCommentConfirm: string;
    saveComment: string;
    cancelEdit: string;
    edited: string;
  };
  relations: {
    title: string;
    outgoing: string;
    incoming: string;
    blocks: string;
    blockedBy: string;
    related: string;
    duplicates: string;
    duplicatedBy: string;
    add: string;
    remove: string;
    empty: string;
    selectIssue: string;
    selectType: string;
    notFound: string;
    duplicate: string;
    self: string;
    error: string;
    cancel: string;
  };
  actions: {
    close: string;
    reopen: string;
  };
  description: string;
  untitled: string;
  createdOn: string;
  edit: {
    title: string;
    descriptionPlaceholder: string;
    more: string;
    copyBranch: string;
    copied: string;
    addSubtask: string;
    addAttachment: string;
    addRelation: string;
    editDescription: string;
  };
  subscription: {
    subscribe: string;
    unsubscribe: string;
    subscribed: string;
    notSubscribed: string;
    error: string;
  };
}

interface IssueDetailClientProps {
  locale: string;
  userId: string;
  initialIssue: TrackIssueWithStatus;
  initialProjectName: string;
  initialStatuses: TrackStatusRow[];
  initialCycles: TrackCycleRow[];
  initialMilestones?: Array<{ id: string; name: string }>;
  /** Recordatorio de la persona para este issue. */
  initialReminder?: { remindAt: string; sentAt: string | null } | null;
  initialMembers: ProjectMember[];
  initialChildren: TrackIssueWithStatus[];
  initialParentChain: IssueParentSummary[];
  initialAttachments: TrackIssueAttachmentWithAuthor[];
  initialActivities: TrackIssueActivityWithAuthor[];
  initialRelations: TrackIssueRelationWithTarget[];
  initialReactions?: CommentReaction[];
  /** Reacciones en el issue mismo (debajo de la descripción). */
  initialIssueReactions?: IssueReaction[];
  /** Si la persona recibe los avisos del issue. */
  initialSubscribed: boolean;
  /** Si el issue está en sus favoritos (estrella). */
  initialFavorite?: boolean;
  /** Marca de duplicado (banner "Duplicado de…"); el original solo si quien mira lo ve. */
  initialDuplicateMark?: DuplicateMarkView | null;
  /** Escala de estimación del team (⇧E). */
  estimateScale?: string;
  labels: DetailLabels;
  /** Labels del quick-create y de la edición en línea. */
  ui: TrackUiLabels;
  /** Borrar es solo para owner/admin (igual que el borrado masivo). */
  canDelete?: boolean;
  /** Puede usar Crew: "Empezar en Crew" en el menú y las tareas que salieron del issue. */
  crew?: boolean;
  /**
   * Abierto en el panel de la bandeja, al lado de la lista: J/K son de la
   * lista, Esc y la cruz vuelven a la bandeja.
   */
  panel?: boolean;
}

/** La bandeja con los filtros y la pestaña que tenía (sin el aviso abierto). */
function inboxHref(): string {
  return inboxListHref(window.location.search);
}

function parseDescription(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((b: { text?: string }) => b.text ?? '').join('\n');
    return raw;
  } catch {
    return raw;
  }
}

/**
 * Textarea que crece con el contenido (el título editable en línea). Se vuelve
 * a medir cuando cambia su ancho o terminan de cargar las fuentes: medido una
 * sola vez, un título de dos renglones quedaba cortado en uno si la fuente del
 * aspecto llegaba después o el panel cambiaba de ancho.
 */
function useAutosize(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = 'auto';
      const cs = getComputedStyle(el);
      // scrollHeight incluye el padding; con content-box la altura no, con border-box suma el borde.
      const adjust =
        cs.boxSizing === 'border-box'
          ? parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)
          : -(parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom));
      el.style.height = `${el.scrollHeight + (adjust || 0)}px`;
    };
    fit();
    let width = el.clientWidth;
    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (el.clientWidth === width) return;
            width = el.clientWidth;
            fit();
          });
    ro?.observe(el);
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) fit();
    });
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [value]);
  return ref;
}

const RELATION_TYPES = ['blocks', 'related', 'duplicates'] as const;

function isTypingTarget(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  return Boolean(node && (node.isContentEditable || node.closest?.('input, textarea, select, dialog, [role="dialog"]')));
}

const NO_ISSUE_REACTIONS: IssueReaction[] = [];

/**
 * Página del issue al estilo Linear: breadcrumb proyecto › padre › issue,
 * título grande editable, descripción con el editor, sub-issues con progreso,
 * línea de tiempo densa con hilos y reacciones, y el panel de propiedades a
 * la derecha. Todo se maneja con el teclado (S, P, A, L, ⌘K, ⌘⇧O, ⌘Z) y se
 * actualiza en vivo con los cambios de otros.
 */
export default function IssueDetailClient({
  locale,
  userId,
  initialIssue,
  initialProjectName,
  initialStatuses: statusesProp,
  initialCycles,
  initialMilestones = [],
  initialReminder,
  initialMembers,
  initialChildren,
  initialParentChain,
  initialAttachments,
  initialActivities,
  initialRelations,
  initialReactions = [],
  initialIssueReactions = NO_ISSUE_REACTIONS,
  initialSubscribed,
  initialFavorite = false,
  initialDuplicateMark = null,
  estimateScale,
  labels,
  ui,
  canDelete = false,
  crew = false,
  panel = false,
}: IssueDetailClientProps) {
  const t = useTranslations('track');
  const tx = useTranslations('track.ux');
  const tc = useTranslations('track.ux.cmd');
  const router = useRouter();
  const today = useToday();
  const [issue, setIssue] = useState(initialIssue);
  const issueRef = useRef(issue);
  issueRef.current = issue;
  const github = useIssueGithub(issue.id);
  const [attachments, setAttachments] = useState(initialAttachments);
  const [activities, setActivities] = useState(initialActivities);
  const [reactions, setReactions] = useState(initialReactions);
  const [relations, setRelations] = useState(initialRelations);
  const [parentChain, setParentChain] = useState(initialParentChain);
  const [uploading, setUploading] = useState(false);
  const [pickSignal, setPickSignal] = useState(0);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState(initialIssue.title);
  const [descDraft, setDescDraft] = useState(() => parseDescription(initialIssue.description));
  const [composerSignal, setComposerSignal] = useState(0);
  // Composer modal de sub-issue (⌘⇧O, "Crear sub-issue desde el comentario"): null = cerrado.
  const [subComposer, setSubComposer] = useState<{ title?: string; description?: string } | null>(null);
  // "Make a copy…": el composer con lo de este issue; al crear se abre la copia.
  const [copyComposer, setCopyComposer] = useState(false);
  const [descHistory, setDescHistory] = useState(false);
  // Secciones que no se muestran vacías (como Linear): se abren desde el menú "+".
  const [linksSignal, setLinksSignal] = useState(0);
  // Marcar o quitar un duplicado mueve sus vínculos: el panel de Links se vuelve a pedir.
  const [linksRefresh, setLinksRefresh] = useState(0);
  const [summarizeSignal, setSummarizeSignal] = useState(0);
  const [requestSignal, setRequestSignal] = useState(0);
  const subscriptionApi = useRef<{ subscribed: boolean; toggle: () => void } | null>(null);
  // Estrella (favoritos en el sidebar, como Linear).
  const [favorite, setFavorite] = useState(initialFavorite);
  // Estados del team: se vuelven a pedir cuando aparece uno nuevo (el Duplicate de la primera marca).
  const [initialStatuses, setTeamStatuses] = useState(statusesProp);
  const [dupMark, setDupMark] = useState<DuplicateMarkView | null>(initialDuplicateMark);
  const toggleFavorite = useCallback(async () => {
    const next = !favorite;
    setFavorite(next);
    const res = await fetch(`/api/track/issues/${issueRef.current.id}/favorite`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: next }),
    }).catch(() => null);
    if (!res?.ok) {
      setFavorite(!next);
      setSaveError(ui.inline.saveError);
      return;
    }
    window.dispatchEvent(new Event(TRACK_VIEWS_CHANGED));
    pushNotice(next ? tx('fav.added') : tx('fav.removed'));
  }, [favorite, tx, ui.inline.saveError]);
  // Aviso para lectores de pantalla tras copiar (rama o link).
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mac, setMac] = useState(true);
  const [allLabels] = useWorkspaceLabels();
  const workspaceLabels = useMemo(() => labelsForTeam(allLabels, issue.project_id), [allLabels, issue.project_id]);
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);
  const titleRef = useAutosize(titleDraft);
  const titleFocused = useRef(false);

  // URL como Linear: /app/track/issue/WEB-12/titulo (también si se entró por el UUID o por un ID viejo).
  useEffect(() => {
    const m = /^(.*?\/app\/track\/)(issues\/[^/?#]+|issue\/[^?#]+)$/.exec(window.location.pathname);
    if (!m) return;
    const canonical = `${m[1]}${issueHref(issue).replace('/app/track/', '')}`;
    if (canonical !== window.location.pathname) {
      window.history.replaceState(window.history.state, '', `${canonical}${window.location.search}${window.location.hash}`);
    }
  }, [issue]);

  // ?sub=1 (⌘⇧O desde una lista): abre el composer de sub-issues.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('sub') !== '1') return;
    setSubComposer({});
    sp.delete('sub');
    const qs = sp.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, []);

  // Releases del team del issue (chip del panel y "Add to release…" en ⌘K).
  const allReleases = useReleases();
  const teamReleases = useMemo(() => allReleases.filter((r) => r.project_id === issue.project_id), [allReleases, issue.project_id]);
  const project = useMemo<ProjectContext & { releases: typeof teamReleases }>(
    () => ({
      id: issue.project_id,
      name: initialProjectName,
      statuses: initialStatuses,
      members: initialMembers,
      cycles: initialCycles,
      milestones: initialMilestones,
      labels: workspaceLabels,
      releases: teamReleases,
    }),
    [issue.project_id, initialProjectName, initialStatuses, initialMembers, initialCycles, initialMilestones, workspaceLabels, teamReleases],
  );
  const projectMap = useMemo(() => ({ [project.id]: project }), [project]);
  const updatedLabel = useCallback(
    (what: string, count: number) => (count === 1 ? tx('undo.updatedOne', { id: what }) : tx('undo.updatedMany', { count })),
    [tx],
  );
  const childStore = useIssueStore(initialChildren, projectMap, {
    saveError: ui.inline.saveError,
    createError: ui.inline.createError,
    noDoneStatus: ui.inline.noDoneStatus,
    updated: updatedLabel,
  });
  const setChildren = childStore.setIssues;

  // ---------- Recargas (también las dispara el sondeo en vivo) ----------

  const refreshIssue = useCallback(async () => {
    const res = await fetch(`/api/track/issues/${issue.id}`).catch(() => null);
    if (!res?.ok) return;
    const next = (await res.json()) as TrackIssueWithStatus;
    setIssue(next);
    // El título y la descripción solo se pisan si no se están editando.
    if (!titleFocused.current) setTitleDraft(next.title);
    if (!descOpen.current && !descTimer.current) {
      const text = parseDescription(next.description);
      descSaved.current = text.trim();
      descLatest.current = text;
      setDescDraft(text);
    }
  }, [issue.id]);

  const refreshChildren = useCallback(async () => {
    const res = await fetch(`/api/track/issues/${issue.id}/children`).catch(() => null);
    if (res?.ok) setChildren(((await res.json()) as { rows: TrackIssueWithStatus[] }).rows);
  }, [issue.id, setChildren]);

  const refreshAttachments = useCallback(async () => {
    const res = await fetch(`/api/track/issues/${issue.id}/attachments`).catch(() => null);
    if (res?.ok) setAttachments(((await res.json()) as { rows: TrackIssueAttachmentWithAuthor[] }).rows);
  }, [issue.id]);

  const refreshActivities = useCallback(async () => {
    const res = await fetch(`/api/track/issues/${issue.id}/activities`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { rows: TrackIssueActivityWithAuthor[]; reactions?: CommentReaction[] };
    setActivities(data.rows);
    if (data.reactions) setReactions(data.reactions);
  }, [issue.id]);

  // ---------- Comentarios en línea sobre la descripción (como Linear) ----------
  const descSection = useRef<HTMLElement>(null);
  const [inlineDraft, setInlineDraft] = useState<{ quote: string; at: { top: number; left: number } } | null>(null);
  const inlineAnchors = useMemo<InlineAnchor[]>(() => {
    const out: InlineAnchor[] = [];
    for (const a of activities) {
      if (a.type !== 'comment') continue;
      let meta: { commentId?: string; anchor?: string | null; parentId?: string | null; resolvedAt?: string | null } = {};
      try {
        meta = JSON.parse(a.meta) as typeof meta;
      } catch {
        continue;
      }
      if (meta.anchor && !meta.parentId && !meta.resolvedAt) out.push({ id: String(meta.commentId ?? a.id), quote: meta.anchor });
    }
    return out;
  }, [activities]);
  /** Lleva al hilo de un comentario en línea y lo marca un momento. */
  const openInlineComment = useCallback((commentId: string) => {
    const el = document.getElementById(`comment-${commentId}`);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    el.classList.add('is-flash');
    window.setTimeout(() => el.classList.remove('is-flash'), 1600);
  }, []);
  // Después de publicar, el hilo nuevo se muestra cuando ya está en la lista.
  const [pendingThread, setPendingThread] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingThread || !document.getElementById(`comment-${pendingThread}`)) return;
    openInlineComment(pendingThread);
    setPendingThread(null);
  }, [activities, pendingThread, openInlineComment]);
  // Al cerrar el composer el foco vuelve a la descripción (un segundo Esc no saca del issue).
  const closeInline = useCallback(() => {
    setInlineDraft(null);
    requestAnimationFrame(() => descSection.current?.querySelector<HTMLElement>('.track-description-editor .track-rte-content')?.focus({ preventScroll: true }));
  }, []);
  useInlineHighlights(
    () => descSection.current?.querySelector<HTMLElement>('.track-description-editor .track-rte-content') ?? null,
    inlineAnchors,
    descDraft,
    openInlineComment,
  );

  const refreshRelations = useCallback(async () => {
    // La marca de duplicado va con las relaciones: borrar la relación o un cambio de otro la saca.
    const [res, mark] = await Promise.all([fetch(`/api/track/issues/${issue.id}/relations`).catch(() => null), fetchDuplicateMark(issue.id)]);
    if (res?.ok) setRelations(((await res.json()) as { rows: TrackIssueRelationWithTarget[] }).rows);
    if (mark !== undefined) setDupMark(mark);
  }, [issue.id]);

  const handleIssueChange = useCallback(async () => {
    await Promise.all([refreshIssue(), refreshActivities()]);
  }, [refreshIssue, refreshActivities]);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshIssue(), refreshActivities(), refreshChildren(), refreshRelations(), refreshAttachments()]);
  }, [refreshIssue, refreshActivities, refreshChildren, refreshRelations, refreshAttachments]);

  const { viewers } = useTrackLive({ issueId: issue.id }, () => void refreshAll(), { syncOnStart: true });

  // El servidor cambió este issue por un efecto (copiar la rama con las preferencias, también desde ⌘K): se pone al día.
  useEffect(() => {
    const onChanged = (e: Event) => {
      if ((e as CustomEvent<{ id?: string }>).detail?.id === issue.id) void handleIssueChange();
    };
    window.addEventListener(TRACK_ISSUE_SERVER_CHANGED, onChanged);
    return () => window.removeEventListener(TRACK_ISSUE_SERVER_CHANGED, onChanged);
  }, [handleIssueChange, issue.id]);

  // ---------- Cambios del issue (optimistas, con ⌘Z) ----------

  // Los cambios del issue salen en orden: un ⌘Z que llega con el cambio anterior todavía en camino no lo adelanta en el servidor.
  const patchChain = useRef<Promise<unknown>>(Promise.resolve());
  const patchIssue = useCallback(
    async (patch: IssuePatch, opts: { undo?: boolean } = {}) => {
      const prev = issueRef.current;
      setIssue((cur) => applyIssuePatch(cur, patch, initialStatuses, initialMembers, project));
      // ⌘Z se registra en el momento (no al volver la respuesta): si no, un ⌘Z rápido deshace el cambio de antes.
      let undoId: string | null = null;
      if (opts.undo !== false) {
        const inverse = inversePatch(prev, patch);
        undoId = pushUndo(
          tx('undo.updatedOne', { id: prev.identifier }),
          async () => {
            await patchIssueRef.current(inverse, { undo: false });
          },
          async () => {
            await patchIssueRef.current(patch, { undo: false });
          },
          { silent: true },
        );
      }
      // Sin red queda guardado en el dispositivo (lib/offline-fetch.ts) y el cambio optimista se mantiene.
      const sent = patchChain.current.then(() =>
        offlineFetch(`/api/track/issues/${prev.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
          base: prev.updated_at,
          label: `${prev.identifier} ${prev.title}`,
        }),
      );
      patchChain.current = sent.catch(() => undefined);
      const { res, queued } = await sent;
      if (!queued && !res?.ok) {
        if (undoId) dropUndo(undoId);
        setIssue(prev);
        setSaveError(ui.inline.saveError);
        return false;
      }
      if (res && !queued) setIssue((await res.json()) as TrackIssueWithStatus);
      if (!queued) void refreshActivities();
      if (patch.parentId !== undefined) router.refresh();
      return true;
    },
    [initialStatuses, initialMembers, project, ui.inline.saveError, refreshActivities, router, tx],
  );
  const patchIssueRef = useRef(patchIssue);
  patchIssueRef.current = patchIssue;

  async function setLabels(next: Array<{ id: string } | { name: string }>) {
    const prev = issueRef.current;
    const { res, queued } = await offlineFetch(`/api/track/issues/${prev.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ labels: next }),
      base: prev.updated_at,
      label: `${prev.identifier} ${prev.title}`,
    });
    if (!queued && !res?.ok) {
      setSaveError(ui.inline.saveError);
      return;
    }
    if (res && !queued) {
      setIssue((await res.json()) as TrackIssueWithStatus);
      void refreshActivities();
    }
    const inverse = inversePatch(prev, { labels: [] });
    pushUndo(
      tx('undo.updatedOne', { id: prev.identifier }),
      async () => {
        await patchIssueRef.current(inverse, { undo: false });
      },
      async () => {
        const again = await fetch(`/api/track/issues/${prev.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ labels: next }),
        }).catch(() => null);
        if (again?.ok) setIssue((await again.json()) as TrackIssueWithStatus);
        void refreshActivities();
      },
    );
  }

  // Igual que el checkbox de las listas (useIssueStore.toggleDone): cerrar va al
  // primer Done (nunca a Cancelled) y reabrir prefiere Todo.
  const doneStatus = findDoneStatus(initialStatuses);
  const openStatus = findOpenStatus(initialStatuses);
  const isClosed = issue.status_category === 'done' || issue.status_category === 'cancelled';

  function handleCloseReopen() {
    const targetId = isClosed ? openStatus?.id : doneStatus?.id;
    if (targetId) void patchIssue({ statusId: targetId });
  }

  // ---------- Sub-issues ----------

  const createSubIssue = useCallback(
    async (title: string) => {
      const parent = issueRef.current;
      // Como en Linear: heredan prioridad, cycle y milestone; el asignado si
      // quien crea es el asignado del padre.
      const inheritsAssignee = parent.assignee_id && parent.assignee_id === userId;
      await childStore.create(parent.project_id, {
        title,
        parentId: parent.id,
        priority: parent.priority,
        cycleId: parent.cycle_id,
        milestoneId: parent.milestone_id ?? null,
        assigneeId: inheritsAssignee ? parent.assignee_id : null,
      });
      void refreshActivities();
    },
    [childStore, userId, refreshActivities],
  );

  // "Agregar existente": elegir un issue y hacerlo sub-issue de este.
  const addExistingAction = useCallback(
    (): CommandAction => ({
      id: 'add-sub',
      label: tx('sub.addExisting'),
      keywords: 'sub-issue existing existente child hijo',
      placeholder: tc('searchParent'),
      children: () => [],
      load: async (q) => {
        const sp = new URLSearchParams({ pageSize: '12' });
        if (q.trim()) sp.set('q', q.trim());
        const res = await fetch(`/api/track/issues?${sp.toString()}`);
        if (!res.ok) return [];
        const me = issueRef.current;
        const blocked = new Set([me.id, ...parentChain.map((p) => p.id), ...childStore.issues.map((c) => c.id)]);
        return ((await res.json()) as { rows: TrackIssueWithStatus[] }).rows
          .filter((r) => !blocked.has(r.id))
          .map((r) => ({
            id: `add-sub:${r.id}`,
            label: `${r.identifier} ${r.title}`,
            run: async () => {
              const ok = await fetch(`/api/track/issues/${r.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ parentId: me.id }),
              }).catch(() => null);
              if (!ok?.ok) {
                setSaveError(ui.inline.saveError);
                return;
              }
              await refreshChildren();
              const setParent = (parentId: string | null) => async () => {
                await fetch(`/api/track/issues/${r.id}`, {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ parentId }),
                });
                await refreshChildren();
              };
              pushUndo(tx('undo.updatedOne', { id: r.identifier }), setParent(r.parent_id), setParent(me.id));
            },
          }));
      },
    }),
    [tx, tc, parentChain, childStore.issues, refreshChildren, ui.inline.saveError],
  );

  // ---------- Título y descripción ----------

  async function saveTitle() {
    const next = titleDraft.replace(/\s+/g, ' ').trim();
    if (!next) {
      setTitleDraft(issue.title);
      return;
    }
    if (next === issue.title) return;
    setTitleDraft(next);
    if (!(await patchIssue({ title: next }))) setTitleDraft(issue.title);
  }

  // Descripción siempre editable: se guarda al dejar de tipear un momento y al
  // salir del editor. Mientras tiene el foco, los refrescos no la pisan.
  const descOpen = useRef(false);
  const descTimer = useRef<number | null>(null);
  const descLatest = useRef(descDraft);
  const descSaved = useRef(parseDescription(initialIssue.description).trim());

  async function saveDescriptionText(next: string): Promise<boolean> {
    const cur = issueRef.current;
    const { res, queued } = await offlineFetch(`/api/track/issues/${cur.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: next ? [{ type: 'text', text: next }] : [] }),
      base: cur.updated_at,
      label: `${cur.identifier} ${cur.title}`,
    });
    if (!queued && !res?.ok) {
      setSaveError(ui.inline.saveError);
      return false;
    }
    descSaved.current = next;
    // Guardado en el dispositivo: no hay nada nuevo que pedirle al servidor todavía.
    if (!queued) await handleIssueChange();
    return true;
  }

  async function flushDescription() {
    if (descTimer.current) window.clearTimeout(descTimer.current);
    descTimer.current = null;
    const next = descLatest.current.trim();
    if (next === descSaved.current || next.length > TRACK_MARKDOWN_MAX) return;
    await saveDescriptionText(next);
  }

  function changeDescription(md: string) {
    descLatest.current = md;
    setDescDraft(md);
    if (descTimer.current) window.clearTimeout(descTimer.current);
    descTimer.current = window.setTimeout(() => void flushDescription(), 1500);
  }

  // Recargar sin red: los cambios que esperan en este dispositivo se ven encima de la copia guardada.
  useEffect(() => {
    let alive = true;
    const path = `/api/track/issues/${initialIssue.id}`;
    void pendingWrites(offlineOwner(), (p, method) => method === 'PATCH' && p === path).then((rows) => {
      if (!alive) return;
      for (const row of rows) {
        let body: (IssuePatch & { description?: unknown }) | null = null;
        try {
          body = JSON.parse(row.body ?? 'null') as IssuePatch & { description?: unknown };
        } catch {
          body = null;
        }
        if (!body || typeof body !== 'object') continue;
        const { description, ...patch } = body;
        if (Object.keys(patch).length) setIssue((cur) => applyIssuePatch(cur, patch, initialStatuses, initialMembers, project));
        if (typeof patch.title === 'string') setTitleDraft(patch.title);
        if (Array.isArray(description)) {
          const text = parseDescription(JSON.stringify(description));
          descLatest.current = text;
          descSaved.current = text;
          setDescDraft(text);
        }
      }
    });
    return () => {
      alive = false;
    };
    // Solo al abrir el issue: después, la página ya tiene sus propios cambios.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIssue.id]);

  // Al salir de la página con cambios sin guardar, se mandan igual.
  useEffect(
    () => () => {
      if (descTimer.current) {
        window.clearTimeout(descTimer.current);
        const next = descLatest.current.trim();
        if (next !== descSaved.current && next.length <= TRACK_MARKDOWN_MAX) {
          void offlineFetch(`/api/track/issues/${issue.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ description: next ? [{ type: 'text', text: next }] : [] }),
            keepalive: true,
          });
        }
      }
    },
    [issue.id],
  );

  // Pegar o soltar imágenes en la descripción o un comentario: se suben como adjunto.
  const uploadInline = useCallback(
    async (file: File): Promise<UploadResult | null> => {
      if (file.size > 10 * 1024 * 1024) {
        setAttachmentError(labels.attachments.tooLarge);
        return null;
      }
      const form = new FormData();
      form.append('file', file);
      // Inline: la imagen vive en el texto, no se lista otra vez en Adjuntos.
      form.append('inline', '1');
      const res = await fetch(`/api/track/issues/${issue.id}/attachments`, { method: 'POST', body: form }).catch(() => null);
      if (!res?.ok) return null;
      const row = (await res.json()) as { url: string; filename: string; content_type?: string };
      return { url: row.url, filename: row.filename, image: (row.content_type ?? file.type).startsWith('image/') };
    },
    [issue.id, labels.attachments.tooLarge],
  );

  const branchName = branchNameFor(issue.identifier, titleDraft || issue.title);

  const announceCopied = useCallback((message: string) => {
    setCopied(message);
    pushNotice(message);
    window.setTimeout(() => setCopied(null), 1500);
  }, []);

  const copyLink = useCallback(() => {
    void navigator.clipboard?.writeText(new URL(issueHref(issueRef.current), window.location.origin).toString()).catch(() => undefined);
    announceCopied(t('issues.linkCopied'));
  }, [t, announceCopied]);

  // Borrar con ventana para deshacer: el issue sale de las listas al instante
  // y el DELETE se manda cuando vence el toast.
  function handleDelete() {
    setConfirmDelete(false);
    const id = issue.id;
    scheduleDelete({
      ids: [id, ...childStore.issues.map((c) => c.id)],
      label: tx('undo.deleted', { id: issue.identifier }),
      commit: async (keepalive) => {
        await fetch(`/api/track/issues/${id}`, { method: 'DELETE', keepalive }).catch(() => undefined);
      },
      restore: () => router.push(`/app/track/issues/${id}`),
    });
    if (panel) {
      // La bandeja saca de la lista los avisos de este issue (InboxClient).
      window.dispatchEvent(new CustomEvent('zs:track-issue-deleted', { detail: { issueId: id } }));
      router.replace(inboxHref(), { scroll: false });
    } else router.push(teamPath(teamKeyOf(issue)));
  }

  // ⌘⌫ borra (con confirmación), ⌘⇧, copia el link y ⌘⇧↑ abre el padre, como en Linear.
  const parent = parentChain[parentChain.length - 1] ?? null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'ArrowUp' && parent) {
        e.preventDefault();
        router.push(`/app/track/issues/${parent.id}`);
        return;
      }
      const action = issueKeyAction(e);
      if (!action) return;
      if (action === 'delete') {
        if (!canDelete) return;
        e.preventDefault();
        setConfirmDelete(true);
      } else {
        e.preventDefault();
        copyLink();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canDelete, copyLink, parent, router]);

  // ---------- Mover de team, archivar y restaurar (como Linear) ----------

  const moveToTeam = useCallback(
    async (targets: TrackIssueWithStatus[], teamId: string, opts: { undo?: boolean } = {}) => {
      const moved: Array<{ before: TrackIssueWithStatus; after: TrackIssueWithStatus }> = [];
      for (const target of targets) {
        const res = await fetch(`/api/track/issues/${target.id}/move`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teamId }),
        }).catch(() => null);
        if (!res?.ok) {
          setSaveError(tx('side.moveError'));
          continue;
        }
        moved.push({ before: target, after: (await res.json()) as TrackIssueWithStatus });
      }
      if (!moved.length) return;
      const main = moved.find((m) => m.before.id === issueRef.current.id);
      if (main) setIssue(main.after);
      await refreshChildren();
      // Estados, cycles y miembros del team nuevo vienen del servidor.
      router.refresh();
      const team = moved[0].after;
      if (opts.undo === false) pushNotice(tx('side.moved', { team: teamKeyOf(team), id: team.identifier }));
      else {
        // Deshacer vuelve con el mismo ID, cycle, milestone y labels (mover de team los saca).
        const back = moved.map((m) => ({
          id: m.before.id,
          teamId: m.before.project_id,
          identifier: m.before.identifier,
          cycleId: m.before.cycle_id,
          milestoneId: m.before.milestone_id ?? null,
          labels: m.before.labels,
        }));
        pushUndo(
          tx('side.moved', { team: teamKeyOf(team), id: team.identifier }),
          async () => {
            for (const b of back) {
              await fetch(`/api/track/issues/${b.id}/move`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ teamId: b.teamId, identifier: b.identifier }),
              }).catch(() => null);
              await fetch(`/api/track/issues/${b.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...(b.cycleId ? { cycleId: b.cycleId } : {}),
                  ...(b.milestoneId ? { milestoneId: b.milestoneId } : {}),
                  labels: JSON.parse(b.labels || '[]'),
                }),
              }).catch(() => null);
            }
            await handleIssueChange();
            router.refresh();
          },
          async () => {
            await moveToTeamRef.current(
              moved.map((m) => m.after),
              teamId,
              { undo: false },
            );
          },
        );
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, tx, refreshChildren],
  );
  const moveToTeamRef = useRef(moveToTeam);
  moveToTeamRef.current = moveToTeam;

  const setArchived = useCallback(
    async (ids: string[], archive: boolean, opts: { undo?: boolean } = {}) => {
      const res = await fetch('/api/track/archive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(archive ? { issueIds: ids, archive: true } : { issueIds: ids }),
      }).catch(() => null);
      if (!res?.ok) {
        setSaveError(ui.inline.saveError);
        return;
      }
      await handleIssueChange();
      await refreshChildren();
      const label = tx(archive ? 'side.archivedNotice' : 'side.restored', { id: issueRef.current.identifier });
      if (opts.undo === false) pushNotice(label);
      else
        pushUndo(
          label,
          () => setArchivedRef.current(ids, !archive, { undo: false }),
          () => setArchivedRef.current(ids, archive, { undo: false }),
        );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tx, ui.inline.saveError, refreshChildren],
  );
  const setArchivedRef = useRef(setArchived);
  setArchivedRef.current = setArchived;

  // ---------- Relaciones y duplicados (desde ⌘K, sin formularios) ----------

  const addRelation = useCallback(
    async (fromId: string, toId: string, type: (typeof RELATION_TYPES)[number]) => {
      const res = await fetch(`/api/track/issues/${fromId}/relations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relatedIssueId: toId, type }),
      }).catch(() => null);
      if (!res?.ok) {
        const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : undefined;
        setSaveError(code === 'duplicate_relation' ? labels.relations.duplicate : code === 'invalid_relation' ? labels.relations.self : labels.relations.error);
        return false;
      }
      await Promise.all([refreshRelations(), refreshActivities()]);
      return true;
    },
    [labels.relations, refreshRelations, refreshActivities],
  );

  // Como "Mark as duplicate" de Linear: estado Duplicate del team, relación con el original y
  // suscriptos y pedidos al original (lib/track-duplicates). ⌘Z o "Quitar duplicado" lo deshacen.
  const afterDuplicateChange = useCallback(
    async (targetId: string, mark: DuplicateMarkView | null) => {
      if (targetId === issueRef.current.id) {
        setDupMark(mark);
        setLinksRefresh((n) => n + 1);
        const res = await fetch(`/api/track/projects/${issueRef.current.project_id}/statuses`).catch(() => null);
        if (res?.ok) setTeamStatuses(((await res.json()) as { rows: TrackStatusRow[] }).rows);
        await Promise.all([refreshIssue(), refreshActivities(), refreshRelations()]);
      } else {
        await refreshChildren();
        // Un sub-issue marcado (o desmarcado) como duplicado de este: sus vínculos y el resumen llegan o se van.
        if (!mark || mark.original?.id === issueRef.current.id) {
          setLinksRefresh((n) => n + 1);
          await refreshActivities();
        }
      }
    },
    [refreshIssue, refreshActivities, refreshRelations, refreshChildren],
  );
  const unmarkDuplicate = useCallback(
    async (target: { id: string; identifier: string }, opts: { undo?: () => Promise<void> } = {}) => {
      const res = await requestUnmarkDuplicate(target.id);
      if (!res.ok) {
        setSaveError(tx('dup.error'));
        return false;
      }
      await afterDuplicateChange(target.id, null);
      if (opts.undo) pushUndo(tx('dup.unmarked', { id: target.identifier }), opts.undo);
      return true;
    },
    [afterDuplicateChange, tx],
  );
  const markDuplicate = useCallback(
    async (target: TrackIssueWithStatus, canonical: { id: string; identifier: string }) => {
      const res = await requestMarkDuplicate(target.id, canonical.id);
      if (!res.ok) {
        setSaveError(tx('dup.error'));
        return;
      }
      await afterDuplicateChange(target.id, res.mark);
      const previous = res.previousOriginalId;
      pushUndo(
        tc('markedDuplicate', { id: target.identifier, of: canonical.identifier }),
        async () => {
          const back = await undoMarkDuplicate(target.id, previous);
          if (back.ok) await afterDuplicateChange(target.id, back.mark);
          else setSaveError(tx('dup.error'));
        },
        async () => {
          const again = await requestMarkDuplicate(target.id, canonical.id);
          if (again.ok) await afterDuplicateChange(target.id, again.mark);
        },
      );
    },
    [afterDuplicateChange, tc, tx],
  );

  // "Convert to project" (Linear): crea el project con lo del issue y abre su página.
  const converting = useRef(false);
  const convertToProject = useCallback(
    async (target: { id: string }) => {
      if (converting.current) return;
      converting.current = true;
      setSaveError(null);
      const res = await requestConvertToProject(target.id);
      converting.current = false;
      if (!res.ok) {
        setSaveError(tx('convertError'));
        return;
      }
      router.push(projectPath(res.plan.id));
    },
    [router, tx],
  );

  const relationActions = useCallback((): CommandAction[] => {
    const search = async (q: string) => {
      const sp = new URLSearchParams({ pageSize: '12' });
      if (q.trim()) sp.set('q', q.trim());
      const res = await fetch(`/api/track/issues?${sp.toString()}`).catch(() => null);
      if (!res?.ok) return [];
      return ((await res.json()) as { rows: TrackIssueWithStatus[] }).rows.filter((r) => r.id !== issueRef.current.id);
    };
    const make = (id: string, label: string, run: (r: TrackIssueWithStatus) => void): CommandAction => ({
      id,
      label,
      keywords: 'relation relación relação link blocks bloquea related relacionado',
      placeholder: tc('searchParent'),
      icon: { kind: 'glyph', name: 'link' },
      children: () => [],
      load: async (q) =>
        (await search(q)).map((r) => ({
          id: `${id}:${r.id}`,
          label: `${r.identifier} ${r.title}`,
          icon: { kind: 'status' as const, color: r.status_color ?? null, category: r.status_category ?? null },
          run: () => run(r),
        })),
    });
    const me = () => issueRef.current.id;
    return [
      { ...make('relate-blocks', tx('rel.blocks'), (r) => void addRelation(me(), r.id, 'blocks')), meta: 'M X' },
      { ...make('relate-blocked', tx('rel.blockedBy'), (r) => void addRelation(r.id, me(), 'blocks')), meta: 'M B' },
      { ...make('relate-related', tx('rel.related'), (r) => void addRelation(me(), r.id, 'related')), meta: 'M R' },
    ];
  }, [tc, tx, addRelation]);

  // ---------- ⌘K y atajos de una tecla ----------

  useTrackCommands({
    lookup: (id) => (id === issueRef.current.id ? issueRef.current : childStore.issues.find((c) => c.id === id)),
    getTargets: () => {
      // Una fila de sub-issue bajo el mouse (o activa con J/K) gana sobre el issue abierto.
      const rowId = rowTargetId();
      const child = rowId ? childStore.issues.find((c) => c.id === rowId) : null;
      return [child ?? issueRef.current];
    },
    data: {
      statuses: initialStatuses,
      members: initialMembers,
      labels: workspaceLabels,
      cycles: initialCycles,
      milestones: initialMilestones,
      releases: teamReleases,
      priorities: labels.priorities,
      meId: userId,
      today,
      estimateScale,
    },
    handlers: {
      apply: (targets, patch) => {
        for (const target of targets) {
          const p = typeof patch === 'function' ? patch(target) : patch;
          if (target.id === issueRef.current.id) void patchIssue(p);
          else void childStore.update(target.id, p);
        }
      },
      // R como en las listas: el título del issue abierto, o el de un sub-issue en su fila.
      rename: (target) => {
        if (target.id !== issueRef.current.id) {
          requestRename(target.id);
          return;
        }
        const el = titleRef.current;
        el?.focus();
        el?.select();
      },
      createSubIssue: (p) => {
        // ⌘⇧O como Linear: el composer con el padre puesto.
        if (p.id === issueRef.current.id) setSubComposer({});
        else router.push(`/app/track/issues/${p.id}`);
      },
      makeCopy: (target) => {
        if (target.id === issueRef.current.id) setCopyComposer(true);
      },
      remove: canDelete
        ? (targets) => {
            if (targets.some((x) => x.id === issueRef.current.id)) {
              setConfirmDelete(true);
              return;
            }
            const ids = targets.map((x) => x.id);
            const snapshot = childStore.issues;
            childStore.setIssues((list) => list.filter((c) => !ids.includes(c.id)));
            scheduleDelete({
              ids,
              label: tx('undo.deleted', { id: targets.length === 1 ? targets[0].identifier : String(targets.length) }),
              commit: async (keepalive) => {
                await Promise.all(ids.map((id) => fetch(`/api/track/issues/${id}`, { method: 'DELETE', keepalive }).catch(() => undefined)));
              },
              restore: () => childStore.setIssues(snapshot),
            });
          }
        : undefined,
      open: (i) => router.push(`/app/track/issues/${i.id}`),
      moveToTeam: (targets, teamId) => void moveToTeam(targets, teamId),
      archive: (targets) => void setArchived(targets.map((x) => x.id), true),
      markDuplicate: (target, canonical) => void markDuplicate(target, canonical),
      convertToProject: (target) => void convertToProject(target),
      subscription: {
        subscribed: () => subscriptionApi.current?.subscribed ?? false,
        toggle: () => subscriptionApi.current?.toggle(),
      },
    },
    t: (k, v) => tc(k, v),
    formatDay: (iso) => formatDay(iso, locale, today),
    extra: (targets) => (targets[0]?.id === issueRef.current.id ? [addExistingAction(), ...relationActions()] : []),
    // Sobre el issue abierto, S/P/A/L… abren el menú debajo del chip del panel (como Linear).
    anchorFor: (page, targets) =>
      targets.length === 1 && targets[0].id === issueRef.current.id
        ? document.querySelector(`.track-detail-side [data-cmd-anchor="${page}"]`)
        : null,
  });

  // ---------- Adjuntos y relaciones ----------

  async function handleDeleteRelation(relationId: string) {
    const res = await fetch(`/api/track/issues/${issue.id}/relations?relationId=${relationId}`, { method: 'DELETE' });
    if (res.ok) {
      await Promise.all([refreshRelations(), refreshActivities()]);
    }
  }

  // El padre cambió (⌘⇧P, "Quitar padre" o su ⌘Z): el breadcrumb se arma de
  // nuevo pidiendo la cadena de padres (nunca queda en "…").
  useEffect(() => {
    if (issue.parent_id === (parentChain[parentChain.length - 1]?.id ?? null)) return;
    if (!issue.parent_id) {
      setParentChain([]);
      return;
    }
    let alive = true;
    const first = issue.parent_id;
    if (issue.parent_identifier) setParentChain([{ id: first, identifier: issue.parent_identifier, title: issue.parent_title ?? '' }]);
    void (async () => {
      const chain: IssueParentSummary[] = [];
      let next: string | null = first;
      const seen = new Set<string>([issue.id]);
      while (next && !seen.has(next) && chain.length < 8) {
        seen.add(next);
        const res = await fetch(`/api/track/issues/${next}`).catch(() => null);
        if (!res?.ok) break;
        const p = (await res.json()) as TrackIssueWithStatus;
        chain.unshift({ id: p.id, identifier: p.identifier, title: p.title });
        next = p.parent_id;
      }
      if (alive && chain.length) setParentChain(chain);
    })();
    return () => {
      alive = false;
    };
  }, [issue.id, issue.parent_id, issue.parent_identifier, issue.parent_title, parentChain]);

  // Hermanos (sub-issue): progreso del padre arriba y J/K entre hermanos.
  const [siblings, setSiblings] = useState<TrackIssueWithStatus[]>([]);
  const parentId = issue.parent_id;
  useEffect(() => {
    if (!parentId) {
      setSiblings([]);
      return;
    }
    let alive = true;
    void fetch(`/api/track/issues/${parentId}/children`)
      .then((res) => (res.ok ? (res.json() as Promise<{ rows: TrackIssueWithStatus[] }>) : null))
      .then((data) => {
        if (alive && data) setSiblings(data.rows);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [parentId, issue.status_id]);

  // "4 / 12": la lista desde la que se abrió (o los hermanos si es sub-issue).
  const [listNav, setListNav] = useState<{ ids: string[]; href: string } | null>(null);
  useEffect(() => {
    const nav = readListNav();
    setListNav(nav && nav.ids.includes(issue.id) ? nav : null);
  }, [issue.id]);
  // En el panel de la bandeja, J/K recorren los avisos (InboxClient), no los issues.
  const navIds = useMemo(
    () => (panel ? [] : (listNav?.ids ?? (siblings.length > 1 ? siblings.map((x) => x.id) : []))),
    [panel, listNav, siblings],
  );
  const navIndex = navIds.indexOf(issue.id);
  const goSibling = useCallback(
    (delta: number) => {
      if (navIndex < 0) return;
      const target = navIds[navIndex + delta];
      if (target) router.push(`/app/track/issues/${target}`);
    },
    [navIds, navIndex, router],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTextTarget(e.target)) return;
      if (document.querySelector('[role="dialog"], dialog[open], .cmdk, [role="menu"]')) return;
      // J/K recorren los issues de la lista (como Linear); sobre una fila de sub-issue, la fila manda.
      if ((e.key === 'j' || e.key === 'k') && navIndex >= 0 && !document.querySelector('[data-issue-key].is-kb-active')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        goSibling(e.key === 'j' ? 1 : -1);
      } else if (e.key === 'Escape') {
        // Esc vuelve a la lista de la que se vino; si se entró por un link, a los issues del team (como Linear).
        // En el panel, cierra el panel y la bandeja sigue donde estaba.
        e.preventDefault();
        if (panel) {
          // Cerrar no suma historial: Atrás no vuelve a abrir el panel.
          router.replace(inboxHref(), { scroll: false });
          return;
        }
        restoreCursorOnReturn(issueRef.current.id);
        router.push(listNav ? listNav.href : teamPath(teamKeyOf(issueRef.current)));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [goSibling, navIndex, listNav, router, panel]);
  // Atrás del navegador (botón, gesto, Alt+←) hacia una lista: igual que Esc, la fila de este issue queda
  // marcada y a la vista (como Linear). Lo hace TrackShortcuts al cambiar la ruta (kbCursor.noteOpenIssue);
  // si Atrás lleva a otro issue, no se toca nada. En el panel de la bandeja no aplica.
  useEffect(() => {
    if (!panel) noteOpenIssue(issue.id);
  }, [issue.id, panel]);

  const outgoing = relations.filter((r) => r.direction === 'outgoing');
  const incoming = relations.filter((r) => r.direction === 'incoming');

  function relationLabel(type: string, direction: 'outgoing' | 'incoming') {
    if (type === 'blocks') return direction === 'outgoing' ? labels.relations.blocks : labels.relations.blockedBy;
    if (type === 'duplicates') return direction === 'outgoing' ? labels.relations.duplicates : labels.relations.duplicatedBy;
    return labels.relations.related;
  }

  const parentDone = siblings.filter((x) => x.status_category === 'done' || x.status_category === 'cancelled').length;
  const moreItem = (key: string, label: string, onClick: () => void, meta?: string, extra?: { testId?: string; danger?: boolean; autoFocus?: boolean; shortcut?: string }) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      className={`track-menu-item${extra?.danger ? ' is-danger' : ''}`}
      data-autofocus={extra?.autoFocus ? '' : undefined}
      data-testid={extra?.testId}
      aria-keyshortcuts={extra?.shortcut}
      onClick={onClick}
    >
      <span className="track-menu-label">{label}</span>
      {meta && <kbd className="track-menu-meta">{meta}</kbd>}
    </button>
  );

  return (
    <div
      className={`app-page track-detail track-issue-page${panel ? ' is-panel' : ''}`}
      data-track-project-id={issue.project_id}
      data-track-issue-id={issue.id}
      data-testid={panel ? 'track-inbox-issue' : undefined}
    >
      <header className="track-detail-head">
        <div className="track-detail-topbar">
          <nav className="track-breadcrumb" aria-label={labels.back}>
            <Link href={teamPath(teamKeyOf(issue))}>{initialProjectName}</Link>
            {parentChain.map((p) => (
              <span key={p.id} className="track-breadcrumb-step">
                <span className="track-breadcrumb-sep" aria-hidden>
                  ›
                </span>
                <Link href={issueHref(p)} title={p.title} className="track-identifier">
                  {p.identifier}
                </Link>
              </span>
            ))}
            <span className="track-breadcrumb-sep" aria-hidden>
              ›
            </span>
            <span className="track-breadcrumb-current track-identifier" aria-current="page">
              {issue.identifier}
            </span>
          </nav>
          <div className="track-detail-actions">
            {viewers.length > 0 && (
              <span
                className="track-presence"
                data-testid="track-presence"
                title={tx('presence.viewing', { names: viewers.map((v) => v.name).join(', ') })}
              >
                <TrackIcon name="eye" size={12} />
                {viewers.slice(0, 3).map((v) => (
                  <span key={v.id} className="track-avatar is-small">
                    {v.name[0]?.toUpperCase() ?? '?'}
                  </span>
                ))}
                <span className="sr-only">{tx('presence.viewing', { names: viewers.map((v) => v.name).join(', ') })}</span>
              </span>
            )}
            {navIndex >= 0 && navIds.length > 1 && (
              <span className="track-issue-nav" data-testid="track-issue-nav">
                <span className="track-issue-nav-count data" aria-live="polite">
                  {tx('nav.position', { n: navIndex + 1, total: navIds.length })}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon track-head-icon"
                  onClick={() => goSibling(-1)}
                  disabled={navIndex <= 0}
                  aria-label={tx('nav.prev')}
                  title={`${tx('nav.prev')} · K`}
                  aria-keyshortcuts="K"
                >
                  <TrackIcon name="up" size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon track-head-icon"
                  onClick={() => goSibling(1)}
                  disabled={navIndex >= navIds.length - 1}
                  aria-label={tx('nav.next')}
                  title={`${tx('nav.next')} · J`}
                  aria-keyshortcuts="J"
                >
                  <TrackIcon name="down" size={14} />
                </button>
              </span>
            )}
            <button
              type="button"
              className={`btn btn-ghost btn-icon track-head-icon${favorite ? ' is-on' : ''}`}
              onClick={() => void toggleFavorite()}
              aria-pressed={favorite}
              aria-label={favorite ? tx('fav.remove') : tx('fav.add')}
              title={favorite ? tx('fav.remove') : tx('fav.add')}
              data-testid="track-issue-favorite"
            >
              <TrackIcon name="star" size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon track-head-icon"
              onClick={copyLink}
              aria-label={t('issues.copyLink')}
              title={`${t('issues.copyLink')} · ${issueKeyHint('copyLink', mac)}`}
              data-testid="track-copy-link-head"
            >
              <TrackIcon name="link" size={14} />
            </button>
            <IssueReminder issueId={issue.id} locale={locale} initial={initialReminder ?? null} compact />
            <IssueSubscription
              issueId={issue.id}
              initialSubscribed={initialSubscribed}
              refreshKey={activities.length}
              labels={labels.subscription}
              compact
              apiRef={subscriptionApi}
            />
            <Popover
              ariaLabel={labels.edit.more}
              className="btn btn-ghost btn-icon track-head-icon track-detail-more"
              width={300}
              fit
              testId="track-issue-more"
              trigger={<TrackIcon name="more" size={16} />}
            >
              {(close) => (
                <>
                  {(doneStatus || openStatus) &&
                    moreItem('close', isClosed ? labels.actions.reopen : labels.actions.close, () => {
                      close();
                      handleCloseReopen();
                    }, undefined, { autoFocus: true, testId: 'track-close-issue' })}
                  {moreItem('sub', tc('createSubIssue'), () => {
                    close();
                    setSubComposer({});
                  }, mac ? '⌘⇧O' : 'Ctrl+Shift+O', { testId: 'track-menu-subissue' })}
                  {moreItem('parent', tc('setParent'), () => {
                    close();
                    window.setTimeout(() => openCommandMenu('parent', { targetId: issue.id }), 0);
                  }, mac ? '⌘⇧P' : 'Ctrl+Shift+P')}
                  {issue.parent_id &&
                    moreItem('remove-parent', tc('removeParent'), () => {
                      close();
                      void patchIssue({ parentId: null });
                    }, undefined, { testId: 'track-remove-parent' })}
                  {moreItem('make-copy', tc('makeCopy'), () => {
                    close();
                    setCopyComposer(true);
                  }, undefined, { testId: 'track-menu-make-copy' })}
                  {moreItem('description-history', tc('descriptionHistory'), () => {
                    close();
                    setDescHistory(true);
                  }, undefined, { testId: 'track-menu-description-history' })}
                  {moreItem('dup', tc('markDuplicate'), () => {
                    close();
                    window.setTimeout(() => openCommandMenu('duplicate', { targetId: issue.id }), 0);
                  }, 'M M', { testId: 'track-menu-duplicate' })}
                  {moreItem('move', tc('moveToTeam'), () => {
                    close();
                    window.setTimeout(() => openCommandMenu('move-team', { targetId: issue.id }), 0);
                  }, mac ? '⌘⇧M' : 'Ctrl+Shift+M')}
                  {!issue.archived_at &&
                    moreItem('convert-project', tc('convertToProject'), () => {
                      close();
                      void convertToProject(issue);
                    }, undefined, { testId: 'track-convert-project' })}
                  <div className="track-menu-sep" role="separator" />
                  {moreItem('copy-id', tc('copyId'), () => {
                    void navigator.clipboard?.writeText(issue.identifier).catch(() => undefined);
                    announceCopied(tc('copied', { what: issue.identifier }));
                    close();
                  }, mac ? '⌘.' : 'Ctrl+.')}
                  {moreItem('copy-link', t('issues.copyLink'), () => {
                    copyLink();
                    close();
                  }, issueKeyHint('copyLink', mac), { testId: 'track-copy-link', shortcut: 'Meta+Shift+Comma Control+Shift+Comma' })}
                  <button
                    type="button"
                    role="menuitem"
                    className="track-menu-item"
                    data-testid="track-copy-branch"
                    data-branch={branchName}
                    onClick={() => {
                      void navigator.clipboard?.writeText(branchName).catch(() => undefined);
                      announceCopied(labels.edit.copied);
                      // Preferencias de la persona: copiar la rama lo pasa a en curso y se lo asigna (como Linear).
                      void branchCopied(issue.id);
                      close();
                    }}
                  >
                    <span className="track-menu-label is-fixed">{labels.edit.copyBranch}</span>
                    <span className="track-menu-meta track-menu-meta-trunc data">{branchName}</span>
                  </button>
                  {crew &&
                    moreItem('crew', t('crew.start'), () => {
                      close();
                      router.push(crewStartHref(issue.identifier));
                    }, undefined, { testId: 'track-start-crew' })}
                  {crew &&
                    moreItem('crew-ws', t('crew.workspace'), () => {
                      close();
                      router.push(crewWorkspaceHref(issue.identifier));
                    }, undefined, { testId: 'track-crew-workspace' })}
                  {!issue.archived_at &&
                    moreItem('archive', tc('archive'), () => {
                      close();
                      void setArchived([issue.id], true);
                    })}
                  {canDelete && (
                    <>
                      <div className="track-menu-sep" role="separator" />
                      {moreItem('delete', t('issues.deleteIssue'), () => {
                        close();
                        setConfirmDelete(true);
                      }, issueKeyHint('delete', mac), { testId: 'track-issue-delete', danger: true, shortcut: 'Meta+Backspace Control+Backspace' })}
                    </>
                  )}
                </>
              )}
            </Popover>
            {panel && (
              <button
                type="button"
                className="btn btn-ghost btn-icon track-head-icon track-panel-close"
                onClick={() => router.replace(inboxHref(), { scroll: false })}
                aria-label={t('inbox.panel.close')}
                title={`${t('inbox.panel.close')} · Esc`}
                aria-keyshortcuts="Escape"
                data-testid="track-inbox-panel-close"
              >
                <TrackIcon name="close" size={14} />
              </button>
            )}
          </div>
        </div>
        <span className="sr-only" role="status">
          {copied ?? ''}
        </span>
        {issue.archived_at && (
          <div className="track-archived-banner" role="status" data-testid="track-archived-banner">
            <TrackIcon name="archive" size={14} />
            <span>{tx('side.archived')}</span>
            <button type="button" className="btn btn-sm" onClick={() => void setArchived([issue.id], false)} data-testid="track-restore-issue">
              {tx('side.restore')}
            </button>
          </div>
        )}
        {dupMark && (
          <div className="track-duplicate-banner" role="status" data-testid="track-duplicate-banner">
            <span className="track-duplicate-banner-icon" aria-hidden>
              <TrackIcon name="duplicate" size={14} />
            </span>
            <span className="track-duplicate-banner-text">
              {dupMark.original ? (
                <>
                  <span>{tx('dup.of')}</span>{' '}
                  <Link href={issueHref(dupMark.original)} className="track-duplicate-banner-link" data-testid="track-duplicate-original">
                    <span className="track-identifier">{dupMark.original.identifier}</span>{' '}
                    <span className="track-duplicate-banner-title">{dupMark.original.title}</span>
                  </Link>
                </>
              ) : (
                tx('dup.hidden')
              )}
            </span>
            <button
              type="button"
              className="btn btn-sm track-duplicate-banner-action"
              data-testid="track-unmark-duplicate"
              onClick={() => {
                const target = { id: issue.id, identifier: issue.identifier };
                const originalRef = dupMark.original;
                void unmarkDuplicate(target, {
                  // ⌘Z vuelve a marcarlo (sin sumar otra entrada a la pila).
                  undo: originalRef
                    ? async () => {
                        const again = await requestMarkDuplicate(target.id, originalRef.id);
                        if (again.ok) await afterDuplicateChange(target.id, again.mark);
                      }
                    : undefined,
                });
              }}
            >
              {tx('dup.unmark')}
            </button>
          </div>
        )}
        {issue.triage === 1 && (
          <TriageBanner key={issue.id} issue={issue} statuses={initialStatuses} onResolved={() => void handleIssueChange()} />
        )}
      </header>

      <div
        className="track-detail-grid"
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur?.();
        }}
      >
        <div
          className="track-detail-main"
          // Clic en el espacio vacío de la columna: Chrome mandaría el cursor al
          // editor más cercano (el comentario) y S/P/⌘⇧O escribirían ahí. Como
          // Linear, el foco solo va al comentario si se clickea el comentario.
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return;
            e.preventDefault();
            (document.activeElement as HTMLElement | null)?.blur?.();
          }}
        >
          {parent && (
            <div className="track-parent-row">
              <Link
                href={issueHref(parent)}
                className="track-parent-line"
                data-testid="track-parent-line"
                title={`${tx('sub.of')} ${parent.identifier} · ${mac ? '⌘⇧↑' : 'Ctrl+Shift+↑'}`}
                aria-keyshortcuts="Meta+Shift+ArrowUp Control+Shift+ArrowUp"
              >
                <span>{tx('sub.of')}</span>
                {siblings.length > 0 && (
                  <span className="track-parent-progress" data-testid="track-parent-progress" title={tx('sub.nested', { done: parentDone, total: siblings.length })}>
                    <ProgressRing done={parentDone} total={siblings.length} size={12} />
                    <span className="data">
                      {parentDone}/{siblings.length}
                    </span>
                  </span>
                )}
                <span className="track-identifier">{parent.identifier}</span>
                <span className="track-parent-title">{parent.title}</span>
              </Link>
            </div>
          )}
          <h1 className="track-detail-title">
            <textarea
              ref={titleRef}
              className="track-detail-title-input"
              value={titleDraft}
              rows={1}
              maxLength={500}
              placeholder={labels.untitled}
              aria-label={labels.edit.title}
              onFocus={() => (titleFocused.current = true)}
              onChange={(e) => setTitleDraft(e.target.value.replace(/\n/g, ' '))}
              onBlur={() => {
                titleFocused.current = false;
                void saveTitle();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setTitleDraft(issue.title);
                  window.setTimeout(() => (e.target as HTMLTextAreaElement).blur(), 0);
                }
              }}
              data-testid="track-issue-title"
            />
          </h1>

          <section className="track-detail-description" aria-label={labels.description} ref={descSection}>
            {/* Siempre editable, como en Linear: se guarda solo al dejar de tipear y al salir. */}
            <RichEditor
              key={issue.id}
              value={descDraft}
              onChange={changeDescription}
              ariaLabel={labels.description}
              placeholder={labels.edit.descriptionPlaceholder}
              testId="track-issue-description"
              members={initialMembers}
              onUpload={uploadInline}
              onBackspaceEmpty={() => {
                // Descripción vacía: Backspace vuelve al final del título (como Linear).
                const el = titleRef.current;
                if (!el) return;
                el.focus();
                el.setSelectionRange(el.value.length, el.value.length);
              }}
              onFocus={() => (descOpen.current = true)}
              onBlur={() => {
                descOpen.current = false;
                void flushDescription();
              }}
              onComment={(text, rect) => {
                const quote = normalizeQuote(text);
                if (quote) setInlineDraft({ quote, at: { top: rect.bottom + 8, left: rect.left } });
              }}
              className="track-description-editor"
            />
            {inlineDraft && (
              <InlineCommentComposer
                issueId={issue.id}
                quote={inlineDraft.quote}
                at={inlineDraft.at}
                members={initialMembers}
                onClose={closeInline}
                onPosted={(commentId) => {
                  setInlineDraft(null);
                  setPendingThread(commentId);
                  void refreshActivities();
                }}
              />
            )}
          </section>

          {/* Debajo de la descripción, como Linear: + sub-issues, adjuntar y el resto en "…". */}
          <div className="track-issue-tools" role="toolbar" aria-label={tx('tools.more')}>
            <IssueReactions key={issue.id} issueId={issue.id} userId={userId} initial={initialIssueReactions} />
            {childStore.issues.length === 0 && (
              <button
                type="button"
                className="track-tool"
                onClick={() => setComposerSignal((n) => n + 1)}
                title={`${tx('sub.add')} · ${mac ? '⌘⇧O' : 'Ctrl+Shift+O'}`}
                aria-keyshortcuts="Meta+Shift+O Control+Shift+O"
                data-testid="track-add-subissue"
              >
                <TrackIcon name="plus" size={14} />
                <span>{tx('sub.addFirst')}</span>
              </button>
            )}
            <button
              type="button"
              className="track-tool is-icon"
              onClick={() => setPickSignal((n) => n + 1)}
              aria-busy={uploading || undefined}
              aria-label={labels.edit.addAttachment}
              title={labels.edit.addAttachment}
              data-testid="track-attach"
            >
              <TrackIcon name="paperclip" size={14} />
            </button>
            <Popover ariaLabel={tx('tools.more')} className="track-tool is-icon track-tools-more" width={260} trigger={<TrackIcon name="more" size={14} />}>
              {(close) => (
                <>
                  {moreItem('existing', tx('sub.addExisting'), () => {
                    close();
                    window.setTimeout(() => openCommandMenu('add-sub'), 0);
                  }, undefined, { autoFocus: true, testId: 'track-add-existing-subissue' })}
                  {moreItem('blocks', tx('rel.blocks'), () => {
                    close();
                    window.setTimeout(() => openCommandMenu('relate-blocks', { targetId: issue.id }), 0);
                  })}
                  {moreItem('blocked', tx('rel.blockedBy'), () => {
                    close();
                    window.setTimeout(() => openCommandMenu('relate-blocked', { targetId: issue.id }), 0);
                  })}
                  {moreItem('related', tx('rel.related'), () => {
                    close();
                    window.setTimeout(() => openCommandMenu('relate-related', { targetId: issue.id }), 0);
                  }, undefined, { testId: 'track-add-relation' })}
                  <div className="track-menu-sep" role="separator" />
                  {moreItem('link', t('issueLinks.add'), () => {
                    close();
                    setLinksSignal((n) => n + 1);
                  }, undefined, { testId: 'track-tool-link' })}
                  {moreItem('request', tx('tools.request'), () => {
                    close();
                    setRequestSignal((n) => n + 1);
                  }, undefined, { testId: 'track-tool-request' })}
                  {moreItem('summary', tx('tools.summarize'), () => {
                    close();
                    setSummarizeSignal((n) => n + 1);
                  }, undefined, { testId: 'track-tool-summarize' })}
                </>
              )}
            </Popover>
          </div>

          <SubIssues
            parent={issue}
            store={childStore}
            project={project}
            ui={ui}
            composerSignal={composerSignal}
            onCreate={createSubIssue}
            onAddExisting={() => openCommandMenu('add-sub')}
            hideEmpty
          />

          {(attachmentError || childStore.error) && (
            <p className="ui-error" role="alert">
              {attachmentError ?? childStore.error}
            </p>
          )}

          <IssueGithubPanel data={github} issueId={issue.id} />
          {crew && <IssueCrew issueId={issue.id} identifier={issue.identifier} />}
          <IssueLinksPanel issueId={issue.id} hideEmpty addSignal={linksSignal} refreshKey={linksRefresh} />
          <IssueRequesterPanel issueId={issue.id} onSent={() => void refreshActivities()} />

          <IssueAttachments
            issueId={issue.id}
            userId={userId}
            locale={locale}
            attachments={attachments}
            pickSignal={pickSignal}
            onBusyChange={setUploading}
            onChange={async () => {
              await Promise.all([refreshAttachments(), refreshActivities()]);
            }}
          />

          {relations.length > 0 && (
            <section className="track-detail-section track-issue-block" data-testid="track-relations">
              <h2 className="track-section-title">{labels.relations.title}</h2>
              <ul className="track-relation-list">
                {[...outgoing.map((r) => ({ r, dir: 'outgoing' as const, target: r.related_issue_id })), ...incoming.map((r) => ({ r, dir: 'incoming' as const, target: r.issue_id }))].map(
                  ({ r, dir, target }) => (
                    <li key={r.id} className="track-relation">
                      <span className="track-relation-type">{relationLabel(r.type, dir)}</span>
                      <Link href={`/app/track/issues/${target}`} className="track-relation-link">
                        <span className="track-identifier">{r.identifier}</span> <span className="track-relation-title">{r.title}</span>
                      </Link>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-sm track-relation-remove"
                        onClick={() => handleDeleteRelation(r.id)}
                        aria-label={`${labels.relations.remove}: ${r.identifier}`}
                        title={labels.relations.remove}
                      >
                        <TrackIcon name="close" size={12} />
                      </button>
                    </li>
                  ),
                )}
              </ul>
            </section>
          )}

          {/* Triage e IA (T3): resumen, pedidos de clientes y sesión del agente (solo si tienen algo). */}
          <IssueMainExtras
            issueId={issue.id}
            locale={locale}
            issueDone={issue.status_category === 'done'}
            onIssueChange={() => void handleIssueChange()}
            hideEmpty
            summarizeSignal={summarizeSignal}
            requestSignal={requestSignal}
          />

          {/* Corridas de flows sobre el issue: cada una se abre como chat con su agente. */}
          <IssueFlowRuns issueId={issue.id} locale={locale} />

          <section className="track-detail-section track-detail-activity">
            <h2 className="track-section-title">
              {labels.activity.title}
              <span className="track-section-meta"><LocalText>{labels.createdOn.replace('{date}', formatDate(issue.created_at, locale))}</LocalText></span>
            </h2>
            <IssueActivityTimeline
              issueId={issue.id}
              locale={locale}
              userId={userId}
              activities={activities}
              reactions={reactions}
              onReactions={setReactions}
              members={initialMembers}
              labels={labels.activity}
              markdownLabels={ui.markdown}
              attachments={attachments}
              onUpload={uploadInline}
              onChange={refreshActivities}
              onCreateSubIssue={(title, body) => setSubComposer({ title, description: body })}
            />
          </section>
        </div>

        <aside className="track-detail-side" aria-label={tx('props.properties')}>
          <section className="track-detail-props" aria-label={labels.properties.title}>
            <IssueSidebar
              issue={issue}
              projectId={issue.project_id}
              projectName={initialProjectName}
              statuses={initialStatuses}
              cycles={initialCycles}
              milestones={initialMilestones}
              releases={teamReleases}
              members={initialMembers}
              locale={locale}
              ui={ui}
              today={today}
              labels={labels.properties}
              onPatch={(patch) => void patchIssue(patch)}
              estimateScale={estimateScale}
            />
            <IssueSideExtras
              issueId={issue.id}
              watch={`${issue.priority}|${issue.status_id}|${issue.triage}`}
              crew={crew}
              onIssueChange={() => void handleIssueChange()}
            />
          </section>
        </aside>
      </div>
      {subComposer && (
        <QuickIssueModal
          open
          onClose={() => setSubComposer(null)}
          projects={[project]}
          defaults={{
            projectId: issue.project_id,
            parentId: issue.id,
            parentLabel: issue.identifier,
            priority: issue.priority,
            title: subComposer.title,
            description: subComposer.description,
          }}
          onCreate={(projectId, draft) =>
            childStore.create(projectId, draft).then((saved) => {
              void refreshActivities();
              return saved;
            })
          }
          labels={ui}
          today={today}
          meId={userId}
        />
      )}
      {descHistory && (
        <DescriptionHistoryDialog
          open
          issueId={issue.id}
          onClose={() => setDescHistory(false)}
          onRestore={(text) => {
            // El servidor ya la puso como descripción (y guardó la que había): la página muestra ese texto.
            if (descTimer.current) window.clearTimeout(descTimer.current);
            descTimer.current = null;
            descLatest.current = text;
            descSaved.current = text.trim();
            setDescDraft(text);
            void handleIssueChange();
          }}
        />
      )}
      {copyComposer && (
        <QuickIssueModal
          open
          onClose={() => setCopyComposer(false)}
          projects={[project]}
          defaults={issueCopyDefaults(issue)}
          onCreate={async (projectId, draft) => {
            const res = await fetch(`/api/track/projects/${projectId}/issues`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                title: draft.title,
                description: draft.description?.trim() ? [{ type: 'text', text: draft.description.trim() }] : [],
                statusId: draft.statusId || undefined,
                priority: draft.priority,
                assigneeId: draft.assigneeId || undefined,
                dueDate: draft.dueDate || undefined,
                cycleId: draft.cycleId || undefined,
                milestoneId: draft.milestoneId || undefined,
                estimate: draft.estimate ?? undefined,
                labels: draft.labels?.length ? draft.labels : undefined,
                planId: draft.planId || undefined,
                startDate: draft.startDate || undefined,
                triage: draft.triage || undefined,
                templateId: draft.templateId || undefined,
                copySubIssuesOf: draft.copySubIssuesOf || undefined,
              }),
            }).catch(() => null);
            if (!res?.ok) {
              setSaveError(t('issues.copyError'));
              return null;
            }
            const created = (await res.json()) as { id: string; identifier: string };
            // La copia es otro issue: se abre, así se ve cuál es cuál.
            pushNotice(tc('copyCreated', { id: created.identifier, from: issue.identifier }));
            router.push(`/app/track/issues/${created.id}`);
            return created;
          }}
          labels={ui}
          today={today}
          meId={userId}
        />
      )}
      <TrackToast message={saveError} onDismiss={() => setSaveError(null)} dismissLabel={ui.inline.dismiss} />
      <ConfirmDialog
        open={confirmDelete}
        title={t('issues.deleteTitle', { identifier: issue.identifier })}
        body={t('issues.deleteBody')}
        confirmLabel={t('bulk.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
