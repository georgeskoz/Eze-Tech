import type { DispatchOutcome, Sql } from '@eze/db';
import type { PushMessage, PushSender } from './push.js';

export interface JobEvent {
  job_id: string;
  from: string | null;
  to: string;
}

/** Where ringing pushes and job updates go. */
export interface Notifier {
  /** The worker rang a tech (auto-match). The push itself goes out from the 'offered' job event. */
  technicianRung(jobId: string, outcome: Extract<DispatchOutcome, { kind: 'rang' }>): Promise<void>;
  /** Every job status change (eze_job_event channel), whoever caused it: worker, API or database timers. */
  jobEvent(event: JobEvent): Promise<void>;
  /** A chat message on a job (eze_job_message channel): tell the other person. */
  jobMessage(event: JobMessageEvent): Promise<void>;
}

export interface JobMessageEvent {
  job_id: string;
  message_id: number;
  sender_id: string;
}

export class LogNotifier implements Notifier {
  async technicianRung(jobId: string, o: Extract<DispatchOutcome, { kind: 'rang' }>) {
    console.log(JSON.stringify({ evt: 'ring', jobId, offerId: o.offer.id, technicianId: o.offer.technician_id, expiresAt: o.offer.expires_at }));
  }
  async jobEvent(e: JobEvent) {
    console.log(JSON.stringify({ evt: 'job_event', ...e }));
  }
  async jobMessage(e: JobMessageEvent) {
    console.log(JSON.stringify({ evt: 'job_message', job_id: e.job_id, message_id: e.message_id }));
  }
}

function money(cents: number | null, currency: string) {
  if (cents == null) return '';
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: currency.toUpperCase(), currencyDisplay: 'narrowSymbol' }).format(cents / 100);
}

interface JobInfo {
  id: string;
  title: string;
  customer_id: string;
  assigned_technician_id: string | null;
  cancelled_by: string | null;
  delivery_mode: 'onsite' | 'remote';
  currency: string;
  payout_cents: number | null;
  tech_first_name: string | null;
}

/**
 * Sends real pushes through Expo. Job offers use the 'ring' Android channel (loud; full-screen where the tech allowed
 * it) and iOS time-sensitive delivery, and expire after 30 seconds. Logs carry ids and counts only, never names or text.
 */
export class PushNotifier implements Notifier {
  constructor(
    private readonly sql: Sql,
    private readonly send: PushSender,
  ) {}

  private async job(jobId: string): Promise<JobInfo | undefined> {
    const [j] = await this.sql<JobInfo[]>`
      select j.id, j.title, j.customer_id, j.assigned_technician_id, j.cancelled_by, j.delivery_mode, j.currency,
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int as payout_cents,
             nullif(split_part(coalesce(p.full_name, ''), ' ', 1), '') as tech_first_name
      from public.jobs j left join public.profiles p on p.id = j.assigned_technician_id
      where j.id = ${jobId}::uuid`;
    return j;
  }

  private async deliver(userId: string, app: 'customer' | 'technician', msg: Omit<PushMessage, 'to'>, kind: string) {
    const rows = await this.sql<{ token: string }[]>`
      select token from public.device_tokens where user_id = ${userId}::uuid and app = ${app}`;
    const tokens = rows.map((r) => r.token);
    if (tokens.length === 0) return;
    try {
      const tickets = await this.send(tokens.map((to) => ({ ...msg, to })));
      const dead = tokens.filter((_, i) => tickets[i]?.details?.error === 'DeviceNotRegistered');
      if (dead.length) await this.sql`delete from public.device_tokens where token = any(${dead})`;
      const failed = tickets.filter((t) => t.status === 'error').length;
      console.log(JSON.stringify({ evt: 'push', kind, sent: tokens.length - failed, failed }));
    } catch (err) {
      console.error(JSON.stringify({ evt: 'push_error', kind, message: (err as Error).message }));
    }
  }

  async technicianRung(jobId: string, o: Extract<DispatchOutcome, { kind: 'rang' }>) {
    console.log(JSON.stringify({ evt: 'ring', jobId, offerId: o.offer.id }));
  }

