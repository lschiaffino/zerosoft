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

// Lines: el resto de las escrituras (miembros, ajustes del grupo, HubSpot, kanban, listas, reglas, plantillas...).
const LINES_MEMBER_PHONES = { type: 'array', maxItems: 200, items: { type: 'string' }, description: 'Phone numbers as typed (with country code); up to 50 are used.' };
const LINES_MEMBER_REFS = {
  type: 'array',
  maxItems: 50,
  items: { type: 'string', maxLength: 120 },
  description: 'People by reference instead of phone: "member:<ref>" (a member of this group), "contact:<id>" (a saved contact of the line) or "chat:<id>" (a 1:1 chat of the line).',
};
const LINES_HUBSPOT_OBJECT = { type: 'string', enum: ['company', 'contact', 'deal'], description: 'Default company.' };
const LINES_PROP_NAMES = { type: 'array', maxItems: 12, items: { type: 'string' }, description: 'HubSpot property internal names; unknown or hidden ones are dropped, up to 12 kept.' };
const B_STAGE_SCOPE = { type: 'string', enum: ['team', 'me'], description: 'team: the team stages (admins only); me: your own stages.' };
const B_KANBAN_BOARD = { type: 'string', maxLength: 200, description: 'team, me, or hs:<HubSpot company property name>.' };
const B_TRI = { type: 'string', enum: ['yes', 'no'] };
const B_DATE_VALUE = {
  type: 'object',
  description: 'A relative preset, or a range of days (both ends included).',
  properties: {
    preset: { type: 'string', enum: ['today', 'yesterday', 'last7', 'last30', 'thisWeek', 'thisMonth', 'lastMonth'] },
    from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  },
};
const B_FILTER_IDS = { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 100 } };
/** LinesFilters (lib/groups-filters.ts, parseLinesFilters): options inside a field are OR, fields are AND. Unknown keys are dropped. */
const B_LINES_FILTERS = {
  type: 'object',
  description: 'Inbox filters (same as ?f= of GET /api/groups/chats). Within a field options are OR; across fields AND.',
  properties: {
    q: { type: 'string', maxLength: 200, description: 'Search text.' },
    status: { type: 'array', items: { type: 'string', enum: ['open', 'closed'] }, description: 'Without it, only open chats.' },
    kinds: { type: 'array', items: { type: 'string', enum: ['dm', 'group'] } },
    lines: { ...B_FILTER_IDS, description: 'Line (number) ids.' },
    assignees: { ...B_FILTER_IDS, description: '"me", "none" or a person id.' },
    teams: { ...B_FILTER_IDS, description: '"none" or a team id.' },
    labels: { ...B_FILTER_IDS, description: '"none" or a label id.' },
    unread: B_TRI,
    waiting: { ...B_TRI, description: 'Waiting for our reply.' },
    flagged: { ...B_TRI, description: 'Past the reply time limit.' },
    pinned: B_TRI,
    favorite: B_TRI,
    vip: B_TRI,
    internal: { ...B_TRI, description: 'The person of a 1:1 chat is from the team or the company.' },
    muted: B_TRI,
    ticket: { ...B_TRI, description: 'Has an open or in-progress ticket.' },
    agent: { ...B_TRI, description: 'Has an AI agent.' },
    crm: { ...B_TRI, description: 'Linked to a CRM contact or company.' },
    hubspot: { type: 'string', enum: ['linked', 'unlinked'] },
    lastMessage: B_DATE_VALUE,
    created: { ...B_DATE_VALUE, description: 'When the chat entered Lines.' },
    props: {
      type: 'array',
      maxItems: 10,
      description: 'Custom chat property conditions, one per property key.',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', pattern: '^[a-z0-9_]{1,40}$' },
          op: { type: 'string', enum: ['is', 'any', 'set', 'unset'], description: 'is: value; any: one of values; set: has a value; unset: has none.' },
          value: { type: 'string', maxLength: 200 },
          values: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 200 } },
          orEmpty: { type: 'boolean', description: 'With is/any: also chats without a value.' },
        },
        required: ['key'],
      },
    },
    hsProps: {
      type: 'array',
      maxItems: 5,
      description: 'Conditions on properties of the linked HubSpot company.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', pattern: '^[A-Za-z0-9_.-]{1,120}$', description: 'HubSpot internal property name.' },
          op: { type: 'string', enum: ['is', 'is_not', 'contains', 'gt', 'lt', 'any_of', 'none_of', 'empty', 'not_empty'] },
          value: { type: 'string', maxLength: 200, description: 'For is, is_not, contains, gt, lt. Dates as YYYY-MM-DD.' },
          values: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 200 }, description: 'For any_of, none_of.' },
        },
        required: ['name', 'op'],
      },
    },
  },
};
const B_CASCADE_LEAF = { type: 'object', properties: { label: { type: 'string', maxLength: 60 } }, required: ['label'] };
const B_CASCADE_MID = { type: 'object', properties: { label: { type: 'string', maxLength: 60 }, children: { type: 'array', items: B_CASCADE_LEAF } }, required: ['label'] };
const B_CASCADE_TREE = {
  type: ['string', 'array'],
  maxLength: 20000,
  description:
    'Options of a cascade (dependent dropdown), up to 3 levels and 300 nodes: indented text (two spaces or a tab per level, one option per line) or a tree of { label, children }.',
  items: { type: 'object', properties: { label: { type: 'string', maxLength: 60 }, children: { type: 'array', items: B_CASCADE_MID } }, required: ['label'] },
};
const B_PROPERTY_OPTIONS = { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 60 }, description: 'Options of a select or multiselect.' };
const B_TEMPLATE_PHONES = { type: 'array', items: { type: 'string' }, description: 'Phone numbers (digits, international format).' };
const B_TEMPLATE_BODY = {
  type: 'object',
  properties: {
    name: { type: 'string', maxLength: 80, description: 'Template name.' },
    groupName: { type: 'string', maxLength: 100, description: 'Group name with {{variables}} (e.g. "{{company}} · Support"); empty uses the template name. date, month and year fill themselves.' },
    description: { type: 'string', maxLength: 2000, description: 'Group description, may use {{variables}}.' },
    members: { ...B_TEMPLATE_PHONES, maxItems: 500, description: 'Fixed member phones.' },
    admins: { ...B_TEMPLATE_PHONES, maxItems: 50, description: 'Fixed admin phones (added to members if missing).' },
    labelIds: { type: 'array', maxItems: 20, items: { type: 'string' }, description: 'Labels put on each new group chat.' },
    welcome: { type: 'string', maxLength: 4000, description: 'Welcome message sent to the new group, may use {{variables}}.' },
    settings: {
      type: 'object',
      properties: {
        announce: { type: 'boolean', description: 'Only admins can send messages.' },
        locked: { type: 'boolean', description: 'Only admins can edit the group info.' },
        ephemeral: { type: 'integer', enum: [0, 86400, 604800, 7776000], description: 'Disappearing messages, seconds (0 off, 24 h, 7 days, 90 days).' },
      },
    },
  },
};
const B_TEMPLATE_SOURCES = ['lib/groups-org.ts'];

