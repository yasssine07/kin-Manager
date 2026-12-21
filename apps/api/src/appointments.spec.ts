import { overlaps, validAppointmentRange } from './appointments';

describe('appointment time rules', () => {
  const at = (hour:number, minute=0) => new Date(2026,0,1,hour,minute);
  it('accepts a positive range and rejects invalid dates and reversed ranges', () => {
    expect(validAppointmentRange(at(9),at(10))).toBe(true);
    expect(validAppointmentRange(at(10),at(9))).toBe(false);
    expect(validAppointmentRange(new Date(Number.NaN),at(10))).toBe(false);
  });
  it('treats adjacent appointments as non-overlapping and intersecting ranges as conflicts', () => {
    expect(overlaps(at(9),at(10),at(10),at(11))).toBe(false);
    expect(overlaps(at(9),at(10,30),at(10),at(11))).toBe(true);
  });
});
