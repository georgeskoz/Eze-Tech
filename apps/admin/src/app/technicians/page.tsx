'use client';
import type { TechnicianProfile, TechnicianStatus } from '@eze/client';
import { DOCUMENT_KINDS, ID_TYPES, locale, t } from '@eze/client';
import { techStatus } from '@/lib/lang';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { refreshCounts } from '@/lib/Shell';
import { supabase } from '@/lib/supabase';
import { Avatar, Icon, PageHead, Pill, Tabs, toneOf } from '@/lib/ui';

const TABS: { status: TechnicianStatus; label: string }[] = [
  { status: 'pending_review', label: 'Waiting for review' },
  { status: 'rejected', label: 'Changes requested' },
  { status: 'approved', label: 'Approved' },
  { status: 'suspended', label: 'Suspended' },
];
const LEVELS = ['', 'Basic', 'Good', 'Expert'];
const DOC_STATUS_TEXT: Record<string, string> = { submitted: 'to check', accepted: 'accepted', rejected: 'rejected' };

/**
 * Technician approval queue. Approving accepts the submitted documents and marks the claimed skills verified.
 * Documents are private files; links are signed and expire after 5 minutes.
 */
export default function Technicians() {
  const [tab, setTab] = useState<TechnicianStatus>('pending_review');
  const [rows, setRows] = useState<TechnicianProfile[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const list = await api.admin.technicians(tab);
      // Waiting for review: only those who actually sent their profile, oldest first.
      setRows(tab === 'pending_review' ? list.filter((x) => x.submitted_at).reverse() : list);
    } catch (e) {
      setError((e as Error).message);
      setRows([]);
    }
  }, [tab]);
  useEffect(() => void load(), [load]);

  async function openDoc(path: string) {
    const { data, error: err } = await supabase.storage.from('technician-documents').createSignedUrl(path, 300);
    if (err || !data) return alert(err?.message ?? t('Could not open the file'));
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try {
      await fn();
      refreshCounts();
      await load();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const withNote = (question: string, fn: (note: string) => Promise<unknown>) => () => {
    const note = prompt(t(question))?.trim();
    if (!note || note.length < 3) return Promise.resolve();
    return fn(note);
  };

  const p = rows?.find((x) => x.id === chosen) ?? rows?.[0];
  const docName = (d: TechnicianProfile['documents'][number]) => [
    t(DOCUMENT_KINDS.find((k) => k.kind === d.kind)?.label ?? d.kind).replace(t(' (required)'), ''),
    d.id_type ? t(ID_TYPES.find((i) => i.value === d.id_type)?.label ?? d.id_type) : null,
    d.side ? (d.side === 'front' ? t('Front') : t('Back')) : null,
  ].filter(Boolean).join(' · ');

  return (
    <main>
      <PageHead title={t('Technicians')} sub={t('Applications are shown oldest first')} />
      <Tabs value={tab} onChange={(v) => { setRows(null); setTab(v); }} options={TABS.map((x) => ({ value: x.status, text: t(x.label) }))} />
      {error && <p className="error">{error}</p>}
      {rows?.length === 0 && !error && <p className="muted">{t('Nobody here.')}</p>}
      {p && (
        <div className="split left">
          <div className="stack" style={{ gap: 12 }}>
            {rows!.map((x) => (
              <button key={x.id} className="card pick" aria-pressed={x.id === p.id} onClick={() => setChosen(x.id)}>
                <Avatar name={x.full_name} url={x.avatar_url} />
                <span style={{ minWidth: 0 }}>
                  <strong>{x.full_name ?? t('No name yet')}</strong>
                  <span className="muted small" style={{ display: 'block' }}>
                    {[x.home_city, x.submitted_at ? t('sent {date}', { date: new Date(x.submitted_at).toLocaleDateString(locale(), { dateStyle: 'medium' }) }) : t('not sent yet')].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
            ))}
          </div>

          <section className="card" key={p.id}>
            <div className="person">
              <Avatar name={p.full_name} url={p.avatar_url} size={76} />
              <div>
                <h2 style={{ fontSize: 23 }}>{p.full_name ?? t('No name yet')}</h2>
                <div className="muted">{[p.phone, p.email].filter(Boolean).join(' · ')}</div>
                <div className="row" style={{ marginTop: 6 }}>
                  <Pill tone={toneOf(p.status)}>{techStatus(p.status)}</Pill>
                  {!p.avatar_url && <Pill tone="yellow">{t('No selfie yet')}</Pill>}
                  {p.status === 'approved' && <Pill tone={p.is_online ? 'green' : 'grey'}>{p.is_online ? t('online') : t('offline')}</Pill>}
                </div>
              </div>
            </div>
            <div>
              {p.home_city && <div>{[p.home_street, p.home_city, p.home_region_code, p.home_postal_code, p.home_country_code].filter(Boolean).join(', ')}</div>}
              <div>
                {[p.offers_onsite && t('On site within {km} km', { km: p.service_radius_km }), p.offers_remote && t('Remote support')].filter(Boolean).join(' · ')}
                {p.status === 'approved' && ` · ★ ${p.rating_avg ?? t('New')} (${p.rating_count}) · ${t('{n} jobs', { n: p.jobs_completed })}`}
              </div>
              <div className="muted">
                {p.adult_confirmed_at ? t('Confirmed 18 or older') : t('Has not confirmed 18 or older')}
                {' · '}
                {p.tax_registered
                  ? [t('GST/HST {n}', { n: p.gst_hst_number ?? '—' }), p.qst_number ? t('QST {n}', { n: p.qst_number }) : null, p.business_name].filter(Boolean).join(' · ')
                  : t('Not registered for sales tax')}
              </div>
            </div>
            {p.bio && <div className="quote">{p.bio}</div>}
            {p.review_note && <div className="quote">{t('Note: {note}', { note: p.review_note })}</div>}

            <h2>{t('Documents')}</h2>
            {p.documents.length === 0 && p.missing_documents.length === 0 && <div className="muted">{t('none')}</div>}
            {p.documents.map((d) => (
              <div key={d.id} className="pair">
                <div className="row"><strong>{docName(d)}</strong><Pill tone={toneOf(d.status === 'accepted' ? 'accepted_doc' : d.status)}>{t(DOC_STATUS_TEXT[d.status] ?? d.status)}</Pill></div>
                <button className="ghost slim" aria-label={`${t('Open')} ${docName(d)}`} onClick={() => openDoc(d.storage_path)}>{t('Open')}</button>
              </div>
            ))}
            {p.missing_documents.map((d) => (
              <div key={d} className="pair"><strong>{t(d)}</strong><Pill tone="red">{t('missing')}</Pill></div>
            ))}
            {p.documents.some((d) => d.kind === 'government_id') && p.status !== 'approved' && (
              <p className="muted small">{t('Check that the ID shows they can work in Canada or the USA (passport, citizenship or PR card, work permit, green card).')}</p>
            )}

            <h2>{t('Skills')}</h2>
            <div className="row">
              {p.skills.length ? p.skills.map((s) => <Pill key={s.name} tone={s.verified ? 'green' : 'grey'}>{s.name} · {t(LEVELS[s.proficiency]!)}{s.verified ? ` · ${t('verified')}` : ''}</Pill>) : <span className="muted">{t('none')}</span>}
            </div>

            {p.missing_documents.length > 0 && p.status !== 'approved' && (
              <div className="warn"><Icon name="warning" /><span>{t('Cannot approve yet. Missing: {docs}.', { docs: p.missing_documents.map((d) => t(d)).join('; ') })}</span></div>
            )}
            <div className="row">
              {p.status !== 'approved' && (
                <button disabled={busy === p.id || p.missing_documents.length > 0}
                  title={p.missing_documents.length ? t('Required documents are missing') : undefined} onClick={() => act(p.id, () => api.admin.approve(p.id))}>{t('Approve')}</button>
              )}
              {p.status === 'pending_review' && (
                <button className="ghost" disabled={busy === p.id}
                  onClick={() => act(p.id, withNote('What should they fix? (they will see this)', (n) => api.admin.reject(p.id, n)))}>
                  {t('Ask for changes')}
                </button>
              )}
              {p.status === 'approved' && (
                <button className="danger" disabled={busy === p.id}
                  onClick={() => act(p.id, withNote('Reason for suspending (they will see this)', (n) => api.admin.suspend(p.id, n)))}>
                  {t('Suspend')}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
