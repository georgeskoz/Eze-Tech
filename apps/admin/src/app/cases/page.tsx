'use client';
import type { AdminJobDetail, CaseCategory, CasePriority, SupportCase } from '@eze/client';
import { locale, t } from '@eze/client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { CATEGORIES, caseWho, categoryText } from '@/lib/cases';
import { refreshCounts } from '@/lib/Shell';
import { Icon, PageHead, Pill, Search, Tabs } from '@/lib/ui';

/** Questions and complaints that aren't a dispute about a finished job. Oldest open case first, urgent ones on top. */
export default function Cases() {
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<SupportCase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The form is open: '' = blank, otherwise the job it is about (the job page links here with ?job=). */
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => setOpening(new URLSearchParams(location.search).get('job')), []);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      api.admin.cases(tab, q.trim() || undefined)
        .then((r) => { if (live) { setRows(r); setError(null); } })
        .catch((e: Error) => { if (live) setError(e.message); });
    }, q ? 300 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [tab, q]);

  return (
    <main>
      <PageHead title={t('Support cases')} sub={t('Questions and complaints, until each one is solved and closed')}>
        <button onClick={() => setOpening('')}><Icon name="plus" size={19} />{t('Open a case')}</button>
      </PageHead>
      {opening !== null && <OpenCase jobId={opening} onClose={() => setOpening(null)} />}
      <Tabs value={tab} onChange={(v) => { setRows(null); setTab(v); }} options={[{ value: 'open', text: t('Open cases') }, { value: 'closed', text: t('Closed') }]} />
      {error && <p className="error">{error}</p>}
      <section className="card">
        <div className="row"><Search value={q} onChange={setQ} placeholder={t('Search by person, subject or case number')} /></div>
        <div className="scroll">
          <table>
            <thead><tr><th>{t('Case')}</th><th>{t('Who')}</th><th>{t('About')}</th><th>{tab === 'open' ? t('Opened') : t('Closed')}</th></tr></thead>
            <tbody>
              {rows?.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/cases/${c.id}`}>{c.subject}</Link>
                    <div className="muted small">#{c.number}{c.job_title ? ` · ${c.job_title}` : ''}</div>
                  </td>
                  <td>{caseWho(c)}</td>
                  <td><div className="row"><Pill>{categoryText(c.category)}</Pill>{c.priority === 'urgent' && <Pill tone="red">{t('Urgent')}</Pill>}</div></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(tab === 'open' ? c.created_at : c.closed_at!).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</td>
                </tr>
              ))}
              {rows?.length === 0 && <tr><td colSpan={4} className="muted">{tab === 'open' && !q ? t('No open cases. Nobody is waiting for an answer.') : t('Nothing here.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function OpenCase({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const router = useRouter();
  const [job, setJob] = useState<AdminJobDetail | null>(null);
  const [who, setWho] = useState<'customer' | 'technician'>('customer');
  const [contact, setContact] = useState('');
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [category, setCategory] = useState<CaseCategory>('other');
  const [priority, setPriority] = useState<CasePriority>('normal');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (jobId) api.admin.job(jobId).then(setJob).catch((e: Error) => setError(e.message));
  }, [jobId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const c = await api.admin.openCase({
        subject: subject.trim(), details: details.trim(), category, priority,
        ...(job ? { jobId: job.id, requesterId: (who === 'technician' && job.technician ? job.technician : job.customer).id } : { contact: contact.trim() }),
      });
      refreshCounts();
      router.push(`/cases/${c.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="between"><h2>{t('Open a support case')}</h2><button type="button" className="ghost slim" onClick={onClose}>{t('Cancel')}</button></div>
      {job && <div className="quote"><strong>{job.title}</strong></div>}
      <div className="two">
        {job ? (
          <label className="field">{t('Who is asking?')}
            <select value={who} onChange={(e) => setWho(e.target.value as typeof who)}>
              <option value="customer">{t('The customer')} ({job.customer.name ?? '—'})</option>
              {job.technician && <option value="technician">{t('The technician')} ({job.technician.name ?? '—'})</option>}
            </select>
          </label>
        ) : (
          <label className="field">{t('Their email or phone')}
            <input required maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} />
          </label>
        )}
        <label className="field">{t('Subject')}
          <input required minLength={3} maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className="field">{t('About')}
          <select value={category} onChange={(e) => setCategory(e.target.value as CaseCategory)}>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{t(c.label)}</option>)}
          </select>
        </label>
        <label className="field">{t('Priority')}
          <select value={priority} onChange={(e) => setPriority(e.target.value as CasePriority)}>
            <option value="normal">{t('Normal')}</option>
            <option value="urgent">{t('Urgent')}</option>
          </select>
        </label>
      </div>
      <label className="field">{t('What they need')}
        <textarea required minLength={3} maxLength={4000} rows={4} value={details} onChange={(e) => setDetails(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div><button type="submit" disabled={busy || (!!jobId && !job)}>{t('Open the case')}</button></div>
    </form>
  );
}
