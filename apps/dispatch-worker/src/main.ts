import { createSql, dispatchConfigFromEnv } from '@eze/db';
import { LogNotifier } from './notifier.js';
import { DispatchWorker } from './worker.js';

// LISTEN needs a direct/session connection: use Supabase's direct URL (port 5432), not the transaction pooler (6543).
const sql = createSql(process.env.DISPATCH_DATABASE_URL ?? process.env.DATABASE_URL, { max: 4 });
const worker = new DispatchWorker(sql, dispatchConfigFromEnv(), new LogNotifier());
await worker.start();

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await worker.stop();
    process.exit(0);
  });
}
