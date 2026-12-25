'use client';
import type { AdminPayoutJob, AdminPayouts, PayoutState } from '@eze/client';
import { formatPrice, locale, t } from '@eze/client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { refreshCounts } from '@/lib/Shell';
import { Avatar, downloadCsv, Icon, PageHead, Pill, Stat, Tabs, toneOf } from '@/lib/ui';

const STATE_TEXT: Record<PayoutState, string> = {
  waiting: 'Waiting to be sent',
  failed: 'Refused by Stripe',
  not_charged: 'Card not charged yet',
  sent: 'Sent',
  refunded: 'Nothing to send (refunded)',
};

/** Totals per currency, "$120 · US$45". */
const sums = (rows: { currency: string; cents: number }[]) => {
  const by = new Map<string, number>();
  for (const r of rows) if (r.cents) by.set(r.currency, (by.get(r.currency) ?? 0) + r.cents);
  return by.size ? [...by].map(([c, n]) => formatPrice(n, c)).join(' · ') : formatPrice(0);
};

/**
 * What each technician is owed and what was sent. Payouts leave by themselves once the customer's card is charged and
 * the technician finished Stripe's setup; the only thing to do by hand here is try a refused one again.
 */
export default function Payouts() {
  const [data, setData] = useState<AdminPayouts | null>(null);
  const [tab, setTab] = useState<'technicians' | 'jobs'>('technicians');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.admin.payouts());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function retry(j: AdminPayoutJob) {
    setBusy(j.job_id);
    let problem: string | null = null;
    try {
      const r = await api.admin.retryPayout(j.job_id);
      if (r.status === 'failed') problem = t('Stripe refused it again. The reason is on the line.');
      refreshCounts();
    } catch (e) {
      problem = (e as Error).message;
    }
    await load();
    setError(problem);
    setBusy(null);
  }

  const techs = data?.technicians ?? [];
  const total = (k: 'waiting_cents' | 'failed_cents' | 'not_charged_cents' | 'sent_week_cents') => (data ? sums(techs.map((x) => ({ currency: x.currency, cents: x[k] }))) : '–');
  const dollars = (c: number) => (c / 100).toFixed(2);

  function exportCsv() {
    downloadCsv('eze-tech-payouts', [
      [t('Technician'), t('Job'), t('Finished'), t('Currency'), t('Amount'), t('Status'), t('Sent')],
      ...data!.jobs.map((j) => [j.technician_name, j.title, new Date(j.issued_at).toLocaleDateString('en-CA'), j.currency.toUpperCase(), dollars(j.amount_cents), t(STATE_TEXT[j.state]), j.transferred_at ? new Date(j.transferred_at).toLocaleDateString('en-CA') : '']),
    ]);
  }

  return (
    <main>
      <PageHead title={t('Payouts')} sub={t("Each technician's share of finished jobs, after refunds")}>
        <button className="ghost" disabled={!data?.jobs.length} onClick={exportCsv}><Icon name="upload" size={19} />{t('Export CSV')}</button>
      </PageHead>
      {data && !data.enabled && <div className="warn"><Icon name="warning" />{t('Stripe is not connected to the server yet. No card is charged and no payout can be sent until it is.')}</div>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="stats">
        <Stat label={t('Waiting')} value={total('waiting_cents')} note={t('Card charged, not sent yet')} />
        <Stat label={t('Refused')} value={total('failed_cents')} note={t('Needs you to try again')} />
        <Stat label={t('Sent this week')} value={total('sent_week_cents')} note={t('Last 7 days')} />
        <Stat label={t('Not charged yet')} value={total('not_charged_cents')} note={t('Finished, card not charged')} />
      </div>
      <Tabs value={tab} onChange={setTab} options={[{ value: 'technicians', text: t('By technician') }, { value: 'jobs', text: t('By job') }]} />
      <section className="card">
        <div className="scroll">
          {tab === 'technicians' ? (
            <table>
              <thead><tr><th>{t('Technician')}</th><th>{t('Payout account')}</th><th className="num">{t('Waiting')}</th><th className="num">{t('Refused')}</th><th className="num">{t('Sent so far')}</th><th>{t('Last sent')}</th></tr></thead>
              <tbody>
                {techs.map((x) => (
                  <tr key={x.technician_id + x.currency}>
                    <td className="wrap"><div className="person"><Avatar name={x.name} url={x.avatar_url} size={40} mint /><div><strong>{x.name ?? t('No name')}</strong><div className="muted small">{t('{n} jobs', { n: x.jobs })} · {x.currency.toUpperCase()}</div></div></div></td>
                    <td>{x.payouts_ready ? <Pill tone="green">{t('Ready')}</Pill> : <Pill tone="yellow">{x.setup_started ? t('Setup not finished') : t('Setup not started')}</Pill>}</td>
                    <td className="num"><strong>{formatPrice(x.waiting_cents, x.currency)}</strong></td>
                    <td className="num">{x.failed_cents ? <span className="error">{formatPrice(x.failed_cents, x.currency)}</span> : '—'}</td>
                    <td className="num">{formatPrice(x.sent_cents, x.currency)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{x.last_sent_at ? new Date(x.last_sent_at).toLocaleDateString(locale(), { dateStyle: 'medium' }) : '—'}</td>
                  </tr>
                ))}
                {data && techs.length === 0 && <tr><td colSpan={6} className="muted">{t('No finished jobs yet.')}</td></tr>}
              </tbody>
            </table>
          ) : (
            <table>
              <thead><tr><th>{t('Job')}</th><th>{t('Technician')}</th><th className="num">{t('Amount')}</th><th>{t('Status')}</th><th><span className="sr">{t('Try again')}</span></th></tr></thead>
              <tbody>
                {data?.jobs.map((j) => (
                  <tr key={j.job_id}>
                    <td><Link href={`/jobs/${j.job_id}`}>{j.title}</Link><div className="muted small">{new Date(j.issued_at).toLocaleDateString(locale(), { dateStyle: 'medium' })}</div></td>
                    <td>{j.technician_name ?? '—'}</td>
                    <td className="num"><strong>{formatPrice(j.amount_cents, j.currency)}</strong></td>
                    <td className="wrap"><Pill tone={toneOf(j.state)}>{t(STATE_TEXT[j.state])}</Pill>{j.transferred_at && <div className="muted small">{new Date(j.transferred_at).toLocaleDateString(locale(), { dateStyle: 'medium' })}</div>}{j.error && <div className="error small">{j.error}</div>}</td>
                    <td className="num">{j.state === 'failed' && <button className="slim" disabled={busy !== null} onClick={() => retry(j)}>{t('Try again')}</button>}</td>
                  </tr>
                ))}
                {data?.jobs.length === 0 && <tr><td colSpan={5} className="muted">{t('No finished jobs yet.')}</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <p className="muted small">{t("Payouts are sent on their own, as soon as the card is charged and the technician's payout account is ready. Bank details stay at Stripe.")}</p>
    </main>
  );
}
