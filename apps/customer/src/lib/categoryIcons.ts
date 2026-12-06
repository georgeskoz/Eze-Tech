import type { IconName } from '@/lib/ui';

const ICONS: Record<string, IconName> = {
  'hardware-repair': 'hardware-chip-outline',
  'software-repair': 'code-working-outline',
  networking: 'wifi-outline',
  'cyber-security': 'shield-checkmark-outline',
  'web-development': 'globe-outline',
  'mobile-apps': 'phone-portrait-outline',
  freelancers: 'briefcase-outline',
  'phones-tablets': 'tablet-portrait-outline',
  'smart-home-tv': 'tv-outline',
  printers: 'print-outline',
  'data-recovery': 'server-outline',
  'cloud-email': 'cloud-outline',
};

/** Icon for each service category (same set as the technician app).*/
export const categoryIcon = (slug: string): IconName => ICONS[slug] ?? 'build-outline';