const LINES_TRANSLATE_TO = {
  type: 'string',
  maxLength: 10,
  description: 'Target language: en, es, pt, fr, de, it, nl, hi, ar, id, tr, ru, zh or ja (pt-BR and the like are cut to the language).',
};

export const LINES_SCHEMAS = {
  'POST /api/groups/chats/[id]/messages': {
    description: 'Send a WhatsApp message to the chat from its line, or an internal note (note: true). Needs body text, media, a poll, contacts or an event. Polls, contact cards and events cannot be notes.',
    body: {
      type: 'object',
      properties: {
        body: { type: 'string', description: 'Text. With media it is the caption. Mentions are written as @<phone digits>.' },
        note: { type: 'boolean', description: 'Internal note: only the team sees it, nothing goes to WhatsApp.' },
        replyToId: { type: 'string', maxLength: 100, description: 'Id of the message this one quotes.' },
        media: LINES_MEDIA,
        poll: POLL,
        contacts: { type: 'array', maxItems: 10, items: { type: 'object', properties: { name: { type: 'string', maxLength: 100 }, phone: { type: 'string' } }, required: ['phone'] } },
        event: {
          type: 'object',
          description: 'WhatsApp event. Lines linked by QR code only (Evolution with the updated server).',
          properties: {
            name: { type: 'string', maxLength: 300 },
            description: { type: 'string', maxLength: 2048 },
            start: { type: 'string', format: 'date-time' },
            end: { type: 'string', format: 'date-time', description: 'After start.' },
            place: { type: 'string', maxLength: 300 },
          },
          required: ['name', 'start'],
        },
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
        muted: { type: 'boolean', description: 'true mutes it for good; false turns notifications back on.' },
        mutedUntil: { type: ['string', 'null'], description: 'Mute until this ISO date-time (up to a year ahead, or 9999-12-31T00:00:00.000Z for always); null unmutes. Wins over muted.' },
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
    description: 'Act on one message. action: react (emoji, empty removes yours), vote (options; empty removes the vote; only on lines that can vote), rsvp (response: going, maybe or not_going, to a WhatsApp event; only on lines that can answer events), event_edit (event: name, start, end?, description?, place? to change a WhatsApp event the line sent, or cancel: true to cancel it; only on lines that can change events), ticket (title?, priority?, assigneeId?), retry (a message that did not send), star or unstar, edit (body: your own message within 15 minutes, or a note: by its author or an admin), pin (duration in seconds: 86400, 604800 or 2592000; 7 days by default, like WhatsApp) or unpin, report (block?, leave?), forward (chatIds, up to 20).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['react', 'vote', 'rsvp', 'event_edit', 'ticket', 'retry', 'star', 'unstar', 'edit', 'pin', 'unpin', 'report', 'forward'] },
        emoji: { type: 'string', maxLength: 16 },
        options: { type: 'array', maxItems: 12, items: { type: 'string' } },
        response: { type: 'string', enum: ['going', 'maybe', 'not_going'] },
        event: {
          type: 'object',
          properties: {
            name: { type: 'string', maxLength: 300 },
            start: { type: 'string', description: 'ISO date and time.' },
            end: { type: 'string', description: 'ISO date and time, after start.' },
            description: { type: 'string', maxLength: 2048 },
            place: { type: 'string', maxLength: 300 },
          },
          required: ['name', 'start'],
        },
        cancel: { type: 'boolean' },
        title: { type: 'string', maxLength: 200 },
        priority: TICKET_PRIORITY,
        assigneeId: NULLABLE_ID,
        body: { type: 'string' },
        block: { type: 'boolean' },
        leave: { type: 'boolean' },
        chatIds: { type: 'array', maxItems: 20, items: { type: 'string' } },
        duration: { type: 'integer', enum: [86400, 604800, 2592000], description: 'How long a pin lasts, in seconds.' },
      },
      required: ['action'],
    },
    sources: ['lib/groups-message-actions.ts'],
  },
  'POST /api/groups/chats/bulk': {
    description: 'Act on up to 200 chats at once: close, reopen, read, unread, pin, unpin, archive, unarchive, assign (assignedTo, null unassigns) or folder (folderId, null takes them out; scope personal, team or all).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['close', 'reopen', 'read', 'unread', 'pin', 'unpin', 'archive', 'unarchive', 'assign', 'folder'] },
        ids: { type: 'array', maxItems: 200, items: { type: 'string' } },
        assignedTo: NULLABLE_ID,
        folderId: NULLABLE_ID,
        scope: { type: 'string', enum: ['personal', 'team', 'all'] },
      },
      required: ['action', 'ids'],
    },
  },
  'POST /api/groups/privacy': {
    description: 'Change the WhatsApp privacy of a line (query number = the line id), like Settings › Privacy in WhatsApp: last seen, online, profile photo, about, who can add you to groups and read receipts. Send only what changes; the rest stays as it is. GET reads it.',
    body: {
      type: 'object',
      properties: {
        last: { type: 'string', enum: ['all', 'contacts', 'none'], description: 'Who sees your last seen.' },
        online: { type: 'string', enum: ['all', 'match_last_seen'], description: 'Who sees when you are online.' },
        profile: { type: 'string', enum: ['all', 'contacts', 'none'], description: 'Who sees your profile photo.' },
        status: { type: 'string', enum: ['all', 'contacts', 'none'], description: 'Who sees your about.' },
        groupadd: { type: 'string', enum: ['all', 'contacts'], description: 'Who can add you to groups.' },
        readreceipts: { type: 'string', enum: ['all', 'none'], description: 'Read receipts on or off.' },
      },
    },
    sources: ['lib/wa-privacy-settings.ts'],
  },
  'POST /api/groups/profile': {
    description: 'Change the WhatsApp profile of a line (query number = the line id), like Settings › Profile in WhatsApp: name (up to 25 characters), about (up to 139) and photo (base64 JPEG, PNG or WebP; null removes it). Send only what changes. GET reads it.',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 25 },
        about: { type: 'string', maxLength: 139 },
        picture: {
          type: ['object', 'null'],
          properties: { data: { type: 'string', description: 'Base64 of the image.' }, mimetype: { type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp'] } },
          description: 'null removes the photo.',
        },
      },
    },
    sources: ['lib/wa-profile.ts'],
  },
  'POST /api/groups/blocked': {
    description: 'Block or unblock on WhatsApp a 1:1 chat of a line (query number = the line id), like Settings › Privacy › Blocked contacts. GET lists the blocked chats, or with candidates=1&q= the 1:1 chats you can block.',
    body: {
      type: 'object',
      properties: {
        chatId: { ...ID, description: 'A 1:1 chat of that line.' },
        block: { type: 'boolean', description: 'true blocks, false unblocks.' },
      },
      required: ['chatId', 'block'],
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
        unlessReply: { type: 'boolean', description: 'Remind only if the chat does not reply: a message from the chat after this closes the task.' },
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
        stopOnReply: { type: 'boolean', description: 'Skip each chat that writes after this is scheduled.' },
      },
      required: ['chatIds'],
    },
  },
  'PATCH /api/groups/broadcasts/[id]': {
    description: 'action cancel or send_now; without action, edit a pending send (name, body, scheduledAt, perMinute, stopOnReply).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['cancel', 'send_now'] },
        name: { type: 'string', maxLength: 120 },
        body: { type: 'string' },
        scheduledAt: { type: 'string', maxLength: 40 },
        perMinute: PER_MINUTE,
        stopOnReply: { type: 'boolean', description: 'Skip each chat that writes after this was scheduled.' },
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
  'POST /api/groups/chats/[id]/draft': {
    description: 'AI writing help for the composer; sends nothing, returns the text to review. mode draft: the next message (from instruction, or a reply to the last message without it). mode rewrite: change text (change shorter, longer, formal, casual, fix, polish, or custom with instruction). mode polish: fix and clarify text. mode quick: three short replies to the last customer message ({ options }, empty when the last message is from the team). 503 ai_disabled without AI.',
    body: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['draft', 'rewrite', 'polish', 'quick'], description: 'Default draft.' },
        text: { type: 'string', maxLength: 4000, description: 'The text to rewrite or polish.' },
        change: { type: 'string', enum: ['polish', 'shorter', 'longer', 'formal', 'casual', 'fix', 'custom'], description: 'For rewrite; anything else is custom.' },
        instruction: { type: 'string', maxLength: 2000, description: 'What to write (draft) or how to change it (rewrite custom, up to 1000).' },
      },
    },
    sources: ['lib/groups-ai.ts'],
  },
  'POST /api/groups/chats/[id]/viewers': {
    description: 'Heartbeat of a screen with the chat open (collision detection): marks you as viewing for 25 s, or as replying with typing true, and returns the others from the team with the chat open ({ others: [{ id, name, typing }] }).',
    body: { type: 'object', properties: { typing: { type: 'boolean', description: 'True while writing a reply; default false.' } } },
    sources: ['lib/chat-viewers.ts'],
  },
  'POST /api/groups/chats/[id]/group': {
    description: 'WhatsApp group settings (action settings: only the fields sent change; announce and locked need the line to be a group admin) or leave the group (action leave).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['settings', 'leave'] },
        announce: { type: 'boolean', description: 'Only admins can send messages.' },
        locked: { type: 'boolean', description: 'Only admins can edit the group info.' },
        ephemeral: { type: 'integer', enum: [0, 86400, 604800, 7776000], description: 'Disappearing messages, in seconds (0 turns them off).' },
        picture: {
          type: ['object', 'null'],
          description: 'New group picture uploaded first with POST /api/groups/upload, or null to remove it.',
          properties: {
            url: { type: 'string', maxLength: 1000 },
            mimetype: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'] },
          },
          required: ['url', 'mimetype'],
        },
      },
      required: ['action'],
    },
  },
  'POST /api/groups/chats/[id]/members': {
    description: 'action add, remove, promote or demote (phones and/or refs; result per person; 403 not_group_admin if the line is not a group admin); inviteSend (send the invite link 1:1 to phones/refs, with optional text); sync (re-read the members); invite (the invite link, revoke: true makes a new one); message (open or create the 1:1 chat with a person, by phone or by messageId of something they sent; with card, the contact card at that index in the message).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'remove', 'promote', 'demote', 'inviteSend', 'sync', 'invite', 'message'] },
        phones: LINES_MEMBER_PHONES,
        refs: LINES_MEMBER_REFS,
        text: { type: 'string', maxLength: 500, description: 'inviteSend: text sent before the link.' },
        revoke: { type: 'boolean', description: 'invite: revoke the current link and return a new one.' },
        phone: { type: 'string', maxLength: 40, description: 'message: the person phone.' },
        messageId: { ...ID, description: 'message: a message of the chat; its sender, or with card a contact card in it.' },
        card: { type: 'integer', minimum: 0, maximum: 19, description: 'message: index of the contact card in messageId.' },
      },
      required: ['action'],
    },
  },
  'POST /api/groups/chats/[id]': {
    description: 'Chat actions: block or unblock the contact of a 1:1 chat on WhatsApp; clear (admins: delete the messages of the chat here for the whole team, keepStarred keeps starred ones; the phone keeps them); importOlder (older messages from the gateway import); loadOlder (gateway history, then the phone); fetchMissing (ask the phone for messages missing around gaps; auto: true is the silent request when opening a chat, 200 even if it does not go out); fetchMissingStatus (progress of the last fetchMissing).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['block', 'unblock', 'clear', 'importOlder', 'loadOlder', 'fetchMissing', 'fetchMissingStatus'] },
        auto: { type: 'boolean', description: 'Only with fetchMissing.' },
        keepStarred: { type: 'boolean', description: 'Only with clear: keep starred messages.' },
      },
      required: ['action'],
    },
  },
  // Track desde el chat (lib/wa-track-http.ts): el cuerpo se lee en el handler común, que la derivación no sigue.
  // GET y DELETE (sin cuerpo) van en HAND_SCHEMAS.
  'POST /api/groups/chats/[id]/track': {
    sources: ['lib/wa-track-http.ts'],
    description: 'Create a Track issue from the chat (projectId is the Track team, title; the issue gets a link to the chat and its last messages, without phone numbers) or link the chat to an existing issue by its identifier (WEB-12). The chat becomes a customer request on the issue.',
    body: {
      type: 'object',
      properties: {
        projectId: { ...ID, description: 'Create: the Track team.' },
        title: { type: 'string', maxLength: 200, description: 'Create: the issue title.' },
        identifier: { type: 'string', maxLength: 40, description: 'Link: the issue identifier, like WEB-12.' },
      },
    },
  },
  'POST /api/groups/chats/[id]/summary': {
    description: 'AI over the chat, only with what you can see (503 ai_disabled without AI). Without kind: a summary of the last days. kind insights: summary, open questions, commitments, suggested replies, mood and proposed follow-ups for a range (nothing is saved or created). kind ask: answer a question about the chat.',
    body: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['insights', 'ask'], description: 'Omit for the plain summary.' },
        days: { type: 'integer', minimum: 1, maximum: 90, description: 'Plain summary window (default 7).' },
        locale: { type: 'string', enum: ['en', 'es', 'pt'], description: 'Answer language (default en).' },
        question: { type: 'string', maxLength: 500, description: 'kind ask.' },
        range: {
          type: 'object',
          description: 'kind insights: { kind: "days", days: 1|7|30 } or { kind: "unread", unread: N, from? } (the N unread incoming messages, from the message id from).',
          properties: {
            kind: { type: 'string', enum: ['days', 'unread'] },
            days: { type: 'integer', enum: [1, 7, 30] },
            unread: { type: 'integer', minimum: 1, maximum: 1000 },
            from: { type: 'string', maxLength: 100 },
          },
          required: ['kind'],
        },
      },
    },
  },
  'POST /api/groups/chats/[id]/translate': {
    description: 'Translate messages of the chat; cached translations do not call the model. 503 ai_disabled without AI.',
    body: {
      type: 'object',
      properties: {
        messageIds: { type: 'array', maxItems: 40, items: { type: 'string' } },
        to: LINES_TRANSLATE_TO,
      },
    },
  },
  'POST /api/groups/create': {
    description: 'Create WhatsApp groups from a line. One group: name, phones (and description, labelIds, crmCompanyId). Several: csv (columns name, participants, description, admins) or rows (up to 100). preview: true only validates and returns the rows and errors (numberId not needed).',
    body: {
      type: 'object',
      properties: {
        numberId: { ...ID, description: 'The line; required unless preview.' },
        name: { type: 'string', maxLength: 100 },
        phones: { type: 'array', maxItems: 1000, items: { type: 'string' } },
        description: { type: 'string', maxLength: 2000 },
        labelIds: { type: 'array', maxItems: 20, items: { type: 'string' } },
        crmCompanyId: { ...ID, description: 'CRM company to link (ignored if you cannot see it).' },
        csv: { type: 'string', maxLength: 500000 },
        rows: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', maxLength: 100 },
              phones: { type: 'array', maxItems: 1000, items: { type: 'string' } },
              description: { type: 'string', maxLength: 2000 },
              admins: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'Phones to promote to admin.' },
            },
            required: ['name'],
          },
        },
        preview: { type: 'boolean' },
      },
    },
  },
  'POST /api/groups/gifs': {
    description: 'Save a GIF picked from GET /api/groups/gifs (its MP4 url) as a chat file; returns media to send with the messages route (a looping muted video).',
    body: {
      type: 'object',
      properties: {
        url: { type: 'string', maxLength: 2000, description: 'The MP4 url of a search result.' },
        width: { type: 'integer', minimum: 1, maximum: 4000 },
        height: { type: 'integer', minimum: 1, maximum: 4000 },
      },
      required: ['url'],
    },
    sources: ['lib/wa-gifs.ts'],
  },
  'POST /api/groups/hubspot/company': {
    description: 'Sync now: re-read from HubSpot every property of the company (or the contact or deal) linked to the chat.',
    body: {
      type: 'object',
      properties: { chatId: ID, type: LINES_HUBSPOT_OBJECT },
      required: ['chatId'],
    },
  },
  'PATCH /api/groups/hubspot/company': {
    description: 'Change one property of the HubSpot company (or contact or deal) linked to the chat, written to HubSpot right away; if HubSpot rejects the value nothing is saved and detail says why. Read-only and calculated properties cannot be edited. Not for guests or with hidden phones.',
    body: {
      type: 'object',
      properties: {
        chatId: ID,
        type: LINES_HUBSPOT_OBJECT,
        property: { type: 'string', maxLength: 120, description: 'Property internal name.' },
        value: { type: ['string', 'number', 'boolean', 'array', 'null'], items: { type: 'string' }, description: 'A list for multiple select; empty clears it.' },
      },
      required: ['chatId', 'property'],
    },
  },
  'POST /api/groups/hubspot/links': {
    description: 'Link the chat to a HubSpot record (replaces the one of the same type); withCompany makes a contact bring its primary company. dismiss: true discards the contact suggested by phone instead. Not for guests.',
    body: {
      type: 'object',
      properties: {
        chatId: ID,
        type: { type: 'string', enum: ['company', 'deal', 'contact'], description: 'Required unless dismiss.' },
        objectId: { type: 'string', maxLength: 30, description: 'HubSpot record id.' },
        withCompany: { type: 'boolean' },
        dismiss: { type: 'boolean' },
      },
      required: ['chatId'],
    },
  },
  'POST /api/groups/hubspot/properties': {
    description: 'Choose which HubSpot properties show. refresh (re-import the definitions) and pinned (workspace-wide, empty goes back to the defaults) are admin only; mine (your own, null goes back to the workspace ones) is anyone but guests. Send at least one of them. type picks company (default), contact or deal properties.',
    body: {
      type: 'object',
      properties: {
        type: LINES_HUBSPOT_OBJECT,
        refresh: { type: 'boolean' },
        pinned: LINES_PROP_NAMES,
        mine: { ...LINES_PROP_NAMES, type: ['array', 'null'] },
      },
    },
  },
  'POST /api/groups/hubspot/unlinked': {
    description: 'Suggest the HubSpot company with the closest name for each group (only groups you can see). Links nothing: confirm with POST /api/groups/hubspot/links. Not for guests.',
    body: {
      type: 'object',
      properties: { chatIds: { type: 'array', maxItems: 10, items: { type: 'string' } } },
    },
  },
  'POST /api/groups/join': {
    description: 'The line joins a group by its invite link or code and brings it to Lines. 403 join_no_access if you cannot see the resulting chat (the line still joins).',
    body: {
      type: 'object',
      properties: {
        numberId: ID,
        invite: { type: 'string', maxLength: 300, description: 'https://chat.whatsapp.com/<code> or the code.' },
      },
      required: ['numberId', 'invite'],
    },
  },
  'POST /api/groups/members': {
    description: 'Add, remove, promote or demote the same phones in several groups (only groups you can see), with the result per group and phone.',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'remove', 'promote', 'demote'] },
        chatIds: { type: 'array', maxItems: 100, items: { type: 'string' } },
        phones: { type: 'array', maxItems: 200, items: { type: 'string' } },
      },
      required: ['action', 'chatIds'],
    },
  },
  'PUT /api/groups/media/[id]': {
    description: 'Save the first-page preview of a received PDF (id is the message id), drawn by the browser. Only if the PDF has none yet.',
    body: {
      type: 'object',
      properties: {
        thumb: { type: 'string', maxLength: 48000, pattern: '^data:image/jpeg;base64,', description: 'JPEG data URL, 32x16 to 1200x1200 px.' },
        pages: { type: 'integer', minimum: 1, maximum: 99999, description: 'Page count of the PDF.' },
      },
      required: ['thumb'],
    },
  },
  'POST /api/groups/upload': {
    description: 'Upload files to send on WhatsApp (multipart): pass files: [{ field: "file", filename, contentType, base64 }] in args, up to 10 files (field file or files). Optional form field duration (seconds, one per file in order) for audio and video. Each file returns { url, mimetype, filename, size, width?, height?, duration? }; pass url as media when sending. Up to 4 MB per call.',
    body: { type: 'object', properties: {}, additionalProperties: true },
  },
  'POST /api/groups/catalog': {
    description: 'Product catalog of the workspace (like WhatsApp Business): create a product, or edit one by passing its id. JSON, or multipart with the photo: pass files: [{ field: "file", filename, contentType, base64 }] in args (up to 4 MB). removeMedia "1" drops the photo when editing.',
    body: {
      type: 'object',
      properties: {
        id: ID,
        name: { type: 'string', maxLength: 200 },
        price: { type: 'string', maxLength: 100, description: 'Free text, as it should read (e.g. "$ 12.000").' },
        description: { type: 'string', maxLength: 2000 },
        link: { type: 'string', maxLength: 1000 },
        removeMedia: { type: 'string', enum: ['1'] },
      },
      additionalProperties: true,
    },
    sources: ['lib/wa-catalog-http.ts'],
  },
  'POST /api/groups/numbers/[id]/connect': {
    description: 'Line connection: connect (default without action; registers the webhook, then poll GET for the QR), pair (after connect, the 8 character code to link from the phone instead of the QR; needs phone), disconnect, sync (bring the groups), import (re-import chats and messages in the background; already imported is not duplicated) or move_here (the same number is connected on another line: this line keeps the live connection and the other line is deleted; needs full control of both). If the number is connected on another line, connect answers { status, elsewhere } without a new QR unless force is true. Admins or the line owner allowed to connect lines.',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['connect', 'disconnect', 'sync', 'import', 'pair', 'move_here'] },
        phone: { type: 'string', maxLength: 40, description: 'pair: the number of the phone to link, with country code.' },
        force: { type: 'boolean', description: 'connect: link even if the number is connected on another line (both get the messages).' },
        perChat: { type: 'integer', minimum: 0, maximum: 500, description: 'import: last messages per chat (10 to 500); 0 or omitted imports all the history the server kept.' },
      },
    },
  },
  'POST /api/groups/people/person': {
    description: 'Act on a Lines person (id from the people list): message (open their 1:1 chat, or create it on numberId or a line where they are); link (to the HubSpot contact contactId and its company); unlink; create (create the HubSpot contact if none has their phone, else returns existing to pick, and link it). Not for guests.',
    body: {
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 64 },
        action: { type: 'string', enum: ['message', 'link', 'unlink', 'create'] },
        numberId: { ...ID, description: 'message: preferred line.' },
        contactId: { type: 'string', maxLength: 20, description: 'link: HubSpot contact id.' },
      },
      required: ['id', 'action'],
    },
  },
  'POST /api/groups/push': {
    description: 'Register this browser for web push (PushSubscription.toJSON()). 503 push_disabled if the server has no push keys.',
    body: {
      type: 'object',
      properties: {
        subscription: {
          type: 'object',
          properties: {
            endpoint: { type: 'string', maxLength: 2000, description: 'https URL.' },
            keys: { type: 'object', properties: { p256dh: { type: 'string' }, auth: { type: 'string' } } },
          },
          required: ['endpoint'],
        },
      },
      required: ['subscription'],
    },
  },
  'DELETE /api/groups/push': {
    description: 'Unregister a browser from web push.',
    body: {
      type: 'object',
      properties: { endpoint: { type: 'string', maxLength: 2000 } },
      required: ['endpoint'],
    },
  },
  'PATCH /api/groups/access': {
    description: 'Admins only. Workspace access settings: per-label chat access on or off, which roles see phone numbers masked, and who can use AI on Lines chats.',
    body: {
      type: 'object',
      properties: {
        labelAccess: { type: 'boolean', description: 'Restrict chats with a label to the people given that label (PUT /api/groups/access).' },
        maskRoles: { type: 'array', maxItems: 5, items: { type: 'string', enum: ['member', 'admin'] }, description: 'Roles that see phone numbers masked (guests always do).' },
        ai: { type: 'string', enum: ['everyone', 'admins', 'off'], description: 'Who can use AI on Lines chats (AI tab, Help me write, summary, translation, daily digest, assistant): everyone, only the owner and admins, or nobody.' },
      },
    },
  },
  'PUT /api/groups/access': {
    description: 'Admins only. Replaces who sees the chats that have this label.',
    body: {
      type: 'object',
      properties: {
        labelId: { ...ID, minLength: 1 },
        personIds: { type: 'array', maxItems: 200, items: { type: 'string' } },
      },
      required: ['labelId'],
    },
  },
  'PUT /api/groups/availability': {
    description: 'Your status for automatic assignment: only online people get new chats; going offline can hand your open chats to others if the rule says so.',
    body: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['online', 'away', 'offline'] },
        available: { type: 'boolean', description: 'Legacy, used only without status: false is offline, otherwise online.' },
      },
    },
  },
  'POST /api/groups/brief': {
    description:
      'action dismiss hides the daily brief card for day (it returns tomorrow); restore undoes it. digest returns an AI digest of the chats with messages since start that you can see: an overview and, per chat, what happened, what is pending and the mood. Nothing is saved.',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['dismiss', 'restore', 'digest'] },
        day: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Your local day, YYYY-MM-DD. Required with dismiss.' },
        start: { type: 'string', format: 'date-time', description: 'With digest: when your day started (local midnight, ISO). Within the last 26 hours; otherwise the last 24 hours.' },
        locale: { type: 'string', enum: ['en', 'es', 'pt'], description: 'With digest: the language of the digest.' },
      },
      required: ['action'],
    },
  },
  'POST /api/groups/kanban/move': {
    description: 'Move a chat to a column of a kanban board. Board team or me sets the stage; hs:<property> writes that property on the linked HubSpot company. column "none" takes it out of every stage (or clears the property).',
    body: {
      type: 'object',
      properties: {
        chatId: { ...ID, minLength: 1 },
        board: { ...B_KANBAN_BOARD, minLength: 1 },
        column: { type: 'string', minLength: 1, maxLength: 200, description: 'Stage id, HubSpot option value, or "none".' },
      },
      required: ['chatId', 'board', 'column'],
    },
  },
  'POST /api/groups/kanban/stages': {
    description: 'Add a stage at the end of a board (up to 30). Team stages: admins only.',
    body: {
      type: 'object',
      properties: {
        scope: B_STAGE_SCOPE,
        name: { type: 'string', minLength: 1, maxLength: 60 },
        color: LABEL_COLOR,
      },
      required: ['scope', 'name'],
    },
  },
  'PATCH /api/groups/kanban/stages': {
    description: 'With order, reorder the stages of the board; otherwise rename or recolor the stage id.',
    body: {
      type: 'object',
      properties: {
        scope: B_STAGE_SCOPE,
        order: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'Stage ids in the new order; missing ones keep their order after these.' },
        id: { ...ID, description: 'Required without order.' },
        name: { type: 'string', minLength: 1, maxLength: 60 },
        color: LABEL_COLOR,
      },
      required: ['scope'],
    },
  },
  'PUT /api/groups/kanban': {
    description: 'Your own kanban preferences: the view on or off, the chosen board, and the collapsed columns of a board.',
    body: {
      type: 'object',
      properties: {
        on: { type: 'boolean', description: 'Turn the kanban view on or off.' },
        board: B_KANBAN_BOARD,
        collapsed: {
          type: 'object',
          description: 'Replaces the collapsed columns of that board.',
          properties: {
            board: B_KANBAN_BOARD,
            columns: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 200 } },
          },
          required: ['board'],
        },
      },
    },
  },
  'POST /api/groups/line-groups': {
    description: 'Admins only. Create a line group (up to 100).',
    body: { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 60 } }, required: ['name'] },
  },
  'PATCH /api/groups/line-groups': {
    description:
      'Admins only. Three forms: { personId, groupIds?, numberIds? } sets what a person is given directly; { id, name?, numberIds?, personIds?, teamIds? } changes a group; { order } orders the groups. Lists replace the previous ones.',
    body: {
      type: 'object',
      properties: {
        personId: ID,
        groupIds: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'With personId: line groups given to the person.' },
        id: { ...ID, description: 'The line group to change.' },
        name: { type: 'string', minLength: 1, maxLength: 60 },
        numberIds: { type: 'array', maxItems: 200, items: { type: 'string' }, description: 'Lines of the group (with id) or lines given to the person (with personId).' },
        personIds: { type: 'array', maxItems: 200, items: { type: 'string' }, description: 'With id: people given the group.' },
        teamIds: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'With id: teams given the group.' },
        order: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'Line group ids in order.' },
      },
    },
  },
  'POST /api/groups/cover': {
    description: 'Copy how the owner of a line organizes it (their private lists for that line and their personal folders with chats on it) into lists and folders of your own, to change them freely. The owner\'s setup is never written. 404 when you cannot cover that line.',
    body: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Id of the line, in someone else\'s name, that you have access to.' },
      },
      required: ['number'],
    },
  },
  'POST /api/groups/lists': {
    description: 'Save a list of chats defined by filters. A shared one is seen by the whole team and edited by its creator or an admin.',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        shared: { type: 'boolean' },
        filters: B_LINES_FILTERS,
      },
      required: ['name'],
    },
  },
  'PATCH /api/groups/lists/[id]': {
    description: 'Only the fields sent change. Editable by its creator or, if shared, an admin.',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        shared: { type: 'boolean' },
        filters: { ...B_LINES_FILTERS, description: 'Replaces the filters.' },
      },
    },
  },
  'PUT /api/groups/prefs': {
    description: 'Remember the line selected in your inbox. A line you cannot see, or a group where you see none, is 404.',
    body: { type: 'object', properties: { line: { type: 'string', maxLength: 100, description: 'A line id, "g:<line group id>", or "all" (default).' } } },
  },
  'POST /api/groups/properties': {
    description: 'Admins only. A custom property of chats (scope chat) or field of tickets (scope ticket). The key comes from the label. select/multiselect need options; cascade needs tree.',
    body: {
      type: 'object',
      properties: {
        label: { type: 'string', minLength: 1, maxLength: 60 },
        type: { type: 'string', enum: ['text', 'number', 'select', 'multiselect', 'date', 'checkbox', 'url', 'file', 'cascade'], description: 'Default text.' },
        options: B_PROPERTY_OPTIONS,
        tree: B_CASCADE_TREE,
        scope: { type: 'string', enum: ['chat', 'ticket'], description: 'Default chat.' },
        required: { type: 'boolean', description: 'Tickets only: must be filled to resolve or close.' },
      },
      required: ['label'],
    },
  },
  'PATCH /api/groups/properties': {
    description: 'Admins only. Rename, change options or required. The key and type do not change.',
    body: {
      type: 'object',
      properties: {
        id: { ...ID, minLength: 1 },
        label: { type: 'string', minLength: 1, maxLength: 60 },
        options: B_PROPERTY_OPTIONS,
        tree: B_CASCADE_TREE,
        required: { type: 'boolean', description: 'Tickets only.' },
      },
      required: ['id'],
    },
  },
  'POST /api/groups/rules': {
    description: 'Admins only. A round-robin auto-assignment rule (up to 50): conditions numberId, labelId, kind (empty ones do not filter); rotates through teamId or personIds. Assigns the chats already waiting unassigned.',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        enabled: { type: 'boolean', description: 'Default true.' },
        numberId: { ...NULLABLE_ID, description: 'Only chats of this line.' },
        labelId: { ...NULLABLE_ID, description: 'Only chats with this label.' },
        kind: { type: ['string', 'null'], enum: ['dm', 'group', null], description: 'Only 1:1 chats or only groups.' },
        teamId: { ...NULLABLE_ID, description: 'Rotate through this team (then personIds is ignored).' },
        personIds: { type: 'array', maxItems: 200, items: { type: 'string' }, description: 'Rotate through these people. Needed without teamId.' },
        reassignOffline: { type: 'boolean', description: 'When someone goes offline, hand their open chats under this rule to the online people.' },
      },
      required: ['name'],
    },
    sources: ['lib/groups-inbox.ts'],
  },
  'PATCH /api/groups/rules/[id]': {
    description: 'Admins only. Only the fields sent change; null or empty clears a condition.',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        enabled: { type: 'boolean' },
        numberId: NULLABLE_ID,
        labelId: NULLABLE_ID,
        kind: { type: ['string', 'null'], enum: ['dm', 'group', null] },
        teamId: { ...NULLABLE_ID, description: 'Rotate through this team (clears personIds).' },
        personIds: { type: 'array', maxItems: 200, items: { type: 'string' } },
        reassignOffline: { type: 'boolean' },
      },
    },
    sources: ['lib/groups-inbox.ts'],
  },
  'POST /api/groups/sample': {
    description: 'Admins only. Load the sample data (a demo line with chats). If it was already loaded, returns the same line.',
    body: { type: 'object', properties: { locale: { type: 'string', enum: ['es', 'en', 'pt'], description: 'Language of the sample data (default es).' } } },
  },
  'PATCH /api/groups/table': {
    description:
      'Edit a cell of the groups table on the chats of the group (one per line) you can see: { chatIds, labelIds } or { chatIds, status } change labels or status; otherwise { chatIds, key, value } sets a custom property.',
    body: {
      type: 'object',
      properties: {
        chatIds: { type: 'array', maxItems: 20, items: { type: 'string' } },
        labelIds: { type: 'array', maxItems: 20, items: { type: 'string' }, description: 'Replaces the labels.' },
        status: { type: 'string', enum: ['open', 'closed'] },
        key: { type: 'string', pattern: '^[a-z0-9_]{1,40}$', description: 'Custom chat property key.' },
        value: { description: 'The property value (string, number, array of strings for multiselect/cascade, { url, name } for file); null or empty clears it.' },
      },
      required: ['chatIds'],
    },
  },
  'POST /api/groups/teams': {
    description: 'Admins only. Create a team (used to assign chats and in rotation rules).',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        memberIds: { type: 'array', maxItems: 200, items: { type: 'string' }, description: 'Person ids; unknown ones are dropped.' },
      },
      required: ['name'],
    },
  },
  'PATCH /api/groups/teams/[id]': {
    description: 'Admins only. Rename or replace the members.',
    body: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        memberIds: { type: 'array', maxItems: 200, items: { type: 'string' }, description: 'Replaces the members.' },
      },
    },
  },
  'POST /api/groups/templates': {
    description: 'A group template (up to 200): group name with {{variables}}, description, fixed members and admins, labels, settings and welcome message.',
    body: { ...B_TEMPLATE_BODY, required: ['name'] },
    sources: B_TEMPLATE_SOURCES,
  },
  'PATCH /api/groups/templates/[id]': {
    description: 'Only the fields sent change (settings is replaced as a whole).',
    body: B_TEMPLATE_BODY,
    sources: B_TEMPLATE_SOURCES,
  },
  'POST /api/groups/templates/[id]/use': {
    description:
      'Create WhatsApp groups from the template on a line. One group: vars (every template variable) and phones. Many: csv with a column per variable and an optional participants column (up to 50 rows). preview: true returns the names without creating anything.',
    body: {
      type: 'object',
      properties: {
        numberId: { ...ID, description: 'The line that creates the groups. Required unless preview.' },
        vars: { type: 'object', maxProperties: 40, additionalProperties: { type: 'string', maxLength: 200 }, description: 'Variable values by name.' },
        phones: { type: 'array', maxItems: 1000, items: { type: 'string' }, description: 'Extra participant phones, besides the fixed members.' },
        csv: { type: 'string', maxLength: 500000, description: 'CSV text; when given, vars and phones are ignored.' },
        preview: { type: 'boolean' },
      },
    },
  },
  'POST /api/groups/translate': {
    description: 'Translate a reply before sending it; returns { text } to review in the composer.',
    body: {
      type: 'object',
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 4000 },
        to: LINES_TRANSLATE_TO,
      },
      required: ['text', 'to'],
    },
  },
  // API pública v1 (API key con groups:write).
  'POST /api/v1/groups/chats/[id]/messages': {
    description: 'Send a WhatsApp message to the chat from its line, or an internal note (note: true). Needs body text, media or a poll.',
    body: {
      type: 'object',
      properties: {
        body: { type: 'string', maxLength: 4096, description: 'Text. With media it is the caption.' },
        note: { type: 'boolean', description: 'Internal note: only the team sees it, nothing goes to WhatsApp.' },
        replyToId: { type: 'string', maxLength: 100, description: 'Id of the message this one quotes.' },
        media: LINES_MEDIA,
        poll: POLL,
      },
    },
  },
  'POST /api/v1/groups/messages/[id]/actions': {
    description: 'Act on one message, like the message menu: react (emoji, empty removes yours), edit (body: your own message or a note), star or unstar, pin (duration in seconds: 86400, 604800 or 2592000) or unpin, hide or unhide (only for you), forward (chatIds, up to 20 chats you can see), vote (options of a poll), rsvp (response to a WhatsApp event) or event_edit (event, or cancel: true).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['react', 'edit', 'star', 'unstar', 'pin', 'unpin', 'hide', 'unhide', 'forward', 'vote', 'rsvp', 'event_edit'] },
        emoji: { type: 'string', maxLength: 16 },
        body: { type: 'string' },
        duration: { type: 'integer', enum: [86400, 604800, 2592000], description: 'How long a pin lasts, in seconds.' },
        chatIds: { type: 'array', maxItems: 20, items: { type: 'string' } },
        options: { type: 'array', maxItems: 12, items: { type: 'string' } },
        response: { type: 'string', enum: ['going', 'maybe', 'not_going'] },
        event: {
          type: 'object',
          properties: {
            name: { type: 'string', maxLength: 300 },
            start: { type: 'string', description: 'ISO date and time.' },
            end: { type: 'string', description: 'ISO date and time, after start.' },
            description: { type: 'string', maxLength: 2048 },
            place: { type: 'string', maxLength: 300 },
          },
          required: ['name', 'start'],
        },
        cancel: { type: 'boolean' },
      },
      required: ['action'],
    },
    sources: ['lib/groups-v1-more.ts', 'lib/groups-message-actions.ts'],
  },
  'POST /api/v1/groups/messages': {
    description: 'Send a WhatsApp text to a phone from one of your numbers, without looking up the chat first: the 1:1 chat is opened (or created) and the message goes out through it.',
    body: {
      type: 'object',
      properties: {
        from: { ...ID, description: 'Id of the number that sends (GET /api/v1/groups/numbers).' },
        to: { type: 'string', maxLength: 40, description: 'Phone of the recipient with country code, 8 to 15 digits. "+", spaces and dashes are accepted.' },
        body: { type: 'string', minLength: 1, maxLength: 4096, description: 'Text of the message.' },
      },
      required: ['from', 'to', 'body'],
    },
  },
  'PATCH /api/v1/groups/chats/[id]': {
    description: 'Change a chat. Only the fields sent change.',
    body: {
      type: 'object',
      properties: {
        assignedTo: { ...NULLABLE_ID, description: 'User id, or null to unassign.' },
        status: { type: 'string', enum: ['open', 'closed'] },
        labelIds: { type: 'array', maxItems: 20, items: { type: 'string' }, description: 'Replaces the labels of the chat.' },
        name: { type: 'string', maxLength: 100, description: 'Group subject (changes it on WhatsApp) or the saved name of a 1:1 chat.' },
        description: { type: 'string', maxLength: 2000 },
        properties: { type: 'object', additionalProperties: true, description: 'Custom property values by property key.' },
        read: { type: 'boolean', enum: [true], description: 'true marks it read.' },
      },
    },
  },
  'POST /api/v1/groups/chats/[id]/members': {
    description: 'action add, remove, promote or demote the given phones in the group (the line must be an admin), or invite to get the invite link (revoke: true resets it first).',
    body: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'remove', 'promote', 'demote', 'invite'] },
        phones: { type: 'array', maxItems: 200, items: { type: 'string' }, description: 'Phone numbers in international format, digits only.' },
        revoke: { type: 'boolean', description: 'Only with invite.' },
      },
      required: ['action'],
    },
  },
  'POST /api/v1/groups/groups': {
    description: 'Create one WhatsApp group (name, phones...) or up to 50 (groups: [...]) from a WAHA or Evolution line.',
    body: {
      type: 'object',
      properties: {
        numberId: { ...ID, description: 'The line that creates the group.' },
        name: { type: 'string', maxLength: 100 },
        phones: { type: 'array', items: { type: 'string' }, description: 'Members, phone digits in international format.' },
        description: { type: 'string', maxLength: 2000 },
        admins: { type: 'array', items: { type: 'string' }, description: 'Phones among the members to make admins.' },
        labelIds: { type: 'array', items: { type: 'string' } },
        groups: {
          type: 'array',
          maxItems: 50,
          description: 'Several groups at once, each with its own fields; replaces the single-group fields.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', maxLength: 100 },
              phones: { type: 'array', items: { type: 'string' } },
              description: { type: 'string', maxLength: 2000 },
              admins: { type: 'array', items: { type: 'string' } },
              labelIds: { type: 'array', items: { type: 'string' } },
            },
            required: ['name'],
          },
        },
      },
      required: ['numberId'],
    },
  },
  'POST /api/v1/groups/hubspot/send': {
    description:
      'The "Send a webhook" action of a HubSpot workflow: sends text (with {{property}} placeholders) to the chats linked to the record, or to the 1:1 chat of a phone. Accepts the standard HubSpot workflow body (object, fields or inputFields) as well. text, to and line can also go in the query string.',
    body: {
      type: 'object',
      properties: {
        text: { type: 'string', maxLength: 4096, description: 'The message. message and body are accepted as aliases.' },
        message: { type: 'string', maxLength: 4096 },
        body: { type: 'string', maxLength: 4096 },
        companyId: { type: 'string', pattern: '^\\d{1,20}$' },
        dealId: { type: 'string', pattern: '^\\d{1,20}$' },
        contactId: { type: 'string', pattern: '^\\d{1,20}$' },
        objectId: { type: 'string', pattern: '^\\d{1,20}$', description: 'With objectType.' },
        objectType: { type: 'string', description: 'company, deal or contact (or a HubSpot object type id).' },
        phone: { type: 'string', description: 'Send to the 1:1 chat with this phone.' },
        to: { type: 'string', enum: ['all', 'groups', 'dm'], description: 'Which linked chats: all (default), only groups or only 1:1.' },
        line: { ...ID, description: 'Only chats on this line (lineId and numberId are aliases).' },
        callbackId: { type: 'string', maxLength: 100, description: 'Idempotency: the same callbackId never sends twice.' },
        object: { type: 'object', additionalProperties: true, description: 'Standard HubSpot body: objectId, objectType and properties.' },
        fields: { type: 'object', additionalProperties: true, description: 'Workflow input fields (inputFields is accepted too).' },
      },
      additionalProperties: true,
    },
    sources: ['lib/groups-hubspot-workflow.ts'],
  },
  'POST /api/v1/groups/recurring': {
    description: 'A message that repeats on a schedule to one or more chats of a line (only chats the key can see).',
    body: {
      type: 'object',
      properties: {
        numberId: { ...ID, description: 'The line; defaults to the line of the first chat.' },
        name: { type: 'string', maxLength: 120 },
        body: { type: 'string', maxLength: 4096 },
        media: LINES_MEDIA,
        poll: POLL,
        chatIds: { type: 'array', maxItems: 2000, items: { type: 'string' } },
        rule: RECURRENCE,
        timezone: { type: 'string', maxLength: 80, description: 'IANA time zone (default UTC).' },
        endsAt: { type: ['string', 'null'], maxLength: 40 },
        perMinute: PER_MINUTE,
      },
      required: ['chatIds', 'rule'],
    },
  },
  'POST /api/v1/groups/tickets': {
    description: 'Open a ticket on a chat (or return the open one for that message).',
    body: {
      type: 'object',
      properties: {
        chatId: ID,
        messageId: { ...ID, description: 'The message the ticket comes from.' },
        title: { type: 'string', maxLength: 200 },
        priority: TICKET_PRIORITY,
      },
      required: ['chatId'],
    },
  },
  'PATCH /api/v1/groups/tickets/[id]': {
    body: {
      type: 'object',
      properties: {
        title: { type: 'string', maxLength: 200 },
        status: { type: 'string', enum: ['open', 'in_progress', 'resolved', 'closed'] },
        priority: TICKET_PRIORITY,
        assigneeId: NULLABLE_ID,
      },
    },
  },
  'POST /api/v1/groups/tasks': {
    description: 'Create a task on a chat (and optionally a message). It also shows in the CRM tasks.',
    body: {
      type: 'object',
      properties: {
        chatId: ID,
        messageId: { ...ID, description: 'The message the task comes from.' },
        title: { type: 'string', maxLength: 200 },
        notes: { type: 'string', maxLength: 4000 },
        dueAt: { type: 'string', description: 'ISO date and time.' },
        ownerId: ID,
        priority: { type: 'string', enum: ['', 'low', 'medium', 'high'] },
        unlessReply: { type: 'boolean', description: 'Complete it on its own if the chat writes before the due time.' },
      },
      required: ['chatId'],
    },
  },
  'PATCH /api/v1/groups/tasks/[id]': {
    body: {
      type: 'object',
      properties: {
        title: { type: 'string', maxLength: 200 },
        notes: { type: 'string', maxLength: 4000 },
        dueAt: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        ownerId: NULLABLE_ID,
        done: { type: 'boolean' },
        priority: { type: 'string', enum: ['', 'low', 'medium', 'high'] },
      },
    },
  },
};

