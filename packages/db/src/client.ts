import postgres from 'postgres';

export type Sql = postgres.Sql;

/** Server-side connection (service role). Bypasses RLS: only the API and the dispatch worker use it. */
export function createSql(url = process.env.DATABASE_URL, opts: postgres.Options<{}> = {}): Sql {
  if (!url) throw new Error('DATABASE_URL is not set');
  return postgres(url, {
    max: 10,
    idle_timeout: 30,
    // Supabase's transaction pooler (port 6543) does not support prepared statements.
    prepare: !url.includes(':6543'),
    connection: { search_path: 'public, extensions' },
    ...opts,
  });
}

/** Run fn with eze.actor_id set so status-history rows record who did it. */
export async function asActor<T>(sql: Sql, actorId: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return (await sql.begin(async (tx) => {
    if (actorId) await tx`select set_config('eze.actor_id', ${actorId}, true)`;
    return fn(tx);
  })) as T;
}
