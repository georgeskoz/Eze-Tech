'use client';
import type { TechnicianProfile, TechnicianStatus } from '@eze/client';
import { DOCUMENT_KINDS } from '@eze/client';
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
      setRows(tab === 'pending_review' ? list.filter((t) => t.submitted_at).reverse() : list);
    } catch (e) {
      setError((e as Error).message);
      setRows([]);
    }
  }, [tab]);
  useEffect(() => void load(), [load]);

  async function openDoc(path: string) {
    const { data, error: err } = await supabase.storage.from('technician-documents').createSignedUrl(path, 300);
    if (err || !data) return alert(err?.message ?? 'Could not open the file');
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
    const note = prompt(question)?.trim();
    if (!note || note.length < 3) return Promise.resolve();
    return fn(note);
  };

  return (
    <main>
      <header>
        <h1><span className="brand" />Technicians</h1>
        <Link href="/">Back to dashboard</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {TABS.map((t) => (
          <button key={t.status} onClick={() => setTab(t.status)} style={{ background: tab === t.status ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {t.label}
          </button>
        ))}
      </div>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      {rows?.length === 0 && !error && <p className="muted">Nobody here.</p>}
      <div style={{ display: 'grid', gap: 14 }}>
        {rows?.map((t) => (
          <section key={t.id} style={{ background: '#fff', borderRadius: 12, padding: 18, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <strong style={{ fontSize: 18 }}>{t.full_name ?? 'No name yet'}</strong>{' '}
                <span className="pill">{t.status}</span>
                <div className="muted">
                  {[t.phone, t.email].filter(Boolean).join(' · ')}
                  {t.submitted_at ? ` · sent ${new Date(t.submitted_at).toLocaleString()}` : ' · not sent yet'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'start' }}>
                {t.status !== 'approved' && (
                  <button disabled={busy === t.id || t.missing_documents.length > 0}
                    title={t.missing_documents.length ? 'Required documents are missing' : undefined} onClick={() => act(t.id, () => api.admin.approve(t.id))}>Approve</button>
                )}
                {t.status === 'pending_review' && (
                  <button disabled={busy === t.id} style={{ background: '#fff', border: '1px solid #ddd' }}
                    onClick={() => act(t.id, withNote('What should they fix? (they will see this)', (n) => api.admin.reject(t.id, n)))}>
                    Ask for changes
                  </button>
                )}
                {t.status === 'approved' && (
                  <button disabled={busy === t.id} style={{ background: '#c2410c', color: '#fff' }}
                    onClick={() => act(t.id, withNote('Reason for suspending (they will see this)', (n) => api.admin.suspend(t.id, n)))}>
                    Suspend
                  </button>
                )}
              </div>
            </div>
            {t.missing_documents.length > 0 && (
              <div style={{ color: '#c2410c' }}>Can't approve yet. Missing: {t.missing_documents.join('; ')}.</div>
            )}
            {t.documents.some((d) => d.kind === 'government_id') && t.status !== 'approved' && (
              <div className="muted">Check that the ID shows they can work in Canada or the USA (passport, citizenship or PR card, work permit, green card).</div>
            )}
            {t.review_note && <div>Note: {t.review_note}</div>}
            {t.bio && <div>{t.bio}</div>}
            <div>
              {[t.offers_onsite && `On site within ${t.service_radius_km} km`, t.offers_remote && 'Remote support'].filter(Boolean).join(' · ')}
              {t.status === 'approved' && ` · ★ ${t.rating_avg ?? 'New'} (${t.rating_count}) · ${t.jobs_completed} jobs · ${t.is_online ? 'online' : 'offline'}`}
            </div>
            <div>
              <span className="muted">Skills: </span>
              {t.skills.length ? t.skills.map((s) => `${s.name} (${LEVELS[s.proficiency]}${s.verified ? ', verified' : ''})`).join(', ') : 'none'}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="muted">Documents: </span>
              {t.documents.length === 0 && <span>none</span>}
              {t.documents.map((d) => (
                <button key={d.id} onClick={() => openDoc(d.storage_path)} style={{ background: '#f7f7f5', border: '1px solid #ddd', padding: '4px 10px' }}>
                  {DOCUMENT_KINDS.find((k) => k.kind === d.kind)?.label.replace(' (required)', '') ?? d.kind} · {d.status}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
