import type { Client } from '@libsql/client';
import { baseline } from './baseline';
import { pickHandle } from './handles';
import { stripSyncedChildren, syncedChildren } from '../docs-synced-refs';
import type { DocsBlock } from '../docs-types';
import { workspaceTeamsUp } from './workspace-migrations';
import { shopUp } from './shop-migration';
import { hiringUp } from './hiring-migration';
import { peopleUp } from './people-migration';
import { booksUp } from './books-migration';
import { signUp } from './sign-migration';
import { formsUp } from './forms-migration';
import { sendUp } from './send-migration';
import { callsUp } from './calls-migration';
import { inboxLinesPerfUp } from './inbox-lines-perf-migration';
import { inboxUp, inboxWhatsappUp } from './inbox-migration';
import { WA_LIVE_MESSAGE_TRIGGERS, WA_LIVE_TRIGGERS } from './wa-live-triggers';
import { fewerReadsUp } from './fewer-reads-migration';
import { ACTIVITY_DATE_TABLES, ACTIVITY_DATE_TRIGGERS, activityDateTriggersSql, activityDatesUpdateSql } from '../crm-activity-dates';
import { MIGRATION_FILES } from './migration-files.generated';

/**
 * Migraciones versionadas. Cada una corre una sola vez por base y queda
 * registrada en schema_migrations. Reglas:
 * - Nunca editar ni reordenar una migración ya publicada: agregar una nueva.
 * - Deben tolerar correr en paralelo (varias instancias serverless arrancando a
 *   la vez): usar IF NOT EXISTS y `addColumn`, que ignora "duplicate column".
 * - Para reconstruir tablas (cambiar CHECK/UNIQUE) usar `client.migrate([...])`,
 *   que corre el batch con foreign keys apagadas (un DROP TABLE con FK
 *   prendidas cascadea borrando las tablas hijas).
 */
export interface Migration {
  id: string;
  up(client: Client): Promise<void>;
}

async function addColumn(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export const MIGRATIONS: Migration[] = [
  { id: '001_baseline', up: baseline },
  {
    // Track: dueño del proyecto. Antes solo había team_id y los proyectos
    // personales eran visibles para todos los usuarios sin team.
    id: '002_track_project_owner',
    async up(client) {
      await addColumn(
        client,
        'ALTER TABLE track_projects ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE CASCADE',
      );
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_track_projects_owner ON track_projects(owner_id, team_id, status, name)',
      );
      // Backfill: proyectos de team → owner del team; personales → creador del
      // primer issue. Los que no se pueden atribuir quedan NULL (invisibles)
      // en vez de compartidos con todos.
      await client.execute(
        `UPDATE track_projects SET owner_id = (SELECT owner_id FROM teams WHERE teams.id = track_projects.team_id)
         WHERE owner_id IS NULL AND team_id IS NOT NULL`,
      );
      await client.execute(
        `UPDATE track_projects SET owner_id = (
           SELECT creator_id FROM track_issues WHERE track_issues.project_id = track_projects.id
           ORDER BY created_at ASC LIMIT 1)
         WHERE owner_id IS NULL AND team_id IS NULL`,
      );
    },
  },
  {
    // Rate limit compartido entre instancias (lib/rate-limit.ts).
    id: '003_rate_limits',
    async up(client) {
      await client.execute(
        `CREATE TABLE IF NOT EXISTS rate_limits (
           key TEXT NOT NULL,
           window_start INTEGER NOT NULL,
           count INTEGER NOT NULL DEFAULT 0,
           expires_at INTEGER NOT NULL,
           PRIMARY KEY (key, window_start)
         )`,
      );
      await client.execute('CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits(expires_at)');
    },
  },
  {
    // API keys: quién la creó (member de un team) para listar/revocar por persona.
    id: '004_api_keys_created_by',
    async up(client) {
      await addColumn(client, 'ALTER TABLE api_keys ADD COLUMN created_by TEXT');
      await client.execute('UPDATE api_keys SET created_by = user_id WHERE created_by IS NULL');
    },
  },
  {
    // Handle público por usuario: los links de Cal pasan a ser /book/<handle>/<slug>.
    // Antes eran /book/<slug> y el slug solo era único por usuario: todos los
    // "30min" apuntaban al primer usuario que lo creó.
    id: '005_user_handles',
    async up(client) {
      await addColumn(client, 'ALTER TABLE users ADD COLUMN handle TEXT');
      await client.execute(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_handle ON users(handle) WHERE handle IS NOT NULL',
      );
      const rows = (await client.execute('SELECT id, email FROM users WHERE handle IS NULL ORDER BY created_at ASC')).rows;
      const taken = new Set(
        (await client.execute('SELECT handle FROM users WHERE handle IS NOT NULL')).rows.map((r) => String(r.handle)),
      );
      for (const r of rows) {
        const handle = pickHandle(String(r.email), taken);
        taken.add(handle);
        await client.execute({
          sql: 'UPDATE users SET handle = ? WHERE id = ? AND handle IS NULL',
          args: [handle, String(r.id)],
        });
      }
    },
  },
  {
    // Cal: link de gestión para el invitado (cancelar/reprogramar), host siempre
    // explícito y un índice único que impide dos reservas del mismo host a la
    // misma hora (carreras entre requests simultáneas).
    id: '006_booking_manage_and_uniqueness',
    async up(client) {
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN manage_token TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN rescheduled_from TEXT');
      const missing = (await client.execute('SELECT id FROM calendar_bookings WHERE manage_token IS NULL')).rows;
      for (const r of missing) {
        await client.execute({
          sql: 'UPDATE calendar_bookings SET manage_token = ? WHERE id = ? AND manage_token IS NULL',
          args: [crypto.randomUUID().replace(/-/g, ''), String(r.id)],
        });
      }
      await client.execute(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_bookings_manage ON calendar_bookings(manage_token)',
      );
      await client.execute(
        `UPDATE calendar_bookings SET host_user_id = (
           SELECT user_id FROM calendar_event_types e WHERE e.id = calendar_bookings.event_type_id)
         WHERE host_user_id IS NULL`,
      );
      try {
        await client.execute(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_bookings_host_slot
           ON calendar_bookings(host_user_id, starts_at) WHERE status = 'confirmed'`,
        );
      } catch {
        // Si ya hay duplicados históricos el índice no se puede crear; la
        // verificación en createBooking sigue protegiendo los nuevos.
      }
    },
  },
  {
    // Cal ↔ Google Calendar: id del evento creado en el calendario del host y
    // link de la reunión (Google Meet) generado.
    id: '007_booking_google_event',
    async up(client) {
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN google_event_id TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN meeting_url TEXT');
    },
  },
  {
    // Webhooks salientes del workspace (Cal, Link…) y su registro de entregas.
    id: '008_webhooks',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS webhooks (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          url TEXT NOT NULL,
          events TEXT NOT NULL DEFAULT '[]',
          secret TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_webhooks_user ON webhooks(user_id, active);
        CREATE TABLE IF NOT EXISTS webhook_deliveries (
          id TEXT PRIMARY KEY,
          webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
          event TEXT NOT NULL,
          payload TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
          attempts INTEGER NOT NULL DEFAULT 0,
          response_code INTEGER,
          last_error TEXT,
          next_attempt_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          delivered_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due ON webhook_deliveries(status, next_attempt_at);
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_hook ON webhook_deliveries(webhook_id, created_at DESC);
      `);
    },
  },
  {
    // Link: dominios propios. El slug pasa de ser único global a único por
    // dominio (NULL = dominio por defecto). Cambiar un UNIQUE de columna exige
    // reconstruir la tabla: se hace con client.migrate (foreign keys apagadas,
    // así el DROP no borra los clicks en cascada) y solo si sigue el UNIQUE viejo.
    id: '009_link_domains',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS link_domains (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          hostname TEXT NOT NULL UNIQUE,
          verified INTEGER NOT NULL DEFAULT 0,
          verified_at TEXT,
          root_url TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_link_domains_user ON link_domains(user_id);
      `);
      const current = await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'links'");
      const sql = String(current.rows[0]?.sql ?? '');
      if (sql && !/domain_id/.test(sql)) {
        const cols =
          'id, user_id, slug, url, title, tags, password_hash, expires_at, max_clicks, archived, redirect_type, utm_source, utm_medium, utm_campaign, og_title, og_description, og_image, clicks, created_at, updated_at';
        await client.migrate([
          `CREATE TABLE links_new (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            domain_id TEXT REFERENCES link_domains(id),
            slug TEXT NOT NULL,
            url TEXT NOT NULL,
            title TEXT,
            tags TEXT NOT NULL DEFAULT '[]',
            password_hash TEXT,
            expires_at TEXT,
            max_clicks INTEGER,
            archived INTEGER NOT NULL DEFAULT 0,
            redirect_type INTEGER NOT NULL DEFAULT 302,
            utm_source TEXT,
            utm_medium TEXT,
            utm_campaign TEXT,
            og_title TEXT,
            og_description TEXT,
            og_image TEXT,
            clicks INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          )`,
          `INSERT INTO links_new (${cols}) SELECT ${cols} FROM links`,
          'DROP TABLE links',
          'ALTER TABLE links_new RENAME TO links',
          'CREATE INDEX IF NOT EXISTS idx_links_user ON links(user_id, created_at DESC)',
        ]);
      }
      await client.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_links_domain_slug ON links(COALESCE(domain_id, ''), slug)",
      );
    },
  },
  {
    // Link-in-bio: página pública /@handle con los links elegidos.
    id: '010_link_bio',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS link_bio (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          bio TEXT NOT NULL DEFAULT '',
          avatar_url TEXT,
          published INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`);
      await addColumn(client, 'ALTER TABLE links ADD COLUMN bio_position INTEGER');
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_links_bio ON links(user_id, bio_position) WHERE bio_position IS NOT NULL',
      );
    },
  },
  {
    // Idioma del invitado: los emails de Cal (confirmación, recordatorio,
    // cancelación) salen en el idioma en que reservó.
    id: '011_booking_locale',
    async up(client) {
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN locale TEXT NOT NULL DEFAULT 'en'");
    },
  },
  {
    // CRM: el trigger task_due lo dispara el cron cuando la tarea vence (antes
    // se disparaba al crearla). Las tareas ya vencidas quedan marcadas como
    // disparadas para no generar una avalancha en el primer tick.
    id: '012_crm_task_due_fired',
    async up(client) {
      await addColumn(client, 'ALTER TABLE crm_activities ADD COLUMN due_fired_at TEXT');
      await client.execute(
        `UPDATE crm_activities SET due_fired_at = datetime('now')
         WHERE type = 'task' AND due_at IS NOT NULL AND due_at <= datetime('now') AND due_fired_at IS NULL`,
      );
      await client.execute(
        `CREATE INDEX IF NOT EXISTS idx_crm_activities_due_pending ON crm_activities(due_at)
         WHERE type = 'task' AND done = 0 AND due_fired_at IS NULL`,
      );
    },
  },  {
    // CRM ↔ suite: la actividad "meeting" sabe de qué reserva de Cal viene y la
    // nota de chat de qué conversación (para actualizarlas, no duplicarlas).
    id: '013_crm_activity_sources',
    async up(client) {
      await addColumn(client, 'ALTER TABLE crm_activities ADD COLUMN booking_id TEXT');
      await addColumn(client, 'ALTER TABLE crm_activities ADD COLUMN chat_conversation_id TEXT');
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_crm_activities_booking ON crm_activities(user_id, booking_id) WHERE booking_id IS NOT NULL',
      );
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_crm_activities_chat ON crm_activities(user_id, chat_conversation_id) WHERE chat_conversation_id IS NOT NULL',
      );
    },
  },
  {
    // Feedback de usuarios y visitantes (ideas, bugs). user_id es opcional:
    // el formulario público acepta envíos sin cuenta.
    id: '014_feedback',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS feedback (
          id TEXT PRIMARY KEY,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          email TEXT,
          kind TEXT NOT NULL CHECK (kind IN ('idea', 'bug', 'other')),
          product TEXT NOT NULL CHECK (product IN ('link', 'crm', 'cal', 'track', 'chat', 'docs', 'site', 'other')),
          message TEXT NOT NULL,
          page_url TEXT,
          user_agent TEXT,
          status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'done')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at DESC)');
    },
  },
  {
    // AI: consumo de tokens por workspace (user_id = dueño del workspace) y
    // feature. Base de la cuota mensual gratis y de la facturación en la nube.
    id: '015_ai_usage',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS ai_usage (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          feature TEXT NOT NULL,
          model TEXT NOT NULL,
          input_tokens INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON ai_usage(user_id, created_at)');
    },
  },
  {
    // Chat: bot_source admite 'ai'. Las bases nuevas tienen un CHECK que no se
    // puede alterar: se reconstruye la tabla reescribiendo solo el CHECK del
    // SQL original (conserva columnas agregadas por otras migraciones). Las
    // bases viejas (columna agregada por ALTER, sin CHECK) no necesitan nada.
    id: '015_ai_chat_bot_source',
    async up(client) {
      const current = await client.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'chat_widgets'",
      );
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /CHECK\s*\(\s*bot_source\s+IN\s*\(\s*'canned'\s*,\s*'docs'\s*\)\s*\)/i;
      if (!sql || !check.test(sql)) return;
      const newSql = sql
        .replace(check, "CHECK (bot_source IN ('canned', 'docs', 'ai'))")
        .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?chat_widgets["`]?/i, 'CREATE TABLE chat_widgets_new');
      const cols = (await client.execute('PRAGMA table_info(chat_widgets)')).rows
        .map((r) => `"${String(r.name)}"`)
        .join(', ');
      const indexes = (
        await client.execute(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'chat_widgets' AND sql IS NOT NULL",
        )
      ).rows.map((r) => String(r.sql));
      await client.migrate([
        'DROP TABLE IF EXISTS chat_widgets_new',
        newSql,
        `INSERT INTO chat_widgets_new (${cols}) SELECT ${cols} FROM chat_widgets`,
        'DROP TABLE chat_widgets',
        'ALTER TABLE chat_widgets_new RENAME TO chat_widgets',
        ...indexes,
      ]);
    },
  },
  {
    // Roadmap: ítems (ideas/bugs) que salen del feedback y de las
    // conversaciones de soporte, sus señales (de dónde vino cada pedido) y los
    // votos públicos (uno por IP hasheada por ítem).
    id: '016_roadmap_items_signals_votes',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS roadmap_items (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          product TEXT NOT NULL DEFAULT 'other',
          kind TEXT NOT NULL DEFAULT 'idea' CHECK (kind IN ('idea', 'bug')),
          status TEXT NOT NULL DEFAULT 'proposed'
            CHECK (status IN ('proposed', 'planned', 'in_progress', 'done', 'declined')),
          votes INTEGER NOT NULL DEFAULT 0,
          is_public INTEGER NOT NULL DEFAULT 0,
          shipped_changelog_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_roadmap_items_status ON roadmap_items(status, votes DESC)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS roadmap_signals (
          id TEXT PRIMARY KEY,
          item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('feedback', 'chat')),
          source_id TEXT NOT NULL,
          excerpt TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_roadmap_signals_item ON roadmap_signals(item_id, created_at DESC)');
      await client.execute(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_roadmap_signals_source ON roadmap_signals(source, source_id)',
      );
      await client.execute(`
        CREATE TABLE IF NOT EXISTS roadmap_votes (
          item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
          ip_hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (item_id, ip_hash)
        )`);
    },
  },
  {
    // Roadmap público inicial: lo que ya está en el plan de trabajo (no promesas
    // nuevas). Ids fijos para que sea idempotente; después se edita desde el admin.
    id: '016_roadmap_seed',
    async up(client) {
      const now = new Date().toISOString();
      const items: Array<[string, string, string, string, string]> = [
        ['rm_seed_agents', 'Agents: AI agents that answer in Chat and take actions', 'Agents with instructions, knowledge (Docs, URLs) and tools across the suite (CRM, Cal, Track), with human handoff.', 'other', 'in_progress'],
        ['rm_seed_flow', 'Flow: visual automations across every app', 'An open-source n8n/Zapier: triggers from every product, webhooks, schedules, conditions, delays, HTTP and AI steps.', 'other', 'in_progress'],
        ['rm_seed_notes', 'Notes: quick notes, notebooks and search', 'An Evernote-style app for personal notes, with tags, pinning, checklists and full-text search.', 'other', 'planned'],
        ['rm_seed_board', 'Board: an infinite whiteboard', 'A Miro-style canvas to sketch, plan and share boards by link.', 'other', 'planned'],
        ['rm_seed_robots', 'Robots: browser automations', 'Record steps in the browser and run them on a schedule or from Flow.', 'other', 'planned'],
        ['rm_seed_crm_email', 'CRM: automatic Gmail sync, templates and open/click tracking', 'Emails sync in the background, templates with variables, and opens and clicks on the contact timeline.', 'crm', 'planned'],
        ['rm_seed_crm_sequences', 'CRM: follow-up sequences', 'Multi-step email and task sequences that stop when the contact replies or books a meeting.', 'crm', 'planned'],
        ['rm_seed_crm_quotes', 'CRM: products, line items and quotes', 'A product catalog, line items on deals and a public quote page your customer can accept.', 'crm', 'planned'],
        ['rm_seed_track_tasks', 'Track: inline tasks, checkboxes and drag & drop', 'Add tasks inline or with C, check them off, edit in place and drag across the board. Plus a My tasks view.', 'track', 'done'],
        ['rm_seed_chat_ai', 'Chat: AI bot that answers from your public docs', 'Answers every visitor message until a teammate replies, and hands off when unsure.', 'chat', 'done'],
      ];
      for (const [id, title, description, product, status] of items) {
        await client.execute({
          sql: `INSERT OR IGNORE INTO roadmap_items (id, title, description, product, kind, status, votes, is_public, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'idea', ?, 0, 1, ?, ?)`,
          args: [id, title, description, product, status, now, now],
        });
      }
    },
  },
  {
    // Flow: automatizaciones visuales (grafo de nodos) entre las apps y
    // servicios externos. user_id = workspace (dueño). Ver lib/flow*.ts.
    id: '017_flow_tables',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_flows (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          enabled INTEGER NOT NULL DEFAULT 0,
          graph TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
          version INTEGER NOT NULL DEFAULT 1,
          trigger_type TEXT,
          trigger_event TEXT,
          next_run_at TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_flows_user ON flow_flows(user_id, updated_at)');
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_flow_flows_trigger ON flow_flows(user_id, enabled, trigger_type, trigger_event)',
      );
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_flow_flows_schedule ON flow_flows(trigger_type, enabled, next_run_at)',
      );
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_runs (
          id TEXT PRIMARY KEY,
          flow_id TEXT NOT NULL REFERENCES flow_flows(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          trigger_type TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'success', 'failed', 'waiting')),
          input TEXT NOT NULL DEFAULT '{}',
          context TEXT NOT NULL DEFAULT '{}',
          error TEXT,
          chain_depth INTEGER NOT NULL DEFAULT 0,
          chain_seen TEXT NOT NULL DEFAULT '[]',
          step_count INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          created_at TEXT NOT NULL,
          started_at TEXT,
          finished_at TEXT
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_runs_flow ON flow_runs(flow_id, created_at DESC)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_runs_status ON flow_runs(status, created_at)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_steps (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
          node_id TEXT NOT NULL,
          node_type TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('running', 'success', 'failed', 'skipped', 'waiting')),
          input TEXT,
          output TEXT,
          error TEXT,
          started_at TEXT NOT NULL,
          finished_at TEXT
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_steps_run ON flow_steps(run_id, started_at)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_jobs (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL REFERENCES flow_runs(id) ON DELETE CASCADE,
          node_id TEXT NOT NULL,
          run_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          payload TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_jobs_due ON flow_jobs(run_at)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_jobs_run ON flow_jobs(run_id)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_webhooks (
          id TEXT PRIMARY KEY,
          flow_id TEXT NOT NULL REFERENCES flow_flows(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          node_id TEXT NOT NULL,
          token TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          UNIQUE (flow_id, node_id)
        )`);
    },
  },
  {
    // Feedback: 'flow' como producto. Mismo rebuild que 015_ai_chat_bot_source
    // (reescribe solo el CHECK y conserva columnas, filas e índices).
    id: '017_flow_feedback_product',
    async up(client) {
      const current = await client.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'feedback'",
      );
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /CHECK\s*\(\s*product\s+IN\s*\(([^)]*)\)\s*\)/i;
      const m = check.exec(sql);
      if (!sql || !m || /'flow'/.test(m[1])) return;
      const newSql = sql
        .replace(check, `CHECK (product IN (${m[1].trim()}, 'flow'))`)
        .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?feedback["`]?/i, 'CREATE TABLE feedback_new');
      const cols = (await client.execute('PRAGMA table_info(feedback)')).rows
        .map((r) => `"${String(r.name)}"`)
        .join(', ');
      const indexes = (
        await client.execute(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'feedback' AND sql IS NOT NULL",
        )
      ).rows.map((r) => String(r.sql));
      await client.migrate([
        'DROP TABLE IF EXISTS feedback_new',
        newSql,
        `INSERT INTO feedback_new (${cols}) SELECT ${cols} FROM feedback`,
        'DROP TABLE feedback',
        'ALTER TABLE feedback_new RENAME TO feedback',
        ...indexes,
      ]);
    },
  },
  {
    // Flow salió: el ítem del roadmap pasa a "hecho".
    id: '017_flow_roadmap_done',
    async up(client) {
      await client.execute(
        "UPDATE roadmap_items SET status = 'done', updated_at = datetime('now') WHERE id = 'rm_seed_flow' AND status = 'in_progress'",
      );
    },
  },
  {
    // Notes: notas personales (por persona dentro del workspace), con libretas,
    // tags (JSON), fijadas, papelera y link público opcional.
    id: '018_notes_core',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_notebooks (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_note_notebooks_owner ON note_notebooks(workspace_id, person_id, name)',
      );
      await client.execute(`
        CREATE TABLE IF NOT EXISTS notes (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          notebook_id TEXT REFERENCES note_notebooks(id) ON DELETE SET NULL,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '[]',
          body_text TEXT NOT NULL DEFAULT '',
          tags TEXT NOT NULL DEFAULT '[]',
          pinned INTEGER NOT NULL DEFAULT 0,
          source_url TEXT,
          share_token TEXT UNIQUE,
          trashed_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_notes_owner ON notes(workspace_id, person_id, trashed_at, updated_at DESC)',
      );
      await client.execute('CREATE INDEX IF NOT EXISTS idx_notes_notebook ON notes(notebook_id)');
    },
  },
  {
    // Búsqueda full-text de Notes con FTS5 (libsql la trae en modo archivo y en
    // Turso). Si el motor no la soporta, la migración no falla: lib/notes.ts
    // detecta que falta notes_fts y cae a LIKE.
    id: '018_notes_fts',
    async up(client) {
      try {
        await client.execute(
          "CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(note_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2')",
        );
      } catch {
        return;
      }
      await client.execute(`
        CREATE TRIGGER IF NOT EXISTS notes_fts_ai AFTER INSERT ON notes BEGIN
          INSERT INTO notes_fts (note_id, title, body) VALUES (new.id, new.title, new.body_text);
        END`);
      await client.execute(`
        CREATE TRIGGER IF NOT EXISTS notes_fts_au AFTER UPDATE OF title, body_text ON notes BEGIN
          DELETE FROM notes_fts WHERE note_id = old.id;
          INSERT INTO notes_fts (note_id, title, body) VALUES (new.id, new.title, new.body_text);
        END`);
      await client.execute(`
        CREATE TRIGGER IF NOT EXISTS notes_fts_ad AFTER DELETE ON notes BEGIN
          DELETE FROM notes_fts WHERE note_id = old.id;
        END`);
      // Notas previas (si las hubiera) entran al índice.
      await client.execute(
        'INSERT INTO notes_fts (note_id, title, body) SELECT id, title, body_text FROM notes WHERE id NOT IN (SELECT note_id FROM notes_fts)',
      );
    },
  },
  {
    // Board: pizarras del workspace (visibles para el team). La escena de
    // Excalidraw va como JSON con versión para last-write-wins con chequeo.
    id: '018_board_core',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS boards (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          name TEXT NOT NULL,
          scene TEXT NOT NULL DEFAULT '',
          scene_bytes INTEGER NOT NULL DEFAULT 0,
          thumbnail TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          share_token TEXT UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_boards_workspace ON boards(workspace_id, updated_at DESC)');
    },
  },
  {
    // Feedback: Notes y Board como productos. Se saca el CHECK de `product`
    // (la validación vive en zod, FEEDBACK_PRODUCTS) para que sumar productos
    // no exija reconstruir la tabla cada vez. Mismo método que 015.
    id: '018_notes_feedback_products',
    async up(client) {
      const current = await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'feedback'");
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /\s*CHECK\s*\(\s*product\s+IN\s*\([^)]*\)\s*\)/i;
      if (!sql || !check.test(sql)) return;
      const newSql = sql
        .replace(check, '')
        .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?feedback["`]?/i, 'CREATE TABLE feedback_new');
      const cols = (await client.execute('PRAGMA table_info(feedback)')).rows.map((r) => `"${String(r.name)}"`).join(', ');
      const indexes = (
        await client.execute(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'feedback' AND sql IS NOT NULL",
        )
      ).rows.map((r) => String(r.sql));
      await client.migrate([
        'DROP TABLE IF EXISTS feedback_new',
        newSql,
        `INSERT INTO feedback_new (${cols}) SELECT ${cols} FROM feedback`,
        'DROP TABLE feedback',
        'ALTER TABLE feedback_new RENAME TO feedback',
        ...indexes,
      ]);
    },
  },
  {
    // Notes y Board salieron: sus ítems del roadmap pasan a "hecho".
    id: '018_notes_board_roadmap_done',
    async up(client) {
      await client.execute(
        "UPDATE roadmap_items SET status = 'done', updated_at = datetime('now') WHERE id IN ('rm_seed_notes', 'rm_seed_board') AND status IN ('planned', 'in_progress')",
      );
    },
  },
  {
    // Agents: agentes de AI con instrucciones, conocimiento y herramientas de
    // la suite. user_id = workspace (dueño). Ver lib/agents*.ts.
    id: '019_agents_tables',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          emoji TEXT NOT NULL DEFAULT '',
          instructions TEXT NOT NULL DEFAULT '',
          welcome_message TEXT NOT NULL DEFAULT '',
          model TEXT,
          temperature REAL NOT NULL DEFAULT 0.3,
          knowledge TEXT NOT NULL DEFAULT '{}',
          tools TEXT NOT NULL DEFAULT '{}',
          handoff TEXT NOT NULL DEFAULT '{}',
          guardrails TEXT NOT NULL DEFAULT '{}',
          enabled INTEGER NOT NULL DEFAULT 1,
          public_handle TEXT UNIQUE,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_agents_user ON agents(user_id, updated_at)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS agent_knowledge_urls (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          url TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ok', 'error')),
          error TEXT,
          fetched_at TEXT,
          created_at TEXT NOT NULL,
          UNIQUE (agent_id, url)
        )`);
      await client.execute(`
        CREATE TABLE IF NOT EXISTS agent_conversations (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel TEXT NOT NULL CHECK (channel IN ('playground', 'public', 'api', 'chat')),
          chat_conversation_id TEXT UNIQUE,
          visitor_key TEXT,
          title TEXT NOT NULL DEFAULT '',
          handed_off INTEGER NOT NULL DEFAULT 0,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_agent_conversations_agent ON agent_conversations(agent_id, updated_at DESC)',
      );
      await client.execute(`
        CREATE TABLE IF NOT EXISTS agent_messages (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
          role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
          content TEXT NOT NULL,
          run_id TEXT,
          created_at TEXT NOT NULL
        )`);
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_agent_messages_conversation ON agent_messages(conversation_id, created_at)',
      );
      await client.execute(`
        CREATE TABLE IF NOT EXISTS agent_tool_calls (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
          run_id TEXT NOT NULL,
          tool TEXT NOT NULL,
          input TEXT NOT NULL DEFAULT '{}',
          output TEXT,
          error TEXT,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        )`);
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_agent_tool_calls_conversation ON agent_tool_calls(conversation_id, created_at)',
      );
      await client.execute(`
        CREATE TABLE IF NOT EXISTS agent_feedback (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
          message_id TEXT NOT NULL UNIQUE,
          rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
          note TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_agent_feedback_agent ON agent_feedback(agent_id, created_at)');
    },
  },
  {
    // Chat: un widget puede delegar en un agente (bot_source = 'agent' +
    // agent_id). Mismo rebuild seguro que 015_ai_chat_bot_source: reescribe solo
    // el CHECK conservando columnas, filas e índices (client.migrate apaga las
    // FKs durante el batch, así no se borran conversaciones en cascada).
    id: '019_agents_chat_widget_agent',
    async up(client) {
      const current = await client.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'chat_widgets'",
      );
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /CHECK\s*\(\s*bot_source\s+IN\s*\(([^)]*)\)\s*\)/i;
      const m = check.exec(sql);
      if (sql && m && !/'agent'/.test(m[1])) {
        const newSql = sql
          .replace(check, `CHECK (bot_source IN (${m[1].trim()}, 'agent'))`)
          .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?chat_widgets["`]?/i, 'CREATE TABLE chat_widgets_new');
        const cols = (await client.execute('PRAGMA table_info(chat_widgets)')).rows
          .map((r) => `"${String(r.name)}"`)
          .join(', ');
        const indexes = (
          await client.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'chat_widgets' AND sql IS NOT NULL",
          )
        ).rows.map((r) => String(r.sql));
        await client.migrate([
          'DROP TABLE IF EXISTS chat_widgets_new',
          newSql,
          `INSERT INTO chat_widgets_new (${cols}) SELECT ${cols} FROM chat_widgets`,
          'DROP TABLE chat_widgets',
          'ALTER TABLE chat_widgets_new RENAME TO chat_widgets',
          ...indexes,
        ]);
      }
      const hasAgentId = (await client.execute('PRAGMA table_info(chat_widgets)')).rows.some(
        (r) => String(r.name) === 'agent_id',
      );
      if (!hasAgentId) {
        try {
          await client.execute('ALTER TABLE chat_widgets ADD COLUMN agent_id TEXT');
        } catch (err) {
          // Otra instancia migrando a la vez ya la agregó.
          if (!/duplicate column/i.test(String(err))) throw err;
        }
      }
    },
  },
  {
    // Feedback: 'agents' como producto (mismo rebuild que 017_flow_feedback_product).
    id: '019_agents_feedback_product',
    async up(client) {
      const current = await client.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'feedback'",
      );
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /CHECK\s*\(\s*product\s+IN\s*\(([^)]*)\)\s*\)/i;
      const m = check.exec(sql);
      if (!sql || !m || /'agents'/.test(m[1])) return;
      const newSql = sql
        .replace(check, `CHECK (product IN (${m[1].trim()}, 'agents'))`)
        .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?feedback["`]?/i, 'CREATE TABLE feedback_new');
      const cols = (await client.execute('PRAGMA table_info(feedback)')).rows
        .map((r) => `"${String(r.name)}"`)
        .join(', ');
      const indexes = (
        await client.execute(
          "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'feedback' AND sql IS NOT NULL",
        )
      ).rows.map((r) => String(r.sql));
      await client.migrate([
        'DROP TABLE IF EXISTS feedback_new',
        newSql,
        `INSERT INTO feedback_new (${cols}) SELECT ${cols} FROM feedback`,
        'DROP TABLE feedback',
        'ALTER TABLE feedback_new RENAME TO feedback',
        ...indexes,
      ]);
    },
  },
  {
    // Agents salió: su ítem del roadmap pasa a "hecho".
    id: '019_agents_roadmap_done',
    async up(client) {
      await client.execute(
        "UPDATE roadmap_items SET status = 'done', updated_at = datetime('now') WHERE id = 'rm_seed_agents' AND status IN ('planned', 'in_progress')",
      );
    },
  },
  {
    // Robots: automatizaciones de navegador (RPA) que corren en un Chromium
    // aislado (Vercel Sandbox o runner local). user_id = workspace (dueño).
    // robot_usage mide minutos por mes (cuota); robot_runtime guarda el id
    // del snapshot del sandbox. Ver lib/robots*.ts.
    id: '020_robots_tables',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robots (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          steps TEXT NOT NULL DEFAULT '[]',
          inputs TEXT NOT NULL DEFAULT '[]',
          enabled INTEGER NOT NULL DEFAULT 1,
          schedule TEXT,
          next_run_at TEXT,
          timeout_sec INTEGER NOT NULL DEFAULT 120,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robots_user ON robots(user_id, updated_at)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robots_schedule ON robots(enabled, next_run_at)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_runs (
          id TEXT PRIMARY KEY,
          robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'success', 'failed')),
          trigger TEXT NOT NULL DEFAULT 'manual',
          input TEXT NOT NULL DEFAULT '{}',
          output TEXT NOT NULL DEFAULT '{}',
          error TEXT,
          logs TEXT NOT NULL DEFAULT '[]',
          screenshots TEXT NOT NULL DEFAULT '[]',
          backend TEXT,
          created_by TEXT,
          locked_until TEXT,
          created_at TEXT NOT NULL,
          started_at TEXT,
          finished_at TEXT,
          duration_ms INTEGER
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robot_runs_robot ON robot_runs(robot_id, created_at)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robot_runs_user ON robot_runs(user_id, status, created_at)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_usage (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          month TEXT NOT NULL,
          runs INTEGER NOT NULL DEFAULT 0,
          ms INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, month)
        )`);
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_runtime (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
    },
  },
  {
    // Robots salió: su ítem del roadmap pasa a "hecho".
    id: '020_robots_roadmap_done',
    async up(client) {
      await client.execute(
        "UPDATE roadmap_items SET status = 'done', updated_at = datetime('now') WHERE id = 'rm_seed_robots' AND status IN ('planned', 'in_progress')",
      );
    },
  },
  {
    // CRM email (bloque 2): sync incremental de Gmail, threads, tracking de
    // aperturas/clicks, templates/snippets y secuencias.
    id: '021_crm_email_sales',
    async up(client) {
      for (const sql of [
        "ALTER TABLE crm_emails ADD COLUMN message_id TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE crm_emails ADD COLUMN in_reply_to TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE crm_emails ADD COLUMN cc_emails TEXT NOT NULL DEFAULT ''",
        'ALTER TABLE crm_emails ADD COLUMN person_id TEXT',
        'ALTER TABLE crm_emails ADD COLUMN activity_id TEXT',
        'ALTER TABLE crm_emails ADD COLUMN tracking_token TEXT',
        'ALTER TABLE crm_emails ADD COLUMN open_count INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE crm_emails ADD COLUMN click_count INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE crm_emails ADD COLUMN first_opened_at TEXT',
        'ALTER TABLE crm_emails ADD COLUMN last_opened_at TEXT',
        'ALTER TABLE crm_emails ADD COLUMN replied_at TEXT',
        'ALTER TABLE crm_emails ADD COLUMN enrollment_id TEXT',
        'ALTER TABLE crm_emails ADD COLUMN step_id TEXT',
      ]) {
        await addColumn(client, sql);
      }
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_crm_emails_thread ON crm_emails(user_id, thread_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_emails_tracking ON crm_emails(tracking_token) WHERE tracking_token IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_crm_emails_step ON crm_emails(step_id) WHERE step_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS crm_email_contacts (
          email_id TEXT NOT NULL REFERENCES crm_emails(id) ON DELETE CASCADE,
          contact_id TEXT NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          PRIMARY KEY (email_id, contact_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_email_contacts_contact ON crm_email_contacts(user_id, contact_id);
        INSERT OR IGNORE INTO crm_email_contacts (email_id, contact_id, user_id)
          SELECT id, contact_id, user_id FROM crm_emails;

        CREATE TABLE IF NOT EXISTS crm_email_sync (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          history_id TEXT,
          status TEXT NOT NULL DEFAULT 'idle',
          error TEXT,
          last_sync_at TEXT,
          last_full_sync_at TEXT,
          locked_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, person_id)
        );
        INSERT OR IGNORE INTO crm_email_sync (user_id, person_id)
          SELECT user_id, user_id FROM integrations WHERE provider = 'gmail';

        CREATE TABLE IF NOT EXISTS crm_email_events (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          email_id TEXT NOT NULL REFERENCES crm_emails(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          url TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_email_events_email ON crm_email_events(email_id, kind, created_at);

        CREATE TABLE IF NOT EXISTS crm_email_settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          tracking_enabled INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS crm_email_unsubscribes (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, email)
        );

        CREATE TABLE IF NOT EXISTS crm_email_templates (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT,
          kind TEXT NOT NULL DEFAULT 'template',
          name TEXT NOT NULL,
          subject TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_email_templates_user ON crm_email_templates(user_id, kind, name);

        CREATE TABLE IF NOT EXISTS crm_sequences (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT,
          name TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          window_start TEXT NOT NULL DEFAULT '09:00',
          window_end TEXT NOT NULL DEFAULT '17:00',
          business_days INTEGER NOT NULL DEFAULT 1,
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_sequences_user ON crm_sequences(user_id, archived, updated_at DESC);

        CREATE TABLE IF NOT EXISTS crm_sequence_steps (
          id TEXT PRIMARY KEY,
          sequence_id TEXT NOT NULL REFERENCES crm_sequences(id) ON DELETE CASCADE,
          position INTEGER NOT NULL DEFAULT 0,
          type TEXT NOT NULL,
          wait_days INTEGER NOT NULL DEFAULT 0,
          template_id TEXT,
          subject TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          new_thread INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_crm_sequence_steps_seq ON crm_sequence_steps(sequence_id, position);

        CREATE TABLE IF NOT EXISTS crm_sequence_enrollments (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          sequence_id TEXT NOT NULL REFERENCES crm_sequences(id) ON DELETE CASCADE,
          contact_id TEXT NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
          sender_id TEXT NOT NULL,
          enrolled_by TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          exit_reason TEXT,
          current_step INTEGER NOT NULL DEFAULT 0,
          next_run_at TEXT,
          thread_id TEXT NOT NULL DEFAULT '',
          last_message_id TEXT NOT NULL DEFAULT '',
          thread_subject TEXT NOT NULL DEFAULT '',
          locked_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          finished_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_crm_seq_enroll_due ON crm_sequence_enrollments(status, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_crm_seq_enroll_contact ON crm_sequence_enrollments(user_id, contact_id, status);
        CREATE INDEX IF NOT EXISTS idx_crm_seq_enroll_seq ON crm_sequence_enrollments(sequence_id, status);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_seq_enroll_live ON crm_sequence_enrollments(sequence_id, contact_id)
          WHERE status IN ('active', 'paused');
      `);
    },
  },
  {
    // Email de ventas del CRM salió: sus ítems del roadmap pasan a "hecho".
    id: '021_crm_email_roadmap_done',
    async up(client) {
      await client.execute(
        "UPDATE roadmap_items SET status = 'done', updated_at = datetime('now') WHERE id IN ('rm_seed_crm_email', 'rm_seed_crm_sequences') AND status IN ('planned', 'in_progress')",
      );
    },
  },
  {
    // CRM — modelo de datos nivel HubSpot (bloque 3): asociaciones
    // many-to-many con primaria (deal↔company, contact↔company con label),
    // jerarquía de empresas, tags, productos, line items, quotes,
    // multi-moneda y presets de import. crm_contacts.company_id queda como
    // espejo de la empresa primaria (compatibilidad). Ver lib/crm-assoc.ts.
    id: '022_crm_model_tables',
    async up(client) {
      await addColumn(client, 'ALTER TABLE crm_companies ADD COLUMN parent_company_id TEXT');
      await addColumn(client, 'ALTER TABLE crm_deals ADD COLUMN amount_override INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_crm_companies_parent ON crm_companies(user_id, parent_company_id);

        CREATE TABLE IF NOT EXISTS crm_contact_companies (
          contact_id TEXT NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
          company_id TEXT NOT NULL REFERENCES crm_companies(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          is_primary INTEGER NOT NULL DEFAULT 0,
          label TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (contact_id, company_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_contact_companies_company ON crm_contact_companies(company_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_contact_companies_primary
          ON crm_contact_companies(contact_id) WHERE is_primary = 1;

        CREATE TABLE IF NOT EXISTS crm_deal_companies (
          deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
          company_id TEXT NOT NULL REFERENCES crm_companies(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          is_primary INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (deal_id, company_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_deal_companies_company ON crm_deal_companies(company_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_deal_companies_primary
          ON crm_deal_companies(deal_id) WHERE is_primary = 1;

        CREATE TABLE IF NOT EXISTS crm_tags (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT 'crm',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_tags_name ON crm_tags(user_id, name COLLATE NOCASE);

        CREATE TABLE IF NOT EXISTS crm_record_tags (
          tag_id TEXT NOT NULL REFERENCES crm_tags(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entity TEXT NOT NULL CHECK (entity IN ('contact', 'company', 'deal')),
          record_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (tag_id, entity, record_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_record_tags_record ON crm_record_tags(user_id, entity, record_id);

        CREATE TRIGGER IF NOT EXISTS trg_crm_contacts_del_tags AFTER DELETE ON crm_contacts BEGIN
          DELETE FROM crm_record_tags WHERE entity = 'contact' AND record_id = OLD.id;
        END;
        CREATE TRIGGER IF NOT EXISTS trg_crm_companies_del_tags AFTER DELETE ON crm_companies BEGIN
          DELETE FROM crm_record_tags WHERE entity = 'company' AND record_id = OLD.id;
        END;
        CREATE TRIGGER IF NOT EXISTS trg_crm_deals_del_tags AFTER DELETE ON crm_deals BEGIN
          DELETE FROM crm_record_tags WHERE entity = 'deal' AND record_id = OLD.id;
        END;

        CREATE TABLE IF NOT EXISTS crm_settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          base_currency TEXT NOT NULL DEFAULT 'USD',
          quote_accept_moves_deal INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS crm_exchange_rates (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          currency TEXT NOT NULL,
          rate REAL NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, currency)
        );

        CREATE TABLE IF NOT EXISTS crm_products (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          sku TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          price REAL NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'USD',
          recurring TEXT NOT NULL DEFAULT 'none' CHECK (recurring IN ('none', 'monthly', 'yearly')),
          tax_pct REAL NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_products_user ON crm_products(user_id, active, name);

        CREATE TABLE IF NOT EXISTS crm_line_items (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
          product_id TEXT REFERENCES crm_products(id) ON DELETE SET NULL,
          name TEXT NOT NULL,
          sku TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          quantity REAL NOT NULL DEFAULT 1,
          unit_price REAL NOT NULL DEFAULT 0,
          discount_pct REAL NOT NULL DEFAULT 0,
          tax_pct REAL NOT NULL DEFAULT 0,
          recurring TEXT NOT NULL DEFAULT 'none',
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_line_items_deal ON crm_line_items(deal_id, position);

        CREATE TABLE IF NOT EXISTS crm_quotes (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
          number TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'draft'
            CHECK (status IN ('draft', 'sent', 'accepted', 'declined', 'expired')),
          token TEXT NOT NULL UNIQUE,
          currency TEXT NOT NULL DEFAULT 'USD',
          items TEXT NOT NULL DEFAULT '[]',
          subtotal REAL NOT NULL DEFAULT 0,
          discount_total REAL NOT NULL DEFAULT 0,
          tax_total REAL NOT NULL DEFAULT 0,
          total REAL NOT NULL DEFAULT 0,
          expires_at TEXT,
          terms TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          sender_name TEXT NOT NULL DEFAULT '',
          sender_email TEXT NOT NULL DEFAULT '',
          sender_company TEXT NOT NULL DEFAULT '',
          recipient_name TEXT NOT NULL DEFAULT '',
          recipient_email TEXT NOT NULL DEFAULT '',
          recipient_company TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          sent_at TEXT,
          accepted_at TEXT,
          declined_at TEXT,
          signer_name TEXT NOT NULL DEFAULT '',
          signer_ip_hash TEXT NOT NULL DEFAULT '',
          decline_reason TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_quotes_user ON crm_quotes(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_quotes_deal ON crm_quotes(deal_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_import_presets (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entity TEXT NOT NULL,
          name TEXT NOT NULL,
          mapping TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_import_presets_user ON crm_import_presets(user_id, entity, name);
      `);

      // Backfill contact ↔ company: la empresa actual pasa a ser la primaria
      // (solo si la empresa es del mismo workspace).
      await client.execute(`
        INSERT OR IGNORE INTO crm_contact_companies (contact_id, company_id, user_id, is_primary, label, created_at)
        SELECT c.id, c.company_id, c.user_id, 1, '', c.created_at
        FROM crm_contacts c
        JOIN crm_companies co ON co.id = c.company_id AND co.user_id = c.user_id
        WHERE c.company_id IS NOT NULL`);

      // Backfill deal ↔ company. Si algún día existió crm_deals.company_id se
      // usa como primaria; si no, la empresa del primer contacto vinculado.
      // Las empresas de los demás contactos quedan asociadas (no primarias),
      // igual que las mostraba la ficha de empresa hasta ahora.
      const dealCols = (await client.execute('PRAGMA table_info(crm_deals)')).rows.map((r) => String(r.name));
      if (dealCols.includes('company_id')) {
        await client.execute(`
          INSERT OR IGNORE INTO crm_deal_companies (deal_id, company_id, user_id, is_primary)
          SELECT d.id, d.company_id, d.user_id, 1 FROM crm_deals d
          JOIN crm_companies co ON co.id = d.company_id AND co.user_id = d.user_id
          WHERE d.company_id IS NOT NULL`);
      }
      await client.execute(`
        INSERT OR IGNORE INTO crm_deal_companies (deal_id, company_id, user_id, is_primary)
        SELECT d.id, c.company_id, d.user_id, 1
        FROM crm_deals d
        JOIN crm_contacts c ON c.id = (
          SELECT dc.contact_id FROM crm_deal_contacts dc
          JOIN crm_contacts cc ON cc.id = dc.contact_id
          JOIN crm_companies cco ON cco.id = cc.company_id AND cco.user_id = cc.user_id
          WHERE dc.deal_id = d.id
          ORDER BY dc.rowid LIMIT 1)
        WHERE NOT EXISTS (SELECT 1 FROM crm_deal_companies x WHERE x.deal_id = d.id AND x.is_primary = 1)`);
      await client.execute(`
        INSERT OR IGNORE INTO crm_deal_companies (deal_id, company_id, user_id, is_primary)
        SELECT DISTINCT d.id, c.company_id, d.user_id, 0
        FROM crm_deals d
        JOIN crm_deal_contacts dc ON dc.deal_id = d.id
        JOIN crm_contacts c ON c.id = dc.contact_id
        JOIN crm_companies co ON co.id = c.company_id AND co.user_id = d.user_id`);
    },
  },
  {
    // Productos, line items y quotes salieron: su ítem del roadmap pasa a "hecho".
    id: '022_crm_model_roadmap_done',
    async up(client) {
      await client.execute(
        "UPDATE roadmap_items SET status = 'done', updated_at = datetime('now') WHERE id = 'rm_seed_crm_quotes' AND status IN ('planned', 'in_progress')",
      );
    },
  },
  {
    // CRM bloque 4: formularios (hosted + embed), envíos y lead scoring.
    id: '023_crm_forms_scoring',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_forms (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          slug TEXT,
          token TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
          fields TEXT NOT NULL DEFAULT '[]',
          settings TEXT NOT NULL DEFAULT '{}',
          submission_count INTEGER NOT NULL DEFAULT 0,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_forms_slug ON crm_forms(slug) WHERE slug IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_crm_forms_user ON crm_forms(user_id, status, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_form_submissions (
          id TEXT PRIMARY KEY,
          form_id TEXT NOT NULL REFERENCES crm_forms(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
          contact_created INTEGER NOT NULL DEFAULT 0,
          data TEXT NOT NULL DEFAULT '{}',
          utm TEXT NOT NULL DEFAULT '{}',
          page_url TEXT NOT NULL DEFAULT '',
          referrer TEXT NOT NULL DEFAULT '',
          ip_hash TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_form_submissions_form ON crm_form_submissions(form_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_form_submissions_contact ON crm_form_submissions(user_id, contact_id, created_at);

        CREATE TABLE IF NOT EXISTS crm_score_rules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL CHECK (kind IN ('property', 'activity')),
          config TEXT NOT NULL DEFAULT '{}',
          points INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1,
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_score_rules_user ON crm_score_rules(user_id, position);

        CREATE TABLE IF NOT EXISTS crm_score_state (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          last_full_run TEXT
        );
      `);
      await addColumn(client, 'ALTER TABLE crm_contacts ADD COLUMN score INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE crm_contacts ADD COLUMN score_breakdown TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, 'ALTER TABLE crm_contacts ADD COLUMN score_updated_at TEXT');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_crm_contacts_score ON crm_contacts(user_id, score)');
    },
  },
  {
    // CRM bloque 5: visibilidad por owner, equipos de venta, scopes de API
    // keys, round-robin de leads y cuotas.
    id: '023_crm_teams_visibility',
    async up(client) {
      await addColumn(client, "ALTER TABLE crm_settings ADD COLUMN member_visibility TEXT NOT NULL DEFAULT 'all'");
      // '*' = todos los scopes: las keys existentes siguen funcionando igual.
      await addColumn(client, "ALTER TABLE api_keys ADD COLUMN scopes TEXT NOT NULL DEFAULT '*'");
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_sales_teams (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_sales_teams_user ON crm_sales_teams(user_id, name);

        CREATE TABLE IF NOT EXISTS crm_sales_team_members (
          team_id TEXT NOT NULL REFERENCES crm_sales_teams(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          PRIMARY KEY (team_id, person_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_sales_team_members_person ON crm_sales_team_members(user_id, person_id);

        CREATE TABLE IF NOT EXISTS crm_assignment_rules (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          enabled INTEGER NOT NULL DEFAULT 0,
          sources TEXT NOT NULL DEFAULT '[]',
          pool TEXT NOT NULL DEFAULT '[]',
          cursor INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS crm_member_availability (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          available INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, person_id)
        );

        CREATE TABLE IF NOT EXISTS crm_assignment_history (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          contact_id TEXT REFERENCES crm_contacts(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT '',
          method TEXT NOT NULL DEFAULT 'round_robin',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_assignment_history_user ON crm_assignment_history(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_quotas (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          metric TEXT NOT NULL CHECK (metric IN ('won_value', 'won_count', 'meetings')),
          period TEXT NOT NULL CHECK (period IN ('month', 'quarter')),
          target REAL NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_quotas_unique ON crm_quotas(user_id, person_id, metric, period);
      `);
    },
  },
  {
    // Docs: orden manual entre hermanos del árbol de páginas y ajustes de
    // página persistidos (texto chico / ancho completo). position NULL = sin
    // orden manual (se ordena como antes, por updated_at).
    id: '024_docs_page_layout',
    async up(client) {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN position INTEGER');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN small_text INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN full_width INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Flow: credenciales por workspace (cifradas con AES-256-GCM, ver
    // lib/flow-credentials.ts). Las usan los nodos de integraciones y Robots.
    id: '026_flow_credentials',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_credentials (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          data TEXT NOT NULL,
          hint TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_credentials_name ON flow_credentials(user_id, name)');
    },
  },
  {
    // Flow: historial de versiones (un snapshot del grafo por guardado), flow
    // de error, re-ejecución desde un paso y sub-flows.
    id: '026_flow_versions_errors',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_versions (
          id TEXT PRIMARY KEY,
          flow_id TEXT NOT NULL REFERENCES flow_flows(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          version INTEGER NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          graph TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_versions_flow ON flow_versions(flow_id, created_at DESC)');
      await addColumn(client, 'ALTER TABLE flow_flows ADD COLUMN error_flow_id TEXT');
      await addColumn(client, 'ALTER TABLE flow_runs ADD COLUMN rerun_of TEXT');
      await addColumn(client, 'ALTER TABLE flow_runs ADD COLUMN parent_run_id TEXT');
    },
  },
  {
    // Robots: sesión guardada (cookies + localStorage cifrados) entre corridas.
    id: '026_robot_sessions',
    async up(client) {
      await addColumn(client, 'ALTER TABLE robots ADD COLUMN persist_session INTEGER NOT NULL DEFAULT 0');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_sessions (
          robot_id TEXT PRIMARY KEY REFERENCES robots(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          data TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
    },
  },
  {
    // Docs → centro de ayuda: `published` (página web pública en /h/<handle>/<slug>)
    // separado de `is_public` (que pasa a significar "la IA del Chat puede
    // leerla"). slug estable por workspace + feedback "¿Te sirvió?".
    id: '025_docs_help_center',
    async up(client) {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN published INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN slug TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN published_at TEXT');
      await client.executeMultiple(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_docs_pages_slug ON docs_pages(user_id, slug) WHERE slug IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_docs_pages_published ON docs_pages(user_id, published, archived);
        CREATE TABLE IF NOT EXISTS docs_feedback (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          helpful INTEGER NOT NULL CHECK (helpful IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_docs_feedback_page ON docs_feedback(page_id, helpful);
      `);
    },
  },
  {
    // Docs: rol de los shares (ver / editar) para invitar miembros.
    id: '025_docs_share_roles',
    async up(client) {
      await addColumn(client, "ALTER TABLE docs_shares ADD COLUMN role TEXT NOT NULL DEFAULT 'view'");
    },
  },
  {
    // Docs: historial de versiones (snapshots al guardar, con tope por página).
    id: '025_docs_versions',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_versions (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          title TEXT NOT NULL DEFAULT '',
          icon TEXT,
          content TEXT NOT NULL DEFAULT '[]',
          kind TEXT NOT NULL DEFAULT 'auto' CHECK (kind IN ('auto', 'manual', 'restore')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_docs_versions_page ON docs_versions(page_id, created_at DESC);
      `);
    },
  },
  {
    // Chat: notas internas (mensajes de agente que el visitante nunca ve),
    // tags de conversación, macros (acciones en canned responses) y la
    // pestaña de ayuda del widget (artículos publicados de Docs).
    id: '025_chat_inbox_tools',
    async up(client) {
      await addColumn(client, 'ALTER TABLE chat_messages ADD COLUMN is_note INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE chat_canned_responses ADD COLUMN actions TEXT NOT NULL DEFAULT '{}'");
      await addColumn(client, 'ALTER TABLE chat_widgets ADD COLUMN help_enabled INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS chat_conversation_tags (
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          tag TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (conversation_id, tag)
        );
        CREATE INDEX IF NOT EXISTS idx_chat_conversation_tags_tag ON chat_conversation_tags(tag, conversation_id);
      `);
    },
  },
  // ---------- Cal (fase D9) ----------
  {
    // Cal: horarios reutilizables (nombre, zona, horas semanales) asignables a
    // tipos de evento + excepciones por fecha. No destructiva: la
    // disponibilidad por evento (calendar_availability) queda intacta; cada
    // conjunto distinto de reglas de un usuario pasa a un horario y el evento
    // apunta a él. El más usado queda como horario por defecto.
    id: '027_cal_schedules',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS calendar_schedules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_schedules_user ON calendar_schedules(user_id, is_default DESC, name);

        CREATE TABLE IF NOT EXISTS calendar_schedule_rules (
          id TEXT PRIMARY KEY,
          schedule_id TEXT NOT NULL REFERENCES calendar_schedules(id) ON DELETE CASCADE,
          day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_schedule_rules_schedule ON calendar_schedule_rules(schedule_id, day_of_week);

        -- start_time/end_time NULL = día no disponible; con horas, reemplazan
        -- las horas semanales de esa fecha (puede haber varios rangos).
        CREATE TABLE IF NOT EXISTS calendar_schedule_overrides (
          id TEXT PRIMARY KEY,
          schedule_id TEXT NOT NULL REFERENCES calendar_schedules(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          start_time TEXT,
          end_time TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_schedule_overrides_schedule ON calendar_schedule_overrides(schedule_id, date);
      `);
      await addColumn(
        client,
        'ALTER TABLE calendar_event_types ADD COLUMN schedule_id TEXT REFERENCES calendar_schedules(id) ON DELETE SET NULL',
      );

      const users = (
        await client.execute(
          `SELECT DISTINCT e.user_id FROM calendar_event_types e
           WHERE e.schedule_id IS NULL
             AND EXISTS (SELECT 1 FROM calendar_availability a WHERE a.event_type_id = e.id)
             AND NOT EXISTS (SELECT 1 FROM calendar_schedules s WHERE s.user_id = e.user_id)`,
        )
      ).rows.map((r) => String(r.user_id));
      for (const userId of users) {
        const tzRow = (await client.execute({ sql: 'SELECT timezone FROM calendar_users WHERE user_id = ?', args: [userId] }))
          .rows[0];
        const tz = tzRow ? String(tzRow.timezone) : 'UTC';
        const rules = (
          await client.execute({
            sql: `SELECT e.id AS event_type_id, e.title, a.day_of_week, a.start_time, a.end_time
                  FROM calendar_event_types e JOIN calendar_availability a ON a.event_type_id = e.id
                  WHERE e.user_id = ? AND e.schedule_id IS NULL
                  ORDER BY e.created_at, e.id, a.day_of_week, a.start_time, a.end_time`,
            args: [userId],
          })
        ).rows;
        // Firma de cada evento = sus reglas ordenadas; eventos con la misma
        // firma comparten horario.
        const byEvent = new Map<string, { title: string; rules: Array<[number, string, string]> }>();
        for (const r of rules) {
          const key = String(r.event_type_id);
          const entry = byEvent.get(key) ?? { title: String(r.title), rules: [] };
          entry.rules.push([Number(r.day_of_week), String(r.start_time), String(r.end_time)]);
          byEvent.set(key, entry);
        }
        const groups = new Map<string, { title: string; rules: Array<[number, string, string]>; events: string[] }>();
        for (const [eventId, entry] of byEvent) {
          const sig = JSON.stringify(entry.rules);
          const g = groups.get(sig) ?? { title: entry.title, rules: entry.rules, events: [] };
          g.events.push(eventId);
          groups.set(sig, g);
        }
        const ordered = [...groups.values()].sort((a, b) => b.events.length - a.events.length);
        for (let i = 0; i < ordered.length; i++) {
          const g = ordered[i];
          const scheduleId = crypto.randomUUID();
          await client.execute({
            sql: 'INSERT INTO calendar_schedules (id, user_id, name, timezone, is_default) VALUES (?, ?, ?, ?, ?)',
            args: [scheduleId, userId, i === 0 ? 'Horario principal' : g.title.slice(0, 80), tz, i === 0 ? 1 : 0],
          });
          for (const [dow, start, end] of g.rules) {
            await client.execute({
              sql: 'INSERT INTO calendar_schedule_rules (id, schedule_id, day_of_week, start_time, end_time) VALUES (?, ?, ?, ?, ?)',
              args: [crypto.randomUUID(), scheduleId, dow, start, end],
            });
          }
          for (const eventId of g.events) {
            await client.execute({
              sql: 'UPDATE calendar_event_types SET schedule_id = ? WHERE id = ? AND schedule_id IS NULL',
              args: [scheduleId, eventId],
            });
          }
        }
      }
    },
  },
  {
    // Cal: workflows de recordatorio por tipo de evento. Cada paso manda un
    // email (invitado o anfitrión) offset_min minutos antes (<0) o después
    // (>0) del inicio. Las corridas se programan por reserva y las despacha
    // el cron de recordatorios.
    id: '027_cal_workflows',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS calendar_workflow_steps (
          id TEXT PRIMARY KEY,
          event_type_id TEXT NOT NULL REFERENCES calendar_event_types(id) ON DELETE CASCADE,
          position INTEGER NOT NULL DEFAULT 0,
          recipient TEXT NOT NULL CHECK (recipient IN ('guest', 'host')),
          offset_min INTEGER NOT NULL,
          subject TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_workflow_steps_event ON calendar_workflow_steps(event_type_id, position);

        CREATE TABLE IF NOT EXISTS calendar_workflow_runs (
          id TEXT PRIMARY KEY,
          step_id TEXT NOT NULL REFERENCES calendar_workflow_steps(id) ON DELETE CASCADE,
          booking_id TEXT NOT NULL REFERENCES calendar_bookings(id) ON DELETE CASCADE,
          send_at TEXT NOT NULL,
          sent_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (step_id, booking_id)
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_workflow_runs_due ON calendar_workflow_runs(sent_at, send_at);
        CREATE INDEX IF NOT EXISTS idx_calendar_workflow_runs_booking ON calendar_workflow_runs(booking_id);
      `);
    },
  },
  {
    // Cal: cobro con Stripe Checkout. Clave secreta del workspace cifrada
    // (lib/secret-box.ts), precio por tipo de evento y reservas 'pending'
    // (hold sin pagar que vence). Agregar 'pending' al CHECK de status exige
    // reconstruir calendar_bookings: se copia el CREATE actual de
    // sqlite_master (conserva las columnas agregadas con ALTER) y sus índices.
    id: '027_cal_payments',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS calendar_payment_settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          stripe_secret_key TEXT NOT NULL DEFAULT '',
          stripe_webhook_secret TEXT NOT NULL DEFAULT '',
          webhook_token TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
      await addColumn(client, 'ALTER TABLE calendar_event_types ADD COLUMN price_cents INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE calendar_event_types ADD COLUMN currency TEXT NOT NULL DEFAULT 'usd'");
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'none'");
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN hold_expires_at TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN stripe_session_id TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN amount_cents INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN currency TEXT NOT NULL DEFAULT ''");

      const tableSql = async () =>
        String(
          (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'calendar_bookings'"))
            .rows[0]?.sql ?? '',
        );
      const sql = await tableSql();
      if (sql && !/'pending'/.test(sql)) {
        const createNew = sql
          .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?calendar_bookings["`]?/i, 'CREATE TABLE calendar_bookings_new')
          .replace(
            /CHECK\s*\(\s*status\s+IN\s*\(([^)]*)\)\s*\)/i,
            (_m, list: string) => `CHECK (status IN (${list}, 'pending'))`,
          );
        const indexes = (
          await client.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'calendar_bookings' AND sql IS NOT NULL",
          )
        ).rows.map((r) =>
          String(r.sql).replace(
            /^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i,
            (_m, u?: string) => `CREATE ${u ?? ''}INDEX IF NOT EXISTS `,
          ),
        );
        try {
          await client.migrate([
            'DROP TABLE IF EXISTS calendar_bookings_new',
            createNew,
            'INSERT INTO calendar_bookings_new SELECT * FROM calendar_bookings',
            'DROP TABLE calendar_bookings',
            'ALTER TABLE calendar_bookings_new RENAME TO calendar_bookings',
            ...indexes,
          ]);
        } catch (err) {
          // Otra instancia ya reconstruyó la tabla (carrera al arrancar).
          if (!/'pending'/.test(await tableSql())) throw err;
        }
      }
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_calendar_bookings_pending ON calendar_bookings(status, hold_expires_at)',
      );
    },
  },
  // ---------- Track d9 (027_track_*) ----------
  {
    // Track: labels del workspace (workspace_id = team activo o, en el
    // workspace personal, el id del dueño). Los labels libres que ya tenían
    // los issues (JSON en track_issues.labels) se copian como labels del
    // workspace, deduplicados por nombre; el JSON del issue se conserva y solo
    // se reescriben los ids para apuntar al label del workspace.
    id: '027_track_labels',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_labels (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#666666',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_track_labels_name ON track_labels(workspace_id, name COLLATE NOCASE);
      `);
      const rows = (
        await client.execute(
          `SELECT i.id, i.labels, COALESCE(p.team_id, p.owner_id) AS ws
           FROM track_issues i JOIN track_projects p ON p.id = i.project_id
           WHERE i.labels IS NOT NULL AND i.labels != '[]' AND COALESCE(p.team_id, p.owner_id) IS NOT NULL`,
        )
      ).rows;
      const byName = new Map<string, { id: string; name: string; color: string }>();
      const existing = (await client.execute('SELECT id, workspace_id, name, color FROM track_labels')).rows;
      for (const r of existing) {
        byName.set(`${r.workspace_id}\u0000${String(r.name).toLowerCase()}`, {
          id: String(r.id),
          name: String(r.name),
          color: String(r.color),
        });
      }
      const usedIds = new Set(existing.map((r) => String(r.id)));
      for (const r of rows) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(r.labels));
        } catch {
          continue;
        }
        if (!Array.isArray(parsed)) continue;
        const ws = String(r.ws);
        const next: Array<{ id: string; name: string; color: string }> = [];
        for (const l of parsed as Array<Record<string, unknown>>) {
          const name = String(l?.name ?? '').trim().slice(0, 50);
          if (!name) continue;
          const key = `${ws}\u0000${name.toLowerCase()}`;
          let label = byName.get(key);
          if (!label) {
            const raw = typeof l.id === 'string' && l.id && !usedIds.has(l.id) ? l.id : crypto.randomUUID();
            label = { id: raw, name, color: typeof l.color === 'string' && l.color ? l.color.slice(0, 20) : '#666666' };
            await client.execute({
              sql: 'INSERT OR IGNORE INTO track_labels (id, workspace_id, name, color) VALUES (?, ?, ?, ?)',
              args: [label.id, ws, label.name, label.color],
            });
            usedIds.add(label.id);
            byName.set(key, label);
          }
          if (!next.some((x) => x.id === label!.id)) next.push(label);
        }
        await client.execute({
          sql: 'UPDATE track_issues SET labels = ? WHERE id = ?',
          args: [JSON.stringify(next), String(r.id)],
        });
      }
    },
  },
  {
    // Track: integración con GitHub por webhook (sin GitHub App). Un webhook
    // por workspace: secreto cifrado (lib/secret-box), repos aceptados y qué
    // hacer al abrir / mergear un PR. track_issue_links guarda PRs y commits
    // vinculados a issues.
    id: '027_track_github',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_github (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL UNIQUE,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          secret TEXT NOT NULL,
          repos TEXT NOT NULL DEFAULT '[]',
          on_pr_open TEXT NOT NULL DEFAULT 'in_progress',
          on_pr_merge TEXT NOT NULL DEFAULT 'done',
          last_delivery_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS track_issue_links (
          id TEXT PRIMARY KEY,
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('pr', 'commit')),
          repo TEXT NOT NULL,
          ref TEXT NOT NULL,
          url TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          state TEXT NOT NULL DEFAULT 'open',
          branch TEXT,
          author TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (issue_id, kind, repo, ref)
        );
        CREATE INDEX IF NOT EXISTS idx_track_issue_links_issue ON track_issue_links(issue_id, created_at DESC);
      `);
    },
  },
  {
    // Track: triage. Issues creados desde afuera (API, Chat, Flow, GitHub)
    // entran a una cola por proyecto si el proyecto tiene triage activo.
    id: '027_track_triage',
    async up(client) {
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN triage_enabled INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE track_issues ADD COLUMN source TEXT NOT NULL DEFAULT 'app'");
      await addColumn(client, 'ALTER TABLE track_issues ADD COLUMN triage INTEGER NOT NULL DEFAULT 0');
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_track_issues_triage ON track_issues(project_id, triage, created_at DESC)',
      );
    },
  },
  {
    // Track: el color de los labels se pinta en style={{ background }}; antes
    // se aceptaba cualquier string (p. ej. url(...)). Los que no son hex
    // vuelven al gris por defecto, en track_labels y en la copia de cada issue.
    id: '028_track_label_colors',
    async up(client) {
      const isHex = (c: unknown) => typeof c === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim());
      const labels = (await client.execute('SELECT id, color FROM track_labels')).rows;
      for (const r of labels) {
        if (isHex(r.color)) continue;
        await client.execute({ sql: "UPDATE track_labels SET color = '#666666' WHERE id = ?", args: [String(r.id)] });
      }
      const issues = (
        await client.execute("SELECT id, labels FROM track_issues WHERE labels IS NOT NULL AND labels != '[]'")
      ).rows;
      for (const r of issues) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(r.labels));
        } catch {
          continue;
        }
        if (!Array.isArray(parsed)) continue;
        const list = parsed as Array<Record<string, unknown>>;
        if (list.every((l) => isHex(l?.color))) continue;
        const next = list.map((l) => (isHex(l?.color) ? l : { ...l, color: '#666666' }));
        await client.execute({
          sql: 'UPDATE track_issues SET labels = ? WHERE id = ?',
          args: [JSON.stringify(next), String(r.id)],
        });
      }
    },
  },
  {
    // Link: segmentación por país/dispositivo, A/B y deep links (JSON en la
    // misma fila del link: el redirect sigue siendo una sola query), origen de
    // cada visita (link | qr) y variante servida, escaneos QR separados y
    // estilo de QR por link (tabla aparte: el logo no viaja en el hot path).
    // Índice (link_id, ts, source) para el dashboard del workspace.
    id: '027_link_targeting_qr',
    async up(client) {
      await addColumn(client, 'ALTER TABLE links ADD COLUMN targeting TEXT');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN qr_scans INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE clicks ADD COLUMN source TEXT NOT NULL DEFAULT 'link'");
      await addColumn(client, 'ALTER TABLE clicks ADD COLUMN variant TEXT');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_clicks_link_ts_source ON clicks(link_id, ts, source);
        CREATE TABLE IF NOT EXISTS link_qr_styles (
          link_id TEXT PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          fg TEXT NOT NULL DEFAULT '#000000',
          bg TEXT NOT NULL DEFAULT '#ffffff',
          dots TEXT NOT NULL DEFAULT 'square',
          logo TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
    },
  },
  {
    // Cal: el índice único (host, inicio) cubre también los holds 'pending',
    // así dos reservas pagas simultáneas al mismo horario no llegan las dos a
    // Checkout. Antes se liberan los holds vencidos y los que ya chocan con
    // una reserva confirmada u otro hold (queda el más viejo). El DROP y el
    // CREATE van en una transacción: si hay duplicados históricos entre
    // confirmadas, queda el índice anterior.
    id: '028_cal_pending_slot',
    async up(client) {
      const ts = new Date().toISOString();
      await client.execute({
        sql: `UPDATE calendar_bookings SET status = 'cancelled', payment_status = 'expired', cancel_reason = 'payment_expired'
              WHERE status = 'pending' AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?`,
        args: [ts],
      });
      await client.execute(
        `UPDATE calendar_bookings SET status = 'cancelled', cancel_reason = 'slot_taken'
         WHERE status = 'pending' AND host_user_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM calendar_bookings o
           WHERE o.host_user_id = calendar_bookings.host_user_id AND o.starts_at = calendar_bookings.starts_at
             AND o.id != calendar_bookings.id
             AND (o.status = 'confirmed' OR (o.status = 'pending' AND o.rowid < calendar_bookings.rowid)))`,
      );
      try {
        await client.batch(
          [
            'DROP INDEX IF EXISTS idx_calendar_bookings_host_slot',
            `CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_bookings_host_slot
             ON calendar_bookings(host_user_id, starts_at) WHERE status IN ('confirmed', 'pending')`,
          ],
          'write',
        );
      } catch {
        // Duplicados históricos entre confirmadas: queda el índice anterior.
      }
    },
  },
  {
    // Link: TXT de propiedad por dominio propio (anti-squatting y anti-takeover
    // de CNAME colgante). Los ya verificados no lo necesitan.
    id: '028_link_domain_verify_token',
    async up(client) {
      await addColumn(client, 'ALTER TABLE link_domains ADD COLUMN verify_token TEXT');
    },
  },
  {
    // Track: igual que 028_track_label_colors para proyectos y statuses (su
    // color también se pinta en style={{ background }}): lo que no es hex
    // vuelve al color por defecto.
    id: '029_track_project_status_colors',
    async up(client) {
      const isHex = (c: unknown) => typeof c === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim());
      for (const [table, fallback] of [
        ['track_projects', '#000000'],
        ['track_statuses', '#666666'],
      ] as const) {
        const rows = (await client.execute(`SELECT id, color FROM ${table}`)).rows;
        for (const r of rows) {
          if (r.color === null || isHex(r.color)) continue;
          await client.execute({ sql: `UPDATE ${table} SET color = ? WHERE id = ?`, args: [fallback, String(r.id)] });
        }
      }
    },
  },
  {
    // Track: child_count (subconsulta por fila), el borrado de subtasks y la
    // lista de hijos filtran por parent_id; sin índice era un scan completo.
    id: '029_track_issues_parent_index',
    async up(client) {
      await client.execute('CREATE INDEX IF NOT EXISTS idx_track_issues_parent ON track_issues(parent_id)');
    },
  },
  {
    // Track: el progreso de los cycles (listCyclesWithProgress) cuenta issues
    // por cycle_id y status; sin índice cada subconsulta recorría toda la
    // tabla (de todos los workspaces). También lo usa el ON DELETE SET NULL.
    id: '030_track_issues_cycle_index',
    async up(client) {
      await client.execute('CREATE INDEX IF NOT EXISTS idx_track_issues_cycle ON track_issues(cycle_id, status_id)');
    },
  },
  {
    // Cal: los pasos de workflow que fallan siempre (email que el proveedor
    // rechaza) dejan de reintentarse después de unos intentos; sin contador
    // ocupaban el lote del cron y frenaban los envíos de toda la instancia.
    id: '031_cal_workflow_run_attempts',
    async up(client) {
      await addColumn(client, 'ALTER TABLE calendar_workflow_runs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE calendar_workflow_runs ADD COLUMN failed_at TEXT');
    },
  },
  {
    // Docs: restaurar una página de la papelera revive solo las subpáginas que
    // se archivaron con ella, no las que ya se habían mandado a la papelera por
    // su cuenta. Lo ya archivado debajo de un padre archivado se asume cascada
    // (era el comportamiento previo al restaurar).
    id: '032_docs_archived_by_parent',
    async up(client) {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN archived_by_parent INTEGER NOT NULL DEFAULT 0');
      await client.execute(
        `UPDATE docs_pages SET archived_by_parent = 1
         WHERE archived = 1 AND parent_id IN (SELECT id FROM docs_pages WHERE archived = 1)`,
      );
    },
  },
  {
    // Docs: "¿Te sirvió?" cuenta un voto por visitante (id anónimo del
    // navegador); recargar la página ya no suma otro voto.
    id: '033_docs_feedback_voter',
    async up(client) {
      await addColumn(client, 'ALTER TABLE docs_feedback ADD COLUMN voter TEXT');
      await client.execute(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_docs_feedback_voter ON docs_feedback(page_id, voter) WHERE voter IS NOT NULL',
      );
    },
  },
  {
    // Board público de feedback (feedback.zerosoft.ai):
    // - roadmap_items: estados públicos idea / considering (además de los
    //   existentes; proposed queda como triage privado). Se reconstruye la
    //   tabla para cambiar el CHECK preservando filas e índices. Columnas para
    //   autor, motivo de cierre, contador de comentarios y fecha del último
    //   cambio de estado.
    // - roadmap_votes: un voto por usuario (UNIQUE item + user). Los votos por
    //   IP anteriores quedan como legado y se siguen contando.
    // - comentarios, eventos de estado (timeline), suscripciones y entradas
    //   del changelog publicadas desde el admin (sin deploy).
    // - votes se recalcula con COUNT (antes había incrementos sueltos).
    id: '034_feedback_board',
    async up(client) {
      const statuses = "'proposed', 'idea', 'considering', 'planned', 'in_progress', 'done', 'declined'";
      const current = await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'roadmap_items'");
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /CHECK\s*\(\s*status\s+IN\s*\([^)]*\)\s*\)/i;
      if (sql && check.test(sql) && !/'considering'/.test(sql)) {
        const newSql = sql
          .replace(check, `CHECK (status IN (${statuses}))`)
          .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?roadmap_items["`]?/i, 'CREATE TABLE roadmap_items_new');
        const cols = (await client.execute('PRAGMA table_info(roadmap_items)')).rows
          .map((r) => `"${String(r.name)}"`)
          .join(', ');
        const indexes = (
          await client.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'roadmap_items' AND sql IS NOT NULL",
          )
        ).rows.map((r) => String(r.sql));
        await client.migrate([
          'DROP TABLE IF EXISTS roadmap_items_new',
          newSql,
          `INSERT INTO roadmap_items_new (${cols}) SELECT ${cols} FROM roadmap_items`,
          'DROP TABLE roadmap_items',
          'ALTER TABLE roadmap_items_new RENAME TO roadmap_items',
          ...indexes,
        ]);
      }
      await addColumn(client, 'ALTER TABLE roadmap_items ADD COLUMN author_id TEXT REFERENCES users(id) ON DELETE SET NULL');
      await addColumn(client, 'ALTER TABLE roadmap_items ADD COLUMN declined_reason TEXT');
      await addColumn(client, 'ALTER TABLE roadmap_items ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE roadmap_items ADD COLUMN status_changed_at TEXT');
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_roadmap_items_public ON roadmap_items(is_public, status, votes DESC)',
      );

      const votes = await client.execute('PRAGMA table_info(roadmap_votes)');
      const hasUser = votes.rows.some((r) => String(r.name) === 'user_id');
      if (!hasUser) {
        await client.migrate([
          'DROP TABLE IF EXISTS roadmap_votes_new',
          `CREATE TABLE roadmap_votes_new (
            id TEXT PRIMARY KEY,
            item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
            user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
            ip_hash TEXT,
            created_at TEXT NOT NULL,
            CHECK (user_id IS NOT NULL OR ip_hash IS NOT NULL),
            UNIQUE (item_id, user_id),
            UNIQUE (item_id, ip_hash)
          )`,
          `INSERT INTO roadmap_votes_new (id, item_id, user_id, ip_hash, created_at)
           SELECT lower(hex(randomblob(16))), item_id, NULL, ip_hash, created_at FROM roadmap_votes`,
          'DROP TABLE roadmap_votes',
          'ALTER TABLE roadmap_votes_new RENAME TO roadmap_votes',
        ]);
      }
      await client.execute('CREATE INDEX IF NOT EXISTS idx_roadmap_votes_user ON roadmap_votes(user_id, item_id)');

      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS roadmap_comments (
          id TEXT PRIMARY KEY,
          item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          body TEXT NOT NULL,
          is_official INTEGER NOT NULL DEFAULT 0,
          pinned INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_roadmap_comments_item ON roadmap_comments(item_id, pinned DESC, created_at);
        CREATE TABLE IF NOT EXISTS roadmap_status_events (
          id TEXT PRIMARY KEY,
          item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
          from_status TEXT,
          to_status TEXT NOT NULL,
          note TEXT,
          actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          changelog_id TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_roadmap_status_events_item ON roadmap_status_events(item_id, created_at);
        CREATE TABLE IF NOT EXISTS roadmap_subscriptions (
          item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          reason TEXT NOT NULL DEFAULT 'manual' CHECK (reason IN ('author', 'vote', 'comment', 'manual')),
          active INTEGER NOT NULL DEFAULT 1,
          locale TEXT NOT NULL DEFAULT 'en',
          created_at TEXT NOT NULL,
          PRIMARY KEY (item_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS changelog_entries (
          id TEXT PRIMARY KEY,
          date TEXT NOT NULL,
          title_en TEXT NOT NULL,
          title_es TEXT NOT NULL DEFAULT '',
          title_pt TEXT NOT NULL DEFAULT '',
          body_en TEXT NOT NULL DEFAULT '',
          body_es TEXT NOT NULL DEFAULT '',
          body_pt TEXT NOT NULL DEFAULT '',
          products TEXT NOT NULL DEFAULT '[]',
          published INTEGER NOT NULL DEFAULT 1,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_changelog_entries_date ON changelog_entries(published, date DESC, created_at DESC);
      `);

      await client.execute(
        `UPDATE roadmap_items SET votes =
           (SELECT COUNT(*) FROM roadmap_signals s WHERE s.item_id = roadmap_items.id) +
           (SELECT COUNT(*) FROM roadmap_votes v WHERE v.item_id = roadmap_items.id)`,
      );
    },
  },
  {
    // Cal: la marca (color, logo, nombre) es del workspace y se ve en todas
    // las páginas públicas (/book, /r, gestión). El color y el logo del tipo
    // de evento quedan como excepción opcional.
    id: '035_cal_workspace_brand',
    async up(client) {
      await addColumn(client, 'ALTER TABLE calendar_users ADD COLUMN brand_color TEXT');
      await addColumn(client, 'ALTER TABLE calendar_users ADD COLUMN logo_url TEXT');
      await addColumn(client, 'ALTER TABLE calendar_users ADD COLUMN display_name TEXT');
    },
  },
  {
    // Las ideas del roadmap inicial de Agents, Flow, Notes, Board y Robots se
    // cargaron como 'other' (todavía no existían en la taxonomía). Ahora llevan
    // su producto, así el board muestra su línea. Solo toca las que siguen en
    // 'other' (si alguien las recategorizó desde el admin, se respeta).
    id: '036_roadmap_seed_products',
    async up(client) {
      for (const product of ['agents', 'flow', 'notes', 'board', 'robots']) {
        await client.execute({
          sql: "UPDATE roadmap_items SET product = ? WHERE id = ? AND product = 'other'",
          args: [product, `rm_seed_${product}`],
        });
      }
    },
  },
  {
    // Ideas que vienen de la investigación de gaps (research/ideas.json y
    // POST /api/roadmap/ingest): registro de cada título ya importado, así
    // una idea borrada o rechazada desde el admin no vuelve a aparecer.
    id: '037_roadmap_imports',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS roadmap_imports (
          title_key TEXT PRIMARY KEY,
          item_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`);
    },
  },
  {
    // Identidad del visitante del chat: el email que manda el widget es
    // declarado (no verificado) salvo que venga firmado con el secreto del
    // widget (HMAC) o lo cargue alguien del equipo. El secreto vive en su
    // propia tabla para que ningún SELECT * de chat_widgets lo exponga.
    id: '038_chat_visitor_identity',
    async up(client) {
      await addColumn(client, 'ALTER TABLE chat_visitors ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS chat_widget_secrets (
          widget_id TEXT PRIMARY KEY REFERENCES chat_widgets(id) ON DELETE CASCADE,
          secret TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`);
    },
  },
  {
    // Link: pasar los query params del link corto al destino (prendido por
    // defecto, como Dub) y a dónde mandar un link vencido o inexistente en
    // vez de la página de error de zerosoft (por link y por dominio propio).
    id: '039_link_params_fallbacks',
    async up(client) {
      await addColumn(client, 'ALTER TABLE links ADD COLUMN forward_params INTEGER NOT NULL DEFAULT 1');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN expired_url TEXT');
      await addColumn(client, 'ALTER TABLE link_domains ADD COLUMN not_found_url TEXT');
      await addColumn(client, 'ALTER TABLE link_domains ADD COLUMN expired_url TEXT');
    },
  },
  {
    // Cal: cada reserva guarda sus buffers (los del event type o, si no
    // tiene, los del workspace) para que la próxima reserva respete también
    // los de la existente, no solo los propios. Backfill de las vivas.
    id: '040_cal_booking_buffers',
    async up(client) {
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN buffer_before_min INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN buffer_after_min INTEGER NOT NULL DEFAULT 0');
      for (const [rule, column] of [
        ['bufferBeforeMin', 'buffer_before_min'],
        ['bufferAfterMin', 'buffer_after_min'],
      ] as const) {
        await client.execute({
          sql: `UPDATE calendar_bookings SET ${column} = COALESCE(
                  (SELECT CASE WHEN json_valid(e.booking_rules) THEN CAST(json_extract(e.booking_rules, '$.${rule}') AS INTEGER) END
                     FROM calendar_event_types e WHERE e.id = calendar_bookings.event_type_id),
                  (SELECT cu.${column} FROM calendar_event_types e JOIN calendar_users cu ON cu.user_id = e.user_id
                     WHERE e.id = calendar_bookings.event_type_id),
                  0)
                WHERE status IN ('confirmed', 'pending') AND ends_at > ?`,
          args: [new Date().toISOString()],
        });
      }
    },
  },
  {
    // Umbral de deal rotting por etapa (estilo Pipedrive). NULL = default 14.
    id: '041_crm_stage_rotting_days',
    async up(client) {
      await addColumn(client, 'ALTER TABLE crm_stages ADD COLUMN rotting_days INTEGER');
    },
  },
  {
    // Track: el autor puede editar sus comentarios (marca "editado").
    id: '042_track_comment_edits',
    async up(client) {
      await addColumn(client, 'ALTER TABLE track_issue_comments ADD COLUMN updated_at TEXT');
    },
  },
  {
    // Idioma del widget de Chat ('auto' = el de la página / navegador) y
    // respuestas de personas del equipo en conversaciones de Agents derivadas
    // (agent_messages.author_id = quien respondió; NULL = el agente).
    id: '043_chat_widget_locale_agent_replies',
    async up(client) {
      await addColumn(client, "ALTER TABLE chat_widgets ADD COLUMN locale TEXT NOT NULL DEFAULT 'auto'");
      await addColumn(client, 'ALTER TABLE agent_messages ADD COLUMN author_id TEXT');
    },
  },
  {
    // Agents: casos de prueba guardados (pregunta + comportamiento esperado,
    // juzgados por un LLM en modo simulación), headers secretos de
    // http_request (cifrados con lib/secret-box) y el origen de una
    // conversación ('flow' cuando la abrió un nodo de Flow; channel sigue 'api').
    id: '048_agents_tests_secrets_source',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS agent_test_cases (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          question TEXT NOT NULL,
          expected TEXT NOT NULL,
          last_status TEXT CHECK (last_status IN ('pass', 'fail', 'error')),
          last_reason TEXT NOT NULL DEFAULT '',
          last_reply TEXT NOT NULL DEFAULT '',
          last_tools TEXT NOT NULL DEFAULT '[]',
          last_run_at TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_agent_test_cases_agent ON agent_test_cases(agent_id, created_at)');
      await addColumn(client, "ALTER TABLE agents ADD COLUMN http_secrets TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, 'ALTER TABLE agent_conversations ADD COLUMN source TEXT');
    },
  },
  {
    // Chat: estado "ausente" de cada agente (el round-robin lo saltea),
    // edición y borrado de mensajes y notas del agente (edited_at, deleted_at)
    // y aviso por email de respuestas no leídas: minutos de espera por widget
    // (0 = apagado) y offline_email_at como claim por mensaje. Las respuestas
    // sin leer que ya existían quedan marcadas, así el deploy no manda emails
    // de conversaciones viejas.
    id: '047_chat_away_edits_offline_email',
    async up(client) {
      await addColumn(client, 'ALTER TABLE chat_widgets ADD COLUMN offline_email_minutes INTEGER NOT NULL DEFAULT 10');
      await addColumn(client, 'ALTER TABLE chat_messages ADD COLUMN edited_at TEXT');
      await addColumn(client, 'ALTER TABLE chat_messages ADD COLUMN deleted_at TEXT');
      await addColumn(client, 'ALTER TABLE chat_messages ADD COLUMN offline_email_at TEXT');
      await client.execute(
        "UPDATE chat_messages SET offline_email_at = created_at WHERE sender_type = 'user' AND read_at IS NULL AND offline_email_at IS NULL",
      );
      await client.execute(`
        CREATE TABLE IF NOT EXISTS chat_agent_status (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          away INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`);
    },
  },
  {
    // Docs: las subpáginas heredan los shares de sus ancestros salvo que se
    // corte la herencia (1 = hereda, el default; 0 = solo sus propios shares).
    id: '045_docs_share_inheritance',
    async up(client) {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN inherit_shares INTEGER NOT NULL DEFAULT 1');
    },
  },
  {
    // Cal: UTM de la página de reserva guardado en cada reserva (JSON) y
    // aprobación del anfitrión: 'pending' = la reserva ('pending', sin hold
    // de pago) espera que la confirme; 'approved' / 'declined' = respondió.
    // 'none' = el evento no pide confirmación.
    id: '050_cal_booking_utm_approval',
    async up(client) {
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN utm TEXT NOT NULL DEFAULT '{}'");
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN approval TEXT NOT NULL DEFAULT 'none'");
    },
  },
  {
    // Track: suscripción a issues. Quien crea, quien queda asignado y quien
    // comenta se suscribe solo (INSERT OR IGNORE); subscribed = 0 guarda que
    // la persona se dio de baja, para no volver a suscribirla sola.
    id: '046_track_issue_subscriptions',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_issue_subscriptions (
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          subscribed INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (issue_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_issue_subscriptions_user ON track_issue_subscriptions(user_id);
      `);
    },
  },
  {
    // CRM: papelera (los borrados de contactos, empresas, deals y actividades
    // quedan 90 días como snapshot restaurable, ver lib/crm-trash.ts), fechas
    // de actividad mantenidas por triggers en cada registro
    // (lib/crm-activity-dates.ts) y tareas que se repiten.
    id: '049_crm_trash_activity_dates_task_repeat',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_trash (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entity TEXT NOT NULL CHECK (entity IN ('contact', 'company', 'deal', 'activity')),
          record_id TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          owner_id TEXT,
          deleted_by TEXT NOT NULL DEFAULT '',
          deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
          snapshot TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_crm_trash_user ON crm_trash(user_id, deleted_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_trash_deleted ON crm_trash(deleted_at);
        CREATE INDEX IF NOT EXISTS idx_crm_activities_contact ON crm_activities(contact_id) WHERE contact_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_crm_activities_company ON crm_activities(company_id) WHERE company_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_crm_activities_deal ON crm_activities(deal_id) WHERE deal_id IS NOT NULL;
      `);
      for (const { table } of ACTIVITY_DATE_TABLES) {
        await addColumn(client, `ALTER TABLE ${table} ADD COLUMN last_activity_at TEXT`);
        await addColumn(client, `ALTER TABLE ${table} ADD COLUMN last_contacted_at TEXT`);
        await addColumn(client, `ALTER TABLE ${table} ADD COLUMN next_activity_at TEXT`);
      }
      await addColumn(client, "ALTER TABLE crm_activities ADD COLUMN repeat TEXT NOT NULL DEFAULT 'none'");
      await addColumn(client, 'ALTER TABLE crm_activities ADD COLUMN repeat_next_id TEXT');
      // Versión 1: esta base todavía no tiene task_kind (077 recrea los triggers).
      await client.executeMultiple(activityDateTriggersSql(1));
      for (const { table } of ACTIVITY_DATE_TABLES) await client.execute(activityDatesUpdateSql(table, undefined, 1));
    },
  },  {
    // Chat: atributos de conversación definidos por widget (JSON
    // ChatAttributeDef[], ver lib/chat-attributes.ts) y sus valores por
    // conversación (JSON objeto id → valor). Agents: cada corrida queda en
    // agent_runs (estado y pasos, para la pestaña Analítica y las alertas),
    // alerts_enabled por agente y agent_alert_state como throttle del email
    // de alertas (un claim por agente con la fecha del último envío).
    id: '056_chat_attributes_agent_runs_alerts',
    async up(client) {
      await addColumn(client, "ALTER TABLE chat_widgets ADD COLUMN conversation_attributes TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, "ALTER TABLE chat_conversations ADD COLUMN attributes TEXT NOT NULL DEFAULT '{}'");
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN alerts_enabled INTEGER NOT NULL DEFAULT 1');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS agent_runs (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
          channel TEXT NOT NULL,
          status TEXT NOT NULL,
          steps INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_runs_agent ON agent_runs(agent_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_agent_tool_calls_agent ON agent_tool_calls(agent_id, created_at);
        CREATE TABLE IF NOT EXISTS agent_alert_state (
          agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
          last_sent_at TEXT,
          last_kinds TEXT NOT NULL DEFAULT '[]',
          locale TEXT NOT NULL DEFAULT 'en'
        );
      `);
    },
  },
  {
    // Robots: avisos por email y pausa automática del schedule tras N fallas
    // seguidas, advertencias (pasos con continueOnError), captura de la falla
    // (URL, DOM y screenshot del paso que falló) y retención de corridas.
    id: '053_robots_alerts_failures_retention',
    async up(client) {
      await addColumn(client, 'ALTER TABLE robots ADD COLUMN failure_alerts INTEGER NOT NULL DEFAULT 1');
      await addColumn(client, 'ALTER TABLE robots ADD COLUMN pause_after INTEGER NOT NULL DEFAULT 3');
      await addColumn(client, 'ALTER TABLE robots ADD COLUMN consecutive_failures INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE robots ADD COLUMN last_alert_at TEXT');
      await addColumn(client, 'ALTER TABLE robots ADD COLUMN paused_at TEXT');
      await addColumn(client, "ALTER TABLE robots ADD COLUMN alert_locale TEXT NOT NULL DEFAULT 'en'");
      await addColumn(client, 'ALTER TABLE robots ADD COLUMN retention_days INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE robot_runs ADD COLUMN warnings INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE robot_runs ADD COLUMN failure TEXT');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robot_runs_created ON robot_runs(created_at)');
    },
  },
  {
    // Flow: ajustes por workspace (retención del historial de corridas e
    // idioma de los avisos), aviso por email al dueño cuando una corrida
    // falla (como mucho uno por flow y hora: failure_email_at) y replay
    // automático de corridas fallidas (replay_at = cuándo se reintenta).
    id: '051_flow_alerts_retention',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS flow_settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          retention_days INTEGER NOT NULL DEFAULT 30,
          locale TEXT NOT NULL DEFAULT 'en',
          updated_at TEXT NOT NULL
        )`);
      await addColumn(client, 'ALTER TABLE flow_flows ADD COLUMN failure_alerts INTEGER NOT NULL DEFAULT 1');
      await addColumn(client, 'ALTER TABLE flow_flows ADD COLUMN auto_replay INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE flow_flows ADD COLUMN failure_email_at TEXT');
      await addColumn(client, 'ALTER TABLE flow_runs ADD COLUMN replay_at TEXT');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_runs_replay ON flow_runs(replay_at) WHERE replay_at IS NOT NULL');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_flow_runs_user_created ON flow_runs(user_id, created_at)');
    },
  },
  {
    // Link: utm_term/utm_content y plantillas de UTM del workspace; quién creó
    // cada link (created_by, null en los viejos) y un id externo único por
    // workspace para la API v1; comentarios internos por link; ciudad, región
    // y URL completa del referrer en cada click; filtro de links (ids, tags,
    // dominios) en los webhooks de eventos link.* (JSON, null = todos).
    id: '052_link_utm_creator_comments_geo',
    async up(client) {
      await addColumn(client, 'ALTER TABLE links ADD COLUMN utm_term TEXT');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN utm_content TEXT');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN created_by TEXT');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN external_id TEXT');
      await addColumn(client, 'ALTER TABLE clicks ADD COLUMN city TEXT');
      await addColumn(client, 'ALTER TABLE clicks ADD COLUMN region TEXT');
      await addColumn(client, 'ALTER TABLE clicks ADD COLUMN referrer_url TEXT');
      await addColumn(client, 'ALTER TABLE webhooks ADD COLUMN filters TEXT');
      await client.executeMultiple(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_links_user_external ON links(user_id, external_id) WHERE external_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_links_user_creator ON links(user_id, created_by);
        CREATE TABLE IF NOT EXISTS link_utm_templates (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          utm_source TEXT,
          utm_medium TEXT,
          utm_campaign TEXT,
          utm_term TEXT,
          utm_content TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, name)
        );
        CREATE TABLE IF NOT EXISTS link_comments (
          id TEXT PRIMARY KEY,
          link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
          author_id TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_link_comments_link ON link_comments(link_id, created_at);
      `);
    },
  },
  {
    // Notes: historial de versiones (snapshots al guardar, con tope por nota,
    // ver lib/notes-versions.ts) y recordatorios con fecha y hora (uno por
    // nota; sent_at es el claim del cron, ver lib/notes-reminders.ts).
    id: '054_notes_versions_reminders',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS note_versions (
          id TEXT PRIMARY KEY,
          note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '[]',
          kind TEXT NOT NULL DEFAULT 'auto' CHECK (kind IN ('auto', 'manual', 'restore')),
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_note_versions_note ON note_versions(note_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS note_reminders (
          note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          remind_at TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          locale TEXT NOT NULL DEFAULT 'en',
          sent_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_note_reminders_due ON note_reminders(sent_at, remind_at);
      `);
    },
  },
  {
    // Board: imágenes en el storage de uploads (fuera del JSON de la escena),
    // historial por hora con restauración como copia, hilos de comentarios
    // anclados al lienzo y biblioteca de formas del workspace.
    id: '055_board_files_history_comments_library',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS board_files (
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          file_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          url TEXT NOT NULL,
          mime TEXT NOT NULL,
          size INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          PRIMARY KEY (board_id, file_id)
        );
        CREATE INDEX IF NOT EXISTS idx_board_files_url ON board_files(url);
        CREATE TABLE IF NOT EXISTS board_snapshots (
          id TEXT PRIMARY KEY,
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          scene TEXT NOT NULL,
          scene_bytes INTEGER NOT NULL DEFAULT 0,
          element_count INTEGER NOT NULL DEFAULT 0,
          thumbnail TEXT,
          version INTEGER NOT NULL,
          edited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          content_at TEXT NOT NULL,
          taken_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_board_snapshots_board ON board_snapshots(board_id, taken_at DESC);
        CREATE TABLE IF NOT EXISTS board_comment_threads (
          id TEXT PRIMARY KEY,
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          x REAL NOT NULL,
          y REAL NOT NULL,
          element_id TEXT,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          resolved_at TEXT,
          resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_board_threads_board ON board_comment_threads(board_id, created_at);
        CREATE TABLE IF NOT EXISTS board_comments (
          id TEXT PRIMARY KEY,
          thread_id TEXT NOT NULL REFERENCES board_comment_threads(id) ON DELETE CASCADE,
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_board_comments_thread ON board_comments(thread_id, created_at);
        CREATE TABLE IF NOT EXISTS board_libraries (
          workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          items TEXT NOT NULL DEFAULT '[]',
          bytes INTEGER NOT NULL DEFAULT 0,
          updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Cal: invitados extra por reserva (JSON de emails) y reuniones únicas con
    // horarios elegidos a mano (JSON de inicios ISO; NULL = evento normal).
    // CRM: archivos adjuntos a contactos, empresas y deals (las FKs en cascada
    // hacen que la papelera los guarde en el snapshot) y tipos nuevos de
    // custom field (el CHECK del tipo obliga a reconstruir la tabla).
    id: '057_cal_guests_one_off_crm_files_field_types',
    async up(client) {
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN guests TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, 'ALTER TABLE calendar_event_types ADD COLUMN one_off_times TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_record_files (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          contact_id TEXT REFERENCES crm_contacts(id) ON DELETE CASCADE,
          company_id TEXT REFERENCES crm_companies(id) ON DELETE CASCADE,
          deal_id TEXT REFERENCES crm_deals(id) ON DELETE CASCADE,
          filename TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT '',
          size INTEGER NOT NULL DEFAULT 0,
          url TEXT NOT NULL,
          uploaded_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_record_files_contact ON crm_record_files(contact_id) WHERE contact_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_crm_record_files_company ON crm_record_files(company_id) WHERE company_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_crm_record_files_deal ON crm_record_files(deal_id) WHERE deal_id IS NOT NULL;
      `);
      const tableSql = async () =>
        String(
          (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'crm_custom_fields'"))
            .rows[0]?.sql ?? '',
        );
      const sql = await tableSql();
      if (sql && !/'multiselect'/.test(sql)) {
        const createNew = sql
          .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?crm_custom_fields["`]?/i, 'CREATE TABLE crm_custom_fields_new')
          .replace(
            /CHECK\s*\(\s*type\s+IN\s*\(([^)]*)\)\s*\)/i,
            (_m, list: string) => `CHECK (type IN (${list}, 'multiselect', 'url', 'phone', 'currency', 'user'))`,
          );
        const indexes = (
          await client.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'crm_custom_fields' AND sql IS NOT NULL",
          )
        ).rows.map((r) =>
          String(r.sql).replace(
            /^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i,
            (_m, u?: string) => `CREATE ${u ?? ''}INDEX IF NOT EXISTS `,
          ),
        );
        try {
          await client.migrate([
            'DROP TABLE IF EXISTS crm_custom_fields_new',
            createNew,
            'INSERT INTO crm_custom_fields_new SELECT * FROM crm_custom_fields',
            'DROP TABLE crm_custom_fields',
            'ALTER TABLE crm_custom_fields_new RENAME TO crm_custom_fields',
            ...indexes,
          ]);
        } catch (err) {
          // Otra instancia ya reconstruyó la tabla (carrera al arrancar).
          if (!/'multiselect'/.test(await tableSql())) throw err;
        }
      }
    },
  },  {
    // Track: avisos por email (inmediato, resumen diario o nada, por persona;
    // cursor_at marca hasta dónde ya se mandó y digest_day reclama el resumen
    // del día), cycles automáticos con arrastre de lo sin terminar
    // (completed_at marca el cycle ya cerrado), plantillas de issue por
    // proyecto, issues que se repiten, milestones con fecha objetivo,
    // posponer avisos de la bandeja (notifications.snoozed_until) y
    // recordatorios por issue y persona.
    id: '059_track_notify_cycles_templates_recurring_milestones',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_notify_prefs (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          email_mode TEXT NOT NULL DEFAULT 'digest' CHECK (email_mode IN ('immediate', 'digest', 'off')),
          timezone TEXT,
          locale TEXT,
          cursor_at TEXT,
          digest_day TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS track_milestones (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          target_date TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_milestones_project ON track_milestones(project_id, target_date);
        CREATE TABLE IF NOT EXISTS track_issue_templates (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          status_id TEXT REFERENCES track_statuses(id) ON DELETE SET NULL,
          priority TEXT CHECK (priority IN ('urgent', 'high', 'medium', 'low')),
          assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          estimate INTEGER CHECK (estimate >= 0),
          labels TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_issue_templates_project ON track_issue_templates(project_id, name);
        CREATE TABLE IF NOT EXISTS track_recurring_issues (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status_id TEXT REFERENCES track_statuses(id) ON DELETE SET NULL,
          priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('urgent', 'high', 'medium', 'low')),
          assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          labels TEXT NOT NULL DEFAULT '[]',
          frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
          every INTEGER NOT NULL DEFAULT 1 CHECK (every >= 1),
          start_on TEXT NOT NULL,
          next_run_on TEXT NOT NULL,
          due_days INTEGER CHECK (due_days >= 0),
          timezone TEXT NOT NULL DEFAULT 'UTC',
          active INTEGER NOT NULL DEFAULT 1,
          last_issue_id TEXT,
          last_run_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_recurring_due ON track_recurring_issues(active, next_run_on);
        CREATE INDEX IF NOT EXISTS idx_track_recurring_project ON track_recurring_issues(project_id, created_at);
        CREATE TABLE IF NOT EXISTS track_issue_reminders (
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          remind_at TEXT NOT NULL,
          sent_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (issue_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_issue_reminders_due ON track_issue_reminders(sent_at, remind_at);
      `);
      await addColumn(client, 'ALTER TABLE notifications ADD COLUMN snoozed_until TEXT');
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN cycle_auto INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN cycle_weeks INTEGER NOT NULL DEFAULT 2');
      await addColumn(client, "ALTER TABLE track_projects ADD COLUMN cycle_name TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN cycle_auto_day TEXT');
      await addColumn(client, 'ALTER TABLE track_cycles ADD COLUMN completed_at TEXT');
      await addColumn(
        client,
        'ALTER TABLE track_issues ADD COLUMN milestone_id TEXT REFERENCES track_milestones(id) ON DELETE SET NULL',
      );
      await client.execute(
        'CREATE INDEX IF NOT EXISTS idx_track_issues_milestone ON track_issues(milestone_id) WHERE milestone_id IS NOT NULL',
      );
      await client.execute(
        "CREATE INDEX IF NOT EXISTS idx_notifications_track ON notifications(source_type, created_at) WHERE source_type = 'track_issue'",
      );
    },
  },
  {
    // Robots: secreto TOTP de las credenciales (cifrado con lib/secret-box,
    // aparte del resto de los datos), corridas en lote de la API v1
    // (batch_id) y cambios de la salida contra la corrida exitosa anterior
    // (changed: 1 cambió, 0 igual, NULL sin comparar).
    id: '061_robots_totp_batches_changes',
    async up(client) {
      await addColumn(client, 'ALTER TABLE flow_credentials ADD COLUMN totp_secret TEXT');
      await addColumn(client, 'ALTER TABLE robot_runs ADD COLUMN batch_id TEXT');
      await addColumn(client, 'ALTER TABLE robot_runs ADD COLUMN changed INTEGER');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robot_runs_batch ON robot_runs(batch_id) WHERE batch_id IS NOT NULL');
    },
  },
  {
    // Cal: ubicaciones estructuradas, eventos colectivos, lugares por horario
    // y routing forms que terminan en una URL o un mensaje (con registro de
    // envíos). Link: filtros de analytics, páginas públicas de analytics y
    // carpetas con permisos.
    id: '063_cal_locations_collective_seats_link_folders',
    async up(client) {
      // --- Cal ---
      // Ubicaciones que ofrece el evento (JSON [{kind, value}]), modo de los
      // hosts (round_robin | collective) y lugares por horario (0 = sin lugares).
      await addColumn(client, "ALTER TABLE calendar_event_types ADD COLUMN locations TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, "ALTER TABLE calendar_event_types ADD COLUMN scheduling TEXT NOT NULL DEFAULT 'round_robin'");
      await addColumn(client, 'ALTER TABLE calendar_event_types ADD COLUMN seats INTEGER NOT NULL DEFAULT 0');
      // Links fijos de cada anfitrión (Zoom, Teams, teléfono), JSON.
      await addColumn(client, "ALTER TABLE calendar_users ADD COLUMN conferencing TEXT NOT NULL DEFAULT '{}'");
      // La ubicación elegida ya resuelta, los co-anfitriones de un evento
      // colectivo (JSON de user ids) y si la reserva ocupa un lugar de un horario compartido.
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN location TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN location_kind TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN co_host_ids TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN seated INTEGER NOT NULL DEFAULT 0');
      // El índice único (host, inicio) deja afuera los lugares: varias
      // reservas comparten el mismo horario del mismo host.
      const hostSlotSql = String(
        (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_calendar_bookings_host_slot'"))
          .rows[0]?.sql ?? '',
      );
      if (!/seated/.test(hostSlotSql)) {
        try {
          await client.batch(
            [
              'DROP INDEX IF EXISTS idx_calendar_bookings_host_slot',
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_bookings_host_slot
               ON calendar_bookings(host_user_id, starts_at) WHERE status IN ('confirmed', 'pending') AND seated = 0`,
            ],
            'write',
          );
        } catch {
          // Otra instancia ya lo reconstruyó.
        }
      }
      // Routing forms: la regla (y el form, si ninguna matchea) puede terminar
      // en un evento, una URL o un mensaje. event_type_id pasa a ser opcional:
      // se reconstruye la tabla.
      await addColumn(client, "ALTER TABLE calendar_routing_forms ADD COLUMN fallback_action TEXT NOT NULL DEFAULT 'event'");
      await addColumn(client, "ALTER TABLE calendar_routing_forms ADD COLUMN fallback_url TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE calendar_routing_forms ADD COLUMN fallback_message TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE calendar_routing_forms ADD COLUMN pass_answers INTEGER NOT NULL DEFAULT 1');
      const rulesSql = String(
        (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'calendar_routing_rules'"))
          .rows[0]?.sql ?? '',
      );
      if (rulesSql && !/target_url/.test(rulesSql)) {
        try {
          await client.migrate([
            'DROP TABLE IF EXISTS calendar_routing_rules_new',
            `CREATE TABLE calendar_routing_rules_new (
              id TEXT PRIMARY KEY,
              form_id TEXT NOT NULL REFERENCES calendar_routing_forms(id) ON DELETE CASCADE,
              field_id TEXT NOT NULL REFERENCES calendar_routing_fields(id) ON DELETE CASCADE,
              operator TEXT NOT NULL CHECK (operator IN ('is', 'is_not', 'contains', 'truthy')),
              value TEXT NOT NULL DEFAULT '',
              event_type_id TEXT REFERENCES calendar_event_types(id) ON DELETE CASCADE,
              position INTEGER NOT NULL DEFAULT 0,
              action TEXT NOT NULL DEFAULT 'event' CHECK (action IN ('event', 'url', 'message')),
              target_url TEXT NOT NULL DEFAULT '',
              message TEXT NOT NULL DEFAULT ''
            )`,
            `INSERT INTO calendar_routing_rules_new (id, form_id, field_id, operator, value, event_type_id, position)
             SELECT id, form_id, field_id, operator, value, event_type_id, position FROM calendar_routing_rules`,
            'DROP TABLE calendar_routing_rules',
            'ALTER TABLE calendar_routing_rules_new RENAME TO calendar_routing_rules',
            'CREATE INDEX IF NOT EXISTS idx_calendar_routing_rules_form ON calendar_routing_rules(form_id, position)',
          ]);
        } catch (err) {
          const after = String(
            (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'calendar_routing_rules'"))
              .rows[0]?.sql ?? '',
          );
          if (!/target_url/.test(after)) throw err;
        }
      }
      // Registro de cada envío del form: respuestas y a dónde terminó.
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS calendar_routing_submissions (
          id TEXT PRIMARY KEY,
          form_id TEXT NOT NULL REFERENCES calendar_routing_forms(id) ON DELETE CASCADE,
          answers TEXT NOT NULL DEFAULT '{}',
          outcome TEXT NOT NULL DEFAULT 'none',
          target TEXT NOT NULL DEFAULT '',
          rule_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_routing_submissions_form ON calendar_routing_submissions(form_id, created_at);
      `);
      // --- /Cal ---
      // --- Link ---
      // Carpetas de links: acceso por defecto para los miembros y excepciones
      // por persona ('none' | 'view' | 'edit'). Owner y admins editan todo.
      // Páginas públicas de analytics de un link o un tag (token revocable).
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS link_folders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          default_access TEXT NOT NULL DEFAULT 'edit' CHECK (default_access IN ('none', 'view', 'edit')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_link_folders_user ON link_folders(user_id, name);
        CREATE TABLE IF NOT EXISTS link_folder_members (
          folder_id TEXT NOT NULL REFERENCES link_folders(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          access TEXT NOT NULL CHECK (access IN ('none', 'view', 'edit')),
          PRIMARY KEY (folder_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS link_analytics_shares (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token TEXT NOT NULL UNIQUE,
          link_id TEXT REFERENCES links(id) ON DELETE CASCADE,
          tag TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          revoked_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_link_analytics_shares_user ON link_analytics_shares(user_id, created_at);
      `);
      await addColumn(client, 'ALTER TABLE links ADD COLUMN folder_id TEXT REFERENCES link_folders(id) ON DELETE SET NULL');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_links_folder ON links(folder_id) WHERE folder_id IS NOT NULL');
      // --- /Link ---
    },
  },
  {
    // Flow: tablas de datos del workspace (búsquedas, dedupe y estado entre
    // corridas; filas como JSON con columnas tipadas, ver lib/flow-tables.ts)
    // y datos de prueba fijados por nodo para probar un paso solo.
    id: '060_flow_tables_pins',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS flow_tables (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          columns TEXT NOT NULL DEFAULT '[]',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (user_id, name)
        );
        CREATE TABLE IF NOT EXISTS flow_table_rows (
          id TEXT PRIMARY KEY,
          table_id TEXT NOT NULL REFERENCES flow_tables(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          data TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_flow_table_rows_table ON flow_table_rows(table_id, created_at);
      `);
      await addColumn(client, "ALTER TABLE flow_flows ADD COLUMN pinned_data TEXT NOT NULL DEFAULT '{}'");
    },
  },
  {
    // Board: acceso por pizarra (todo el workspace o solo invitados con rol),
    // link de invitado con edición, timer compartido y votaciones del taller,
    // y stickies convertidos en issues de Track (tarjetas en vivo).
    // Notes: compartir una nota o una libreta con compañeros (ver o editar).
    id: '062_board_access_workshop_notes_shares',
    async up(client) {
      await addColumn(client, "ALTER TABLE boards ADD COLUMN access TEXT NOT NULL DEFAULT 'workspace'");
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN edit_token TEXT');
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN timer_ends_at TEXT');
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN timer_seconds INTEGER');
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN timer_paused_left INTEGER');
      await client.executeMultiple(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_boards_edit_token ON boards(edit_token) WHERE edit_token IS NOT NULL;
        CREATE TABLE IF NOT EXISTS board_members (
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'edit',
          added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (board_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_board_members_user ON board_members(user_id);
        CREATE TABLE IF NOT EXISTS board_vote_sessions (
          id TEXT PRIMARY KEY,
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          votes_per_person INTEGER NOT NULL DEFAULT 3,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TEXT NOT NULL,
          closed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_board_vote_sessions_board ON board_vote_sessions(board_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS board_votes (
          session_id TEXT NOT NULL REFERENCES board_vote_sessions(id) ON DELETE CASCADE,
          voter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          element_id TEXT NOT NULL,
          count INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (session_id, voter_id, element_id)
        );
        CREATE TABLE IF NOT EXISTS board_track_links (
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          element_id TEXT NOT NULL,
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (board_id, element_id)
        );
        CREATE TABLE IF NOT EXISTS note_shares (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          note_id TEXT REFERENCES notes(id) ON DELETE CASCADE,
          notebook_id TEXT REFERENCES note_notebooks(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'view',
          created_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_note_shares_note ON note_shares(note_id, person_id) WHERE note_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_note_shares_notebook ON note_shares(notebook_id, person_id) WHERE notebook_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_note_shares_person ON note_shares(person_id, workspace_id);
      `);
    },
  },
  {
    // Docs: respuestas en los hilos de comentarios (parent_id = comentario
    // raíz; al borrar la raíz se va el hilo) y plantillas guardadas por el
    // workspace a partir de una página (bloques copiados en el momento).
    id: '058_docs_comment_replies_templates',
    async up(client) {
      await addColumn(
        client,
        'ALTER TABLE docs_comments ADD COLUMN parent_id TEXT REFERENCES docs_comments(id) ON DELETE CASCADE',
      );
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_docs_comments_parent ON docs_comments(parent_id) WHERE parent_id IS NOT NULL;
        CREATE TABLE IF NOT EXISTS docs_templates (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          title TEXT NOT NULL DEFAULT '',
          icon TEXT,
          description TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_docs_templates_workspace ON docs_templates(workspace_id, created_at DESC);
      `);
    },
  },
  {
    // CRM: merge de empresas (la papelera recuerda en qué empresa se fusionó),
    // propiedades obligatorias por etapa (JSON de claves), canal de las
    // llamadas ('' = teléfono, 'whatsapp'), resultados de llamada
    // configurables (JSON; NULL = los de siempre) y cache de logos por dominio
    // (favicon del sitio, compartido entre workspaces: es público).
    // Agents: cola de acciones que esperan la aprobación de alguien del equipo.
    id: '064_crm_merge_stage_rules_calls_logos_agent_approvals',
    async up(client) {
      await addColumn(client, 'ALTER TABLE crm_trash ADD COLUMN merged_into TEXT');
      await addColumn(client, "ALTER TABLE crm_stages ADD COLUMN required_fields TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, "ALTER TABLE crm_activities ADD COLUMN channel TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE crm_settings ADD COLUMN call_outcomes TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_logo_cache (
          domain TEXT PRIMARY KEY,
          status TEXT NOT NULL CHECK (status IN ('ok', 'missing')),
          content_type TEXT NOT NULL DEFAULT '',
          data BLOB,
          fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS agent_pending_actions (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
          tool TEXT NOT NULL,
          input TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'failed')),
          result TEXT,
          decided_by TEXT NOT NULL DEFAULT '',
          decided_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_agent_pending_conv ON agent_pending_actions(conversation_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_agent_pending_status ON agent_pending_actions(agent_id, status, created_at DESC);
      `);
    },
  },
  {
    // Agents: la lista calcula conversaciones de 7 días y feedback por
    // workspace; los índices por agent_id obligaban a recorrer las tablas
    // enteras. La lista se ordena por created_at (el índice viejo es por
    // updated_at y armaba un B-tree temporal).
    id: '066_agent_stats_indexes',
    async up(client) {
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_agent_conversations_user_created ON agent_conversations(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_agent_feedback_user_agent ON agent_feedback(user_id, agent_id);
        CREATE INDEX IF NOT EXISTS idx_agents_user_created ON agents(user_id, created_at);
      `);
    },
  },
  {
    // Importadores (Track: Linear, Jira, GitHub y CSV; Cal: Calendly; Docs:
    // export de Notion). Un job por importación: primero trae y deja en
    // import_job_items lo normalizado (vista previa), después escribe por
    // tandas; el cron de cada minuto lo sigue si no entra en un request
    // (claim por locked_until). El token de terceros va cifrado en `secret`
    // y se borra apenas se terminó de leer la fuente. import_external_ids
    // recuerda qué id externo ya se importó (reimportar no duplica).
    id: '067_import_jobs',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS import_jobs (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          team_id TEXT,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          app TEXT NOT NULL CHECK (app IN ('track', 'cal', 'docs')),
          source TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'fetching' CHECK (status IN ('uploading', 'fetching', 'preview', 'importing', 'done', 'failed', 'cancelled')),
          stage TEXT NOT NULL DEFAULT '',
          options TEXT NOT NULL DEFAULT '{}',
          secret TEXT,
          payload TEXT,
          cursor TEXT NOT NULL DEFAULT '{}',
          total INTEGER NOT NULL DEFAULT 0,
          processed INTEGER NOT NULL DEFAULT 0,
          preview TEXT,
          report TEXT,
          error TEXT,
          locale TEXT NOT NULL DEFAULT 'en',
          locked_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          finished_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_import_jobs_workspace ON import_jobs(workspace_id, app, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_import_jobs_status ON import_jobs(status, updated_at);
        CREATE TABLE IF NOT EXISTS import_job_items (
          job_id TEXT NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL,
          kind TEXT NOT NULL,
          data TEXT NOT NULL,
          PRIMARY KEY (job_id, seq)
        );
        CREATE TABLE IF NOT EXISTS import_external_ids (
          workspace_id TEXT NOT NULL,
          source TEXT NOT NULL,
          kind TEXT NOT NULL,
          external_id TEXT NOT NULL,
          local_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (workspace_id, source, kind, external_id)
        );
      `);
    },
  },
  {
    // CRM: migración desde HubSpot/Pipedrive por API (lib/crm-import-jobs.ts).
    // Un job por import con su token cifrado (se borra al terminar o
    // cancelar), el plan (campos, pipelines, owners), el cursor por fase y
    // los conteos. crm_external_ids recuerda qué registro nuestro es cada id
    // del otro CRM: reimportar actualiza en vez de duplicar.
    id: '069_crm_import_jobs',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_import_jobs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT NOT NULL DEFAULT '',
          provider TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'preview'
            CHECK (status IN ('preview', 'queued', 'running', 'done', 'failed', 'cancelled')),
          token TEXT NOT NULL DEFAULT '',
          options TEXT NOT NULL DEFAULT '{}',
          preview TEXT NOT NULL DEFAULT '{}',
          plan TEXT,
          cursor TEXT NOT NULL DEFAULT '{}',
          counts TEXT NOT NULL DEFAULT '{}',
          errors TEXT NOT NULL DEFAULT '[]',
          error_count INTEGER NOT NULL DEFAULT 0,
          failure TEXT NOT NULL DEFAULT '',
          attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          started_at TEXT,
          finished_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_import_jobs_user ON crm_import_jobs(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_import_jobs_status ON crm_import_jobs(status, locked_until);

        CREATE TABLE IF NOT EXISTS crm_external_ids (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          object TEXT NOT NULL,
          external_id TEXT NOT NULL,
          record_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, provider, object, external_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_external_ids_record ON crm_external_ids(user_id, object, record_id);
        -- Dedupe por email y dominio sin recorrer todo el workspace (import de 50k).
        CREATE INDEX IF NOT EXISTS idx_crm_contacts_email_lower ON crm_contacts(user_id, lower(email));
        CREATE INDEX IF NOT EXISTS idx_crm_companies_domain_lower ON crm_companies(user_id, lower(domain));
      `);
    },
  },
  {
    // Groups (bandeja de WhatsApp para equipos, lib/groups*.ts): números
    // conectados (credenciales cifradas con secret-box), chats 1:1 y grupos,
    // miembros, mensajes (dedupe por id del proveedor), etiquetas,
    // propiedades propias, tickets con SLA, envíos masivos con estado por
    // destinatario (claims por fila en el cron) y respuestas rápidas.
    id: '070_groups',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS groups_numbers (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL DEFAULT '',
          provider TEXT NOT NULL CHECK (provider IN ('cloud', 'waha', 'evolution', 'fake')),
          phone TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'qr', 'connected', 'disconnected', 'error')),
          config TEXT NOT NULL DEFAULT '',
          webhook_secret TEXT NOT NULL,
          last_error TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_numbers_user ON groups_numbers(user_id, created_at);

        CREATE TABLE IF NOT EXISTS groups_chats (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          number_id TEXT NOT NULL REFERENCES groups_numbers(id) ON DELETE CASCADE,
          provider_chat_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('dm', 'group')),
          name TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          invite_link TEXT NOT NULL DEFAULT '',
          member_count INTEGER NOT NULL DEFAULT 0,
          assigned_to TEXT,
          properties TEXT NOT NULL DEFAULT '{}',
          crm_contact_id TEXT,
          crm_company_id TEXT,
          agent_id TEXT,
          agent_conversation_id TEXT,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
          unread_count INTEGER NOT NULL DEFAULT 0,
          last_message_at TEXT,
          last_message_preview TEXT NOT NULL DEFAULT '',
          awaiting_since TEXT,
          flagged_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (number_id, provider_chat_id)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_chats_user ON groups_chats(user_id, last_message_at DESC);
        CREATE INDEX IF NOT EXISTS idx_groups_chats_awaiting ON groups_chats(awaiting_since) WHERE awaiting_since IS NOT NULL AND flagged_at IS NULL;
        CREATE INDEX IF NOT EXISTS idx_groups_chats_crm_company ON groups_chats(user_id, crm_company_id);
        CREATE INDEX IF NOT EXISTS idx_groups_chats_crm_contact ON groups_chats(user_id, crm_contact_id);

        CREATE TABLE IF NOT EXISTS groups_members (
          chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
          phone TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin', 'superadmin')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (chat_id, phone)
        );

        CREATE TABLE IF NOT EXISTS groups_messages (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
          number_id TEXT NOT NULL,
          provider_message_id TEXT,
          direction TEXT NOT NULL CHECK (direction IN ('in', 'out', 'note', 'system')),
          sender_phone TEXT NOT NULL DEFAULT '',
          sender_name TEXT NOT NULL DEFAULT '',
          author_id TEXT,
          author_kind TEXT NOT NULL DEFAULT 'person',
          body TEXT NOT NULL DEFAULT '',
          media_url TEXT NOT NULL DEFAULT '',
          media_type TEXT NOT NULL DEFAULT '',
          media_name TEXT NOT NULL DEFAULT '',
          reply_to_id TEXT,
          reactions TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'failed', 'received')),
          error TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_messages_provider ON groups_messages(number_id, provider_message_id) WHERE provider_message_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_groups_messages_chat ON groups_messages(chat_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_groups_messages_user ON groups_messages(user_id, created_at);

        CREATE TABLE IF NOT EXISTS groups_labels (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT 'gray',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, name)
        );
        CREATE TABLE IF NOT EXISTS groups_chat_labels (
          chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
          label_id TEXT NOT NULL REFERENCES groups_labels(id) ON DELETE CASCADE,
          PRIMARY KEY (chat_id, label_id)
        );

        CREATE TABLE IF NOT EXISTS groups_property_defs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key TEXT NOT NULL,
          label TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'number', 'select', 'date')),
          options TEXT NOT NULL DEFAULT '[]',
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, key)
        );

        CREATE TABLE IF NOT EXISTS groups_settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          data TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS groups_tickets (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          number INTEGER NOT NULL,
          chat_id TEXT REFERENCES groups_chats(id) ON DELETE SET NULL,
          message_id TEXT,
          title TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
          priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
          assignee_id TEXT,
          source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'reaction', 'keyword', 'api', 'flow')),
          due_at TEXT,
          first_response_due_at TEXT,
          first_response_at TEXT,
          resolved_at TEXT,
          breached_at TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, number)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_tickets_user ON groups_tickets(user_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_groups_tickets_chat ON groups_tickets(chat_id);
        CREATE INDEX IF NOT EXISTS idx_groups_tickets_due ON groups_tickets(due_at) WHERE breached_at IS NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_tickets_message ON groups_tickets(message_id) WHERE message_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS groups_broadcasts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          number_id TEXT NOT NULL REFERENCES groups_numbers(id) ON DELETE CASCADE,
          name TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          media_url TEXT NOT NULL DEFAULT '',
          media_type TEXT NOT NULL DEFAULT '',
          media_name TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL DEFAULT 'broadcast' CHECK (kind IN ('broadcast', 'scheduled')),
          status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'sending', 'done', 'cancelled')),
          scheduled_at TEXT NOT NULL,
          per_minute INTEGER NOT NULL DEFAULT 20,
          total INTEGER NOT NULL DEFAULT 0,
          sent INTEGER NOT NULL DEFAULT 0,
          failed INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          finished_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_groups_broadcasts_user ON groups_broadcasts(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_groups_broadcasts_due ON groups_broadcasts(status, scheduled_at);

        CREATE TABLE IF NOT EXISTS groups_broadcast_recipients (
          id TEXT PRIMARY KEY,
          broadcast_id TEXT NOT NULL REFERENCES groups_broadcasts(id) ON DELETE CASCADE,
          chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
          error TEXT NOT NULL DEFAULT '',
          message_id TEXT,
          sent_at TEXT,
          UNIQUE (broadcast_id, chat_id)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_recipients_status ON groups_broadcast_recipients(broadcast_id, status);

        CREATE TABLE IF NOT EXISTS groups_quick_replies (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          shortcut TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, shortcut)
        );
      `);
    },
  },
  {
    // IA del CRM (lib/crm-ai*.ts): resultados cacheados por registro (resumen
    // de contacto/empresa/deal, score y plan del deal, resumen de llamada o
    // reunión) con el hash del contexto para saber si quedaron viejos, y los
    // agentes de datos/prospección: corridas con nombre e ítems por registro
    // (claim por fila en claimed_at, los procesa el request y el cron).
    id: '071_crm_ai',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_ai_insights (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entity TEXT NOT NULL CHECK (entity IN ('contact', 'company', 'deal', 'activity')),
          entity_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('summary', 'deal_score', 'call_summary')),
          content TEXT NOT NULL DEFAULT '{}',
          score INTEGER,
          source_hash TEXT NOT NULL DEFAULT '',
          model TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, entity, entity_id, kind)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_ai_insights_kind ON crm_ai_insights(user_id, kind, entity);

        CREATE TABLE IF NOT EXISTS crm_ai_runs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL DEFAULT '',
          agent TEXT NOT NULL CHECK (agent IN ('enrich_companies', 'enrich_contacts', 'outreach')),
          target TEXT NOT NULL DEFAULT '{}',
          instructions TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed', 'cancelled')),
          total INTEGER NOT NULL DEFAULT 0,
          processed INTEGER NOT NULL DEFAULT 0,
          error TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          finished_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_crm_ai_runs_user ON crm_ai_runs(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_ai_runs_status ON crm_ai_runs(status);

        CREATE TABLE IF NOT EXISTS crm_ai_run_items (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL REFERENCES crm_ai_runs(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entity TEXT NOT NULL CHECK (entity IN ('contact', 'company')),
          entity_id TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'ready', 'failed', 'applied', 'skipped', 'sent')),
          output TEXT NOT NULL DEFAULT '{}',
          error TEXT,
          claimed_at TEXT,
          position INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_ai_run_items_run ON crm_ai_run_items(run_id, position);
        CREATE INDEX IF NOT EXISTS idx_crm_ai_run_items_pending ON crm_ai_run_items(status, claimed_at);
      `);
    },
  },
  {
    // CRM: objetos propios (definición, registros con campos propios de
    // entidad `obj:<id>` y asociaciones con contactos/empresas/deals), objeto
    // Lead con su pipeline de etapas y conversión a deal, permisos por campo
    // (solo lectura u oculto por rol o equipo de ventas), actividades de leads
    // y registros propios en el timeline, y datos de empresa desde el sitio
    // (descripción, redes, año de fundación).
    id: '072_crm_objects_leads',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_objects (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          slug TEXT NOT NULL,
          singular TEXT NOT NULL,
          plural TEXT NOT NULL,
          primary_label TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, slug)
        );

        CREATE TABLE IF NOT EXISTS crm_object_records (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          object_id TEXT NOT NULL REFERENCES crm_objects(id) ON DELETE CASCADE,
          owner_id TEXT,
          name TEXT NOT NULL DEFAULT '',
          custom TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_object_records_obj ON crm_object_records(user_id, object_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_object_links (
          record_id TEXT NOT NULL REFERENCES crm_object_records(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entity TEXT NOT NULL CHECK (entity IN ('contact', 'company', 'deal')),
          entity_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (record_id, entity, entity_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_object_links_entity ON crm_object_links(user_id, entity, entity_id);

        CREATE TABLE IF NOT EXISTS crm_lead_stages (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          kind TEXT NOT NULL DEFAULT 'open' CHECK (kind IN ('open', 'qualified', 'disqualified'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_lead_stages_user ON crm_lead_stages(user_id, position);

        CREATE TABLE IF NOT EXISTS crm_leads (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          owner_id TEXT,
          name TEXT NOT NULL DEFAULT '',
          stage_id TEXT NOT NULL,
          position REAL NOT NULL DEFAULT 0,
          contact_id TEXT,
          company_id TEXT,
          source TEXT NOT NULL DEFAULT '',
          disqualify_reason TEXT NOT NULL DEFAULT '',
          deal_id TEXT,
          converted_at TEXT,
          custom TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_leads_user ON crm_leads(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_leads_stage ON crm_leads(stage_id, position);
        CREATE INDEX IF NOT EXISTS idx_crm_leads_contact ON crm_leads(contact_id) WHERE contact_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS crm_field_permissions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          field_id TEXT NOT NULL,
          subject TEXT NOT NULL,
          access TEXT NOT NULL CHECK (access IN ('read', 'hidden')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (field_id, subject)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_field_permissions_user ON crm_field_permissions(user_id);
      `);
      await addColumn(client, 'ALTER TABLE crm_activities ADD COLUMN lead_id TEXT');
      await addColumn(client, 'ALTER TABLE crm_activities ADD COLUMN object_record_id TEXT');
      await addColumn(client, "ALTER TABLE crm_companies ADD COLUMN description TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE crm_companies ADD COLUMN linkedin_url TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE crm_companies ADD COLUMN twitter_url TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE crm_companies ADD COLUMN facebook_url TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE crm_companies ADD COLUMN instagram_url TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE crm_companies ADD COLUMN founded_year INTEGER');
      await addColumn(client, 'ALTER TABLE crm_companies ADD COLUMN enriched_at TEXT');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_crm_activities_lead ON crm_activities(lead_id) WHERE lead_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_crm_activities_object_record ON crm_activities(object_record_id) WHERE object_record_id IS NOT NULL;
      `);
    },
  },
  {
    // CRM ejecución de ventas: playbooks y sus usos, varios lead scores con
    // umbrales y decaimiento, aprobaciones de etapa, splits de deals y el
    // origen (secuencia) de las tareas que la cola de trabajo recorre.
    id: '073_crm_sales_exec',
    async up(client) {
      await addColumn(client, 'ALTER TABLE crm_score_rules ADD COLUMN score_id TEXT');
      await addColumn(client, 'ALTER TABLE crm_activities ADD COLUMN sequence_id TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_playbooks (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          questions TEXT NOT NULL DEFAULT '[]',
          entities TEXT NOT NULL DEFAULT '["contact","company","deal"]',
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_playbooks_user ON crm_playbooks(user_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS crm_playbook_runs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          playbook_id TEXT REFERENCES crm_playbooks(id) ON DELETE SET NULL,
          playbook_name TEXT NOT NULL DEFAULT '',
          entity TEXT NOT NULL CHECK (entity IN ('contact', 'company', 'deal')),
          entity_id TEXT NOT NULL,
          activity_id TEXT,
          answers TEXT NOT NULL DEFAULT '{}',
          actor_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_playbook_runs_entity ON crm_playbook_runs(user_id, entity, entity_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_playbook_runs_playbook ON crm_playbook_runs(playbook_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_scores (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          is_primary INTEGER NOT NULL DEFAULT 0,
          thresholds TEXT NOT NULL DEFAULT '[]',
          decay_days INTEGER,
          decay_pct INTEGER NOT NULL DEFAULT 0,
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_scores_user ON crm_scores(user_id, position);

        CREATE TABLE IF NOT EXISTS crm_contact_scores (
          contact_id TEXT NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
          score_id TEXT NOT NULL REFERENCES crm_scores(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          score INTEGER NOT NULL DEFAULT 0,
          breakdown TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT,
          PRIMARY KEY (contact_id, score_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_contact_scores_score ON crm_contact_scores(score_id, score);

        CREATE TABLE IF NOT EXISTS crm_approval_rules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          pipeline_id TEXT NOT NULL REFERENCES crm_pipelines(id) ON DELETE CASCADE,
          stage_id TEXT NOT NULL REFERENCES crm_stages(id) ON DELETE CASCADE,
          min_amount REAL,
          min_discount REAL,
          approver_ids TEXT NOT NULL DEFAULT '[]',
          enabled INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_approval_rules_stage ON crm_approval_rules(user_id, stage_id);

        CREATE TABLE IF NOT EXISTS crm_deal_approvals (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
          rule_id TEXT REFERENCES crm_approval_rules(id) ON DELETE SET NULL,
          stage_id TEXT NOT NULL,
          from_stage_id TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
          requested_by TEXT,
          note TEXT NOT NULL DEFAULT '',
          approver_ids TEXT NOT NULL DEFAULT '[]',
          decided_by TEXT,
          decision_note TEXT NOT NULL DEFAULT '',
          decided_at TEXT,
          consumed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_deal_approvals_status ON crm_deal_approvals(user_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_deal_approvals_deal ON crm_deal_approvals(deal_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_deal_splits (
          deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          percent REAL NOT NULL,
          PRIMARY KEY (deal_id, owner_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_deal_splits_owner ON crm_deal_splits(user_id, owner_id);
      `);
    },
  },
  {
    // CRM reportes: constructor de reportes propios (config JSON validada en
    // lib/crm-report-builder.ts), historial completo de etapas de cada deal
    // (una fila por entrada a una etapa, para el recorrido de deals), categoría
    // de forecast por deal ('' = la de su etapa) y números de forecast que
    // envía cada persona por período (el último vale; el resto es historial).
    // El historial se reconstruye para los deals existentes desde los cambios
    // de etapa del audit trail (crm_property_events guarda nombres).
    id: '074_crm_reports',
    async up(client) {
      await addColumn(client, "ALTER TABLE crm_deals ADD COLUMN forecast_category TEXT NOT NULL DEFAULT ''");
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_custom_reports (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          config TEXT NOT NULL DEFAULT '{}',
          created_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_custom_reports_user ON crm_custom_reports(user_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS crm_deal_stage_history (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          deal_id TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
          pipeline_id TEXT NOT NULL,
          stage_id TEXT NOT NULL,
          entered_at TEXT NOT NULL,
          exited_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_crm_stage_history_deal ON crm_deal_stage_history(deal_id, entered_at);
        CREATE INDEX IF NOT EXISTS idx_crm_stage_history_pipeline ON crm_deal_stage_history(user_id, pipeline_id, entered_at);

        CREATE TABLE IF NOT EXISTS crm_forecast_submissions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          period TEXT NOT NULL CHECK (period IN ('month', 'quarter')),
          period_label TEXT NOT NULL,
          amount REAL NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          submitted_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_forecast_sub ON crm_forecast_submissions(user_id, period, period_label, person_id, created_at DESC);
      `);

      // Backfill del historial (ids deterministas: correr dos veces no duplica).
      const deals = (await client.execute(
        `SELECT d.id, d.user_id, d.pipeline_id, d.stage_id, d.created_at, d.closed_at, d.updated_at FROM crm_deals d
         WHERE NOT EXISTS (SELECT 1 FROM crm_deal_stage_history h WHERE h.deal_id = d.id)`,
      )).rows;
      if (!deals.length) return;
      const stages = (await client.execute('SELECT id, pipeline_id, name FROM crm_stages')).rows;
      const byName = new Map<string, string>();
      for (const s of stages) byName.set(`${s.pipeline_id}|${String(s.name).toLowerCase()}`, String(s.id));
      const events = (await client.execute(
        "SELECT entity_id, old_value, new_value, created_at FROM crm_property_events WHERE entity = 'deal' AND field = 'stage' ORDER BY created_at ASC",
      )).rows;
      const evByDeal = new Map<string, Array<{ old: string; next: string; at: string }>>();
      for (const e of events) {
        const k = String(e.entity_id);
        const list = evByDeal.get(k) ?? [];
        list.push({ old: String(e.old_value), next: String(e.new_value), at: String(e.created_at) });
        evByDeal.set(k, list);
      }
      const stmts: Array<{ sql: string; args: Array<string | null> }> = [];
      for (const d of deals) {
        const dealId = String(d.id);
        const pipelineId = String(d.pipeline_id);
        const find = (name: string) => byName.get(`${pipelineId}|${name.toLowerCase()}`) ?? null;
        const entries: Array<{ stage: string; at: string }> = [];
        const evs = evByDeal.get(dealId) ?? [];
        const first = evs.length ? find(evs[0].old) : null;
        if (first) entries.push({ stage: first, at: String(d.created_at) });
        for (const e of evs) {
          const st = find(e.next);
          if (st) entries.push({ stage: st, at: e.at });
        }
        const current = String(d.stage_id);
        if (!entries.length) entries.push({ stage: current, at: String(d.created_at) });
        else if (entries[entries.length - 1].stage !== current) {
          const last = entries[entries.length - 1].at;
          const at = String(d.closed_at ?? d.updated_at ?? last);
          entries.push({ stage: current, at: at > last ? at : last });
        }
        entries.forEach((e, i) => {
          const exited = i + 1 < entries.length ? entries[i + 1].at : null;
          stmts.push({
            sql: `INSERT OR IGNORE INTO crm_deal_stage_history (id, user_id, deal_id, pipeline_id, stage_id, entered_at, exited_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`,
            args: [`bf-${dealId}-${i}`, String(d.user_id), dealId, pipelineId, e.stage, e.at, exited],
          });
        });
      }
      for (let i = 0; i < stmts.length; i += 200) await client.batch(stmts.slice(i, i + 200), 'write');
    },
  },
  {
    // CRM integraciones (tanda C5): filtro de propiedades y log de entregas de
    // webhooks, apps conectadas (Slack, Zoom, Stripe, Zapier/Make), firma y
    // cobro de cotizaciones, biblioteca de documentos con links de
    // seguimiento y videos 1:1 con sus vistas.
    id: '075_crm_integrations',
    async up(client) {
      await addColumn(client, 'ALTER TABLE webhooks ADD COLUMN crm_filter TEXT');
      await addColumn(client, 'ALTER TABLE webhook_deliveries ADD COLUMN response_body TEXT');
      await addColumn(client, 'ALTER TABLE webhook_deliveries ADD COLUMN duration_ms INTEGER');
      await addColumn(client, 'ALTER TABLE webhook_deliveries ADD COLUMN claimed_until TEXT');
      await addColumn(client, 'ALTER TABLE crm_quotes ADD COLUMN collect_payment INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE crm_quotes ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'none'");
      await addColumn(client, 'ALTER TABLE crm_quotes ADD COLUMN paid_at TEXT');
      await addColumn(client, 'ALTER TABLE crm_quotes ADD COLUMN amount_paid REAL');
      await addColumn(client, 'ALTER TABLE crm_quotes ADD COLUMN stripe_session_id TEXT');
      await addColumn(client, 'ALTER TABLE crm_quotes ADD COLUMN first_viewed_at TEXT');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_claim ON webhook_deliveries(status, claimed_until);

        CREATE TABLE IF NOT EXISTS crm_apps (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          app TEXT NOT NULL,
          secrets TEXT NOT NULL DEFAULT '',
          settings TEXT NOT NULL DEFAULT '{}',
          webhook_token TEXT,
          last_error TEXT,
          last_used_at TEXT,
          connected_by TEXT,
          connected_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, app)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_apps_token ON crm_apps(webhook_token);

        CREATE TABLE IF NOT EXISTS crm_app_log (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          app TEXT NOT NULL,
          event TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ok',
          detail TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_app_log ON crm_app_log(user_id, app, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_stripe_events (
          event_id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS crm_quote_signatures (
          id TEXT PRIMARY KEY,
          quote_id TEXT NOT NULL UNIQUE REFERENCES crm_quotes(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          signer_name TEXT NOT NULL,
          signer_email TEXT NOT NULL DEFAULT '',
          signature_image TEXT NOT NULL DEFAULT '',
          ip TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          content_hash TEXT NOT NULL,
          viewed_at TEXT,
          signed_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS crm_documents (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          filename TEXT NOT NULL DEFAULT '',
          url TEXT NOT NULL,
          size INTEGER NOT NULL DEFAULT 0,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_documents_user ON crm_documents(user_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS crm_document_links (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          document_id TEXT NOT NULL REFERENCES crm_documents(id) ON DELETE CASCADE,
          contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
          token TEXT NOT NULL UNIQUE,
          created_by TEXT,
          views INTEGER NOT NULL DEFAULT 0,
          last_viewed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_document_links_doc ON crm_document_links(document_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS crm_document_views (
          id TEXT PRIMARY KEY,
          link_id TEXT NOT NULL REFERENCES crm_document_links(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          started_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_ping_at TEXT NOT NULL DEFAULT (datetime('now')),
          seconds INTEGER NOT NULL DEFAULT 0,
          pages TEXT NOT NULL DEFAULT '{}',
          page_count INTEGER NOT NULL DEFAULT 0,
          activity_id TEXT,
          ip_hash TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_crm_document_views_link ON crm_document_views(link_id, started_at DESC);

        CREATE TABLE IF NOT EXISTS crm_videos (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          url TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'video/webm',
          size INTEGER NOT NULL DEFAULT 0,
          duration_sec REAL NOT NULL DEFAULT 0,
          contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
          token TEXT NOT NULL UNIQUE,
          message TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          views INTEGER NOT NULL DEFAULT 0,
          last_viewed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_videos_user ON crm_videos(user_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS crm_video_views (
          id TEXT PRIMARY KEY,
          video_id TEXT NOT NULL REFERENCES crm_videos(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          started_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_ping_at TEXT NOT NULL DEFAULT (datetime('now')),
          watched_sec REAL NOT NULL DEFAULT 0,
          max_position REAL NOT NULL DEFAULT 0,
          duration_sec REAL NOT NULL DEFAULT 0,
          activity_id TEXT,
          ip_hash TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_crm_video_views_video ON crm_video_views(video_id, started_at DESC);
      `);
    },
  },
  {
    // CRM canales: sync de Outlook / Microsoft 365 (estado delta por buzón y
    // reuniones del calendario ya volcadas al timeline) y llamadas desde el
    // navegador con Twilio (llamadas, grabación, transcripción, ajustes).
    id: '076_crm_channels',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_outlook_sync (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          inbox_delta TEXT,
          sent_delta TEXT,
          calendar_delta TEXT,
          calendar_window_at TEXT,
          status TEXT NOT NULL DEFAULT 'idle',
          error TEXT,
          last_sync_at TEXT,
          last_full_sync_at TEXT,
          locked_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, person_id)
        );

        CREATE TABLE IF NOT EXISTS crm_outlook_events (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          event_key TEXT NOT NULL,
          person_id TEXT NOT NULL,
          activity_id TEXT REFERENCES crm_activities(id) ON DELETE SET NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, event_key)
        );

        CREATE TABLE IF NOT EXISTS crm_calls (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT,
          contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
          company_id TEXT REFERENCES crm_companies(id) ON DELETE SET NULL,
          deal_id TEXT REFERENCES crm_deals(id) ON DELETE SET NULL,
          call_sid TEXT UNIQUE,
          direction TEXT NOT NULL DEFAULT 'outbound',
          to_number TEXT NOT NULL DEFAULT '',
          from_number TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'initiated',
          recorded INTEGER NOT NULL DEFAULT 0,
          answered_at TEXT,
          ended_at TEXT,
          duration_sec INTEGER,
          recording_sid TEXT,
          recording_duration INTEGER,
          transcript TEXT NOT NULL DEFAULT '',
          transcript_status TEXT NOT NULL DEFAULT 'none',
          summary TEXT NOT NULL DEFAULT '',
          summary_status TEXT NOT NULL DEFAULT 'none',
          activity_id TEXT REFERENCES crm_activities(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_crm_calls_user ON crm_calls(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_calls_activity ON crm_calls(activity_id);
        CREATE INDEX IF NOT EXISTS idx_crm_calls_contact ON crm_calls(user_id, contact_id);

        CREATE TABLE IF NOT EXISTS crm_voice_settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          caller_id TEXT NOT NULL DEFAULT '',
          record_calls INTEGER NOT NULL DEFAULT 0,
          consent_enabled INTEGER NOT NULL DEFAULT 1,
          consent_text TEXT NOT NULL DEFAULT '',
          transcribe INTEGER NOT NULL DEFAULT 1,
          language TEXT NOT NULL DEFAULT 'en-US',
          inbound_enabled INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_voice_caller ON crm_voice_settings(caller_id) WHERE caller_id <> '';
      `);
    },
  },
  {
    // CRM: tipo de una tarea (HubSpot: To-do, Call, Email). Una tarea de
    // llamada o email sigue siendo tarea pendiente (Tasks, cola, vencimientos)
    // y recién al completarla cuenta como contacto: los triggers de fechas de
    // actividad se recrean para mirar task_kind.
    id: '077_crm_task_kind',
    up: async (client) => {
      await addColumn(client, "ALTER TABLE crm_activities ADD COLUMN task_kind TEXT NOT NULL DEFAULT ''");
      for (const name of ACTIVITY_DATE_TRIGGERS) await client.execute(`DROP TRIGGER IF EXISTS ${name}`);
      await client.executeMultiple(activityDateTriggersSql());
      for (const { table } of ACTIVITY_DATE_TABLES) await client.execute(activityDatesUpdateSql(table));
    },
  },
  {
    // Groups, bandeja (lib/groups-inbox.ts): mensajes editados, borrados para
    // todos, fijados, reenviados, traducciones cacheadas por idioma y `meta`
    // (llamadas, eventos de asignación, menciones). En los chats: fijado y
    // equipo asignado. Equipos de la bandeja, disponibilidad por persona y
    // reglas de asignación round-robin (claim con compare-and-set sobre
    // last_person_id y sobre assigned_to IS NULL).
    id: '080_groups_inbox',
    async up(client) {
      for (const sql of [
        'ALTER TABLE groups_messages ADD COLUMN edited_at TEXT',
        'ALTER TABLE groups_messages ADD COLUMN deleted_at TEXT',
        'ALTER TABLE groups_messages ADD COLUMN pinned_at TEXT',
        'ALTER TABLE groups_messages ADD COLUMN pinned_by TEXT',
        'ALTER TABLE groups_messages ADD COLUMN forwarded INTEGER NOT NULL DEFAULT 0',
        "ALTER TABLE groups_messages ADD COLUMN translations TEXT NOT NULL DEFAULT '{}'",
        "ALTER TABLE groups_messages ADD COLUMN meta TEXT NOT NULL DEFAULT '{}'",
        'ALTER TABLE groups_chats ADD COLUMN pinned_at TEXT',
        'ALTER TABLE groups_chats ADD COLUMN assigned_team_id TEXT',
      ]) {
        await addColumn(client, sql);
      }
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_groups_messages_pinned ON groups_messages(chat_id) WHERE pinned_at IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_groups_chats_unassigned ON groups_chats(user_id, status) WHERE assigned_to IS NULL;

        CREATE TABLE IF NOT EXISTS groups_teams (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, name)
        );
        CREATE TABLE IF NOT EXISTS groups_team_members (
          team_id TEXT NOT NULL REFERENCES groups_teams(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          PRIMARY KEY (team_id, person_id)
        );
        CREATE TABLE IF NOT EXISTS groups_availability (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          available INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, person_id)
        );
        CREATE TABLE IF NOT EXISTS groups_assign_rules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          position INTEGER NOT NULL DEFAULT 0,
          number_id TEXT,
          label_id TEXT,
          kind TEXT CHECK (kind IS NULL OR kind IN ('dm', 'group')),
          team_id TEXT,
          person_ids TEXT NOT NULL DEFAULT '[]',
          last_person_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_assign_rules_user ON groups_assign_rules(user_id, position);
      `);
    },
  },
  {
    // Groups, organización y tickets (lib/groups-org.ts, lib/groups-tasks.ts):
    // propiedades propias con más tipos (multiselección, archivo, casilla,
    // URL y desplegable dependiente) y también para tickets (scope, required
    // al cerrar), ajustes del grupo (foto, solo admins escriben o editan,
    // mensajes temporales, salida), marca de pregunta por mensaje (needs_reply),
    // campos propios del ticket, plantillas de grupo, listas guardadas y
    // tareas desde el chat (la tarea vive en crm_activities; reminded_for es
    // el claim del cron por vencimiento).
    id: '081_groups_org_tickets',
    async up(client) {
      // La tabla de propiedades tenía un CHECK con 4 tipos: se rehace con los
      // nuevos, en una transacción (client.migrate) y solo si todavía no tiene
      // scope, así dos instancias migrando a la vez no se pisan.
      const defsTable = `(
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          scope TEXT NOT NULL DEFAULT 'chat' CHECK (scope IN ('chat', 'ticket')),
          key TEXT NOT NULL,
          label TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'text'
            CHECK (type IN ('text', 'number', 'select', 'multiselect', 'date', 'checkbox', 'url', 'file', 'cascade')),
          options TEXT NOT NULL DEFAULT '[]',
          required INTEGER NOT NULL DEFAULT 0,
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, scope, key)
        )`;
      const current = await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'groups_property_defs'");
      const currentSql = String(current.rows[0]?.sql ?? '');
      if (!currentSql) {
        await client.execute(`CREATE TABLE IF NOT EXISTS groups_property_defs ${defsTable}`);
      } else if (!/\bscope\b/.test(currentSql)) {
        const cols = 'id, user_id, key, label, type, options, position, created_at';
        await client.migrate([
          'DROP TABLE IF EXISTS groups_property_defs_v2',
          `CREATE TABLE groups_property_defs_v2 ${defsTable}`,
          `INSERT INTO groups_property_defs_v2 (${cols}) SELECT ${cols} FROM groups_property_defs`,
          'DROP TABLE groups_property_defs',
          'ALTER TABLE groups_property_defs_v2 RENAME TO groups_property_defs',
        ]);
      }
      await addColumn(client, "ALTER TABLE groups_chats ADD COLUMN picture_url TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE groups_chats ADD COLUMN announce INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE groups_chats ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE groups_chats ADD COLUMN ephemeral INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE groups_chats ADD COLUMN left_at TEXT');
      await addColumn(client, 'ALTER TABLE groups_messages ADD COLUMN needs_reply INTEGER');
      await addColumn(client, "ALTER TABLE groups_tickets ADD COLUMN fields TEXT NOT NULL DEFAULT '{}'");
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS groups_templates (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          group_name TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          members TEXT NOT NULL DEFAULT '[]',
          admins TEXT NOT NULL DEFAULT '[]',
          label_ids TEXT NOT NULL DEFAULT '[]',
          welcome TEXT NOT NULL DEFAULT '',
          settings TEXT NOT NULL DEFAULT '{}',
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_templates_user ON groups_templates(user_id, name);

        CREATE TABLE IF NOT EXISTS groups_saved_lists (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          owner_id TEXT NOT NULL,
          shared INTEGER NOT NULL DEFAULT 0,
          name TEXT NOT NULL,
          filters TEXT NOT NULL DEFAULT '{}',
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_saved_lists_user ON groups_saved_lists(user_id, position);

        CREATE TABLE IF NOT EXISTS groups_tasks (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
          message_id TEXT,
          activity_id TEXT NOT NULL UNIQUE,
          created_by TEXT,
          locale TEXT NOT NULL DEFAULT 'en',
          timezone TEXT NOT NULL DEFAULT 'UTC',
          reminded_for TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_tasks_chat ON groups_tasks(chat_id);
        CREATE INDEX IF NOT EXISTS idx_groups_tasks_user ON groups_tasks(user_id, created_at DESC);
      `);
    },
  },
  {
    // Groups, plataforma: mensajes recurrentes (regla + próxima corrida, cada
    // corrida es un envío con recurring_id), encuestas (poll en el mensaje y
    // votos por persona), log de auditoría por chat, acceso por etiqueta y
    // ocultar teléfonos (groups_platform), integraciones (Slack, Freshdesk,
    // Zoho Desk) con el ticket remoto vinculado, push web (suscripciones y
    // avisos pendientes). Los reintentos de webhooks usan el claim de 075
    // (webhook_deliveries.claimed_until).
    id: '082_groups_platform',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS groups_recurring (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          number_id TEXT NOT NULL REFERENCES groups_numbers(id) ON DELETE CASCADE,
          name TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          media_url TEXT NOT NULL DEFAULT '',
          media_type TEXT NOT NULL DEFAULT '',
          media_name TEXT NOT NULL DEFAULT '',
          poll TEXT NOT NULL DEFAULT '',
          chat_ids TEXT NOT NULL DEFAULT '[]',
          rule TEXT NOT NULL DEFAULT '{}',
          timezone TEXT NOT NULL DEFAULT 'UTC',
          per_minute INTEGER NOT NULL DEFAULT 20,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
          next_run_at TEXT,
          last_run_at TEXT,
          runs INTEGER NOT NULL DEFAULT 0,
          ends_at TEXT,
          locked_until TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_recurring_user ON groups_recurring(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_groups_recurring_due ON groups_recurring(status, next_run_at);

        CREATE TABLE IF NOT EXISTS groups_poll_votes (
          message_id TEXT NOT NULL REFERENCES groups_messages(id) ON DELETE CASCADE,
          voter TEXT NOT NULL,
          voter_name TEXT NOT NULL DEFAULT '',
          options TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (message_id, voter)
        );

        CREATE TABLE IF NOT EXISTS groups_audit (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          chat_id TEXT,
          chat_name TEXT NOT NULL DEFAULT '',
          actor_id TEXT,
          actor_kind TEXT NOT NULL DEFAULT 'person',
          action TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_audit_chat ON groups_audit(chat_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_groups_audit_user ON groups_audit(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS groups_platform (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          data TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS groups_label_access (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          label_id TEXT NOT NULL REFERENCES groups_labels(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          PRIMARY KEY (label_id, person_id)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_label_access_person ON groups_label_access(user_id, person_id);

        CREATE TABLE IF NOT EXISTS groups_integrations (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('slack', 'freshdesk', 'zoho')),
          config TEXT NOT NULL DEFAULT '',
          events TEXT NOT NULL DEFAULT '[]',
          active INTEGER NOT NULL DEFAULT 1,
          last_error TEXT NOT NULL DEFAULT '',
          last_used_at TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (user_id, kind)
        );

        CREATE TABLE IF NOT EXISTS groups_ticket_links (
          ticket_id TEXT NOT NULL REFERENCES groups_tickets(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          remote_id TEXT NOT NULL,
          remote_url TEXT NOT NULL DEFAULT '',
          remote_status TEXT NOT NULL DEFAULT '',
          synced_at TEXT,
          locked_until TEXT,
          last_error TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (ticket_id, kind)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_ticket_links_sync ON groups_ticket_links(synced_at);

        CREATE TABLE IF NOT EXISTS groups_push_subscriptions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL DEFAULT '',
          auth TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          last_error TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_push_person ON groups_push_subscriptions(user_id, person_id);

        CREATE TABLE IF NOT EXISTS groups_notifications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          chat_id TEXT,
          title TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          url TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          delivered_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_groups_notifications_person ON groups_notifications(user_id, person_id, delivered_at);
      `);
      await addColumn(client, 'ALTER TABLE groups_broadcasts ADD COLUMN recurring_id TEXT');
      await addColumn(client, "ALTER TABLE groups_messages ADD COLUMN poll TEXT NOT NULL DEFAULT ''");
      await addColumn(client, "ALTER TABLE groups_broadcasts ADD COLUMN poll TEXT NOT NULL DEFAULT ''");
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_groups_broadcasts_recurring ON groups_broadcasts(recurring_id) WHERE recurring_id IS NOT NULL;
      `);
    },
  },
  {
    // Track T1 (UX de Linear): hilos y reacciones en comentarios, vistas de
    // equipo y favoritas, presencia en el issue y orden manual de sub-issues.
    id: '110_track_ux',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE track_issue_comments ADD COLUMN parent_id TEXT');
      await addColumn(client, 'ALTER TABLE track_issue_comments ADD COLUMN resolved_at TEXT');
      await addColumn(client, 'ALTER TABLE track_issue_comments ADD COLUMN resolved_by TEXT');
      await addColumn(client, 'ALTER TABLE track_issue_views ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE track_issues ADD COLUMN sub_order REAL');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_track_issue_comments_parent ON track_issue_comments(parent_id) WHERE parent_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_track_issues_parent ON track_issues(parent_id) WHERE parent_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS track_comment_reactions (
          comment_id TEXT NOT NULL REFERENCES track_issue_comments(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          emoji TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (comment_id, user_id, emoji)
        );

        CREATE TABLE IF NOT EXISTS track_view_favorites (
          view_id TEXT NOT NULL REFERENCES track_issue_views(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (view_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_view_favorites_user ON track_view_favorites(user_id, created_at);

        CREATE TABLE IF NOT EXISTS track_issue_presence (
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          seen_at TEXT NOT NULL,
          PRIMARY KEY (issue_id, user_id)
        );
      `);
    },
  },
  {
    // Track, planificación (como Linear): projects de Linear (acá "plans", un
    // proyecto de Track es un team), con lead, miembros, equipos, milestones,
    // updates con salud y recordatorio al lead; initiatives que agrupan plans;
    // dashboards de insights; auto-cierre y auto-archivo por proyecto.
    id: '111_track_planning',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_plans (
          id TEXT PRIMARY KEY,
          team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
          owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          icon TEXT,
          color TEXT NOT NULL DEFAULT '#5e6ad2',
          summary TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('backlog', 'planned', 'in_progress', 'paused', 'completed', 'canceled')),
          priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low')),
          lead_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          start_date TEXT,
          target_date TEXT,
          update_cadence TEXT NOT NULL DEFAULT 'weekly' CHECK (update_cadence IN ('weekly', 'biweekly', 'off')),
          update_day INTEGER NOT NULL DEFAULT 5 CHECK (update_day BETWEEN 1 AND 7),
          next_reminder_at TEXT,
          reminder_claimed_at TEXT,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          completed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_plans_team ON track_plans(team_id, status);
        CREATE INDEX IF NOT EXISTS idx_track_plans_owner ON track_plans(owner_id, status);
        CREATE INDEX IF NOT EXISTS idx_track_plans_reminder ON track_plans(next_reminder_at) WHERE next_reminder_at IS NOT NULL;

        CREATE TABLE IF NOT EXISTS track_plan_teams (
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          PRIMARY KEY (plan_id, project_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_plan_teams_project ON track_plan_teams(project_id);

        CREATE TABLE IF NOT EXISTS track_plan_members (
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          PRIMARY KEY (plan_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS track_plan_followers (
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          following INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (plan_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS track_plan_milestones (
          id TEXT PRIMARY KEY,
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          target_date TEXT,
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_plan_milestones_plan ON track_plan_milestones(plan_id, position);

        CREATE TABLE IF NOT EXISTS track_plan_updates (
          id TEXT PRIMARY KEY,
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          health TEXT NOT NULL CHECK (health IN ('on_track', 'at_risk', 'off_track')),
          body TEXT NOT NULL DEFAULT '',
          progress INTEGER,
          meta TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_track_plan_updates_plan ON track_plan_updates(plan_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS track_plan_update_comments (
          id TEXT PRIMARY KEY,
          update_id TEXT NOT NULL REFERENCES track_plan_updates(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_plan_update_comments ON track_plan_update_comments(update_id, created_at);

        CREATE TABLE IF NOT EXISTS track_plan_events (
          id TEXT PRIMARY KEY,
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          type TEXT NOT NULL,
          meta TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_plan_events_plan ON track_plan_events(plan_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS track_initiatives (
          id TEXT PRIMARY KEY,
          team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
          owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          parent_id TEXT REFERENCES track_initiatives(id) ON DELETE SET NULL,
          name TEXT NOT NULL,
          icon TEXT,
          description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('proposed', 'planned', 'active', 'completed', 'canceled')),
          lead_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          target_date TEXT,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_initiatives_team ON track_initiatives(team_id, status);
        CREATE INDEX IF NOT EXISTS idx_track_initiatives_owner ON track_initiatives(owner_id, status);

        CREATE TABLE IF NOT EXISTS track_initiative_plans (
          initiative_id TEXT NOT NULL REFERENCES track_initiatives(id) ON DELETE CASCADE,
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          PRIMARY KEY (initiative_id, plan_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_initiative_plans_plan ON track_initiative_plans(plan_id);

        CREATE TABLE IF NOT EXISTS track_dashboards (
          id TEXT PRIMARY KEY,
          team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
          owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('personal', 'workspace')),
          filters TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_dashboards_team ON track_dashboards(team_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_track_dashboards_owner ON track_dashboards(owner_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS track_dashboard_widgets (
          id TEXT PRIMARY KEY,
          dashboard_id TEXT NOT NULL REFERENCES track_dashboards(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL DEFAULT 'chart' CHECK (kind IN ('chart', 'table', 'metric')),
          config TEXT NOT NULL DEFAULT '{}',
          width INTEGER NOT NULL DEFAULT 1 CHECK (width IN (1, 2)),
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_dashboard_widgets ON track_dashboard_widgets(dashboard_id, position);
      `);
      await addColumn(client, 'ALTER TABLE track_issues ADD COLUMN plan_id TEXT REFERENCES track_plans(id) ON DELETE SET NULL');
      await addColumn(
        client,
        'ALTER TABLE track_issues ADD COLUMN plan_milestone_id TEXT REFERENCES track_plan_milestones(id) ON DELETE SET NULL',
      );
      await addColumn(client, 'ALTER TABLE track_issues ADD COLUMN archived_at TEXT');
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN auto_close_months INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN auto_close_status_id TEXT');
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN auto_archive_months INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN housekeeping_day TEXT');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_track_issues_plan ON track_issues(plan_id) WHERE plan_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_track_issues_archived ON track_issues(project_id, archived_at) WHERE archived_at IS NOT NULL;
      `);
    },
  },
  {
    // Track (T3, triage e IA): pedidos de clientes enlazados a issues, ajustes
    // de triage por proyecto (responsable rotativo, SLAs por prioridad, modo
    // de las sugerencias de IA), reglas de triage, snooze de la cola, SLA de
    // cada issue, caché de IA (sugerencias y resumen) y agentes que trabajan
    // issues (apps externas con webhook y sesiones con actividades).
    id: '112_track_triage',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_triage_settings (
          project_id TEXT PRIMARY KEY REFERENCES track_projects(id) ON DELETE CASCADE,
          owner_ids TEXT NOT NULL DEFAULT '[]',
          owner_rotation TEXT NOT NULL DEFAULT 'weekly' CHECK (owner_rotation IN ('daily', 'weekly')),
          owner_action TEXT NOT NULL DEFAULT 'off' CHECK (owner_action IN ('off', 'notify', 'assign')),
          owner_anchor TEXT NOT NULL DEFAULT (date('now')),
          sla_enabled INTEGER NOT NULL DEFAULT 0,
          sla_hours TEXT NOT NULL DEFAULT '{}',
          ai_modes TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS track_triage_rules (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1,
          conditions TEXT NOT NULL DEFAULT '[]',
          actions TEXT NOT NULL DEFAULT '{}',
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_triage_rules_project ON track_triage_rules(project_id, position);
        CREATE TABLE IF NOT EXISTS track_triage_snoozes (
          issue_id TEXT PRIMARY KEY REFERENCES track_issues(id) ON DELETE CASCADE,
          until TEXT NOT NULL,
          user_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS track_issue_slas (
          issue_id TEXT PRIMARY KEY REFERENCES track_issues(id) ON DELETE CASCADE,
          priority TEXT NOT NULL,
          started_at TEXT NOT NULL,
          risk_at TEXT NOT NULL,
          due_at TEXT NOT NULL,
          completed_at TEXT,
          risk_notified_at TEXT,
          breach_notified_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_track_issue_slas_open ON track_issue_slas(completed_at, risk_at);
        CREATE TABLE IF NOT EXISTS track_customer_requests (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          company_id TEXT REFERENCES crm_companies(id) ON DELETE SET NULL,
          contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
          customer_name TEXT NOT NULL DEFAULT '',
          customer_email TEXT NOT NULL DEFAULT '',
          important INTEGER NOT NULL DEFAULT 0,
          body TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'crm', 'chat', 'groups', 'email', 'form', 'api')),
          source_url TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_customer_requests_issue ON track_customer_requests(issue_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_track_customer_requests_company ON track_customer_requests(workspace_id, company_id);
        CREATE INDEX IF NOT EXISTS idx_track_customer_requests_contact ON track_customer_requests(workspace_id, contact_id);
        CREATE TABLE IF NOT EXISTS track_issue_ai (
          issue_id TEXT PRIMARY KEY REFERENCES track_issues(id) ON DELETE CASCADE,
          suggestions TEXT NOT NULL DEFAULT '[]',
          suggestions_at TEXT,
          summary TEXT NOT NULL DEFAULT '',
          summary_at TEXT,
          claimed_at TEXT
        );
        CREATE TABLE IF NOT EXISTS track_agent_apps (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          webhook_url TEXT NOT NULL DEFAULT '',
          secret TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          token_hint TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_agent_apps_ws ON track_agent_apps(workspace_id, name);
        CREATE TABLE IF NOT EXISTS track_agent_sessions (
          id TEXT PRIMARY KEY,
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          agent_kind TEXT NOT NULL CHECK (agent_kind IN ('zerosoft', 'external')),
          agent_id TEXT NOT NULL,
          agent_name TEXT NOT NULL DEFAULT '',
          state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'active', 'awaiting_input', 'complete', 'error', 'stopped')),
          created_by TEXT,
          external_url TEXT NOT NULL DEFAULT '',
          pending_event TEXT,
          pending_since TEXT,
          claimed_at TEXT,
          attempts INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_agent_sessions_issue ON track_agent_sessions(issue_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_track_agent_sessions_pending ON track_agent_sessions(pending_since) WHERE pending_since IS NOT NULL;
        CREATE TABLE IF NOT EXISTS track_agent_activities (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES track_agent_sessions(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('prompt', 'thought', 'action', 'elicitation', 'response', 'error')),
          body TEXT NOT NULL DEFAULT '',
          meta TEXT NOT NULL DEFAULT '{}',
          user_id TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_track_agent_activities_session ON track_agent_activities(session_id, created_at);
      `);
    },
  },
  {
    // Track T4: proyectos privados e invitados, audit log, GitHub App y reglas
    // por proyecto, Slack, Sentry, referencias externas (hilos de Slack, issues
    // de GitHub y Sentry) y el claim de los reintentos de webhooks.
    id: '113_track_integrations',
    async up(client) {
      await addColumn(client, "ALTER TABLE track_projects ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace'");
      await addColumn(client, 'ALTER TABLE track_github ADD COLUMN installation_id INTEGER');
      await addColumn(client, 'ALTER TABLE track_github ADD COLUMN account_login TEXT');
      await addColumn(client, 'ALTER TABLE track_issue_links ADD COLUMN checks TEXT');
      await addColumn(client, 'ALTER TABLE track_issue_links ADD COLUMN reviews TEXT');
      await addColumn(client, 'ALTER TABLE track_issue_links ADD COLUMN head_sha TEXT');
      await addColumn(client, 'ALTER TABLE track_issue_links ADD COLUMN closes INTEGER NOT NULL DEFAULT 1');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_project_access (
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          added_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (project_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_project_access_user ON track_project_access(user_id);

        CREATE TABLE IF NOT EXISTS track_guests (
          workspace_id TEXT NOT NULL,
          email TEXT NOT NULL,
          project_ids TEXT NOT NULL DEFAULT '[]',
          added_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (workspace_id, email)
        );

        CREATE TABLE IF NOT EXISTS track_audit_log (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          actor_id TEXT,
          actor_label TEXT,
          via TEXT NOT NULL DEFAULT 'app',
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          entity_label TEXT,
          project_id TEXT,
          data TEXT NOT NULL DEFAULT '{}',
          ip TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_audit_ws ON track_audit_log(workspace_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS track_github_rules (
          project_id TEXT PRIMARY KEY REFERENCES track_projects(id) ON DELETE CASCADE,
          on_draft TEXT,
          on_open TEXT,
          on_review TEXT,
          on_merge TEXT,
          sync_repo TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS track_external_refs (
          id TEXT PRIMARY KEY,
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          external_id TEXT NOT NULL,
          url TEXT,
          title TEXT NOT NULL DEFAULT '',
          state TEXT,
          meta TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (workspace_id, provider, external_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_external_refs_issue ON track_external_refs(issue_id);

        CREATE TABLE IF NOT EXISTS track_slack (
          workspace_id TEXT PRIMARY KEY,
          slack_team_id TEXT NOT NULL,
          slack_team_name TEXT NOT NULL DEFAULT '',
          bot_token TEXT NOT NULL,
          bot_user_id TEXT,
          default_project_id TEXT,
          unfurl INTEGER NOT NULL DEFAULT 1,
          installed_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_slack_team ON track_slack(slack_team_id);

        CREATE TABLE IF NOT EXISTS track_slack_channels (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL,
          channel_name TEXT NOT NULL DEFAULT '',
          events TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (project_id, channel_id)
        );

        CREATE TABLE IF NOT EXISTS track_integrations (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          secret TEXT,
          token TEXT,
          config TEXT NOT NULL DEFAULT '{}',
          last_event_at TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (workspace_id, provider)
        );

        CREATE TABLE IF NOT EXISTS track_integration_events (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          direction TEXT NOT NULL,
          kind TEXT NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          ok INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_integration_events_ws ON track_integration_events(workspace_id, provider, created_at DESC);

        CREATE TABLE IF NOT EXISTS track_integration_outbox (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          next_attempt_at TEXT,
          locked_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_track_integration_outbox_due ON track_integration_outbox(status, next_attempt_at);
      `);
    },
  },
  {
    // Docs, editor (tanda D1): favoritos por persona (orden manual),
    // recordatorios de las menciones de fecha (claim por fila en sent_at),
    // contenido compartido de los bloques sincronizados y la posición
    // vertical de la portada.
    id: '090_docs_editor',
    async up(client) {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN cover_position REAL');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_favorites (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          position REAL NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, page_id)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_favorites_user ON docs_favorites(user_id, workspace_id, position);
        CREATE TABLE IF NOT EXISTS docs_reminders (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          rid TEXT NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          remind_at TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          timezone TEXT NOT NULL DEFAULT 'UTC',
          locale TEXT NOT NULL DEFAULT 'en',
          sent_at TEXT,
          created_at TEXT NOT NULL,
          UNIQUE (page_id, rid)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_reminders_due ON docs_reminders(sent_at, remind_at);
        CREATE TABLE IF NOT EXISTS docs_synced_blocks (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source_page_id TEXT REFERENCES docs_pages(id) ON DELETE SET NULL,
          content TEXT NOT NULL DEFAULT '[]',
          updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_docs_synced_workspace ON docs_synced_blocks(workspace_id);
      `);
    },
  },
  {
    // Bases de Docs (tanda D2): registro de corridas de automatizaciones y
    // botones (qué se disparó, en qué fila y si salió bien), para mostrarlo
    // en el panel de automatizaciones. Las bases siguen viviendo en el
    // content de la página.
    id: '091_docs_databases',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_db_automation_runs (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          block_id TEXT NOT NULL,
          automation_id TEXT NOT NULL,
          row_id TEXT NOT NULL,
          action_type TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
          detail TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_docs_db_runs_block ON docs_db_automation_runs(page_id, block_id, created_at DESC);
      `);
    },
  },
  {
    // Últimas versiones guardadas de cada página (contenido y campos): un
    // guardado hecho sobre una versión vieja (otra pestaña, una automatización
    // o una operación del servidor en una base) se fusiona contra la versión
    // que vio el editor en vez de volver 409.
    id: '093_docs_page_revisions',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_page_revisions (
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          updated_at TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          icon TEXT,
          cover_url TEXT,
          content TEXT NOT NULL,
          PRIMARY KEY (page_id, updated_at)
        );
      `);
    },
  },
  {
    // Docs, colaboración y permisos (tanda D3): presencia en vivo, bloqueo de
    // página, rol de los miembros por página, teamspaces, invitados por email
    // sin cuenta, auditoría, ajustes de seguridad del workspace, páginas
    // verificadas con vencimiento (claim por fila en verify_notified_at) y el
    // ancla de los comentarios sobre texto.
    id: '092_docs_collab',
    async up(client) {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN locked_by TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN member_role TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN teamspace_id TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN page_owner_id TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN verified_by TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN verified_at TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN verified_until TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN verify_notified_at TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN verify_locale TEXT');
      await addColumn(client, 'ALTER TABLE docs_comments ADD COLUMN anchor_id TEXT');
      await addColumn(client, "ALTER TABLE docs_comments ADD COLUMN quote TEXT NOT NULL DEFAULT ''");
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_docs_pages_teamspace ON docs_pages(user_id, teamspace_id);
        CREATE INDEX IF NOT EXISTS idx_docs_pages_verify ON docs_pages(verified_until, verify_notified_at);
        CREATE TABLE IF NOT EXISTS docs_presence (
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          session_id TEXT NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          block_id TEXT,
          sel_start INTEGER,
          sel_end INTEGER,
          mode TEXT NOT NULL DEFAULT 'view',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (page_id, session_id)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_presence_page ON docs_presence(page_id, updated_at);
        CREATE TABLE IF NOT EXISTS docs_teamspaces (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          icon TEXT,
          description TEXT NOT NULL DEFAULT '',
          access TEXT NOT NULL DEFAULT 'open',
          member_role TEXT NOT NULL DEFAULT 'edit',
          ai_knowledge INTEGER NOT NULL DEFAULT 0,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_docs_teamspaces_ws ON docs_teamspaces(workspace_id, name);
        CREATE TABLE IF NOT EXISTS docs_teamspace_members (
          teamspace_id TEXT NOT NULL REFERENCES docs_teamspaces(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'member',
          created_at TEXT NOT NULL,
          PRIMARY KEY (teamspace_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_teamspace_members_user ON docs_teamspace_members(user_id);
        CREATE TABLE IF NOT EXISTS docs_guest_invites (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'view',
          token_hash TEXT NOT NULL UNIQUE,
          invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL,
          accepted_at TEXT,
          accepted_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          UNIQUE (page_id, email)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_guest_invites_ws ON docs_guest_invites(workspace_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS docs_audit (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          actor_id TEXT,
          actor_label TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          page_id TEXT,
          page_title TEXT NOT NULL DEFAULT '',
          detail TEXT NOT NULL DEFAULT '',
          ip TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_docs_audit_ws ON docs_audit(workspace_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS docs_settings (
          workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          member_role TEXT NOT NULL DEFAULT 'full',
          allow_export INTEGER NOT NULL DEFAULT 1,
          allow_publish INTEGER NOT NULL DEFAULT 1,
          allow_guests INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Docs: los bloques sincronizados quedan en el content solo como
    // referencia. Antes cada página guardaba una copia de los hijos y lo que
    // lee el content crudo (búsqueda, versiones, centro de ayuda, bots) la veía
    // aunque quien mira no pudiera abrir la página de origen. La copia pasa a
    // docs_pages.synced_base (solo la usa el guardado) y se borra de las
    // versiones, revisiones y plantillas. Si un sincronizado no tenía fila en
    // docs_synced_blocks, se crea con esa copia (no se pierde contenido).
    id: '094_docs_synced_refs',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN synced_base TEXT');
      // Quién guardó el contenido por última vez: autor de la versión que queda
      // cuando una fusión choca y a quién avisarle que perdió ese cambio.
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN content_by TEXT');

      const parse = (raw: unknown): DocsBlock[] | null => {
        try {
          const v = JSON.parse(String(raw ?? '[]')) as unknown;
          return Array.isArray(v) ? (v as DocsBlock[]) : null;
        } catch {
          return null;
        }
      };
      const pages = await client.execute(`SELECT id, user_id, content FROM docs_pages WHERE content LIKE '%"synced"%'`);
      for (const r of pages.rows) {
        const blocks = parse(r.content);
        if (!blocks || !blocks.some((b) => b.type === 'synced')) continue;
        const children = syncedChildren(blocks);
        const base: Record<string, string> = {};
        for (const [sid, kids] of children) {
          const json = JSON.stringify(kids);
          base[sid] = json;
          // Sin fila (raro): se crea con la copia de la página. Es su origen solo
          // si es la única página que lo usa; si lo usan varias, queda sin origen
          // (solo el dueño lo ve): una fila existente nunca cambia de origen acá.
          const users = await client.execute({
            sql: `SELECT COUNT(*) AS n FROM docs_pages WHERE user_id = ? AND content LIKE ?`,
            args: [String(r.user_id), `%"synced_id":"${sid}"%`],
          });
          const only = Number(users.rows[0]?.n ?? 0) <= 1;
          await client.execute({
            sql: `INSERT INTO docs_synced_blocks (id, workspace_id, source_page_id, content, created_at, updated_at)
                  VALUES (?, ?, ?, ?, datetime('now'), datetime('now')) ON CONFLICT(id) DO NOTHING`,
            args: [sid, String(r.user_id), only ? String(r.id) : null, json],
          });
        }
        await client.execute({
          sql: 'UPDATE docs_pages SET content = ?, synced_base = ? WHERE id = ?',
          args: [JSON.stringify(stripSyncedChildren(blocks)), JSON.stringify(base), String(r.id)],
        });
      }
      const strip = async (table: string) => {
        const rows = await client.execute(`SELECT rowid AS rid, content FROM ${table} WHERE content LIKE '%"synced"%'`);
        for (const r of rows.rows) {
          const blocks = parse(r.content);
          if (!blocks || !blocks.some((b) => b.type === 'synced')) continue;
          await client.execute({ sql: `UPDATE ${table} SET content = ? WHERE rowid = ?`, args: [JSON.stringify(stripSyncedChildren(blocks)), r.rid] });
        }
      };
      await strip('docs_versions');
      await strip('docs_page_revisions');
      await strip('docs_templates');
    },
  },
  {
    // Docs (re-QA de D3): teamspaces cerrados o privados borrados (sus páginas
    // quedan en la papelera, solo para sus miembros y admins) y las últimas
    // versiones de cada bloque sincronizado: un guardado hecho sobre una
    // versión vieja se fusiona contra la que vio el editor en vez de pisar.
    id: '095_docs_synced_history',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE docs_teamspaces ADD COLUMN deleted_at TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_synced_history (
          synced_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          updated_at TEXT NOT NULL,
          content TEXT NOT NULL,
          PRIMARY KEY (synced_id, updated_at)
        );
      `);
    },
  },
  {
    // Track, pulido como Linear: "No priority" (la prioridad por defecto de
    // Linear) en el CHECK de track_issues (se reconstruye la tabla con
    // client.migrate, que apaga las foreign keys mientras copia), IDs viejos
    // de issues movidos de team (Linear los redirige), auto-cierre de padre y
    // sub-issues por team, y labels con grupo y de team.
    id: '114_track_linear_polish',
    async up(client) {
      const current = await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'track_issues'");
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /CHECK\s*\(\s*priority\s+IN\s*\([^)]*\)\s*\)/i;
      if (sql && check.test(sql) && !/'none'/.test(sql.match(check)?.[0] ?? '')) {
        const newSql = sql
          .replace(check, "CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low'))")
          // Como Linear, un issue nace sin prioridad.
          .replace(/priority\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'medium'/i, "priority TEXT NOT NULL DEFAULT 'none'")
          .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?track_issues["`]?/i, 'CREATE TABLE track_issues_new');
        const cols = (await client.execute('PRAGMA table_info(track_issues)')).rows
          .map((r) => `"${String(r.name)}"`)
          .join(', ');
        const indexes = (
          await client.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'track_issues' AND sql IS NOT NULL",
          )
        ).rows.map((r) => String(r.sql));
        await client.migrate([
          'DROP TABLE IF EXISTS track_issues_new',
          newSql,
          `INSERT INTO track_issues_new (${cols}) SELECT ${cols} FROM track_issues`,
          'DROP TABLE track_issues',
          'ALTER TABLE track_issues_new RENAME TO track_issues',
          ...indexes,
        ]);
      }
      // Clave del team única por workspace (como Linear: MOB en dos workspaces
      // distintos), no en toda la base: se saca el UNIQUE de la columna.
      const projSql = String(
        (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'track_projects'")).rows[0]?.sql ?? '',
      );
      const slugUnique = /\bslug\s+TEXT\s+NOT\s+NULL\s+UNIQUE\b/i;
      if (projSql && slugUnique.test(projSql)) {
        const newSql = projSql
          .replace(slugUnique, 'slug TEXT NOT NULL')
          .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?track_projects["`]?/i, 'CREATE TABLE track_projects_new');
        const cols = (await client.execute('PRAGMA table_info(track_projects)')).rows.map((r) => `"${String(r.name)}"`).join(', ');
        const indexes = (
          await client.execute("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'track_projects' AND sql IS NOT NULL")
        ).rows.map((r) => String(r.sql));
        await client.migrate([
          'DROP TABLE IF EXISTS track_projects_new',
          newSql,
          `INSERT INTO track_projects_new (${cols}) SELECT ${cols} FROM track_projects`,
          'DROP TABLE track_projects',
          'ALTER TABLE track_projects_new RENAME TO track_projects',
          ...indexes,
        ]);
      }
      await client.execute(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_track_projects_ws_slug ON track_projects(COALESCE(team_id, owner_id), slug)',
      );
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN auto_close_parent INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE track_projects ADD COLUMN auto_close_children INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE track_labels ADD COLUMN parent_id TEXT');
      await addColumn(client, 'ALTER TABLE track_labels ADD COLUMN project_id TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_issue_aliases (
          project_id TEXT NOT NULL REFERENCES track_projects(id) ON DELETE CASCADE,
          identifier TEXT NOT NULL,
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (project_id, identifier)
        );
        CREATE INDEX IF NOT EXISTS idx_track_issue_aliases_identifier ON track_issue_aliases(identifier);
        CREATE INDEX IF NOT EXISTS idx_track_issue_aliases_issue ON track_issue_aliases(issue_id);

        CREATE TABLE IF NOT EXISTS track_issue_favorites (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, issue_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_issue_favorites_user ON track_issue_favorites(user_id, created_at);
      `);
    },
  },
  {
    // Track: prioridad por defecto 'none' en bases que ya corrieron la 114
    // antes de que la 114 cambiara el DEFAULT (solo reconstruye si hace falta;
    // en una base nueva es un no-op), escala de estimación por team y labels
    // de los projects (track_plans).
    id: '115_track_priority_default',
    async up(client) {
      const sql = String(
        (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'track_issues'")).rows[0]?.sql ?? '',
      );
      const oldDefault = /priority\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'medium'/i;
      if (sql && oldDefault.test(sql)) {
        const newSql = sql
          .replace(oldDefault, "priority TEXT NOT NULL DEFAULT 'none'")
          .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?track_issues["`]?/i, 'CREATE TABLE track_issues_new');
        const cols = (await client.execute('PRAGMA table_info(track_issues)')).rows.map((r) => `"${String(r.name)}"`).join(', ');
        const indexes = (
          await client.execute("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'track_issues' AND sql IS NOT NULL")
        ).rows.map((r) => String(r.sql));
        await client.migrate([
          'DROP TABLE IF EXISTS track_issues_new',
          newSql,
          `INSERT INTO track_issues_new (${cols}) SELECT ${cols} FROM track_issues`,
          'DROP TABLE track_issues',
          'ALTER TABLE track_issues_new RENAME TO track_issues',
          ...indexes,
        ]);
      }
      // Escala de estimación del team (como Linear): fibonacci, linear, exponential, tshirt o none.
      await addColumn(client, "ALTER TABLE track_projects ADD COLUMN estimate_scale TEXT NOT NULL DEFAULT 'fibonacci'");
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_plan_labels (
          plan_id TEXT NOT NULL REFERENCES track_plans(id) ON DELETE CASCADE,
          label_id TEXT NOT NULL REFERENCES track_labels(id) ON DELETE CASCADE,
          PRIMARY KEY (plan_id, label_id)
        );
        CREATE INDEX IF NOT EXISTS idx_track_plan_labels_label ON track_plan_labels(label_id);
      `);
    },
  },
  {
    // Voice: dictado (estilo Wispr Flow) y notas de reunión (estilo Granola).
    // Sesiones privadas de cada persona dentro del workspace; la transcripción
    // llega por trozos (voice_chunks reclama cada trozo para no transcribirlo
    // dos veces si el cliente reintenta). El audio no se guarda.
    id: '106_voice',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS voice_sessions (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('dictation', 'meeting')),
          title TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('recording', 'processing', 'done', 'error')),
          capture TEXT NOT NULL DEFAULT 'mic',
          context TEXT NOT NULL DEFAULT '',
          source_app TEXT NOT NULL DEFAULT '',
          raw_text TEXT NOT NULL DEFAULT '',
          text TEXT NOT NULL DEFAULT '',
          language TEXT NOT NULL DEFAULT '',
          duration_ms INTEGER NOT NULL DEFAULT 0,
          words INTEGER NOT NULL DEFAULT 0,
          template_key TEXT NOT NULL DEFAULT 'general',
          speakers TEXT NOT NULL DEFAULT '{}',
          cal_booking_id TEXT,
          contact_id TEXT,
          crm_activity_id TEXT,
          docs_page_id TEXT,
          note_id TEXT,
          error TEXT NOT NULL DEFAULT '',
          locale TEXT NOT NULL DEFAULT 'en',
          -- Nota con IA en cola al cerrar la grabación: '' | queued | running | done | error.
          notes_status TEXT NOT NULL DEFAULT '',
          last_chunk_at TEXT,
          -- Pestaña o dispositivo que está grabando (claim al empezar) y su último latido.
          recorder_id TEXT,
          recorder_seen_at TEXT,
          started_at TEXT NOT NULL,
          ended_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_voice_sessions_person ON voice_sessions(workspace_id, person_id, kind, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_voice_sessions_booking ON voice_sessions(workspace_id, cal_booking_id);
        CREATE INDEX IF NOT EXISTS idx_voice_sessions_status ON voice_sessions(status, notes_status);

        CREATE TABLE IF NOT EXISTS voice_chunks (
          session_id TEXT NOT NULL REFERENCES voice_sessions(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('me', 'them', 'mixed')),
          seq INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'done', 'error')),
          duration_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          PRIMARY KEY (session_id, source, seq)
        );

        CREATE TABLE IF NOT EXISTS voice_segments (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES voice_sessions(id) ON DELETE CASCADE,
          source TEXT NOT NULL CHECK (source IN ('me', 'them', 'mixed')),
          seq INTEGER NOT NULL,
          idx INTEGER NOT NULL DEFAULT 0,
          speaker TEXT NOT NULL DEFAULT '',
          start_ms INTEGER NOT NULL DEFAULT 0,
          end_ms INTEGER NOT NULL DEFAULT 0,
          text TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_voice_segments_session ON voice_segments(session_id, start_ms, source, idx);

        CREATE TABLE IF NOT EXISTS voice_notes (
          session_id TEXT PRIMARY KEY REFERENCES voice_sessions(id) ON DELETE CASCADE,
          my_notes TEXT NOT NULL DEFAULT '',
          enhanced TEXT,
          enhanced_at TEXT,
          chat TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS voice_dictionary (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('word', 'replace', 'snippet')),
          phrase TEXT NOT NULL,
          replacement TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_voice_dictionary_phrase ON voice_dictionary(workspace_id, person_id, kind, phrase COLLATE NOCASE);

        CREATE TABLE IF NOT EXISTS voice_templates (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          name TEXT NOT NULL,
          instructions TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_voice_templates_person ON voice_templates(workspace_id, person_id, name);

        CREATE TABLE IF NOT EXISTS voice_settings (
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          settings TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, person_id)
        );
      `);
    },
  },
  {
    // Talk (mensajería de equipo como Slack): canales públicos y privados, DMs
    // y grupos de DM, mensajes con hilos, reacciones, archivos, guardados,
    // recordatorios, borradores, programados, presencia, preferencias de
    // aviso, webhooks entrantes y el feed de eventos del tiempo real.
    id: '108_talk',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS talk_channels (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('public', 'private', 'dm', 'group')),
          name TEXT NOT NULL DEFAULT '',
          topic TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          dm_key TEXT,
          created_by TEXT,
          archived_at TEXT,
          last_message_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_talk_channels_name ON talk_channels(workspace_id, name) WHERE kind IN ('public', 'private');
        CREATE UNIQUE INDEX IF NOT EXISTS idx_talk_channels_dm ON talk_channels(workspace_id, dm_key) WHERE dm_key IS NOT NULL;

        CREATE TABLE IF NOT EXISTS talk_members (
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
          last_read_at TEXT,
          notify TEXT NOT NULL DEFAULT 'default' CHECK (notify IN ('default', 'all', 'mentions', 'none')),
          starred INTEGER NOT NULL DEFAULT 0,
          hidden INTEGER NOT NULL DEFAULT 0,
          joined_at TEXT NOT NULL,
          PRIMARY KEY (channel_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_talk_members_user ON talk_members(user_id);

        CREATE TABLE IF NOT EXISTS talk_messages (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          user_id TEXT,
          bot_name TEXT,
          parent_id TEXT,
          body TEXT NOT NULL DEFAULT '',
          files TEXT NOT NULL DEFAULT '[]',
          unfurls TEXT NOT NULL DEFAULT '[]',
          mentions TEXT NOT NULL DEFAULT '[]',
          broadcast TEXT,
          also_in_channel INTEGER NOT NULL DEFAULT 0,
          reply_count INTEGER NOT NULL DEFAULT 0,
          reply_users TEXT NOT NULL DEFAULT '[]',
          last_reply_at TEXT,
          edited_at TEXT,
          deleted_at TEXT,
          pinned_at TEXT,
          pinned_by TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_messages_channel ON talk_messages(channel_id, parent_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_talk_messages_parent ON talk_messages(parent_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_talk_messages_ws ON talk_messages(workspace_id, created_at);

        -- Búsqueda: índice de texto completo (FTS5, lo soportan libsql y Turso) sobre el texto de los mensajes.
        CREATE VIRTUAL TABLE IF NOT EXISTS talk_messages_fts USING fts5(body, content='talk_messages', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
        CREATE TRIGGER IF NOT EXISTS talk_messages_fts_ai AFTER INSERT ON talk_messages BEGIN
          INSERT INTO talk_messages_fts(rowid, body) VALUES (new.rowid, new.body);
        END;
        CREATE TRIGGER IF NOT EXISTS talk_messages_fts_ad AFTER DELETE ON talk_messages BEGIN
          INSERT INTO talk_messages_fts(talk_messages_fts, rowid, body) VALUES ('delete', old.rowid, old.body);
        END;
        CREATE TRIGGER IF NOT EXISTS talk_messages_fts_au AFTER UPDATE OF body ON talk_messages BEGIN
          INSERT INTO talk_messages_fts(talk_messages_fts, rowid, body) VALUES ('delete', old.rowid, old.body);
          INSERT INTO talk_messages_fts(rowid, body) VALUES (new.rowid, new.body);
        END;

        CREATE TABLE IF NOT EXISTS talk_reactions (
          message_id TEXT NOT NULL REFERENCES talk_messages(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          emoji TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (message_id, user_id, emoji)
        );

        CREATE TABLE IF NOT EXISTS talk_files (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          message_id TEXT,
          user_id TEXT NOT NULL,
          url TEXT NOT NULL,
          name TEXT NOT NULL,
          mime TEXT NOT NULL,
          size INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_files_channel ON talk_files(channel_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_talk_files_message ON talk_files(message_id);

        CREATE TABLE IF NOT EXISTS talk_thread_follows (
          message_id TEXT NOT NULL REFERENCES talk_messages(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          last_read_at TEXT,
          PRIMARY KEY (message_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_talk_follows_user ON talk_thread_follows(user_id);

        CREATE TABLE IF NOT EXISTS talk_saved (
          user_id TEXT NOT NULL,
          message_id TEXT NOT NULL REFERENCES talk_messages(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          done_at TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, message_id)
        );

        CREATE TABLE IF NOT EXISTS talk_reminders (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          message_id TEXT REFERENCES talk_messages(id) ON DELETE CASCADE,
          text TEXT NOT NULL DEFAULT '',
          remind_at TEXT NOT NULL,
          sent_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_reminders_due ON talk_reminders(sent_at, remind_at);

        CREATE TABLE IF NOT EXISTS talk_drafts (
          user_id TEXT NOT NULL,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          parent_id TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, channel_id, parent_id)
        );

        CREATE TABLE IF NOT EXISTS talk_scheduled (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          parent_id TEXT,
          body TEXT NOT NULL,
          files TEXT NOT NULL DEFAULT '[]',
          send_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
          claimed_at TEXT,
          message_id TEXT,
          error TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_scheduled_due ON talk_scheduled(status, send_at);

        CREATE TABLE IF NOT EXISTS talk_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          workspace_id TEXT NOT NULL,
          channel_id TEXT,
          user_id TEXT,
          actor_id TEXT,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_events_ws ON talk_events(workspace_id, id);

        CREATE TABLE IF NOT EXISTS talk_presence (
          workspace_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          last_seen_at TEXT,
          away INTEGER NOT NULL DEFAULT 0,
          status_emoji TEXT NOT NULL DEFAULT '',
          status_text TEXT NOT NULL DEFAULT '',
          status_expires_at TEXT,
          dnd_until TEXT,
          PRIMARY KEY (workspace_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS talk_prefs (
          workspace_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          notify TEXT NOT NULL DEFAULT 'mentions' CHECK (notify IN ('all', 'mentions', 'none')),
          email TEXT NOT NULL DEFAULT 'mentions' CHECK (email IN ('mentions', 'off')),
          keywords TEXT NOT NULL DEFAULT '',
          locale TEXT,
          PRIMARY KEY (workspace_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS talk_email_queue (
          notification_id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          due_at TEXT NOT NULL,
          sent_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_talk_email_due ON talk_email_queue(sent_at, due_at);

        CREATE TABLE IF NOT EXISTS talk_hooks (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Rec (como Loom): videos de pantalla y cámara, carpetas por espacio
    // (personal o del workspace), vistas por visor y comentarios/reacciones
    // con marca de tiempo. Todo en una migración (id reservado 107).
    id: '107_rec',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS rec_folders (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          space TEXT NOT NULL DEFAULT 'personal' CHECK (space IN ('personal', 'workspace')),
          name TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_rec_folders_ws ON rec_folders(workspace_id, space, name);

        CREATE TABLE IF NOT EXISTS rec_videos (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT NOT NULL,
          share_id TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL DEFAULT '',
          title_source TEXT NOT NULL DEFAULT 'auto',
          description TEXT NOT NULL DEFAULT '',
          chapters TEXT NOT NULL DEFAULT '[]',
          chapters_source TEXT NOT NULL DEFAULT 'auto',
          folder_id TEXT REFERENCES rec_folders(id) ON DELETE SET NULL,
          space TEXT NOT NULL DEFAULT 'personal' CHECK (space IN ('personal', 'workspace')),
          mode TEXT NOT NULL DEFAULT 'screen_camera',
          status TEXT NOT NULL DEFAULT 'recording' CHECK (status IN ('recording', 'ready', 'failed')),
          url TEXT,
          content_type TEXT NOT NULL DEFAULT 'video/webm',
          size INTEGER NOT NULL DEFAULT 0,
          audio_url TEXT,
          thumb_url TEXT,
          gif_url TEXT,
          thumb_at REAL,
          thumb_for TEXT,
          gif_for TEXT,
          duration_sec REAL NOT NULL DEFAULT 0,
          width INTEGER NOT NULL DEFAULT 0,
          height INTEGER NOT NULL DEFAULT 0,
          trim_start REAL NOT NULL DEFAULT 0,
          trim_end REAL,
          privacy TEXT NOT NULL DEFAULT 'link' CHECK (privacy IN ('link', 'workspace')),
          password_hash TEXT,
          expires_at TEXT,
          allow_download INTEGER NOT NULL DEFAULT 1,
          allow_comments INTEGER NOT NULL DEFAULT 1,
          notify INTEGER NOT NULL DEFAULT 1,
          cta_label TEXT,
          cta_url TEXT,
          cta_mode TEXT NOT NULL DEFAULT 'always' CHECK (cta_mode IN ('always', 'end')),
          transcript TEXT NOT NULL DEFAULT '[]',
          transcript_status TEXT NOT NULL DEFAULT 'none',
          transcript_error TEXT,
          transcript_lang TEXT,
          summary TEXT NOT NULL DEFAULT '',
          summary_source TEXT NOT NULL DEFAULT 'auto',
          summary_trim TEXT,
          trimmed_url TEXT,
          trimmed_for TEXT,
          comments_require_account INTEGER NOT NULL DEFAULT 0,
          processing_at TEXT,
          views INTEGER NOT NULL DEFAULT 0,
          last_viewed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_rec_videos_ws ON rec_videos(workspace_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_rec_videos_folder ON rec_videos(folder_id);
        CREATE INDEX IF NOT EXISTS idx_rec_videos_pending ON rec_videos(transcript_status, processing_at);

        CREATE TABLE IF NOT EXISTS rec_views (
          id TEXT PRIMARY KEY,
          video_id TEXT NOT NULL REFERENCES rec_videos(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          viewer_key TEXT NOT NULL,
          user_id TEXT,
          viewer_name TEXT NOT NULL DEFAULT '',
          watched_sec REAL NOT NULL DEFAULT 0,
          max_position REAL NOT NULL DEFAULT 0,
          duration_sec REAL NOT NULL DEFAULT 0,
          cta_clicks INTEGER NOT NULL DEFAULT 0,
          ranges TEXT NOT NULL DEFAULT '[]',
          ip_hash TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          started_at TEXT NOT NULL,
          last_ping_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_rec_views_video ON rec_views(video_id, started_at DESC);
        CREATE INDEX IF NOT EXISTS idx_rec_views_viewer ON rec_views(video_id, viewer_key);

        CREATE TABLE IF NOT EXISTS rec_comments (
          id TEXT PRIMARY KEY,
          video_id TEXT NOT NULL REFERENCES rec_videos(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          parent_id TEXT,
          kind TEXT NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment', 'reaction')),
          body TEXT NOT NULL DEFAULT '',
          emoji TEXT,
          at_sec REAL,
          user_id TEXT,
          author_name TEXT NOT NULL DEFAULT '',
          viewer_key TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_rec_comments_video ON rec_comments(video_id, created_at);
      `);
    },
  },
  {
    // Docs como plataforma (tanda D4): eventos de página hacia Flow y
    // webhooks (con un tope por página para las ediciones), bases
    // sincronizadas con GitHub, Jira, Salesforce o el CRM (se refrescan por
    // cron con claim) y notas de reunión con IA.
    id: '096_docs_platform',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_event_marks (
          page_id TEXT PRIMARY KEY REFERENCES docs_pages(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          actor_id TEXT,
          due_at TEXT NOT NULL,
          claimed_until TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_docs_event_marks_due ON docs_event_marks(due_at);
        CREATE TABLE IF NOT EXISTS docs_synced_sources (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          block_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          config TEXT NOT NULL DEFAULT '{}',
          secret TEXT,
          created_by TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          last_error TEXT,
          item_count INTEGER NOT NULL DEFAULT 0,
          interval_min INTEGER NOT NULL DEFAULT 15,
          last_synced_at TEXT,
          next_sync_at TEXT,
          claimed_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (page_id, block_id)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_synced_due ON docs_synced_sources(next_sync_at);
        CREATE TABLE IF NOT EXISTS docs_meetings (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'idle',
          transcript TEXT NOT NULL DEFAULT '',
          summary TEXT NOT NULL DEFAULT '',
          decisions TEXT NOT NULL DEFAULT '[]',
          actions TEXT NOT NULL DEFAULT '[]',
          duration_sec INTEGER NOT NULL DEFAULT 0,
          tasks_claimed_until TEXT,
          last_error TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_docs_meetings_page ON docs_meetings(page_id);
      `);
    },
  },
  {
    // Datos capturados con el acceso de una persona (re-QA D4): cada corrida de
    // Flow, entrega de webhook y llamada a herramienta de un agente guarda con
    // el acceso de quién se armó. Solo esa persona ve sus datos, aunque el
    // flow, el webhook o el agente pasen después a otra.
    // Lo anterior: una corrida queda del dueño actual solo si el historial de
    // versiones muestra que nadie más editó el flow (si no, NULL: nadie ve sus
    // datos). Los webhooks no guardan historial de quién los cambió: sus
    // entregas quedan del dueño actual. Las llamadas de agentes quedan en NULL
    // (las ve quien puede abrir la página que nombran).
    id: '116_captured_by',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE flow_runs ADD COLUMN captured_by TEXT');
      await addColumn(client, 'ALTER TABLE webhook_deliveries ADD COLUMN captured_by TEXT');
      await addColumn(client, 'ALTER TABLE agent_tool_calls ADD COLUMN captured_by TEXT');
      await client.executeMultiple(`
        UPDATE flow_runs SET captured_by = (SELECT f.created_by FROM flow_flows f WHERE f.id = flow_runs.flow_id)
        WHERE captured_by IS NULL AND NOT EXISTS (
          SELECT 1 FROM flow_versions v JOIN flow_flows f ON f.id = v.flow_id
          WHERE v.flow_id = flow_runs.flow_id AND v.created_by IS NOT NULL AND (f.created_by IS NULL OR v.created_by != f.created_by)
        );
        UPDATE webhook_deliveries SET captured_by = (SELECT created_by FROM webhooks w WHERE w.id = webhook_deliveries.webhook_id) WHERE captured_by IS NULL;
      `);
    },
  },  {
    // Paridad de Agents: versiones (borrador/publicada y rollback), registro
    // de cambios, archivos y pares de pregunta-respuesta como conocimiento,
    // sitemaps, simulaciones de varios turnos, puntaje con AI de cada
    // conversación (CSAT, sentimiento, tema, scorecard) y cola de revisión,
    // identidad y memoria del visitante, redacción de datos personales,
    // bloqueos y conexiones MCP.
    id: '120_agents_parity',
    up: async (client) => {
      await addColumn(client, "ALTER TABLE agents ADD COLUMN settings TEXT NOT NULL DEFAULT '{}'");
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN draft TEXT');
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN published_version_id TEXT');
      await addColumn(client, "ALTER TABLE agents ADD COLUMN mcp_servers TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, 'ALTER TABLE agent_knowledge_urls ADD COLUMN origin TEXT');
      await addColumn(client, "ALTER TABLE agent_test_cases ADD COLUMN kind TEXT NOT NULL DEFAULT 'single'");
      await addColumn(client, "ALTER TABLE agent_test_cases ADD COLUMN persona TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE agent_test_cases ADD COLUMN max_turns INTEGER NOT NULL DEFAULT 4');
      await addColumn(client, "ALTER TABLE agent_test_cases ADD COLUMN last_transcript TEXT NOT NULL DEFAULT '[]'");
      await addColumn(client, 'ALTER TABLE agent_runs ADD COLUMN handoff_reason TEXT');
      await addColumn(client, 'ALTER TABLE agent_runs ADD COLUMN question TEXT');
      await addColumn(client, 'ALTER TABLE agent_runs ADD COLUMN unanswered INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE agent_runs ADD COLUMN suggestion_dismissed INTEGER NOT NULL DEFAULT 0');
      for (const col of [
        'visitor_email TEXT',
        'visitor_name TEXT',
        'visitor_ref TEXT',
        'country TEXT',
        'score TEXT',
        'csat INTEGER',
        'sentiment TEXT',
        'topic TEXT',
        'scored_at TEXT',
        'score_claimed_until TEXT',
        'reviewed_at TEXT',
        'reviewed_by TEXT',
        "review_note TEXT NOT NULL DEFAULT ''",
        'redacted_at TEXT',
        'memory_at TEXT',
      ]) {
        await addColumn(client, `ALTER TABLE agent_conversations ADD COLUMN ${col}`);
      }
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS agent_versions (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          number INTEGER NOT NULL,
          snapshot TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_versions_number ON agent_versions(agent_id, number);
        CREATE TABLE IF NOT EXISTS agent_changes (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          person_id TEXT,
          kind TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_changes_agent ON agent_changes(agent_id, created_at);
        CREATE TABLE IF NOT EXISTS agent_knowledge_files (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          size INTEGER NOT NULL DEFAULT 0,
          content TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_knowledge_files_agent ON agent_knowledge_files(agent_id, created_at);
        CREATE TABLE IF NOT EXISTS agent_qa (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          question TEXT NOT NULL,
          variants TEXT NOT NULL DEFAULT '[]',
          answer TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_qa_agent ON agent_qa(agent_id, created_at);
        CREATE TABLE IF NOT EXISTS agent_memories (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          visitor_ref TEXT NOT NULL,
          fact TEXT NOT NULL,
          conversation_id TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_memories_visitor ON agent_memories(agent_id, visitor_ref, created_at);
        CREATE TABLE IF NOT EXISTS agent_blocked_visitors (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          value_hash TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_blocked_value ON agent_blocked_visitors(agent_id, kind, value_hash);
        CREATE TABLE IF NOT EXISTS agent_sitemaps (
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          url TEXT NOT NULL,
          prefix TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending',
          error TEXT,
          pages INTEGER NOT NULL DEFAULT 0,
          listed_at TEXT,
          claimed_until TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (agent_id, url)
        );
        CREATE INDEX IF NOT EXISTS idx_agent_conversations_score ON agent_conversations(agent_id, scored_at);
        CREATE INDEX IF NOT EXISTS idx_agent_conversations_visitor ON agent_conversations(agent_id, visitor_ref);
      `);
    },
  },
  {
    // Chat contra Intercom: equipos con su bandeja (y reglas que asignan a un
    // equipo), vistas guardadas, seguir una conversación, presencia de agentes
    // (quién mira o responde), canal email (entrante por Resend), mensajes
    // salientes y encuestas en el widget. workspace_id = dueño del workspace.
    id: '119_chat_parity',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE chat_conversations ADD COLUMN team_id TEXT');
      await addColumn(client, "ALTER TABLE chat_conversations ADD COLUMN channel TEXT NOT NULL DEFAULT 'web'");
      await addColumn(client, 'ALTER TABLE chat_conversations ADD COLUMN outbound_id TEXT');
      // Message-IDs del hilo de email (JSON), para In-Reply-To y References.
      await addColumn(client, 'ALTER TABLE chat_conversations ADD COLUMN email_thread TEXT');
      await addColumn(client, 'ALTER TABLE chat_assignment_rules ADD COLUMN assign_team_id TEXT');
      await addColumn(client, 'ALTER TABLE chat_assignment_rules ADD COLUMN team_round_robin INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS chat_teams (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_chat_teams_ws ON chat_teams(workspace_id);
        CREATE TABLE IF NOT EXISTS chat_team_members (
          team_id TEXT NOT NULL REFERENCES chat_teams(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (team_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_chat_conversations_team ON chat_conversations(team_id) WHERE team_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS chat_views (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          filters TEXT NOT NULL DEFAULT '{}',
          shared INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_chat_views_ws ON chat_views(workspace_id, user_id);

        CREATE TABLE IF NOT EXISTS chat_conversation_followers (
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (conversation_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_chat_followers_user ON chat_conversation_followers(user_id);

        CREATE TABLE IF NOT EXISTS chat_presence (
          conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          typing INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT NOT NULL,
          PRIMARY KEY (conversation_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS chat_outbound (
          id TEXT PRIMARY KEY,
          widget_id TEXT NOT NULL REFERENCES chat_widgets(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'survey')),
          body TEXT NOT NULL DEFAULT '',
          url_match TEXT NOT NULL DEFAULT 'any' CHECK (url_match IN ('any', 'contains', 'equals')),
          url_value TEXT NOT NULL DEFAULT '',
          delay_seconds INTEGER NOT NULL DEFAULT 0,
          audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'new', 'returning', 'identified')),
          active INTEGER NOT NULL DEFAULT 0,
          created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
          shown_count INTEGER NOT NULL DEFAULT 0,
          reply_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_chat_outbound_widget ON chat_outbound(widget_id, active);
        CREATE TABLE IF NOT EXISTS chat_outbound_seen (
          outbound_id TEXT NOT NULL REFERENCES chat_outbound(id) ON DELETE CASCADE,
          visitor_key TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (outbound_id, visitor_key)
        );
        CREATE TABLE IF NOT EXISTS chat_outbound_responses (
          id TEXT PRIMARY KEY,
          outbound_id TEXT NOT NULL REFERENCES chat_outbound(id) ON DELETE CASCADE,
          visitor_key TEXT NOT NULL,
          score INTEGER NOT NULL,
          comment TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (outbound_id, visitor_key)
        );

        CREATE TABLE IF NOT EXISTS chat_audit_log (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          actor_id TEXT,
          action TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '{}',
          ip TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_chat_audit_ws ON chat_audit_log(workspace_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS chat_inbound_emails (
          email_id TEXT PRIMARY KEY,
          conversation_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
    },
  },
  {
    // Cal: paridad con Calendly / Cal.com. Tipos de evento secretos y de
    // encuesta (meeting polls), marca sin "Powered by" y píxeles de
    // seguimiento, calendarios elegidos por persona (Google y Outlook),
    // reuniones de Zoom / Teams generadas por reserva, workflows con
    // disparadores (reservar, cancelar, reprogramar, no-show, fin), SMS y
    // webhook como pasos, reconfirmación, agendar en nombre de otro, embudo de
    // routing forms, registro de actividad y encuestas de horario.
    id: '118_cal_parity',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE calendar_event_types ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE calendar_event_types ADD COLUMN kind TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE calendar_users ADD COLUMN hide_branding INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, "ALTER TABLE calendar_users ADD COLUMN tracking TEXT NOT NULL DEFAULT '{}'");
      await addColumn(client, "ALTER TABLE calendar_users ADD COLUMN calendars TEXT NOT NULL DEFAULT '{}'");
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN google_calendar_id TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN outlook_event_id TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN zoom_meeting_id TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN icloud_event_url TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN reconfirmed_at TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN routing_submission_id TEXT');
      await addColumn(client, 'ALTER TABLE calendar_bookings ADD COLUMN booked_by TEXT');
      await addColumn(client, "ALTER TABLE calendar_workflow_steps ADD COLUMN trigger TEXT NOT NULL DEFAULT 'start'");
      await addColumn(client, "ALTER TABLE calendar_workflow_steps ADD COLUMN channel TEXT NOT NULL DEFAULT 'email'");
      await addColumn(client, "ALTER TABLE calendar_workflow_steps ADD COLUMN target TEXT NOT NULL DEFAULT ''");
      // Secreto whsec_ (cifrado) para firmar los pasos webhook como los webhooks del workspace.
      await addColumn(client, "ALTER TABLE calendar_workflow_steps ADD COLUMN secret TEXT NOT NULL DEFAULT ''");
      // Zona horaria de cada invitado extra (encuestas: cada uno ve la hora en la suya).
      await addColumn(client, "ALTER TABLE calendar_bookings ADD COLUMN guest_timezones TEXT NOT NULL DEFAULT '{}'");
      // Routing por consulta al CRM: la regla mira si el email es un contacto y puede reservar con su owner.
      await addColumn(client, "ALTER TABLE calendar_routing_rules ADD COLUMN crm_match TEXT NOT NULL DEFAULT ''");
      await addColumn(client, 'ALTER TABLE calendar_routing_rules ADD COLUMN route_to_owner INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_calendar_bookings_routing ON calendar_bookings(routing_submission_id);
        CREATE INDEX IF NOT EXISTS idx_calendar_bookings_email ON calendar_bookings(invitee_email);

        CREATE TABLE IF NOT EXISTS calendar_sms_settings (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          account_sid TEXT NOT NULL DEFAULT '',
          auth_token TEXT NOT NULL DEFAULT '',
          from_number TEXT NOT NULL DEFAULT '',
          allowed_codes TEXT NOT NULL DEFAULT '',
          daily_limit INTEGER NOT NULL DEFAULT 200,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS calendar_sms_sends (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          booking_id TEXT,
          step_id TEXT,
          starts_at TEXT,
          sent_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_sms_sends_user ON calendar_sms_sends(user_id, sent_at);
        CREATE INDEX IF NOT EXISTS idx_calendar_sms_sends_step ON calendar_sms_sends(step_id, booking_id);

        CREATE TABLE IF NOT EXISTS calendar_activity (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          actor_id TEXT,
          action TEXT NOT NULL,
          target_type TEXT NOT NULL DEFAULT '',
          target_id TEXT NOT NULL DEFAULT '',
          summary TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_activity_user ON calendar_activity(user_id, created_at);

        CREATE TABLE IF NOT EXISTS calendar_polls (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          duration_min INTEGER NOT NULL DEFAULT 30,
          location TEXT NOT NULL DEFAULT '',
          token TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'booked', 'closed')),
          event_type_id TEXT REFERENCES calendar_event_types(id) ON DELETE SET NULL,
          booking_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_polls_user ON calendar_polls(user_id, created_at);

        CREATE TABLE IF NOT EXISTS calendar_poll_options (
          id TEXT PRIMARY KEY,
          poll_id TEXT NOT NULL REFERENCES calendar_polls(id) ON DELETE CASCADE,
          starts_at TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_calendar_poll_options_poll ON calendar_poll_options(poll_id, position);

        CREATE TABLE IF NOT EXISTS calendar_poll_votes (
          id TEXT PRIMARY KEY,
          poll_id TEXT NOT NULL REFERENCES calendar_polls(id) ON DELETE CASCADE,
          voter_name TEXT NOT NULL,
          voter_email TEXT NOT NULL,
          option_ids TEXT NOT NULL DEFAULT '[]',
          timezone TEXT NOT NULL DEFAULT '',
          edit_token TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (poll_id, voter_email)
        );
      `);
    },
  },
  {
    // Docs D5: sitio publicado (dominio propio, indexación, analítica de
    // visitas), vistas por página dentro del workspace y, por página
    // publicada, "duplicar como plantilla" y SEO propio.
    id: '117_docs_d5',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN allow_duplicate INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN seo_description TEXT');
      await addColumn(client, 'ALTER TABLE docs_pages ADD COLUMN seo_noindex INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_sites (
          workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          indexing INTEGER NOT NULL DEFAULT 1,
          locale TEXT,
          hostname TEXT UNIQUE,
          verified INTEGER NOT NULL DEFAULT 0,
          verified_at TEXT,
          verify_token TEXT,
          domain_added_at TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS docs_page_views (
          page_id TEXT NOT NULL REFERENCES docs_pages(id) ON DELETE CASCADE,
          viewer_id TEXT NOT NULL,
          day TEXT NOT NULL,
          views INTEGER NOT NULL DEFAULT 1,
          last_at TEXT NOT NULL,
          PRIMARY KEY (page_id, viewer_id, day)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_page_views_page ON docs_page_views(page_id, day);
        CREATE TABLE IF NOT EXISTS docs_site_views (
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          page_id TEXT NOT NULL,
          day TEXT NOT NULL,
          visitor TEXT NOT NULL,
          views INTEGER NOT NULL DEFAULT 1,
          referrer TEXT,
          PRIMARY KEY (workspace_id, page_id, day, visitor)
        );
        CREATE INDEX IF NOT EXISTS idx_docs_site_views_day ON docs_site_views(workspace_id, day);
      `);
    },
  },
  {
    // Paridad de Notes con Evernote: pilas de libretas (stack), notas
    // bloqueadas con contraseña (locked: sobre cifrado en el navegador, el
    // servidor nunca ve la contraseña ni el texto), plantillas propias y
    // búsquedas guardadas por persona.
    id: '122_notes_parity',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE note_notebooks ADD COLUMN stack TEXT');
      await addColumn(client, 'ALTER TABLE notes ADD COLUMN locked TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS note_templates (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          name TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_note_templates_owner ON note_templates(workspace_id, person_id, name);
        CREATE TABLE IF NOT EXISTS note_saved_searches (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          name TEXT NOT NULL,
          query TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_note_saved_searches_owner ON note_saved_searches(workspace_id, person_id, name);
      `);
    },
  },
  {
    // Link: paridad con Dub/Bitly (conversiones, cloaking, seguridad del
    // destino, registro de actividad, deep linking diferido, plantillas y
    // marcos de QR, integraciones Shopify/Segment y temas de la bio).
    id: '123_link_parity',
    async up(client) {
      await addColumn(client, 'ALTER TABLE links ADD COLUMN track_conversion INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN cloak INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN safety TEXT');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN safety_reason TEXT');
      await addColumn(client, 'ALTER TABLE links ADD COLUMN safety_checked_at TEXT');
      await addColumn(client, 'ALTER TABLE clicks ADD COLUMN click_id TEXT');
      await addColumn(client, "ALTER TABLE link_qr_styles ADD COLUMN frame TEXT NOT NULL DEFAULT 'none'");
      await addColumn(client, 'ALTER TABLE link_qr_styles ADD COLUMN label TEXT');
      await addColumn(client, "ALTER TABLE link_bio ADD COLUMN theme TEXT NOT NULL DEFAULT 'auto'");
      await addColumn(client, 'ALTER TABLE link_bio ADD COLUMN accent TEXT');
      await addColumn(client, 'ALTER TABLE link_domains ADD COLUMN safety_checked_at TEXT');
      await client.executeMultiple(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_clicks_click_id ON clicks(click_id) WHERE click_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_links_safety ON links(safety) WHERE safety IS NOT NULL;

        CREATE TABLE IF NOT EXISTS link_customers (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          external_id TEXT NOT NULL,
          link_id TEXT REFERENCES links(id) ON DELETE SET NULL,
          click_id TEXT,
          name TEXT,
          email TEXT,
          stripe_customer_id TEXT,
          country TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, external_id)
        );
        CREATE INDEX IF NOT EXISTS idx_link_customers_stripe ON link_customers(user_id, stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS link_conversions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
          click_id TEXT,
          type TEXT NOT NULL,
          event_name TEXT NOT NULL,
          customer_external_id TEXT,
          amount INTEGER NOT NULL DEFAULT 0,
          currency TEXT,
          invoice_id TEXT,
          source TEXT NOT NULL DEFAULT 'api',
          country TEXT,
          device TEXT,
          metadata TEXT,
          ts TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_link_conv_link_ts ON link_conversions(link_id, ts);
        CREATE INDEX IF NOT EXISTS idx_link_conv_user_ts ON link_conversions(user_id, ts);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_link_conv_invoice ON link_conversions(user_id, invoice_id) WHERE invoice_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_link_conv_lead ON link_conversions(user_id, customer_external_id, event_name)
          WHERE type = 'lead' AND customer_external_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS link_activity (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          link_id TEXT,
          slug TEXT NOT NULL,
          actor_id TEXT,
          via TEXT NOT NULL DEFAULT 'app',
          action TEXT NOT NULL,
          changes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_link_activity_user ON link_activity(user_id, id);
        CREATE INDEX IF NOT EXISTS idx_link_activity_link ON link_activity(link_id, id);

        CREATE TABLE IF NOT EXISTS link_deferred (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          fingerprint TEXT NOT NULL,
          link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
          click_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_link_deferred_fp ON link_deferred(fingerprint, created_at);

        CREATE TABLE IF NOT EXISTS link_qr_templates (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          style TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_link_qr_templates_user ON link_qr_templates(user_id, created_at);

        CREATE TABLE IF NOT EXISTS link_publishable_keys (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          key TEXT NOT NULL UNIQUE,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS link_integrations (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          token TEXT UNIQUE,
          secrets TEXT NOT NULL DEFAULT '',
          settings TEXT NOT NULL DEFAULT '{}',
          last_used_at TEXT,
          last_error TEXT,
          connected_by TEXT,
          connected_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, kind)
        );
      `);
    },
  },
  {
    // Paridad de Flow: borrador por persona (flow_drafts; lo que corre sigue
    // siendo graph), carpetas, variables por persona, protección ante
    // avalanchas (corridas retenidas: held), concurrencia por flow y
    // disparadores por polling (RSS, HTTP, filas nuevas de Sheets).
    id: '121_flow_parity',
    up: async (client) => {
      for (const col of [
        'folder_id TEXT',
        'flood_limit INTEGER NOT NULL DEFAULT 0',
        'max_concurrency INTEGER NOT NULL DEFAULT 0',
        'poll_state TEXT',
        'next_poll_at TEXT',
      ]) {
        await addColumn(client, `ALTER TABLE flow_flows ADD COLUMN ${col}`);
      }
      await addColumn(client, 'ALTER TABLE flow_runs ADD COLUMN held INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS flow_folders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_flow_folders_user ON flow_folders(user_id, name);
        CREATE TABLE IF NOT EXISTS flow_drafts (
          flow_id TEXT NOT NULL REFERENCES flow_flows(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          graph TEXT NOT NULL,
          rev INTEGER NOT NULL DEFAULT 1,
          base_version INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (flow_id, person_id)
        );
        CREATE TABLE IF NOT EXISTS flow_variables (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (user_id, person_id, key)
        );
        CREATE INDEX IF NOT EXISTS idx_flow_flows_poll ON flow_flows(trigger_type, enabled, next_poll_at);
        CREATE INDEX IF NOT EXISTS idx_flow_flows_folder ON flow_flows(user_id, folder_id);
        CREATE INDEX IF NOT EXISTS idx_flow_runs_user_status ON flow_runs(user_id, status, created_at);
        CREATE INDEX IF NOT EXISTS idx_flow_runs_held ON flow_runs(flow_id, held) WHERE held = 1;
      `);
    },
  },
  {
    // Board: paridad con Excalidraw+ y Miro. Feed de tiempo real (cursores,
    // cambios en vivo, seguir y traer a todos), papelera, carpetas, texto
    // para buscar dentro de las pizarras y registro de actividad.
    id: '125_board_parity',
    async up(client) {
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN deleted_at TEXT');
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN deleted_by TEXT');
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN folder_id TEXT');
      await addColumn(client, "ALTER TABLE boards ADD COLUMN search_text TEXT NOT NULL DEFAULT ''");
      // 0 = falta llenar search_text (pizarras de antes); el cron lo llena por lotes con claim (2 = tomada).
      await addColumn(client, 'ALTER TABLE boards ADD COLUMN search_indexed INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_boards_deleted ON boards(workspace_id, deleted_at) WHERE deleted_at IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_boards_folder ON boards(workspace_id, folder_id) WHERE folder_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_boards_search_pending ON boards(search_indexed) WHERE search_indexed != 1;

        CREATE TABLE IF NOT EXISTS board_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          board_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          socket_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_board_events_board ON board_events(board_id, id);
        CREATE INDEX IF NOT EXISTS idx_board_events_created ON board_events(created_at);

        CREATE TABLE IF NOT EXISTS board_folders (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_board_folders_ws ON board_folders(workspace_id, name);

        CREATE TABLE IF NOT EXISTS board_audit (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          board_id TEXT,
          board_name TEXT,
          actor_id TEXT,
          via TEXT NOT NULL DEFAULT 'app',
          action TEXT NOT NULL,
          data TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_board_audit_ws ON board_audit(workspace_id, created_at DESC);

        -- Presencia efímera: una fila por pizarra y por instancia del servidor (upsert ≤ 4 Hz).
        CREATE TABLE IF NOT EXISTS board_presence (
          board_id TEXT NOT NULL,
          instance_id TEXT NOT NULL,
          payload TEXT NOT NULL DEFAULT '[]',
          seq INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (board_id, instance_id)
        );
      `);
    },
  },
  {
    // Paridad de Robots: ajustes por robot (tabla acumulada, columnas con IA,
    // email de cambios, envíos a CRM / Sheets / Airtable, país), la tabla
    // acumulada de filas entre corridas (robot_rows, con captured_by: las filas
    // capturadas con un login solo las ven quien armó el robot y los admins),
    // caché de las columnas con IA y, por corrida, con el acceso de quién se
    // capturó (captured_by) y el resultado de los envíos (exports).
    id: '124_robots_parity',
    up: async (client) => {
      await addColumn(client, "ALTER TABLE robots ADD COLUMN settings TEXT NOT NULL DEFAULT '{}'");
      await addColumn(client, 'ALTER TABLE robot_runs ADD COLUMN captured_by TEXT');
      await addColumn(client, 'ALTER TABLE robot_runs ADD COLUMN exports TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS robot_rows (
          id TEXT PRIMARY KEY,
          robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          row_key TEXT NOT NULL,
          data TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          first_run_id TEXT,
          last_run_id TEXT,
          first_seen_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          changed_at TEXT,
          removed_at TEXT,
          captured_by TEXT,
          UNIQUE (robot_id, row_key)
        );
        CREATE INDEX IF NOT EXISTS idx_robot_rows_robot ON robot_rows(robot_id, status, first_seen_at);
        CREATE TABLE IF NOT EXISTS robot_ai_cache (
          robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
          col TEXT NOT NULL,
          row_hash TEXT NOT NULL,
          value TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (robot_id, col, row_hash)
        );
      `);
    },
  },
  {
    // Hub de importación (/app/settings/import): import_jobs deja de limitar
    // `app` con un CHECK (el registro de fuentes de lib/import-registry.ts
    // decide qué app y fuente existen) y los items se buscan por tipo (Notion
    // por API lee páginas y bases por separado).
    id: '129_import_hub',
    up: async (client) => {
      const tableSql = async () =>
        String((await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'import_jobs'")).rows[0]?.sql ?? '');
      const sql = await tableSql();
      if (sql && /CHECK\s*\(\s*app\s+IN/i.test(sql)) {
        const createNew = sql
          .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?import_jobs["`]?/i, 'CREATE TABLE import_jobs_new')
          .replace(/\s*CHECK\s*\(\s*app\s+IN\s*\([^)]*\)\s*\)/i, '');
        const indexes = (
          await client.execute("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'import_jobs' AND sql IS NOT NULL")
        ).rows.map((r) =>
          String(r.sql).replace(/^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i, (_m, u?: string) => `CREATE ${u ?? ''}INDEX IF NOT EXISTS `),
        );
        try {
          await client.migrate([
            'DROP TABLE IF EXISTS import_jobs_new',
            createNew,
            'INSERT INTO import_jobs_new SELECT * FROM import_jobs',
            'DROP TABLE import_jobs',
            'ALTER TABLE import_jobs_new RENAME TO import_jobs',
            ...indexes,
          ]);
        } catch (err) {
          // Otra instancia ya reconstruyó la tabla (carrera al arrancar).
          if (/CHECK\s*\(\s*app\s+IN/i.test(await tableSql())) throw err;
        }
      }
      await client.execute('CREATE INDEX IF NOT EXISTS idx_import_job_items_kind ON import_job_items(job_id, kind, seq)');
      // Cuándo se escribió por última vez cada registro importado: si después
      // se editó en zerosoft, reimportar no lo pisa (salvo que se pida).
      await addColumn(client, 'ALTER TABLE crm_external_ids ADD COLUMN imported_at TEXT');
      await addColumn(client, 'ALTER TABLE import_external_ids ADD COLUMN imported_at TEXT');
      // CRM: registros importados que quedaron con el owner por defecto porque
      // su owner del otro CRM todavía no era miembro. Cuando esa persona se
      // une (lib/crm-import-owners.ts), pasan a ser suyos si nadie los tocó.
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS crm_import_pending_owners (
          workspace_id TEXT NOT NULL,
          email TEXT NOT NULL,
          provider TEXT NOT NULL,
          external_owner_id TEXT NOT NULL,
          entity TEXT NOT NULL CHECK (entity IN ('company', 'contact', 'deal', 'activity')),
          record_id TEXT NOT NULL,
          default_owner_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (workspace_id, entity, record_id)
        );
        CREATE INDEX IF NOT EXISTS idx_crm_import_pending_owners_email ON crm_import_pending_owners(workspace_id, email);
      `);
    },
  },
  {
    // Workspace como equipo de todas las apps: ficha por owner, roles con
    // guest y acceso por app, invitaciones por email, onboarding y subequipos
    // del workspace. Aditiva (ver lib/schema/workspace-migrations.ts).
    id: '128_workspace_teams',
    up: workspaceTeamsUp,
  },
  {
    // CRM: quién creó y quién editó por última vez cada workflow, para pausar
    // los que tienen webhooks cuando esa persona sale del workspace.
    id: '130_crm_workflow_authors',
    async up(client) {
      await addColumn(client, 'ALTER TABLE crm_workflows ADD COLUMN created_by TEXT');
      await addColumn(client, 'ALTER TABLE crm_workflows ADD COLUMN updated_by TEXT');
    },
  },
  {
    // Voice, ronda 2 de paridad (Wispr Flow + Granola): carpetas de reuniones,
    // compartir una reunión por link con permisos (workspace, personas o
    // cualquiera) y revocable, recipes y transforms (prompts guardados),
    // asistentes y evento del calendario de cada reunión, brief previo y email
    // de seguimiento, diccionario del equipo y ajustes del workspace (borrado
    // automático de transcripciones).
    id: '126_voice_parity_2',
    up: async (client) => {
      for (const col of ['folder_id TEXT', "attendees TEXT NOT NULL DEFAULT '[]'", 'event_key TEXT', 'transcript_deleted_at TEXT']) {
        await addColumn(client, `ALTER TABLE voice_sessions ADD COLUMN ${col}`);
      }
      await addColumn(client, 'ALTER TABLE voice_notes ADD COLUMN brief TEXT');
      await addColumn(client, 'ALTER TABLE voice_notes ADD COLUMN followup TEXT');
      await addColumn(client, 'ALTER TABLE voice_dictionary ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_voice_sessions_folder ON voice_sessions(workspace_id, person_id, folder_id);
        CREATE INDEX IF NOT EXISTS idx_voice_sessions_event ON voice_sessions(workspace_id, person_id, event_key);
        CREATE INDEX IF NOT EXISTS idx_voice_dictionary_shared ON voice_dictionary(workspace_id, shared);

        CREATE TABLE IF NOT EXISTS voice_folders (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          parent_id TEXT,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_voice_folders_person ON voice_folders(workspace_id, person_id, parent_id);

        CREATE TABLE IF NOT EXISTS voice_shares (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL UNIQUE REFERENCES voice_sessions(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          token TEXT NOT NULL UNIQUE,
          access TEXT NOT NULL DEFAULT 'workspace' CHECK (access IN ('workspace', 'people', 'anyone')),
          include_transcript INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_voice_shares_ws ON voice_shares(workspace_id, access);

        CREATE TABLE IF NOT EXISTS voice_share_people (
          share_id TEXT NOT NULL REFERENCES voice_shares(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (share_id, person_id)
        );
        CREATE INDEX IF NOT EXISTS idx_voice_share_people_person ON voice_share_people(person_id);

        CREATE TABLE IF NOT EXISTS voice_prompts (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('recipe', 'transform')),
          name TEXT NOT NULL,
          prompt TEXT NOT NULL,
          shared INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_voice_prompts_person ON voice_prompts(workspace_id, kind, person_id);

        CREATE TABLE IF NOT EXISTS voice_workspace_settings (
          workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          settings TEXT NOT NULL DEFAULT '{}',
          updated_by TEXT,
          updated_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Paridad de Talk, ronda 2: huddles (WebRTC con señalización por el feed),
    // canvas del canal (bloques del editor de Docs), listas con campos e hilo
    // por ítem, secciones propias del sidebar, perfiles (cargo, zona horaria y
    // campos del workspace), horario de no molestar y push, invitados con
    // acceso a canales puntuales, slash commands de apps, retención y resúmenes
    // de IA guardados.
    id: '127_talk_parity_2',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS talk_guests (
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          invited_by TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_talk_guests_user ON talk_guests(user_id);
        CREATE TABLE IF NOT EXISTS talk_guest_invites (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          channel_ids TEXT NOT NULL DEFAULT '[]',
          token_hash TEXT NOT NULL,
          invited_by TEXT,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          accepted_at TEXT,
          accepted_user_id TEXT,
          UNIQUE (workspace_id, email)
        );
        CREATE INDEX IF NOT EXISTS idx_talk_guest_invites_token ON talk_guest_invites(token_hash);

        CREATE TABLE IF NOT EXISTS talk_sections (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          sort TEXT NOT NULL DEFAULT 'alpha' CHECK (sort IN ('alpha', 'recent')),
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_sections_user ON talk_sections(workspace_id, user_id, position);
        CREATE TABLE IF NOT EXISTS talk_section_items (
          user_id TEXT NOT NULL,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          section_id TEXT NOT NULL REFERENCES talk_sections(id) ON DELETE CASCADE,
          PRIMARY KEY (user_id, channel_id)
        );

        CREATE TABLE IF NOT EXISTS talk_profiles (
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          pronouns TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          timezone TEXT NOT NULL DEFAULT '',
          fields TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS talk_profile_fields (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_profile_fields_ws ON talk_profile_fields(workspace_id, position);

        CREATE TABLE IF NOT EXISTS talk_huddles (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          started_by TEXT NOT NULL,
          message_id TEXT,
          started_at TEXT NOT NULL,
          ended_at TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_talk_huddles_live ON talk_huddles(channel_id) WHERE ended_at IS NULL;
        CREATE TABLE IF NOT EXISTS talk_huddle_peers (
          huddle_id TEXT NOT NULL REFERENCES talk_huddles(id) ON DELETE CASCADE,
          peer_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          muted INTEGER NOT NULL DEFAULT 0,
          sharing INTEGER NOT NULL DEFAULT 0,
          video INTEGER NOT NULL DEFAULT 0,
          joined_at TEXT NOT NULL,
          seen_at TEXT NOT NULL,
          PRIMARY KEY (huddle_id, peer_id)
        );
        CREATE INDEX IF NOT EXISTS idx_talk_huddle_peers_seen ON talk_huddle_peers(seen_at);

        CREATE TABLE IF NOT EXISTS talk_canvases (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '[]',
          body_text TEXT NOT NULL DEFAULT '',
          rev INTEGER NOT NULL DEFAULT 1,
          created_by TEXT,
          updated_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_talk_canvases_channel ON talk_canvases(channel_id);

        CREATE TABLE IF NOT EXISTS talk_lists (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          fields TEXT NOT NULL DEFAULT '[]',
          views TEXT NOT NULL DEFAULT '[]',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_lists_channel ON talk_lists(channel_id, created_at);
        CREATE TABLE IF NOT EXISTS talk_list_items (
          id TEXT PRIMARY KEY,
          list_id TEXT NOT NULL REFERENCES talk_lists(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT '',
          data TEXT NOT NULL DEFAULT '{}',
          position REAL NOT NULL DEFAULT 0,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_list_items_list ON talk_list_items(list_id, position);
        CREATE TABLE IF NOT EXISTS talk_list_comments (
          id TEXT PRIMARY KEY,
          item_id TEXT NOT NULL REFERENCES talk_list_items(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_list_comments_item ON talk_list_comments(item_id, created_at);

        CREATE TABLE IF NOT EXISTS talk_commands (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          command TEXT NOT NULL,
          url TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          usage_hint TEXT NOT NULL DEFAULT '',
          secret_enc TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE (workspace_id, command)
        );
        CREATE TABLE IF NOT EXISTS talk_command_responses (
          token_hash TEXT PRIMARY KEY,
          command_id TEXT NOT NULL REFERENCES talk_commands(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          parent_id TEXT,
          uses INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS talk_settings (
          workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          retention_days INTEGER,
          edit_window_minutes INTEGER,
          updated_by TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS talk_ai_summaries (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          ref TEXT NOT NULL DEFAULT '',
          text TEXT NOT NULL,
          sources TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_talk_ai_summaries_user ON talk_ai_summaries(workspace_id, user_id, kind, created_at);
      `);
      // No molestar con horario y push del navegador (preferencias por persona).
      for (const col of [
        'dnd_schedule INTEGER NOT NULL DEFAULT 0',
        "dnd_start TEXT NOT NULL DEFAULT '22:00'",
        "dnd_end TEXT NOT NULL DEFAULT '08:00'",
        "dnd_days TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6'",
        "push TEXT NOT NULL DEFAULT 'mentions'",
        "recap_channels TEXT NOT NULL DEFAULT ''",
      ]) {
        await addColumn(client, `ALTER TABLE talk_prefs ADD COLUMN ${col}`);
      }
    },
  },
  {
    // Asistente de la plataforma (panel lateral y chat del inicio): charlas por
    // persona dentro del workspace, sus mensajes, las acciones de escritura que
    // esperan el clic de confirmación (nunca se ejecutan solas) y el registro
    // de cada herramienta que usó el asistente.
    id: '133_assistant',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS assistant_conversations (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_assistant_conv_person ON assistant_conversations(workspace_id, person_id, updated_at);

        CREATE TABLE IF NOT EXISTS assistant_messages (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
          role TEXT NOT NULL,
          content TEXT NOT NULL DEFAULT '',
          parts TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_assistant_msg_conv ON assistant_messages(conversation_id, created_at);

        CREATE TABLE IF NOT EXISTS assistant_actions (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          tool TEXT NOT NULL,
          input TEXT NOT NULL DEFAULT '{}',
          summary TEXT NOT NULL DEFAULT '',
          details TEXT NOT NULL DEFAULT '[]',
          destructive INTEGER NOT NULL DEFAULT 0,
          confirm_text TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          result TEXT,
          created_at TEXT NOT NULL,
          decided_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_assistant_actions_conv ON assistant_actions(conversation_id, created_at);

        CREATE TABLE IF NOT EXISTS assistant_audit (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          conversation_id TEXT,
          tool TEXT NOT NULL,
          kind TEXT NOT NULL,
          input TEXT NOT NULL DEFAULT '{}',
          outcome TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_assistant_audit_ws ON assistant_audit(workspace_id, created_at);
      `);
    },
  },
  {
    // Agents contra Fin (cierre de paridad): botones y formularios en el chat
    // (ui de cada mensaje), procedimientos (estado por conversación), tests
    // A/B (variante por conversación y corrida), acceso por agente, número de
    // teléfono, conexiones cifradas (Stripe, Shopify, Slack, Messenger e
    // Instagram), embeddings del conocimiento, fuentes externas (Zendesk) y
    // eventos ya procesados de los canales (para no contestar dos veces).
    id: '131_agents_parity',
    async up(client) {
      await addColumn(client, 'ALTER TABLE agent_messages ADD COLUMN ui TEXT');
      await addColumn(client, 'ALTER TABLE chat_messages ADD COLUMN ui TEXT');
      await addColumn(client, 'ALTER TABLE agent_conversations ADD COLUMN procedure_state TEXT');
      await addColumn(client, 'ALTER TABLE agent_conversations ADD COLUMN variant TEXT');
      await addColumn(client, 'ALTER TABLE agent_conversations ADD COLUMN external_ref TEXT');
      await addColumn(client, 'ALTER TABLE agent_runs ADD COLUMN variant TEXT');
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN ab_test TEXT');
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN access TEXT');
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN voice_number TEXT');
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN integrations TEXT');
      await addColumn(client, 'ALTER TABLE agents ADD COLUMN embed_claimed_until TEXT');
      await client.executeMultiple(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_voice_number ON agents(voice_number) WHERE voice_number IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_agent_conversations_external ON agent_conversations(agent_id, external_ref);
        CREATE TABLE IF NOT EXISTS agent_embeddings (
          user_id TEXT NOT NULL,
          hash TEXT NOT NULL,
          model TEXT NOT NULL,
          vector TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, hash, model)
        );
        CREATE TABLE IF NOT EXISTS agent_sources (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          target TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          error TEXT,
          items INTEGER NOT NULL DEFAULT 0,
          synced_at TEXT,
          claimed_until TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL,
          UNIQUE (agent_id, kind, target)
        );
        CREATE TABLE IF NOT EXISTS agent_channel_events (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_channel_events_created ON agent_channel_events(created_at);
      `);
    },
  },
  {
    // Escritorio (desktop/): códigos de un solo uso del login en el navegador
    // del sistema. Se guarda el hash del código, el challenge PKCE (S256) y la
    // persona; vence a los 2 minutos y used_at lo reclama (compare-and-set).
    id: '134_desktop_login',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS desktop_login_codes (
          code_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          challenge TEXT NOT NULL,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          used_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_desktop_login_codes_expires ON desktop_login_codes(expires_at);
      `);
    },
  },
  {
    // Design (como Canva): diseños con páginas en JSON, carpetas personales,
    // favoritos, abiertos recientes, personas con acceso, comentarios fijados
    // en el lienzo, archivos subidos (imágenes y logos), kit de marca del
    // workspace y presencia (quién lo tiene abierto).
    id: '135_design',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS design_folders (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT NOT NULL,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_design_folders_owner ON design_folders(workspace_id, created_by, name);

        CREATE TABLE IF NOT EXISTS design_designs (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_by TEXT NOT NULL,
          folder_id TEXT REFERENCES design_folders(id) ON DELETE SET NULL,
          name TEXT NOT NULL DEFAULT '',
          width INTEGER NOT NULL,
          height INTEGER NOT NULL,
          pages INTEGER NOT NULL DEFAULT 1,
          doc TEXT NOT NULL,
          doc_bytes INTEGER NOT NULL DEFAULT 0,
          search_text TEXT NOT NULL DEFAULT '',
          thumb TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          workspace_access TEXT NOT NULL DEFAULT 'none',
          share_token TEXT,
          is_template INTEGER NOT NULL DEFAULT 0,
          updated_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_design_designs_ws ON design_designs(workspace_id, deleted_at, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_design_designs_creator ON design_designs(workspace_id, created_by, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_design_designs_folder ON design_designs(folder_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_design_designs_share ON design_designs(share_token) WHERE share_token IS NOT NULL;

        CREATE TABLE IF NOT EXISTS design_members (
          design_id TEXT NOT NULL REFERENCES design_designs(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'view',
          added_by TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (design_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_design_members_user ON design_members(user_id);

        CREATE TABLE IF NOT EXISTS design_stars (
          design_id TEXT NOT NULL REFERENCES design_designs(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (design_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS design_opens (
          design_id TEXT NOT NULL REFERENCES design_designs(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          opened_at TEXT NOT NULL,
          PRIMARY KEY (design_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_design_opens_user ON design_opens(user_id, opened_at DESC);

        CREATE TABLE IF NOT EXISTS design_comments (
          id TEXT PRIMARY KEY,
          design_id TEXT NOT NULL REFERENCES design_designs(id) ON DELETE CASCADE,
          page_id TEXT NOT NULL,
          x REAL NOT NULL DEFAULT 0,
          y REAL NOT NULL DEFAULT 0,
          parent_id TEXT REFERENCES design_comments(id) ON DELETE CASCADE,
          author_id TEXT NOT NULL,
          author_name TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL,
          resolved_at TEXT,
          resolved_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_design_comments_design ON design_comments(design_id, created_at);

        CREATE TABLE IF NOT EXISTS design_files (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          uploaded_by TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'upload',
          url TEXT NOT NULL,
          mime TEXT NOT NULL,
          size INTEGER NOT NULL DEFAULT 0,
          width INTEGER NOT NULL DEFAULT 0,
          height INTEGER NOT NULL DEFAULT 0,
          name TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_design_files_owner ON design_files(workspace_id, uploaded_by, created_at DESC);

        CREATE TABLE IF NOT EXISTS design_brand (
          workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          colors TEXT NOT NULL DEFAULT '[]',
          fonts TEXT NOT NULL DEFAULT '{}',
          logos TEXT NOT NULL DEFAULT '[]',
          updated_by TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS design_presence (
          design_id TEXT NOT NULL REFERENCES design_designs(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          page_id TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (design_id, user_id)
        );

        -- Qué imágenes usa cada diseño (se escribe al guardar): una imagen se
        -- sirve a quien la subió o a quien ve un diseño que la usa.
        CREATE TABLE IF NOT EXISTS design_file_refs (
          design_id TEXT NOT NULL REFERENCES design_designs(id) ON DELETE CASCADE,
          file_id TEXT NOT NULL,
          PRIMARY KEY (design_id, file_id)
        );
        CREATE INDEX IF NOT EXISTS idx_design_file_refs_file ON design_file_refs(file_id);
      `);
    },
  },
  {
    // Shop (Shopify / Tiendanube): ver lib/schema/shop-migration.ts.
    id: '138_shop',
    up: shopUp,
  },
  {
    // Analytics (PostHog): proyectos con key pública y secreta, eventos con las
    // columnas que piden las consultas web, personas (con sus distinct_ids),
    // sesiones, grupos, rollups diarios, insights, tableros, cohortes y flags.
    id: '136_analytics',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS analytics_projects (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          public_key TEXT NOT NULL UNIQUE,
          secret_hash TEXT,
          secret_hint TEXT,
          allowed_domains TEXT NOT NULL DEFAULT '[]',
          respect_dnt INTEGER NOT NULL DEFAULT 1,
          anonymize_ip INTEGER NOT NULL DEFAULT 1,
          autocapture INTEGER NOT NULL DEFAULT 1,
          retention_days INTEGER NOT NULL DEFAULT 365,
          tz_offset_min INTEGER NOT NULL DEFAULT 0,
          rolled_through TEXT,
          dirty_from TEXT,
          rollup_claimed_at INTEGER,
          purged_at INTEGER,
          deleted_at INTEGER,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_projects_ws ON analytics_projects(workspace_id, created_at);

        CREATE TABLE IF NOT EXISTS analytics_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id TEXT NOT NULL,
          uuid TEXT,
          event TEXT NOT NULL,
          distinct_id TEXT NOT NULL,
          ts INTEGER NOT NULL,
          session_id TEXT,
          properties TEXT NOT NULL DEFAULT '{}',
          url TEXT,
          pathname TEXT,
          host TEXT,
          referrer TEXT,
          referring_domain TEXT,
          utm_source TEXT,
          utm_medium TEXT,
          utm_campaign TEXT,
          browser TEXT,
          os TEXT,
          device TEXT,
          country TEXT,
          ip TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_events_ts ON analytics_events(project_id, ts);
        CREATE INDEX IF NOT EXISTS idx_analytics_events_event ON analytics_events(project_id, event, ts);
        CREATE INDEX IF NOT EXISTS idx_analytics_events_distinct ON analytics_events(project_id, distinct_id, ts);
        CREATE INDEX IF NOT EXISTS idx_analytics_events_session ON analytics_events(project_id, session_id);
        CREATE INDEX IF NOT EXISTS idx_analytics_events_live ON analytics_events(project_id, id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_events_uuid ON analytics_events(project_id, uuid) WHERE uuid IS NOT NULL;

        CREATE TABLE IF NOT EXISTS analytics_persons (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          properties TEXT NOT NULL DEFAULT '{}',
          is_identified INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          last_seen INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_persons_project ON analytics_persons(project_id, last_seen);

        CREATE TABLE IF NOT EXISTS analytics_person_ids (
          project_id TEXT NOT NULL,
          distinct_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          PRIMARY KEY (project_id, distinct_id)
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_person_ids_person ON analytics_person_ids(person_id);

        CREATE TABLE IF NOT EXISTS analytics_sessions (
          project_id TEXT NOT NULL,
          id TEXT NOT NULL,
          distinct_id TEXT NOT NULL,
          started_at INTEGER NOT NULL,
          ended_at INTEGER NOT NULL,
          pageviews INTEGER NOT NULL DEFAULT 0,
          events INTEGER NOT NULL DEFAULT 0,
          entry_path TEXT,
          exit_path TEXT,
          referring_domain TEXT,
          utm_source TEXT,
          country TEXT,
          device TEXT,
          browser TEXT,
          PRIMARY KEY (project_id, id)
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_sessions_start ON analytics_sessions(project_id, started_at);

        CREATE TABLE IF NOT EXISTS analytics_groups (
          project_id TEXT NOT NULL,
          group_type TEXT NOT NULL,
          group_key TEXT NOT NULL,
          properties TEXT NOT NULL DEFAULT '{}',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (project_id, group_type, group_key)
        );

        CREATE TABLE IF NOT EXISTS analytics_daily (
          project_id TEXT NOT NULL,
          day TEXT NOT NULL,
          event TEXT NOT NULL,
          count INTEGER NOT NULL,
          uniques INTEGER NOT NULL,
          PRIMARY KEY (project_id, day, event)
        );

        CREATE TABLE IF NOT EXISTS analytics_insights (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          query TEXT NOT NULL DEFAULT '{}',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_insights_project ON analytics_insights(project_id, updated_at);

        CREATE TABLE IF NOT EXISTS analytics_dashboards (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_dashboards_project ON analytics_dashboards(project_id, updated_at);

        CREATE TABLE IF NOT EXISTS analytics_dashboard_items (
          dashboard_id TEXT NOT NULL REFERENCES analytics_dashboards(id) ON DELETE CASCADE,
          insight_id TEXT NOT NULL REFERENCES analytics_insights(id) ON DELETE CASCADE,
          position INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (dashboard_id, insight_id)
        );

        CREATE TABLE IF NOT EXISTS analytics_cohorts (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          definition TEXT NOT NULL DEFAULT '{}',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_cohorts_project ON analytics_cohorts(project_id, updated_at);

        CREATE TABLE IF NOT EXISTS analytics_flags (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          key TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          active INTEGER NOT NULL DEFAULT 1,
          rollout INTEGER NOT NULL DEFAULT 100,
          variants TEXT NOT NULL DEFAULT '[]',
          conditions TEXT NOT NULL DEFAULT '[]',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (project_id, key)
        );
      `);
    },
  },
  {
    // Social (Hootsuite): cuentas conectadas por OAuth con tokens cifrados
    // (secret-box), quién publica en cada una, roles (con o sin aprobación),
    // publicaciones con un destino por cuenta (claim por fila en
    // claimed_until, reintentos con next_attempt_at), horarios de la cola,
    // bandeja (comentarios, menciones y DMs) con respuestas, métricas por
    // publicación y por día de cada cuenta, biblioteca, estados de OAuth
    // (state + PKCE), historial de aprobaciones, eventos de webhooks ya vistos
    // y las subidas de Social (las publicaciones solo usan archivos de acá).
    id: '137_social',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS social_accounts (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          network TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'profile',
          external_id TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          handle TEXT,
          avatar_url TEXT,
          profile_url TEXT,
          access_token TEXT,
          refresh_token TEXT,
          token_expires_at TEXT,
          refresh_expires_at TEXT,
          meta TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'connected',
          status_error TEXT,
          connected_by TEXT,
          refresh_claimed_until TEXT,
          inbox_due_at TEXT,
          inbox_claimed_until TEXT,
          inbox_cursor TEXT,
          metrics_due_at TEXT,
          metrics_claimed_until TEXT,
          followers INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (workspace_id, network, external_id)
        );
        CREATE INDEX IF NOT EXISTS idx_social_accounts_ws ON social_accounts(workspace_id);
        CREATE TABLE IF NOT EXISTS social_account_members (
          account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (account_id, person_id)
        );
        CREATE TABLE IF NOT EXISTS social_roles (
          workspace_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          role TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, person_id)
        );
        CREATE TABLE IF NOT EXISTS social_posts (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          created_by TEXT NOT NULL,
          text TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'draft',
          scheduled_at TEXT,
          published_at TEXT,
          first_comment TEXT,
          media TEXT NOT NULL DEFAULT '[]',
          link_url TEXT,
          short_url TEXT,
          approval_by TEXT,
          approval_at TEXT,
          approval_comment TEXT,
          submitted_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_social_posts_ws ON social_posts(workspace_id, scheduled_at);
        CREATE TABLE IF NOT EXISTS social_post_targets (
          id TEXT PRIMARY KEY,
          post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
          account_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          text_override TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT,
          claimed_until TEXT,
          publish_ref TEXT,
          external_id TEXT,
          external_url TEXT,
          error_code TEXT,
          error_message TEXT,
          published_at TEXT,
          comment_status TEXT,
          impressions INTEGER,
          reach INTEGER,
          engagement INTEGER,
          likes INTEGER,
          comments INTEGER,
          shares INTEGER,
          clicks INTEGER,
          views INTEGER,
          metrics_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (post_id, account_id)
        );
        CREATE INDEX IF NOT EXISTS idx_social_targets_due ON social_post_targets(status, next_attempt_at);
        CREATE INDEX IF NOT EXISTS idx_social_targets_account ON social_post_targets(account_id, published_at);
        CREATE TABLE IF NOT EXISTS social_slots (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
          workspace_id TEXT NOT NULL,
          weekday INTEGER NOT NULL,
          minute INTEGER NOT NULL,
          tz TEXT NOT NULL DEFAULT 'UTC',
          created_at TEXT NOT NULL,
          UNIQUE (account_id, weekday, minute)
        );
        CREATE TABLE IF NOT EXISTS social_inbox (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          external_id TEXT NOT NULL,
          thread_ref TEXT,
          target_id TEXT,
          author_name TEXT NOT NULL DEFAULT '',
          author_handle TEXT,
          author_id TEXT,
          text TEXT NOT NULL DEFAULT '',
          received_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          assigned_to TEXT,
          done_at TEXT,
          done_by TEXT,
          created_at TEXT NOT NULL,
          UNIQUE (account_id, kind, external_id)
        );
        CREATE INDEX IF NOT EXISTS idx_social_inbox_ws ON social_inbox(workspace_id, status, received_at);
        CREATE TABLE IF NOT EXISTS social_inbox_replies (
          id TEXT PRIMARY KEY,
          item_id TEXT NOT NULL REFERENCES social_inbox(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          text TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'sent',
          external_id TEXT,
          error TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS social_account_stats (
          account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
          day TEXT NOT NULL,
          followers INTEGER,
          impressions INTEGER,
          reach INTEGER,
          engagement INTEGER,
          PRIMARY KEY (account_id, day)
        );
        CREATE TABLE IF NOT EXISTS social_library (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          media TEXT NOT NULL DEFAULT '[]',
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_social_library_ws ON social_library(workspace_id, kind);
        CREATE TABLE IF NOT EXISTS social_oauth_states (
          state TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          network TEXT NOT NULL,
          verifier TEXT,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS social_post_events (
          id TEXT PRIMARY KEY,
          post_id TEXT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
          person_id TEXT,
          kind TEXT NOT NULL,
          body TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS social_webhook_events (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS social_media (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          url TEXT NOT NULL UNIQUE,
          mime TEXT NOT NULL,
          size INTEGER NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_social_media_ws ON social_media(workspace_id);
      `);
    },
  },
  {
    // Hiring (Workable): ver lib/schema/hiring-migration.ts.
    id: '140_hiring',
    up: hiringUp,
  },
  {
    // People (BambooHR): ver lib/schema/people-migration.ts.
    id: '139_people',
    up: peopleUp,
  },
  {
    // Books (Xero / QuickBooks / Alegra): ver lib/schema/books-migration.ts.
    id: '141_books',
    up: booksUp,
  },
  {
    // Sign (DocuSign): ver lib/schema/sign-migration.ts.
    id: '142_sign',
    up: signUp,
  },
  {
    // Forms (Typeform): ver lib/schema/forms-migration.ts.
    id: '143_forms',
    up: formsUp,
  },
  {
    // Docs: edición simultánea tecla por tecla. Feed de eventos en vivo por
    // página (operaciones de texto, cursores, guardados y cambios de acceso)
    // que leen los streams SSE, y el texto de cada bloque con su número de
    // versión (base de la transformación de las operaciones).
    id: '132_docs_coedit',
    up: async (client) => {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS docs_live_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          workspace_id TEXT NOT NULL,
          page_id TEXT,
          user_id TEXT,
          kind TEXT NOT NULL,
          block_id TEXT,
          rev INTEGER,
          session_id TEXT,
          seq TEXT,
          payload TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_docs_live_events_page ON docs_live_events(page_id, id);
        CREATE INDEX IF NOT EXISTS idx_docs_live_events_created ON docs_live_events(created_at);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_docs_live_events_rev ON docs_live_events(page_id, block_id, rev) WHERE kind = 'op';
        CREATE INDEX IF NOT EXISTS idx_docs_live_events_seq ON docs_live_events(page_id, session_id, seq) WHERE kind = 'op';

        CREATE TABLE IF NOT EXISTS docs_block_text (
          page_id TEXT NOT NULL,
          block_id TEXT NOT NULL,
          rev INTEGER NOT NULL DEFAULT 0,
          text TEXT NOT NULL,
          base_hash TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (page_id, block_id)
        );
      `);
      // Interruptor por workspace (Ajustes de Docs, beta): apagado por defecto, Docs guarda y fusiona como antes.
      await addColumn(client, 'ALTER TABLE docs_settings ADD COLUMN coedit INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Entrar con un código por email (lib/email-login.ts): hash del código,
    // vence a los 10 minutos, 5 intentos y used_at lo reclama (compare-and-set).
    id: '144_email_login',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS email_login_codes (
          code_hash TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          used_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_email_login_codes_email ON email_login_codes(email, created_at);
      `);
    },
  },
  {
    // Buscar cuentas por email sin importar mayúsculas ni acentos compuestos:
    // email_norm = NFC + trim + minúsculas, calculado en JS (lower() de SQLite
    // solo baja ASCII). No toca `email`; se completa acá para las filas viejas
    // y lib/db.ts (upsertUser) lo escribe en las nuevas.
    id: '145_users_email_norm',
    async up(client) {
      await addColumn(client, 'ALTER TABLE users ADD COLUMN email_norm TEXT');
      const rows = (await client.execute('SELECT id, email FROM users WHERE email_norm IS NULL')).rows;
      for (const r of rows) {
        await client.execute({
          sql: 'UPDATE users SET email_norm = ? WHERE id = ?',
          args: [String(r.email).normalize('NFC').trim().toLowerCase(), String(r.id)],
        });
      }
      await client.execute('CREATE INDEX IF NOT EXISTS idx_users_email_norm ON users(email_norm)');
    },
  },
  {
    // Track: en bases donde track_issues quedó con el CHECK viejo, crear un
    // issue sin prioridad ('none', el default) fallaba. Reconstruye la tabla
    // solo si al CHECK le falta 'none'; si no, no hace nada.
    id: '146_track_priority_none_check',
    async up(client) {
      const sql = String(
        (await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'track_issues'")).rows[0]?.sql ?? '',
      );
      const check = /CHECK\s*\(\s*priority\s+IN\s*\([^)]*\)\s*\)/i;
      if (!sql || !check.test(sql) || /'none'/.test(sql.match(check)?.[0] ?? '')) return;
      const newSql = sql
        .replace(check, "CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low'))")
        .replace(/priority\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'medium'/i, "priority TEXT NOT NULL DEFAULT 'none'")
        .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?track_issues["`]?/i, 'CREATE TABLE track_issues_new');
      const cols = (await client.execute('PRAGMA table_info(track_issues)')).rows.map((r) => `"${String(r.name)}"`).join(', ');
      // Índices y triggers se van con el DROP: se vuelven a crear después.
      const dependents = (
        await client.execute(
          "SELECT sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name = 'track_issues' AND sql IS NOT NULL",
        )
      ).rows.map((r) => String(r.sql));
      await client.migrate([
        'DROP TABLE IF EXISTS track_issues_new',
        newSql,
        `INSERT INTO track_issues_new (${cols}) SELECT ${cols} FROM track_issues`,
        'DROP TABLE track_issues',
        'ALTER TABLE track_issues_new RENAME TO track_issues',
        ...dependents,
      ]);
    },
  },
  {
    // Chat: permisos por bandeja, ruteo por habilidad y carga, contenido en la app,
    // reportes propios, empresas y atributos, campañas por email.
    id: '147_chat_parity_inbox_routing_content',
    async up(client) {
      await addColumn(client, 'ALTER TABLE chat_widgets ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE chat_assignment_rules ADD COLUMN required_skill TEXT');
      await addColumn(client, "ALTER TABLE chat_outbound ADD COLUMN format TEXT NOT NULL DEFAULT 'message'");
      await addColumn(client, 'ALTER TABLE chat_visitors ADD COLUMN company_id TEXT');
      await addColumn(client, 'ALTER TABLE chat_visitors ADD COLUMN attributes TEXT');
      await addColumn(client, 'ALTER TABLE chat_visitors ADD COLUMN unsubscribed_at TEXT');
      await addColumn(client, 'ALTER TABLE chat_visitors ADD COLUMN campaign_opt_in_at TEXT');
      await addColumn(client, 'ALTER TABLE chat_outbound ADD COLUMN expires_at TEXT');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS chat_widget_access (
          widget_id TEXT NOT NULL REFERENCES chat_widgets(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          PRIMARY KEY (widget_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_chat_widget_access_user ON chat_widget_access(user_id);
        CREATE TABLE IF NOT EXISTS chat_agent_routing (
          workspace_id TEXT NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          skills TEXT NOT NULL DEFAULT '[]',
          capacity INTEGER,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (workspace_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS chat_saved_reports (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          created_by TEXT,
          name TEXT NOT NULL,
          metric TEXT NOT NULL,
          group_by TEXT NOT NULL,
          range_days INTEGER NOT NULL DEFAULT 30,
          widget_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_chat_saved_reports_ws ON chat_saved_reports(workspace_id, name);
        CREATE TABLE IF NOT EXISTS chat_companies (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          domain TEXT,
          plan TEXT,
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_chat_companies_ws ON chat_companies(workspace_id, name);
        CREATE INDEX IF NOT EXISTS idx_chat_visitors_company ON chat_visitors(company_id);
        CREATE TABLE IF NOT EXISTS chat_campaigns (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          widget_id TEXT NOT NULL REFERENCES chat_widgets(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          subject TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          audience TEXT NOT NULL DEFAULT 'all',
          status TEXT NOT NULL DEFAULT 'draft',
          total INTEGER NOT NULL DEFAULT 0,
          sent INTEGER NOT NULL DEFAULT 0,
          failed INTEGER NOT NULL DEFAULT 0,
          created_by TEXT,
          sent_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_chat_campaigns_ws ON chat_campaigns(workspace_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_chat_campaigns_status ON chat_campaigns(status);
        CREATE TABLE IF NOT EXISTS chat_campaign_recipients (
          campaign_id TEXT NOT NULL REFERENCES chat_campaigns(id) ON DELETE CASCADE,
          visitor_id TEXT NOT NULL REFERENCES chat_visitors(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT,
          claimed_at TEXT,
          sent_at TEXT,
          PRIMARY KEY (campaign_id, visitor_id)
        );
        CREATE INDEX IF NOT EXISTS idx_chat_campaign_rec ON chat_campaign_recipients(campaign_id, status);
        CREATE TABLE IF NOT EXISTS chat_campaign_usage (
          workspace_id TEXT NOT NULL,
          day TEXT NOT NULL,
          used INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (workspace_id, day)
        );
        CREATE TABLE IF NOT EXISTS chat_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id TEXT NOT NULL,
          widget_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
      // Feed del tiempo real: cualquier escritura queda anotada (lib/chat-realtime.ts).
      // OJO: un trigger vive con su tabla. Una migración que reconstruya chat_messages,
      // chat_conversations, chat_typing o chat_presence (crear _new, copiar, DROP, RENAME)
      // los pierde y Chat queda sin tiempo real sin ningún error: hay que recrearlos en esa
      // misma migración. tests/unit/chat-events-triggers.test.ts falla si faltan.
      const widgetOf = (conversation: string) => `(SELECT widget_id FROM chat_conversations WHERE id = ${conversation})`;
      const note = (conversation: string) =>
        `INSERT INTO chat_events (conversation_id, widget_id) SELECT ${conversation}, ${widgetOf(conversation)} WHERE ${widgetOf(conversation)} IS NOT NULL;`;
      const triggers: Array<[string, string]> = [
        ['chat_events_msg_ins', `AFTER INSERT ON chat_messages BEGIN ${note('NEW.conversation_id')} END`],
        // Marcar leídos toca muchas filas de una: un solo aviso por conversación y segundo.
        ['chat_events_msg_read', `AFTER UPDATE OF read_at ON chat_messages WHEN OLD.read_at IS NULL AND NEW.read_at IS NOT NULL BEGIN INSERT INTO chat_events (conversation_id, widget_id) SELECT NEW.conversation_id, ${widgetOf('NEW.conversation_id')} WHERE ${widgetOf('NEW.conversation_id')} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM chat_events e WHERE e.id = (SELECT MAX(id) FROM chat_events) AND e.conversation_id = NEW.conversation_id AND e.created_at = datetime('now')); END`],
        ['chat_events_msg_upd', `AFTER UPDATE ON chat_messages WHEN NOT (OLD.read_at IS NULL AND NEW.read_at IS NOT NULL) BEGIN ${note('NEW.conversation_id')} END`],
        ['chat_events_conv_ins', `AFTER INSERT ON chat_conversations BEGIN ${note('NEW.id')} END`],
        ['chat_events_conv_upd', `AFTER UPDATE ON chat_conversations BEGIN ${note('NEW.id')} END`],
        ['chat_events_typing_ins', `AFTER INSERT ON chat_typing BEGIN ${note('NEW.conversation_id')} END`],
        ['chat_events_typing_upd', `AFTER UPDATE ON chat_typing WHEN OLD.expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now') BEGIN ${note('NEW.conversation_id')} END`],
        ['chat_events_typing_del', `AFTER DELETE ON chat_typing BEGIN ${note('OLD.conversation_id')} END`],
        ['chat_events_presence_ins', `AFTER INSERT ON chat_presence BEGIN ${note('NEW.conversation_id')} END`],
        ['chat_events_presence_upd', `AFTER UPDATE OF typing ON chat_presence WHEN OLD.typing != NEW.typing BEGIN ${note('NEW.conversation_id')} END`],
        ['chat_events_presence_del', `AFTER DELETE ON chat_presence BEGIN ${note('OLD.conversation_id')} END`],
      ];
      for (const [name, body] of triggers) await client.execute(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
    },
  },
  {
    // Notes: tareas con fecha y responsable (por bloque todo), pedidos de acceso,
    // preferencias por persona (inicio, bloc rápido, dirección de email) y el
    // texto de imágenes y PDF para la búsqueda (cola con claim por fila).
    id: '148_notes_parity_tasks_home_files',
    up: async (client) => {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_tasks (
          note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
          block_id TEXT NOT NULL,
          due_date TEXT,
          assignee_id TEXT,
          notified_at TEXT,
          PRIMARY KEY (note_id, block_id)
        )
      `);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_note_tasks_assignee ON note_tasks(assignee_id)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_note_tasks_due ON note_tasks(due_date, notified_at)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_access_requests (
          id TEXT PRIMARY KEY,
          note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
          requester_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TEXT NOT NULL,
          decided_at TEXT,
          UNIQUE (note_id, requester_id)
        )
      `);
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_prefs (
          workspace_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          home TEXT,
          scratch TEXT NOT NULL DEFAULT '',
          email_token TEXT UNIQUE,
          semantic_at TEXT,
          semantic_warmed_at TEXT,
          PRIMARY KEY (workspace_id, person_id)
        )
      `);
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_email_received (
          email_id TEXT PRIMARY KEY,
          note_id TEXT,
          created_at TEXT NOT NULL
        )
      `);
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_file_text (
          note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
          block_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          text TEXT NOT NULL DEFAULT '',
          claimed_at TEXT,
          queued_at TEXT NOT NULL DEFAULT '',
          error TEXT,
          PRIMARY KEY (note_id, block_id)
        )
      `);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_note_file_text_queue ON note_file_text(status, workspace_id, queued_at)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_workspace_settings (
          workspace_id TEXT PRIMARY KEY,
          ocr_enabled_at TEXT
        )
      `);
      await client.execute(`
        CREATE TABLE IF NOT EXISTS note_admin_audit (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          actor_id TEXT NOT NULL,
          action TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        )
      `);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_note_admin_audit ON note_admin_audit(workspace_id, created_at)');
    },
  },
  {
    // Talk: marcadores del canal, recap diario opcional y corridas de /ask.
    // Solo tablas nuevas y columnas apagadas por defecto: no toca datos existentes ni agrega triggers.
    id: '150_talk_bookmarks_recap_agent',
    up: async (client) => {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS talk_bookmarks (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          channel_id TEXT NOT NULL REFERENCES talk_channels(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          url TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_talk_bookmarks_channel ON talk_bookmarks(channel_id, created_at)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_talk_bookmarks_ws ON talk_bookmarks(workspace_id)');
      await client.execute(`
        CREATE TABLE IF NOT EXISTS talk_agent_runs (
          workspace_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          key TEXT NOT NULL,
          message_id TEXT,
          reply_id TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, user_id, key)
        )
      `);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_talk_agent_runs_created ON talk_agent_runs(created_at)');
      await addColumn(client, 'ALTER TABLE talk_prefs ADD COLUMN recap_daily INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE talk_prefs ADD COLUMN recap_next_at TEXT');
      await addColumn(client, 'ALTER TABLE talk_prefs ADD COLUMN recap_due_at TEXT');
      await addColumn(client, 'ALTER TABLE talk_prefs ADD COLUMN recap_tz TEXT');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_talk_prefs_recap_due ON talk_prefs(recap_next_at) WHERE recap_daily = 1');
    },
  },
  {
    // Robots: huellas de selectores (autoaprendizaje), grabaciones en vivo e índices de la cola.
    id: '149_robots_prints_recordings_queue',
    async up(client) {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_selector_prints (
          robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
          selector TEXT NOT NULL,
          print TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (robot_id, selector)
        )`);
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_recordings (
          id TEXT PRIMARY KEY,
          robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          created_by TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          steps TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robot_recordings_expires ON robot_recordings(expires_at)');
      await client.execute(
        "CREATE INDEX IF NOT EXISTS idx_robot_runs_queued_solo ON robot_runs(user_id, created_at) WHERE status = 'queued' AND batch_id IS NULL",
      );
      await client.execute("CREATE INDEX IF NOT EXISTS idx_robot_runs_queued_all ON robot_runs(user_id, created_at) WHERE status = 'queued'");
      // Filas de un lote en partes: esperan acá hasta que llega la última y entran a la cola de una.
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_batch_items (
          id TEXT PRIMARY KEY,
          batch_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          robot_id TEXT NOT NULL REFERENCES robots(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          input TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robot_batch_items ON robot_batch_items(batch_id, position)');
      await client.execute(
        "CREATE INDEX IF NOT EXISTS idx_robot_runs_queued_batch ON robot_runs(user_id, created_at) WHERE status = 'queued' AND batch_id IS NOT NULL",
      );
    },
  },
  {
    // Rec, paridad con Loom: personas puntuales y pedido de acceso, email para ver,
    // archivo y "ver más tarde", espacios con miembros, overlays, marca, retención y
    // resúmenes por mail. Todo aditivo: los videos que ya existen quedan como estaban.
    id: '151_rec_parity',
    up: async (client) => {
      const cols = new Set((await client.execute('PRAGMA table_info(rec_videos)')).rows.map((r) => String(r.name)));
      const add: Array<[string, string]> = [
        ['people_only', 'INTEGER NOT NULL DEFAULT 0'],
        ['allowed_emails', "TEXT NOT NULL DEFAULT '[]'"],
        ['require_email', 'INTEGER NOT NULL DEFAULT 0'],
        ['archived_at', 'TEXT'],
        ['space_id', 'TEXT'],
        ['overlays', "TEXT NOT NULL DEFAULT '[]'"],
      ];
      for (const [name, def] of add) {
        if (cols.has(name)) continue;
        // Otra instancia pudo agregarla entre el PRAGMA y este ALTER.
        await client.execute(`ALTER TABLE rec_videos ADD COLUMN ${name} ${def}`).catch((err: unknown) => {
          if (!/duplicate column/i.test(String(err))) throw err;
        });
      }
      const folderCols = new Set((await client.execute('PRAGMA table_info(rec_folders)')).rows.map((r) => String(r.name)));
      if (!folderCols.has('space_id')) {
        await client.execute('ALTER TABLE rec_folders ADD COLUMN space_id TEXT').catch((err: unknown) => {
          if (!/duplicate column/i.test(String(err))) throw err;
        });
      }
      await client.executeMultiple(`
        CREATE INDEX IF NOT EXISTS idx_rec_videos_space ON rec_videos(space_id);
        CREATE TABLE IF NOT EXISTS rec_spaces (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_rec_spaces_ws ON rec_spaces(workspace_id, name);
        CREATE TABLE IF NOT EXISTS rec_space_members (
          space_id TEXT NOT NULL REFERENCES rec_spaces(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (space_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_rec_space_members_user ON rec_space_members(user_id);
        CREATE TABLE IF NOT EXISTS rec_watch_later (
          user_id TEXT NOT NULL,
          video_id TEXT NOT NULL REFERENCES rec_videos(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, video_id)
        );
        CREATE TABLE IF NOT EXISTS rec_settings (
          workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          default_privacy TEXT NOT NULL DEFAULT 'link',
          default_allow_download INTEGER NOT NULL DEFAULT 1,
          brand_name TEXT NOT NULL DEFAULT '',
          brand_color TEXT,
          brand_logo_url TEXT,
          retention_days INTEGER,
          retention_starts_at TEXT,
          retention_checked_at TEXT,
          retention_deleted INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS rec_access_requests (
          id TEXT PRIMARY KEY,
          video_id TEXT NOT NULL REFERENCES rec_videos(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          decided_at TEXT,
          UNIQUE (video_id, email)
        );
        CREATE TABLE IF NOT EXISTS rec_viewer_emails (
          video_id TEXT NOT NULL REFERENCES rec_videos(id) ON DELETE CASCADE,
          viewer_key TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (video_id, viewer_key)
        );
        CREATE TABLE IF NOT EXISTS rec_recaps (
          key TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          video_id TEXT NOT NULL,
          recipients TEXT NOT NULL,
          n INTEGER NOT NULL DEFAULT 0,
          sent_by TEXT NOT NULL,
          sent INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_rec_recaps_ws ON rec_recaps(workspace_id, created_at);
        CREATE TABLE IF NOT EXISTS rec_audit (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          actor_id TEXT NOT NULL,
          action TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_rec_audit_ws ON rec_audit(workspace_id, created_at);
        CREATE TABLE IF NOT EXISTS rec_file_deletes (
          url TEXT PRIMARY KEY,
          attempts INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
    },
  },
  {
    // Robots: quién se hizo cargo de un robot con login y quién eligió el sitio de un login. Tabla nueva, sin tocar datos.
    id: '161_robot_audit',
    up: async (client) => {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS robot_audit (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          robot_id TEXT NOT NULL,
          actor_id TEXT NOT NULL,
          action TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_robot_audit_robot ON robot_audit (robot_id, created_at)');
    },
  },
  {
    // MCP unificado y su login OAuth (lib/oauth): clientes, pedidos, conexiones, tokens (solo hash) y auditoría.
    id: '162_mcp_oauth',
    async up(client) {
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS oauth_clients (
          client_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          client_uri TEXT,
          redirect_uris TEXT NOT NULL DEFAULT '[]',
          grant_types TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS oauth_auth_requests (
          id TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          scope TEXT NOT NULL,
          state TEXT,
          code_challenge TEXT NOT NULL,
          resource TEXT NOT NULL,
          code_hash TEXT,
          grant_id TEXT,
          consumed_at TEXT,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_oauth_auth_requests_code ON oauth_auth_requests (code_hash);
        CREATE TABLE IF NOT EXISTS oauth_device_codes (
          id TEXT PRIMARY KEY,
          device_hash TEXT NOT NULL UNIQUE,
          user_code TEXT NOT NULL UNIQUE,
          client_id TEXT NOT NULL,
          scope TEXT NOT NULL,
          resource TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          grant_id TEXT,
          last_poll_at TEXT,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS oauth_grants (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          client_id TEXT NOT NULL,
          team_id TEXT,
          scope TEXT NOT NULL,
          resource TEXT NOT NULL,
          via TEXT NOT NULL DEFAULT 'code',
          redirect_uri TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_used_at TEXT,
          revoked_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_oauth_grants_user ON oauth_grants (user_id, revoked_at);
        CREATE TABLE IF NOT EXISTS oauth_tokens (
          token_hash TEXT PRIMARY KEY,
          grant_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
          expires_at TEXT NOT NULL,
          used_at TEXT,
          replays INTEGER NOT NULL DEFAULT 0,
          scope TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_oauth_tokens_grant ON oauth_tokens (grant_id);
        CREATE TABLE IF NOT EXISTS mcp_audit_log (
          id TEXT PRIMARY KEY,
          at TEXT NOT NULL DEFAULT (datetime('now')),
          user_id TEXT NOT NULL,
          workspace_id TEXT,
          client_id TEXT,
          client_name TEXT,
          grant_id TEXT,
          api_key_id TEXT,
          operation TEXT NOT NULL,
          access TEXT NOT NULL,
          status INTEGER NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_audit_user ON mcp_audit_log (user_id, at);
      `);
      // Una base que ya tenía estas tablas (CREATE IF NOT EXISTS no las toca) queda igual que una nueva.
      await addColumn(client, `ALTER TABLE oauth_grants ADD COLUMN via TEXT NOT NULL DEFAULT 'code'`);
      await addColumn(client, 'ALTER TABLE oauth_grants ADD COLUMN redirect_uri TEXT');
      await addColumn(client, 'ALTER TABLE oauth_tokens ADD COLUMN scope TEXT');
      await addColumn(client, 'ALTER TABLE oauth_tokens ADD COLUMN replays INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Pedidos de acceso a una app: pendientes hasta que alguien responde. Tabla nueva, sin tocar datos.
    id: '163_workspace_access_requests',
    up: async (client) => {
      await client.execute(`
        CREATE TABLE IF NOT EXISTS workspace_access_requests (
          team_id TEXT NOT NULL,
          person_id TEXT NOT NULL,
          app TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          requested_at TEXT NOT NULL,
          resolved_at TEXT,
          resolved_by TEXT,
          PRIMARY KEY (team_id, person_id, app)
        )`);
    },
  },
  {
    // People: la cuenta enlazada a una ficha que el owner o un HR admin confirmó. Columna nueva, vacía.
    id: '164_people_linked_confirmed',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE people_employees ADD COLUMN linked_confirmed TEXT');
    },
  },
  {
    id: '180_analytics_parity',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN test_filters TEXT NOT NULL DEFAULT \'[]\'');
      await addColumn(client, 'ALTER TABLE analytics_flags ADD COLUMN groups TEXT NOT NULL DEFAULT \'[]\'');
      await addColumn(client, 'ALTER TABLE analytics_flags ADD COLUMN payloads TEXT NOT NULL DEFAULT \'{}\'');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS analytics_annotations (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          day TEXT NOT NULL,
          content TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_annotations_project ON analytics_annotations(project_id, day);
        CREATE TABLE IF NOT EXISTS analytics_actions (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          steps TEXT NOT NULL DEFAULT '[]',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_actions_project ON analytics_actions(project_id, updated_at);
        CREATE TABLE IF NOT EXISTS analytics_shares (
          id TEXT PRIMARY KEY,
          token TEXT NOT NULL UNIQUE,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          insight_id TEXT REFERENCES analytics_insights(id) ON DELETE CASCADE,
          dashboard_id TEXT REFERENCES analytics_dashboards(id) ON DELETE CASCADE,
          created_by TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_shares_project ON analytics_shares(project_id);
        CREATE TABLE IF NOT EXISTS analytics_alerts (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          insight_id TEXT NOT NULL REFERENCES analytics_insights(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          series_index INTEGER NOT NULL DEFAULT 0,
          condition TEXT NOT NULL,
          threshold REAL NOT NULL,
          frequency TEXT NOT NULL DEFAULT 'daily',
          enabled INTEGER NOT NULL DEFAULT 1,
          subscribers TEXT NOT NULL DEFAULT '[]',
          state TEXT NOT NULL DEFAULT 'ok',
          last_value REAL,
          next_check_at INTEGER NOT NULL DEFAULT 0,
          claimed_at INTEGER,
          last_checked_at INTEGER,
          last_fired_at INTEGER,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_alerts_due ON analytics_alerts(enabled, next_check_at);
        CREATE INDEX IF NOT EXISTS idx_analytics_alerts_project ON analytics_alerts(project_id, updated_at);
        CREATE TABLE IF NOT EXISTS analytics_experiments (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          flag_id TEXT NOT NULL,
          name TEXT NOT NULL,
          hypothesis TEXT NOT NULL DEFAULT '',
          metrics TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'draft',
          started_at INTEGER,
          ended_at INTEGER,
          conclusion TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_experiments_project ON analytics_experiments(project_id, updated_at);
        CREATE TABLE IF NOT EXISTS analytics_cohort_members (
          cohort_id TEXT NOT NULL REFERENCES analytics_cohorts(id) ON DELETE CASCADE,
          project_id TEXT NOT NULL,
          person_key TEXT NOT NULL,
          PRIMARY KEY (cohort_id, person_key)
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_cohort_members_project ON analytics_cohort_members(project_id);
        CREATE TABLE IF NOT EXISTS analytics_event_defs (
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          event TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          verified INTEGER NOT NULL DEFAULT 0,
          hidden INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (project_id, event)
        );
      `);
    },
  },
  {
    // Analytics: session replay y heatmaps. Todo apagado por defecto: un proyecto existente no cambia hasta que un admin lo prende.
    id: '181_analytics_replay',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN replay_enabled INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN replay_sample_rate INTEGER NOT NULL DEFAULT 100');
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN replay_mask_text INTEGER NOT NULL DEFAULT 1');
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN heatmaps_enabled INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN replay_purged_at INTEGER');
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS analytics_replay_recordings (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
          session_id TEXT NOT NULL,
          window_id TEXT NOT NULL DEFAULT '',
          distinct_id TEXT NOT NULL,
          start_ts INTEGER NOT NULL,
          end_ts INTEGER NOT NULL,
          clock_skew_ms INTEGER NOT NULL DEFAULT 0,
          clicks INTEGER NOT NULL DEFAULT 0,
          active_seconds INTEGER NOT NULL DEFAULT 0,
          first_url TEXT,
          pages TEXT NOT NULL DEFAULT '[]',
          has_snapshot INTEGER NOT NULL DEFAULT 0,
          chunks INTEGER NOT NULL DEFAULT 0,
          bytes INTEGER NOT NULL DEFAULT 0,
          raw_bytes INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_replay_key ON analytics_replay_recordings(project_id, session_id, window_id);
        CREATE INDEX IF NOT EXISTS idx_analytics_replay_start ON analytics_replay_recordings(project_id, start_ts);
        CREATE INDEX IF NOT EXISTS idx_analytics_replay_distinct ON analytics_replay_recordings(project_id, distinct_id);
        CREATE TABLE IF NOT EXISTS analytics_replay_chunks (
          recording_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          session_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          bytes INTEGER NOT NULL,
          raw_bytes INTEGER NOT NULL,
          data BLOB NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (recording_id, seq)
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_replay_chunks_project ON analytics_replay_chunks(project_id);
        CREATE TABLE IF NOT EXISTS analytics_replay_daily (
          project_id TEXT NOT NULL,
          day TEXT NOT NULL,
          sessions INTEGER NOT NULL DEFAULT 0,
          bytes INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (project_id, day)
        );
      `);
    },
  },
  {
    id: '182_analytics_more',
    up: async (client) => {
      // Encuestas, estado de los errores agrupados y dos ajustes del proyecto (apagados por defecto).
      await client.executeMultiple(`
        CREATE TABLE IF NOT EXISTS analytics_surveys (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          presentation TEXT NOT NULL DEFAULT 'popover',
          questions TEXT NOT NULL DEFAULT '[]',
          appearance TEXT NOT NULL DEFAULT '{}',
          targeting TEXT NOT NULL DEFAULT '{}',
          start_at INTEGER,
          end_at INTEGER,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_surveys_project ON analytics_surveys(project_id, updated_at);
        CREATE INDEX IF NOT EXISTS idx_analytics_surveys_running ON analytics_surveys(project_id, status);

        CREATE TABLE IF NOT EXISTS analytics_error_issues (
          project_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          assignee_id TEXT,
          resolved_at INTEGER,
          regressed_at INTEGER,
          checked_at INTEGER,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (project_id, fingerprint)
        );
        CREATE INDEX IF NOT EXISTS idx_analytics_error_issues_status ON analytics_error_issues(status, checked_at);
      `);
      for (const column of ['capture_exceptions', 'web_vitals']) {
        await client.execute(`ALTER TABLE analytics_projects ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`).catch((err: unknown) => {
          if (!/duplicate column/i.test(String(err))) throw err;
        });
      }
    },
  },
  {
    id: '183_analytics_time_zone',
    up: async (client) => {
      // Sin zona se sigue usando el desfase fijo de siempre: un proyecto existente no cambia hasta que elige una.
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN tz_name TEXT');
    },
  },
  {
    id: '184_analytics_bots',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN keep_bots INTEGER NOT NULL DEFAULT 0');
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN bots_filtered INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Puestos confidenciales (Hiring): fuera de la página de empleos y solo para el equipo y los admins.
    id: '185_hiring_confidential',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE hiring_jobs ADD COLUMN confidential INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Hiring: cadenas de aprobación de puestos y ofertas, y guía de entrevista por etapa. Todo apagado hasta que un admin elija aprobadores.
    id: '186_hiring_approvals',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS hiring_approvals (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          subject_type TEXT NOT NULL,
          subject_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          user_id TEXT NOT NULL,
          requested_by TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          note TEXT NOT NULL DEFAULT '',
          decided_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_hiring_approvals_subject ON hiring_approvals(workspace_id, subject_type, subject_id, position);
        CREATE INDEX IF NOT EXISTS idx_hiring_approvals_user ON hiring_approvals(workspace_id, user_id, status);
      `);
      await addColumn(c, "ALTER TABLE hiring_settings ADD COLUMN job_approvers TEXT NOT NULL DEFAULT '[]'");
      await addColumn(c, "ALTER TABLE hiring_settings ADD COLUMN offer_approvers TEXT NOT NULL DEFAULT '[]'");
      await addColumn(c, "ALTER TABLE hiring_jobs ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'none'");
      await addColumn(c, "ALTER TABLE hiring_stages ADD COLUMN kit TEXT NOT NULL DEFAULT '[]'");
    },
  },
  {
    // People: historial de puesto, aprobación de cambios (apagada por defecto), encuestas, reportes guardados, niveles de antigüedad y alcance por política.
    id: '187_people_parity',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS people_job_history (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          employee_id TEXT NOT NULL REFERENCES people_employees(id) ON DELETE CASCADE,
          field TEXT NOT NULL,
          old_value TEXT NOT NULL DEFAULT '',
          new_value TEXT NOT NULL DEFAULT '',
          effective_date TEXT NOT NULL,
          actor_id TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_people_job_history ON people_job_history(workspace_id, employee_id, created_at);
        CREATE TABLE IF NOT EXISTS people_change_requests (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          employee_id TEXT NOT NULL REFERENCES people_employees(id) ON DELETE CASCADE,
          requested_by TEXT NOT NULL,
          payload TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          note TEXT NOT NULL DEFAULT '',
          decided_by TEXT,
          decided_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_people_change_requests ON people_change_requests(workspace_id, status, employee_id);
        CREATE TABLE IF NOT EXISTS people_surveys (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          question TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          created_by TEXT,
          created_at TEXT NOT NULL,
          closed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_people_surveys ON people_surveys(workspace_id, created_at);
        CREATE TABLE IF NOT EXISTS people_survey_participants (
          survey_id TEXT NOT NULL REFERENCES people_surveys(id) ON DELETE CASCADE,
          employee_id TEXT NOT NULL,
          PRIMARY KEY (survey_id, employee_id)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS people_survey_responses (
          id TEXT PRIMARY KEY,
          survey_id TEXT NOT NULL REFERENCES people_surveys(id) ON DELETE CASCADE,
          score INTEGER NOT NULL,
          comment TEXT NOT NULL DEFAULT ''
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS idx_people_survey_responses ON people_survey_responses(survey_id);
        CREATE TABLE IF NOT EXISTS people_saved_reports (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          config TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_people_saved_reports ON people_saved_reports(workspace_id);
      `);
      await addColumn(c, "ALTER TABLE people_settings ADD COLUMN approve_changes INTEGER NOT NULL DEFAULT 0");
      await addColumn(c, "ALTER TABLE people_policies ADD COLUMN levels TEXT NOT NULL DEFAULT '[]'");
      await addColumn(c, "ALTER TABLE people_policies ADD COLUMN applies_to TEXT NOT NULL DEFAULT '{}'");
      await addColumn(c, "ALTER TABLE people_employees ADD COLUMN source_application_id TEXT");
      await c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_people_employees_source ON people_employees(workspace_id, source_application_id) WHERE source_application_id IS NOT NULL");
    },
  },
  {
    // People: cambios de puesto con fecha futura. Los aplica el cron de cada hora, reclamando cada fila.
    id: '188_people_scheduled_changes',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS people_scheduled_changes (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          employee_id TEXT NOT NULL REFERENCES people_employees(id) ON DELETE CASCADE,
          changes TEXT NOT NULL,
          effective_date TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          error TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          applied_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_people_scheduled_due ON people_scheduled_changes(status, effective_date);
        CREATE INDEX IF NOT EXISTS idx_people_scheduled_emp ON people_scheduled_changes(workspace_id, employee_id);
      `);
    },
  },
  {
    // Hiring: campos propios de candidatos. Vacíos hasta que un admin los defina.
    id: '189_hiring_candidate_fields',
    up: async (c) => {
      await addColumn(c, "ALTER TABLE hiring_settings ADD COLUMN candidate_fields TEXT NOT NULL DEFAULT '[]'");
      await addColumn(c, "ALTER TABLE hiring_candidates ADD COLUMN custom TEXT NOT NULL DEFAULT '{}'");
    },
  },
  {
    // Send (DocSend): ver lib/schema/send-migration.ts.
    id: '190_send',
    up: sendUp,
  },
  {
    id: '191_analytics_cookieless',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN cookieless INTEGER NOT NULL DEFAULT 0');
      await client.execute('CREATE TABLE IF NOT EXISTS analytics_cookieless_salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL, created_at INTEGER NOT NULL)');
    },
  },
  {
    id: '192_analytics_dashboard_settings',
    up: async (client) => {
      await addColumn(client, "ALTER TABLE analytics_dashboards ADD COLUMN settings TEXT NOT NULL DEFAULT '{}'");
    },
  },
  {
    id: '193_analytics_cookieless_dropped',
    up: async (client) => {
      await addColumn(client, 'ALTER TABLE analytics_projects ADD COLUMN cookieless_dropped INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    id: '194_analytics_share_options',
    up: async (client) => {
      await addColumn(client, "ALTER TABLE analytics_shares ADD COLUMN options TEXT NOT NULL DEFAULT '{}'");
      await client.execute(`CREATE TABLE IF NOT EXISTS analytics_share_passwords (
        id TEXT PRIMARY KEY,
        share_id TEXT NOT NULL REFERENCES analytics_shares(id) ON DELETE CASCADE,
        hash TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_by TEXT,
        created_at TEXT NOT NULL
      )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_analytics_share_passwords_share ON analytics_share_passwords(share_id)');
      await client.execute(`CREATE TABLE IF NOT EXISTS analytics_share_log (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
        share_id TEXT NOT NULL,
        action TEXT NOT NULL,
        person_id TEXT,
        insight_id TEXT,
        dashboard_id TEXT,
        created_at TEXT NOT NULL
      )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_analytics_share_log_target ON analytics_share_log(project_id, created_at)');
    },
  },
  {
    id: '195_analytics_subscriptions',
    up: async (client) => {
      await client.execute(`CREATE TABLE IF NOT EXISTS analytics_subscriptions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES analytics_projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        insight_id TEXT REFERENCES analytics_insights(id) ON DELETE CASCADE,
        dashboard_id TEXT REFERENCES analytics_dashboards(id) ON DELETE CASCADE,
        insight_ids TEXT NOT NULL DEFAULT '[]',
        recipients TEXT NOT NULL DEFAULT '[]',
        message TEXT NOT NULL DEFAULT '',
        schedule TEXT NOT NULL DEFAULT '{}',
        locale TEXT NOT NULL DEFAULT 'en',
        recipient_state TEXT NOT NULL DEFAULT '{}',
        enabled INTEGER NOT NULL DEFAULT 1,
        next_at INTEGER,
        claimed_at INTEGER,
        last_sent_at INTEGER,
        last_error TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`);
      await client.execute('CREATE INDEX IF NOT EXISTS idx_analytics_subscriptions_due ON analytics_subscriptions(enabled, next_at)');
      await client.execute('CREATE INDEX IF NOT EXISTS idx_analytics_subscriptions_project ON analytics_subscriptions(project_id, created_at)');
      await client.execute(`CREATE TABLE IF NOT EXISTS analytics_email_optouts (
        workspace_id TEXT NOT NULL,
        email TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, email)
      )`);
    },
  },
  {
    // Groups: dos proveedores nuevos de número, el QR administrado ('managed')
    // y el número de los datos de ejemplo ('sample'). Se reconstruye la tabla
    // para ampliar el CHECK (client.migrate apaga las foreign keys: los chats
    // no se borran en cascada).
    id: '196_groups_managed_sample',
    async up(client) {
      const current = await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'groups_numbers'");
      const sql = String(current.rows[0]?.sql ?? '');
      const check = /CHECK\s*\(\s*provider\s+IN\s*\([^)]*\)\s*\)/i;
      if (!sql || !check.test(sql) || /'sample'/.test(sql.match(check)?.[0] ?? '')) return;
      const newSql = sql
        .replace(check, "CHECK (provider IN ('managed', 'cloud', 'waha', 'evolution', 'sample', 'fake'))")
        .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?groups_numbers["`]?/i, 'CREATE TABLE groups_numbers_new');
      const cols = (await client.execute('PRAGMA table_info(groups_numbers)')).rows.map((r) => `"${String(r.name)}"`).join(', ');
      const indexes = (
        await client.execute("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'groups_numbers' AND sql IS NOT NULL")
      ).rows.map((r) => String(r.sql));
      await client.migrate([
        'DROP TABLE IF EXISTS groups_numbers_new',
        newSql,
        `INSERT INTO groups_numbers_new (${cols}) SELECT ${cols} FROM groups_numbers`,
        'DROP TABLE groups_numbers',
        'ALTER TABLE groups_numbers_new RENAME TO groups_numbers',
        ...indexes,
      ]);
    },
  },
  {
    // Groups: instancias del QR administrado que no se pudieron borrar al
    // quitar el número. /api/cron/tick las reintenta con un claim por fila.
    id: '197_groups_bridge_tombstones',
    async up(client) {
      await client.execute(`CREATE TABLE IF NOT EXISTS groups_bridge_tombstones (
        instance TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL DEFAULT 0,
        claimed_until TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
    },
  },
  {
    // Send: links dentro de cada página (posición y destino), para dibujarlos sobre la imagen.
    id: '198_send_page_links',
    up: async (c) => {
      await addColumn(c, "ALTER TABLE send_pages ADD COLUMN links TEXT NOT NULL DEFAULT '[]'");
    },
  },
  {
    // Track: plantilla por defecto del proyecto (una sola; el quick-create la precarga).
    id: '199_track_template_default',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE track_issue_templates ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Link: los redirects llevan X-Robots-Tag: noindex salvo que el link
    // active la indexación (como el doIndex de Dub).
    id: '200_link_do_index',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE links ADD COLUMN do_index INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Groups: importación de chats y mensajes al conectar un número (lib/groups-import.ts).
    // Una fila por número con su fase y cursor (el cron la retoma con un claim), la cola
    // de chats del proveedor a importar y el silencio de cada chat (como en WhatsApp).
    id: '201_groups_import',
    up: async (c) => {
      await c.execute(`CREATE TABLE IF NOT EXISTS groups_imports (
        number_id TEXT PRIMARY KEY REFERENCES groups_numbers(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        phase TEXT NOT NULL DEFAULT 'groups',
        cursor INTEGER NOT NULL DEFAULT 0,
        per_chat INTEGER NOT NULL DEFAULT 50,
        chats_total INTEGER NOT NULL DEFAULT 0,
        chats_done INTEGER NOT NULL DEFAULT 0,
        messages INTEGER NOT NULL DEFAULT 0,
        error TEXT NOT NULL DEFAULT '',
        attempts INTEGER NOT NULL DEFAULT 0,
        claimed_until TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        updated_at TEXT NOT NULL
      )`);
      await c.execute("CREATE INDEX IF NOT EXISTS idx_groups_imports_due ON groups_imports(status) WHERE status IN ('queued', 'running')");
      await c.execute(`CREATE TABLE IF NOT EXISTS groups_import_chats (
        number_id TEXT NOT NULL REFERENCES groups_numbers(id) ON DELETE CASCADE,
        remote_jid TEXT NOT NULL,
        chat_id TEXT NOT NULL,
        last_at INTEGER NOT NULL DEFAULT 0,
        done INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (number_id, remote_jid)
      )`);
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN muted_until TEXT');
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN marked_unread INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Adjuntos del asistente (⌘J): imágenes y archivos pegados o arrastrados.
    // Privados (lib/private-files.ts: Blob privado o cifrado); `ref` es la
    // referencia del store. Acá queda de quién es y el texto ya extraído.
    id: '270_assistant_files',
    up: async (c) => {
      await c.execute(`CREATE TABLE IF NOT EXISTS assistant_files (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        person_id TEXT NOT NULL,
        conversation_id TEXT,
        ref TEXT NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        text TEXT,
        created_at TEXT NOT NULL
      )`);
      await c.execute('CREATE INDEX IF NOT EXISTS idx_assistant_files_owner ON assistant_files(workspace_id, person_id, created_at)');
      await c.execute('CREATE INDEX IF NOT EXISTS idx_assistant_files_conv ON assistant_files(conversation_id, created_at)');
    },
  },
  {
    // Board: modo privado del taller (cada uno ve solo sus stickies hasta
    // revelar) y comentarios pegados a un objeto (dónde estaba el objeto al
    // anclarlo, para que el pin lo siga cuando se mueve).
    id: '280_board_private_mode_comment_anchor',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE boards ADD COLUMN private_mode INTEGER NOT NULL DEFAULT 0');
      await addColumn(c, 'ALTER TABLE board_comment_threads ADD COLUMN anchor_x REAL');
      await addColumn(c, 'ALTER TABLE board_comment_threads ADD COLUMN anchor_y REAL');
    },
  },
  {
    // Board: archivos sueltos en el lienzo (PDF, documentos, planillas): el
    // nombre original para descargarlo con su nombre.
    id: '281_board_file_name',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE board_files ADD COLUMN name TEXT');
    },
  },
  {
    // Board: lo que cada uno escribe en modo privado queda acá (fuera de la
    // escena compartida) hasta que se revela.
    id: '282_board_private_drafts',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS board_private_drafts (
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          author TEXT NOT NULL,
          elements TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (board_id, author)
        );
      `);
    },
  },
  {
    // Board: votos de invitados del link de edición. board_votes ata el
    // votante a users; el invitado no tiene cuenta y vota con la clave de su
    // navegador, así que va en su tabla.
    id: '283_board_guest_votes',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS board_guest_votes (
          session_id TEXT NOT NULL REFERENCES board_vote_sessions(id) ON DELETE CASCADE,
          guest_key TEXT NOT NULL,
          element_id TEXT NOT NULL,
          count INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (session_id, guest_key, element_id)
        );
      `);
    },
  },  {
    // Emails de ciclo de vida (lib/lifecycle): estado por persona (última
    // actividad, claim del cron), señales que no salen de otras tablas, el log
    // de envíos (una fila por persona y clave: nunca dos veces) y las
    // preferencias de email por categoría. Las cuentas que ya existían quedan
    // como legacy: no reciben la serie de bienvenida.
    id: '288_lifecycle_emails',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS lifecycle_state (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          legacy INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          last_active_at TEXT,
          next_check_at TEXT,
          claimed_until TEXT,
          done_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_lifecycle_state_next ON lifecycle_state(next_check_at);
        CREATE TABLE IF NOT EXISTS lifecycle_events (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          event TEXT NOT NULL,
          first_at TEXT NOT NULL,
          PRIMARY KEY (user_id, event)
        );
        CREATE TABLE IF NOT EXISTS lifecycle_sends (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          send_key TEXT NOT NULL,
          template TEXT NOT NULL,
          category TEXT NOT NULL,
          locale TEXT NOT NULL DEFAULT 'en',
          status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed', 'skipped')),
          attempts INTEGER NOT NULL DEFAULT 1,
          provider TEXT,
          provider_id TEXT,
          error TEXT,
          created_at TEXT NOT NULL,
          sent_at TEXT,
          UNIQUE (user_id, send_key)
        );
        CREATE INDEX IF NOT EXISTS idx_lifecycle_sends_created ON lifecycle_sends(created_at DESC);
        CREATE TABLE IF NOT EXISTS email_preferences (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          unsubscribed_all INTEGER NOT NULL DEFAULT 0,
          opted_out TEXT NOT NULL DEFAULT '[]',
          digest INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
        INSERT OR IGNORE INTO lifecycle_state (user_id, legacy, created_at) SELECT id, 1, created_at FROM users;
      `);
    },
  },
  {
    // Reimportar un export de Notion actualizado: el hash del archivo de origen
    // dice si cambió (y la página se actualiza si nadie la editó en zerosoft).
    id: '260_import_external_hash',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE import_external_ids ADD COLUMN source_hash TEXT');
    },
  },
  {
    // Groups: chats archivados y ocultos (como WhatsApp) y presencia del contacto
    // (escribiendo, grabando, en línea) que llega por webhook.
    id: '284_groups_archive_presence',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN archived_at TEXT');
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN hidden_at TEXT');
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN presence TEXT');
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN presence_who TEXT');
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN presence_at TEXT');
    },
  },
  {
    // Inbox (personal): WhatsApp y Gmail de una persona. Ver lib/schema/inbox-migration.ts.
    id: '289_inbox',
    up: inboxUp,
  },
  {
    // Ajustes › Miembros y permisos: registro de cambios (con lo de antes para
    // deshacer), última actividad por persona y la ficha de quien se desactivó
    // (para reactivarlo con el mismo rol, apps y equipos).
    id: '290_workspace_permissions',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS workspace_audit (
          id TEXT PRIMARY KEY,
          team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
          actor_id TEXT NOT NULL,
          target_id TEXT,
          target_label TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          before TEXT NOT NULL DEFAULT '{}',
          after TEXT NOT NULL DEFAULT '{}',
          undo_of TEXT,
          undone_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_workspace_audit_team ON workspace_audit(team_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS workspace_removed_members (
          team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'member',
          apps TEXT NOT NULL DEFAULT '*',
          group_ids TEXT NOT NULL DEFAULT '[]',
          removed_by TEXT,
          removed_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (team_id, user_id)
        );
      `);
      await addColumn(c, 'ALTER TABLE team_members ADD COLUMN last_active_at TEXT');
    },
  },
  {
    // Modo sin conexión: altas que la app reenvía al volver la red llevan una
    // clave propia; acá queda la respuesta de la primera vez, así un reenvío
    // (la respuesta se perdió con la red) no crea dos veces lo mismo.
    id: '291_offline_requests',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS offline_requests (
          user_id TEXT NOT NULL,
          key TEXT NOT NULL,
          scope TEXT NOT NULL DEFAULT '',
          status INTEGER,
          body TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, key)
        );
        CREATE INDEX IF NOT EXISTS offline_requests_created ON offline_requests(created_at);
      `);
    },
  },
  {
    // Tareas de toda la suite (lib/tasks.ts): la tarea es la del CRM
    // (crm_activities, type 'task') y task_links la ata a cualquier registro
    // fuera del CRM (chat y mensaje de Groups, conversación de Chat, página de
    // Docs, issue de Track). Prioridad como en HubSpot ('' = sin prioridad).
    // Backfill idempotente desde groups_tasks y las tareas de reuniones de Docs
    // mandadas al CRM; no hay FK a crm_activities porque la papelera del CRM
    // borra y restaura la fila con el mismo id.
    id: '292_tasks_unified',
    up: async (c) => {
      await addColumn(c, "ALTER TABLE crm_activities ADD COLUMN priority TEXT NOT NULL DEFAULT ''");
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS task_links (
          task_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          ref_id TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (task_id, kind, ref_id)
        );
        CREATE INDEX IF NOT EXISTS idx_task_links_ref ON task_links(workspace_id, kind, ref_id);

        INSERT OR IGNORE INTO task_links (task_id, workspace_id, kind, ref_id, created_by, created_at)
          SELECT t.activity_id, t.user_id, 'lines_chat', t.chat_id, t.created_by, t.created_at
          FROM groups_tasks t JOIN crm_activities a ON a.id = t.activity_id;
        INSERT OR IGNORE INTO task_links (task_id, workspace_id, kind, ref_id, created_by, created_at)
          SELECT t.activity_id, t.user_id, 'lines_message', t.message_id, t.created_by, t.created_at
          FROM groups_tasks t JOIN crm_activities a ON a.id = t.activity_id
          WHERE t.message_id IS NOT NULL AND t.message_id != '';
        INSERT OR IGNORE INTO task_links (task_id, workspace_id, kind, ref_id, created_by, created_at)
          SELECT a.id, m.workspace_id, 'docs_page', m.page_id, m.created_by, a.created_at
          FROM docs_meetings m, json_each(CASE WHEN json_valid(m.actions) THEN m.actions ELSE '[]' END) j
          JOIN crm_activities a ON a.id = json_extract(j.value, '$.sent.id') AND a.user_id = m.workspace_id
          WHERE json_extract(j.value, '$.sent.kind') = 'crm';
      `);
    },
  },
  {
    // La app de analítica de producto (eventos, embudos, grabaciones) pasa a
    // llamarse Pulse: la clave guardada de la app cambia de 'analytics' a
    // 'pulse' en accesos, invitaciones, pedidos de acceso y la taxonomía de
    // feedback, roadmap y changelog. Las tablas analytics_* no cambian.
    id: '293_pulse_app_key',
    up: async (c) => {
      const stmts = [
        `UPDATE team_members SET apps = replace(apps, '"analytics"', '"pulse"') WHERE apps LIKE '%"analytics"%'`,
        `UPDATE team_invites SET apps = replace(apps, '"analytics"', '"pulse"') WHERE apps LIKE '%"analytics"%'`,
        `UPDATE workspace_groups SET apps = replace(apps, '"analytics"', '"pulse"') WHERE apps LIKE '%"analytics"%'`,
        `UPDATE OR IGNORE workspace_access_requests SET app = 'pulse' WHERE app = 'analytics'`,
        `UPDATE roadmap_items SET product = 'pulse' WHERE product = 'analytics'`,
        `UPDATE feedback SET product = 'pulse' WHERE product = 'analytics'`,
        `UPDATE changelog_entries SET products = replace(products, '"analytics"', '"pulse"') WHERE products LIKE '%"analytics"%'`,
      ];
      for (const sql of stmts) {
        try {
          await c.execute(sql);
        } catch {
          // Tabla que esta instalación no tiene (o feedback con el CHECK viejo): no hay filas que mover.
        }
      }
    },
  },
  {
    // Track: reacciones en los updates de un project y en sus comentarios (como Linear).
    // target_id es el id del update o del comentario; update_id permite listarlas juntas.
    id: '285_track_plan_update_reactions',
    up: async (c) => {
      await c.execute(`CREATE TABLE IF NOT EXISTS track_plan_update_reactions (
        target_id TEXT NOT NULL,
        update_id TEXT NOT NULL REFERENCES track_plan_updates(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        emoji TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (target_id, user_id, emoji)
      )`);
      await c.execute('CREATE INDEX IF NOT EXISTS idx_track_plan_update_reactions_update ON track_plan_update_reactions(update_id)');
      // Resources del project (links), como en Linear.
      await addColumn(c, "ALTER TABLE track_plans ADD COLUMN links TEXT NOT NULL DEFAULT '[]'");
    },
  },
  {
    // Track: vistas guardadas personales de las listas que no son de un team
    // (Issues, My issues, la pestaña Issues de un project). list_key es la
    // lista (workspace-issues, mine:assigned, plan:<id>); scope_id el workspace.
    id: '286_track_list_views',
    up: async (c) => {
      await c.execute(`CREATE TABLE IF NOT EXISTS track_list_views (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scope_id TEXT NOT NULL DEFAULT '',
        list_key TEXT NOT NULL,
        name TEXT NOT NULL,
        view_type TEXT NOT NULL DEFAULT 'list',
        filters TEXT NOT NULL DEFAULT '{}',
        sort TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
      await c.execute('CREATE INDEX IF NOT EXISTS idx_track_list_views_user ON track_list_views(user_id, scope_id, list_key)');
    },
  },
  {
    // Track: archivar un project (como Linear). Sale de las listas y del
    // roadmap; se ve con "Mostrar archivados" y se desarchiva desde su página.
    id: '287_track_plans_archived',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE track_plans ADD COLUMN archived_at TEXT');
    },
  },
  {
    // Inbox con la cara de WhatsApp Web: fotos, nombres de grupos, presencia,
    // reacciones, destacados. Ver inboxWhatsappUp en lib/schema/inbox-migration.ts.
    id: '294_inbox_whatsapp',
    up: inboxWhatsappUp,
  },
  {
    // Estilo de los chats de WhatsApp (Inbox y Lines) por persona: 'whatsapp' o 'zerosoft'. Ver lib/chat-style.ts.
    id: '295_chat_style',
    up: async (c) => {
      await addColumn(c, "ALTER TABLE users ADD COLUMN chat_style TEXT NOT NULL DEFAULT 'whatsapp'");
    },
  },
  {
    // Chats de WhatsApp (Inbox y Lines): vista previa de links (caché por URL,
    // con la imagen chica guardada) y transcripción + resumen de audios (por
    // dueño y mensaje: solo la ve quien la pidió). Ver lib/wa-extras.ts.
    id: '296_wa_link_previews_transcripts',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS wa_link_previews (
          url TEXT PRIMARY KEY,
          title TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          site TEXT NOT NULL DEFAULT '',
          image TEXT NOT NULL DEFAULT '',
          fetched_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS wa_transcripts (
          scope TEXT NOT NULL,
          message_id TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          text TEXT NOT NULL DEFAULT '',
          summary TEXT NOT NULL DEFAULT '',
          language TEXT NOT NULL DEFAULT '',
          error TEXT NOT NULL DEFAULT '',
          claimed_until TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (scope, owner_id, message_id)
        );
      `);
    },
  },
  {
    // Rec, compartir como Drive: rol por persona invitada, links mágicos para
    // quien no tiene cuenta y lo nuevo nace restringido. Los videos que ya
    // estaban abiertos por link siguen igual (el modal los muestra como
    // "Cualquiera con el link"); el default de los workspaces pasa a
    // restringido.
    id: '300_rec_sharing_people',
    up: async (c) => {
      await addColumn(c, "ALTER TABLE rec_videos ADD COLUMN people_roles TEXT NOT NULL DEFAULT '{}'");
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS rec_magic_links (
          token_hash TEXT PRIMARY KEY,
          video_id TEXT NOT NULL REFERENCES rec_videos(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          expires_at TEXT NOT NULL,
          used_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_rec_magic_links_video ON rec_magic_links(video_id, email);
        UPDATE rec_settings SET default_privacy = 'people' WHERE default_privacy = 'link';
      `);
    },
  },
  {
    // Rec: MP4 (H.264/AAC) para descargar, armado una vez por versión del video.
    id: '301_rec_mp4',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE rec_videos ADD COLUMN mp4_url TEXT');
      await addColumn(c, 'ALTER TABLE rec_videos ADD COLUMN mp4_size INTEGER NOT NULL DEFAULT 0');
      await addColumn(c, 'ALTER TABLE rec_videos ADD COLUMN mp4_for TEXT');
      await addColumn(c, "ALTER TABLE rec_videos ADD COLUMN mp4_status TEXT NOT NULL DEFAULT 'none'");
      await addColumn(c, 'ALTER TABLE rec_videos ADD COLUMN mp4_started_at TEXT');
      await addColumn(c, 'ALTER TABLE rec_videos ADD COLUMN mp4_job TEXT');
    },
  },
  {
    // Inbox: envíos programados de varios mensajes. Cada mensaje es su fila
    // (su burbuja), atados por batch_id y ordenados por seq; delay_s es la
    // espera después del anterior. Un mensaje puede llevar un archivo
    // (media_url, guardado aparte hasta que sale).
    id: '297_inbox_scheduled_batches',
    up: async (c) => {
      await addColumn(c, "ALTER TABLE inbox_scheduled ADD COLUMN batch_id TEXT NOT NULL DEFAULT ''");
      await addColumn(c, 'ALTER TABLE inbox_scheduled ADD COLUMN seq INTEGER NOT NULL DEFAULT 0');
      await addColumn(c, 'ALTER TABLE inbox_scheduled ADD COLUMN delay_s INTEGER NOT NULL DEFAULT 0');
      await addColumn(c, "ALTER TABLE inbox_scheduled ADD COLUMN media_url TEXT NOT NULL DEFAULT ''");
      await addColumn(c, "ALTER TABLE inbox_scheduled ADD COLUMN media_name TEXT NOT NULL DEFAULT ''");
      await addColumn(c, "ALTER TABLE inbox_scheduled ADD COLUMN media_type TEXT NOT NULL DEFAULT ''");
      await c.execute("CREATE INDEX IF NOT EXISTS idx_inbox_scheduled_batch ON inbox_scheduled(batch_id, seq) WHERE batch_id <> ''");
    },
  },
  {
    // Inbox: importaciones largas que siguen solas (cron) y se retoman: todo
    // el historial de WhatsApp desde el servidor (Evolution) o un archivo de
    // inbox-zero subido a Blob. cursor = por dónde va; progress = lo que va
    // importado (JSON). claimed_until: compare-and-set entre corridas.
    id: '298_inbox_imports',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS inbox_imports (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          account_id TEXT,
          kind TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'running',
          source_url TEXT NOT NULL DEFAULT '',
          source_name TEXT NOT NULL DEFAULT '',
          source_size INTEGER NOT NULL DEFAULT 0,
          cursor TEXT NOT NULL DEFAULT '',
          progress TEXT NOT NULL DEFAULT '{}',
          error TEXT NOT NULL DEFAULT '',
          claimed_until TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          finished_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_inbox_imports_owner ON inbox_imports(owner_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_inbox_imports_status ON inbox_imports(status);
      `);
    },
  },
  {
    // Inbox: búsqueda de texto completo en los mensajes (FTS5, como Talk).
    // Índice de contenido externo sobre inbox_messages (texto, asunto,
    // nombre del archivo y de quien escribe), al día por triggers; al crearlo
    // se llena con lo que ya hay. Sin FTS5 (algún SQLite viejo) no se crea y
    // la búsqueda usa LIKE.
    id: '299_inbox_messages_fts',
    up: async (c) => {
      try {
        await c.execute(
          "CREATE VIRTUAL TABLE IF NOT EXISTS inbox_messages_fts USING fts5(body, subject, media_name, sender_name, content='inbox_messages', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2')",
        );
      } catch {
        return;
      }
      await c.executeMultiple(`
        CREATE TRIGGER IF NOT EXISTS inbox_messages_fts_ai AFTER INSERT ON inbox_messages BEGIN
          INSERT INTO inbox_messages_fts(rowid, body, subject, media_name, sender_name) VALUES (new.rowid, new.body, new.subject, new.media_name, new.sender_name);
        END;
        CREATE TRIGGER IF NOT EXISTS inbox_messages_fts_ad AFTER DELETE ON inbox_messages BEGIN
          INSERT INTO inbox_messages_fts(inbox_messages_fts, rowid, body, subject, media_name, sender_name) VALUES ('delete', old.rowid, old.body, old.subject, old.media_name, old.sender_name);
        END;
        CREATE TRIGGER IF NOT EXISTS inbox_messages_fts_au AFTER UPDATE OF body, subject, media_name, sender_name ON inbox_messages BEGIN
          INSERT INTO inbox_messages_fts(inbox_messages_fts, rowid, body, subject, media_name, sender_name) VALUES ('delete', old.rowid, old.body, old.subject, old.media_name, old.sender_name);
          INSERT INTO inbox_messages_fts(rowid, body, subject, media_name, sender_name) VALUES (new.rowid, new.body, new.subject, new.media_name, new.sender_name);
        END;
        INSERT INTO inbox_messages_fts(inbox_messages_fts) VALUES ('rebuild');
      `);
    },
  },
  {
    // Inbox: chats archivados de WhatsApp (como "Archivados" de WhatsApp Web).
    // Salen de la bandeja y de las vistas; se ven en la vista "archived".
    id: '340_inbox_archived',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE inbox_threads ADD COLUMN archived_at TEXT');
      await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_threads_archived ON inbox_threads(owner_id, archived_at)');
    },
  },
  {
    // Seguridad de la cuenta (lib/account-security.ts): verificación en dos pasos (TOTP con
    // secreto cifrado y códigos de recuperación hasheados), sesiones del lado del servidor
    // (cada login es una fila que se puede cerrar), registro de eventos de seguridad del
    // workspace y la exigencia de dos pasos por workspace.
    id: '297_account_security',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE users ADD COLUMN mfa_secret TEXT');
      await addColumn(c, 'ALTER TABLE users ADD COLUMN mfa_pending_secret TEXT');
      await addColumn(c, 'ALTER TABLE users ADD COLUMN mfa_enabled_at TEXT');
      await addColumn(c, 'ALTER TABLE users ADD COLUMN mfa_last_step INTEGER');
      await addColumn(c, 'ALTER TABLE users ADD COLUMN sessions_revoked_at TEXT');
      await addColumn(c, 'ALTER TABLE teams ADD COLUMN require_mfa INTEGER NOT NULL DEFAULT 0');
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS user_sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          method TEXT NOT NULL DEFAULT '',
          ip TEXT,
          user_agent TEXT,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          mfa_at TEXT,
          revoked_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, last_seen_at);
        CREATE INDEX IF NOT EXISTS idx_user_sessions_expires ON user_sessions(expires_at);

        CREATE TABLE IF NOT EXISTS user_mfa_recovery (
          user_id TEXT NOT NULL,
          code_hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          used_at TEXT,
          PRIMARY KEY (user_id, code_hash)
        );

        CREATE TABLE IF NOT EXISTS security_events (
          id TEXT PRIMARY KEY,
          team_id TEXT,
          user_id TEXT,
          action TEXT NOT NULL,
          target TEXT NOT NULL DEFAULT '',
          meta TEXT NOT NULL DEFAULT '{}',
          ip TEXT,
          user_agent TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_security_events_team ON security_events(team_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_security_events_created ON security_events(created_at);
      `);
    },
  },
  {
    // Borrado de cuenta o de workspace (lib/privacy.ts): se pide, quedan 30 días para
    // arrepentirse y el cron lo ejecuta reclamando la fila (claimed_at).
    id: '298_privacy_erasures',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS privacy_erasures (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          user_id TEXT NOT NULL,
          requested_by TEXT NOT NULL,
          requested_at TEXT NOT NULL,
          due_at TEXT NOT NULL,
          claimed_at TEXT,
          done_at TEXT,
          cancelled_at TEXT,
          stats TEXT,
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );
        CREATE TABLE IF NOT EXISTS privacy_file_queue (
          erasure_id TEXT NOT NULL,
          ref TEXT NOT NULL,
          app TEXT NOT NULL,
          PRIMARY KEY (erasure_id, ref)
        );
        CREATE INDEX IF NOT EXISTS idx_privacy_erasures_due ON privacy_erasures(due_at) WHERE done_at IS NULL AND cancelled_at IS NULL;
        CREATE INDEX IF NOT EXISTS idx_privacy_erasures_user ON privacy_erasures(user_id);
      `);
    },
  },
  {
    // Analytics (tipo Metabase): colecciones, bases externas, preguntas,
    // tableros con tarjetas, links públicos firmados, suscripciones y caché
    // de resultados. Todo por workspace; las credenciales de las bases van
    // cifradas (lib/bi/secrets.ts).
    id: '310_bi_analytics',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS bi_collections (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          parent_id TEXT,
          name TEXT NOT NULL,
          personal_owner TEXT,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bi_collections_ws ON bi_collections(workspace_id, parent_id);
        CREATE TABLE IF NOT EXISTS bi_databases (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          engine TEXT NOT NULL,
          host TEXT NOT NULL,
          port INTEGER NOT NULL,
          dbname TEXT NOT NULL,
          username TEXT NOT NULL,
          secret TEXT NOT NULL DEFAULT '',
          ssl TEXT NOT NULL DEFAULT 'require',
          schema_json TEXT,
          synced_at TEXT,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bi_databases_ws ON bi_databases(workspace_id, name);
        CREATE TABLE IF NOT EXISTS bi_questions (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          collection_id TEXT,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'zerosoft',
          mode TEXT NOT NULL DEFAULT 'builder',
          query_json TEXT NOT NULL,
          viz_json TEXT NOT NULL DEFAULT '{}',
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bi_questions_ws ON bi_questions(workspace_id, collection_id, updated_at);
        CREATE TABLE IF NOT EXISTS bi_dashboards (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          collection_id TEXT,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          filters_json TEXT NOT NULL DEFAULT '[]',
          refresh_sec INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bi_dashboards_ws ON bi_dashboards(workspace_id, collection_id, updated_at);
        CREATE TABLE IF NOT EXISTS bi_cards (
          id TEXT PRIMARY KEY,
          dashboard_id TEXT NOT NULL REFERENCES bi_dashboards(id) ON DELETE CASCADE,
          question_id TEXT,
          kind TEXT NOT NULL DEFAULT 'question',
          text TEXT NOT NULL DEFAULT '',
          x INTEGER NOT NULL DEFAULT 0,
          y INTEGER NOT NULL DEFAULT 0,
          w INTEGER NOT NULL DEFAULT 6,
          h INTEGER NOT NULL DEFAULT 4,
          mapping_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bi_cards_dash ON bi_cards(dashboard_id);
        CREATE TABLE IF NOT EXISTS bi_shares (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          target_id TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          params_json TEXT NOT NULL DEFAULT '{}',
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          revoked_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_bi_shares_target ON bi_shares(kind, target_id);
        CREATE TABLE IF NOT EXISTS bi_subscriptions (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          dashboard_id TEXT NOT NULL REFERENCES bi_dashboards(id) ON DELETE CASCADE,
          channel TEXT NOT NULL DEFAULT 'email',
          target TEXT NOT NULL,
          cadence TEXT NOT NULL DEFAULT 'weekly',
          hour INTEGER NOT NULL DEFAULT 9,
          weekday INTEGER NOT NULL DEFAULT 1,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          next_run_at TEXT NOT NULL,
          claimed_until TEXT,
          last_sent_at TEXT,
          last_error TEXT,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bi_subscriptions_due ON bi_subscriptions(next_run_at);
        CREATE TABLE IF NOT EXISTS bi_cache (
          key TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          result_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bi_cache_exp ON bi_cache(expires_at);
      `);
    },
  },
  {
    // Lines: dueño y visibilidad por línea, carpetas compartidas del workspace y preferencia de línea por persona.
    id: '320_lines_owners_visibility_folders',
    async up(c) {
      await addColumn(c, 'ALTER TABLE groups_numbers ADD COLUMN owner_id TEXT');
      await addColumn(c, "ALTER TABLE groups_numbers ADD COLUMN visibility TEXT NOT NULL DEFAULT 'all'");
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN folder_id TEXT');
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS groups_number_access (
          number_id TEXT NOT NULL REFERENCES groups_numbers(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('person', 'team')),
          ref_id TEXT NOT NULL,
          PRIMARY KEY (number_id, kind, ref_id)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_number_access_ref ON groups_number_access(kind, ref_id);
        CREATE INDEX IF NOT EXISTS idx_groups_numbers_owner ON groups_numbers(user_id, owner_id);
        CREATE TABLE IF NOT EXISTS groups_folders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          parent_id TEXT,
          name TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_groups_folders_ws ON groups_folders(user_id, parent_id, position);
        CREATE INDEX IF NOT EXISTS idx_groups_chats_folder ON groups_chats(user_id, folder_id) WHERE folder_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_groups_chats_number_recent ON groups_chats(user_id, number_id, last_message_at DESC);
        CREATE TABLE IF NOT EXISTS groups_user_prefs (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, person_id, key)
        );
      `);
    },
  },
  {
    // Apps "Próximamente" y Ajustes › Workspace › Apps. workspace_apps: una
    // fila por app con regla (sin fila = para todos), con las personas excluidas a mano en denied, clave el owner (los datos
    // y los equipos del workspace cuelgan de su id). app_waitlist: la lista de
    // espera de cada app, una fila por email; notified_at al avisar que salió.
    id: '330_app_access',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS workspace_apps (
          owner_id TEXT NOT NULL,
          app TEXT NOT NULL,
          mode TEXT NOT NULL DEFAULT 'all',
          people TEXT NOT NULL DEFAULT '[]',
          teams TEXT NOT NULL DEFAULT '[]',
          denied TEXT NOT NULL DEFAULT '[]',
          updated_by TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (owner_id, app)
        );
        CREATE TABLE IF NOT EXISTS app_waitlist (
          id TEXT PRIMARY KEY,
          app TEXT NOT NULL,
          email TEXT NOT NULL,
          user_id TEXT,
          use_case TEXT NOT NULL DEFAULT '',
          locale TEXT NOT NULL DEFAULT 'en',
          source TEXT NOT NULL DEFAULT 'app',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          notified_at TEXT,
          UNIQUE (app, email)
        );
        CREATE INDEX IF NOT EXISTS idx_app_waitlist_pending ON app_waitlist(app, notified_at);
      `);
    },
  },
  {
    // Track ↔ Linear en vivo (lib/track-linear-sync.ts): estado de la
    // conexión que cambia el cron (fase, cursor de la reconciliación y claim
    // por locked_until) y, por issue y campo, el último valor acordado entre
    // los dos lados (base_hash) y cuándo se cambió en Track (local_at) para
    // resolver conflictos campo por campo. El índice por local_id busca el id
    // de Linear de algo de Track (id map al revés).
    id: '297_track_linear_sync',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS track_linear_sync_state (
          workspace_id TEXT PRIMARY KEY,
          phase TEXT NOT NULL DEFAULT 'setup',
          import_job_id TEXT,
          since TEXT,
          reconcile_cursor TEXT,
          next_reconcile_at TEXT,
          locked_until TEXT,
          last_sync_at TEXT,
          last_error TEXT,
          rate_limited_until TEXT,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS track_linear_sync_fields (
          workspace_id TEXT NOT NULL,
          issue_id TEXT NOT NULL,
          field TEXT NOT NULL,
          base_hash TEXT,
          local_at TEXT,
          PRIMARY KEY (workspace_id, issue_id, field)
        );
        CREATE INDEX IF NOT EXISTS idx_track_linear_sync_fields_local ON track_linear_sync_fields(workspace_id, local_at);
        CREATE INDEX IF NOT EXISTS idx_import_external_ids_local ON import_external_ids(workspace_id, source, kind, local_id);
      `);
    },
  },
  {
    // Docs ↔ Notion en dos vías (lib/notion-sync.ts): la conexión del
    // workspace (OAuth o token de integración interna, cifrado), las raíces
    // que se sincronizan, el mapa persistente Notion ↔ Docs (páginas, bases,
    // filas; bloques y propiedades con sus huellas en `state`), la cola de
    // envíos hacia Notion con reintentos (claim por fila en claimed_until),
    // los comentarios ya copiados y el registro visible de la sincronización.
    id: '294_notion_sync',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS notion_sync_connections (
          workspace_id TEXT PRIMARY KEY,
          kind TEXT NOT NULL DEFAULT 'token',
          token TEXT NOT NULL,
          refresh_token TEXT,
          bot_id TEXT,
          notion_workspace_id TEXT,
          notion_workspace_name TEXT NOT NULL DEFAULT '',
          direction TEXT NOT NULL DEFAULT 'two_way',
          paused INTEGER NOT NULL DEFAULT 0,
          teamspace_id TEXT,
          status TEXT NOT NULL DEFAULT 'discovering',
          error TEXT,
          users TEXT,
          discover_cursor TEXT,
          poll_since TEXT,
          next_poll_at TEXT,
          claimed_until TEXT,
          last_sync_at TEXT,
          webhook_at TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS notion_sync_connections_nws ON notion_sync_connections(notion_workspace_id);
        CREATE INDEX IF NOT EXISTS notion_sync_connections_due ON notion_sync_connections(next_poll_at);
        CREATE TABLE IF NOT EXISTS notion_sync_items (
          workspace_id TEXT NOT NULL,
          notion_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          parent_notion_id TEXT,
          parent_kind TEXT,
          root_id TEXT,
          depth INTEGER NOT NULL DEFAULT 0,
          local_page_id TEXT,
          row_id TEXT,
          notion_edited TEXT,
          synced_edited TEXT,
          local_synced_at TEXT,
          state TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          error TEXT,
          due_at TEXT,
          claimed_until TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, notion_id)
        );
        CREATE INDEX IF NOT EXISTS notion_sync_items_local ON notion_sync_items(workspace_id, local_page_id);
        CREATE INDEX IF NOT EXISTS notion_sync_items_due ON notion_sync_items(workspace_id, status, depth);
        CREATE TABLE IF NOT EXISTS notion_sync_roots (
          workspace_id TEXT NOT NULL,
          notion_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          enabled INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, notion_id)
        );
        CREATE TABLE IF NOT EXISTS notion_sync_outbox (
          workspace_id TEXT NOT NULL,
          local_page_id TEXT NOT NULL,
          due_at TEXT NOT NULL,
          dirty INTEGER NOT NULL DEFAULT 0,
          attempts INTEGER NOT NULL DEFAULT 0,
          claimed_until TEXT,
          error TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, local_page_id)
        );
        CREATE INDEX IF NOT EXISTS notion_sync_outbox_due ON notion_sync_outbox(due_at);
        CREATE TABLE IF NOT EXISTS notion_sync_comments (
          workspace_id TEXT NOT NULL,
          notion_id TEXT NOT NULL,
          local_id TEXT NOT NULL,
          discussion_id TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, notion_id)
        );
        CREATE INDEX IF NOT EXISTS notion_sync_comments_local ON notion_sync_comments(workspace_id, local_id);
        CREATE TABLE IF NOT EXISTS notion_sync_log (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          dir TEXT NOT NULL,
          action TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          local_page_id TEXT,
          detail TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS notion_sync_log_ws ON notion_sync_log(workspace_id, created_at);
        CREATE TABLE IF NOT EXISTS notion_sync_webhook (
          id TEXT PRIMARY KEY,
          token TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Lines: un mensaje programado puede citar un mensaje del chat.
    id: '361_lines_send_later',
    up: async (c) => {
      await addColumn(c, 'ALTER TABLE groups_broadcasts ADD COLUMN reply_to_id TEXT');
    },
  },
  {
    // Lines: HubSpot. La conexión del workspace (token de private app cifrado),
    // el vínculo de cada chat con una empresa, un negocio y un contacto, las
    // coincidencias por teléfono y la nota diaria que se deja en HubSpot.
    id: '360_lines_hubspot',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS groups_hubspot (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          token TEXT NOT NULL DEFAULT '',
          portal_id TEXT NOT NULL DEFAULT '',
          ui_domain TEXT NOT NULL DEFAULT 'app.hubspot.com',
          scopes TEXT NOT NULL DEFAULT '[]',
          auto_link INTEGER NOT NULL DEFAULT 0,
          log_notes INTEGER NOT NULL DEFAULT 0,
          last_error TEXT NOT NULL DEFAULT '',
          last_used_at TEXT,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS groups_hubspot_links (
          chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          object_type TEXT NOT NULL CHECK (object_type IN ('company', 'deal', 'contact')),
          object_id TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          props TEXT NOT NULL DEFAULT '{}',
          fetched_at TEXT,
          missing INTEGER NOT NULL DEFAULT 0,
          linked_by TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (chat_id, object_type)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_hubspot_links_ws ON groups_hubspot_links(user_id, object_type, object_id);
        CREATE TABLE IF NOT EXISTS groups_hubspot_matches (
          chat_id TEXT PRIMARY KEY REFERENCES groups_chats(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          phone TEXT NOT NULL DEFAULT '',
          matches TEXT NOT NULL DEFAULT '[]',
          dismissed INTEGER NOT NULL DEFAULT 0,
          checked_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_groups_hubspot_matches_ws ON groups_hubspot_matches(user_id);
        CREATE TABLE IF NOT EXISTS groups_hubspot_notes (
          chat_id TEXT NOT NULL REFERENCES groups_chats(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          day TEXT NOT NULL,
          note_id TEXT NOT NULL DEFAULT '',
          targets TEXT NOT NULL DEFAULT '[]',
          message_count INTEGER NOT NULL DEFAULT 0,
          last_message_at TEXT NOT NULL DEFAULT '',
          synced_at TEXT,
          locked_until TEXT,
          last_error TEXT NOT NULL DEFAULT '',
          PRIMARY KEY (chat_id, day)
        );
        CREATE INDEX IF NOT EXISTS idx_groups_hubspot_notes_ws ON groups_hubspot_notes(user_id, day);
      `);
    },
  },
  {
    // Calls (como Gong): llamadas grabadas por el bot o subidas, partes, comentarios, clips y ajustes.
    id: '350_calls',
    up: callsUp,
  },
  {
    // Inbox y Lines con mucho historial: índices en el orden de la bandeja, contadores que salen
    // de un índice, búsqueda de texto completo en los mensajes de Lines y la página por chat de
    // la importación (ver lib/schema/inbox-lines-perf-migration.ts).
    id: '370_inbox_lines_perf',
    up: inboxLinesPerfUp,
  },
  {
    // Lines + HubSpot: todas las propiedades de la empresa (esquema por workspace), sus valores
    // locales, la proyección angosta para filtrar la bandeja, el registro de cambios del sync
    // de ida y vuelta y las sugerencias para vincular grupos de a muchos.
    id: '362_lines_hubspot_properties',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS groups_hubspot_props (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          type TEXT NOT NULL DEFAULT 'string',
          field_type TEXT NOT NULL DEFAULT 'text',
          group_name TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          options TEXT NOT NULL DEFAULT '[]',
          read_only INTEGER NOT NULL DEFAULT 0,
          calculated INTEGER NOT NULL DEFAULT 0,
          hidden INTEGER NOT NULL DEFAULT 0,
          archived INTEGER NOT NULL DEFAULT 0,
          custom INTEGER NOT NULL DEFAULT 0,
          owner_ref INTEGER NOT NULL DEFAULT 0,
          position INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, name)
        );
        CREATE TABLE IF NOT EXISTS groups_hubspot_prop_groups (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          position INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, name)
        );
        CREATE TABLE IF NOT EXISTS groups_hubspot_companies (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          company_id TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          props TEXT NOT NULL DEFAULT '{}',
          prop_times TEXT NOT NULL DEFAULT '{}',
          hs_modified_at TEXT,
          fetched_at TEXT,
          missing INTEGER NOT NULL DEFAULT 0,
          missing_reason TEXT NOT NULL DEFAULT '',
          merged_into TEXT NOT NULL DEFAULT '',
          merged_name TEXT NOT NULL DEFAULT '',
          PRIMARY KEY (user_id, company_id)
        );
        CREATE TABLE IF NOT EXISTS groups_hubspot_values (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          company_id TEXT NOT NULL,
          name TEXT NOT NULL,
          value TEXT NOT NULL COLLATE NOCASE,
          num REAL,
          PRIMARY KEY (user_id, company_id, name)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS idx_groups_hubspot_values_lookup ON groups_hubspot_values(user_id, name, value);
        CREATE TABLE IF NOT EXISTS groups_hubspot_sync_log (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          company_id TEXT NOT NULL,
          direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
          property TEXT NOT NULL,
          old_value TEXT NOT NULL DEFAULT '',
          new_value TEXT NOT NULL DEFAULT '',
          actor_id TEXT,
          source TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_groups_hubspot_sync_log_company ON groups_hubspot_sync_log(user_id, company_id, created_at);
        CREATE TABLE IF NOT EXISTS groups_hubspot_suggest (
          chat_id TEXT PRIMARY KEY REFERENCES groups_chats(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          chat_name TEXT NOT NULL DEFAULT '',
          company_id TEXT NOT NULL DEFAULT '',
          company_name TEXT NOT NULL DEFAULT '',
          domain TEXT NOT NULL DEFAULT '',
          score REAL NOT NULL DEFAULT 0,
          checked_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_groups_hubspot_suggest_ws ON groups_hubspot_suggest(user_id);
      `);
      await addColumn(c, 'ALTER TABLE groups_hubspot ADD COLUMN schema_synced_at TEXT');
      await addColumn(c, "ALTER TABLE groups_hubspot ADD COLUMN owners TEXT NOT NULL DEFAULT '[]'");
      await addColumn(c, "ALTER TABLE groups_hubspot ADD COLUMN pinned TEXT NOT NULL DEFAULT '[]'");
      await addColumn(c, "ALTER TABLE groups_hubspot ADD COLUMN sync_cursor TEXT NOT NULL DEFAULT '{}'");
      await addColumn(c, 'ALTER TABLE groups_hubspot ADD COLUMN synced_at TEXT');
      await addColumn(c, 'ALTER TABLE groups_hubspot ADD COLUMN verified_at TEXT');
      await addColumn(c, 'ALTER TABLE groups_hubspot ADD COLUMN sync_locked_until TEXT');
      await addColumn(c, 'ALTER TABLE groups_hubspot ADD COLUMN sync_backoff_until TEXT');
      await addColumn(c, 'ALTER TABLE groups_hubspot ADD COLUMN sync_fails INTEGER NOT NULL DEFAULT 0');
      await addColumn(c, "ALTER TABLE groups_hubspot ADD COLUMN webhook_secret TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    // Inbox y Lines: libreta de contactos de WhatsApp por cuenta o número (teléfono, lid, nombre
    // de la libreta y de perfil, "info", foto) y el estado del repaso diario de nombres, info,
    // asuntos y fotos de cada cuenta (fase, cursor y claim). Ver lib/wa-contacts.ts.
    id: '380_wa_contacts',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS wa_contacts (
          id TEXT PRIMARY KEY,
          app TEXT NOT NULL CHECK (app IN ('inbox', 'lines')),
          account_id TEXT NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          phone TEXT NOT NULL DEFAULT '',
          lid TEXT NOT NULL DEFAULT '',
          saved_name TEXT NOT NULL DEFAULT '',
          push_name TEXT NOT NULL DEFAULT '',
          about TEXT NOT NULL DEFAULT '',
          picture_url TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_contacts_phone ON wa_contacts(app, account_id, phone) WHERE phone <> '';
        CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_contacts_lid ON wa_contacts(app, account_id, lid) WHERE lid <> '';
        CREATE INDEX IF NOT EXISTS idx_wa_contacts_user ON wa_contacts(user_id);
        CREATE TABLE IF NOT EXISTS wa_contact_sync (
          app TEXT NOT NULL CHECK (app IN ('inbox', 'lines')),
          account_id TEXT NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          phase TEXT NOT NULL DEFAULT 'contacts',
          cursor TEXT NOT NULL DEFAULT '',
          started_at TEXT,
          finished_at TEXT,
          claimed_until TEXT,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (app, account_id)
        );
      `);
      // Lines: de qué foto de WhatsApp salió la que guardamos (la URL sin la firma que vence), para bajarla de nuevo solo si cambió.
      await addColumn(c, "ALTER TABLE groups_chats ADD COLUMN picture_src TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    // Capacidades por persona (lib/capabilities.ts): permisos puntuales que un admin le da a un
    // member encima de su rol, como conectar números en Lines. Lista JSON de claves.
    id: '381_member_capabilities',
    up: async (c) => {
      await addColumn(c, "ALTER TABLE team_members ADD COLUMN capabilities TEXT NOT NULL DEFAULT '[]'");
    },
  },
  {
    // Inbox: versión por chat y por persona, que mantienen triggers. Lo que la pantalla consulta cada pocos
    // segundos responde 304 leyendo una fila (lib/inbox/revisions.ts) en vez de armar todo para comparar.
    id: '390_inbox_revisions',
    async up(c) {
      await addColumn(c, 'ALTER TABLE inbox_threads ADD COLUMN rev INTEGER NOT NULL DEFAULT 0');
      await c.execute(`CREATE TABLE IF NOT EXISTS inbox_rev (owner_id TEXT PRIMARY KEY, rev INTEGER NOT NULL DEFAULT 0)`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_threads_rev_insert AFTER INSERT ON inbox_threads BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_threads_rev_update AFTER UPDATE ON inbox_threads BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_threads_rev_delete AFTER DELETE ON inbox_threads BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (OLD.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_threads_selfrev AFTER UPDATE ON inbox_threads WHEN NEW.rev = OLD.rev BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = NEW.id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_messages_rev_insert AFTER INSERT ON inbox_messages BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = NEW.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_messages_rev_update AFTER UPDATE ON inbox_messages BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = NEW.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_messages_rev_delete AFTER DELETE ON inbox_messages BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = OLD.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_scheduled_rev_insert AFTER INSERT ON inbox_scheduled BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = NEW.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_scheduled_rev_update AFTER UPDATE ON inbox_scheduled BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = NEW.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_scheduled_rev_delete AFTER DELETE ON inbox_scheduled BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = OLD.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_thread_folders_rev_insert AFTER INSERT ON inbox_thread_folders BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = NEW.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_thread_folders_rev_delete AFTER DELETE ON inbox_thread_folders BEGIN UPDATE inbox_threads SET rev = rev + 1 WHERE id = OLD.thread_id; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_accounts_rev_insert AFTER INSERT ON inbox_accounts BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_accounts_rev_update AFTER UPDATE ON inbox_accounts BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_accounts_rev_delete AFTER DELETE ON inbox_accounts BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (OLD.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_folders_rev_insert AFTER INSERT ON inbox_folders BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_folders_rev_update AFTER UPDATE ON inbox_folders BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_folders_rev_delete AFTER DELETE ON inbox_folders BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (OLD.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_snippets_rev_insert AFTER INSERT ON inbox_snippets BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_snippets_rev_update AFTER UPDATE ON inbox_snippets BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (NEW.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_snippets_rev_delete AFTER DELETE ON inbox_snippets BEGIN INSERT INTO inbox_rev (owner_id, rev) VALUES (OLD.owner_id, 1) ON CONFLICT(owner_id) DO UPDATE SET rev = rev + 1; END`);
    },
  },
  {
    // Inbox y Lines: archivar en WhatsApp lo que se archiva acá, con reintentos (una fila por chat
    // con el último estado pedido, claim y backoff; lib/wa-archive-sync.ts), y el aviso en vivo de
    // las listas de chats (wa_live_events, lo llenan triggers; lib/wa-live.ts).
    // OJO: un trigger vive con su tabla. Una migración que reconstruya inbox_threads o groups_chats
    // tiene que recrearlos (tests/unit/wa-live.test.ts falla si faltan).
    id: '391_wa_archive_sync',
    up: async (c) => {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS wa_archive_push (
          app TEXT NOT NULL CHECK (app IN ('inbox', 'lines')),
          chat_id TEXT NOT NULL,
          scope_id TEXT NOT NULL,
          archived INTEGER NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          requested_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          next_at TEXT NOT NULL,
          claimed_until TEXT,
          done_at TEXT,
          last_error TEXT NOT NULL DEFAULT '',
          sent TEXT NOT NULL DEFAULT '',
          sent_count INTEGER NOT NULL DEFAULT 0,
          prev_archived INTEGER,
          prev_at TEXT,
          PRIMARY KEY (app, chat_id)
        );
        CREATE INDEX IF NOT EXISTS idx_wa_archive_push_due ON wa_archive_push(next_at) WHERE done_at IS NULL;
        CREATE TABLE IF NOT EXISTS wa_live_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          app TEXT NOT NULL,
          scope_id TEXT NOT NULL,
          chat_id TEXT NOT NULL,
          number_id TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_wa_live_scope ON wa_live_events(app, scope_id, id);
        CREATE INDEX IF NOT EXISTS idx_wa_live_created ON wa_live_events(created_at);
        CREATE INDEX IF NOT EXISTS idx_wa_archive_push_done ON wa_archive_push(done_at) WHERE done_at IS NOT NULL;
      `);
      for (const [name, body] of WA_LIVE_TRIGGERS) await c.execute(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
    },
  },
  {
    // Menos filas leídas con todo quieto: índices para lo que corre cada minuto o por cada evento
    // de WhatsApp, y la versión de los avisos de cada persona (lib/schema/fewer-reads-migration.ts).
    id: '393_fewer_reads',
    up: fewerReadsUp,
  },
  {
    // Inbox y Lines: el chat abierto se entera al momento de lo que cambia en un mensaje (tildes, reacciones,
    // ediciones, notas) por el mismo aviso de las listas (lib/wa-live.ts), con su tipo ('chat' mueve la lista,
    // 'msg' es de adentro del chat), y un envío reintentado no sale dos veces (client_id único por chat).
    // OJO: un trigger vive con su tabla (ver 391_wa_archive_sync). Se puede correr más de una vez: columnas con
    // addColumn, índices IF NOT EXISTS, y los triggers se borran y se vuelven a crear (una base de desarrollo que
    // corrió una versión anterior de esta migración, que nunca salió a producción, queda igual que una nueva).
    id: '394_wa_live_kinds',
    up: async (c) => {
      // Qué cambió: 'chat' mueve la lista; 'msg' es de adentro del chat y la lista no se relee por eso.
      await addColumn(c, "ALTER TABLE wa_live_events ADD COLUMN kind TEXT NOT NULL DEFAULT 'chat'");
      // Los equipos de una persona (el acceso a una línea por equipo, en cada consulta con acceso): sin esto se
      // recorría la tabla de miembros de equipos.
      await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_team_members_person ON groups_team_members(person_id)');
      // El id que pone la pantalla al mandar: un reintento del mismo envío encuentra el mensaje ya guardado.
      await addColumn(c, 'ALTER TABLE groups_messages ADD COLUMN client_id TEXT');
      await addColumn(c, 'ALTER TABLE inbox_messages ADD COLUMN client_id TEXT');
      await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_messages_client ON groups_messages(chat_id, client_id) WHERE client_id IS NOT NULL');
      await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_inbox_messages_client ON inbox_messages(thread_id, client_id) WHERE client_id IS NOT NULL');
      for (const [name, body] of WA_LIVE_MESSAGE_TRIGGERS) {
        await c.execute(`DROP TRIGGER IF EXISTS ${name}`);
        await c.execute(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
      }
    },
  },
  {
    // Analítica de Inbox y CRM (kit de analítica): los mensajes de una persona por fecha y los
    // deals cerrados por fecha, para leer un período por rango con índice.
    id: '396_analytics_kit_indexes',
    up: async (c) => {
      await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_messages_owner_sent ON inbox_messages(owner_id, sent_at)');
      await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_deals_closed ON crm_deals(user_id, closed_at) WHERE closed_at IS NOT NULL');
    },
  },
  {
    // Stickers de WhatsApp de cada persona en Lines e Inbox (lib/wa-stickers.ts): la colección (sin repetir por
    // SHA-256, favoritos y recientes) y hasta dónde se trajo de los chats. Índices parciales para encontrar los
    // stickers de los chats sin recorrer los demás mensajes. Y los stickers que Inbox guardó como 'image' (el
    // mimetype image/webp tapaba que eran stickers y se dibujaban como una foto grande) pasan a 'sticker'.
    // Se puede correr más de una vez.
    id: '399_wa_stickers',
    up: async (c) => {
      await c.execute(`
        CREATE TABLE IF NOT EXISTS wa_stickers (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          app TEXT NOT NULL,
          scope_id TEXT NOT NULL DEFAULT '',
          hash TEXT NOT NULL,
          ref TEXT NOT NULL,
          share_url TEXT,
          animated INTEGER NOT NULL DEFAULT 0,
          width INTEGER,
          height INTEGER,
          size INTEGER NOT NULL DEFAULT 0,
          favorite INTEGER NOT NULL DEFAULT 0,
          source TEXT NOT NULL DEFAULT 'chat',
          last_used_at TEXT,
          created_at TEXT NOT NULL
        )`);
      await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_stickers_hash ON wa_stickers(user_id, app, scope_id, hash)');
      await c.execute(`
        CREATE TABLE IF NOT EXISTS wa_sticker_sync (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          app TEXT NOT NULL,
          scope_id TEXT NOT NULL DEFAULT '',
          cursor INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, app, scope_id)
        )`);
      await c.execute("CREATE INDEX IF NOT EXISTS idx_groups_messages_webp ON groups_messages(user_id) WHERE media_type = 'image/webp'");
      await c.execute("CREATE INDEX IF NOT EXISTS idx_inbox_messages_sticker ON inbox_messages(owner_id) WHERE media_type = 'sticker'");
      await c.execute(`UPDATE inbox_messages SET media_type = 'sticker' WHERE media_type = 'image' AND meta LIKE '%"mime":"image/webp"%'`);
    },
  },
  {
    // Inbox: los 1:1 de WhatsApp sin foto se vuelven a pedir una vez: ahora, si el perfil viene sin foto, se pide
    // aparte (fetchProfilePictureUrl). Sin esto esperaban hasta que vencieran sus datos (INFO_TTL_MS, 3 días).
    id: '398_inbox_refetch_missing_pictures',
    up: async (c) => {
      await c.execute("UPDATE inbox_threads SET info_at = NULL WHERE channel = 'whatsapp' AND kind = 'dm' AND COALESCE(avatar_url, '') = ''");
    },
  },
  {
    // Chats de WhatsApp: la visualización de cada persona (lib/chat-display.ts) y, en la caché de
    // vistas previas de links, las medidas de la imagen (tarjeta grande o compacta), una segunda
    // imagen, el ícono del sitio y la versión del lector (las filas viejas se vuelven a leer).
    id: '397_wa_link_preview_display',
    async up(c) {
      await addColumn(c, "ALTER TABLE users ADD COLUMN chat_display TEXT NOT NULL DEFAULT ''");
      await addColumn(c, 'ALTER TABLE wa_link_previews ADD COLUMN image_w INTEGER NOT NULL DEFAULT 0');
      await addColumn(c, 'ALTER TABLE wa_link_previews ADD COLUMN image_h INTEGER NOT NULL DEFAULT 0');
      await addColumn(c, "ALTER TABLE wa_link_previews ADD COLUMN image2 TEXT NOT NULL DEFAULT ''");
      await addColumn(c, "ALTER TABLE wa_link_previews ADD COLUMN favicon TEXT NOT NULL DEFAULT ''");
      await addColumn(c, 'ALTER TABLE wa_link_previews ADD COLUMN version INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Board: pizarras destacadas por persona (lib/board-stars.ts). Cada persona fija las suyas arriba de la lista.
    id: '400_board_stars',
    async up(c) {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS board_stars (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, board_id)
        );
        CREATE INDEX IF NOT EXISTS idx_board_stars_board ON board_stars(board_id);
      `);
    },
  },  {
    // WhatsApp: la privacidad de "Confirmaciones de lectura" de cada línea de Lines y cada cuenta de Inbox
    // ('all', 'none' o '' sin saber), con la hora en que se leyó del servidor (lib/wa-privacy.ts).
    id: '401_wa_read_receipts_privacy',
    async up(c) {
      await addColumn(c, "ALTER TABLE groups_numbers ADD COLUMN read_receipts TEXT NOT NULL DEFAULT ''");
      await addColumn(c, 'ALTER TABLE groups_numbers ADD COLUMN privacy_at TEXT');
      await addColumn(c, "ALTER TABLE inbox_accounts ADD COLUMN read_receipts TEXT NOT NULL DEFAULT ''");
      await addColumn(c, 'ALTER TABLE inbox_accounts ADD COLUMN privacy_at TEXT');
    },
  },
  {
    // Inbox y Lines: mensajes que WhatsApp entregó y no se pudieron descifrar (lib/wa-history-gaps.ts). Uno por
    // mensaje faltante, el pedido de historial por chat (con su espera y su tope por línea) y la marca en el chat.
    id: '402_wa_history_gaps',
    async up(c) {
      await c.executeMultiple(`
        CREATE TABLE IF NOT EXISTS wa_history_gaps (
          app TEXT NOT NULL,
          account_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          chat_id TEXT NOT NULL,
          from_me INTEGER NOT NULL DEFAULT 0,
          msg_ts INTEGER,
          created_at TEXT NOT NULL,
          resolved_at TEXT,
          PRIMARY KEY (app, account_id, message_id)
        );
        CREATE INDEX IF NOT EXISTS idx_wa_history_gaps_open ON wa_history_gaps(app, chat_id) WHERE resolved_at IS NULL;
        CREATE TABLE IF NOT EXISTS wa_history_fetch (
          app TEXT NOT NULL,
          chat_id TEXT NOT NULL,
          account_id TEXT NOT NULL,
          scope_id TEXT NOT NULL,
          due_at TEXT,
          claimed_until TEXT,
          last_at TEXT,
          auto_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT NOT NULL DEFAULT '',
          PRIMARY KEY (app, chat_id)
        );
        CREATE INDEX IF NOT EXISTS idx_wa_history_fetch_due ON wa_history_fetch(due_at) WHERE due_at IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_wa_history_fetch_line ON wa_history_fetch(app, account_id, last_at);
      `);
      await addColumn(c, 'ALTER TABLE groups_chats ADD COLUMN history_gap_at TEXT');
      await addColumn(c, 'ALTER TABLE inbox_threads ADD COLUMN history_gap_at TEXT');
    },
  },
];

export async function runMigrations(client: Client, migrations: Migration[] = MIGRATIONS): Promise<string[]> {
  // Primero se lee: con todo aplicado (cada arranque en frío) no hay ninguna escritura. Un CREATE TABLE IF NOT
  // EXISTS cuenta como escritura en Turso: con las escrituras bloqueadas tiraba cada consulta, también las lecturas.
  let done: Set<string>;
  try {
    done = new Set((await client.execute('SELECT id FROM schema_migrations')).rows.map((r) => String(r.id)));
  } catch (err) {
    if (!/no such table/i.test(String(err))) throw err;
    await client.execute(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id TEXT PRIMARY KEY,
         applied_at TEXT NOT NULL DEFAULT (datetime('now'))
       )`,
    );
    done = new Set();
  }
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await m.up(client);
    await client.execute({
      sql: 'INSERT OR IGNORE INTO schema_migrations (id) VALUES (?)',
      args: [m.id],
    });
    applied.push(m.id);
  }
  return applied;
}

// Las migraciones nuevas van una por archivo en lib/schema/migration-files/, con id AAAAMMDD_HHMM_nombre
// (scripts/gen-fragments.mjs): dos PRs no eligen el mismo número ni chocan en esta lista. Corren después de las
// numeradas, en orden de id.
for (const m of MIGRATION_FILES) {
  if (MIGRATIONS.some((x) => x.id === m.id)) throw new Error(`migración repetida: ${m.id}`);
  MIGRATIONS.push(m);
}
