/**
 * Esquemas escritos a mano donde la derivación del código no alcanza. Clave:
 * "METHOD /api/ruta". Cuentan como reales: salen de leer el handler.
 */
const FILE_UPLOAD = {
  description: 'Attach a file (multipart): pass files: [{ field: "file", filename, contentType, base64 }] in args. Up to 4 MB per call.',
  body: { type: 'object', properties: {}, additionalProperties: true },
};

// Lines: las operaciones de escritura más usadas. Los handlers leen el cuerpo campo por campo (sin zod): la
// derivación juntaba campos de tipos internos (SendInput, ChatPatch) y métodos de string. Leídos de cada handler.
const ID = { type: 'string', maxLength: 100 };
const NULLABLE_ID = { type: ['string', 'null'], maxLength: 100 };
const TICKET_PRIORITY = { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] };
const TASK_PRIORITY = { type: 'string', enum: ['', 'low', 'medium', 'high'], description: 'Empty for no priority.' };
const LINES_MEDIA = {
  type: ['object', 'null'],
  description: 'A file uploaded first with POST /api/groups/upload (use the url it returns), or an https URL on an allowed host.',
  properties: {
    url: { type: 'string', maxLength: 2000 },
    mimetype: { type: 'string', maxLength: 100 },
    filename: { type: 'string', maxLength: 200 },
    kind: { type: 'string', enum: ['image', 'video', 'audio', 'voice', 'document', 'sticker'] },
    voice: { type: 'boolean', description: 'Send an audio file as a voice note.' },
    size: { type: 'number' },
    width: { type: 'number' },
    height: { type: 'number' },
    duration: { type: 'number', description: 'Seconds, for audio and video.' },
    gif: { type: 'boolean', description: 'A video/mp4 that plays muted on a loop like a WhatsApp GIF.' },
  },
  required: ['url'],
};

const LABEL_COLOR = { type: 'string', enum: ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'], description: 'Default gray.' };
/** Lo que guardan un envío a varios chats (y un recurrente, sin nota de voz): el archivo, su tipo y su nombre. */
const SEND_MEDIA = {
  type: ['object', 'null'],
  description: 'A file uploaded first with POST /api/groups/upload (use the url it returns).',
  properties: {
    url: { type: 'string', maxLength: 2000 },
    mimetype: { type: 'string', maxLength: 100 },
    filename: { type: 'string', maxLength: 200 },
  },
  required: ['url'],
};
const BROADCAST_MEDIA = {
  ...SEND_MEDIA,
  properties: { ...SEND_MEDIA.properties, voice: { type: 'boolean', description: 'Send an audio file as a voice note.' }, duration: { type: 'number', description: 'Seconds, for a voice note.' } },
};
const POLL = {
  type: ['object', 'null'],
  properties: {
    question: { type: 'string', maxLength: 255 },
    options: { type: 'array', items: { type: 'string', maxLength: 100 }, minItems: 2, maxItems: 12 },
    multi: { type: 'boolean', description: 'Allow more than one answer.' },
  },
  required: ['question', 'options'],
};
const MENTION_PICKS = {
  type: ['array', 'null'],
  maxItems: 50,
  description: 'Mentions kept with the text until it sends: phone digits, "<lid>@lid" or "all", and the label written after @ in the body. Only "all" survives in a send to several chats.',
  items: { type: 'object', properties: { phone: { type: 'string' }, label: { type: 'string', maxLength: 200 } }, required: ['phone', 'label'] },
};
const PER_MINUTE = { type: 'integer', minimum: 1, maximum: 60, description: 'Sending pace, chats per minute (default 20).' };
const RECURRENCE = {
  type: 'object',
  description: 'daily at time; weekly on days (0 is Sunday) at time; monthly on dayOfMonth at time; or a cron expression.',
  properties: {
    freq: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'cron'] },
    time: { type: 'string', pattern: '^\\d{2}:\\d{2}$', description: 'HH:MM local time.' },
    days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
    dayOfMonth: { type: 'integer', minimum: 1, maximum: 31 },
    cron: { type: 'string' },
  },
  required: ['freq'],
};

