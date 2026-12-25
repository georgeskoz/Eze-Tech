'use client';
import { t } from '@eze/client';
import type { ReactNode } from 'react';
import { setLang, useLang } from '@/lib/lang';

/** Line icons (24 x 24), drawn with the current text colour. */
const PATHS = {
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  briefcase: 'M4 8h16v11H4zM9 8V5h6v3',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5',
  people: 'M9 11.500a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 19.500c.5-3.2 2.9-5 6-5s5.5 1.8 6 5M16 5a3.5 3.5 0 0 1 0 6.500M17.5 14.800c2 .7 3.2 2.3 3.5 4.7',
  shield: 'M12 3.500l7 2.500v5.500c0 4.3-2.8 7.3-7 9-4.2-1.7-7-4.7-7-9V6zM9 12l2.2 2.200L15.2 10',
  flag: 'M6 21V4M6 5h12l-2.5 4L18 13H6',
  card: 'M3.5 6h17v12h-17zM3.5 10h17M7 14.500h4',
  tag: 'M4 4h8l8.5 8.5-8 8L4 12zM8 8h.01',
  bulb: 'M9.5 17.500h5M10.5 20.500h3M8.7 14.500A6 6 0 1 1 15.3 14.500c-.6.6-.8 1.2-.8 3h-5c0-1.8-.2-2.4-.8-3z',
  doc: 'M6 3.500h8l4 4v13H6zM14 3.500v4h4M9 12h6M9 16h6',
  out: 'M10 5H5v14h5M20 12H9.500M13 8.500L9.5 12l3.5 3.5',
  search: 'M11 17.500a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4 4',
  pin: 'M12 21s6.5-6 6.5-11a6.5 6.5 0 1 0-13 0c0 5 6.5 11 6.5 11zM12 12.300a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.600z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  warning: 'M12 4l9 16H3zM12 10v4.500M12 17.300h.01',
  clock: 'M12 20.500a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7.500V12l3 2',
  upload: 'M12 15.500V4M7.5 8.500L12 4l4.5 4.500M5 19.500h14',
  retry: 'M19.5 6v4.500H15M4.5 18v-4.500H9M18.5 10A7 7 0 0 0 6 8.500M5.5 14A7 7 0 0 0 18 15.5',
  chat: 'M4 5h16v11H11l-4.500 4v-4H4zM8 9h8M8 12.500h5',
  send: 'M20.5 4L3.5 10.500l6.500 3 3 6.500zM10 13.500L20.5 4',
  chart: 'M4 20h16M7 20v-6M12 20V6M17 20v-9',
  plus: 'M12 5v14M5 12h14',
  spark: 'M12 4l1.8 6.200L20 12l-6.2 1.800L12 20l-1.8-6.200L4 12l6.2-1.800z',
  wrench: 'M14.5 9.500L6 18l-1.5-1.5 8.5-8.500a4 4 0 0 1 5-4.500l-2.3 2.3.3 2 2 .300L20.3 6a4 4 0 0 1-5.8 3.500z',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <span className="mark"><Icon name="wrench" size={24} /></span>
      <span><strong>Eze-Tech</strong><small>ADMIN</small></span>
    </div>
  );
}

/** EN / FR switch. */
export function LangSwitch() {
  const lang = useLang();
  return (
    <div className="langs" role="group" aria-label={t('Language')}>
      {(['en', 'fr'] as const).map((l) => (
        <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>
      ))}
    </div>
  );
}

/** Page title, one line under it, and buttons on the right (the language switch is always last). */
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="head">
      <div style={{ minWidth: 0, flex: '1 1 320px' }}>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="row">{children}<LangSwitch /></div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; text: string }[] }) {
  return (
    <div className="row">
      {options.map((o) => <button key={o.value} className="tab" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.text}</button>)}
    </div>
  );
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="search">
      <Icon name="search" size={20} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

export type Tone = 'grey' | 'blue' | 'yellow' | 'red' | 'green';
export const Pill = ({ tone = 'grey', children }: { tone?: Tone; children: ReactNode }) => <span className={`pill ${tone}`}>{children}</span>;

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return <div className="stat"><div className="label">{label}</div><b>{value}</b>{note && <div className="muted small">{note}</div>}</div>;
}

/** Photo, or the person's initials. */
export function Avatar({ name, url, size = 48, mint }: { name: string | null | undefined; url?: string | null; size?: number; mint?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img className="avatar" src={url} alt={t('Selfie')} width={size} height={size} />;
  const initials = (name ?? '').split(/\s+/).filter(Boolean).map((w) => w[0]!.toUpperCase());
  return (
    <div className={`avatar${mint ? ' mint' : ''}`} style={{ width: size, height: size, fontSize: size * 0.34 }} aria-hidden="true">
      {initials.length > 1 ? initials[0]! + initials[initials.length - 1]! : initials[0] ?? '?'}
    </div>
  );
}

const TONES: Record<string, Tone> = {
  searching: 'red', offered: 'yellow', accepted: 'blue', en_route: 'blue', arrived: 'blue', in_progress: 'yellow', pending_completion: 'yellow',
  completed: 'green', paid: 'green', reviewed: 'green', expired: 'red',
  // payments
  authorized: 'blue', captured: 'green', failed: 'red', refunded: 'yellow', partially_refunded: 'yellow', waiting: 'yellow', done: 'green',
  // payouts
  sent: 'green', not_charged: 'grey',
  // technicians and documents
  pending_review: 'yellow', approved: 'green', suspended: 'red', rejected: 'red', submitted: 'yellow', accepted_doc: 'green',
};
export const toneOf = (status: string): Tone => TONES[status] ?? 'grey';

/** Downloads rows as a CSV file that opens in Excel or Google Sheets. */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    // A name or note typed by a customer must never run as a formula in the spreadsheet.
    const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '');
    return `"${s.replace(/"/g, '""')}"`;
  };
  const blob = new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${new Date().toLocaleDateString('en-CA')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
