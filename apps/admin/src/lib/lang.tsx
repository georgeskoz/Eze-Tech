'use client';
import { i18n, t, type AdminPackageRow, type Lang } from '@eze/client';
import { type ReactNode, useEffect, useSyncExternalStore } from 'react';

const KEY = 'eze.admin.lang';

/** Current admin language (English or Quebec French); pages re-render when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(i18n.subscribe, i18n.get, () => 'en');
}

export function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang);
  i18n.set(lang);
}

/** Starts in the saved language, else the browser's; shows the EN/FR switch on every page. */
export function LangRoot({ children }: { children: ReactNode }) {
  useEffect(() => {
    const saved = localStorage.getItem(KEY);
    i18n.set(saved === 'fr' || saved === 'en' ? saved : navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en');
  }, []);
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang === 'fr' ? 'fr-CA' : 'en-CA';
    document.title = t('Eze Tech Admin');
  }, [lang]);
  return (
    <div key={lang}>
      <div style={{ position: 'fixed', top: 10, right: 12, display: 'flex', gap: 4, zIndex: 10 }} aria-label={t('Language')}>
        {(['en', 'fr'] as const).map((l) => (
          <button key={l} onClick={() => setLang(l)}
            style={{ padding: '4px 10px', fontSize: 13, background: lang === l ? 'var(--yellow)' : '#fff', border: '1px solid #ddd' }}>
            {l === 'en' ? 'EN' : 'FR'}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

/** Job statuses as people read them. */
export const JOB_STATUS_TEXT: Record<string, string> = {
  draft: 'Draft',
  searching: 'Looking for a technician',
  offered: 'Ringing a technician',
  accepted: 'Accepted',
  en_route: 'On the way',
  arrived: 'Arrived',
  in_progress: 'Work in progress',
  pending_completion: 'Waiting for customer to confirm',
  completed: 'Completed',
  paid: 'Paid',
  reviewed: 'Paid and rated',
  cancelled: 'Cancelled',
  expired: 'No technician found',
};
export const jobStatus = (s: string) => t(JOB_STATUS_TEXT[s] ?? s);

/** The same statuses, for a package. */
export const PACKAGE_STATUS_TEXT: Record<string, string> = {
  draft: 'Card not added yet',
  searching: 'Looking for a courier',
  offered: 'Ringing a courier',
  accepted: 'Courier found',
  en_route: 'Courier going to the pickup',
  arrived: 'Courier at the pickup',
  in_progress: 'On the way to the drop-off',
  cancelled: 'Cancelled',
  expired: 'No courier was available',
};
export function packageStatus(p: Pick<AdminPackageRow, 'status' | 'outcome' | 'failed_at' | 'at_dropoff_at'>): string {
  if (p.outcome) return p.outcome === 'delivered' ? t('Delivered') : t('Returned');
  if (p.status === 'in_progress' && p.failed_at) return t('Coming back to the pickup address');
  if (p.status === 'in_progress' && p.at_dropoff_at) return t('Courier at the drop-off');
  return t(PACKAGE_STATUS_TEXT[p.status] ?? p.status);
}

export const TECH_STATUS_TEXT: Record<string, string> = {
  pending_review: 'Waiting for review',
  approved: 'Approved',
  suspended: 'Suspended',
  rejected: 'Changes needed',
};
export const techStatus = (s: string) => t(TECH_STATUS_TEXT[s] ?? s);

/** What happened on the customer's card for a job. */
export const PAY_STATUS_TEXT: Record<string, string> = {
  unpaid: 'Card not added yet',
  requires_payment: 'Card not added yet',
  authorized: 'Held on card',
  captured: 'Charged',
  released: 'Hold released (nothing charged)',
  failed: 'Charge failed',
  refunded: 'Refunded',
  partially_refunded: 'Partly refunded',
};
