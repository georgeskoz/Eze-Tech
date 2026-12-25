import type { CaseCategory, SupportCase } from '@eze/client';
import { t } from '@eze/client';

export const CATEGORIES: { value: CaseCategory; label: string }[] = [
  { value: 'booking', label: 'Booking a job' },
  { value: 'payment', label: 'Payment or invoice' },
  { value: 'technician', label: 'About a technician' },
  { value: 'account', label: 'Account or sign-in' },
  { value: 'app', label: 'Problem with the app' },
  { value: 'other', label: 'Other question' },
];
export const categoryText = (c: CaseCategory) => t(CATEGORIES.find((x) => x.value === c)!.label);

/** Who the case is about, as short as we can say it. */
export const caseWho = (c: SupportCase) => c.requester_name ?? c.requester_email ?? c.requester_phone ?? c.contact ?? t('Nobody named');
