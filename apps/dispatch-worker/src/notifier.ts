import type { DispatchOutcome, Sql } from '@eze/db';
import type { PushMessage, PushSender } from './push.js';
import { money, tr, type Lang } from './push-text.js';
import type { SmsSender } from './sms.js';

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
  /** A package step that isn't a job status change (eze_package_event channel). */
  packageEvent(event: PackageEvent): Promise<void>;
}

export interface PackageEvent {
  job_id: string;
  step: 'at_dropoff' | 'failed' | 'leave_at_door';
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
  async packageEvent(e: PackageEvent) {
    console.log(JSON.stringify({ evt: 'package_event', ...e }));
  }
}


interface JobInfo {
  id: string;
  kind: 'service' | 'package';
  outcome: 'delivered' | 'returned' | null;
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
    /** Texts to the other person of a package; null = off. */
    private readonly sms: SmsSender | null = null,
  ) {}

  private async job(jobId: string): Promise<JobInfo | undefined> {
    const [j] = await this.sql<JobInfo[]>`
      select j.id, j.kind, pd.outcome, j.title, j.customer_id, j.assigned_technician_id, j.cancelled_by, j.delivery_mode, j.match_mode, j.currency,
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents as payout_cents,
             nullif(split_part(coalesce(p.full_name, ''), ' ', 1), '') as tech_first_name,
             case when j.kind = 'package' then 'Livraison de colis' when j.title = s.name then coalesce(s.name_fr, j.title) else j.title end as title_fr
      from public.jobs j left join public.profiles p on p.id = j.assigned_technician_id
      left join public.services s on s.id = j.service_id
      left join public.package_deliveries pd on pd.job_id = j.id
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

  /** Status changes of a package, in delivery words, plus the texts to the person at the other end. */
  private async packageJobEvent(job: JobInfo, e: JobEvent) {
    const push = (userId: string | null, app: 'customer' | 'technician', text: (l: Lang, name: string) => [title: string, body: string]) =>
      userId
        ? this.deliver(userId, app, (l) => {
            const [title, body] = text(l, job.tech_first_name ?? tr(l, 'Your courier'));
            return { title, body, data: { type: 'package', jobId: job.id, status: e.to }, sound: 'default', priority: 'high' };
          }, `package_${app === 'customer' ? 'customer' : 'courier'}_${e.to}`)
        : Promise.resolve();
    const toCustomer = (text: (l: Lang, name: string) => [string, string]) => push(job.customer_id, 'customer', text);
    const toCourier = (text: (l: Lang) => [string, string]) => push(job.assigned_technician_id, 'technician', text);
    switch (e.to) {
      case 'accepted':
        await this.text(job.id, 'coming');
        return toCustomer((l, name) => [tr(l, '{name} will deliver your package', { name }), tr(l, 'Please have it sealed and ready.')]);
      case 'en_route':
        return toCustomer((l, name) => [tr(l, '{name} is going to the pickup', { name }), tr(l, 'Follow them live in the app.')]);
      case 'arrived':
        return toCustomer((l, name) => [tr(l, '{name} is at the pickup', { name }), tr(l, 'Please hand over the package.')]);
      case 'in_progress':
        await this.text(job.id, 'picked_up');
        return toCustomer((l, name) => [tr(l, 'Package picked up'), tr(l, '{name} is taking it to the drop-off.', { name })]);
      case 'completed':
        await toCourier((l) => [tr(l, job.outcome === 'returned' ? 'Return finished' : 'Delivery finished'), tr(l, 'You earned {amount}.', { amount: money(job.payout_cents, job.currency, l) })]);
        if (job.outcome === 'returned') return toCustomer((l) => [tr(l, 'Your package is back'), tr(l, 'It was returned to the pickup address. See the details in the app.')]);
        await this.text(job.id, 'delivered');
        return toCustomer((l, name) => [tr(l, 'Package delivered'), tr(l, 'See the proof of delivery in the app, and rate {name}.', { name })]);
      case 'searching':
        if (e.from !== 'accepted' && e.from !== 'en_route' && e.from !== 'arrived') return;
        return toCustomer((l) => [tr(l, "Your courier can't make it"), tr(l, "We're finding you another courier now.")]);
      case 'expired':
        return toCustomer((l) => [tr(l, 'No courier was available'), tr(l, 'Sorry, nobody nearby could take it. You were not charged.')]);
      case 'cancelled':
        if (job.cancelled_by && job.cancelled_by === job.assigned_technician_id) {
          return toCustomer((l) => [tr(l, "The courier couldn't take your package"), tr(l, 'Open the app to see why. You were not charged.')]);
        }
        if (job.cancelled_by === job.customer_id) return toCourier((l) => [tr(l, 'Delivery cancelled'), tr(l, 'The customer cancelled this delivery.')]);
        await toCourier((l) => [tr(l, 'Delivery cancelled'), tr(l, 'Eze-Tech closed this delivery.')]);
        return toCustomer((l) => [tr(l, 'Delivery cancelled'), tr(l, 'Eze-Tech closed this delivery.')]);
      default:
        return;
    }
  }

  async packageEvent(e: PackageEvent) {
    const job = await this.job(e.job_id);
    if (!job || job.kind !== 'package') return;
    const data = { type: 'package', jobId: job.id, status: e.step };
    if (e.step === 'leave_at_door') {
      if (!job.assigned_technician_id) return;
      return this.deliver(job.assigned_technician_id, 'technician', (l) => ({
        title: tr(l, 'Leave the package at the door'), body: tr(l, 'The customer changed the drop-off. Take a photo once it is there.'), data, sound: 'default', priority: 'high',
      }), 'package_leave');
    }
    if (e.step === 'failed') await this.text(job.id, 'failed');
    await this.deliver(job.customer_id, 'customer', (l) => {
      const name = job.tech_first_name ?? tr(l, 'Your courier');
      return e.step === 'at_dropoff'
        ? { title: tr(l, '{name} is at the drop-off', { name }), body: tr(l, 'The package is about to be handed over.'), data, sound: 'default', priority: 'high' }
        : { title: tr(l, "Your package couldn't be delivered"), body: tr(l, 'The courier is bringing it back to the pickup address.'), data, sound: 'default', priority: 'high' };
    }, `package_${e.step}`);
  }

  /**
   * Texts the person who isn't using the app: the receiver when the customer sends a package, or the person handing it
   * over when the customer is waiting for one. Each kind goes out once per package, even with several workers.
   */
  private async text(jobId: string, kind: 'coming' | 'picked_up' | 'delivered' | 'failed') {
    const base = process.env.PUBLIC_API_URL?.replace(/\/$/, '');
    if (!this.sms || !base) return;
    const [p] = await this.sql<{ direction: string; pickup_phone: string; dropoff_phone: string; token: string; has_pin: boolean; name: string | null; locale: string | null; own_phone: string | null }[]>`
      select d.direction, d.pickup_phone, d.dropoff_phone, d.tracking_token as token, d.pin is not null as has_pin, c.locale, c.phone as own_phone,
             nullif(split_part(coalesce(c.full_name, ''), ' ', 1), '') as name
      from public.package_deliveries d join public.jobs j on j.id = d.job_id join public.profiles c on c.id = j.customer_id
      where d.job_id = ${jobId}::uuid and d.contacts_erased_at is null`;
    if (!p) return;
    const sending = p.direction === 'sending';
    if (sending === (kind === 'coming')) return; // the sender only hears that a courier is coming, the receiver the rest
    const to = sending ? p.dropoff_phone : p.pickup_phone;
    if (p.own_phone && p.own_phone.replace(/\D/g, '').slice(-10) === to.replace(/\D/g, '').slice(-10)) return; // sending to themselves
    const claimed = await this.sql`insert into public.package_messages (job_id, kind) values (${jobId}::uuid, ${kind}) on conflict do nothing`;
    if (!claimed.count) return;
    // We don't know the other person's language: use the customer's. The page itself has a language switch.
    const l: Lang = p.locale === 'fr' ? 'fr' : 'en';
    const name = p.name ?? 'Eze-Tech';
    const url = `${base}/track/${p.token}?lang=${l}`;
    const body =
      kind === 'coming' ? tr(l, 'Eze-Tech: a courier is coming to pick up a package from you for {name}. Follow it here: {url}', { name, url })
      : kind === 'picked_up' && p.has_pin ? tr(l, 'Eze-Tech: a package from {name} is on its way to you. Your handoff code and live tracking: {url}', { name, url })
      : kind === 'picked_up' ? tr(l, 'Eze-Tech: a package from {name} is on its way to you. Live tracking: {url}', { name, url })
      : kind === 'delivered' ? tr(l, 'Eze-Tech: the package from {name} was delivered. Details: {url}', { name, url })
      : tr(l, "Eze-Tech: we couldn't deliver the package from {name}, so it is going back. Details: {url}", { name, url });
    let status = 'sent';
    try {
      await this.sms(to, body);
    } catch (err) {
      status = 'failed';
      console.error(JSON.stringify({ evt: 'sms_error', kind, message: (err as Error).message }));
    }
    await this.sql`update public.package_messages set status = ${status} where job_id = ${jobId}::uuid and kind = ${kind}`;
    console.log(JSON.stringify({ evt: 'sms', kind, status }));
  }

  /** Chat: push the other person a preview of the message. The text goes to their phone only, never to our logs. */
  async jobMessage(e: JobMessageEvent) {
    const [m] = await this.sql<{ body: string; customer_id: string; assigned_technician_id: string | null; title: string; kind: string; sender_name: string | null }[]>`
      select m.body, j.customer_id, j.assigned_technician_id, j.title, j.kind,
             nullif(split_part(coalesce(p.full_name, ''), ' ', 1), '') as sender_name
      from public.job_messages m join public.jobs j on j.id = m.job_id left join public.profiles p on p.id = m.sender_id
      where m.id = ${e.message_id} and m.job_id = ${e.job_id}::uuid`;
    if (!m) return;
    const fromCustomer = e.sender_id === m.customer_id;
    const to = fromCustomer ? m.assigned_technician_id : m.customer_id;
    if (!to) return;
    const preview = m.body.length > 140 ? `${m.body.slice(0, 139)}…` : m.body;
    await this.deliver(to, fromCustomer ? 'technician' : 'customer', (lang) => ({
      title: fromCustomer ? `${m.sender_name ?? tr(lang, 'Your customer')} · ${m.title}` : `${m.sender_name ?? (m.kind === 'package' ? tr(lang, 'Your courier') : tr(lang, 'Your technician'))} (Eze-Tech)`,
      body: preview,
      data: { type: 'chat', jobId: e.job_id },
      sound: 'default',
      priority: 'high',
    }), 'chat');
  }

  async jobEvent(e: JobEvent) {
    const job = await this.job(e.job_id);
    if (!job) return;
    if (job.kind === 'package' && e.to !== 'offered') return this.packageJobEvent(job, e);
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
