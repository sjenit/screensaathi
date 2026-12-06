import { describeEntry, fmtDuration, fmtMs, fmtNumber, fmtPercent, humanize, median } from './format';

describe('console format', () => {
  it('formats numbers with a dash for missing values', () => {
    expect(fmtMs(642.4)).toBe('642 ms');
    expect(fmtMs(null)).toBe('–');
    expect(fmtPercent(0.667)).toBe('67%');
    expect(fmtPercent(undefined)).toBe('–');
    expect(fmtNumber(1.456, 1)).toBe('1.5');
  });

  it('formats durations from epoch seconds', () => {
    expect(fmtDuration(1000, 1125)).toBe('2:05');
    expect(fmtDuration(1000, null)).toBe('–');
  });

  it('computes medians with the same nearest-rank formula as the side panel', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([100, 200, 300, 400])).toBe(200); // shared fixture: median 200, p90 400
    expect(median([640, 710, 820, 1350])).toBe(710);
    expect(median([])).toBeNull();
    expect(median(undefined)).toBeNull();
  });

  it('humanizes keys and audit entries', () => {
    expect(humanize('gst_registration_change')).toBe('Gst registration change');
    expect(describeEntry({ action_id: 'a1', status: 'approved', via: 'voice', evidence: 'haan' })).toBe('approved · voice · “haan”');
  });
});
