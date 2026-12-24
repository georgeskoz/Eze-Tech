'use client';
import type { RepeatMatch, RepeatPerson } from '@eze/client';
import { REPEAT_SIGNALS, locale, t } from '@eze/client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { techStatus } from '@/lib/lang';
import { refreshCounts } from '@/lib/Shell';
import { Avatar, PageHead, Pill, Tabs } from '@/lib/ui';

/**
 * Possible repeat accounts: a new (or other) account that shares an email, phone, card, address, name + postal code
 * or tax number with a blocked customer or suspended technician. Nothing is blocked automatically: the admin compares
 * the two and decides. A technician with an open match can't be approved until it is decided.
 */
export default function RepeatAccounts() {
  const [view, setView] = useState<'open' | 'all'>('open');
  const [rows, setRows] = useState<RepeatMatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.admin.repeatAccounts(view));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [view]);
  useEffect(() => void load(), [load]);

  async function decide(m: RepeatMatch, decision: 'same_person' | 'not_same') {
    const name = m.account.full_name ?? t('this account');
    let note: string | undefined;
    if (decision === 'same_person') {
      const msg = m.account.role === 'technician'
        ? t('Suspend {name}? They will not get jobs. Reason (optional):', { name })
        : t('Block {name}? They will not be able to use the app. Reason (optional):', { name });
      const r = prompt(msg);
      if (r === null) return;
      note = r.trim() || undefined;
    } else if (!confirm(t('Mark {name} as a different person?', { name }))) return;
    setBusy(m.id);
    try {
      await api.admin.decideRepeat(m.id, decision, note);
      refreshCounts();
      await load();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main>
      <PageHead title={t('Repeat accounts')} sub={t('Accounts that share something with a blocked customer or suspended technician. Compare the two and decide. Nothing is blocked until you do.')} />
      <Tabs value={view} onChange={setView} options={[{ value: 'open', text: t('To review') }, { value: 'all', text: t('All') }]} />
      {error && <p className="error">{error}</p>}
      {rows?.length === 0 && <p className="muted">{t('Nothing to review.')}</p>}
      {rows?.map((m) => (
        <section key={m.id} className="card">
          <div className="between">
            <div className="row">{m.kinds.map((k) => <Pill key={k} tone="yellow">{t(REPEAT_SIGNALS[k] ?? k)}</Pill>)}</div>
            <span className="muted small">{new Date(m.updated_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</span>
          </div>
          <div className="two">
            <Person title={t('New account')} p={m.account} />
            <Person title={t('Blocked or suspended account')} p={m.matched_account} />
          </div>
          {m.status === 'open' ? (
            <div className="row">
              <button className="danger" disabled={busy === m.id} onClick={() => decide(m, 'same_person')}>
                {m.account.role === 'technician' ? t('Same person: suspend') : t('Same person: block')}
              </button>
              <button className="ghost" disabled={busy === m.id} onClick={() => decide(m, 'not_same')}>{t('Not the same person')}</button>
            </div>
          ) : (
            <div className="muted">
              {m.status === 'same_person' ? t('Decided: same person') : t('Decided: not the same person')}
              {m.note ? ` · ${m.note}` : ''}
            </div>
          )}
        </section>
      ))}
    </main>
  );
}

function Person({ title, p }: { title: string; p: RepeatPerson }) {
  const role = p.role === 'technician' ? t('Technician') : p.role === 'customer' ? t('Customer') : p.role;
  return (
    <div className="quote person" style={{ alignItems: 'flex-start' }}>
      <Avatar name={p.full_name} url={p.avatar_url} size={64} />
      <div>
        <div className="label">{title}</div>
        <strong>{p.full_name ?? t('No name')}</strong> <span className="muted">· {role}</span>
        {p.technician_status && <span className="muted"> · {techStatus(p.technician_status)}</span>}
        <div className="muted">{[p.phone, p.email].filter(Boolean).join(' · ')}</div>
        <div className="muted">{t('Joined')} {new Date(p.created_at).toLocaleDateString(locale(), { dateStyle: 'medium' })}</div>
        {(p.block_note || p.review_note) && p.banned_at && <div>{t('Reason')}: {p.block_note ?? p.review_note}</div>}
      </div>
    </div>
  );
}
