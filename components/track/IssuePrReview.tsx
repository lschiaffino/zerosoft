'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { parsePatch, type DiffFile } from '@/lib/crew/types';
import type { TrackIssueLink } from '@/lib/track-github';
import {
  DIFF_VIEW_STORAGE,
  MAX_BATCH_SUGGESTIONS,
  MERGE_METHOD_STORAGE,
  groupSuggestionEdits,
  diffTokens,
  mergeBlockOf,
  lineKey,
  splitRows,
  lineNoDigits,
  splitSuggestions,
  suggestionBlock,
  suggestionOf,
  type DiffSide,
  type DiffView,
  type DraftComment,
  type PrMergeMethod,
  type PrReviewComment,
  type PrReviewData,
  type PrReviewEvent,
  type PrThreadState,
} from '@/lib/track-pr-review-core';
import type { CodeToken } from '@/lib/track-highlight';

const EVENTS: PrReviewEvent[] = ['COMMENT', 'APPROVE', 'REQUEST_CHANGES'];
/** Errores con texto propio; el resto dice "no se pudo hablar con GitHub". */
const KNOWN_ERRORS = [
  'github_not_connected',
  'github_unauthorized',
  'pr_not_found',
  'github_no_write',
  'own_pull_request',
  'comment_outside_diff',
  'review_body_required',
  'github_rate_limited',
  'rate_limited',
  'thread_not_found',
  'merge_conflicts',
  'merge_draft',
  'merge_closed',
  'merge_head_changed',
  'merge_not_mergeable',
  'merge_method_not_allowed',
  'github_no_merge',
  'suggestion_head_changed',
  'suggestion_outdated',
  'suggestion_invalid',
  'suggestion_file_too_large',
  'suggestion_overlap',
] as const;
/** Estos se arreglan en Fleet (la cuenta de GitHub de la persona): el error trae el link. */
const FLEET_ERRORS = new Set(['github_not_connected', 'github_unauthorized', 'github_no_write', 'github_no_merge', 'pr_not_found']);

/** El texto de un comentario; los cambios sugeridos (```suggestion) se ven como un bloque aparte con el código. */
function CommentBody({ body, label, action }: { body: string; label: string; action?: ReactNode }) {
  return (
    <>
      {splitSuggestions(body).map((part, i) =>
        part.kind === 'text' ? (
          <p key={i} className="track-pr-text">
            {part.text}
          </p>
        ) : (
          <figure key={i} className="track-pr-suggestion" data-testid="track-pr-suggestion">
            <figcaption className="track-pr-suggestion-head">
              <span>{label}</span>
              {action}
            </figcaption>
            <pre className="data">{part.text || ' '}</pre>
          </figure>
        ),
      )}
    </>
  );
}

type DiffLine = DiffFile['lines'][number];

function sideOf(l: DiffLine): { side: DiffSide; line: number } | null {
  if (l.kind === 'del' && l.oldNo) return { side: 'LEFT', line: l.oldNo };
  if ((l.kind === 'add' || l.kind === 'ctx') && l.newNo) return { side: 'RIGHT', line: l.newNo };
  return null;
}

/**
 * Revisar el pull request vinculado sin salir del issue (como Diffs de Linear): el diff archivo por archivo, las
 * reviews y los comentarios en líneas que ya tiene; comentar una línea con el botón de su margen (o Enter sobre la
 * línea enfocada) y enviar la review como la propia persona: comentar, aprobar o pedir cambios. Esc cierra el
 * comentario abierto y después el diálogo; con comentarios sin enviar, pregunta antes de descartarlos.
 */