export const HAND_SCHEMAS = {
  ...LINES_SCHEMAS,
  'GET /api/groups/chats/[id]/track': {
    description: 'Track issues linked to the chat (customer requests from WhatsApp), with their status. Only issues of Track teams you can open.',
  },
  'DELETE /api/groups/chats/[id]/track': {
    description: 'Unlink a Track issue from the chat (removes the customer request; the issue stays in Track).',
    query: { type: 'object', properties: { requestId: { ...ID, description: 'requestId of the linked issue, from GET.' } }, required: ['requestId'] },
  },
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
  'POST /api/crm/email-settings/personal/image': {
    description: 'Upload an image for your own email signature (multipart): pass files: [{ field: "file", filename, contentType, base64 }] in args. PNG, JPG, GIF or WebP, up to 1 MB. Returns { url, filename }; put ![text](url) in the signature and save it with PATCH /api/crm/email-settings/personal.',
    body: { type: 'object', properties: {}, additionalProperties: true },
  },
  'POST /api/crm/emails/images': {
    description: 'Upload an image for the body of an email written from a record (multipart): pass files: [{ field: "file", filename, contentType, base64 }] and recordType (contact, company, deal or ticket) and recordId in args. PNG, JPG, GIF or WebP, up to 1 MB, up to 5 per email. Returns { url, filename }; put ![text](url) in the body and send it with POST /api/crm/emails (bodyFormat "md") from that same record.',
    body: {
      type: 'object',
      properties: { recordType: { type: 'string', enum: ['contact', 'company', 'deal', 'ticket'] }, recordId: { type: 'string', maxLength: 64 } },
      required: ['recordType', 'recordId'],
      additionalProperties: true,
    },
  },
};
