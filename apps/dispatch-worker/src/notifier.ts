import type { DispatchOutcome } from '@eze/db';

/**
 * Where ringing pushes and customer updates go. Phase 2 replaces LogNotifier with Expo push / FCM high-priority
 * (Android full-screen ring) and APNs time-sensitive + Live Activity (iOS).
 */
export interface Notifier {
  technicianRung(jobId: string, outcome: Extract<DispatchOutcome, { kind: 'rang' }>): Promise<void>;
  customerNoTechFound(jobId: string): Promise<void>;
}

export class LogNotifier implements Notifier {
  async technicianRung(jobId: string, o: Extract<DispatchOutcome, { kind: 'rang' }>) {
    console.log(JSON.stringify({ evt: 'ring', jobId, offerId: o.offer.id, technicianId: o.offer.technician_id, expiresAt: o.offer.expires_at }));
  }
  async customerNoTechFound(jobId: string) {
    console.log(JSON.stringify({ evt: 'no_tech_found', jobId }));
  }
}