export default function IssuePrReview({
  issueId,
  link,
  onClose,
  onSubmitted,
  onMerged,
}: {
  issueId: string;
  link: TrackIssueLink;
  onClose: () => void;
  onSubmitted: (r: { login: string; state: 'approved' | 'changes_requested' | 'commented' }) => void;
  /** El PR quedó mergeado desde acá: el vínculo se ve mergeado sin esperar el webhook. */
  onMerged?: () => void;
}) {
  const t = useTranslations('track.github.review');
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [data, setData] = useState<PrReviewData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftComment[]>([]);
  const [composer, setComposer] = useState<{ path: string; side: DiffSide; line: number; code: string; text: string } | null>(null);
  /** La respuesta que se está escribiendo en un hilo (por id del primer comentario). */
  const [reply, setReply] = useState<{ root: number; text: string } | null>(null);
  const [threadBusy, setThreadBusy] = useState<number | null>(null);
  const [threadError, setThreadError] = useState<{ root: number; code: string } | null>(null);
  /** Hilos resueltos que se abrieron para leerlos. */
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const [summary, setSummary] = useState('');
  const [event, setEvent] = useState<PrReviewEvent>('COMMENT');
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** Mergear desde acá: la forma elegida (recordada en el navegador), la confirmación y el resultado. */
  const [mergeMethod, setMergeMethod] = useState<PrMergeMethod | null>(null);
  const [confirmMerge, setConfirmMerge] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [mergedHere, setMergedHere] = useState(false);
  /** Aplicar un cambio sugerido: el comentario a confirmar y los que ya quedaron aplicados desde acá. */
  const [confirmApply, setConfirmApply] = useState<{ root: number; comment: PrReviewComment } | null>(null);
  const [applied, setApplied] = useState<Set<number>>(() => new Set());
  /** La tanda: sugerencias elegidas para ir juntas en un solo commit (ids de comentario), y su confirmación. */
  const [batch, setBatch] = useState<number[]>([]);
  const [confirmBatch, setConfirmBatch] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  /** Sube para traer el PR de nuevo (después de aplicar, el diff cambió). */
  const [reload, setReload] = useState(0);
  /** Unificada o dividida, la que quedó elegida en este navegador. En pantallas angostas, siempre unificada. */
  const [view, setView] = useState<DiffView>(() => {
    try {
      return localStorage.getItem(DIFF_VIEW_STORAGE) === 'split' ? 'split' : 'unified';
    } catch {
      return 'unified';
    }
  });
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const diffView: DiffView = narrow ? 'unified' : view;
  function chooseView(next: DiffView) {
    setView(next);
    try {
      localStorage.setItem(DIFF_VIEW_STORAGE, next);
    } catch {
      // Sin almacenamiento: vale para esta vez.
    }
  }

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/track/issues/${issueId}/github/${link.id}/review`, { cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as PrReviewData & { error?: string };
        if (!alive) return;
        if (r.ok) setData(body);
        else setLoadError(body.error ?? 'error');
      })
      .catch(() => alive && setLoadError('error'));
    return () => {
      alive = false;
    };
  }, [issueId, link.id, reload]);

  const files = useMemo(() => (data ? parsePatch(data.patch) : []), [data]);
  // Resaltado de sintaxis por línea (por la extensión del archivo), una vez por diff.
  const tokens = useMemo(() => {
    const byLine = new Map<DiffLine, CodeToken[]>();
    for (const f of files) {
      const t = diffTokens(f.path, f.lines);
      if (t) f.lines.forEach((l, i) => t[i] && byLine.set(l, t[i]));
    }
    return byLine;
  }, [files]);
  const codeOf = (l: DiffLine) => {
    const t = tokens.get(l);
    if (!t) return l.text;
    return t.map((p, i) => (p.kind ? <span key={i} className={`tk-${p.kind}`}>{p.text}</span> : <Fragment key={i}>{p.text}</Fragment>));
  };
  /** Primeros comentarios de cada hilo por línea, y las respuestas de cada uno (GitHub apunta siempre al primero). */
  const { roots, replies } = useMemo(() => {
    const roots = new Map<string, PrReviewComment[]>();
    const replies = new Map<number, PrReviewComment[]>();
    for (const c of data?.comments ?? []) {
      if (c.replyTo) replies.set(c.replyTo, [...(replies.get(c.replyTo) ?? []), c]);
      else {
        const k = lineKey(c.path, c.side, c.line);
        roots.set(k, [...(roots.get(k) ?? []), c]);
      }
    }
    return { roots, replies };
  }, [data]);
  /**
   * Los comentarios de la tanda que todavía se pueden aplicar: siguen en el PR (después de traerlo de nuevo alguno
   * puede faltar o quedar viejo) y su hilo no se resolvió ni se aplicó mientras tanto.
   */
  const batchComments = useMemo(
    () =>
      batch
        .map((id) => data?.comments.find((c) => c.id === id))
        .filter((c): c is PrReviewComment => Boolean(c && c.line && !applied.has(c.id) && !data?.threads[String(c.replyTo ?? c.id)]?.resolved)),
    [batch, data, applied],
  );
  const batchFiles = new Set(batchComments.map((c) => c.path)).size;
  const editOf = (c: PrReviewComment) => ({ path: c.path, start: c.startLine ?? c.line, end: c.line, text: '' });
  /** Si sumar este comentario a la tanda pisaría líneas de otro ya elegido (GitHub tampoco los junta). */
  const overlapsBatch = (c: PrReviewComment) => groupSuggestionEdits([...batchComments, c].map(editOf)) === null;
  const dirty =
    drafts.length > 0 || summary.trim().length > 0 || Boolean(composer?.text.trim()) || Boolean(reply?.text.trim()) || batchComments.length > 0;

  async function threadAction(root: number, payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    setThreadBusy(root);
    setThreadError(null);
    try {
      const r = await fetch(`/api/track/issues/${issueId}/github/${link.id}/review`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await r.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
      if (!r.ok) {
        setThreadError({ root, code: body.error ?? 'error' });
        return null;
      }
      return body;
    } catch {
      setThreadError({ root, code: 'error' });
      return null;
    } finally {
      setThreadBusy(null);
    }
  }

  async function sendReply() {
    if (!reply || !reply.text.trim() || threadBusy !== null) return;
    const body = await threadAction(reply.root, { action: 'reply', commentId: reply.root, body: reply.text.trim() });
    const comment = body?.comment as PrReviewComment | undefined;
    if (!comment) return;
    setData((d) => (d ? { ...d, comments: [...d.comments, comment] } : d));
    setReply(null);
  }

  async function toggleResolved(root: number, state: PrThreadState) {
    if (threadBusy !== null) return;
    const body = await threadAction(root, { action: state.resolved ? 'unresolve' : 'resolve', threadId: state.threadId });
    const thread = body?.thread as PrThreadState | undefined;
    if (!thread) return;
    setData((d) => (d ? { ...d, threads: { ...d.threads, [String(root)]: thread } } : d));
    setExpanded((e) => {
      const next = new Set(e);
      next.delete(root);
      return next;
    });
    if (thread.resolved && reply?.root === root) setReply(null);
  }

  /** Commit del cambio sugerido en la rama del PR; el hilo queda resuelto y el diff se trae de nuevo. */
  async function applyComment(root: number, comment: PrReviewComment) {
    if (!data || threadBusy !== null) return;
    const body = await threadAction(root, { action: 'apply', commentId: comment.id, sha: data.pr.headSha });
    if (!body?.applied) return;
    const thread = body.thread as PrThreadState | null;
    setApplied((a) => new Set(a).add(comment.id));
    setData((d) =>
      d
        ? {
            ...d,
            pr: { ...d.pr, headSha: typeof body.sha === 'string' && body.sha ? body.sha : d.pr.headSha },
            threads: thread ? { ...d.threads, [String(root)]: thread } : d.threads,
          }
        : d,
    );
    if (reply?.root === root) setReply(null);
    setReload((n) => n + 1);
  }

  /** Commit de la tanda en la rama del PR (uno solo para todas); sus hilos quedan resueltos y el diff se trae de nuevo. */
  async function commitBatch() {
    if (!data || batchBusy || !batchComments.length) return;
    setBatchBusy(true);
    setBatchError(null);
    try {
      const r = await fetch(`/api/track/issues/${issueId}/github/${link.id}/review`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'apply-batch', commentIds: batchComments.map((c) => c.id), sha: data.pr.headSha }),
      });
      const body = (await r.json().catch(() => ({}))) as {
        error?: string;
        applied?: boolean;
        sha?: string;
        commentIds?: number[];
        threads?: Record<string, PrThreadState>;
      };
      if (!r.ok || !body.applied) {
        setBatchError(body.error ?? 'error');
        return;
      }
      const ids = body.commentIds ?? batchComments.map((c) => c.id);
      setApplied((a) => new Set([...a, ...ids]));
      setData((d) =>
        d ? { ...d, pr: { ...d.pr, headSha: body.sha || d.pr.headSha }, threads: { ...d.threads, ...(body.threads ?? {}) } } : d,
      );
      setBatch([]);
      setReload((n) => n + 1);
    } catch {
      setBatchError('error');
    } finally {
      setBatchBusy(false);
    }
  }

  // La forma de mergear: la que quedó elegida si el repo la permite; si no, la primera que permite.
  const methods = data?.mergeMethods ?? [];
  const method: PrMergeMethod | null = mergeMethod && methods.includes(mergeMethod) ? mergeMethod : (() => {
    try {
      const saved = localStorage.getItem(MERGE_METHOD_STORAGE) as PrMergeMethod | null;
      if (saved && methods.includes(saved)) return saved;
    } catch {
      // Sin almacenamiento: la primera.
    }
    return methods[0] ?? null;
  })();
  function chooseMethod(next: PrMergeMethod) {
    setMergeMethod(next);
    try {
      localStorage.setItem(MERGE_METHOD_STORAGE, next);
    } catch {
      // Sin almacenamiento: vale para esta vez.
    }
  }

  async function merge() {
    if (!data || !method || merging) return;
    setMerging(true);
    setMergeError(null);
    try {
      const r = await fetch(`/api/track/issues/${issueId}/github/${link.id}/review`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'merge', method, sha: data.pr.headSha }),
      });
      const body = (await r.json().catch(() => ({}))) as { error?: string; merged?: boolean };
      if (!r.ok || !body.merged) {
        setMergeError(body.error ?? 'error');
        return;
      }
      setData((d) => (d ? { ...d, pr: { ...d.pr, state: 'merged' } } : d));
      setComposer(null);
      setReply(null);
      setMergedHere(true);
      onMerged?.();
    } catch {
      setMergeError('error');
    } finally {
      setMerging(false);
    }
  }

  function requestClose() {
    if (busy || merging || batchBusy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function addDraft() {
    if (!composer || !composer.text.trim()) return;
    setDrafts((d) => [...d, { path: composer.path, side: composer.side, line: composer.line, body: composer.text.trim() }]);
    setComposer(null);
  }

  async function submit() {
    if (!data || busy) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const r = await fetch(`/api/track/issues/${issueId}/github/${link.id}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ event, body: summary, comments: drafts, commitId: data.pr.headSha }),
      });
      const body = (await r.json().catch(() => ({}))) as { error?: string; login?: string; state?: 'approved' | 'changes_requested' | 'commented' };
      if (!r.ok || !body.state) {
        setSubmitError(body.error ?? 'error');
        setBusy(false);
        return;
      }
      onSubmitted({ login: body.login ?? data.viewer, state: body.state });
    } catch {
      setSubmitError('error');
      setBusy(false);
    }
  }

  const errorText = (code: string) => t(`errors.${(KNOWN_ERRORS as readonly string[]).includes(code) ? code : 'generic'}`);

  /**
   * Un hilo en una línea: el primer comentario y sus respuestas; Responder (sale enseguida, fuera de la review) y
   * Resolver o Reabrir con la cuenta de la persona. Un hilo resuelto queda plegado, como en GitHub.
   */
  function conversation(root: PrReviewComment) {
    const state = data?.threads[String(root.id)];
    const resolved = Boolean(state?.resolved);
    const open = !resolved || expanded.has(root.id);
    const all = [root, ...(replies.get(root.id) ?? [])];
    const replying = reply?.root === root.id;
    const err = threadError?.root === root.id ? threadError.code : null;
    const canToggle = state && (resolved ? state.canUnresolve : state.canResolve);
    const appliedHere = all.some((c) => applied.has(c.id));
    /**
     * Aplicar: en un PR abierto, un hilo sin resolver, del lado nuevo y con una sola sugerencia. Sola (Commit
     * suggestion) o sumada a la tanda para un solo commit; con la tanda empezada, como en GitHub, solo se suma o se saca.
     */
    const applyButton = (c: PrReviewComment) => {
      if (!(data?.pr.state === 'open' && !resolved && !applied.has(c.id) && c.side === 'RIGHT' && c.line && suggestionOf(c.body) !== null)) return null;
      const inBatch = batch.includes(c.id);
      const full = batchComments.length >= MAX_BATCH_SUGGESTIONS;
      return (
        <span className="track-pr-suggestion-actions">
          {!inBatch && batchComments.length === 0 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="track-pr-apply"
              disabled={threadBusy !== null || batchBusy}
              aria-busy={threadBusy === root.id || undefined}
              onClick={() => {
                setThreadError(null);
                setConfirmApply({ root: root.id, comment: c });
              }}
            >
              {t('apply.button')}
            </button>
          ) : null}
          {inBatch ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="track-pr-batch-remove"
              aria-pressed="true"
              disabled={batchBusy}
              onClick={() => {
                setBatchError(null);
                setBatch((b) => b.filter((id) => id !== c.id));
              }}
            >
              {t('batch.remove')}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="track-pr-batch-add"
              aria-pressed="false"
              disabled={full || overlapsBatch(c) || threadBusy !== null || batchBusy}
              title={overlapsBatch(c) ? t('batch.overlap') : full ? t('batch.full', { max: MAX_BATCH_SUGGESTIONS }) : undefined}
              onClick={() => {
                setBatchError(null);
                setBatch((b) => [...b, c.id]);
              }}
            >
              {t('batch.add')}
            </button>
          )}
        </span>
      );
    };
    return (
      <div key={root.id} className={`track-pr-conv${resolved ? ' is-resolved' : ''}`} data-testid="track-pr-conv" data-root={root.id} data-resolved={resolved ? 'true' : 'false'}>
        {resolved ? (
          <div className="track-pr-conv-head">
            <span className="badge">{t('resolved')}</span>
            {appliedHere ? (
              <span className="badge" role="status" data-testid="track-pr-applied">
                {t('apply.done')}
              </span>
            ) : null}
            <span className="track-pr-conv-sum">{t('commentsCount', { count: all.length })}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-expanded={open}
              data-testid="track-pr-conv-toggle"
              onClick={() =>
                setExpanded((e) => {
                  const next = new Set(e);
                  if (next.has(root.id)) next.delete(root.id);
                  else next.add(root.id);
                  return next;
                })
              }
            >
              {open ? t('hideConversation') : t('showConversation')}
            </button>
          </div>
        ) : null}
        {open
          ? all.map((c) => (
              <div key={c.id} className={`track-pr-comment${c.replyTo ? ' is-reply' : ''}`} data-testid="track-pr-comment">
                <span className="track-pr-who">{c.login}</span>
                <CommentBody body={c.body} label={t('suggestedChange')} action={applyButton(c)} />
              </div>
            ))
          : null}
        {open && replying && reply ? (
          <div className="track-pr-composer">
            <textarea
              className="input"
              rows={2}
              autoFocus
              maxLength={10000}
              aria-label={t('replyLabel', { author: root.login })}
              placeholder={t('replyPlaceholder')}
              value={reply.text}
              data-testid="track-pr-reply"
              onChange={(e) => setReply({ root: root.id, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void sendReply();
                }
              }}
            />
            <div className="track-pr-composer-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReply(null)}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!reply.text.trim() || threadBusy !== null}
                aria-busy={threadBusy === root.id || undefined}
                onClick={() => void sendReply()}
                data-testid="track-pr-reply-send"
              >
                {t('replySend')}
              </button>
            </div>
          </div>
        ) : null}
        {open && (!replying || canToggle) ? (
          <div className="track-pr-conv-actions">
            {!replying ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="track-pr-reply-open"
                onClick={() => {
                  setThreadError(null);
                  setReply({ root: root.id, text: '' });
                }}
              >
                {t('reply')}
              </button>
            ) : null}
            {canToggle && state ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                data-testid="track-pr-resolve"
                data-action={resolved ? 'unresolve' : 'resolve'}
                disabled={threadBusy !== null}
                aria-busy={threadBusy === root.id || undefined}
                onClick={() => void toggleResolved(root.id, state)}
              >
                {resolved ? t('unresolve') : t('resolve')}
              </button>
            ) : null}
          </div>
        ) : null}
        {err ? (
          <p className="ui-error" role="alert" data-testid="track-pr-thread-error" data-error={err}>
            {errorText(err)} {FLEET_ERRORS.has(err) ? <Link href="/app/fleet/settings">{t('openFleet')}</Link> : null}
          </p>
        ) : null}
      </div>
    );
  }
  /** El + del margen de una línea: abre el comentario (en un PR mergeado no se comenta). */
  function gutterButton(path: string, at: { side: DiffSide; line: number }, l: DiffLine) {
    if (data?.pr.state === 'merged') return null;
    const composing = composer && lineKey(composer.path, composer.side, composer.line) === lineKey(path, at.side, at.line);
    return (
      <button
        type="button"
        className="track-pr-add-comment"
        aria-label={t('commentOnLine', { line: at.line })}
        data-testid="track-pr-line-comment"
        onClick={() => setComposer({ path, side: at.side, line: at.line, code: l.text, text: composer && composing ? composer.text : '' })}
      >
        +
      </button>
    );
  }

  /** Lo que cuelga de una línea: sus hilos, los comentarios propios sin enviar y el que se está escribiendo. */
  function threadBlock(path: string, at: { side: DiffSide; line: number }) {
    const key = lineKey(path, at.side, at.line);
    const thread = roots.get(key) ?? [];
    const mine = drafts.filter((d) => lineKey(d.path, d.side, d.line) === key);
    const composing = composer && lineKey(composer.path, composer.side, composer.line) === key;
    if (!thread.length && !mine.length && !composing) return null;
    return (
      <div key={key} className="track-pr-thread" data-testid="track-pr-thread">
        {thread.map(conversation)}
        {mine.map((d, j) => (
          <div key={`d${j}`} className="track-pr-comment is-draft" data-testid="track-pr-draft">
            <span className="track-pr-who">
              {data?.viewer} <span className="badge">{t('pending')}</span>
            </span>
            <CommentBody body={d.body} label={t('suggestedChange')} />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="track-pr-draft-remove"
              onClick={() => setDrafts((all) => all.filter((x) => x !== d))}
            >
              {t('remove')}
            </button>
          </div>
        ))}
        {composing && composer ? (
          <div className="track-pr-composer">
            <textarea
              className="input"
              rows={3}
              autoFocus
              maxLength={10000}
              aria-label={t('commentOnLine', { line: composer.line })}
              placeholder={t('commentPlaceholder')}
              value={composer.text}
              data-testid="track-pr-composer"
              onChange={(e) => setComposer({ ...composer, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  addDraft();
                }
              }}
            />
            <div className="track-pr-composer-actions">
              {composer.side === 'RIGHT' ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm track-pr-suggest"
                  data-testid="track-pr-suggest"
                  onClick={() => {
                    const block = suggestionBlock(composer.code);
                    setComposer({ ...composer, text: composer.text.trim() ? `${composer.text.trimEnd()}\n${block}` : block });
                  }}
                >
                  {t('suggest')}
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setComposer(null)}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!composer.text.trim()}
                onClick={addDraft}
                data-testid="track-pr-composer-add"
              >
                {t('addToReview')}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const needsBody = !summary.trim() && (event === 'REQUEST_CHANGES' || (event === 'COMMENT' && drafts.length === 0));

  return (
    <dialog
      ref={ref}
      className="ui-modal track-pr-review"
      aria-labelledby={titleId}
      data-testid="track-pr-review"
      onCancel={(e) => {
        e.preventDefault();
        // React propaga el cancel del ConfirmDialog anidado hasta acá: ese Esc es solo de la confirmación.
        if (e.target !== e.currentTarget) return;
        if (composer) setComposer(null);
        else if (reply) setReply(null);
        else requestClose();
      }}
    >
      <div className="ui-modal-head">
        <h2 className="ui-modal-title track-pr-title" id={titleId}>
          <span className="data">#{link.ref}</span> {data?.pr.title || link.title}
        </h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={requestClose} data-testid="track-pr-review-close">
          {t('close')}
        </button>
      </div>
      <div className="ui-modal-body track-pr-body" data-testid="track-pr-body">
        {loadError ? (
          <div className="track-pr-error" role="alert" data-testid="track-pr-review-error" data-error={loadError}>
            <p>{errorText(loadError)}</p>
            {FLEET_ERRORS.has(loadError) ? (
              <Link href="/app/fleet/settings" className="btn btn-sm">
                {t('openFleet')}
              </Link>
            ) : null}
          </div>
        ) : !data ? (
          <p className="ui-help" aria-busy="true" data-testid="track-pr-review-loading">
            {t('loading')}
          </p>
        ) : (
          <>
            <div className="track-pr-meta" data-testid="track-pr-meta">
              <span className={`badge track-gh-state is-${data.pr.draft ? 'draft' : data.pr.state}`}>{t(`prState.${data.pr.draft ? 'draft' : data.pr.state}`)}</span>
              <span className="data track-pr-branch">{t('branches', { head: data.pr.headRef, base: data.pr.baseRef })}</span>
              {data.pr.author ? <span>{t('by', { author: data.pr.author })}</span> : null}
              <span className="track-pr-stat data">
                <span className="track-pr-add">+{data.pr.additions}</span> <span className="track-pr-del">−{data.pr.deletions}</span>
              </span>
              <span>{t('files', { count: data.pr.changedFiles || files.length })}</span>
              {data.pr.url ? (
                <a href={data.pr.url} target="_blank" rel="noreferrer" className="track-pr-gh-link">
                  {t('openOnGithub')}
                </a>
              ) : null}
            </div>

            {mergedHere ? (
              <p className="ui-help track-pr-merge" role="status" data-testid="track-pr-merged">
                {t('merge.done', { base: data.pr.baseRef })}
              </p>
            ) : data.pr.state === 'open' ? (
              <div className="track-pr-merge" data-testid="track-pr-merge">
                {mergeBlockOf(data.pr) ? (
                  <p className="ui-help" data-testid="track-pr-merge-blocked" data-reason={mergeBlockOf(data.pr)}>
                    {t(`merge.${mergeBlockOf(data.pr)}`)}
                  </p>
                ) : (
                  <>
                    {data.pr.mergeState === 'blocked' || data.pr.mergeState === 'behind' ? (
                      <p className="ui-help track-pr-merge-note" data-testid="track-pr-merge-note">
                        {t(`merge.${data.pr.mergeState}`)}
                      </p>
                    ) : null}
                    <div className="track-pr-merge-row">
                      {methods.length > 1 ? (
                        <select
                          className="input track-pr-merge-method"
                          aria-label={t('merge.method')}
                          value={method ?? ''}
                          disabled={merging}
                          onChange={(e) => chooseMethod(e.target.value as PrMergeMethod)}
                          data-testid="track-pr-merge-method"
                        >
                          {methods.map((m) => (
                            <option key={m} value={m}>
                              {t(`merge.methods.${m}`)}
                            </option>
                          ))}
                        </select>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={!method || merging}
                        aria-busy={merging || undefined}
                        onClick={() => {
                          setMergeError(null);
                          setConfirmMerge(true);
                        }}
                        data-testid="track-pr-merge-open"
                      >
                        {t(`merge.buttons.${method ?? 'merge'}`)}
                      </button>
                    </div>
                  </>
                )}
                {mergeError ? (
                  <p className="ui-error" role="alert" data-testid="track-pr-merge-error" data-error={mergeError}>
                    {errorText(mergeError)} {FLEET_ERRORS.has(mergeError) ? <Link href="/app/fleet/settings">{t('openFleet')}</Link> : null}
                  </p>
                ) : null}
              </div>
            ) : null}

            {data.pr.state === 'open' && batchComments.length > 0 ? (
              <div className="track-pr-batch" data-testid="track-pr-batch">
                <span className="track-pr-batch-count" role="status" data-testid="track-pr-batch-count" data-count={batchComments.length}>
                  {t('batch.count', { count: batchComments.length, files: batchFiles })}
                </span>
                <span className="track-pr-batch-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={batchBusy}
                    onClick={() => {
                      setBatch([]);
                      setBatchError(null);
                    }}
                    data-testid="track-pr-batch-clear"
                  >
                    {t('batch.clear')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={batchBusy || threadBusy !== null}
                    aria-busy={batchBusy || undefined}
                    onClick={() => {
                      setBatchError(null);
                      setConfirmBatch(true);
                    }}
                    data-testid="track-pr-batch-commit"
                  >
                    {t('batch.commit', { count: batchComments.length })}
                  </button>
                </span>
                {batchError ? (
                  <p className="ui-error" role="alert" data-testid="track-pr-batch-error" data-error={batchError}>
                    {errorText(batchError)} {FLEET_ERRORS.has(batchError) ? <Link href="/app/fleet/settings">{t('openFleet')}</Link> : null}
                  </p>
                ) : null}
              </div>
            ) : null}

            <section className="track-pr-reviews" aria-label={t('reviewsTitle')} data-testid="track-pr-reviews">
              <h3 className="track-pr-h">{t('reviewsTitle')}</h3>
              {data.reviews.length === 0 ? (
                <p className="ui-help">{t('noReviews')}</p>
              ) : (
                <ul className="track-pr-review-list">
                  {data.reviews.map((r) => (
                    <li key={r.id} className={`track-pr-review-item is-${r.state}`} data-testid="track-pr-review-item" data-state={r.state}>
                      <span className="track-pr-who">{r.login}</span> <span className="track-pr-verdict">{t(`states.${r.state}`)}</span>
                      {r.body ? <p className="track-pr-text">{r.body}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {files.length > 0 && !narrow ? (
              <div className="track-pr-view" role="group" aria-label={t('diffView')} data-testid="track-pr-view">
                {(['unified', 'split'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`btn btn-sm ${view === v ? 'btn-secondary' : 'btn-ghost'}`}
                    aria-pressed={view === v}
                    data-testid={`track-pr-view-${v}`}
                    onClick={() => chooseView(v)}
                  >
                    {t(v)}
                  </button>
                ))}
              </div>
            ) : null}
            {data.truncated ? <p className="ui-help">{t('truncated')}</p> : null}
            {files.length === 0 && !data.truncated ? <p className="ui-help">{t('noChanges')}</p> : null}
            <div className="track-pr-diff" data-testid="track-pr-diff">
              {files.map((f) => (
                <details key={`${f.oldPath}>${f.path}`} className="track-pr-file" open data-testid="track-pr-file" data-path={f.path}>
                  <summary className="track-pr-file-head">
                    <span className="track-pr-path data">{f.status === 'renamed' ? `${f.oldPath} → ${f.path}` : f.path}</span>
                    <span className="track-pr-kind">{t(`kind.${f.status}`)}</span>
                    <span className="track-pr-stat data">
                      <span className="track-pr-add">+{f.additions}</span> <span className="track-pr-del">−{f.deletions}</span>
                    </span>
                  </summary>
                  {f.binary ? (
                    <p className="track-pr-note">{t('binary')}</p>
                  ) : (
                    <div className="track-pr-scroll" tabIndex={0} role="region" aria-label={f.path}>
                      {diffView === 'split' ? (
                        <table className="track-pr-table track-pr-split" data-testid="track-pr-split" style={{ '--track-pr-ln-ch': lineNoDigits(f.lines) } as CSSProperties}>
                          {/* Con table-layout: fixed los anchos salen de la primera fila, que suele ser el @@ de seis
                              columnas: sin esto los números ocupaban un sexto cada uno y el código quedaba angosto. */}
                          <colgroup>
                            <col className="track-pr-col-gutter" />
                            <col className="track-pr-col-ln" />
                            <col />
                            <col className="track-pr-col-gutter" />
                            <col className="track-pr-col-ln" />
                            <col />
                          </colgroup>
                          <tbody>
                            {splitRows(f.lines).map((r, i) => {
                              if (r.kind === 'hunk') {
                                return (
                                  <tr key={i} className="track-pr-line is-hunk">
                                    <td colSpan={6}>{r.text}</td>
                                  </tr>
                                );
                              }
                              // El contexto es la misma línea a los dos lados: se comenta (y se cuelga el hilo) en el de después.
                              const same = r.left === r.right;
                              const leftAt = r.left && !same ? sideOf(r.left) : null;
                              const rightAt = r.right ? sideOf(r.right) : null;
                              const half = (l: DiffLine | null, at: { side: DiffSide; line: number } | null, no: number | null) => (
                                <>
                                  <td className={`track-pr-gutter${l ? ` is-${l.kind}` : ' is-empty'}`}>{l && at ? gutterButton(f.path, at, l) : null}</td>
                                  <td className={`track-pr-ln data${l ? ` is-${l.kind}` : ' is-empty'}`} aria-hidden="true">
                                    {no ?? ''}
                                  </td>
                                  <td className={`track-pr-code${l ? ` is-${l.kind}` : ' is-empty'}`} data-line={at ? `${at.side}:${at.line}` : undefined}>
                                    {l ? (
                                      <>
                                        <span className="sr-only">{l.kind === 'add' ? t('added') : l.kind === 'del' ? t('removed') : ''}</span>
                                        <span aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                                        {codeOf(l)}
                                      </>
                                    ) : null}
                                  </td>
                                </>
                              );
                              const blocks = [leftAt ? threadBlock(f.path, leftAt) : null, rightAt ? threadBlock(f.path, rightAt) : null].filter(Boolean);
                              return (
                                <Fragment key={i}>
                                  <tr className="track-pr-line is-pair">
                                    {half(r.left, same ? null : leftAt, r.left?.oldNo ?? null)}
                                    {half(r.right, rightAt, r.right?.newNo ?? null)}
                                  </tr>
                                  {blocks.length ? (
                                    <tr className="track-pr-thread-row">
                                      <td colSpan={6}>{blocks}</td>
                                    </tr>
                                  ) : null}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      ) : (
                        <table className="track-pr-table">
                          <tbody>
                            {f.lines.map((l, i) => {
                              if (l.kind === 'hunk') {
                                return (
                                  <tr key={i} className="track-pr-line is-hunk">
                                    <td colSpan={4}>{l.text}</td>
                                  </tr>
                                );
                              }
                              const at = sideOf(l);
                              const block = at ? threadBlock(f.path, at) : null;
                              return (
                                <Fragment key={i}>
                                  <tr className={`track-pr-line is-${l.kind}`} data-line={at ? `${at.side}:${at.line}` : undefined}>
                                    <td className="track-pr-gutter">{at ? gutterButton(f.path, at, l) : null}</td>
                                    <td className="track-pr-ln data" aria-hidden="true">
                                      {l.oldNo ?? ''}
                                    </td>
                                    <td className="track-pr-ln data" aria-hidden="true">
                                      {l.newNo ?? ''}
                                    </td>
                                    <td className="track-pr-code">
                                      <span className="sr-only">{l.kind === 'add' ? t('added') : l.kind === 'del' ? t('removed') : ''}</span>
                                      <span aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                                      {codeOf(l)}
                                    </td>
                                  </tr>
                                  {block ? (
                                    <tr className="track-pr-thread-row">
                                      <td colSpan={4}>{block}</td>
                                    </tr>
                                  ) : null}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </details>
              ))}
            </div>
          </>
        )}
      </div>
      {data && data.pr.state !== 'merged' ? (
        <form
          className="track-pr-foot"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="sr-only" htmlFor={`${titleId}-summary`}>
            {t('summary')}
          </label>
          <textarea
            id={`${titleId}-summary`}
            className="input track-pr-summary"
            rows={2}
            maxLength={10000}
            placeholder={t('summaryPlaceholder')}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            data-testid="track-pr-summary"
          />
          <div className="track-pr-foot-row">
            <fieldset className="track-pr-events">
              <legend className="sr-only">{t('verdict')}</legend>
              {EVENTS.map((ev) => (
                <label key={ev} className="ui-check">
                  <input type="radio" name="event" value={ev} checked={event === ev} onChange={() => setEvent(ev)} data-testid={`track-pr-event-${ev}`} />
                  <span>{t(`events.${ev}`)}</span>
                </label>
              ))}
            </fieldset>
            <span className="track-pr-count" data-testid="track-pr-draft-count">
              {t('draftCount', { count: drafts.length })}
            </span>
            <button type="submit" className="btn btn-primary" disabled={needsBody || busy} aria-busy={busy || undefined} data-testid="track-pr-submit">
              {t('submit')}
            </button>
          </div>
          {submitError ? (
            <p className="ui-error" role="alert" data-testid="track-pr-submit-error" data-error={submitError}>
              {errorText(submitError)}{' '}
              {FLEET_ERRORS.has(submitError) ? <Link href="/app/fleet/settings">{t('openFleet')}</Link> : null}
            </p>
          ) : null}
        </form>
      ) : null}
      <ConfirmDialog
        open={confirmDiscard}
        title={t('discardTitle')}
        body={t('discardBody')}
        confirmLabel={t('discard')}
        cancelLabel={t('keep')}
        danger
        onConfirm={() => {
          setConfirmDiscard(false);
          onClose();
        }}
        onCancel={() => setConfirmDiscard(false)}
      />
      <ConfirmDialog
        open={confirmMerge}
        title={t('merge.confirmTitle', { number: link.ref, base: data?.pr.baseRef ?? '' })}
        body={t('merge.confirmBody', { method: method ? t(`merge.methods.${method}`) : '', account: data?.viewer ?? '' })}
        confirmLabel={t(`merge.buttons.${method ?? 'merge'}`)}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          setConfirmMerge(false);
          void merge();
        }}
        onCancel={() => setConfirmMerge(false)}
      />
      <ConfirmDialog
        open={confirmApply !== null}
        title={t('apply.confirmTitle', { branch: data?.pr.headRef ?? '' })}
        body={t('apply.confirmBody', { path: confirmApply?.comment.path ?? '', account: data?.viewer ?? '' })}
        confirmLabel={t('apply.confirm')}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          const target = confirmApply;
          setConfirmApply(null);
          if (target) void applyComment(target.root, target.comment);
        }}
        onCancel={() => setConfirmApply(null)}
      />
      <ConfirmDialog
        open={confirmBatch}
        title={t('batch.confirmTitle', { count: batchComments.length, branch: data?.pr.headRef ?? '' })}
        body={t('batch.confirmBody', { files: batchFiles, account: data?.viewer ?? '' })}
        confirmLabel={t('batch.commit', { count: batchComments.length })}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          setConfirmBatch(false);
          void commitBatch();
        }}
        onCancel={() => setConfirmBatch(false)}
      />
    </dialog>
  );
}
