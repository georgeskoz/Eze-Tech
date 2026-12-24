'use client';
import type { AdminCourierRow, AdminPackageRate, AdminPackageRow, AdminPackagesView, PackageRateInput, PackageSetup } from '@eze/client';
import { formatPrice, locale, PACKAGE_FAIL_INFO, PACKAGE_SIZE_INFO, PACKAGE_SPEED_INFO, t } from '@eze/client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { packageStatus } from '@/lib/lang';

type Tab = AdminPackagesView | 'prices' | 'couriers';
const TABS: { view: Tab; label: string }[] = [
  { view: 'active', label: 'Live now' },
  { view: 'attention', label: 'Needs attention' },
  { view: 'done', label: 'Finished' },
  { view: 'all', label: 'All packages' },
  { view: 'couriers', label: 'Couriers' },
  { view: 'prices', label: 'Prices and rules' },
];
const alarm = { background: '#fdecec', color: '#c2410c', marginLeft: 4 } as const;

/** Package deliveries: the live board, who may deliver, and what it costs. */
export default function PackagesPage() {
  const [tab, setTab] = useState<Tab>('active');
  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Package deliveries')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {TABS.map((x) => (
          <button key={x.view} onClick={() => setTab(x.view)} style={{ background: tab === x.view ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {t(x.label)}
          </button>
        ))}
      </div>
      {tab === 'prices' ? <Prices /> : tab === 'couriers' ? <Couriers /> : <Board key={tab} view={tab} />}
    </main>
  );
}

/** Refreshes every 10 seconds. "Needs attention" = late, code locked, coming back, or a problem was reported. */
function Board({ view }: { view: AdminPackagesView }) {
  const [rows, setRows] = useState<AdminPackageRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows(await api.admin.packages(view));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [view]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [load]);
  return (
    <>
      {error && <p style={{ color: '#c2410c' }}>{error}</p>}
      <table>
        <thead>
          <tr><th>{t('Trip')}</th><th>{t('Status')}</th><th>{t('Deliver by')}</th><th>{t('Customer')}</th><th>{t('Courier')}</th><th>{t('Package')}</th><th>{t('Price')}</th><th>{t('Tip')}</th></tr>
        </thead>
        <tbody>
          {rows?.map((p) => (
            <tr key={p.id}>
              <td><Link href={`/jobs/${p.id}`}>{p.pickup_address} → {p.dropoff_address}</Link><div className="muted">{p.distance_km.toLocaleString(locale())} km</div></td>
              <td>
                <span className="pill">{packageStatus(p)}</span>
                {p.late && <span className="pill" style={alarm}>{t('late')}</span>}
                {p.pin_locked && <span className="pill" style={alarm}>{t('code locked')}</span>}
                {p.disputed && <span className="pill" style={alarm}>{t('problem reported')}</span>}
                {p.fail_reason && <div className="muted">{t(PACKAGE_FAIL_INFO[p.fail_reason].label)}</div>}
              </td>
              <td>{new Date(p.deliver_by).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}</td>
              <td>{p.customer_name ?? ''}</td>
              <td>{p.courier_name ?? <span className="muted">{t('none yet')}</span>}</td>
              <td>{t(PACKAGE_SIZE_INFO[p.size].label)}<div className="muted">{t(PACKAGE_SPEED_INFO[p.speed].label)}</div></td>
              <td>{formatPrice(p.price_cents, p.currency)}</td>
              <td>{p.tip_cents ? formatPrice(p.tip_cents, p.currency) : ''}</td>
            </tr>
          ))}
          {rows?.length === 0 && <tr><td colSpan={8} className="muted">{t('Nothing here.')}</td></tr>}
        </tbody>
      </table>
    </>
  );
}

const TRANSPORT_TEXT: Record<string, string> = { car: 'Car', motorcycle: 'Motorcycle', bicycle: 'Bicycle', transit: 'Transit', walk: 'On foot' };
const DOC_TEXT: Record<string, string> = { drivers_licence: "Driver's licence", insurance: 'Insurance' };
const DOC_STATUS_TEXT: Record<string, string> = { submitted: 'not checked yet', accepted: 'accepted', rejected: 'rejected' };

