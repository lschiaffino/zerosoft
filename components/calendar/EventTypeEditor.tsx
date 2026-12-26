'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import { scheduleDisplayName } from '@/lib/calendar-schedule-name';
import { isZeroDecimal, minimumPriceCents, parsePriceInput, priceInputValue, priceProblem } from '@/lib/calendar-price';
import { isValidRedirectUrl } from '@/lib/calendar-redirect';
import { cleanOptions, MAX_GUESTS, OPTION_QUESTION_TYPES, QUESTION_TYPES, type Question } from '@/lib/calendar-questions';
import { LOCATION_KINDS, MAX_LOCATIONS, locationProblem, type LocationKind, type LocationOption } from '@/lib/calendar-locations';
import CalIcon from './cal-icons';
import CalCopyButton from './CalCopyButton';
import CalDeleteButton from './CalDeleteButton';
import CalDuplicateButton from './CalDuplicateButton';
import WeeklyHours, { type HourRule } from './WeeklyHours';
import { mergeSaved, sameValue } from '@/lib/save-merge';
import { DURATION_CHOICES, MAX_DURATION_OPTIONS, normalizeDurationOptions } from '@/lib/calendar-durations';
import {
  LIMIT_KEYS,
  bookingRulesPayload,
  brandOr,
  fieldKeyFromLabel,
  formatTimezone,
  meetingLimitsDraft,
  meetingLimitsPayload,
  resolveBrand,
  safeLogo,
  slugify,
  usesDefaultLimits,
  type LimitKey,
  type Limits,
  type MeetingLimitsDraft,
} from './cal-utils';

export type QuestionDef = Question;

export interface ScheduleOption {
  id: string;
  name: string;
  timezone: string;
  /** Un renglón por día con horas, lunes primero. */
  summary: Array<{ day: string; ranges: string }>;
}

export interface WorkflowStepView {
  trigger?: 'start' | 'end' | 'booked' | 'cancelled' | 'rescheduled' | 'no_show';
  channel?: 'email' | 'sms' | 'webhook';
  recipient: 'guest' | 'host';
  offsetMin: number;
  subject: string;
  body: string;
  target?: string;
  /** Secreto whsec_ del paso webhook ('' para quien no es admin). */
  secret?: string;
}

interface TeamMemberOption {
  user_id: string;
  email: string;
  name: string | null;
}

export interface EventTypeEditorProps {
  eventType: {
    id: string;
    slug: string;
    title: string;
    durationMin: number;
    location: string;
    description: string;
    color: string;
    active: boolean;
    /** Secreto: fuera del perfil público. */
    hidden: boolean;
    bookingRules: Record<string, unknown>;
    fields: QuestionDef[];
    brandColor: string | null;
    welcomeMessage: string;
    logoUrl: string;
    singleUse: boolean;
    used: boolean;
    scheduleId: string | null;
    priceCents: number;
    currency: string;
    /** Reunión única: inicios ISO elegidos a mano (null = evento normal). */
    oneOffTimes: string[] | null;
    /** Ubicaciones que puede elegir el invitado. */
    locations: LocationOption[];
    scheduling: 'round_robin' | 'collective';
    /** Lugares por horario (0 = uno). */
    seats: number;
  };
  schedules: ScheduleOption[];
  /** Marca del workspace (Ajustes > Perfil): la que usa la página si el evento no la cambia. */
  workspaceBrand: { color: string | null; logoUrl: string | null; name: string };
  customRules: HourRule[];
  /** Límites del calendario (Configuración): los que usa el evento si no define los suyos. */
  defaults: Limits;
  payments: { configured: boolean; ready: boolean };
  workflowSteps: WorkflowStepView[];
  /** El workspace tiene Twilio para los pasos por SMS. */
  smsConfigured?: boolean;
  /** Los workflows los cambia un admin (mandan SMS y webhooks a cuenta del workspace). */
  canEditWorkflows?: boolean;
  teamMembers?: TeamMemberOption[];
  /** Subequipos del workspace (Ajustes › Equipos): suman a todo el equipo al pool de una vez. */
  hostGroups?: Array<{ id: string; name: string; memberIds: string[] }>;
  teamId?: string | null;
  hostIds: string[];
  handle: string;
  /** Origen público (https://zerosoft.ai) y base de reservas (…/es/book). */
  origin: string;
  bookBase: string;
  initialTab?: string;
}

const TABS = ['general', 'availability', 'questions', 'advanced', 'share'] as const;
type Tab = (typeof TABS)[number];
const CUSTOM = '__custom__';
const CURRENCIES = ['usd', 'eur', 'ars', 'brl', 'mxn', 'clp', 'cop', 'gbp'] as const;
const ERROR_CODES = [
  'invalid_slug',
  'slug_taken',
  'invalid_input',
  'invalid_range',
  'invalid_price',
  'invalid_schedule',
  'confirmation_paid',
  'seats_single_use',
  'seats_round_robin',
  'generic',
];
/** Saltos de inicio ofrecidos ('' = cada duración). */
const INTERVALS = [5, 10, 15, 20, 30, 45, 60, 90, 120] as const;
const PERIODS = ['day', 'week', 'month'] as const;

type Unit = 'minutes' | 'hours' | 'days';
const UNIT_MIN: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };
/** Cuándo sale un paso: antes o después del inicio, después del fin o después de un hecho de la reserva. */
const STEP_WHEN = ['before', 'after', 'end', 'booked', 'cancelled', 'rescheduled', 'no_show'] as const;
type StepWhen = (typeof STEP_WHEN)[number];
const STEP_CHANNELS = ['email', 'sms', 'webhook'] as const;
interface StepDraft {
  channel: 'email' | 'sms' | 'webhook';
  recipient: 'guest' | 'host';
  amount: number;
  unit: Unit;
  when: StepWhen;
  subject: string;
  body: string;
  target: string;
  secret: string;
}
const VARIABLES = [
  '{{guest.name}}',
  '{{guest.email}}',
  '{{guest.phone}}',
  '{{host.name}}',
  '{{event.title}}',
  '{{start}}',
  '{{end}}',
  '{{link}}',
  '{{manage}}',
  '{{reconfirm}}',
  '{{cancel_reason}}',
];
const SMS_MAX = 612;

function fromOffset(s: WorkflowStepView): StepDraft {
  const abs = Math.abs(s.offsetMin);
  const unit: Unit = abs > 0 && abs % 1440 === 0 ? 'days' : abs > 0 && abs % 60 === 0 ? 'hours' : 'minutes';
  const trigger = s.trigger ?? 'start';
  return {
    channel: s.channel ?? 'email',
    recipient: s.recipient,
    amount: abs / UNIT_MIN[unit],
    unit,
    when: trigger === 'start' ? (s.offsetMin > 0 ? 'after' : 'before') : trigger,
    subject: s.subject,
    body: s.body,
    target: s.target ?? '',
    secret: s.secret ?? '',
  };
}
function toOffset(d: StepDraft): number {
  const minutes = Math.round(d.amount * UNIT_MIN[d.unit]);
  return d.when === 'before' ? -minutes : minutes;
}
function stepPayload(d: StepDraft) {
  return {
    trigger: d.when === 'before' || d.when === 'after' ? 'start' : d.when,
    channel: d.channel,
    recipient: d.recipient,
    offsetMin: toOffset(d),
    subject: d.channel === 'email' ? d.subject : '',
    body: d.channel === 'webhook' ? '' : d.body,
    ...(d.channel === 'webhook' ? { target: d.target.trim(), ...(d.secret ? { secret: d.secret } : {}) } : {}),
  };
}

function initialLimits(rules: Record<string, unknown>, defaults: Limits): Limits {
  const out = { ...defaults };
  for (const k of LIMIT_KEYS) if (typeof rules[k] === 'number') out[k] = rules[k] as number;
  return out;
}

