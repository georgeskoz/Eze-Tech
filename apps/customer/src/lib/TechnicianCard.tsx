import type { Job, Tracking } from '@eze/client';
import { BRAND, t } from '@eze/client';
import { Text, View } from 'react-native';

/** Who is coming, their rating, and while they drive over, how far away they are. */
export function TechnicianCard({ job, tracking }: { job: Job; tracking: Tracking | null }) {
  const tech = tracking?.technician;
  if (!tech) return null;
  const live = tracking?.live;
  return (
    <View style={{ backgroundColor: BRAND.surface, borderRadius: 16, padding: 16, gap: 6, borderWidth: 1, borderColor: '#E5E5E0' }}>
      <Text style={{ fontSize: 18, fontWeight: '700' }}>{tech.name ?? t('Your technician')}</Text>
      <Text>
        ★ {tech.ratingAvg != null ? tech.ratingAvg.toFixed(1) : t('New')} ({tech.ratingCount} {tech.ratingCount === 1 ? t('review') : t('reviews')}) · {t('{n} jobs done', { n: tech.jobsCompleted })}
      </Text>
      {live && live.etaMinutes != null && (
        <Text style={{ fontSize: 22, fontWeight: '800', color: BRAND.green }}>
          {t('About {n} min away', { n: live.etaMinutes })}{live.distanceKm != null ? ` · ${live.distanceKm} km` : ''}
        </Text>
      )}
      {job.delivery_mode === 'onsite' && job.status === 'accepted' && !live && <Text>{t('Location appears once they head your way.')}</Text>}
      {job.delivery_mode === 'remote' && ['accepted', 'in_progress'].includes(job.status) && <Text>{t('Remote support: they will connect with you shortly.')}</Text>}
    </View>
  );
}
