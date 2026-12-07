'use client';
import type { TechnicianProfile, TechnicianStatus } from '@eze/client';
import { DOCUMENT_KINDS, ID_TYPES, locale, t } from '@eze/client';
import { techStatus } from '@/lib/lang';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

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

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Technicians')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {TABS.map((x) => (
          <button key={x.status} onClick={() => setTab(x.status)} style={{ background: tab === x.status ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {t(x.label)}
          </button>
        ))}
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      {rows?.length === 0 && !error && <p className="muted">{t('Nobody here.')}</p>}
      <div style={{ display: 'grid', gap: 14 }}>
        {rows?.map((p) => (
          <section key={p.id} style={{ background: '#fff', borderRadius: 12, padding: 18, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                {p.avatar_url
                  ? <img src={p.avatar_url} alt={t('Selfie')} width={64} height={64} style={{ borderRadius: 32, objectFit: 'cover' }} />
                  : <div title={t('No selfie yet')} style={{ width: 64, height: 64, borderRadius: 32, background: '#fdf7d6', display: 'grid', placeItems: 'center', fontSize: 12 }}>{t('No selfie')}</div>}
              <div>
                <strong style={{ fontSize: 18 }}>{p.full_name ?? t('No name yet')}</strong>{' '}
                <span className="pill">{techStatus(p.status)}</span>
                <div className="muted">
                  {[p.phone, p.email].filter(Boolean).join(' · ')}
                  {p.submitted_at ? ` · ${t('sent {date}', { date: new Date(p.submitted_at).toLocaleString(locale()) })}` : ` · ${t('not sent yet')}`}
                </div>
                {p.home_city && (
                  <div className="muted">
                    {[p.home_street, p.home_city, p.home_region_code, p.home_postal_code, p.home_country_code].filter(Boolean).join(', ')}
                  </div>
                )}
                <div className="muted">
                  {p.adult_confirmed_at ? t('Confirmed 18 or older') : t('Has not confirmed 18 or older')}
                  {' · '}
                  {p.tax_registered
                    ? [t('GST/HST {n}', { n: p.gst_hst_number ?? '—' }), p.qst_number ? t('QST {n}', { n: p.qst_number }) : null, p.business_name].filter(Boolean).join(' · ')
                    : t('Not registered for sales tax')}
                </div>
              </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'start' }}>
                {p.status !== 'approved' && (
                  <button disabled={busy === p.id || p.missing_documents.length > 0}
                    title={p.missing_documents.length ? t('Required documents are missing') : undefined} onClick={() => act(p.id, () => api.admin.approve(p.id))}>{t('Approve')}</button>
                )}
                {p.status === 'pending_review' && (
                  <button disabled={busy === p.id} style={{ background: '#fff', border: '1px solid #ddd' }}
                    onClick={() => act(p.id, withNote('What should they fix? (they will see this)', (n) => api.admin.reject(p.id, n)))}>
                    {t('Ask for changes')}
                  </button>
                )}
                {p.status === 'approved' && (
                  <button disabled={busy === p.id} style={{ background: '#c2410c', color: '#fff' }}
                    onClick={() => act(p.id, withNote('Reason for suspending (they will see this)', (n) => api.admin.suspend(p.id, n)))}>
                    {t('Suspend')}
                  </button>
                )}
              </div>
            </div>
            {p.missing_documents.length > 0 && (
              <div style={{ color: '#c2410c' }}>{t('Cannot approve yet. Missing: {docs}.', { docs: p.missing_documents.map((d) => t(d)).join('; ') })}</div>
            )}
            {p.documents.some((d) => d.kind === 'government_id') && p.status !== 'approved' && (
              <div className="muted">{t('Check that the ID shows they can work in Canada or the USA (passport, citizenship or PR card, work permit, green card).')}</div>
            )}
            {p.review_note && <div>{t('Note: {note}', { note: p.review_note })}</div>}
            {p.bio && <div>{p.bio}</div>}
            <div>
              {[p.offers_onsite && t('On site within {km} km', { km: p.service_radius_km }), p.offers_remote && t('Remote support')].filter(Boolean).join(' · ')}
              {p.status === 'approved' && ` · ★ ${p.rating_avg ?? t('New')} (${p.rating_count}) · ${t('{n} jobs', { n: p.jobs_completed })} · ${p.is_online ? t('online') : t('offline')}`}
            </div>
            <div>
              <span className="muted">{t('Skills:')} </span>
              {p.skills.length ? p.skills.map((s) => `${s.name} (${t(LEVELS[s.proficiency]!)}${s.verified ? `, ${t('verified')}` : ''})`).join(', ') : t('none')}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="muted">{t('Documents:')} </span>
              {p.documents.length === 0 && <span>{t('none')}</span>}
              {p.documents.map((d) => (
                <button key={d.id} onClick={() => openDoc(d.storage_path)} style={{ background: '#f7f7f5', border: '1px solid #ddd', padding: '4px 10px' }}>
                  {t(DOCUMENT_KINDS.find((k) => k.kind === d.kind)?.label ?? d.kind).replace(t(' (required)'), '')}
                  {d.id_type ? ` · ${t(ID_TYPES.find((i) => i.value === d.id_type)?.label ?? d.id_type)}` : ''}
                  {d.side ? ` · ${d.side === 'front' ? t('Front') : t('Back')}` : ''} · {t(DOC_STATUS_TEXT[d.status] ?? d.status)}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
