import { batchEntries, batchLabels, queueEntries, queueEntry } from '../utils/queue';
import { ApplicationStatus, JobApplication } from '../types';

const NOW = new Date('2026-11-20T12:00:00Z');

function app(status: ApplicationStatus, moves: [ApplicationStatus | undefined, ApplicationStatus, string][]): JobApplication {
  const history = moves.map(([oldStatus, newStatus, changedAt], i) => ({
    id: `h${i}`, applicationId: 'a1', oldStatus, newStatus, changedAt,
  }));
  return { id: 'a1', status, history } as unknown as JobApplication;
}

describe('queueEntry', () => {
  it('puts a draft in the queue', () => {
    expect(queueEntry(app('Shortlisted', []), NOW)?.state).toBe('todo');
  });

  it('keeps a recently sent draft as sent, whatever happened next', () => {
    const a = app('Rejected', [['Shortlisted', 'Applied', '2026-11-18T10:00:00'], ['Applied', 'Rejected', '2026-11-19T10:00:00']]);
    expect(queueEntry(a, NOW)).toMatchObject({ state: 'sent', movedAt: '2026-11-18T10:00:00' });
  });

  it('shows a draft set aside as skip', () => {
    expect(queueEntry(app('Rejected', [['Shortlisted', 'Rejected', '2026-11-18T10:00:00']]), NOW)?.state).toBe('skip');
  });

  it('returns an undone skip to the queue', () => {
    const a = app('Shortlisted', [['Shortlisted', 'Rejected', '2026-11-18T10:00:00'], ['Rejected', 'Shortlisted', '2026-11-18T11:00:00']]);
    expect(queueEntry(a, NOW)?.state).toBe('todo');
  });

  it('drops drafts that left the queue more than two weeks ago', () => {
    expect(queueEntry(app('Applied', [['Shortlisted', 'Applied', '2026-10-01T10:00:00']]), NOW)).toBeNull();
  });

  it('ignores applications that never were drafts', () => {
    expect(queueEntries([app('Applied', [[undefined, 'Applied', '2026-11-18T10:00:00']])], NOW)).toEqual([]);
  });
});

describe('Not Applying', () => {
  it('shows a draft set aside with the new status as skip', () => {
    const a = app('Not Applying', [['Shortlisted', 'Not Applying', '2026-11-18T10:00:00']]);
    expect(queueEntry(a, NOW)?.state).toBe('skip');
  });

  it('returns it to the queue when brought back', () => {
    const a = app('Shortlisted', [['Shortlisted', 'Not Applying', '2026-11-18T10:00:00'], ['Not Applying', 'Shortlisted', '2026-11-18T11:00:00']]);
    expect(queueEntry(a, NOW)?.state).toBe('todo');
  });
});

describe('batchEntries', () => {
  const tagged = (status: ApplicationStatus, moves: [ApplicationStatus | undefined, ApplicationStatus, string][], batch = '2026-10-02') =>
    ({ ...app(status, moves), batch, appliedDate: '2026-10-03' } as JobApplication);

  it('ignores the 14-day window', () => {
    const a = tagged('Applied', [['Shortlisted', 'Applied', '2026-10-03T10:00:00']]);
    expect(batchEntries([a], '2026-10-02')).toMatchObject([{ state: 'sent', movedAt: '2026-10-03T10:00:00' }]);
    expect(queueEntries([a], NOW)).toEqual([]);
  });

  it('takes only the chosen batch', () => {
    const a = tagged('Shortlisted', []);
    expect(batchEntries([a], '2026-10-06')).toEqual([]);
  });

  it('counts a backfilled application with no Shortlisted step as sent on its applied date', () => {
    const a = tagged('Rejected', [[undefined, 'Applied', '2026-10-03T10:00:00'], ['Applied', 'Rejected', '2026-10-20T10:00:00']]);
    expect(batchEntries([a], '2026-10-02')).toMatchObject([{ state: 'sent', movedAt: '2026-10-03' }]);
  });

  it('shows Not Applying and drafts set aside as skip', () => {
    const a = tagged('Not Applying', [['Shortlisted', 'Not Applying', '2026-10-04T10:00:00']]);
    expect(batchEntries([a], '2026-10-02')[0].state).toBe('skip');
  });

  it('keeps a rejection after sending as sent', () => {
    const a = tagged('Rejected', [['Shortlisted', 'Applied', '2026-10-03T10:00:00'], ['Applied', 'Rejected', '2026-10-09T10:00:00']]);
    expect(batchEntries([a], '2026-10-02')[0].state).toBe('sent');
  });
});

describe('batchLabels', () => {
  it('lists recorded and tagged labels once, newest first', () => {
    const apps = [{ batch: '2026-11-19b' }, { batch: '2026-11-24' }, {}] as unknown as JobApplication[];
    expect(batchLabels(apps, ['2026-11-19', '2026-11-24'])).toEqual(['2026-11-24', '2026-11-19b', '2026-11-19']);
  });
});
