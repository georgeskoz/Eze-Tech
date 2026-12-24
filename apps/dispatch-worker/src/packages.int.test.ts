/**
 * Package pushes and the texts to the person at the other end, against a real Postgres (TEST_DATABASE_URL).
 * Fake Expo and fake Twilio senders: nothing leaves the machine.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSql, type Sql } from '@eze/db';
import { PushNotifier } from './notifier.js';
import type { PushMessage } from './push.js';
import { twilioSmsFromEnv } from './sms.js';

const url = process.env.TEST_DATABASE_URL;
const cust = '00000000-0000-4000-8000-00000000f0c1';
const tech = '00000000-0000-4000-8000-00000000f0a1';
const job = '00000000-0000-4000-8000-00000000f0b1';
const TOKEN = 'k'.repeat(40);

describe.skipIf(!url)('package pushes and texts', () => {
  let sql: Sql;
  let notifier: PushNotifier;
  let smsFails = false;
  const pushes: PushMessage[] = [];
  const texts: { to: string; body: string }[] = [];

  beforeAll(async () => {
    process.env.PUBLIC_API_URL = 'https://api.eze.test/';
    sql = createSql(url!, { max: 2, onnotice: () => {} });
    await sql`insert into auth.users (id, raw_user_meta_data) values
      (${cust}, '{"full_name":"Paula Sender"}'), (${tech}, '{"role":"technician","full_name":"Cory Courier"}')`;
    await sql`insert into device_tokens (user_id, platform, token, app) values
      (${cust}, 'ios', 'ExponentPushToken[pkg-customer]', 'customer'), (${tech}, 'android', 'ExponentPushToken[pkg-courier]', 'technician')`;
    notifier = new PushNotifier(
      sql,
      async (m) => (pushes.push(...m), m.map(() => ({ status: 'ok' as const }))),
      async (to, body) => {
        if (smsFails) throw new Error('twilio 400 code 21211');
        texts.push({ to, body });
      },
    );
  });
  beforeEach(async () => {
    pushes.length = texts.length = 0;
    smsFails = false;
    await sql`delete from jobs where id = ${job}`;
    await sql`update profiles set locale = 'en', phone = '+15145550001' where id = ${cust}`;
  });
  afterAll(async () => {
    delete process.env.PUBLIC_API_URL;
    await sql?.end();
  });

  async function order(direction: 'sending' | 'receiving', pin: string | null = '4821', dropoffPhone = '+15145550002') {
    await sql`insert into jobs (id, kind, customer_id, assigned_technician_id, title, location, status, match_mode, price_cents, tip_cents, currency)
      values (${job}, 'package', ${cust}, ${tech}, 'Package delivery', 'SRID=4326;POINT(-73.56 45.50)'::geography, 'draft', 'auto', 1000, 300, 'cad')`;
    await sql`insert into package_deliveries (job_id, direction, pickup_name, pickup_phone, pickup_address, pickup_location, dropoff_name, dropoff_phone, dropoff_address,
        dropoff_location, dropoff_method, size, weight_kg, category, contents, declared_value_cents, sealed_confirmed_at, terms_version, terms_accepted_at, speed, distance_km,
        deliver_by, price_lines, delivery_cents, return_fee_cents, pin, tracking_token)
      values (${job}, ${direction}, 'Paul', '+15145550003', '1 rue A', 'SRID=4326;POINT(-73.56 45.50)'::geography, 'Rita', ${dropoffPhone}, '2 rue B',
        'SRID=4326;POINT(-73.60 45.52)'::geography, ${pin ? 'door' : 'leave'}, 'small', 1, 'gift', 'A book', 2000, now(), 'v', now(), 'standard', 4, now() + interval '3 hours',
        '[]'::jsonb, 1000, 500, ${pin}, ${TOKEN})`;
  }
  const event = (from: string, to: string) => notifier.jobEvent({ job_id: job, from, to } as Parameters<PushNotifier['jobEvent']>[0]);

  it('texts the receiver a link with their code once, however often the step repeats', async () => {
    await order('sending');
    await event('offered', 'accepted');
    expect(texts).toEqual([]); // the receiver hears nothing until the package is on board
    expect(pushes[0]).toMatchObject({ to: 'ExponentPushToken[pkg-customer]', title: 'Cory will deliver your package', data: { type: 'package', jobId: job } });
    await event('arrived', 'in_progress');
    await event('arrived', 'in_progress');
    expect(texts).toEqual([{ to: '+15145550002', body: `Eze-Tech: a package from Paula is on its way to you. Your handoff code and live tracking: https://api.eze.test/track/${TOKEN}?lang=en` }]);
    expect(JSON.stringify([texts, pushes])).not.toContain('4821'); // the code is only on the page
    expect(await sql`select kind, status from package_messages where job_id = ${job}`).toEqual([{ kind: 'picked_up', status: 'sent' }]);
  });

  it('texts the person handing it over when the customer is the one receiving', async () => {
    await order('receiving');
    await event('offered', 'accepted');
    await event('arrived', 'in_progress');
    expect(texts.map((x) => x.to)).toEqual(['+15145550003']);
    expect(texts[0]!.body).toContain('a courier is coming to pick up a package from you for Paula');
  });

  it('speaks French, and never texts the customer their own link', async () => {
    await order('sending', null, '514-555-0001');
    await sql`update profiles set locale = 'fr' where id = ${cust}`;
    await event('arrived', 'in_progress');
    expect(texts).toEqual([]);
    expect(pushes.at(-1)!.title).toBe('Colis ramassé');
  });

  it('covers a failed delivery, the change to leave it at the door, and the pay with the tip', async () => {
    await order('sending');
    await notifier.packageEvent({ job_id: job, step: 'at_dropoff' });
    await notifier.packageEvent({ job_id: job, step: 'leave_at_door' });
    await notifier.packageEvent({ job_id: job, step: 'failed' });
    expect(pushes.map((p) => [p.to.includes('courier') ? 'courier' : 'customer', p.title])).toEqual([
      ['customer', 'Cory is at the drop-off'], ['courier', 'Leave the package at the door'], ['customer', "Your package couldn't be delivered"],
    ]);
    expect(texts.at(-1)!.body).toContain('it is going back');
    pushes.length = 0;
    await sql`update package_deliveries set finished_at = now(), outcome = 'delivered' where job_id = ${job}`;
    await event('in_progress', 'completed');
    expect(pushes.find((p) => p.to.includes('courier'))!.body).toBe('You earned $10.00.'); // 70% of $10 plus the $3 tip
  });

  it('still pushes when a text fails, and writes the failure down', async () => {
    await order('sending');
    smsFails = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await event('arrived', 'in_progress');
    expect(pushes.at(-1)!.title).toBe('Package picked up');
    expect(await sql`select status from package_messages where job_id = ${job}`).toEqual([{ status: 'failed' }]);
    expect(JSON.stringify(log.mock.calls)).not.toContain('5145550002');
    log.mockRestore();
  });
});

describe('Twilio sender', () => {
  const env = { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_API_KEY_SID: 'SK1', TWILIO_API_KEY_SECRET: 's', TWILIO_MESSAGING_SERVICE_SID: 'MG1' } as unknown as NodeJS.ProcessEnv;
  it('is off until every setting is there', () => {
    expect(twilioSmsFromEnv({ ...env, TWILIO_API_KEY_SECRET: '' })).toBeNull();
  });
  it('posts to the messaging service, and keeps the phone number out of errors', async () => {
    const calls: [string, RequestInit][] = [];
    let status = 201;
    const send = twilioSmsFromEnv(env, (async (u: string, init: RequestInit) => {
      calls.push([u, init]);
      return new Response(JSON.stringify({ code: 21211, message: "The 'To' number +15145550002 is not valid" }), { status });
    }) as unknown as typeof fetch)!;
    await send('+15145550002', 'Hi');
    expect(calls[0]![0]).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
    expect(String(calls[0]![1].body)).toBe('To=%2B15145550002&MessagingServiceSid=MG1&Body=Hi');
    status = 400;
    await expect(send('+15145550002', 'Hi')).rejects.toThrow('twilio 400 code 21211');
  });
});
