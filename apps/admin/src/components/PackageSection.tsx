'use client';
import type { AdminPackage, PackageEnd } from '@eze/client';
import { DROPOFF_METHOD_INFO, formatPrice, locale, PACKAGE_CATEGORY_INFO, PACKAGE_FAIL_INFO, PACKAGE_PHOTO_INFO, PACKAGE_PLACE_INFO, PACKAGE_SIZE_INFO, PACKAGE_SPEED_INFO, PACKAGE_STAGE_INFO, PICKUP_METHOD_INFO, t } from '@eze/client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

const card = { background: '#fff', borderRadius: 12, padding: 18, display: 'grid', gap: 6 } as const;
const TEXT_STATUS: Record<string, string> = { sending: 'Sending', sent: 'Sent', failed: 'Failed' };

/** Everything about a package on the job page: both ends, proof, code, money, and closing it by hand. */
export function PackageSection({ id, onChange }: { id: string; onChange: () => void }) {
  const [p, setP] = useState<AdminPackage | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const next = await api.admin.package(id);
      setP(next);
      if (next.photos.length) {
        const { data } = await supabase.storage.from('package-photos').createSignedUrls(next.photos.map((f) => f.storage_path), 3600);
        setLinks(Object.fromEntries((data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : []))));
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  if (!p) return <section style={card}>{error || t('Loading…')}</section>;

  const when = (s: string | null) => (s ? new Date(s).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) : '');
  const money = (c: number) => formatPrice(c, p.currency);
  async function close(outcome: 'delivered' | 'returned' | 'cancelled') {
    const note = window.prompt(
      outcome === 'cancelled' ? t('Why are you cancelling? Nothing is charged.')
        : outcome === 'returned' ? t('How do you know it was returned? The delivery and the return trip are charged.')
          : t('How do you know it was delivered? The delivery is charged.'),
    )?.trim();
    if (!note || note.length < 3) return;
    setBusy(true);
    try {
      await api.admin.closePackage(id, outcome, note);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
      await load();
      onChange();
    }
  }
  const end = (title: string, e: PackageEnd<string>, how: string) => (
    <section style={card}>
      <strong>{title}</strong>
      <div>{e.address}</div>
      <div className="muted">{[t(PACKAGE_PLACE_INFO[e.place].label), e.unit, t(how)].filter(Boolean).join(' · ')}</div>
      <div>{p.contactsErased ? <span className="muted">{t('Contact details erased')}</span> : [e.name, e.phone].filter(Boolean).join(' · ')}</div>
      {e.instructions && <div className="muted">“{e.instructions}”</div>}
    </section>
  );
  const open = !p.finishedAt && !['cancelled', 'expired'].includes(p.status);
  return (
    <>
      <section style={card}>
        <div><span className="pill">{t(PACKAGE_STAGE_INFO[p.stage].label)}</span> {p.closedByAdmin && <span className="pill">{t('Closed by support')}</span>}</div>
        <div>{[t(PACKAGE_SIZE_INFO[p.size].label), `${p.weightKg.toLocaleString(locale())} kg`, t(PACKAGE_CATEGORY_INFO[p.category].label), t(PACKAGE_SPEED_INFO[p.speed].label), `${p.distanceKm.toLocaleString(locale())} km`].join(' · ')}</div>
        <div>“{p.contents}”</div>
        <div className="muted">{t('Declared value: {amount}', { amount: money(p.declaredValueCents) })}</div>
        <div className="muted">{t('Deliver by {time}', { time: when(p.deliverBy) })}{p.pickedUpAt ? ` · ${t('Picked up {time}', { time: when(p.pickedUpAt) })}` : ''}{p.finishedAt ? ` · ${t('Finished {time}', { time: when(p.finishedAt) })}` : ''}</div>
        <div>{t('Delivery {amount}', { amount: money(p.deliveryCents) })}{p.outcome === 'returned' ? ` · ${t('Return trip {amount}', { amount: money(p.returnFeeCents) })}` : ''} · {t('Tip {amount}', { amount: money(p.tipCents) })} · {t('Tax {amount}', { amount: money(p.taxCents) })} · <strong>{t('Total {amount}', { amount: money(p.totalCents) })}</strong></div>
        {p.failReason && <div style={{ color: '#c2410c' }}>{t(PACKAGE_FAIL_INFO[p.failReason].label)}{p.failNote ? `: ${p.failNote}` : ''}</div>}
        {open && (
          <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            {p.status === 'in_progress' && <button disabled={busy} onClick={() => void close('delivered')}>{t('Mark delivered')}</button>}
            {p.status === 'in_progress' && <button disabled={busy} onClick={() => void close('returned')}>{t('Mark returned')}</button>}
            <button disabled={busy} style={{ background: '#c2410c', color: '#fff' }} onClick={() => void close('cancelled')}>{t('Cancel, charge nothing')}</button>
          </div>
        )}
      </section>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        {end(t('Pickup'), p.pickup, PICKUP_METHOD_INFO[p.pickup.method].label)}
        {end(t('Drop-off'), p.dropoff, DROPOFF_METHOD_INFO[p.dropoff.method].label)}
      </div>
      <section style={card}>
        <strong>{t('Proof')}</strong>
        {p.pinRequired && <div>{p.pinConfirmed ? t('The code was entered correctly') : t('Code not entered yet, {n} wrong tries', { n: p.pinAttempts })}{p.pinLocked ? ` · ${t('locked')}` : ''}</div>}
        {p.receivedBy && <div>{t('Received by {name}', { name: p.receivedBy })}</div>}
        {p.finishDistanceM != null && <div style={{ color: p.finishDistanceM > 300 ? '#c2410c' : undefined }}>{t('The courier finished {n} m from the address', { n: Math.round(p.finishDistanceM) })}</div>}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {p.photos.map((f) => (
            <a key={f.storage_path} href={links[f.storage_path]} target="_blank" rel="noopener" style={{ fontSize: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={links[f.storage_path]} alt={t(PACKAGE_PHOTO_INFO[f.kind].label)} style={{ width: 130, height: 130, objectFit: 'cover', borderRadius: 10, display: 'block', background: '#eee' }} />
              {t(PACKAGE_PHOTO_INFO[f.kind].label)} · {when(f.created_at)}
            </a>
          ))}
          {!p.photos.length && <span className="muted">{t('No photos yet.')}</span>}
        </div>
        {p.messages.length > 0 && <strong style={{ marginTop: 8 }}>{t('Text messages to the other person')}</strong>}
        {p.messages.map((m, i) => <div key={i}><span className="muted">{when(m.created_at)}</span> · {t(TEXT_STATUS[m.status]!)}</div>)}
      </section>
    </>
  );
}
