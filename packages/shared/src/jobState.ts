import type { JobStatus, UserRole } from './types.js';

/** Allowed job status transitions, and who may trigger each. Mirrors the DB trigger in 0003_dispatch.sql. */
export const JOB_TRANSITIONS: Record<JobStatus, Partial<Record<JobStatus, UserRole[]>>> = {
  draft: { searching: ['customer'], cancelled: ['customer', 'admin'] },
  searching: { offered: ['admin'], expired: ['admin'], cancelled: ['customer', 'admin'] },
  offered: { accepted: ['technician'], searching: ['admin'], expired: ['admin'], cancelled: ['customer', 'admin'] },
  accepted: { en_route: ['technician'], cancelled: ['customer', 'technician', 'admin'] },
  en_route: { arrived: ['technician'], cancelled: ['customer', 'technician', 'admin'] },
  arrived: { in_progress: ['technician'], cancelled: ['customer', 'technician', 'admin'] },
  in_progress: { pending_completion: ['technician'], cancelled: ['admin'] },
  pending_completion: { completed: ['customer', 'admin'], in_progress: ['customer', 'admin'] },
  completed: { paid: ['admin'] },
  paid: { reviewed: ['customer'] },
  reviewed: {},
  cancelled: {},
  expired: {},
};

export function canTransition(from: JobStatus, to: JobStatus, role: UserRole): boolean {
  const roles = JOB_TRANSITIONS[from]?.[to];
  return !!roles && (roles.includes(role) || role === 'admin');
}
