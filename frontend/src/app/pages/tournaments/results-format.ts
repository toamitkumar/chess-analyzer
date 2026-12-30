import { Period, ResultRecord } from '../../services/chess-api.service';

/** Dates are stored as 2026.06.05, which Safari cannot read by itself. */
export function formatDates(start: string | null, end?: string | null): string {
  const show = (date: string) => {
    const [year, month, day] = date.split(/[.\-/]/).map(Number);
    return year && month && day ? new Date(year, month - 1, day).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : date;
  };
  if (!start) return 'No date';
  return end && end !== start ? `${show(start)} – ${show(end)}` : show(start);
}

export const formatScore = (record: ResultRecord) => (record.games ? `${record.score} / ${record.games}` : '–');
export const formatChange = (change: number | null | undefined) =>
  change === null || change === undefined ? '–' : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}`;

export const changeTone = (change: number | null | undefined) => (!change ? '' : change > 0 ? 'text-green-700' : 'text-red-700');

/** 2026.06 as June 2026 */
export function formatMonth(month: string): string {
  const [year, number] = month.split('.').map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** Months are shown as 2026.06, and asked for as 2026-06. An empty one is left out. */
export function periodOf(from: string, to: string): Period {
  const month = (value: string) => value.replace('.', '-');
  return { ...(from && { from: month(from) }), ...(to && { to: month(to) }) };
}

export const titleOfClass = (timeClass: string | null) =>
  timeClass ? timeClass.charAt(0).toUpperCase() + timeClass.slice(1) : 'Time control unknown';

/** Nobody writes down blitz moves, so a missing PGN is no gap there. One can still be added on the Upload page. */
export const expectsMoves = (timeClass: string | null | undefined) => timeClass !== 'blitz';
