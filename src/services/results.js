/**
 * Results of a login: every round counts, also rounds without a PGN.
 *
 * Imported tournaments keep each round as chess-results shows it. Tournaments entered
 * the old way have only their games, so there the games are the rounds.
 * Nothing here needs moves; blunders and accuracy are counted elsewhere, per PGN.
 */

const { timeClassOf } = require('./PgnText');

const POINTS = { win: 1, draw: 0.5, loss: 0 };

function outcomeOf(result, color) {
  if (result === '1/2-1/2') return 'draw';
  if (!['1-0', '0-1'].includes(result) || !color) return null;
  return (result === '1-0') === (color === 'white') ? 'win' : 'loss';
}

function roundOfGame(game, index) {
  const white = game.user_color === 'white';
  return {
    round: Number(game.round) || index + 1,
    date: game.date || null,
    opponent: white ? game.black_player : game.white_player,
    opponentRating: Number(white ? game.black_elo : game.white_elo) || null,
    ownRating: Number(white ? game.white_elo : game.black_elo) || null,
    color: game.user_color || null,
    outcome: outcomeOf(game.result, game.user_color),
    played: true,
    gameId: game.id
  };
}

/** Points the ratings predict for him against this opponent (FIDE: a gap counts as 400 at most). */
function expectedScore(round) {
  const gap = Math.max(-400, Math.min(400, round.opponentRating - round.ownRating));
  return 1 / (1 + 10 ** (gap / 400));
}

const isRated = round => Boolean(round.ownRating && round.opponentRating && round.outcome);

function record(rounds) {
  const count = outcome => rounds.filter(round => round.outcome === outcome).length;
  const [wins, draws, losses] = ['win', 'draw', 'loss'].map(count);
  const score = wins * POINTS.win + draws * POINTS.draw;
  // Only where every opponent has a rating; otherwise score and expected would count different rounds
  const expected = rounds.length && rounds.every(isRated)
    ? Math.round(rounds.reduce((sum, round) => sum + expectedScore(round), 0) * 10) / 10 : null;
  return { games: wins + draws + losses, wins, draws, losses, score, expected };
}

/** Byes and forfeits count for the score, but say nothing about how he plays. */
function summarise(rounds) {
  const played = rounds.filter(round => round.played);
  const rated = played.filter(isRated);
  return {
    total: record(rounds),
    white: record(played.filter(round => round.color === 'white')),
    black: record(played.filter(round => round.color === 'black')),
    rated: record(rated),
    higher: record(rated.filter(round => round.opponentRating >= round.ownRating)),
    lower: record(rated.filter(round => round.opponentRating < round.ownRating)),
    withPgn: rounds.filter(round => round.gameId).length,
    played: played.length
  };
}

/** The class of the tournament, or else the one all its games have. Older entries say "standard". */
function classOf(row, games) {
  const own = [...new Set(games.map(game => game.time_class))];
  return timeClassOf(row.event_type) || (own.length === 1 ? own[0] : null) || null;
}

/** Older entries have dates as 2026-05-02. */
const dotted = date => (date ? String(date).replace(/-/g, '.') : null);

/** Newest first. Games without a tournament come as one entry with id null. */
async function loadResults(db, userId) {
  const tournaments = await db.all('SELECT * FROM tournaments WHERE user_id = ?', [userId]);
  const games = await db.all(`
    SELECT id, tournament_id, round, date, time_class, white_player, black_player, white_elo, black_elo, result, user_color
    FROM games WHERE user_id = ? ORDER BY date, id
  `, [userId]);

  const entries = tournaments.map(row => {
    const own = games.filter(game => game.tournament_id === row.id);
    const facts = row.chess_results ? JSON.parse(row.chess_results) : null;
    const player = facts?.player || null;
    const rounds = facts
      ? facts.rounds.map(round => {
        const game = own.find(item => Number(item.round) === round.round);
        // A colour the user settled is kept with the game.
        return { ...round, ownRating: player.rating, color: game?.user_color || round.color, gameId: game?.id || null };
      })
      : own.map(roundOfGame).sort((a, b) => a.round - b.round);
    return {
      id: row.id, name: row.name, startDate: dotted(row.start_date || own[0]?.date), endDate: dotted(row.end_date), location: row.location,
      timeClass: classOf(row, own), chessResultsId: row.chess_results_id || null, player, rounds, results: summarise(rounds)
    };
  });
  const loose = games.filter(game => !game.tournament_id).map(roundOfGame);
  if (loose.length) entries.push({ id: null, name: null, startDate: loose[0].date, timeClass: null, player: null, rounds: loose, results: summarise(loose) });
  return entries.sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
}

/**
 * An extra condition for a query on "games g": only one time class, only one colour, or both.
 * The class of the tournament counts, as on the Tournaments page; 'unknown' stands for none.
 */
async function gameFilter(db, userId, { timeClass = null, color = null } = {}) {
  if (!timeClass && !color) return '';
  const games = await db.all('SELECT id, tournament_id, time_class, user_color FROM games WHERE user_id = ?', [userId]);
  const classes = new Map(timeClass ? (await loadResults(db, userId)).map(entry => [entry.id, entry.timeClass]) : []);
  const classOfGame = game => (game.tournament_id && classes.get(game.tournament_id)) || game.time_class || 'unknown';
  const ids = games
    .filter(game => (!color || game.user_color === color) && (!timeClass || classOfGame(game) === timeClass))
    .map(game => Number(game.id));
  return ids.length ? ` AND g.id IN (${ids.join(', ')})` : ' AND 1 = 0';
}

module.exports = { loadResults, summarise, isRated, gameFilter };
