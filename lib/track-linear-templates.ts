/**
 * Track — plantillas de issue de Linear (Template con type "issue") →
 * plantillas de Track con sus sub-issues (lib/track-templates).
 *
 * Linear guarda lo que precarga la plantilla en `templateData` (un JSON que la
 * API devuelve como objeto o, en clientes viejos, como string): `title`, la
 * descripción en markdown (`description`) o en ProseMirror (`descriptionData`),
 * `priority` (0 a 4), `estimate`, `stateId`, `assigneeId`, `labelIds` y los
 * sub-issues (cada uno con esos mismos campos, sueltos o dentro de su propio
 * `templateData`).
 *
 * El nombre de la clave de sub-issues no está documentado: en el esquema público
 * del GraphQL de Linear `Template.templateData` es un escalar `JSON` opaco (ver
 * lib/fixtures/linear-schema.json) y la doc de plantillas solo describe el botón
 * "+ Add sub-issue" de la app. Por eso aceptamos `subIssues` (como los llama la
 * app) y `children` (como los llama el resto de la API: `Issue.children`), y
 * tomamos la primera lista no vacía (SUB_ISSUE_KEYS).
 *
 * Puro: los ids de Linear (estado, persona, labels) quedan como vienen y los
 * resuelve quien escribe (lib/track-import), con lo que ya se importó.
 */
import { clip, normalizeDate, normalizeEstimate, normalizePriority } from './track-import-map';
import { TEMPLATE_SUB_ISSUES_MAX } from './track-schema';

type Priority = 'none' | 'urgent' | 'high' | 'medium' | 'low';

export interface LinearTemplateSubIssue {
  title: string;
  description: string;
  priority: Priority;
  stateLinearId: string | null;
  assigneeLinearId: string | null;
  estimate: number | null;
}

/** Plantilla de issue de Linear normalizada (item `template` del import). */
export interface LinearTemplateItem {
  extId: string;
  name: string;
  /** Team de la plantilla (linearTeamExtId) o null: plantilla del workspace. */
  teamExtId: string | null;
  title: string;
  /** Markdown. */
  description: string;
  priority: Priority;
  estimate: number | null;
  stateLinearId: string | null;
  assigneeLinearId: string | null;
  labelLinearIds: string[];
  subIssues: LinearTemplateSubIssue[];
  updatedAt: string | null;
}

const NAME_MAX = 200;
const TITLE_MAX = 500;
const DESCRIPTION_MAX = 20_000;
const LABELS_MAX = 10;
/** Claves posibles de los sub-issues dentro de templateData (Linear no documenta el nombre; ver arriba). */
export const SUB_ISSUE_KEYS = ['subIssues', 'children'] as const;

/* eslint-disable @typescript-eslint/no-explicit-any -- nodos de la respuesta GraphQL y JSON libre de templateData */

function asObject(raw: unknown): Record<string, any> | null {
  let v = raw;
  if (typeof v === 'string') {
    if (v.length > 500_000) return null;
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : null;
}

function idOrNull(v: unknown): string | null {
  return typeof v === 'string' && v && v.length <= 80 ? v : null;
}

// ---------- ProseMirror → markdown ----------

function inline(nodes: any[] | undefined): string {
  if (!Array.isArray(nodes)) return '';
  let out = '';
  for (const n of nodes) {
    if (!n || typeof n !== 'object') continue;
    if (n.type === 'hardBreak') {
      out += '\n';
      continue;
    }
    if (n.type === 'mention' || n.type === 'issueMention') {
      out += String(n.attrs?.label ?? n.attrs?.title ?? n.attrs?.id ?? '');
      continue;
    }
    if (n.type !== 'text') {
      out += inline(n.content);
      continue;
    }
    const raw = String(n.text ?? '');
    // Los espacios de los bordes quedan fuera de las marcas: "** it**" no es negrita en markdown.
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw) ?? ['', '', raw, ''];
    let text = core;
    const marks: any[] = Array.isArray(n.marks) ? n.marks : [];
    if (text) {
      if (marks.some((m) => m?.type === 'code')) text = `\`${text}\``;
      else {
        if (marks.some((m) => m?.type === 'bold' || m?.type === 'strong')) text = `**${text}**`;
        if (marks.some((m) => m?.type === 'italic' || m?.type === 'em')) text = `_${text}_`;
        if (marks.some((m) => m?.type === 'strike')) text = `~~${text}~~`;
      }
      const link = marks.find((m) => m?.type === 'link' && typeof m.attrs?.href === 'string');
      if (link) text = `[${text}](${link.attrs.href})`;
    }
    out += lead + text + trail;
  }
  return out;
}

function indent(text: string, pad: string): string {
  return text
    .split('\n')
    .map((line, i) => (i === 0 || !line ? line : pad + line))
    .join('\n');
}

