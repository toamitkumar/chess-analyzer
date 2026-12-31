/**
 * Everything the Tournaments page and the coach page show: months, tournaments,
 * openings, phases, and the positions worth looking at.
 *
 * Results count every round. Accuracy, blunders, openings and phases need the moves,
 * so they always come with the number of games they are based on.
 */

const { Chess } = require('chess.js');
const { loadResults, summarise, isRated } = require('./results');
const AccuracyCalculator = require('../models/accuracy-calculator');
const { phaseOfHalfMove, phaseStats } = require('../models/game-phase');
const openingDetector = require('../models/opening-detector');
const { nextSteps } = require('./next-steps');
const { trendCharts } = require('./trend-chart');

const PHASES = ['opening', 'middlegame', 'endgame'];
const POSITIONS_PER_GAME = 3;
const MIN_GAMES = 5; // below this, a difference says little
const AHEAD = 300; // hundredths of a pawn: winning by the engine's count
const round1 = value => Math.round(value * 10) / 10;

/** Links that open a game elsewhere. Lichess can start at a half-move, Chess.com cannot. */
function gameLinks(moves, color, halfMove = null) {
  return {
    lichess: `https://lichess.org/analysis/pgn/${encodeURIComponent(moves.join('_'))}?color=${color}${halfMove === null ? '' : `#${halfMove}`}`,
    chessCom: `https://www.chess.com/analysis?pgn=${encodeURIComponent(moves.join(' '))}`
  };
}

/** Lichess at the position before a half-move; null when the PGN cannot be read. */
function linkBefore(pgn, color, halfMove) {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn || '');
  } catch {
    return null;
  }
  const moves = chess.history();
  return moves.length ? gameLinks(moves, color, halfMove - 1).lichess : null;
}

/**
 * The last position in which he was clearly winning; null if there was none.
 * Evaluations are stored from White's side (ADR 006).
 */
function winningUntil(rows, moves, color) {
  const last = rows.findLast(row => row.evaluation * (color === 'white' ? 1 : -1) >= AHEAD);
  if (!last) return null;
  return {
    // The move after it is the one that let the advantage go
    move: Math.ceil((last.move_number + 1) / 2),
    atEnd: last.move_number === moves.length,
    link: gameLinks(moves, color, last.move_number).lichess
  };
}

/** { [gameId]: opening, links, own move totals, phases, positions } for the games with a PGN */
async function loadGames(db, userId) {
  const games = await db.all('SELECT id, user_color, pgn_content FROM games WHERE user_id = ?', [userId]);
  const analysis = await db.all(`
    SELECT a.game_id, a.move_number, a.evaluation, a.centipawn_loss, a.is_blunder FROM analysis a
    JOIN games g ON g.id = a.game_id WHERE g.user_id = ? ORDER BY a.game_id, a.move_number
  `, [userId]);
  const blunders = await db.all(`
    SELECT bd.id, bd.learned, bd.game_id, bd.move_number, bd.player_move, bd.best_move, bd.centipawn_loss, bd.tactical_theme FROM blunder_details bd
    JOIN games g ON g.id = bd.game_id
    WHERE g.user_id = ? AND bd.player_color = g.user_color AND bd.is_blunder = TRUE ORDER BY bd.centipawn_loss DESC
  `, [userId]);
  const byGame = rows => rows.reduce((map, row) => map.set(row.game_id, [...(map.get(row.game_id) || []), row]), new Map());
  const analysisOf = byGame(analysis);
  const blundersOf = byGame(blunders);

  const result = new Map();
  for (const game of games) {
    const chess = new Chess();
    try {
      chess.loadPgn(game.pgn_content || '');
    } catch {
      continue;
    }
    const moves = chess.history();
    if (!moves.length || !game.user_color) continue;
    const rows = analysisOf.get(game.id) || [];
    const own = rows.filter(row => row.move_number % 2 === (game.user_color === 'white' ? 1 : 0));
    const mistakes = blundersOf.get(game.id) || [];
    result.set(game.id, {
      opening: openingDetector.detect(game.pgn_content)?.name || null,
      links: gameLinks(moves, game.user_color),
      analysed: own.length > 0,
      moves: own.length,
      loss: own.reduce((sum, row) => sum + (row.centipawn_loss || 0), 0),
      blunders: own.filter(row => row.is_blunder).length,
      accuracy: own.length ? AccuracyCalculator.calculateAccuracy(own.reduce((sum, row) => sum + (row.centipawn_loss || 0), 0) / own.length) : null,
      phases: phaseStats(own, game.user_color),
      winningUntil: winningUntil(rows, moves, game.user_color),
      // of every blunder; the positions below are only the costliest
      causes: mistakes.reduce((counts, row) => ({ ...counts, [row.tactical_theme]: (counts[row.tactical_theme] || 0) + 1 }), {}),
      positions: mistakes.slice(0, POSITIONS_PER_GAME).sort((a, b) => a.move_number - b.move_number).map(row => ({
        id: row.id,
        studied: Boolean(row.learned),
        move: Math.ceil(row.move_number / 2),
        phase: phaseOfHalfMove(row.move_number),
        cause: row.tactical_theme,
        played: row.player_move,
        better: row.best_move,
        loss: row.centipawn_loss,
        // the position before his move
        link: gameLinks(moves, game.user_color, row.move_number - 1).lichess
      }))
    });
  }
  return result;
}

