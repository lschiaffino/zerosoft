import type { Migration } from '../migrations';

/**
 * CRM: exports por mail (lib/crm-export-jobs.ts). "Exportar la vista" baja
 * hasta 10.000 filas en el momento; una vista más grande se arma en segundo
 * plano y llega un mail con el link. Una fila por pedido: quién lo pidió
 * (person_id) en qué workspace (workspace_id = id del owner, team_id = la
 * ficha del workspace para fijarlo), la query del export, el idioma y la zona
 * horaria de quien lo pidió, y el archivo guardado (cifrado) hasta expires_at.
 *
 * Idempotente y tolera correr en paralelo: IF NOT EXISTS.
 */
export default {
  id: '20261216_0046_crm_export_jobs',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_export_jobs (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      team_id TEXT,
      person_id TEXT NOT NULL,
      entity TEXT NOT NULL,
      format TEXT NOT NULL,
      query TEXT NOT NULL,
      locale TEXT NOT NULL DEFAULT 'en',
      time_zone TEXT NOT NULL DEFAULT 'UTC',
      status TEXT NOT NULL DEFAULT 'queued',
      total INTEGER,
      row_count INTEGER,
      file_ref TEXT,
      filename TEXT,
      mime TEXT,
      size INTEGER,
      error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at TEXT,
      expires_at TEXT
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_export_jobs_person ON crm_export_jobs(workspace_id, person_id, created_at)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_export_jobs_status ON crm_export_jobs(status, locked_until)');
  },
} satisfies Migration;