/** Estado del formulario que se compara para saber si hay cambios sin guardar. */
interface Draft {
  hidden: boolean;
  title: string;
  slug: string;
  durationMin: number;
  /** Otras duraciones que puede elegir el invitado (sin la principal). */
  durationOptions: number[];
  description: string;
  color: string;
  active: boolean;
  useDefaults: boolean;
  limits: Limits;
  singleUse: boolean;
  fields: QuestionDef[];
  hostIds: string[];
  /** El evento usa otro color o logo que la marca del workspace. */
  brandOverride: boolean;
  brandColor: string;
  logoUrl: string;
  welcomeMessage: string;
  schedule: string;
  customRules: HourRule[];
  amount: string;
  currency: string;
  steps: StepDraft[];
  /** Minutos entre inicios; '' = la duración. */
  slotInterval: string;
  meetingLimits: MeetingLimitsDraft;
  hostMeetingLimits: MeetingLimitsDraft;
  requiresConfirmation: boolean;
  redirectUrl: string;
  redirectPassDetails: boolean;
  /** Horas de plazo para que el invitado cambie su reserva ('' = sin plazo). */
  changeCutoff: string;
  allowGuests: boolean;
  /** Tope de invitados extra ('' = el máximo). */
  maxGuests: string;
  /** Reunión única: inicios como valor de <input type="datetime-local"> (hora local del navegador). */
  oneOffTimes: string[];
  locations: LocationOption[];
  scheduling: 'round_robin' | 'collective';
  /** Lugares por horario ('' o '0' = uno por horario). */
  seats: string;
}

/** Horarios que puede ofrecer una reunión única (igual que el schema). */
const MAX_ONE_OFF_TIMES = 30;

/** Próximo horario sugerido al agregar una fila: una hora después del último, o mañana a las 10. */
function nextOneOffDefault(list: string[]): string {
  const last = [...list].reverse().find(Boolean);
  const base = last ? new Date(new Date(last).getTime() + 60 * 60_000) : new Date(Date.now() + 86_400_000);
  if (!last) base.setHours(10, 0, 0, 0);
  return toLocalInput(base.toISOString());
}