/** Move figures over several games; every move weighs the same. */
function moveFigures(games) {
  const analysed = games.filter(game => game?.analysed);
  const total = key => analysed.reduce((sum, game) => sum + game[key], 0);
  return {
    games: analysed.length,
    accuracy: analysed.length ? AccuracyCalculator.calculateAccuracy(total('loss') / total('moves')) : null,
    blundersPerGame: analysed.length ? round1(total('blunders') / analysed.length) : null
  };
}

/** A tournament belongs to the month it started in: its rating change cannot be split. */
const monthOf = entry => (entry.startDate || '').slice(0, 7);
const monthsWith = entries => [...new Set(entries.map(monthOf))].filter(month => /^\d{4}\.\d{2}$/.test(month));

function months(entries) {
  return monthsWith(entries).map(month => {
    const own = entries.filter(entry => monthOf(entry) === month);
    const changes = own.map(entry => entry.player?.ratingChange);
    return {
      month,
      tournaments: own.length,
      results: summarise(own.flatMap(entry => entry.rounds)),
      rating: own.find(entry => entry.player?.rating)?.player.rating ?? null, // newest first
      ratingChange: changes.every(Number.isFinite) ? round1(changes.reduce((sum, change) => sum + change, 0)) : null,
      moves: moveFigures(own.flatMap(entry => entry.rounds.map(round => round.game)))
    };
  });
}

function openings(rounds) {
  const groups = new Map();
  for (const round of rounds.filter(item => item.game?.opening && item.outcome)) {
    const key = `${round.game.opening}|${round.color}`;
    groups.set(key, [...(groups.get(key) || []), round]);
  }
  return [...groups].map(([key, own]) => {
    const [name, color] = key.split('|');
    return { name, color, results: summarise(own).total, moves: moveFigures(own.map(round => round.game)) };
  }).sort((a, b) => b.results.games - a.results.games || a.name.localeCompare(b.name));
}

function phases(rounds) {
  const games = rounds.map(round => round.game).filter(game => game?.analysed);
  return PHASES.map(phase => {
    const reached = games.filter(game => game.phases[phase].accuracy !== null);
    return {
      phase,
      games: reached.length,
      accuracy: reached.length ? Math.round(reached.reduce((sum, game) => sum + game.phases[phase].accuracy, 0) / reached.length) : null,
      blunders: reached.reduce((sum, game) => sum + game.phases[phase].blunders, 0)
    };
  });
}

