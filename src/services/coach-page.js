/**
 * The report as one HTML file: no scripts, no fonts or files from elsewhere, so it can be
 * put on any static host or opened from disk. Numbers come from report.js; this only draws them.
 */

const { isBye } = require('./ChessResults');
const { monthName } = require('./report');

const POINTS = { win: '1', draw: '½', loss: '0' };
const RESULT = { win: 'Won', draw: 'Draw', loss: 'Lost' };
const PHASES = { opening: 'Opening, moves 1–10', middlegame: 'Middlegame, moves 11–30', endgame: 'From move 31' };

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const score = record => (record.games ? `${record.score} / ${record.games}` : '–');
const orDash = (value, unit = '') => (value === null || value === undefined ? '–' : `${value}${unit}`);
const change = value => (value === null || value === undefined ? '–' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`);
const colorName = color => (color === 'white' ? 'White' : 'Black');
const classTitle = timeClass => (timeClass ? timeClass[0].toUpperCase() + timeClass.slice(1) : 'Time control unknown');

function dates(start, end) {
  const show = date => {
    const [year, month, day] = date.split('.').map(Number);
    return day ? `${day} ${monthName(`${year}.${month}`).slice(0, 3)} ${year}` : date;
  };
  if (!start) return 'No date';
  return end && end !== start ? `${show(start)} – ${show(end)}` : show(start);
}

const link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;

function table(head, rows, caption) {
  return `<div class="scroll" tabindex="0" role="region" aria-label="${esc(caption)}"><table><thead><tr>${head.map(cell => `<th scope="col">${cell}</th>`).join('')}</tr></thead>
<tbody>${rows.map(([first, ...rest]) => `<tr><th scope="row">${first}</th>${rest.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('\n')}</tbody></table></div>`;
}

/** Months next to each other, oldest first, so that a phone shows a few of them at once. */
function compareMonths(months, withMoves) {
  const row = (label, value) => [label, ...months.map(value)];
  return table(['', ...months.map(month => monthName(month.month))], [
    row('Score', month => `<b>${score(month.results.total)}</b>`),
    row('Predicted by rating', month => (month.results.rated.games ? `${month.results.rated.expected} / ${month.results.rated.games}` : '–')),
    row('Rating', month => orDash(month.rating)),
    row('Rating change', month => change(month.ratingChange)),
    ...(withMoves ? [
      row('Accuracy', month => orDash(month.moves.accuracy, '%')),
      row('Blunders per game', month => orDash(month.moves.blundersPerGame))
    ] : []),
    row('Games with moves', month => `${month.moves.games} of ${month.results.played}`)
  ], 'Month by month');
}

/** One square per round: its colour is the colour he played, its height the opponent's rating. */
function drawRounds(tournament, [low, high], nameOf) {
  const [cell, size, left, height] = [28, 22, 38, 200];
  const rounds = tournament.rounds.filter(round => round.played && round.outcome);
  const width = left + rounds.length * cell + 4;
  const y = rating => 14 + (1 - (rating - low) / (high - low)) * (height - 28);
  const bottom = height + 14;
  const unrated = rounds.some(round => !round.opponentRating);

  const lines = [];
  for (let rating = low; rating <= high; rating += 200) {
    lines.push(`<line x1="${left}" x2="${width}" y1="${y(rating)}" y2="${y(rating)}" class="grid"/><text x="${left - 6}" y="${y(rating) + 4}" class="axis">${rating}</text>`);
  }
  const own = tournament.player?.rating;
  if (own) lines.push(`<line x1="${left}" x2="${width}" y1="${y(own)}" y2="${y(own)}" class="own"/>`);
  if (unrated) lines.push(`<text x="${left - 6}" y="${bottom + 4}" class="axis">none</text>`);

  const squares = rounds.map((round, index) => {
    const x = left + index * cell + 3;
    const top = (round.opponentRating ? y(round.opponentRating) : bottom) - size / 2;
    const text = `Round ${round.round}, ${nameOf(round)}, ${round.opponentRating || 'no rating'}, ${colorName(round.color)}, ${RESULT[round.outcome].toLowerCase()}`;
    const square = `<g class="${round.color === 'white' ? 'white' : 'black'}"><title>${esc(text)}</title><rect x="${x}" y="${top}" width="${size}" height="${size}"/><text x="${x + size / 2}" y="${top + 16}">${POINTS[round.outcome]}</text></g>`;
    return round.game ? `<a href="${esc(round.game.links.lichess)}" target="_blank" rel="noopener noreferrer">${square}</a>` : square;
  });
  const total = unrated ? bottom + 16 : height;
  return `<figure style="width:${width}px"><svg viewBox="0 0 ${width} ${total}" width="${width}" height="${total}" role="group" aria-label="Rounds of ${esc(tournament.name)}">${lines.join('')}${squares.join('')}</svg>
<figcaption>${esc(tournament.name)}<span>${dates(tournament.startDate, tournament.endDate)}</span></figcaption></figure>`;
}

function ratingRange(tournaments) {
  const ratings = tournaments.flatMap(entry => [entry.player?.rating, ...entry.rounds.filter(round => round.played).map(round => round.opponentRating)]).filter(Boolean);
  if (!ratings.length) return [1000, 1200];
  const low = Math.floor(Math.min(...ratings) / 200) * 200;
  return [low, Math.max(low + 200, Math.ceil(Math.max(...ratings) / 200) * 200)];
}

function drawRound(round, nameOf) {
  const { game } = round;
  const facts = [round.played && round.color ? colorName(round.color) : null, game?.opening];
  if (game?.analysed) facts.push(`${game.accuracy}% accuracy`, plural(game.blunders, 'blunder'));
  if (round.played && !game) facts.push('moves not available');
  if (!round.played) facts.push('bye or forfeit');
  const positions = game?.positions.map(position =>
    `<li>${link(position.link, `Move ${position.move}`)}: played <b>${esc(position.played)}</b>, better was <b>${esc(position.better)}</b></li>`).join('');
  return `<li class="round"><span class="points">${POINTS[round.outcome] || '–'}</span><div>
<p class="opponent">${round.round}. ${esc(nameOf(round))}${round.played ? ` (${round.opponentRating || 'no rating'})` : ''}</p>
<p>${facts.filter(Boolean).map(esc).join(', ')}</p>
${positions ? `<ul class="positions">${positions}</ul>` : ''}
${game ? `<p class="links">${link(game.links.lichess, 'Open in Lichess')} ${link(game.links.chessCom, 'Open in Chess.com')}</p>` : ''}</div></li>`;
}

function drawTournament(entry, nameOf, open) {
  const facts = [`Score ${score(entry.results.total)}`];
  if (entry.player?.performance) facts.push(`performance ${entry.player.performance}`);
  if (Number.isFinite(entry.player?.ratingChange)) facts.push(`rating change ${change(entry.player.ratingChange)}`);
  if (entry.moves.games) facts.push(`${entry.moves.accuracy}% accuracy`, `${entry.moves.blundersPerGame} blunders per game`);
  return `<details${open ? ' open' : ''}><summary><strong>${esc(entry.name)}</strong><span>${dates(entry.startDate, entry.endDate)}</span><span>${facts.join(', ')}</span></summary>
<ol class="rounds">${entry.rounds.map(round => drawRound(round, nameOf)).join('\n')}</ol></details>`;
}

/** "6 Nov 2026, round 6" finds the game in the list below without naming the opponent. */
const whenOf = item => `${item.date ? `${dates(item.date)}, ` : ''}round ${item.round}`;

function drawStep(step) {
  return `<li><strong>${esc(step.title)}</strong><p>${esc(step.why)}${step.advice ? ` ${esc(step.advice)} ${link(step.practice.link, step.practice.text)}.` : ''}</p>${step.items.length ? `<ul class="positions">${step.items.map(item => `<li>${link(item.link, whenOf(item))}: ${esc(item.text)}</li>`).join('')}</ul>` : '<p>All examples have been studied.</p>'}</li>`;
}

function drawOpening(opening, tournaments, nameOf) {
  const rounds = tournaments.flatMap(entry => entry.rounds).filter(round => round.game?.opening === opening.name && round.color === opening.color && round.outcome);
  return `<details class="opening"><summary>${esc(opening.name)} as ${colorName(opening.color)}: ${plural(rounds.length, 'game')}</summary><ul class="positions">${rounds.map(round =>
    `<li>${link(round.game.links.lichess, whenOf(round))}: ${RESULT[round.outcome].toLowerCase()} against ${esc(nameOf(round))} (${round.opponentRating || 'no rating'})</li>`).join('')}</ul></details>`;
}

function drawClass(part, nameOf, first) {
  const { results, moves } = part;
  const range = ratingRange(part.tournaments);
  const oldestFirst = [...part.tournaments].reverse();
  const splits = [['White', results.white, part.byColor[0]], ['Black', results.black, part.byColor[1]], ['Higher-rated opponents', results.higher, part.byOpponent[0]], ['Lower-rated opponents', results.lower, part.byOpponent[1]]];
  const sections = [
    `<h2>${classTitle(part.timeClass)}: ${results.total.score} from ${plural(results.total.games, 'round')}</h2>
<div class="chart">${oldestFirst.map(entry => drawRounds(entry, range, nameOf)).join('\n')}</div>
<p class="key"><span class="swatch white"></span> played White <span class="swatch black"></span> played Black <span class="rule"></span> his rating. The higher the square, the stronger the opponent.${moves.games ? ' Select a square to open the game in Lichess.' : ''}</p>`,
    `<h3>What stands out</h3>${part.findings.length ? `<ul class="findings">${part.findings.map(text => `<li>${esc(text)}</li>`).join('')}</ul>` : '<p>Nothing yet. A pattern is only named when it rests on at least 5 games.</p>'}`,
    ...(part.nextSteps.length ? [`<h3>What to work on next</h3><ol class="steps">${part.nextSteps.map(drawStep).join('\n')}</ol>`] : []),
    `<h3>Month by month</h3>${part.charts.length ? `<div class="trends">${part.charts.map(chart => `<figure><figcaption>${chart.title}</figcaption>${chart.svg}</figure>`).join('')}</div>` : ''}${compareMonths([...part.months].reverse(), moves.games > 0)}`,
    `<div class="pair"><div><h3>By colour and opponent</h3>${table(['', 'Score', 'Predicted', ...(moves.games ? ['Blunders per game'] : [])], splits.map(([name, record, figures]) => [name, score(record), orDash(record.expected), ...(moves.games ? [orDash(figures.blundersPerGame)] : [])]), 'By colour and opponent')}</div>
${moves.games ? `<div><h3>By phase of the game</h3>${table(['', 'Accuracy', 'Blunders', 'Games'], part.phases.map(phase => [PHASES[phase.phase], orDash(phase.accuracy, '%'), phase.blunders, phase.games]), 'By phase of the game')}</div>` : ''}</div>`,
    `<h3>Tournaments and games</h3>${part.tournaments.map((entry, index) => drawTournament(entry, nameOf, first && index === 0)).join('\n')}`
  ];
  if (part.openings.length) {
    sections.push(`<h3>Openings</h3>${table(['Opening', 'Colour', 'Score', 'Accuracy', 'Blunders per game'],
      part.openings.map(opening => [esc(opening.name), colorName(opening.color), score(opening.results), orDash(opening.moves.accuracy, '%'), orDash(opening.moves.blundersPerGame)]), 'Openings')}
${part.openings.map(opening => drawOpening(opening, part.tournaments, nameOf)).join('\n')}`);
  }
  return `<section>${sections.join('\n')}</section>`;
}

const STYLE = `
:root{--ink:#17231c;--soft:#55635a;--line:#d5dcd6;--board:#3e6b4c;--buff:#f1e6c1;--pen:#1d4f9f;color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.5 "Avenir Next",Avenir,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-variant-numeric:tabular-nums}
header{background:var(--board);color:#fff}
header>div,main,footer{max-width:66rem;margin:0 auto;padding:0 1.25rem}
header>div{padding-top:2rem;padding-bottom:1.75rem}
h1{font-size:clamp(2rem,6vw,3.25rem);line-height:1.05;letter-spacing:-.02em;font-weight:700;margin:0 0 .75rem}
header p{margin:0;max-width:44rem;font-size:1.05rem}
h2{font-size:1.6rem;line-height:1.2;letter-spacing:-.01em;margin:2.5rem 0 1rem}
h3{font-size:1.15rem;margin:2.5rem 0 .75rem}
p{margin:0}
a{color:var(--pen);text-underline-offset:.2em}
:focus-visible{outline:3px solid var(--pen);outline-offset:2px}
.chart{display:flex;flex-wrap:wrap;gap:1.5rem 1.75rem}
figure{margin:0;max-width:100%}
svg{display:block;max-width:100%;height:auto}
figcaption{padding-left:38px;font-size:.875rem;line-height:1.35;font-weight:600}
figcaption span{display:block;font-weight:400;color:var(--soft)}
.grid{stroke:var(--line)}
.own{stroke:var(--pen);stroke-width:2}
.axis{font-size:11px;text-anchor:end;fill:var(--soft)}
.chart g text{font-size:15px;font-weight:700;text-anchor:middle}
.chart g rect{stroke:var(--ink)}
.white rect{fill:var(--buff)}.white text{fill:var(--ink)}
.black rect{fill:var(--board)}.black text{fill:#fff}
svg a:focus-visible rect{stroke:var(--pen);stroke-width:3}
.key{margin-top:1rem;font-size:.875rem;color:var(--soft)}
.swatch{display:inline-block;width:.85em;height:.85em;border:1px solid var(--ink);vertical-align:-.08em;margin-left:.5em}
.swatch:first-child{margin-left:0}
.swatch.white{background:var(--buff)}.swatch.black{background:var(--board)}
.rule{display:inline-block;width:1.4em;height:2px;background:var(--pen);vertical-align:.25em;margin-left:.5em}
.findings{margin:0;padding-left:1.1rem;max-width:44rem}
.findings li{margin-bottom:.4rem}
.steps{margin:0;padding-left:1.4rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:1.25rem 2.5rem}
.trends{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1.25rem 1.5rem;margin-bottom:1.25rem}
.trends figcaption{padding:0}
details.opening{margin-top:-1px;border-color:var(--line)}
.opening summary{padding:.6rem 0}
.opening ul{padding-bottom:.75rem}
.scroll{overflow-x:auto}
table{border-collapse:collapse;min-width:100%}
th,td{padding:.5rem .75rem;text-align:right;white-space:nowrap;border-bottom:1px solid var(--line);font-weight:400}
thead th{color:var(--soft);font-size:.875rem;white-space:normal;vertical-align:bottom;border-bottom-color:var(--ink)}
th:first-child{text-align:left;padding-left:0;white-space:normal}
tbody th{position:sticky;left:0;background:#fff}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));gap:0 2.5rem}
.pair th,.pair td{padding-left:.4rem;padding-right:.4rem}
.pair th:first-child{padding-left:0}
details{border-top:1px solid var(--ink)}
details:last-of-type{border-bottom:1px solid var(--ink)}
summary{padding:.85rem 0;cursor:pointer}
summary span{display:block;color:var(--soft);font-size:.9375rem}
.rounds{list-style:none;margin:0;padding:0 0 .75rem}
.round{display:grid;grid-template-columns:2.25rem 1fr;gap:.9rem;padding:.75rem 0;border-top:1px solid var(--line)}
.points{font-size:1.5rem;font-weight:700;line-height:1.1;text-align:center}
.opponent{font-weight:600}
.positions{margin:.35rem 0;padding-left:1.1rem}
.positions a,.links a{display:inline-block;padding:.15rem 0}
.links a{margin-right:1.25rem}
footer{margin-top:3rem;padding-bottom:3rem;color:var(--soft);font-size:.875rem}
footer p{max-width:44rem;margin-bottom:.5rem}
@media (max-width:30rem){th,td{padding-left:.4rem;padding-right:.4rem}}
@media print{.scroll{overflow:visible}header{color:var(--ink);background:none}}`;

/** @param hideOpponents leaves opponents' names out; their ratings stay */
function renderCoachPage(report, { hideOpponents = false } = {}) {
  // A forfeit has an opponent too, a bye has none
  const nameOf = round => (hideOpponents && !isBye(round.opponent) ? 'Opponent' : round.opponent);
  const months = [...new Set(report.classes.flatMap(part => part.months.map(month => month.month)))].sort();
  const rounds = report.classes.reduce((sum, part) => sum + part.results.total.games, 0);
  const analysed = report.classes.reduce((sum, part) => sum + part.moves.games, 0);
  const tournaments = report.classes.reduce((sum, part) => sum + part.tournaments.length, 0);
  const period = months.length ? (months.length > 1 ? `, ${monthName(months[0])} to ${monthName(months.at(-1))}` : `, ${monthName(months[0])}`) : '';
  // Classical, rapid and blitz have ratings of their own
  const ratings = report.classes.map(part => [part.months.find(month => month.rating)?.rating, classTitle(part.timeClass).toLowerCase()])
    .filter(([rating]) => rating).map(([rating, title]) => `${rating} in ${title}`).join(', ');
  const name = report.player?.name || 'Tournament results';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(name)}, tournament results</title>
<style>${STYLE}</style>
</head>
<body>
<header><div><h1>${esc(name)}</h1>
<p>${plural(rounds, 'round')} in ${plural(tournaments, 'tournament')}${period}.${ratings ? ` Latest rating: ${ratings}.` : ''} Results count every round.${analysed ? ` Accuracy, blunders and openings come from the ${plural(analysed, 'game')} whose moves were available.` : ''}</p></div></header>
<main>
${report.classes.map((part, index) => drawClass(part, nameOf, index === 0)).join('\n')}
</main>
<footer>
<p>Results, ratings and rating changes are from chess-results.com. Moves were checked with the Stockfish engine.</p>
<p>A blunder is a move that costs at least 15 percentage points of winning chances, or allows a forced mate in a game that was not lost yet. Up to three are listed per game; the link opens the position before the move.</p>
<p>Accuracy is worked out from the average loss per move. It is useful for comparing these games with each other, not with the accuracy shown by Lichess or Chess.com. By phase, it is the average over the games that got that far.</p>
<p>“Predicted by rating” is the score the two ratings lead one to expect; it covers only opponents with a rating. A tournament counts in the month it started. With fewer than 5 games, a difference says little; such months have a hollow point in the charts.</p>
<p>“What to work on next” is chosen by fixed rules from these numbers. It says where to look, not why it happened. Three pawns ahead is the engine's count, which a player at the board may not have seen.</p>
</footer>
</body>
</html>
`;
}

module.exports = { renderCoachPage };
