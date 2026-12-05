export type UserRole = 'customer' | 'technician' | 'admin';

export const JOB_STATUSES = [
  'draft',
  'searching',
  'offered',
  'accepted',
  'en_route',
  'arrived',
  'in_progress',
  'pending_completion',
  'completed',
  'paid',
  'reviewed',
  'cancelled',
  'expired',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const OFFER_STATUSES = ['ringing', 'accepted', 'declined', 'expired', 'withdrawn'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export type MatchMode = 'customer_pick' | 'auto';
export type DeliveryMode = 'onsite' | 'remote';
/** Payments are by card in the app only. Technicians never collect cash. */
export const PAYMENT_METHODS = ['card'] as const;

export interface TechCandidate {
  technicianId: string;
  /** 0..1 share of the job's required skills the tech has (weighted by proficiency). */
  skillFit: number;
  /** Estimated minutes to arrive (0 for remote support). */
  etaMinutes: number;
  ratingAvg: number | null;
  ratingCount: number;
  /** 0..1 accepted / (accepted + declined + expired) over recent offers. */
  acceptanceRate: number | null;
  /** 0..1 completed / accepted over recent jobs. */
  completionRate: number | null;
  /** Minutes since the tech last received an offer; used for the fairness boost. */
  minutesSinceLastOffer: number | null;
}

export interface ScoredCandidate extends TechCandidate {
  score: number;
  breakdown: {
    skill: number;
    eta: number;
    rating: number;
    reliability: number;
    price: number;
    fairnessBoost: number;
  };
}