/** Technicians who asked to deliver. Check the licence and that the insurance covers paid deliveries before approving. */
function Couriers() {
  const [rows, setRows] = useState<AdminCourierRow[] | null>(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      setRows(await api.admin.couriers());
    } catch (e) {
      setMsg((e as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);
  async function decide(c: AdminCourierRow, approve: boolean) {
    let note: string | undefined;
    if (!approve) {
      note = window.prompt(t('What should they fix? They will see this note.'))?.trim();
      if (!note) return;
    }
    try {
      await api.admin.decideCourier(c.id, approve, note);
      setMsg(approve ? t('{name} can now deliver packages', { name: c.full_name ?? '' }) : t('Saved'));
    } catch (e) {
      setMsg((e as Error).message);
    }
    await load();
  }
  return (
    <>
      <p className="muted">
        {t("Before approving, open the documents and check the driver's licence and that the insurance covers paid deliveries.")}{' '}
        <Link href="/technicians">{t('Open technician documents')}</Link>
      </p>
      {msg && <p>{msg}</p>}
      <table>
        <thead><tr><th>{t('Name')}</th><th>{t('Status')}</th><th>{t('Gets around by')}</th><th>{t('Documents')}</th><th>{t('Delivered')}</th><th /></tr></thead>
        <tbody>
          {rows?.map((c) => (
            <tr key={c.id}>
              <td>{c.full_name ?? t('No name')}<div className="muted">{c.phone}</div></td>
              <td>
                <span className="pill">{c.delivery_approved_at ? (c.offers_delivery ? t('Approved') : t('Approved, turned off')) : c.offers_delivery ? t('Waiting for approval') : t('Not approved')}</span>
                {c.delivery_note && <div className="muted">{c.delivery_note}</div>}
              </td>
              <td>{c.transport_mode ? t(TRANSPORT_TEXT[c.transport_mode] ?? c.transport_mode) : ''}<div className="muted">{c.vehicle_text}</div></td>
              <td>{c.documents?.map((d) => <div key={d.id}>{t(DOC_TEXT[d.kind]!)}: {t(DOC_STATUS_TEXT[d.status]!)}</div>) ?? <span className="muted">{t('None')}</span>}</td>
              <td>{c.delivered}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {!c.delivery_approved_at && c.offers_delivery && <button onClick={() => void decide(c, true)}>{t('Approve')}</button>}{' '}
                {(c.delivery_approved_at || c.offers_delivery) && <button style={{ background: '#fff', border: '1px solid #ddd' }} onClick={() => void decide(c, false)}>{c.delivery_approved_at ? t('Stop deliveries') : t('Refuse')}</button>}
              </td>
            </tr>
          ))}
          {rows?.length === 0 && <tr><td colSpan={6} className="muted">{t('No technician has asked to deliver yet.')}</td></tr>}
        </tbody>
      </table>
    </>
  );
}

const MONEY: { key: 'baseCents' | 'perKmCents' | 'mediumCents' | 'largeCents' | 'expressCents' | 'maxValueCents'; label: string }[] = [
  { key: 'baseCents', label: 'Base price' },
  { key: 'perKmCents', label: 'Each extra km' },
  { key: 'mediumCents', label: 'Medium package, added' },
  { key: 'largeCents', label: 'Large package, added' },
  { key: 'expressCents', label: 'Express, added' },
  { key: 'maxValueCents', label: 'Highest package value accepted' },
];
const PLAIN: { key: 'includedKm' | 'returnPercent' | 'maxKm'; label: string }[] = [
  { key: 'includedKm', label: 'Km included in the base price' },
  { key: 'returnPercent', label: 'Return trip, % of the delivery price' },
  { key: 'maxKm', label: 'Longest trip (km)' },
];

function toForm(r: AdminPackageRate): Record<string, string> {
  const d = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2));
  const n = (v: number | null) => (v == null ? '' : String(v));
  return {
    baseCents: d(r.base_cents), perKmCents: d(r.per_km_cents), mediumCents: d(r.medium_cents), largeCents: d(r.large_cents), expressCents: d(r.express_cents),
    maxValueCents: d(r.max_value_cents), includedKm: n(r.included_km), returnPercent: n(r.return_percent), maxKm: n(r.max_km),
  };
}

