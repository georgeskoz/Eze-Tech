import type { Job, Tracking } from '@eze/client';
import { BRAND } from '@eze/client';
import { Text, View } from 'react-native';

/** Who is coming, their rating, and while they drive over, how far away they are. */
export function TechnicianCard({ job, tracking }: { job: Job; tracking: Tracking | null }) {
  const t = tracking?.technician;
  if (!t) return null;
  const live = tracking?.live;
  return (
    <View style={{ backgroundColor: BRAND.surface, borderRadius: 16, padding: 16, gap: 6, borderWidth: 1, borderColor: '#E5E5E0' }}>
      <Text style={{ fontSize: 18, fontWeight: '700' }}>{t.name ?? 'Your technician'}</Text>
      <Text>
        ★ {t.ratingAvg != null ? t.ratingAvg.toFixed(1) : 'New'} ({t.ratingCount} {t.ratingCount === 1 ? 'review' : 'reviews'}) · {t.jobsCompleted} jobs done
      </Text>
      {live && live.etaMinutes != null && (
        <Text style={{ fontSize: 22, fontWeight: '800', color: BRAND.green }}>
          About {live.etaMinutes} min away{live.distanceKm != null ? ` · ${live.distanceKm} km` : ''}
        </Text>
      )}
      {job.delivery_mode === 'onsite' && job.status === 'accepted' && !live && <Text>Location appears once they head your way.</Text>}
      {job.delivery_mode === 'remote' && ['accepted', 'in_progress'].includes(job.status) && <Text>Remote support: they will connect with you shortly.</Text>}
    </View>
  );
}
