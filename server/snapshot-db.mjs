import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const schema = ['0000_workspace.sql', '0001_job_discovery.sql']
  .map(file => readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'))
  .join('\n');

export class SnapshotConflict extends Error {}

export async function importOwnerSnapshot(store, ownerId, { workspace, discovery }) {
  if (!ownerId || !Number.isSafeInteger(workspace?.revision) || workspace.revision < 1 ||
      typeof workspace.record !== 'string' || !JSON.parse(workspace.record)?.profile) {
    throw new Error('O arquivo de migração não contém um espaço do Radar válido.');
  }
  if (await store.read()) throw new Error('O destino já contém dados do Radar.');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(schema);
    db.prepare('INSERT INTO workspaces (user_id, revision, record) VALUES (?, ?, ?)')
      .run(ownerId, workspace.revision, workspace.record);
    if (discovery) {
      if (!Number.isSafeInteger(discovery.checked_at) ||
          !(Array.isArray(JSON.parse(discovery.jobs)) || Array.isArray(JSON.parse(discovery.jobs)?.jobs)) || !Array.isArray(JSON.parse(discovery.seen))) {
        throw new Error('O arquivo de migração contém um histórico de busca inválido.');
      }
      db.prepare('INSERT INTO job_discovery (user_id, criteria, checked_at, jobs, seen) VALUES (?, ?, ?, ?, ?)')
        .run(ownerId, discovery.criteria, discovery.checked_at, discovery.jobs, discovery.seen);
    }
    await store.write(db.serialize(), null);
  } finally {
    db.close();
  }
}

export function createSnapshotDatabase(store, initialSchema = schema) {
  async function query(mode, sql, parameters) {
    for (let attempt = 0; attempt < (mode === 'run' ? 5 : 1); attempt++) {
      const snapshot = await store.read();
      const db = new DatabaseSync(':memory:');
      try {
        if (snapshot) db.deserialize(snapshot.bytes);
        else db.exec(initialSchema);

        const statement = db.prepare(sql);
        if (mode === 'first') return statement.get(...parameters);
        if (mode === 'all') return { results: statement.all(...parameters) };

        const meta = statement.run(...parameters);
        if (!meta.changes) return { meta };
        await store.write(db.serialize(), snapshot?.etag ?? null);
        return { meta };
      } catch (error) {
        if (!(error instanceof SnapshotConflict)) throw error;
      } finally {
        db.close();
      }
    }
    throw new SnapshotConflict('O banco mudou durante a gravação. Tente novamente.');
  }

  function statement(sql, parameters) {
    return {
      first: () => query('first', sql, parameters),
      all: () => query('all', sql, parameters),
      run: () => query('run', sql, parameters)
    };
  }

  return {
    prepare(sql) {
      return {
        ...statement(sql, []),
        bind: (...parameters) => statement(sql, parameters)
      };
    }
  };
}