/** A city uses its own prices if it has some, otherwise its country's. No prices = packages are not offered there. */
function Prices() {
  const [setup, setSetup] = useState<PackageSetup | null>(null);
  const [marketId, setMarketId] = useState('');
  const [form, setForm] = useState<Record<string, string>>({});
  const [active, setActive] = useState(true);
  const [rules, setRules] = useState({ enabled: false, waitMinutes: '5', standardHours: '4' });
  const [msg, setMsg] = useState('');

  const show = useCallback((s: PackageSetup) => {
    setSetup(s);
    setRules({ enabled: s.settings.enabled, waitMinutes: String(s.settings.waitMinutes), standardHours: String(s.settings.standardHours) });
  }, []);
  const pick = useCallback((s: PackageSetup, id: string) => {
    const r = s.rates.find((x) => x.market_id === id);
    if (!r) return;
    const from = r.has_rate ? r : s.rates.find((x) => x.has_rate && x.kind === 'country' && x.country_code === r.country_code) ?? r;
    setMarketId(id);
    setForm(toForm(from));
    setActive(r.has_rate ? r.is_active !== false : true);
  }, []);
  useEffect(() => {
    api.admin.packageSetup().then((s) => {
      show(s);
      pick(s, (s.rates.find((r) => r.has_rate) ?? s.rates[0])?.market_id ?? '');
    }).catch((e) => setMsg((e as Error).message));
  }, [show, pick]);

  if (!setup) return <p className="muted">{msg || t('Loading…')}</p>;
  const market = setup.rates.find((r) => r.market_id === marketId);

  async function save(fn: () => Promise<PackageSetup>) {
    try {
      show(await fn());
      setMsg(t('Saved. New orders use this right away.'));
    } catch (e) {
      setMsg(t('Not saved: {error}', { error: (e as Error).message }));
    }
  }
  function savePrices() {
    const num = (k: string) => Number((form[k] ?? '').replace(',', '.'));
    if ([...MONEY, ...PLAIN].some(({ key }) => !form[key]?.trim() || !Number.isFinite(num(key)) || num(key) < 0)) return setMsg(t('Please fill in every price with a number'));
    const input = {
      isActive: active,
      ...Object.fromEntries(MONEY.map(({ key }) => [key, Math.round(num(key) * 100)])),
      ...Object.fromEntries(PLAIN.map(({ key }) => [key, num(key)])),
    } as unknown as PackageRateInput;
    void save(() => api.admin.savePackageRate(marketId, input));
  }
  const box = { background: '#fff', borderRadius: 12, padding: 18, display: 'grid', gap: 12, marginBottom: 16 } as const;
  const row = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 } as const;
  const input = (key: string, label: string) => (
    <label key={key} style={row}>
      <span>{t(label)}</span>
      <input style={{ width: 110 }} inputMode="decimal" value={form[key] ?? ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );
  return (
    <div style={{ maxWidth: 620 }}>
      {msg && <p>{msg}</p>}
      <section style={box}>
        <strong>{t('Rules everywhere')}</strong>
        <label style={row}><span>{t('Customers can send packages')}</span><input type="checkbox" checked={rules.enabled} onChange={(e) => setRules({ ...rules, enabled: e.target.checked })} /></label>
        <label style={row}><span>{t('Minutes a courier waits when nobody is there')}</span><input style={{ width: 110 }} inputMode="numeric" value={rules.waitMinutes} onChange={(e) => setRules({ ...rules, waitMinutes: e.target.value })} /></label>
        <label style={row}><span>{t('Standard delivery: hours to deliver')}</span><input style={{ width: 110 }} inputMode="numeric" value={rules.standardHours} onChange={(e) => setRules({ ...rules, standardHours: e.target.value })} /></label>
        <div><button onClick={() => void save(() => api.admin.savePackageSettings({ enabled: rules.enabled, waitMinutes: Number(rules.waitMinutes), standardHours: Number(rules.standardHours) }))}>{t('Save rules')}</button></div>
      </section>
      <section style={box}>
        <label style={row}>
          <strong>{t('Prices for')}</strong>
          <select value={marketId} onChange={(e) => pick(setup, e.target.value)} style={{ padding: 10, borderRadius: 10 }}>
            {setup.rates.map((r) => (
              <option key={r.market_id} value={r.market_id}>
                {r.kind === 'country' ? t('{name} (whole country)', { name: r.name }) : `${r.name}, ${r.country_code}`} · {r.currency.toUpperCase()}{r.has_rate ? ' ✓' : ''}
              </option>
            ))}
          </select>
        </label>
        {market && !market.has_rate && <span className="muted">{t('No prices of its own yet. Save to set some, or leave it to use the country prices.')}</span>}
        <label style={row}><span>{t('Offered here')}</span><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /></label>
        {MONEY.map((m) => input(m.key, m.label))}
        {PLAIN.map((m) => input(m.key, m.label))}
        <span className="muted">{t('Before tax. The courier keeps the same share as technicians, plus every cent of the tip.')}</span>
        <div><button onClick={savePrices}>{t('Save prices')}</button></div>
      </section>
    </div>
  );
}
