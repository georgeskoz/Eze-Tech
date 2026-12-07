'use client';
import type { RepeatMatch, RepeatPerson } from '@eze/client';
import { REPEAT_SIGNALS, locale, t } from '@eze/client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { techStatus } from '@/lib/lang';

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
      await load();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Repeat accounts')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <p className="muted">
        {t('Accounts that share something with a blocked customer or suspended technician. Compare the two and decide. Nothing is blocked until you do.')}
      </p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button onClick={() => setView('open')} style={view === 'open' ? {} : { background: '#fff', border: '1px solid #ddd' }}>{t('To review')}</button>
        <button onClick={() => setView('all')} style={view === 'all' ? {} : { background: '#fff', border: '1px solid #ddd' }}>{t('All')}</button>
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      {rows?.length === 0 && <p className="muted">{t('Nothing to review.')}</p>}
      {rows?.map((m) => (
        <section key={m.id} style={{ border: '1px solid #e5e7eb', borderRadius: 12, padding: 16, marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            {m.kinds.map((k) => (
              <span key={k} className="pill" style={{ background: '#fff7e0', color: '#8a6100' }}>{t(REPEAT_SIGNALS[k] ?? k)}</span>
            ))}
            <span className="muted" style={{ marginLeft: 'auto' }}>{new Date(m.updated_at).toLocaleString(locale())}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <Person title={t('New account')} p={m.account} />
            <Person title={t('Blocked or suspended account')} p={m.matched_account} />
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
            {m.status === 'open' ? (
              <>
                <button disabled={busy === m.id} onClick={() => decide(m, 'same_person')} style={{ background: '#fff', border: '1px solid #c2410c', color: '#c2410c' }}>
                  {m.account.role === 'technician' ? t('Same person: suspend') : t('Same person: block')}
                </button>
                <button disabled={busy === m.id} onClick={() => decide(m, 'not_same')} style={{ background: '#fff', border: '1px solid #ddd' }}>
                  {t('Not the same person')}
                </button>
              </>
            ) : (
              <span className="muted">
                {m.status === 'same_person' ? t('Decided: same person') : t('Decided: not the same person')}
                {m.note ? ` · ${m.note}` : ''}
              </span>
            )}
          </div>
        </section>
      ))}
    </main>
  );
}

function Person({ title, p }: { title: string; p: RepeatPerson }) {
  const role = p.role === 'technician' ? t('Technician') : p.role === 'customer' ? t('Customer') : p.role;
  return (
    <div style={{ display: 'flex', gap: 12 }}>
      {p.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.avatar_url} alt={t('Selfie')} width={72} height={72} style={{ borderRadius: 8, objectFit: 'cover' }} />
      ) : (
        <div style={{ width: 72, height: 72, borderRadius: 8, background: '#f3f4f6' }} />
      )}
      <div>
        <div className="muted" style={{ fontSize: 12, textTransform: 'uppercase' }}>{title}</div>
        <strong>{p.full_name ?? t('No name')}</strong> <span className="muted">· {role}</span>
        {p.technician_status && <span className="muted"> · {techStatus(p.technician_status)}</span>}
        <div className="muted">{[p.phone, p.email].filter(Boolean).join(' · ')}</div>
        <div className="muted">{t('Joined')} {new Date(p.created_at).toLocaleDateString(locale())}</div>
        {(p.block_note || p.review_note) && p.banned_at && <div>{t('Reason')}: {p.block_note ?? p.review_note}</div>}
      </div>
    </div>
  );
}