export const LINES_SCHEMAS = {
  'POST /api/groups/chats/[id]/messages': {
    description: 'Send a WhatsApp message to the chat from its line, or an internal note (note: true). Needs body text, media, a poll or contacts. Polls and contact cards cannot be notes.',
    body: {
      type: 'object',
      properties: {
        body: { type: 'string', description: 'Text. With media it is the caption. Mentions are written as @<phone digits>.' },
        note: { type: 'boolean', description: 'Internal note: only the team sees it, nothing goes to WhatsApp.' },
        replyToId: { type: 'string', maxLength: 100, description: 'Id of the message this one quotes.' },
        media: LINES_MEDIA,
        poll: POLL,
        contacts: { type: 'array', maxItems: 10, items: { type: 'object', properties: { name: { type: 'string', maxLength: 100 }, phone: { type: 'string' } }, required: ['phone'] } },
        mentions: { type: 'array', maxItems: 50, items: { type: 'string' }, description: 'Who is mentioned: phone digits, "<lid>@lid", or "all" for everyone in a group (the text must say @all or @todos).' },
        linkPreview: { type: 'boolean', description: 'false sends the text without the link preview.' },
        clientId: { type: 'string', pattern: '^[\\w-]{8,40}$', description: 'Idempotency key: retrying with the same clientId returns the same message instead of sending twice.' },
      },
    },
  },
  'PATCH /api/groups/chats/[id]': {
    description: 'Change a chat. Only the fields sent change. Archive, snooze, close or reopen, mute, hide, favorite, keepArchived and marking as read also apply to the same chat on other lines; marking as unread does not.',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 100, description: 'Group subject (changes it on WhatsApp) or the saved name of a 1:1 chat.' },
        description: { type: 'string', maxLength: 2000 },
        assignedTo: { ...NULLABLE_ID, description: 'User id, or null to unassign.' },
        assignedTeamId: NULLABLE_ID,
        status: { type: 'string', enum: ['open', 'closed'] },
        pinned: { type: 'boolean' },
        favorite: { type: 'boolean' },
        read: { type: 'boolean', description: 'false marks it unread.' },
        flagged: { type: 'boolean' },
        muted: { type: 'boolean' },
        archived: { type: 'boolean' },
        keepArchived: { type: 'boolean', description: 'Stay archived when new messages arrive.' },
        snoozedUntil: { type: ['string', 'null'], description: 'ISO date-time, or null to wake it.' },
        hidden: { type: 'boolean' },
        labelIds: { type: 'array', maxItems: 20, items: { type: 'string' }, description: 'Replaces the labels of the chat.' },
        properties: { type: 'object', additionalProperties: true, description: 'Custom property values by property key.' },
        crmContactId: NULLABLE_ID,
        crmCompanyId: NULLABLE_ID,
        agentId: NULLABLE_ID,
        folderId: { ...NULLABLE_ID, description: 'Your own folder (null takes it out).' },
        teamFolderId: { ...NULLABLE_ID, description: 'The team folder, the same for everyone (null takes it out).' },
        vip: { type: 'boolean', description: 'Mark the person of a 1:1 chat as VIP, on every line.' },
      },
    },
  },
  'POST /api/groups/messages/[id]': {
    description: 'Act on one message. action: react (emoji, empty removes yours), vote (options; empty removes the vote; only on lines that can vote), ticket (title?, priority?, assigneeId?), retry (a message that did not send), star or unstar, edit (body: your own message within 15 minutes, or a note: by its author or an admin), pin or unpin, report (block?, leave?), forward (chatIds, up to 20).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['react', 'vote', 'ticket', 'retry', 'star', 'unstar', 'edit', 'pin', 'unpin', 'report', 'forward'] },
        emoji: { type: 'string', maxLength: 16 },
        options: { type: 'array', maxItems: 12, items: { type: 'string' } },
        title: { type: 'string', maxLength: 200 },
        priority: TICKET_PRIORITY,
        assigneeId: NULLABLE_ID,
        body: { type: 'string' },
        block: { type: 'boolean' },
        leave: { type: 'boolean' },
        chatIds: { type: 'array', maxItems: 20, items: { type: 'string' } },
      },
      required: ['action'],
    },
  },
  'POST /api/groups/chats/bulk': {
    description: 'Act on up to 200 chats at once: close, reopen, read, unread, pin, unpin, assign (assignedTo, null unassigns) or folder (folderId, null takes them out; scope personal, team or all).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['close', 'reopen', 'read', 'unread', 'pin', 'unpin', 'assign', 'folder'] },
        ids: { type: 'array', maxItems: 200, items: { type: 'string' } },
        assignedTo: NULLABLE_ID,
        folderId: NULLABLE_ID,
        scope: { type: 'string', enum: ['personal', 'team', 'all'] },
      },
      required: ['action', 'ids'],
    },
  },
  'POST /api/groups/tickets': {
    body: {
      type: 'object',
      properties: {
        chatId: ID,
        messageId: { ...ID, description: 'The message the ticket comes from.' },
        title: { type: 'string', maxLength: 200 },
        priority: TICKET_PRIORITY,
        assigneeId: ID,
        fields: { type: 'object', additionalProperties: true, description: 'Custom ticket field values by key.' },
      },
      required: ['chatId'],
    },
  },
  'PATCH /api/groups/tickets/[id]': {
    body: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        status: { type: 'string', enum: ['open', 'in_progress', 'resolved', 'closed'] },
        priority: TICKET_PRIORITY,
        assigneeId: NULLABLE_ID,
        fields: { type: 'object', additionalProperties: true },
      },
    },
  },
  'POST /api/groups/tasks': {
    body: {
      type: 'object',
      properties: {
        chatId: ID,
        messageId: ID,
        title: { type: 'string', maxLength: 200, description: 'Required unless messageId is given (then the message is the default title).' },
        notes: { type: 'string', maxLength: 4000 },
        dueAt: { type: 'string', maxLength: 40, description: 'ISO date or date-time.' },
        ownerId: { ...ID, description: 'User id; defaults to you.' },
        priority: TASK_PRIORITY,
        timezone: { type: 'string', maxLength: 60, description: 'IANA time zone used to write the date in the reminder email.' },
      },
      required: ['chatId'],
    },
  },
  'PATCH /api/groups/tasks/[id]': {
    body: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        notes: { type: 'string' },
        dueAt: { type: ['string', 'null'], maxLength: 40 },
        ownerId: NULLABLE_ID,
        done: { type: 'boolean' },
        priority: TASK_PRIORITY,
      },
    },
  },
  'POST /api/groups/labels': {
    body: { type: 'object', properties: { name: { type: 'string', maxLength: 40 }, color: LABEL_COLOR }, required: ['name'] },
  },
  'PATCH /api/groups/labels/[id]': {
    description: 'Replaces the label: send name and color together (a missing color goes back to gray).',
    body: { type: 'object', properties: { name: { type: 'string', maxLength: 40 }, color: LABEL_COLOR }, required: ['name'] },
  },
  'POST /api/groups/quick-replies': {
    description: 'Create a quick reply, or edit one by passing its id.',
    body: { type: 'object', properties: { id: ID, shortcut: { type: 'string', maxLength: 30 }, body: { type: 'string', maxLength: 4000 } }, required: ['shortcut', 'body'] },
  },
  'POST /api/groups/broadcasts': {
    description: 'Send one message to many chats of a line (only chats you can see), now or at scheduledAt, paced per minute. kind scheduled is a message scheduled for one chat.',
    body: {
      type: 'object',
      properties: {
        numberId: { ...ID, description: 'The line; defaults to the line of the first chat.' },
        name: { type: 'string', maxLength: 120 },
        body: { type: 'string' },
        media: BROADCAST_MEDIA,
        poll: POLL,
        chatIds: { type: 'array', maxItems: 2000, items: { type: 'string' } },
        replyToId: { ...ID, description: 'Only with kind scheduled, one chat and no poll.' },
        mentions: MENTION_PICKS,
        scheduledAt: { type: 'string', maxLength: 40, description: 'ISO date-time; empty sends now.' },
        perMinute: PER_MINUTE,
        kind: { type: 'string', enum: ['broadcast', 'scheduled'] },
      },
      required: ['chatIds'],
    },
  },
  'PATCH /api/groups/broadcasts/[id]': {
    description: 'action cancel or send_now; without action, edit a pending send (name, body, scheduledAt, perMinute).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['cancel', 'send_now'] },
        name: { type: 'string', maxLength: 120 },
        body: { type: 'string' },
        scheduledAt: { type: 'string', maxLength: 40 },
        perMinute: PER_MINUTE,
      },
    },
  },
  'POST /api/groups/recurring': {
    description: 'A message that repeats on a schedule to one or more chats of a line.',
    body: {
      type: 'object',
      properties: {
        numberId: { ...ID, description: 'The line; defaults to the line of the first chat.' },
        name: { type: 'string', maxLength: 120 },
        body: { type: 'string' },
        media: SEND_MEDIA,
        poll: POLL,
        chatIds: { type: 'array', maxItems: 2000, items: { type: 'string' } },
        rule: RECURRENCE,
        timezone: { type: 'string', maxLength: 80, description: 'IANA time zone (default UTC).' },
        endsAt: { type: ['string', 'null'], maxLength: 40 },
        perMinute: PER_MINUTE,
        mentions: MENTION_PICKS,
      },
      required: ['chatIds', 'rule'],
    },
  },
  'PATCH /api/groups/recurring/[id]': {
    body: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        body: { type: 'string' },
        poll: POLL,
        chatIds: { type: 'array', maxItems: 2000, items: { type: 'string' } },
        rule: RECURRENCE,
        timezone: { type: 'string' },
        endsAt: { type: ['string', 'null'], maxLength: 40 },
        perMinute: PER_MINUTE,
        status: { type: 'string', enum: ['active', 'paused'] },
      },
    },
  },
  'POST /api/groups/folders': {
    description: 'Create a folder, yours or (team: true, admins) the team one, optionally inside parentId.',
    body: { type: 'object', properties: { name: { type: 'string' }, parentId: ID, team: { type: 'boolean' } }, required: ['name'] },
  },
  'PATCH /api/groups/folders': {
    description: 'Rename or move a folder: parentId null moves it to the top level, beforeId places it before a sibling (null puts it last).',
    body: { type: 'object', properties: { id: ID, name: { type: 'string' }, parentId: NULLABLE_ID, beforeId: NULLABLE_ID }, required: ['id'] },
  },
};

