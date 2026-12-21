// Admin Audit Log helper for Tokra D1 Database
import type { D1DatabaseLike } from '../apiHandler';
import type { AuditLogEntry } from '../types';

export interface RecordAuditLogInput {
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: string | Record<string, unknown>;
}

function serializeAuditDetails(details?: string | Record<string, unknown>): string {
  if (!details) return '';
  if (typeof details === 'string') return details.trim().slice(0, 600);
  try {
    return JSON.stringify(details).slice(0, 600);
  } catch {
    return '';
  }
}

export async function recordAuditLog(
  db: D1DatabaseLike,
  input: RecordAuditLogInput
): Promise<void> {
  const id = `aud_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
  const detailsStr = serializeAuditDetails(input.details);
  try {
    await db
      .prepare(
        `INSERT INTO audit_log (id, actor_id, actor_role, action, entity_type, entity_id, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .bind(
        id,
        String(input.actorId || 'admin').slice(0, 80),
        String(input.actorRole || 'admin').slice(0, 32),
        String(input.action || 'update').slice(0, 80),
        String(input.entityType || 'system').slice(0, 64),
        String(input.entityId || '').slice(0, 120),
        detailsStr
      )
      .run();
  } catch {
    // Audit logging should never crash a primary transaction if table migration is mid-flight
  }
}

export async function listAuditLogs(
  db: D1DatabaseLike,
  opts: { limit?: number; entityType?: string } = {}
): Promise<AuditLogEntry[]> {
  const limit = Math.min(200, Math.max(1, Math.floor(opts.limit ?? 80)));
  const entityType = (opts.entityType || '').trim();

  const res = entityType
    ? await db
        .prepare(
          `SELECT id, actor_id, actor_role, action, entity_type, entity_id, details, created_at
           FROM audit_log
           WHERE entity_type = ?
           ORDER BY created_at DESC, id DESC
           LIMIT ?`
        )
        .bind(entityType, limit)
        .all()
    : await db
        .prepare(
          `SELECT id, actor_id, actor_role, action, entity_type, entity_id, details, created_at
           FROM audit_log
           ORDER BY created_at DESC, id DESC
           LIMIT ?`
        )
        .bind(limit)
        .all();

  return (res.results ?? []).map((row) => ({
    id: String(row.id ?? ''),
    actorId: String(row.actor_id ?? ''),
    actorRole: String(row.actor_role ?? ''),
    action: String(row.action ?? ''),
    entityType: String(row.entity_type ?? ''),
    entityId: String(row.entity_id ?? ''),
    details: String(row.details ?? ''),
    createdAt: String(row.created_at ?? ''),
  }));
}
