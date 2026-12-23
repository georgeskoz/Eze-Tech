import { dispatchNext, expireOffers, findStalledAutoJobs, type DispatchConfig, type Sql } from '@eze/db';
import type { JobEvent, JobMessageEvent, Notifier, PackageEvent } from './notifier.js';

export interface WorkerOptions {
  tickMs: number;
  sweepEveryTicks: number;
}

/**
 * Dispatch loop:
 *  - LISTEN eze_dispatch: a job started searching or a tech declined -> ring the next best tech now.
 *  - every tick: expire rings past their 30 seconds -> ring the next tech.
 *  - every few ticks: sweep auto jobs still searching (missed notifications, techs that just came online).
 *  - LISTEN eze_job_event: every job status change -> push the technician (ring) or the customer (updates).
 *  - LISTEN eze_job_message: chat message -> push the other person.
 *  - LISTEN eze_package_event: a package step between two statuses (at the drop-off, couldn't deliver).
 * Several workers can run at once: create_job_offer only succeeds while the job is 'searching'.
 */
export class DispatchWorker {
  private timer?: NodeJS.Timeout;
  private ticks = 0;
  private inFlight = new Set<string>();
  private stopped = false;

  constructor(
    private readonly sql: Sql,
    private readonly cfg: DispatchConfig,
    private readonly notifier: Notifier,
    private readonly opts: WorkerOptions = { tickMs: 1000, sweepEveryTicks: 10 },
  ) {}

  async start() {
    await this.sql.listen('eze_dispatch', (jobId) => void this.handle(jobId));
    await this.sql.listen('eze_job_event', (payload) => void this.onJobEvent(payload));
    await this.sql.listen('eze_job_message', (payload) => void this.onJobMessage(payload));
    await this.sql.listen('eze_package_event', (payload) => void this.onPackageEvent(payload));
    this.timer = setInterval(() => void this.tick(), this.opts.tickMs);
    console.log(JSON.stringify({ evt: 'worker_started', ...this.cfg }));
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.sql.end({ timeout: 5 });
  }

  async tick() {
    if (this.stopped) return;
    this.ticks++;
    try {
      const reopened = await expireOffers(this.sql);
      await Promise.all(reopened.map((id) => this.handle(id)));
      if (this.ticks % this.opts.sweepEveryTicks === 0) {
        const stalled = await findStalledAutoJobs(this.sql);
        await Promise.all(stalled.map((id) => this.handle(id)));
      }
    } catch (err) {
      console.error(JSON.stringify({ evt: 'tick_error', message: (err as Error).message }));
    }
  }

  async onJobEvent(payload: string) {
    try {
      await this.notifier.jobEvent(JSON.parse(payload) as JobEvent);
    } catch (err) {
      console.error(JSON.stringify({ evt: 'job_event_error', message: (err as Error).message }));
    }
  }

  async onJobMessage(payload: string) {
    try {
      await this.notifier.jobMessage(JSON.parse(payload) as JobMessageEvent);
    } catch (err) {
      console.error(JSON.stringify({ evt: 'job_message_error', message: (err as Error).message }));
    }
  }

  async onPackageEvent(payload: string) {
    try {
      await this.notifier.packageEvent(JSON.parse(payload) as PackageEvent);
    } catch (err) {
      console.error(JSON.stringify({ evt: 'package_event_error', message: (err as Error).message }));
    }
  }

  async handle(jobId: string) {
    if (this.inFlight.has(jobId) || this.stopped) return;
    this.inFlight.add(jobId);
    try {
      const outcome = await dispatchNext(this.sql, jobId, this.cfg);
      if (outcome.kind === 'rang') await this.notifier.technicianRung(jobId, outcome);
      return outcome;
    } catch (err) {
      console.error(JSON.stringify({ evt: 'dispatch_error', jobId, message: (err as Error).message }));
    } finally {
      this.inFlight.delete(jobId);
    }
  }
}
