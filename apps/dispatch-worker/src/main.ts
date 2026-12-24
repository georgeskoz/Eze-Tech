import { createSql, dispatchConfigFromEnv } from '@eze/db';
import { LogNotifier, PushNotifier } from './notifier.js';
import { expoPushSender } from './push.js';
import { twilioSmsFromEnv } from './sms.js';
import { DispatchWorker } from './worker.js';

// LISTEN needs a direct/session connection: use Supabase's direct URL (port 5432), not the transaction pooler (6543).
const sql = createSql(process.env.DISPATCH_DATABASE_URL ?? process.env.DATABASE_URL, { max: 4 });
// PUSH_ENABLED=false keeps pushes in the log only (local development).
const notifier = process.env.PUSH_ENABLED === 'false' ? new LogNotifier() : new PushNotifier(sql, expoPushSender(process.env.EXPO_ACCESS_TOKEN), twilioSmsFromEnv());
const worker = new DispatchWorker(sql, dispatchConfigFromEnv(), notifier);
await worker.start();

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await worker.stop();
    process.exit(0);
  });
}