function block(n: any, depth = 0): string {
  if (!n || typeof n !== 'object' || depth > 20) return '';
  switch (n.type) {
    case 'doc':
      return blocks(n.content, depth);
    case 'paragraph':
      return inline(n.content);
    case 'heading': {
      const level = Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 6);
      return `${'#'.repeat(level)} ${inline(n.content)}`;
    }
    case 'blockquote':
      return blocks(n.content, depth + 1)
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n');
    case 'codeBlock':
    case 'code_block':
      return `\`\`\`${n.attrs?.language ?? ''}\n${inline(n.content)}\n\`\`\``;
    case 'horizontalRule':
      return '---';
    case 'bulletList':
    case 'bullet_list':
    case 'orderedList':
    case 'ordered_list':
    case 'todoList':
    case 'taskList': {
      const ordered = n.type === 'orderedList' || n.type === 'ordered_list';
      const start = Number(n.attrs?.order ?? n.attrs?.start ?? 1) || 1;
      const items: any[] = Array.isArray(n.content) ? n.content : [];
      return items
        .map((item, i) => {
          const done = item?.attrs?.done ?? item?.attrs?.checked;
          const marker = ordered ? `${start + i}.` : typeof done === 'boolean' ? `- [${done ? 'x' : ' '}]` : '-';
          const body = (Array.isArray(item?.content) ? item.content : [])
            .map((c: any) => block(c, depth + 1))
            .filter(Boolean)
            .join('\n');
          return `${marker} ${indent(body, ' '.repeat(marker.length + 1))}`;
        })
        .join('\n');
    }
    default:
      return Array.isArray(n.content) ? blocks(n.content, depth + 1) : inline([n]);
  }
}

function blocks(nodes: any[] | undefined, depth = 0): string {
  if (!Array.isArray(nodes)) return '';
  return nodes
    .map((n) => block(n, depth))
    .filter((s) => s.trim() !== '')
    .join('\n\n');
}

/** Documento ProseMirror de Linear (objeto o string JSON) → markdown. */
export function prosemirrorToMarkdown(raw: unknown): string {
  const doc = asObject(raw);
  return doc ? block(doc).trim() : '';
}

function description(d: Record<string, any>): string {
  const md = typeof d.description === 'string' && d.description.trim() ? d.description : prosemirrorToMarkdown(d.descriptionData);
  return clip(md.trim(), DESCRIPTION_MAX);
}

function subIssue(raw: unknown): LinearTemplateSubIssue | null {
  const outer = asObject(raw);
  if (!outer) return null;
  const d = asObject(outer.templateData) ?? outer;
  const title = clip(String(d.title ?? '').trim(), TITLE_MAX);
  if (!title) return null;
  return {
    title,
    description: description(d),
    priority: normalizePriority(d.priority ?? 0),
    stateLinearId: idOrNull(d.stateId),
    assigneeLinearId: idOrNull(d.assigneeId),
    estimate: normalizeEstimate(d.estimate),
  };
}

/** Nodo Template de la API → item; null si no es una plantilla de issue (Linear también tiene de project y de documento). */
export function linearTemplateToItem(n: any, teamExtId: (team: { name?: string; key?: string }) => string): LinearTemplateItem | null {
  const type = String(n?.type ?? '').toLowerCase();
  if (type !== 'issue') return null;
  const name = clip(String(n?.name ?? '').trim(), NAME_MAX);
  if (!n?.id || !name) return null;
  const d = asObject(n.templateData) ?? {};
  const rawSubs: unknown[] = SUB_ISSUE_KEYS.map((k) => d[k]).find((v) => Array.isArray(v) && v.length > 0) ?? [];
  const subIssues: LinearTemplateSubIssue[] = [];
  for (const s of rawSubs) {
    const item = subIssue(s);
    if (item) subIssues.push(item);
    if (subIssues.length >= TEMPLATE_SUB_ISSUES_MAX) break;
  }
  const labelLinearIds = (Array.isArray(d.labelIds) ? d.labelIds : []).map(idOrNull).filter((v: string | null): v is string => Boolean(v)).slice(0, LABELS_MAX);
  return {
    extId: String(n.id),
    name,
    teamExtId: n.team && (n.team.name || n.team.key) ? teamExtId(n.team) : null,
    title: clip(String(d.title ?? ''), TITLE_MAX),
    description: description(d),
    priority: normalizePriority(d.priority ?? 0),
    estimate: normalizeEstimate(d.estimate),
    stateLinearId: idOrNull(d.stateId),
    assigneeLinearId: idOrNull(d.assigneeId),
    labelLinearIds,
    subIssues,
    updatedAt: normalizeDate(n.updatedAt),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
