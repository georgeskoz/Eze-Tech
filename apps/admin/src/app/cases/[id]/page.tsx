'use client';
import type { SupportCaseDetail } from '@eze/client';
import { locale, t } from '@eze/client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { caseWho, categoryText } from '@/lib/cases';
import { refreshCounts } from '@/lib/Shell';
import { Avatar, Icon, PageHead, Pill } from '@/lib/ui';

const EVENT_TEXT: Record<string, string> = { opened: 'Case opened', note: 'Note', closed: 'Case closed', reopened: 'Case reopened' };

/** One support case: who, what happened, and the notes. Closing needs a note, so the reason is always there later. */
export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = useState<SupportCaseDetail | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.admin.supportCase(id).then(setC).catch((e: Error) => setError(e.message));
  }, [id]);

  async function act(fn: (id: string, note: string) => Promise<SupportCaseDetail>) {
    if (note.trim().length < 3) return setError(t('Write a short note first.'));
    setBusy(true);
    setError(null);
    try {
      setC(await fn(id, note.trim()));
      setNote('');
      refreshCounts();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!c) return <main>{error ? <p className="error">{error}</p> : <p className="muted">{t('Loading…')}</p>}<Link href="/cases">{t('Back to support cases')}</Link></main>;
  const open = c.status === 'open';
  const email = c.requester_email ?? (c.contact?.match(/^\S+@\S+$/) ? c.contact : null);

  return (
    <main>
      <PageHead title={c.subject} sub={<><Link href="/cases">{t('Support cases')}</Link> › #{c.number}</>} />
      <div className="split">
        <section className="card">
          <div className="row">
            <Pill tone={open ? 'yellow' : 'green'}>{open ? t('Open case') : t('Closed')}</Pill>
            <Pill>{categoryText(c.category)}</Pill>
            {c.priority === 'urgent' && <Pill tone="red">{t('Urgent')}</Pill>}
          </div>
          <ol className="timeline">
            {c.events.map((e) => (
              <li key={e.id}>
                <strong>{t(EVENT_TEXT[e.kind] ?? e.kind)}</strong> <span className="muted small">{e.actor ? `${t('by {name}', { name: e.actor })} · ` : ''}{new Date(e.created_at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <div className="quote" style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{e.body}</div>
              </li>
            ))}
          </ol>
          <hr className="line" />
          <label className="field">{open ? t('Add a note, or say how it was solved to close the case') : t('Why are you reopening it?')}
            <textarea rows={3} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <p className="muted small">{t('Only admins see these notes.')}</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            {open && <button disabled={busy} onClick={() => act(api.admin.closeCase)}>{t('Close the case')}</button>}
            {open && <button className="ghost" disabled={busy} onClick={() => act(api.admin.noteCase)}>{t('Save note')}</button>}
            {!open && <button disabled={busy} onClick={() => act(api.admin.reopenCase)}>{t('Reopen the case')}</button>}
          </div>
        </section>
        <section className="card">
          <div className="label">{c.requester_role === 'technician' ? t('Technician') : c.requester_role === 'customer' ? t('Customer') : t('Contact')}</div>
          <div className="person">
            <Avatar name={c.requester_name} mint={c.requester_role === 'technician'} />
            <div><strong>{caseWho(c)}</strong><div className="muted small">{[c.requester_phone, c.requester_email].filter(Boolean).join(' · ') || (c.requester_id ? '' : t('No Eze-Tech account found'))}</div></div>
          </div>
          {email && <a className="btn" href={`mailto:${email}?subject=${encodeURIComponent(`[#${c.number}] ${c.subject}`)}`}><Icon name="send" size={19} />{t('Write an email')}</a>}
          {c.job_id && <><hr className="line" /><div className="label">{t('Job')}</div><Link href={`/jobs/${c.job_id}`}>{c.job_title}</Link></>}
        </section>
      </div>
    </main>
  );
}