  private async ring(job: JobInfo) {
    const [o] = await this.sql<{ id: string; technician_id: string; eta_minutes: number | null; expires_at: Date }[]>`
      select id, technician_id, eta_minutes, expires_at from public.job_offers
      where job_id = ${job.id}::uuid and status = 'ringing' and expires_at > now()`;
    if (!o) return;
    const where = job.delivery_mode === 'remote' ? 'Remote support' : o.eta_minutes != null ? `${o.eta_minutes} min away` : 'Nearby';
    await this.deliver(o.technician_id, 'technician', {
      title: `New job: ${job.title}`,
      body: `You earn ${money(job.payout_cents, job.currency)} · ${where} · 30 seconds to accept`,
      data: { type: 'offer', offerId: o.id, jobId: job.id, expiresAt: o.expires_at },
      sound: 'default',
      channelId: 'ring',
      priority: 'high',
      interruptionLevel: 'time-sensitive',
      ttl: Math.max(1, Math.round((new Date(o.expires_at).getTime() - Date.now()) / 1000)),
      categoryId: 'job_offer',
    }, 'ring');
  }

  /** Chat: push the other person a preview of the message. The text goes to their phone only, never to our logs. */
  async jobMessage(e: JobMessageEvent) {
    const [m] = await this.sql<{ body: string; customer_id: string; assigned_technician_id: string | null; title: string; sender_name: string | null }[]>`
      select m.body, j.customer_id, j.assigned_technician_id, j.title,
             nullif(split_part(coalesce(p.full_name, ''), ' ', 1), '') as sender_name
      from public.job_messages m join public.jobs j on j.id = m.job_id left join public.profiles p on p.id = m.sender_id
      where m.id = ${e.message_id} and m.job_id = ${e.job_id}::uuid`;
    if (!m) return;
    const fromCustomer = e.sender_id === m.customer_id;
    const to = fromCustomer ? m.assigned_technician_id : m.customer_id;
    if (!to) return;
    const preview = m.body.length > 140 ? `${m.body.slice(0, 139)}…` : m.body;
    await this.deliver(to, fromCustomer ? 'technician' : 'customer', {
      title: fromCustomer ? `${m.sender_name ?? 'Your customer'} · ${m.title}` : `${m.sender_name ?? 'Your technician'} (Eze-Tech)`,
      body: preview,
      data: { type: 'chat', jobId: e.job_id },
      sound: 'default',
      priority: 'high',
    }, 'chat');
  }

  async jobEvent(e: JobEvent) {
    const job = await this.job(e.job_id);
    if (!job) return;
    const name = job.tech_first_name ?? 'Your technician';
    const data = { type: 'job', jobId: job.id, status: e.to };
    const toCustomer = (title: string, body: string) =>
      this.deliver(job.customer_id, 'customer', { title, body, data, sound: 'default', priority: 'high' }, `customer_${e.to}`);
    const toTech = (title: string, body: string) =>
      job.assigned_technician_id
        ? this.deliver(job.assigned_technician_id, 'technician', { title, body, data, sound: 'default', priority: 'high' }, `tech_${e.to}`)
        : Promise.resolve();

    switch (e.to) {
      case 'offered':
        return this.ring(job);
      case 'accepted':
        return toCustomer(`${name} accepted your request`, job.delivery_mode === 'remote' ? `${name} will connect with you shortly.` : `${name} will head your way soon.`);
      case 'en_route':
        return toCustomer(`${name} is on the way`, 'Open the app to see how far away they are.');
      case 'arrived':
        return toCustomer(`${name} has arrived`, job.title);
      case 'pending_completion':
        return toCustomer('Is everything working?', `${name} marked "${job.title}" as done. Please confirm in the app.`);
      case 'in_progress':
        if (e.from === 'pending_completion') return toTech('The customer says it is not finished yet', job.title);
        return;
      case 'completed':
        await toTech('Job confirmed', `${job.title}: you earned ${money(job.payout_cents, job.currency)}.`);
        return toCustomer('Thanks! Your invoice is ready', `You can share or print it from the app. Please rate ${name}.`);
      case 'expired':
        return toCustomer('No technician was available', 'Sorry, nobody nearby could take it. Please try again in a few minutes.');
      case 'cancelled':
        if (job.cancelled_by && job.cancelled_by === job.assigned_technician_id) {
          return toCustomer('Your technician had to cancel', 'Please request help again and we will find someone else.');
        }
        if (job.cancelled_by === job.customer_id) return toTech('Job cancelled', `The customer cancelled "${job.title}".`);
        await toTech('Job cancelled', job.title);
        return toCustomer('Your request was cancelled', job.title);
      default:
        return;
    }
  }
}
