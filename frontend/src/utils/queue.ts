import { JobApplication } from '../types';
import { effectiveHistory } from './stages';

// Where a draft stands in the apply queue. A draft waits in Shortlisted until it
// is sent (Shortlisted -> Applied) or set aside (Shortlisted -> Not Applying,
// never counted as sent; drafts set aside earlier went to Rejected). Sent and set-aside drafts stay on the page for
// a while after the move, so a batch can be worked through and reviewed.
export type QueueState = 'todo' | 'sent' | 'skip';

export const QUEUE_WINDOW_DAYS = 14;

export interface QueueEntry {
  app: JobApplication;
  state: QueueState;
  movedAt?: string; // when it left Shortlisted
}

export function queueEntry(app: JobApplication, now: Date = new Date()): QueueEntry | null {
  if (app.status === 'Shortlisted') return { app, state: 'todo' };
  const left = effectiveHistory(app).find(h => h.oldStatus === 'Shortlisted');
  if (!left) return null;
  const since = now.getTime() - QUEUE_WINDOW_DAYS * 86_400_000;
  if (new Date(left.changedAt).getTime() < since) return null;
  if (left.newStatus === 'Applied') return { app, state: 'sent', movedAt: left.changedAt };
  if ((left.newStatus === 'Not Applying' || left.newStatus === 'Rejected') && app.status === left.newStatus) {
    return { app, state: 'skip', movedAt: left.changedAt };
  }
  return null;
}

export function queueEntries(apps: JobApplication[], now: Date = new Date()): QueueEntry[] {
  return apps.map(a => queueEntry(a, now)).filter((e): e is QueueEntry => e !== null);
}

// One batch (a scrape -> rank -> apply run, tagged on each application as
// `batch`). The 14-day window doesn't apply: a batch stays viewable. A draft
// that never had a Shortlisted step (created straight as Applied by a
// backfill) counts as sent from its applied date.
export function batchEntry(app: JobApplication, label: string): QueueEntry | null {
  if (app.batch !== label) return null;
  if (app.status === 'Shortlisted') return { app, state: 'todo' };
  const left = effectiveHistory(app).find(h => h.oldStatus === 'Shortlisted');
  if (app.status === 'Not Applying' || (app.status === 'Rejected' && left?.newStatus === 'Rejected')) {
    return { app, state: 'skip', movedAt: left?.changedAt };
  }
  return { app, state: 'sent', movedAt: left?.newStatus === 'Applied' ? left.changedAt : app.appliedDate };
}

export function batchEntries(apps: JobApplication[], label: string): QueueEntry[] {
  return apps.map(a => batchEntry(a, label)).filter((e): e is QueueEntry => e !== null);
}

// Batch labels newest first: "2026-11-24" before "2026-11-19b" before "2026-11-19".
export function batchLabels(apps: JobApplication[], recorded: string[]): string[] {
  const all = new Set<string>(recorded);
  apps.forEach(a => { if (a.batch) all.add(a.batch); });
  return Array.from(all).sort().reverse();
}

// Positive stages: someone replied or moved the application forward.
const POSITIVE = new Set(['Replied', 'Phone Screen', 'Technical Round 1', 'Technical Round 2', 'Final Round', 'Offer']);
export const isPositive = (app: JobApplication) => POSITIVE.has(app.status);
