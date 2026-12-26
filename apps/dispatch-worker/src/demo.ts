import { asActor, type Sql } from '@eze/db';

/** How long the demo technician stays on each step, in seconds, so a reviewer can see every screen. */
export const DEMO_STEPS = { answer: 8, accepted: 20, en_route: 20, arrived: 15, in_progress: 20 };

/**
 * Plays the technician for the App Store and Google Play reviewers, who test alone. Only touches jobs where BOTH people
 * are demo accounts (profiles.is_demo, set by hand); the database never matches those with real people.
 * The demo technician stands ~2 km from the reviewer's address, accepts, says hello, and moves the job along until
 * the reviewer confirms it is done. Whoever signs in as the demo technician can tap faster than this and win.
 */
export async function playDemo(sql: Sql, s = DEMO_STEPS): Promise<void> {
  const [any] = await sql`select 1 from public.profiles where is_demo and role = 'technician' limit 1`;
  if (!any) return;

  await sql`
    update public.technicians t set is_online = true, last_location_at = now(),
      last_location = extensions.st_project(j.location, 2000, radians(60))
    from public.profiles p, public.profiles c, public.jobs j
    where p.id = t.id and p.is_demo and t.status = 'approved'
      and j.customer_id = c.id and c.is_demo and j.status = 'searching' and j.location is not null`;

  const offers = await sql<{ id: string; technician_id: string; job_id: string }[]>`
    select o.id, o.technician_id, o.job_id from public.job_offers o
    join public.jobs j on j.id = o.job_id
    join public.profiles c on c.id = j.customer_id and c.is_demo
    join public.profiles p on p.id = o.technician_id and p.is_demo
    where o.status = 'ringing' and o.expires_at > now() and o.created_at <= now() - make_interval(secs => ${s.answer})`;
  for (const o of offers) {
    const [r] = await sql<{ ok: boolean }[]>`select public.accept_job_offer(${o.id}::uuid, ${o.technician_id}::uuid) as ok`;
    if (r?.ok) {
      await sql`insert into public.job_messages (job_id, sender_id, body)
                values (${o.job_id}::uuid, ${o.technician_id}::uuid, 'Hi! I read your request and I am getting ready. Anything I should know before I start?')`;
    }
  }

  const jobs = await sql<{ id: string; technician_id: string; status: keyof typeof DEMO_STEPS; delivery_mode: string; age: number }[]>`
    select j.id, j.assigned_technician_id as technician_id, j.status, j.delivery_mode,
           extract(epoch from now() - (select max(h.created_at) from public.job_status_history h where h.job_id = j.id))::float8 as age
    from public.jobs j
    join public.profiles c on c.id = j.customer_id and c.is_demo
    join public.profiles p on p.id = j.assigned_technician_id and p.is_demo
    where j.status in ('accepted', 'en_route', 'arrived', 'in_progress')`;
  for (const j of jobs) {
    if (j.age < s[j.status]) continue;
    const next = { accepted: j.delivery_mode === 'remote' ? 'in_progress' : 'en_route', en_route: 'arrived', arrived: 'in_progress', in_progress: 'pending_completion' }[
      j.status as 'accepted' | 'en_route' | 'arrived' | 'in_progress'
    ];
    await asActor(sql, j.technician_id, (tx) => tx`
      update public.jobs set status = ${next}::public.job_status,
        completion_outcome = ${next === 'pending_completion' ? 'repaired' : null}, completion_notes = ${next === 'pending_completion' ? 'Fixed and tested with the customer.' : null}
      where id = ${j.id}::uuid and status = ${j.status}::public.job_status`);
  }
}