export const HAND_SCHEMAS = {
  ...LINES_SCHEMAS,
  'POST /api/books/documents/[id]/link': {
    body: { type: 'object', properties: { action: { type: 'string', enum: ['regenerate', 'revoke'], description: 'Regenerate the public link of the document, or revoke it.' } }, required: ['action'] },
  },
  'POST /api/books/items/[id]/stock': {
    body: { type: 'object', properties: { quantity: { type: 'number', description: 'Manual adjustment, positive or negative, not zero.' } }, required: ['quantity'] },
  },
  'POST /api/books/settings/country': {
    description: 'Rebuilds the chart of accounts, taxes and series for a country. Only before issuing any document.',
    body: { type: 'object', properties: { country: { type: 'string', description: 'Country code supported by Books.' } }, required: ['country'] },
  },
  'POST /api/track/cycles/[id]/complete': {
    description: 'Completes the cycle and moves unfinished issues to the next one, to targetCycleId, or out of any cycle with null.',
    body: { type: 'object', properties: { targetCycleId: { type: ['string', 'null'] } } },
  },
  'PATCH /api/shop/discounts/[id]': {
    body: {
      type: 'object',
      properties: {
        code: { type: 'string', minLength: 2, maxLength: 40, pattern: '^[A-Za-z0-9_-]+$' },
        kind: { type: 'string', enum: ['percent', 'fixed', 'free_shipping'] },
        value: { type: 'integer', minimum: 0, description: 'percent: basis points (1500 is 15%). fixed: cents.' },
        minOrderCents: { type: 'integer', minimum: 0 },
        usageLimit: { type: ['integer', 'null'], minimum: 1 },
        startsAt: { type: ['string', 'null'], maxLength: 40 },
        endsAt: { type: ['string', 'null'], maxLength: 40 },
        active: { type: 'boolean' },
      },
    },
  },
  'POST /api/crm/activities/[id]/files': FILE_UPLOAD,
  'POST /api/crm/tasks/[id]/files': FILE_UPLOAD,
};