/** Plain statements by fixed rules, each with the numbers behind it. They describe, they do not explain. */
function findings({ results, months: list, openings: names, phases: parts, byColor }) {
  const found = [];
  const share = record => record.score / record.games;
  const { white, black, higher, lower } = results;
  if (white.games >= MIN_GAMES && black.games >= MIN_GAMES && Math.abs(share(white) - share(black)) >= 0.15) {
    const better = share(white) > share(black) ? 'White' : 'Black';
    found.push(`Scores more with ${better}: ${white.score} from ${white.games} as White, ${black.score} from ${black.games} as Black.`);
  }
  for (const [record, name] of [[lower, 'lower-rated'], [higher, 'higher-rated']]) {
    if (record.games < MIN_GAMES || record.expected === null || Math.abs(record.score - record.expected) < 1) continue;
    found.push(`Against ${name} opponents he scored ${record.score} from ${record.games}, ${record.score > record.expected ? 'more' : 'less'} than the ${record.expected} his rating predicts.`);
  }
  const known = parts.filter(part => part.games >= MIN_GAMES);
  if (known.length > 1) {
    const worst = known.reduce((a, b) => (b.accuracy < a.accuracy ? b : a));
    const best = known.reduce((a, b) => (b.accuracy > a.accuracy ? b : a));
    if (best.accuracy - worst.accuracy >= 5) {
      found.push(`Least accurate in the ${worst.phase}: ${worst.accuracy}%, compared with ${best.accuracy}% in the ${best.phase}.`);
    }
  }
  const all = parts.reduce((sum, part) => sum + part.blunders, 0);
  if (all >= 2 * MIN_GAMES && parts[0].games >= MIN_GAMES) {
    const [first, middle, late] = parts.map(part => part.blunders || 'none');
    found.push(`Of ${all} blunders, ${first} came in the first 10 moves, ${middle} in moves 11 to 30 and ${late} after that.`);
  }
  const [withWhite, withBlack] = byColor;
  if (withWhite.games >= MIN_GAMES && withBlack.games >= MIN_GAMES && Math.abs(withWhite.blundersPerGame - withBlack.blundersPerGame) >= 0.3) {
    found.push(`${withWhite.blundersPerGame > withBlack.blundersPerGame ? 'More' : 'Fewer'} blunders per game as White than as Black: ${withWhite.blundersPerGame} and ${withBlack.blundersPerGame}.`);
  }
  // The latest month, back to where the direction last changed
  const run = [];
  for (const month of list.filter(item => item.moves.games >= MIN_GAMES)) {
    const direction = (from, to) => Math.sign(to.moves.blundersPerGame - from.moves.blundersPerGame);
    if (run.length > 1 && direction(run.at(-1), month) !== direction(run[0], run[1])) break;
    run.push(month);
  }
  const values = run.map(month => month.moves.blundersPerGame).reverse();
  if (values.length > 1 && Math.abs(values.at(-1) - values[0]) >= 0.3) {
    found.push(`${values.at(-1) < values[0] ? 'Fewer' : 'More'} blunders per game than in ${monthName(run.at(-1).month)}: ${values.join(', then ')}.`);
  }
  const frequent = names.filter(opening => opening.results.games >= MIN_GAMES);
  for (const opening of frequent) {
    if (Math.abs(share(opening.results) - share(results.total)) < 0.15) continue;
    found.push(`${share(opening.results) > share(results.total) ? 'Above' : 'Below'} his average in the ${opening.name} as ${opening.color === 'white' ? 'White' : 'Black'}: ${opening.results.score} from ${opening.results.games}.`);
  }
  return found;
}

function monthName(month) {
  const [year, number] = month.split('.').map(Number);
  return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][number - 1]} ${year}`;
}

/** @param from, to months as 2026.06, both included */
async function buildReport(db, userId, { from = null, to = null } = {}) {
  const games = await loadGames(db, userId);
  const all = (await loadResults(db, userId)).filter(entry => entry.id && entry.rounds.length);
  const entries = all
    .filter(entry => (!from || monthOf(entry) >= from) && (!to || monthOf(entry) <= to))
    .map(entry => ({ ...entry, rounds: entry.rounds.map(round => ({ ...round, game: games.get(round.gameId) || null })) }))
    .map(entry => ({ ...entry, moves: moveFigures(entry.rounds.map(round => round.game)) }));

  const classes = [...new Set(entries.map(entry => entry.timeClass))].map(timeClass => {
    const tournaments = entries.filter(entry => entry.timeClass === timeClass);
    const rounds = tournaments.flatMap(entry => entry.rounds);
    const part = {
      timeClass, tournaments, results: summarise(rounds), months: months(tournaments),
      openings: openings(rounds), phases: phases(rounds), moves: moveFigures(rounds.map(round => round.game)),
      byColor: ['white', 'black'].map(color => moveFigures(rounds.filter(round => round.color === color).map(round => round.game))),
      byOpponent: [true, false].map(higher => moveFigures(rounds.filter(round => isRated(round) && round.opponentRating >= round.ownRating === higher).map(round => round.game)))
    };
    return { ...part, findings: findings(part), nextSteps: nextSteps({ rounds, results: part.results }), charts: trendCharts(part.months) };
  }).sort((a, b) => b.results.total.games - a.results.total.games);

  return { player: entries.find(entry => entry.player)?.player || null, months: monthsWith(all), classes };
}

module.exports = { buildReport, findings, gameLinks, linkBefore, monthName };
