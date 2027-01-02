// Generado por scripts/consolidate-routes.mjs: no editar a mano.
// Agrupa rutas dinámicas en un solo catch-all para no pasar el límite de
// rutas de Vercel. Los handlers viven en lib/routes/ (ver docs/routes-budget.md).
import { createDispatcher } from '@/lib/routes/dispatch';
import * as m0 from '@/lib/routes/v1/boards/[id]/route';
import * as m1 from '@/lib/routes/v1/boards/[id]/elements/route';
import * as m2 from '@/lib/routes/v1/calendar/bookings/[id]/route';
import * as m3 from '@/lib/routes/v1/calendar/bookings/[id]/cancel/route';
import * as m4 from '@/lib/routes/v1/calendar/bookings/[id]/no-show/route';
import * as m5 from '@/lib/routes/v1/calendar/bookings/[id]/reschedule/route';
import * as m6 from '@/lib/routes/v1/chat/conversations/[id]/route';
import * as m7 from '@/lib/routes/v1/chat/conversations/[id]/assign/route';
import * as m8 from '@/lib/routes/v1/chat/conversations/[id]/messages/route';
import * as m9 from '@/lib/routes/v1/chat/conversations/[id]/reopen/route';
import * as m10 from '@/lib/routes/v1/chat/conversations/[id]/resolve/route';
import * as m11 from '@/lib/routes/v1/crm/companies/[id]/route';
import * as m12 from '@/lib/routes/v1/crm/contacts/[id]/route';
import * as m13 from '@/lib/routes/v1/crm/deals/[id]/route';
import * as m14 from '@/lib/routes/v1/crm/deals/[id]/line-items/route';
import * as m15 from '@/lib/routes/v1/crm/deals/[id]/line-items/[itemId]/route';
import * as m16 from '@/lib/routes/v1/crm/deals/[id]/move/route';
import * as m17 from '@/lib/routes/v1/crm/email-templates/[id]/route';
import * as m18 from '@/lib/routes/v1/crm/forms/[id]/submissions/route';
import * as m19 from '@/lib/routes/v1/crm/leads/[id]/route';
import * as m20 from '@/lib/routes/v1/crm/lists/[id]/route';
import * as m21 from '@/lib/routes/v1/crm/lists/[id]/members/route';
import * as m22 from '@/lib/routes/v1/crm/objects/[slug]/records/route';
import * as m23 from '@/lib/routes/v1/crm/objects/[slug]/records/[id]/route';
import * as m24 from '@/lib/routes/v1/crm/products/[id]/route';
import * as m25 from '@/lib/routes/v1/crm/quotes/[id]/route';
import * as m26 from '@/lib/routes/v1/crm/sequences/[id]/enroll/route';
import * as m27 from '@/lib/routes/v1/crm/sequences/[id]/unenroll/route';
import * as m28 from '@/lib/routes/v1/crm/tags/[id]/route';
import * as m29 from '@/lib/routes/v1/crm/tags/[id]/records/route';
import * as m30 from '@/lib/routes/v1/crm/tasks/[id]/route';
import * as m31 from '@/lib/routes/v1/crm/tickets/[id]/route';
import * as m32 from '@/lib/routes/v1/crm/timeline-events/[id]/route';
import * as m33 from '@/lib/routes/v1/docs/databases/[pageId]/[blockId]/route';
import * as m34 from '@/lib/routes/v1/docs/databases/[pageId]/[blockId]/rows/route';
import * as m35 from '@/lib/routes/v1/docs/databases/[pageId]/[blockId]/rows/[rowId]/route';
import * as m36 from '@/lib/routes/v1/docs/pages/[id]/route';
import * as m37 from '@/lib/routes/v1/docs/pages/[id]/blocks/route';
import * as m38 from '@/lib/routes/v1/docs/pages/[id]/comments/route';
import * as m39 from '@/lib/routes/v1/flows/runs/[id]/route';
import * as m40 from '@/lib/routes/v1/groups/chats/[id]/route';
import * as m41 from '@/lib/routes/v1/groups/chats/[id]/members/route';
import * as m42 from '@/lib/routes/v1/groups/chats/[id]/messages/route';
import * as m43 from '@/lib/routes/v1/groups/messages/[id]/route';
import * as m44 from '@/lib/routes/v1/groups/messages/[id]/actions/route';
import * as m45 from '@/lib/routes/v1/groups/messages/[id]/media/route';
import * as m46 from '@/lib/routes/v1/groups/tasks/[id]/route';
import * as m47 from '@/lib/routes/v1/groups/tickets/[id]/route';
import * as m48 from '@/lib/routes/v1/inbox/messages/[id]/route';
import * as m49 from '@/lib/routes/v1/inbox/messages/[id]/actions/route';
import * as m50 from '@/lib/routes/v1/inbox/messages/[id]/media/route';
import * as m51 from '@/lib/routes/v1/inbox/threads/[id]/route';
import * as m52 from '@/lib/routes/v1/inbox/threads/[id]/actions/route';
import * as m53 from '@/lib/routes/v1/inbox/threads/[id]/messages/route';
import * as m54 from '@/lib/routes/v1/inbox/threads/[id]/presence/route';
import * as m55 from '@/lib/routes/v1/inbox/webhooks/[id]/route';
import * as m56 from '@/lib/routes/v1/inbox/webhooks/[id]/test/route';
import * as m57 from '@/lib/routes/v1/links/[id]/route';
import * as m58 from '@/lib/routes/v1/links/[id]/stats/route';
import * as m59 from '@/lib/routes/v1/notes/[id]/route';
import * as m60 from '@/lib/routes/v1/robots/[id]/bulk/route';
import * as m61 from '@/lib/routes/v1/robots/batches/[id]/route';
import * as m62 from '@/lib/routes/v1/robots/runs/[id]/route';
import * as m63 from '@/lib/routes/v1/track/agent-sessions/[id]/route';
import * as m64 from '@/lib/routes/v1/track/agent-sessions/[id]/activities/route';
import * as m65 from '@/lib/routes/v1/track/issues/[id]/route';
import * as m66 from '@/lib/routes/v1/track/issues/[id]/comments/route';
import * as m67 from '@/lib/routes/v1/track/projects/[id]/route';
import * as m68 from '@/lib/routes/v1/track/projects/[id]/cycles/route';
import * as m69 from '@/lib/routes/v1/track/projects/[id]/statuses/route';
import * as m70 from '@/lib/routes/v1/track/teams/[id]/route';
import * as m71 from '@/lib/routes/v1/track/teams/[id]/cycles/route';
import * as m72 from '@/lib/routes/v1/track/teams/[id]/statuses/route';
import * as m73 from '@/lib/routes/v1/voice/sessions/[id]/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const d = createDispatcher('zsPath', [
  { pattern: 'boards/[id]', mod: m0 }, // lib/routes/v1/boards/[id]
  { pattern: 'boards/[id]/elements', mod: m1 }, // lib/routes/v1/boards/[id]/elements
  { pattern: 'calendar/bookings/[id]', mod: m2 }, // lib/routes/v1/calendar/bookings/[id]
  { pattern: 'calendar/bookings/[id]/cancel', mod: m3 }, // lib/routes/v1/calendar/bookings/[id]/cancel
  { pattern: 'calendar/bookings/[id]/no-show', mod: m4 }, // lib/routes/v1/calendar/bookings/[id]/no-show
  { pattern: 'calendar/bookings/[id]/reschedule', mod: m5 }, // lib/routes/v1/calendar/bookings/[id]/reschedule
  { pattern: 'chat/conversations/[id]', mod: m6 }, // lib/routes/v1/chat/conversations/[id]
  { pattern: 'chat/conversations/[id]/assign', mod: m7 }, // lib/routes/v1/chat/conversations/[id]/assign
  { pattern: 'chat/conversations/[id]/messages', mod: m8 }, // lib/routes/v1/chat/conversations/[id]/messages
  { pattern: 'chat/conversations/[id]/reopen', mod: m9 }, // lib/routes/v1/chat/conversations/[id]/reopen
  { pattern: 'chat/conversations/[id]/resolve', mod: m10 }, // lib/routes/v1/chat/conversations/[id]/resolve
  { pattern: 'crm/companies/[id]', mod: m11 }, // lib/routes/v1/crm/companies/[id]
  { pattern: 'crm/contacts/[id]', mod: m12 }, // lib/routes/v1/crm/contacts/[id]
  { pattern: 'crm/deals/[id]', mod: m13 }, // lib/routes/v1/crm/deals/[id]
  { pattern: 'crm/deals/[id]/line-items', mod: m14 }, // lib/routes/v1/crm/deals/[id]/line-items
  { pattern: 'crm/deals/[id]/line-items/[itemId]', mod: m15 }, // lib/routes/v1/crm/deals/[id]/line-items/[itemId]
  { pattern: 'crm/deals/[id]/move', mod: m16 }, // lib/routes/v1/crm/deals/[id]/move
  { pattern: 'crm/email-templates/[id]', mod: m17 }, // lib/routes/v1/crm/email-templates/[id]
  { pattern: 'crm/forms/[id]/submissions', mod: m18 }, // lib/routes/v1/crm/forms/[id]/submissions
  { pattern: 'crm/leads/[id]', mod: m19 }, // lib/routes/v1/crm/leads/[id]
  { pattern: 'crm/lists/[id]', mod: m20 }, // lib/routes/v1/crm/lists/[id]
  { pattern: 'crm/lists/[id]/members', mod: m21 }, // lib/routes/v1/crm/lists/[id]/members
  { pattern: 'crm/objects/[slug]/records', mod: m22 }, // lib/routes/v1/crm/objects/[slug]/records
  { pattern: 'crm/objects/[slug]/records/[id]', mod: m23 }, // lib/routes/v1/crm/objects/[slug]/records/[id]
  { pattern: 'crm/products/[id]', mod: m24 }, // lib/routes/v1/crm/products/[id]
  { pattern: 'crm/quotes/[id]', mod: m25 }, // lib/routes/v1/crm/quotes/[id]
  { pattern: 'crm/sequences/[id]/enroll', mod: m26 }, // lib/routes/v1/crm/sequences/[id]/enroll
  { pattern: 'crm/sequences/[id]/unenroll', mod: m27 }, // lib/routes/v1/crm/sequences/[id]/unenroll
  { pattern: 'crm/tags/[id]', mod: m28 }, // lib/routes/v1/crm/tags/[id]
  { pattern: 'crm/tags/[id]/records', mod: m29 }, // lib/routes/v1/crm/tags/[id]/records
  { pattern: 'crm/tasks/[id]', mod: m30 }, // lib/routes/v1/crm/tasks/[id]
  { pattern: 'crm/tickets/[id]', mod: m31 }, // lib/routes/v1/crm/tickets/[id]
  { pattern: 'crm/timeline-events/[id]', mod: m32 }, // lib/routes/v1/crm/timeline-events/[id]
  { pattern: 'docs/databases/[pageId]/[blockId]', mod: m33 }, // lib/routes/v1/docs/databases/[pageId]/[blockId]
  { pattern: 'docs/databases/[pageId]/[blockId]/rows', mod: m34 }, // lib/routes/v1/docs/databases/[pageId]/[blockId]/rows
  { pattern: 'docs/databases/[pageId]/[blockId]/rows/[rowId]', mod: m35 }, // lib/routes/v1/docs/databases/[pageId]/[blockId]/rows/[rowId]
  { pattern: 'docs/pages/[id]', mod: m36 }, // lib/routes/v1/docs/pages/[id]
  { pattern: 'docs/pages/[id]/blocks', mod: m37 }, // lib/routes/v1/docs/pages/[id]/blocks
  { pattern: 'docs/pages/[id]/comments', mod: m38 }, // lib/routes/v1/docs/pages/[id]/comments
  { pattern: 'flows/runs/[id]', mod: m39 }, // lib/routes/v1/flows/runs/[id]
  { pattern: 'groups/chats/[id]', mod: m40 }, // lib/routes/v1/groups/chats/[id]
  { pattern: 'groups/chats/[id]/members', mod: m41 }, // lib/routes/v1/groups/chats/[id]/members
  { pattern: 'groups/chats/[id]/messages', mod: m42 }, // lib/routes/v1/groups/chats/[id]/messages
  { pattern: 'groups/messages/[id]', mod: m43 }, // lib/routes/v1/groups/messages/[id]
  { pattern: 'groups/messages/[id]/actions', mod: m44 }, // lib/routes/v1/groups/messages/[id]/actions
  { pattern: 'groups/messages/[id]/media', mod: m45 }, // lib/routes/v1/groups/messages/[id]/media
  { pattern: 'groups/tasks/[id]', mod: m46 }, // lib/routes/v1/groups/tasks/[id]
  { pattern: 'groups/tickets/[id]', mod: m47 }, // lib/routes/v1/groups/tickets/[id]
  { pattern: 'inbox/messages/[id]', mod: m48 }, // lib/routes/v1/inbox/messages/[id]
  { pattern: 'inbox/messages/[id]/actions', mod: m49 }, // lib/routes/v1/inbox/messages/[id]/actions
  { pattern: 'inbox/messages/[id]/media', mod: m50 }, // lib/routes/v1/inbox/messages/[id]/media
  { pattern: 'inbox/threads/[id]', mod: m51 }, // lib/routes/v1/inbox/threads/[id]
  { pattern: 'inbox/threads/[id]/actions', mod: m52 }, // lib/routes/v1/inbox/threads/[id]/actions
  { pattern: 'inbox/threads/[id]/messages', mod: m53 }, // lib/routes/v1/inbox/threads/[id]/messages
  { pattern: 'inbox/threads/[id]/presence', mod: m54 }, // lib/routes/v1/inbox/threads/[id]/presence
  { pattern: 'inbox/webhooks/[id]', mod: m55 }, // lib/routes/v1/inbox/webhooks/[id]
  { pattern: 'inbox/webhooks/[id]/test', mod: m56 }, // lib/routes/v1/inbox/webhooks/[id]/test
  { pattern: 'links/[id]', mod: m57 }, // lib/routes/v1/links/[id]
  { pattern: 'links/[id]/stats', mod: m58 }, // lib/routes/v1/links/[id]/stats
  { pattern: 'notes/[id]', mod: m59 }, // lib/routes/v1/notes/[id]
  { pattern: 'robots/[id]/bulk', mod: m60 }, // lib/routes/v1/robots/[id]/bulk
  { pattern: 'robots/batches/[id]', mod: m61 }, // lib/routes/v1/robots/batches/[id]
  { pattern: 'robots/runs/[id]', mod: m62 }, // lib/routes/v1/robots/runs/[id]
  { pattern: 'track/agent-sessions/[id]', mod: m63 }, // lib/routes/v1/track/agent-sessions/[id]
  { pattern: 'track/agent-sessions/[id]/activities', mod: m64 }, // lib/routes/v1/track/agent-sessions/[id]/activities
  { pattern: 'track/issues/[id]', mod: m65 }, // lib/routes/v1/track/issues/[id]
  { pattern: 'track/issues/[id]/comments', mod: m66 }, // lib/routes/v1/track/issues/[id]/comments
  { pattern: 'track/projects/[id]', mod: m67 }, // lib/routes/v1/track/projects/[id]
  { pattern: 'track/projects/[id]/cycles', mod: m68 }, // lib/routes/v1/track/projects/[id]/cycles
  { pattern: 'track/projects/[id]/statuses', mod: m69 }, // lib/routes/v1/track/projects/[id]/statuses
  { pattern: 'track/teams/[id]', mod: m70 }, // lib/routes/v1/track/teams/[id]
  { pattern: 'track/teams/[id]/cycles', mod: m71 }, // lib/routes/v1/track/teams/[id]/cycles
  { pattern: 'track/teams/[id]/statuses', mod: m72 }, // lib/routes/v1/track/teams/[id]/statuses
  { pattern: 'voice/sessions/[id]', mod: m73 }, // lib/routes/v1/voice/sessions/[id]
]);

export const GET = d.GET;
export const HEAD = d.HEAD;
export const OPTIONS = d.OPTIONS;
export const POST = d.POST;
export const PUT = d.PUT;
export const DELETE = d.DELETE;
export const PATCH = d.PATCH;
