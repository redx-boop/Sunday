import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  /** Only non-secret, non-credential facts belong here. */
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Writes an audit entry. Pass a transaction client when the audit record
   * must commit together with the change it describes.
   */
  async log(entry: AuditEntry, client?: PoolClient): Promise<void> {
    const sql = `
      INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata)
      VALUES ($1, $2, $3, $4, $5::jsonb)
    `;
    const params = [
      entry.actorId,
      entry.action,
      entry.targetType,
      entry.targetId,
      JSON.stringify(entry.metadata ?? {}),
    ];
    if (client) {
      await client.query(sql, params);
    } else {
      await this.db.query(sql, params);
    }
  }
}
