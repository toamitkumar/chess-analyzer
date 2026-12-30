/**
 * Small line charts of the months, one per measure, as SVG text. The app and the coach page
 * both show them. They hold only numbers and fixed words, never text from outside.
 */

const MIN_GAMES = 5;
const [WIDTH, HEIGHT, LEFT, RIGHT, TOP, BOTTOM] = [300, 165, 28, 28, 30, 118];
const [MONTH_WIDTH, VALUE_WIDTH] = [52, 42]; // room one label needs
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const signed = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`;
const MEASURES = [
  { title: 'Rating', value: month => month.rating, games: () => MIN_GAMES },
  {
    title: 'Points above or below the prediction', show: signed, zero: true, games: month => month.results.rated.games,
    value: month => (month.results.rated.games ? Math.round((month.results.rated.score - month.results.rated.expected) * 10) / 10 : null)
  },
  { title: 'Blunders per game', value: month => month.moves.blundersPerGame, games: month => month.moves.games, zero: true },
  { title: 'Accuracy', value: month => month.moves.accuracy, show: value => `${value}%`, games: month => month.moves.games }
];

const serial = month => {
  const [year, number] = month.split('.').map(Number);
  return year * 12 + number - 1;
};
const nameOf = (month, long) => `${NAMES[serial(month) % 12]} ${long ? month.slice(0, 4) : `’${month.slice(2, 4)}`}`;

function draw({ title, value, show = String, zero = false, games }, months) {
  const points = months.map(month => ({ month: month.month, value: value(month), few: games(month) < MIN_GAMES })).filter(point => point.value !== null && point.value !== undefined);
  if (points.length < 2) return null;
  const values = points.map(point => point.value).concat(zero ? [0] : []);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const [first, last] = [serial(points[0].month), serial(points.at(-1).month)];
  // Months lie at their true distance: a pause shows as a gap
  const x = month => Math.round(LEFT + (serial(month) - first) / (last - first) * (WIDTH - LEFT - RIGHT));
  const y = number => Math.round(high === low ? (TOP + BOTTOM) / 2 : BOTTOM - (number - low) / (high - low) * (BOTTOM - TOP));
  // At a low point both lines rise from it, so the number goes below
  const labelY = index => {
    const [before, point, after] = [points[index - 1], points[index], points[index + 1]];
    return before && after && before.value > point.value && after.value > point.value ? y(point.value) + 21 : y(point.value) - 10;
  };
  // The first and last month come first, then those with room. The tooltip still has every value.
  const order = [...new Set([0, points.length - 1, ...points.keys()])];
  const roomFor = overlaps => order.reduce((kept, index) => (kept.some(other => overlaps(index, other)) ? kept : [...kept, index]), []);
  const apart = (a, b) => Math.abs(x(points[a].month) - x(points[b].month));
  const named = roomFor((a, b) => apart(a, b) < MONTH_WIDTH);
  const valued = roomFor((a, b) => apart(a, b) < VALUE_WIDTH && Math.abs(labelY(a) - labelY(b)) < 16);

  const marks = points.map((point, index) => {
    const [px, py] = [x(point.month), y(point.value)];
    const text = `${valued.includes(index) ? `<text x="${px}" y="${labelY(index)}" text-anchor="middle" font-size="15" font-weight="600" fill="currentColor" stroke="var(--chart-surface, #fff)" stroke-width="4" paint-order="stroke">${show(point.value)}</text>` : ''}
${named.includes(index) ? `<text x="${px}" y="${HEIGHT - 8}" text-anchor="middle" font-size="13" fill="currentColor" opacity=".7">${nameOf(point.month)}</text>` : ''}`;
    return `<g><title>${nameOf(point.month, true)}: ${show(point.value)}${point.few ? `, fewer than ${MIN_GAMES} games` : ''}</title><circle cx="${px}" cy="${py}" r="12" fill="transparent"/>
<circle cx="${px}" cy="${py}" r="4.5" fill="${point.few ? 'var(--chart-surface, #fff)' : 'var(--pen, currentColor)'}" stroke="var(--pen, currentColor)" stroke-width="2"/>${text}</g>`;
  }).join('');
  const summary = points.map(point => `${nameOf(point.month, true)} ${show(point.value)}`).join(', ');
  return {
    title,
    svg: `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${title}: ${summary}" style="max-width:100%;height:auto">
${zero ? `<line x1="0" x2="${WIDTH}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" opacity=".25"/>` : ''}<polyline points="${points.map(point => `${x(point.month)},${y(point.value)}`).join(' ')}" fill="none" stroke="var(--pen, currentColor)" stroke-width="2" stroke-linejoin="round"/>${marks}</svg>`
  };
}

/** @param months newest first, as in the report */
const trendCharts = months => MEASURES.map(measure => draw(measure, [...months].reverse())).filter(Boolean);

module.exports = { trendCharts };