/** ISO → valor de datetime-local en la zona del navegador. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function EventTypeEditor(props: EventTypeEditorProps) {
  const { eventType: et, schedules, defaults, payments, teamMembers, teamId, handle, origin, bookBase } = props;
  const t = useTranslations('calendar');
  const locale = useLocale();
  const router = useRouter();
  const baseId = useId();

  const initial = useMemo<Draft>(
    () => ({
      hidden: et.hidden,
      title: et.title,
      slug: et.slug,
      durationMin: et.durationMin,
      durationOptions: normalizeDurationOptions(et.bookingRules.durationOptions, et.durationMin),
      description: et.description,
      color: et.color,
      active: et.active,
      useDefaults: usesDefaultLimits(et.bookingRules),
      limits: initialLimits(et.bookingRules, defaults),
      singleUse: et.singleUse,
      fields: et.fields,
      hostIds: props.hostIds,
      brandOverride: !!(et.brandColor || et.logoUrl),
      brandColor: et.brandColor ?? '',
      logoUrl: et.logoUrl,
      welcomeMessage: et.welcomeMessage,
      schedule: et.scheduleId ?? CUSTOM,
      customRules: props.customRules,
      amount: priceInputValue(et.priceCents, et.currency || 'usd'),
      currency: et.currency || 'usd',
      steps: props.workflowSteps.map(fromOffset),
      slotInterval: typeof et.bookingRules.slotIntervalMin === 'number' ? String(et.bookingRules.slotIntervalMin) : '',
      meetingLimits: meetingLimitsDraft(et.bookingRules.meetingLimits),
      hostMeetingLimits: meetingLimitsDraft(et.bookingRules.hostMeetingLimits),
      requiresConfirmation: et.bookingRules.requiresConfirmation === true,
      redirectUrl: typeof et.bookingRules.redirectUrl === 'string' ? et.bookingRules.redirectUrl : '',
      redirectPassDetails: et.bookingRules.redirectPassDetails === true,
      changeCutoff: typeof et.bookingRules.changeCutoffHours === 'number' ? String(et.bookingRules.changeCutoffHours) : '',
      allowGuests: et.bookingRules.allowGuests === true,
      maxGuests: typeof et.bookingRules.maxGuests === 'number' ? String(et.bookingRules.maxGuests) : '',
      oneOffTimes: (et.oneOffTimes ?? []).map(toLocalInput),
      locations: et.locations,
      scheduling: et.scheduling,
      seats: et.seats > 0 ? String(et.seats) : '',
    }),
    // El borrador arranca una vez; después de guardar, `baseline` toma el valor guardado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [d, setD] = useState<Draft>(initial);
  // El borrador de este render: al volver un guardado se compara con lo que se mandó.
  const latest = useRef(d);
  latest.current = d;
  const oneOff = et.oneOffTimes !== null;
  const [baseline, setBaseline] = useState<Draft>(initial);
  const [tab, setTab] = useState<Tab>(
    TABS.includes(props.initialTab as Tab) ? (props.initialTab as Tab) : 'general',
  );
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<{ tab: Tab; message: string } | null>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({} as Record<Tab, HTMLButtonElement | null>);

  const dirty = JSON.stringify(d) !== JSON.stringify(baseline);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((prev) => ({ ...prev, [k]: v }));
    if (state === 'saved' || state === 'error') setState('idle');
  };

  // Aviso del navegador si se va con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    if (state !== 'saved') return;
    const timer = window.setTimeout(() => setState('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);

  function selectTab(next: Tab, focus = false) {
    setTab(next);
    try {
      const url = new URL(window.location.href);
      if (next === 'general') url.searchParams.delete('tab');
      else url.searchParams.set('tab', next);
      window.history.replaceState(window.history.state, '', url.toString());
    } catch {
      // Sin history: la pestaña igual cambia.
    }
    if (focus) tabRefs.current[next]?.focus();
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, from: Tab) {
    const i = TABS.indexOf(from);
    const map: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 };
    if (!(e.key in map)) return;
    e.preventDefault();
    selectTab(TABS[(map[e.key] + TABS.length) % TABS.length], true);
  }

  // ---- precio ----
  const priceCents = parsePriceInput(d.amount, d.currency);
  const charging = priceCents !== null && priceCents > 0;
  const money = (cents: number) => {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: d.currency.toUpperCase() }).format(cents / 100);
    } catch {
      return `${d.currency.toUpperCase()} ${cents / 100}`;
    }
  };
  function priceError(): string | null {
    if (priceCents === null) {
      return isZeroDecimal(d.currency) && parsePriceInput(d.amount, 'usd') !== null
        ? t('payments.noCents', { currency: d.currency.toUpperCase() })
        : t('payments.invalidAmount');
    }
    const problem = priceProblem(priceCents, d.currency);
    if (problem === 'zero_decimal') return t('payments.noCents', { currency: d.currency.toUpperCase() });
    if (problem === 'below_minimum') return t('payments.belowMinimum', { min: money(minimumPriceCents(d.currency)) });
    return null;
  }

  function fail(where: Tab, message: string) {
    setError({ tab: where, message });
    setState('error');
    setTab(where);
  }

  async function readCode(res: Response | null): Promise<string> {
    const data = res ? ((await res.json().catch(() => null)) as { error?: string | { code?: string } } | null) : null;
    const code = typeof data?.error === 'string' ? data.error : data?.error?.code;
    return code && ERROR_CODES.includes(code) ? code : 'generic';
  }

  async function save() {
    if (state === 'saving') return;
    setError(null);
    // Validación propia: los campos de otras pestañas están ocultos y el navegador no los puede señalar.
    if (!d.title.trim()) return fail('general', t('editor.titleRequired'));
    if (!Number.isFinite(d.durationMin) || d.durationMin < 1) return fail('general', t('editor.durationInvalid'));
    if (!/^[a-z0-9-]+$/.test(d.slug)) return fail('share', t('errors.invalid_slug'));
    if (!oneOff && d.schedule === CUSTOM && d.customRules.some((r) => r.endTime <= r.startTime)) {
      return fail('availability', t('errors.invalid_range'));
    }
    if (d.fields.some((f) => !f.label.trim())) return fail('questions', t('editor.questionLabelRequired'));
    if (d.fields.some((f) => OPTION_QUESTION_TYPES.has(f.type) && cleanOptions(f.options).length === 0)) {
      return fail('questions', t('editor.questionOptionsRequired'));
    }
    const maxGuests = d.maxGuests.trim() ? Number(d.maxGuests) : undefined;
    if (maxGuests !== undefined && !(Number.isInteger(maxGuests) && maxGuests >= 1 && maxGuests <= MAX_GUESTS)) {
      return fail('questions', t('editor.maxGuestsInvalid', { max: MAX_GUESTS }));
    }
    const oneOffIso = oneOff ? d.oneOffTimes.filter(Boolean).map((v) => new Date(v)).filter((x) => !Number.isNaN(x.getTime())) : [];
    if (oneOff && oneOffIso.length === 0) return fail('availability', t('oneOff.timesRequired'));
    const meetingLimits = meetingLimitsPayload(d.meetingLimits);
    const hostMeetingLimits = meetingLimitsPayload(d.hostMeetingLimits);
    if (meetingLimits === null || hostMeetingLimits === null) return fail('availability', t('editor.meetingLimitsInvalid'));
    const pErr = priceError();
    if (pErr) return fail('advanced', pErr);
    for (const s of d.steps) {
      if (s.channel === 'webhook' && !isValidRedirectUrl(s.target.trim())) return fail('advanced', t('workflows.webhookInvalid'));
      if (s.channel !== 'webhook' && !s.body.trim()) return fail('advanced', t('workflows.bodyRequired'));
      if (s.channel === 'email' && !s.subject.trim()) return fail('advanced', t('workflows.subjectRequired'));
    }
    if (d.requiresConfirmation && charging) return fail('advanced', t('errors.confirmation_paid'));
    const redirectUrl = d.redirectUrl.trim();
    if (redirectUrl && !isValidRedirectUrl(redirectUrl)) return fail('advanced', t('editor.redirectInvalid'));
    if (d.brandOverride && d.logoUrl.trim() && !safeLogo(d.logoUrl)) return fail('advanced', t('editor.logoInvalid'));
    const locations = d.locations.map((o) => ({ kind: o.kind, value: o.value.trim() }));
    if (locations.some((o) => locationProblem(o))) return fail('general', t('location.invalid'));
    const seats = d.seats.trim() ? Number(d.seats) : 0;
    if (!(Number.isInteger(seats) && seats >= 0 && seats <= MAX_SEATS_UI)) return fail('advanced', t('editor.seatsInvalid', { max: MAX_SEATS_UI }));
    if (seats > 0 && (oneOff || d.singleUse)) return fail('advanced', t('errors.seats_single_use'));
    if (seats > 0 && d.scheduling !== 'collective' && d.hostIds.length > 1) return fail('advanced', t('errors.seats_round_robin'));
    // Varias duraciones: no en eventos grupales ni reuniones únicas (el motor las ignora ahí).
    const durationExtras = seats > 0 || oneOff ? [] : normalizeDurationOptions(d.durationOptions, Math.round(d.durationMin));

    setState('saving');
    const taken: string[] = [];
    const fields = d.fields.map((f) => {
      const name = f.name || fieldKeyFromLabel(f.label, [...taken, ...d.fields.map((x) => x.name).filter(Boolean)]);
      taken.push(name);
      const options = OPTION_QUESTION_TYPES.has(f.type) ? cleanOptions(f.options) : [];
      return { name, label: f.label.trim(), type: f.type, required: f.required, options };
    });
    const orderedHosts = teamMembers ? teamMembers.filter((m) => d.hostIds.includes(m.user_id)).map((m) => m.user_id) : undefined;
    const priceChanged = d.amount !== baseline.amount || d.currency !== baseline.currency;

    const res = await fetch(`/api/calendar/event-types/${et.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: d.title.trim(),
        slug: d.slug,
        durationMin: Math.round(d.durationMin),
        // El texto viejo ya está migrado a la lista (ver editorLocations): se vacía.
        location: '',
        locations,
        seats,
        ...(teamMembers && teamMembers.length > 0 ? { scheduling: d.scheduling } : {}),
        description: d.description.trim(),
        color: d.color,
        active: d.active,
        hidden: d.hidden,
        bookingRules: {
          ...bookingRulesPayload(et.bookingRules, d.useDefaults, d.limits),
          // undefined = se quita la regla (JSON.stringify no manda la clave).
          slotIntervalMin: d.slotInterval ? Number(d.slotInterval) : undefined,
          durationOptions: durationExtras.length > 0 ? durationExtras : undefined,
          meetingLimits,
          hostMeetingLimits: teamMembers && teamMembers.length > 0 ? hostMeetingLimits : undefined,
          requiresConfirmation: d.requiresConfirmation || undefined,
          redirectUrl: redirectUrl || undefined,
          redirectPassDetails: redirectUrl && d.redirectPassDetails ? true : undefined,
          changeCutoffHours: d.changeCutoff ? Math.min(720, Math.max(1, Math.floor(Number(d.changeCutoff)) || 1)) : undefined,
          allowGuests: d.allowGuests || undefined,
          maxGuests: d.allowGuests ? maxGuests : undefined,
        },
        singleUse: d.singleUse,
        fields,
        brandColor: d.brandOverride ? d.brandColor || null : null,
        logoUrl: d.brandOverride ? d.logoUrl.trim() || null : null,
        welcomeMessage: d.welcomeMessage.trim(),
        hostIds: orderedHosts,
        teamId: orderedHosts && orderedHosts.length > 0 ? (teamId ?? undefined) : undefined,
        scheduleId: oneOff || d.schedule === CUSTOM ? undefined : d.schedule,
        ...(oneOff ? { oneOffTimes: oneOffIso.map((x) => x.toISOString()) } : {}),
        ...(priceChanged ? { priceCents: priceCents ?? 0, currency: d.currency } : {}),
      }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const code = await readCode(res);
      return fail(
        code === 'invalid_slug' || code === 'slug_taken'
          ? 'share'
          : code === 'invalid_price' || code === 'confirmation_paid' || code.startsWith('seats_')
            ? 'advanced'
            : tab,
        t(`errors.${code}`),
      );
    }

    // Horas propias: se guardan si cambiaron o si el evento venía de un horario reutilizable.
    if (!oneOff && d.schedule === CUSTOM && (baseline.schedule !== CUSTOM || JSON.stringify(d.customRules) !== JSON.stringify(baseline.customRules))) {
      const r = await fetch(`/api/calendar/event-types/${et.id}/availability`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rules: d.customRules }),
      }).catch(() => null);
      if (!r || !r.ok) return fail('availability', t(`errors.${await readCode(r)}`));
    }

    let savedSteps: StepDraft[] | null = null;
    if (props.canEditWorkflows !== false && JSON.stringify(d.steps) !== JSON.stringify(baseline.steps)) {
      const r = await fetch(`/api/calendar/event-types/${et.id}/workflows`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          steps: d.steps.map(stepPayload),
        }),
      }).catch(() => null);
      if (!r || !r.ok) return fail('advanced', t('editor.remindersError'));
      // Los pasos webhook nuevos vuelven con su secreto de firma: queda en el borrador.
      const saved = ((await r.json().catch(() => null)) as { steps?: WorkflowStepView[] } | null)?.steps;
      if (saved && saved.length === d.steps.length) savedSteps = saved.map(fromOffset);
    }

    const savedDraft = {
      ...d,
      steps: savedSteps ?? d.steps,
      fields: fields.map((f) => ({ ...f })),
      locations,
      seats: seats > 0 ? String(seats) : '',
    };
    // Lo que se cambió mientras se guardaba no se pisa: solo los campos que siguen como se mandaron toman lo
    // guardado. Si algo cambió, el borrador queda distinto de `baseline` y sigue marcado sin guardar.
    setD((cur) => mergeSaved(cur, d, savedDraft));
    setBaseline(savedDraft);
    setState(sameValue(mergeSaved(latest.current, d, savedDraft), savedDraft) ? 'saved' : 'idle');
    router.refresh();
  }

  const publicUrl = `${bookBase}/${handle}/${baseline.slug}`;
  const selectedSchedule = schedules.find((s) => s.id === d.schedule);
  const wsBrand = resolveBrand(props.workspaceBrand);
  const brand = brandOr(d.brandColor, wsBrand.color);
  const pageBrand = d.brandOverride ? resolveBrand(props.workspaceBrand, { brand_color: d.brandColor, logo_url: d.logoUrl }) : wsBrand;
  const idFor = (k: string) => `${baseId}-${k}`;

  const tabLabel: Record<Tab, string> = {
    general: t('editor.tabGeneral'),
    availability: t('editor.tabAvailability'),
    questions: t('editor.tabQuestions'),
    advanced: t('editor.tabAdvanced'),
    share: t('editor.tabShare'),
  };

  const status =
    state === 'saving'
      ? t('common.saving')
      : state === 'saved'
        ? t('editor.saved')
        : state === 'error' && error
          ? error.message
          : dirty
            ? t('editor.unsaved')
            : null;

  return (
    <div className="ui-page cal-editor-page">
      <PageHeader
        back={{ href: '/app/calendar/event-types', label: t('eventTypes.title') }}
        title={
          <span className="cal-title-row">
            <span className="cal-swatch cal-swatch-lg" style={{ background: baseline.color }} aria-hidden="true" />
            {baseline.title}
            {!baseline.active && <span className="badge">{t('eventTypes.inactive')}</span>}
            {baseline.active && baseline.hidden && <span className="badge badge-outline">{t('secret.badge')}</span>}
          </span>
        }
        description={
          <span className="cal-head-meta">
            <span className="cal-num">{t('editor.minutes', { n: baseline.durationMin })}</span>
            {baseline.locations.length > 0 && (
              <span>{baseline.locations.map((o) => (o.kind === 'in_person' || o.kind === 'link' ? o.value : t(`location.kind.${o.kind}`))).join(' · ')}</span>
            )}
            <a href={publicUrl} target="_blank" rel="noreferrer" className="cal-head-url data">
              {publicUrl.replace(/^https?:\/\//, '')}
            </a>
          </span>
        }
        actions={
          <>
            <CalCopyButton text={publicUrl} />
            <a className="btn btn-sm" href={publicUrl} target="_blank" rel="noreferrer">
              <CalIcon name="external" />
              {t('list.open')}
            </a>
            <CalDuplicateButton
              eventTypeId={et.id}
              title={baseline.title}
              disabledReason={dirty ? t('list.duplicateUnsaved') : null}
            />
            <CalDeleteButton
              url={`/api/calendar/event-types/${et.id}`}
              confirmText={t('list.deleteConfirm', { title: baseline.title })}
              redirectTo="/app/calendar/event-types"
            />
          </>
        }
      />

      <div className="ui-tabs" role="tablist" aria-label={t('editor.sections')}>
        {TABS.map((k) => (
          <button
            key={k}
            ref={(el) => {
              tabRefs.current[k] = el;
            }}
            type="button"
            role="tab"
            id={idFor(`tab-${k}`)}
            aria-selected={tab === k}
            aria-controls={idFor(`panel-${k}`)}
            tabIndex={tab === k ? 0 : -1}
            className="ui-tab"
            onClick={() => selectTab(k)}
            onKeyDown={(e) => onTabKey(e, k)}
          >
            {tabLabel[k]}
            {k === 'questions' && d.fields.length > 0 && <span className="ui-tab-count">{d.fields.length}</span>}
            {error?.tab === k && state === 'error' && <span className="cal-tab-alert" aria-label={t('editor.hasError')} />}
          </button>
        ))}
      </div>

      <form
        className="ui-section cal-editor"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="ui-section-body">
          {/* ---------- General ---------- */}
          <Panel id={idFor('panel-general')} labelledBy={idFor('tab-general')} hidden={tab !== 'general'}>
            <div className="ui-field">
              <label className="label" htmlFor={idFor('title')}>
                {t('form.title')}
              </label>
              <input
                id={idFor('title')}
                className="input"
                value={d.title}
                maxLength={200}
                aria-invalid={state === 'error' && error?.tab === 'general' && !d.title.trim() ? true : undefined}
                onChange={(e) => set('title', e.target.value)}
              />
            </div>
            <div className="ui-fields-2">
              <div className="ui-field">
                <label className="label" htmlFor={idFor('duration')}>
                  {t('quick.duration')}
                </label>
                <div className="ui-input-group">
                  <input
                    id={idFor('duration')}
                    className="input cal-num"
                    type="number"
                    min={1}
                    max={720}
                    value={Number.isFinite(d.durationMin) ? d.durationMin : ''}
                    onChange={(e) => set('durationMin', e.target.value === '' ? NaN : Number(e.target.value))}
                  />
                  <span className="ui-addon cal-unit">min</span>
                </div>
              </div>
            </div>
            {!oneOff && (
              <DurationOptionsField
                idPrefix={idFor('durations')}
                main={d.durationMin}
                value={d.durationOptions}
                onChange={(next) => set('durationOptions', next)}
                seated={Number(d.seats || 0) > 0}
              />
            )}
            <LocationsEditor value={d.locations} onChange={(next) => set('locations', next)} idPrefix={idFor('loc')} />
            <div className="ui-field">
              <label className="label" htmlFor={idFor('description')}>
                {t('form.description')} <span className="ui-optional">{t('editor.optional')}</span>
              </label>
              <textarea
                id={idFor('description')}
                className="textarea"
                rows={3}
                value={d.description}
                placeholder={t('editor.descriptionPlaceholder')}
                onChange={(e) => set('description', e.target.value)}
              />
            </div>
            <div className="ui-field">
              <label className="label" htmlFor={idFor('color')}>
                {t('editor.eventColor')}
              </label>
              <div className="cal-color">
                <input id={idFor('color')} type="color" className="cal-color-input" value={d.color} onChange={(e) => set('color', e.target.value)} />
                <span className="data">{d.color.toUpperCase()}</span>
              </div>
              <p className="ui-help">{t('editor.eventColorHelp')}</p>
            </div>
            <label className="ui-switch">
              <input type="checkbox" role="switch" checked={d.active} onChange={(e) => set('active', e.target.checked)} />
              <span>
                {t('editor.acceptsBookings')}
                <span className="cal-switch-help">{d.active ? t('editor.acceptsOn') : t('editor.acceptsOff')}</span>
              </span>
            </label>
          </Panel>

          {/* ---------- Disponibilidad ---------- */}
          <Panel id={idFor('panel-availability')} labelledBy={idFor('tab-availability')} hidden={tab !== 'availability'}>
            {oneOff ? (
              <OneOffTimesEditor
                idPrefix={idFor('oneoff')}
                value={d.oneOffTimes}
                onChange={(next) => set('oneOffTimes', next)}
                used={et.used}
              />
            ) : (
              <>
            <div className="ui-field">
              <label className="label" htmlFor={idFor('schedule')}>
                {t('schedules.pick')}
              </label>
              <select id={idFor('schedule')} className="select cal-select-wide" value={d.schedule} onChange={(e) => set('schedule', e.target.value)}>
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {scheduleDisplayName(s.name, t('schedules.defaultName'))} · {formatTimezone(s.timezone, locale)}
                  </option>
                ))}
                <option value={CUSTOM}>{t('schedules.custom')}</option>
              </select>
              <p className="ui-help">
                {selectedSchedule ? t('editor.scheduleHelp') : t('schedules.customHint')}{' '}
                <Link href="/app/calendar/availability" className="cal-inline-link">
                  {t('schedules.manage')}
                </Link>
              </p>
            </div>
            {selectedSchedule ? (
              selectedSchedule.summary.length === 0 ? (
                <p className="cal-muted">{t('schedules.unavailable')}</p>
              ) : (
                <dl className="cal-hours-summary">
                  {selectedSchedule.summary.map((line) => (
                    <div key={line.day}>
                      <dt>{line.day}</dt>
                      <dd className="data">{line.ranges}</dd>
                    </div>
                  ))}
                </dl>
              )
            ) : (
              <WeeklyHours rules={d.customRules} onChange={(next) => set('customRules', next)} />
            )}

            <SubSection title={t('editor.startTimes')} description={t('editor.startTimesLead')}>
              <div className="ui-field">
                <label className="label" htmlFor={idFor('interval')}>
                  {t('editor.interval')}
                </label>
                <select
                  id={idFor('interval')}
                  className="select cal-select-wide"
                  value={d.slotInterval}
                  onChange={(e) => set('slotInterval', e.target.value)}
                >
                  <option value="">{t('editor.intervalSame', { n: Number.isFinite(d.durationMin) ? d.durationMin : 0 })}</option>
                  {INTERVALS.map((n) => (
                    <option key={n} value={String(n)}>
                      {t('editor.intervalEvery', { n })}
                    </option>
                  ))}
                </select>
              </div>
            </SubSection>

            <SubSection title={t('editor.meetingLimits')} description={t('editor.meetingLimitsLead')}>
              <LimitInputs
                idPrefix={idFor('ml')}
                value={d.meetingLimits}
                onChange={(next) => set('meetingLimits', next)}
              />
              {teamMembers && teamMembers.length > 0 && (
                <>
                  <p className="ui-help">{t('editor.hostLimitsLead')}</p>
                  <LimitInputs
                    idPrefix={idFor('hl')}
                    value={d.hostMeetingLimits}
                    onChange={(next) => set('hostMeetingLimits', next)}
                    host
                  />
                </>
              )}
            </SubSection>
              </>
            )}
          </Panel>

          {/* ---------- Preguntas ---------- */}
          <Panel id={idFor('panel-questions')} labelledBy={idFor('tab-questions')} hidden={tab !== 'questions'}>
            <p className="ui-help cal-panel-lead">{t('editor.questionsLead')}</p>
            <ul className="cal-q-list">
              <li className="cal-q-fixed">
                <span>{t('booking.name')}</span>
                <span className="badge badge-outline">{t('editor.always')}</span>
              </li>
              <li className="cal-q-fixed">
                <span>{t('booking.email')}</span>
                <span className="badge badge-outline">{t('editor.always')}</span>
              </li>
              {d.fields.map((f, i) => {
                const update = (patch: Partial<QuestionDef>) =>
                  set('fields', d.fields.map((x, k) => (k === i ? { ...x, ...patch } : x)));
                const withOptions = OPTION_QUESTION_TYPES.has(f.type);
                return (
                  <li key={i} className="cal-q-item">
                    <div className="cal-q-row">
                      <input
                        className="input"
                        value={f.label}
                        aria-label={t('editor.questionN', { n: i + 1 })}
                        placeholder={t('editor.questionPlaceholder')}
                        aria-invalid={state === 'error' && error?.tab === 'questions' && !f.label.trim() ? true : undefined}
                        onChange={(e) => update({ label: e.target.value })}
                      />
                      <select
                        className="select"
                        value={f.type}
                        aria-label={t('editor.answerType')}
                        onChange={(e) => update({ type: e.target.value as QuestionDef['type'] })}
                      >
                        {QUESTION_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {t(`questionType.${type}`)}
                          </option>
                        ))}
                      </select>
                      <label className="ui-check">
                        <input type="checkbox" checked={f.required} onChange={(e) => update({ required: e.target.checked })} />
                        <span>{t('form.fieldRequired')}</span>
                      </label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-sm"
                        aria-label={t('editor.removeQuestion', { n: i + 1 })}
                        title={t('common.remove')}
                        onClick={() => set('fields', d.fields.filter((_, k) => k !== i))}
                      >
                        <CalIcon name="trash" />
                      </button>
                    </div>
                    {withOptions && (
                      <div className="ui-field cal-q-options">
                        <label className="label" htmlFor={idFor(`q-${i}-options`)}>
                          {t('editor.questionOptions')}
                        </label>
                        <textarea
                          id={idFor(`q-${i}-options`)}
                          className="textarea"
                          rows={3}
                          value={f.options.join('\n')}
                          placeholder={t('editor.questionOptionsPlaceholder')}
                          aria-invalid={
                            state === 'error' && error?.tab === 'questions' && cleanOptions(f.options).length === 0 ? true : undefined
                          }
                          onChange={(e) => update({ options: e.target.value.split('\n') })}
                        />
                        <p className="ui-help">{t('editor.questionOptionsHelp')}</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={d.fields.length >= 20}
                onClick={() => set('fields', [...d.fields, { name: '', label: '', type: 'text', required: false, options: [] }])}
              >
                <CalIcon name="plus" />
                {t('form.addField')}
              </button>
            </div>

            <SubSection title={t('editor.guests')} description={t('editor.guestsLead')}>
              <label className="ui-switch">
                <input type="checkbox" role="switch" checked={d.allowGuests} onChange={(e) => set('allowGuests', e.target.checked)} />
                <span>
                  {t('editor.allowGuests')}
                  <span className="cal-switch-help">{t('editor.allowGuestsHelp')}</span>
                </span>
              </label>
              {d.allowGuests && (
                <div className="ui-field">
                  <label className="label" htmlFor={idFor('max-guests')}>
                    {t('editor.maxGuests')}
                  </label>
                  <input
                    id={idFor('max-guests')}
                    className="input cal-num cal-input-short"
                    type="number"
                    min={1}
                    max={MAX_GUESTS}
                    inputMode="numeric"
                    placeholder={String(MAX_GUESTS)}
                    value={d.maxGuests}
                    onChange={(e) => set('maxGuests', e.target.value)}
                  />
                  <p className="ui-help">{t('editor.maxGuestsHelp', { max: MAX_GUESTS })}</p>
                </div>
              )}
            </SubSection>
          </Panel>

          {/* ---------- Avanzado ---------- */}
          <Panel id={idFor('panel-advanced')} labelledBy={idFor('tab-advanced')} hidden={tab !== 'advanced'}>
            <SubSection title={t('editor.limits')} description={t('editor.limitsLead')}>
              <label className="ui-switch">
                <input type="checkbox" role="switch" checked={d.useDefaults} onChange={(e) => set('useDefaults', e.target.checked)} />
                <span>{t('editor.useDefaults')}</span>
              </label>
              {d.useDefaults ? (
                <p className="ui-help">
                  {t('editor.defaultsSummary', {
                    before: defaults.bufferBeforeMin,
                    after: defaults.bufferAfterMin,
                    notice: defaults.minNoticeHours,
                    days: defaults.maxFutureDays,
                  })}{' '}
                  <Link href="/app/calendar/settings" className="cal-inline-link">
                    {t('editor.changeDefaults')}
                  </Link>
                </p>
              ) : (
                <div className="ui-fields-2">
                  {(
                    [
                      ['bufferBeforeMin', t('settings.bufferBefore'), 'min', 0],
                      ['bufferAfterMin', t('settings.bufferAfter'), 'min', 0],
                      ['minNoticeHours', t('settings.minNotice'), 'h', 0],
                      ['maxFutureDays', t('settings.maxDays'), t('editor.daysUnit'), 1],
                    ] as Array<[LimitKey, string, string, number]>
                  ).map(([k, label, unit, min]) => (
                    <div key={k} className="ui-field">
                      <label className="label" htmlFor={idFor(k)}>
                        {label}
                      </label>
                      <div className="ui-input-group">
                        <input
                          id={idFor(k)}
                          className="input cal-num"
                          type="number"
                          min={min}
                          value={d.limits[k]}
                          onChange={(e) => set('limits', { ...d.limits, [k]: Math.max(min, Number(e.target.value) || min) })}
                        />
                        <span className="ui-addon cal-unit">{unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!oneOff && (
                <label className="ui-switch">
                  <input type="checkbox" role="switch" checked={d.singleUse} onChange={(e) => set('singleUse', e.target.checked)} />
                  <span>
                    {t('form.singleUse')}
                    <span className="cal-switch-help">{et.used && d.singleUse ? t('form.singleUseUsed') : t('editor.singleUseHelp')}</span>
                  </span>
                </label>
              )}
              <div className="ui-field">
                <label className="label" htmlFor={idFor('seats')}>
                  {t('editor.seats')} <span className="ui-optional">{t('editor.optional')}</span>
                </label>
                <input
                  id={idFor('seats')}
                  className="input cal-num cal-input-short"
                  type="number"
                  min={0}
                  max={MAX_SEATS_UI}
                  inputMode="numeric"
                  value={d.seats}
                  aria-describedby={idFor('seats-help')}
                  onChange={(e) => set('seats', e.target.value)}
                />
                <p id={idFor('seats-help')} className="ui-help">
                  {t('editor.seatsHelp')}
                </p>
              </div>
            </SubSection>

            <SubSection title={t('editor.afterBooking')} description={t('editor.afterBookingLead')}>
              <label className="ui-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={d.requiresConfirmation}
                  onChange={(e) => set('requiresConfirmation', e.target.checked)}
                />
                <span>
                  {t('editor.requiresConfirmation')}
                  <span className="cal-switch-help">
                    {charging ? t('editor.requiresConfirmationPaid') : t('editor.requiresConfirmationHelp')}
                  </span>
                </span>
              </label>
              <div className="ui-field">
                <label className="label" htmlFor={idFor('redirect')}>
                  {t('editor.redirectUrl')} <span className="ui-optional">{t('editor.optional')}</span>
                </label>
                <input
                  id={idFor('redirect')}
                  className="input data"
                  type="url"
                  inputMode="url"
                  value={d.redirectUrl}
                  placeholder="https://example.com/thanks"
                  aria-invalid={d.redirectUrl.trim() && !isValidRedirectUrl(d.redirectUrl.trim()) ? true : undefined}
                  aria-describedby={idFor('redirect-help')}
                  onChange={(e) => set('redirectUrl', e.target.value)}
                />
                <p id={idFor('redirect-help')} className="ui-help">
                  {t('editor.redirectHelp')}
                </p>
              </div>
              <div className="ui-field">
                <label className="label" htmlFor={idFor('cutoff')}>
                  {t('editor.changeCutoff')} <span className="ui-optional">{t('editor.optional')}</span>
                </label>
                <div className="ui-input-group">
                  <input
                    id={idFor('cutoff')}
                    className="input cal-num"
                    type="number"
                    min={1}
                    max={720}
                    inputMode="numeric"
                    value={d.changeCutoff}
                    aria-describedby={idFor('cutoff-help')}
                    onChange={(e) => set('changeCutoff', e.target.value)}
                  />
                  <span className="ui-addon cal-unit">h</span>
                </div>
                <p id={idFor('cutoff-help')} className="ui-help">
                  {t('editor.changeCutoffHelp')}
                </p>
              </div>
              {d.redirectUrl.trim() && (
                <label className="ui-check">
                  <input
                    type="checkbox"
                    checked={d.redirectPassDetails}
                    onChange={(e) => set('redirectPassDetails', e.target.checked)}
                  />
                  <span>{t('editor.redirectPassDetails')}</span>
                </label>
              )}
            </SubSection>

            {teamMembers && teamMembers.length > 0 && (
              <SubSection title={t('editor.hostsTitle')} description={t('editor.hostsLead')}>
                <fieldset className="cal-scheduling">
                  <legend className="label">{t('editor.schedulingLabel')}</legend>
                  <label className="ui-check">
                    <input
                      type="radio"
                      name={idFor('scheduling')}
                      checked={d.scheduling === 'round_robin'}
                      onChange={() => set('scheduling', 'round_robin')}
                    />
                    <span>
                      {t('editor.schedulingRoundRobin')}
                      <span className="cal-switch-help">{t('form.hostsHelp')}</span>
                    </span>
                  </label>
                  <label className="ui-check">
                    <input
                      type="radio"
                      name={idFor('scheduling')}
                      checked={d.scheduling === 'collective'}
                      onChange={() => set('scheduling', 'collective')}
                    />
                    <span>
                      {t('editor.schedulingCollective')}
                      <span className="cal-switch-help">{t('editor.schedulingCollectiveHelp')}</span>
                    </span>
                  </label>
                </fieldset>
                <div className="cal-hosts">
                  {teamMembers.map((m) => (
                    <label key={m.user_id} className="ui-check">
                      <input
                        type="checkbox"
                        checked={d.hostIds.includes(m.user_id)}
                        onChange={() =>
                          set('hostIds', d.hostIds.includes(m.user_id) ? d.hostIds.filter((x) => x !== m.user_id) : [...d.hostIds, m.user_id])
                        }
                      />
                      <span>
                        {m.name ?? m.email}
                        {m.name && <span className="cal-muted"> {m.email}</span>}
                      </span>
                    </label>
                  ))}
                </div>
                {(props.hostGroups ?? []).length > 0 && (
                  <div className="cal-host-groups" role="group" aria-label={t('editor.hostsFromTeam')}>
                    <span className="cal-muted">{t('editor.hostsFromTeam')}</span>
                    {(props.hostGroups ?? []).map((g) => {
                      const ids = g.memberIds.filter((id) => teamMembers.some((m) => m.user_id === id));
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={ids.length === 0 || ids.every((id) => d.hostIds.includes(id))}
                          onClick={() => set('hostIds', [...d.hostIds, ...ids.filter((id) => !d.hostIds.includes(id))])}
                        >
                          {g.name} ({ids.length})
                        </button>
                      );
                    })}
                  </div>
                )}
              </SubSection>
            )}

            <SubSection title={t('form.branding')} description={t('editor.brandLead')}>
              <div className="cal-brand-current">
                <span className="cal-brand-chip" style={{ background: pageBrand.color }} aria-hidden="true" />
                <span className="cal-brand-current-text">
                  <strong>{pageBrand.name}</strong>
                  <span className="cal-muted">
                    {d.brandOverride ? t('editor.brandOwn') : t('editor.brandWorkspace')}{' '}
                    <Link href="/app/calendar/settings" className="cal-inline-link">
                      {t('editor.brandEdit')}
                    </Link>
                  </span>
                </span>
                <span className="cal-brand-preview" style={{ background: pageBrand.color, color: pageBrand.on }}>
                  {t('booking.confirm')}
                </span>
              </div>
              <label className="ui-switch">
                <input type="checkbox" role="switch" checked={d.brandOverride} onChange={(e) => set('brandOverride', e.target.checked)} />
                <span>
                  {t('editor.brandOverride')}
                  <span className="cal-switch-help">{t('editor.brandOverrideHelp')}</span>
                </span>
              </label>
              {d.brandOverride && (
                <div className="ui-fields-2">
                  <div className="ui-field">
                    <label className="label" htmlFor={idFor('brand')}>
                      {t('form.brandColor')}
                    </label>
                    <div className="cal-color">
                      <input
                        id={idFor('brand')}
                        type="color"
                        className="cal-color-input"
                        value={brand}
                        onChange={(e) => set('brandColor', e.target.value)}
                      />
                      <span className="data">{brand.toUpperCase()}</span>
                    </div>
                  </div>
                  <div className="ui-field">
                    <label className="label" htmlFor={idFor('logo')}>
                      {t('form.logoUrl')} <span className="ui-optional">{t('editor.optional')}</span>
                    </label>
                    <input
                      id={idFor('logo')}
                      className="input data"
                      value={d.logoUrl}
                      placeholder={props.workspaceBrand.logoUrl ?? 'https://…/logo.svg'}
                      onChange={(e) => set('logoUrl', e.target.value)}
                    />
                  </div>
                </div>
              )}
              <div className="ui-field">
                <label className="label" htmlFor={idFor('welcome')}>
                  {t('form.welcomeMessage')} <span className="ui-optional">{t('editor.optional')}</span>
                </label>
                <textarea
                  id={idFor('welcome')}
                  className="textarea"
                  rows={2}
                  value={d.welcomeMessage}
                  placeholder={t('form.welcomeMessagePlaceholder')}
                  onChange={(e) => set('welcomeMessage', e.target.value)}
                />
              </div>
            </SubSection>

            <SubSection title={t('payments.title')} description={t('editor.paymentLead')}>
              <div className="cal-price">
                <div className="ui-field">
                  <label className="label" htmlFor={idFor('price')}>
                    {t('payments.price')}
                  </label>
                  <input
                    id={idFor('price')}
                    className="input data"
                    inputMode="decimal"
                    value={d.amount}
                    aria-describedby={idFor('price-help')}
                    onChange={(e) => set('amount', e.target.value)}
                  />
                </div>
                <div className="ui-field">
                  <label className="label" htmlFor={idFor('currency')}>
                    {t('payments.currency')}
                  </label>
                  <select id={idFor('currency')} className="select" value={d.currency} onChange={(e) => set('currency', e.target.value)}>
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p id={idFor('price-help')} className="ui-help">
                {charging ? `${t('payments.charges', { amount: money(priceCents) })} ${t('payments.hint')}` : t('payments.free')}
              </p>
              {charging && !payments.ready && (
                <p className="cal-callout" role="note">
                  {t(payments.configured ? 'payments.eventWebhookMissing' : 'payments.notConfigured')}{' '}
                  <Link href="/app/calendar/settings?tab=payments" className="cal-inline-link">
                    {t('editor.goToPayments')}
                  </Link>
                </p>
              )}
            </SubSection>

            <SubSection title={t('workflows.title')} description={t('workflows.sub')}>
              {props.canEditWorkflows === false && <p className="ui-help">{t('workflows.adminOnly')}</p>}
              <fieldset className="cal-steps-fieldset" disabled={props.canEditWorkflows === false}>
              {d.steps.length === 0 ? (
                <p className="cal-muted">{t('workflows.empty')}</p>
              ) : (
                <ol className="cal-steps">
                  {d.steps.map((s, i) => {
                    const upd = (p: Partial<StepDraft>) => set('steps', d.steps.map((x, j) => (j === i ? { ...x, ...p } : x)));
                    return (
                      <li key={i} className="cal-step">
                        <div className="cal-step-when">
                          <select
                            className="select"
                            aria-label={t('workflows.channel')}
                            value={s.channel}
                            onChange={(e) => upd({ channel: e.target.value as StepDraft['channel'] })}
                          >
                            {STEP_CHANNELS.map((c) => (
                              <option key={c} value={c}>
                                {t(`workflows.channel_${c}`)}
                              </option>
                            ))}
                          </select>
                          {s.channel !== 'webhook' && (
                            <>
                              <span className="cal-step-word">{t('editor.sendTo')}</span>
                              <select
                                className="select"
                                aria-label={t('workflows.to')}
                                value={s.recipient}
                                onChange={(e) => upd({ recipient: e.target.value as StepDraft['recipient'] })}
                              >
                                <option value="guest">{t('workflows.guest')}</option>
                                <option value="host">{t('workflows.host')}</option>
                              </select>
                            </>
                          )}
                          <input
                            className="input data cal-step-amount"
                            type="number"
                            min={0}
                            aria-label={t('editor.amount')}
                            value={s.amount}
                            onChange={(e) => upd({ amount: Math.max(0, Number(e.target.value) || 0) })}
                          />
                          <select className="select" aria-label={t('editor.unit')} value={s.unit} onChange={(e) => upd({ unit: e.target.value as Unit })}>
                            <option value="minutes">{t('workflows.minutes')}</option>
                            <option value="hours">{t('workflows.hours')}</option>
                            <option value="days">{t('workflows.days')}</option>
                          </select>
                          <select
                            className="select"
                            aria-label={t('editor.when')}
                            value={s.when}
                            onChange={(e) => upd({ when: e.target.value as StepDraft['when'] })}
                          >
                            {STEP_WHEN.map((w) => (
                              <option key={w} value={w}>
                                {t(`workflows.when_${w}`)}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon btn-sm"
                            aria-label={t('editor.removeReminder', { n: i + 1 })}
                            title={t('common.remove')}
                            onClick={() => set('steps', d.steps.filter((_, j) => j !== i))}
                          >
                            <CalIcon name="trash" />
                          </button>
                        </div>
                        {s.channel === 'webhook' ? (
                          <div className="ui-field">
                            <label className="label" htmlFor={idFor(`target-${i}`)}>
                              {t('workflows.webhookUrl')}
                            </label>
                            <input
                              id={idFor(`target-${i}`)}
                              className="input data"
                              type="url"
                              placeholder="https://"
                              value={s.target}
                              maxLength={2000}
                              onChange={(e) => upd({ target: e.target.value })}
                            />
                            <p className="ui-help">{t('workflows.webhookHelp')}</p>
                            {s.secret ? (
                              <div className="cal-share-url">
                                <span className="data">{s.secret}</span>
                                <CalCopyButton text={s.secret} label={t('workflows.copySecret')} />
                              </div>
                            ) : (
                              <p className="ui-help">{t('workflows.secretOnSave')}</p>
                            )}
                          </div>
                        ) : (
                          <>
                            {s.channel === 'email' && (
                              <div className="ui-field">
                                <label className="label" htmlFor={idFor(`subj-${i}`)}>
                                  {t('workflows.subject')}
                                </label>
                                <input id={idFor(`subj-${i}`)} className="input" value={s.subject} maxLength={200} onChange={(e) => upd({ subject: e.target.value })} />
                              </div>
                            )}
                            <div className="ui-field">
                              <label className="label" htmlFor={idFor(`body-${i}`)}>
                                {s.channel === 'sms' ? t('workflows.smsText') : t('workflows.body')}
                              </label>
                              <textarea
                                id={idFor(`body-${i}`)}
                                className="textarea"
                                rows={s.channel === 'sms' ? 3 : 4}
                                value={s.body}
                                maxLength={s.channel === 'sms' ? SMS_MAX : 5000}
                                onChange={(e) => upd({ body: e.target.value })}
                              />
                              {s.channel === 'sms' && (
                                <p className="ui-help">
                                  <span className="data">
                                    {s.body.length}/{SMS_MAX}
                                  </span>{' '}
                                  {s.recipient === 'guest' ? t('workflows.smsGuestHelp') : t('workflows.smsHostHelp')}{' '}
                                  {!props.smsConfigured && (
                                    <Link href="/app/calendar/settings?tab=connections" className="cal-inline-link">
                                      {t('workflows.smsSetup')}
                                    </Link>
                                  )}
                                </p>
                              )}
                            </div>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
              <div className="cal-row-gap">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={d.steps.length >= 10}
                  onClick={() =>
                    set('steps', [
                      ...d.steps,
                      {
                        channel: 'email',
                        recipient: 'guest',
                        amount: 1,
                        unit: 'hours',
                        when: 'before',
                        target: '',
                        secret: '',
                        // Las plantillas llevan {{…}}: se leen crudas para que el formateo de mensajes no las toque.
                        subject: String(t.raw('workflows.defaultSubject')),
                        body: String(t.raw('workflows.defaultBody')),
                      },
                    ])
                  }
                >
                  <CalIcon name="plus" />
                  {t('workflows.add')}
                </button>
              </div>
              </fieldset>
              <p className="ui-help">
                {t('editor.variables')} <span className="data">{VARIABLES.join(' ')}</span>
              </p>
              <p className="ui-help">{t('workflows.cronNote')}</p>
            </SubSection>
          </Panel>

          {/* ---------- Compartir ---------- */}
          <Panel id={idFor('panel-share')} labelledBy={idFor('tab-share')} hidden={tab !== 'share'}>
            <div className="ui-field">
              <label className="label" htmlFor={idFor('slug')}>
                {t('editor.link')}
              </label>
              <div className="ui-input-group">
                <span className="ui-addon">/{handle}/</span>
                <input
                  id={idFor('slug')}
                  className="input data"
                  value={d.slug}
                  aria-invalid={!/^[a-z0-9-]+$/.test(d.slug) || undefined}
                  aria-describedby={idFor('slug-help')}
                  onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                />
              </div>
              <p id={idFor('slug-help')} className="ui-help">
                {d.slug !== baseline.slug ? t('editor.slugWarning') : t('editor.slugHelp')}
                {d.slug !== slugify(d.title) && slugify(d.title) && (
                  <>
                    {' '}
                    <button type="button" className="cal-inline-link" onClick={() => set('slug', slugify(d.title))}>
                      {t('editor.useTitleSlug', { slug: slugify(d.title) })}
                    </button>
                  </>
                )}
              </p>
            </div>
            <div className="cal-share-url">
              <span className="data">{publicUrl}</span>
              <CalCopyButton text={publicUrl} />
            </div>
            {!oneOff && !d.singleUse && (
              <label className="ui-switch">
                <input type="checkbox" role="switch" checked={d.hidden} onChange={(e) => set('hidden', e.target.checked)} />
                <span>
                  {t('secret.label')}
                  <span className="cal-switch-help">{t('secret.help', { handle })}</span>
                </span>
              </label>
            )}
            <EmbedSnippet publicUrl={publicUrl} origin={origin} />
          </Panel>
        </div>

        <div className="ui-section-foot cal-savebar">
          <p className="ui-section-note" role="status" aria-live="polite" data-tone={state === 'saved' ? 'ok' : state === 'error' ? 'error' : undefined}>
            {status}
          </p>
          <button type="submit" className="btn btn-primary" aria-busy={state === 'saving' || undefined} disabled={!dirty && state !== 'error'}>
            {t('editor.save')}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Tope de lugares por horario (igual que MAX_SEATS del schema). */
const MAX_SEATS_UI = 500;

/**
 * Ubicaciones que el invitado puede elegir: tipo y, según el tipo, link,
 * dirección o teléfono. Zoom, Teams y "el invitado llama" pueden ir sin valor:
 * se usa el link o teléfono fijo de cada anfitrión (Cal → Configuración).
 */
function LocationsEditor({
  value,
  onChange,
  idPrefix,
}: {
  value: LocationOption[];
  onChange: (next: LocationOption[]) => void;
  idPrefix: string;
}) {
  const t = useTranslations('calendar');
  const upd = (i: number, patch: Partial<LocationOption>) => onChange(value.map((o, k) => (k === i ? { ...o, ...patch } : o)));
  const placeholder = (kind: LocationKind) =>
    kind === 'in_person'
      ? t('location.addressPlaceholder')
      : kind === 'phone_invitee'
        ? t('location.phonePlaceholder')
        : kind === 'zoom' || kind === 'teams'
          ? t('location.hostLinkPlaceholder')
          : 'https://';
  const needsValue = (kind: LocationKind) => kind !== 'google_meet' && kind !== 'phone_host';
  return (
    <fieldset className="cal-locations">
      <legend className="label">{t('location.title')}</legend>
      <p className="ui-help">{t('location.lead')}</p>
      {value.map((o, i) => {
        const problem = needsValue(o.kind) && o.value.trim() ? locationProblem({ kind: o.kind, value: o.value.trim() }) : null;
        return (
          <div key={i} className="cal-location-row">
            <select
              className="select"
              aria-label={t('location.kindLabel')}
              value={o.kind}
              onChange={(e) => upd(i, { kind: e.target.value as LocationKind, value: '' })}
            >
              {LOCATION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`location.kind.${k}`)}
                </option>
              ))}
            </select>
            {needsValue(o.kind) ? (
              <input
                id={`${idPrefix}-${i}`}
                className={`input${o.kind === 'in_person' ? '' : ' data'}`}
                aria-label={t('location.valueLabel')}
                value={o.value}
                placeholder={placeholder(o.kind)}
                aria-invalid={problem ? true : undefined}
                onChange={(e) => upd(i, { value: e.target.value })}
              />
            ) : (
              <span className="cal-muted cal-location-note">
                {o.kind === 'google_meet' ? t('location.meetNote') : t('location.hostCallsNote')}
              </span>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              aria-label={t('location.remove')}
              title={t('common.remove')}
              onClick={() => onChange(value.filter((_, k) => k !== i))}
            >
              <CalIcon name="trash" />
            </button>
          </div>
        );
      })}
      {value.length < MAX_LOCATIONS && (
        <button
          type="button"
          className="btn btn-ghost btn-sm cal-location-add"
          onClick={() => onChange([...value, { kind: value.length === 0 ? 'zoom' : 'in_person', value: '' }])}
        >
          <CalIcon name="plus" />
          {t('location.add')}
        </button>
      )}
    </fieldset>
  );
}

function Panel({ id, labelledBy, hidden, children }: { id: string; labelledBy: string; hidden: boolean; children: ReactNode }) {
  return (
    <div id={id} role="tabpanel" aria-labelledby={labelledBy} hidden={hidden} className="cal-panel" tabIndex={0}>
      {children}
    </div>
  );
}

/**
 * Horarios de una reunión única: una fila por inicio (fecha y hora en la zona
 * del navegador). Quedan apartados en tu agenda hasta que alguien reserve uno.
 */
function OneOffTimesEditor({
  idPrefix,
  value,
  onChange,
  used,
}: {
  idPrefix: string;
  value: string[];
  onChange: (next: string[]) => void;
  used: boolean;
}) {
  const t = useTranslations('calendar');
  const tz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return 'UTC';
    }
  }, []);
  return (
    <SubSection title={t('oneOff.timesTitle')} description={t('oneOff.timesLead', { timezone: tz })}>
      {used && <p className="ui-help">{t('oneOff.usedNote')}</p>}
      <ul className="cal-oneoff-list">
        {value.map((v, i) => (
          <li key={i} className="cal-oneoff-row">
            <input
              id={`${idPrefix}-${i}`}
              className="input data"
              type="datetime-local"
              value={v}
              aria-label={t('oneOff.timeN', { n: i + 1 })}
              onChange={(e) => onChange(value.map((x, k) => (k === i ? e.target.value : x)))}
            />
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              aria-label={t('oneOff.removeTime', { n: i + 1 })}
              title={t('common.remove')}
              onClick={() => onChange(value.filter((_, k) => k !== i))}
            >
              <CalIcon name="trash" />
            </button>
          </li>
        ))}
      </ul>
      <div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={value.length >= MAX_ONE_OFF_TIMES}
          onClick={() => onChange([...value, nextOneOffDefault(value)])}
        >
          <CalIcon name="plus" />
          {t('oneOff.addTime')}
        </button>
      </div>
    </SubSection>
  );
}

/** Tres campos (día, semana, mes) de topes de reuniones; vacío = sin tope. */
function LimitInputs({
  idPrefix,
  value,
  onChange,
  host = false,
}: {
  idPrefix: string;
  value: MeetingLimitsDraft;
  onChange: (next: MeetingLimitsDraft) => void;
  host?: boolean;
}) {
  const t = useTranslations('calendar');
  return (
    <div className="cal-limits">
      {PERIODS.map((p) => (
        <div key={p} className="ui-field">
          <label className="label" htmlFor={`${idPrefix}-${p}`}>
            {t(host ? `editor.hostLimit_${p}` : `editor.limit_${p}`)}
          </label>
          <input
            id={`${idPrefix}-${p}`}
            className="input cal-num"
            type="number"
            min={1}
            max={1000}
            inputMode="numeric"
            placeholder={t('editor.noLimit')}
            value={value[p]}
            onChange={(e) => onChange({ ...value, [p]: e.target.value })}
          />
        </div>
      ))}
    </div>
  );
}

function SubSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="cal-sub" aria-labelledby={id}>
      <div className="cal-sub-head">
        <h3 className="cal-sub-title" id={id}>
          {title}
        </h3>
        {description && <p className="ui-help">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function EmbedSnippet({ publicUrl, origin }: { publicUrl: string; origin: string }) {
  const t = useTranslations('calendar');
  const [mode, setMode] = useState<'inline' | 'popup'>('inline');
  const snippet =
    mode === 'inline'
      ? `<script src="${origin}/api/calendar/embed.js" data-url="${publicUrl}" async></script>`
      : `<script src="${origin}/api/calendar/embed.js" data-url="${publicUrl}" data-mode="popup" data-label="${t('embed.popupLabel')}" async></script>`;
  return (
    <section className="cal-sub" aria-label={t('embed.title')}>
      <div className="cal-sub-head cal-sub-head-row">
        <h3 className="cal-sub-title">{t('embed.title')}</h3>
        <div className="btn-group" role="group" aria-label={t('embed.title')}>
          {(['inline', 'popup'] as const).map((m) => (
            <button key={m} type="button" className="btn btn-sm" aria-pressed={mode === m} onClick={() => setMode(m)}>
              {t(`embed.${m}`)}
            </button>
          ))}
        </div>
      </div>
      <p className="ui-help">{t(`embed.${mode}Desc`)}</p>
      <div className="cal-code">
        <pre className="data">{snippet}</pre>
        <CalCopyButton text={snippet} label={t('editor.copyCode')} className="btn btn-sm btn-ghost" />
      </div>
    </section>
  );
}

/**
 * Otras duraciones que puede elegir el invitado (como "Duration options" de
 * Calendly): casillas con las duraciones comunes más las que ya tenga el
 * evento. La principal (el campo de arriba) no se ofrece como extra.
 */
function DurationOptionsField({
  idPrefix,
  main,
  value,
  onChange,
  seated,
}: {
  idPrefix: string;
  main: number;
  value: number[];
  onChange: (next: number[]) => void;
  seated: boolean;
}) {
  const t = useTranslations('calendar');
  const mainMin = Number.isFinite(main) ? Math.round(main) : 0;
  const choices = [...new Set([...DURATION_CHOICES, ...value])].filter((n) => n !== mainMin).sort((a, b) => a - b);
  const chosen = value.filter((n) => n !== mainMin);
  const full = chosen.length >= MAX_DURATION_OPTIONS - 1;
  return (
    <fieldset className="cal-scheduling cal-dur-options" disabled={seated} aria-describedby={`${idPrefix}-help`}>
      <legend className="label">
        {t('editor.durationOptions')} <span className="ui-optional">{t('editor.optional')}</span>
      </legend>
      <div className="cal-dur-choices">
        {choices.map((n) => {
          const on = chosen.includes(n);
          return (
            <label key={n} className="ui-check">
              <input
                type="checkbox"
                checked={on}
                disabled={!on && full}
                onChange={(e) => onChange(e.target.checked ? [...chosen, n].sort((a, b) => a - b) : chosen.filter((x) => x !== n))}
              />
              <span className="data">{t('editor.minutes', { n })}</span>
            </label>
          );
        })}
      </div>
      <p className="ui-help" id={`${idPrefix}-help`}>
        {seated
          ? t('editor.durationOptionsSeats')
          : chosen.length > 0
            ? t('editor.durationOptionsOn', { n: mainMin })
            : t('editor.durationOptionsHelp')}
      </p>
    </fieldset>
  );
}
