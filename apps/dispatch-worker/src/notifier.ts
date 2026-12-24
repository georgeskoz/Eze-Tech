import type { DispatchOutcome, Sql } from '@eze/db';
import type { PushMessage, PushSender } from './push.js';
import { money, tr, type Lang } from './push-text.js';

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


interface JobInfo {
  id: string;
  title: string;
  customer_id: string;
  assigned_technician_id: string | null;
  cancelled_by: string | null;
  delivery_mode: 'onsite' | 'remote';
  match_mode: 'auto' | 'customer_pick';
  currency: string;
  payout_cents: number | null;
  tech_first_name: string | null;
  /** The job title in French when it is a catalog service with a French name. */
  title_fr: string;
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
      select j.id, j.title, j.customer_id, j.assigned_technician_id, j.cancelled_by, j.delivery_mode, j.match_mode, j.currency,
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int as payout_cents,
             nullif(split_part(coalesce(p.full_name, ''), ' ', 1), '') as tech_first_name,
             case when j.title = s.name then coalesce(s.name_fr, j.title) else j.title end as title_fr
      from public.jobs j left join public.profiles p on p.id = j.assigned_technician_id
      left join public.services s on s.id = j.service_id
      where j.id = ${jobId}::uuid`;
    return j;
  }

  /** Sends to every phone of this person for this app, in the language of their account. */
  private async deliver(userId: string, app: 'customer' | 'technician', build: (lang: Lang) => Omit<PushMessage, 'to'>, kind: string) {
    const rows = await this.sql<{ token: string; locale: string | null }[]>`
      select d.token, p.locale from public.device_tokens d left join public.profiles p on p.id = d.user_id
      where d.user_id = ${userId}::uuid and d.app = ${app}`;
    const tokens = rows.map((r) => r.token);
    if (tokens.length === 0) return;
    const msg = build(rows[0]!.locale === 'fr' ? 'fr' : 'en');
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
    await this.deliver(o.technician_id, 'technician', (lang) => ({
      title: tr(lang, 'New job: {title}', { title: lang === 'fr' ? job.title_fr : job.title }),
      body: tr(lang, 'You earn {amount} · {where} · 30 seconds to accept', {
        amount: money(job.payout_cents, job.currency, lang),
        where: job.delivery_mode === 'remote' ? tr(lang, 'Remote support') : o.eta_minutes != null ? tr(lang, '{n} min away', { n: o.eta_minutes }) : tr(lang, 'Nearby'),
      }),
      data: { type: 'offer', offerId: o.id, jobId: job.id, expiresAt: o.expires_at },
      sound: 'default',
      channelId: 'ring',
      priority: 'high',
      interruptionLevel: 'time-sensitive',
      ttl: Math.max(1, Math.round((new Date(o.expires_at).getTime() - Date.now()) / 1000)),
      categoryId: 'job_offer',
    }), 'ring');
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
    await this.deliver(to, fromCustomer ? 'technician' : 'customer', (lang) => ({
      title: fromCustomer ? `${m.sender_name ?? tr(lang, 'Your customer')} · ${m.title}` : `${m.sender_name ?? tr(lang, 'Your technician')} (Eze-Tech)`,
      body: preview,
      data: { type: 'chat', jobId: e.job_id },
      sound: 'default',
      priority: 'high',
    }), 'chat');
  }

  async jobEvent(e: JobEvent) {
    const job = await this.job(e.job_id);
    if (!job) return;
    const data = { type: 'job', jobId: job.id, status: e.to };
    type Text = (lang: Lang, name: string, title: string) => [title: string, body: string];
    const send = (userId: string | null, app: 'customer' | 'technician', text: Text) =>
      userId
        ? this.deliver(userId, app, (lang) => {
            const [title, body] = text(lang, job.tech_first_name ?? tr(lang, 'Your technician'), lang === 'fr' ? job.title_fr : job.title);
            return { title, body, data, sound: 'default', priority: 'high' };
          }, `${app === 'customer' ? 'customer' : 'tech'}_${e.to}`)
        : Promise.resolve();
    const toCustomer = (text: Text) => send(job.customer_id, 'customer', text);
    const toTech = (text: Text) => send(job.assigned_technician_id, 'technician', text);

    switch (e.to) {
      case 'offered':
        return this.ring(job);
      case 'accepted':
        return toCustomer((l, name) => [
          tr(l, '{name} accepted your request', { name }),
          tr(l, job.delivery_mode === 'remote' ? '{name} will connect with you shortly.' : '{name} will head your way soon.', { name }),
        ]);
      case 'en_route':
        return toCustomer((l, name) => [tr(l, '{name} is on the way', { name }), tr(l, 'Open the app to see how far away they are.')]);
      case 'arrived':
        return toCustomer((l, name, title) => [tr(l, '{name} has arrived', { name }), title]);
      case 'pending_completion':
        return toCustomer((l, name, title) => [tr(l, 'Is everything working?'), tr(l, '{name} marked "{title}" as done. Please confirm in the app.', { name, title })]);
      case 'in_progress':
        if (e.from === 'pending_completion') return toTech((l, _n, title) => [tr(l, 'The customer says it is not finished yet'), title]);
        return;
      case 'completed':
        await toTech((l, _n, title) => [tr(l, 'Job confirmed'), tr(l, '{title}: you earned {amount}.', { title, amount: money(job.payout_cents, job.currency, l) })]);
        return toCustomer((l, name) => [tr(l, 'Thanks! Your invoice is ready'), tr(l, 'You can share or print it from the app. Please rate {name}.', { name })]);
      case 'searching':
        // A technician handed the job back; the same card hold stays and the next technician gets it.
        if (e.from !== 'accepted' && e.from !== 'en_route' && e.from !== 'arrived') return;
        return toCustomer((l) => [
          tr(l, "Your technician can't take this job"),
          tr(l, job.match_mode === 'auto' ? "We're finding you another technician now." : 'Open the app to choose another technician.'),
        ]);
      case 'expired':
        return toCustomer((l) => [tr(l, 'No technician was available'), tr(l, 'Sorry, nobody nearby could take it. Please try again in a few minutes.')]);
      case 'cancelled':
        if (job.cancelled_by && job.cancelled_by === job.assigned_technician_id) {
          return toCustomer((l) => [tr(l, 'Your technician had to cancel'), tr(l, 'Please request help again and we will find someone else.')]);
        }
        if (job.cancelled_by === job.customer_id) return toTech((l, _n, title) => [tr(l, 'Job cancelled'), tr(l, 'The customer cancelled "{title}".', { title })]);
        await toTech((l, _n, title) => [tr(l, 'Job cancelled'), title]);
        return toCustomer((l, _n, title) => [tr(l, 'Your request was cancelled'), title]);
      default:
        return;
    }
  }
}
