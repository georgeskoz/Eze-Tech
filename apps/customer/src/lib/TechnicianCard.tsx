import type { Job, Tracking } from '@eze/client';
import { t } from '@eze/client';
import { Text, View } from 'react-native';
import { Avatar, Body, Card, Stars, Stat, UI } from '@/lib/ui';

/** Who is coming, their rating, and while they drive over, how far away they are. */
export function TechnicianCard({ job, tracking }: { job: Job; tracking: Tracking | null }) {
  const tech = tracking?.technician;
  if (!tech) return null;
  const live = tracking?.live;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={tech.name} uri={tech.avatarUrl} size={60} soft />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: UI.ink }}>{tech.name ?? t('Your technician')}</Text>
          <Stars avg={tech.ratingAvg} count={tech.ratingCount} />
          <Text style={{ fontSize: 15, color: UI.muted }}>{t('{n} jobs done', { n: tech.jobsCompleted })}</Text>
        </View>
      </View>
      {live && live.etaMinutes != null && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat label={t('Arrives in')} value={t('{n} min', { n: live.etaMinutes })} />
          {live.distanceKm != null ? <Stat label={t('Distance')} value={`${live.distanceKm} km`} /> : null}
        </View>
      )}
      {job.delivery_mode === 'onsite' && job.status === 'accepted' && !live && <Body muted>{t('Location appears once they head your way.')}</Body>}
      {job.delivery_mode === 'remote' && ['accepted', 'in_progress'].includes(job.status) && <Body muted>{t('Remote support: they will connect with you shortly.')}</Body>}
    </Card>
  );
}
