export function validAppointmentRange(start: Date, end: Date): boolean {
  return Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) && end > start;
}

export function overlaps(startA: Date, endA: Date, startB: Date, endB: Date): boolean {
  return startA < endB && endA > startB;
}

export function appointmentDuration(start: Date, end: Date): number | null {
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  return Number.isInteger(minutes) && minutes >= 15 && minutes <= 240 && minutes % 15 === 0 ? minutes : null;
}

export function fitsTherapistSchedule(start: Date, end: Date, schedules: Array<{ weekday: number; startTime: string; endTime: string; active: boolean }>, timeZone = process.env.CLINIC_TIME_ZONE || 'Europe/Paris'): boolean {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return false;
  const parts = (date: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  const begins = parts(start), finishes = parts(end);
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  if (begins.weekday !== finishes.weekday || start.toLocaleDateString('en-CA', { timeZone }) !== end.toLocaleDateString('en-CA', { timeZone })) return false;
  const startMinutes = Number(begins.hour) * 60 + Number(begins.minute);
  const endMinutes = Number(finishes.hour) * 60 + Number(finishes.minute);
  return schedules.some((s) => s.active && s.weekday === weekdays[begins.weekday] && s.startTime < s.endTime &&
    startMinutes >= Number(s.startTime.slice(0, 2)) * 60 + Number(s.startTime.slice(3)) &&
    endMinutes <= Number(s.endTime.slice(0, 2)) * 60 + Number(s.endTime.slice(3)));
}
