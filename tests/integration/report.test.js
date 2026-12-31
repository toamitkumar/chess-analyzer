/** Months, findings and the coach page, from stored rounds and moves. All names are invented. */
const { getDatabase } = require('../../src/models/database');
const GameStorageService = require('../../src/services/GameStorageService');
const { buildReport, findings } = require('../../src/services/report');
const { renderCoachPage } = require('../../src/services/coach-page');

const userId = `report-${process.pid}-${Date.now()}`;
const MOVES = ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4'];
let db, juneId;

const round = (n, color, outcome, opponentRating, more = {}) => ({ round: n, opponent: `Rival ${n}`, opponentRating, color, outcome, played: true, ...more });

async function tournament(name, timeClass, date, player, rounds) {
  const { id } = await db.insertTournament({ name, eventType: timeClass, startDate: date, endDate: date, userId });
  await db.run('UPDATE tournaments SET chess_results = ?, chess_results_id = ? WHERE id = ?', [JSON.stringify({ player: { name: 'Example, Player', ...player }, rounds }), `${name}-${userId}`, id]);
  return id;
}

async function game(tournamentId, n, color, loss, blunderAt) {
  const pgn = `[Event "${userId} ${tournamentId} ${n}"]\n\n1. e4 c5 2. Nf3 d6 3. d4 cxd4 *`;
  const { id } = await db.insertGame({ whitePlayer: 'A', blackPlayer: 'B', result: '1-0', date: '2026.06.05', tournamentId, userId, userColor: color }, pgn);
  await db.run('UPDATE games SET round = ? WHERE id = ?', [String(n), id]);
  await new GameStorageService(db, {}).storeAnalysisData(id, MOVES.map((move, i) => ({
    move_number: i + 1, move, best_move: 'a3', evaluation: 0, centipawn_loss: (i % 2 === 0) === (color === 'white') ? loss : 400,
    is_blunder: i + 1 === blunderAt, fen_before: `x ${i % 2 ? 'b' : 'w'} - - 0 1`,
    categorization: i + 1 === blunderAt ? { phase: 'opening', tactical_theme: 'lost_material', blunder_severity: 'major', difficulty_level: 2 } : null
  })), color);
}

beforeAll(async () => {
  db = getDatabase();
  await db.initialize();
  await db.run('INSERT INTO users (id, email) VALUES (?, ?)', [userId, `${userId}@example.test`]);
  juneId = await tournament('June <Open>', 'classical', '2026.06.05', { rating: 1500, ratingChange: -10 }, [
    round(1, 'white', 'win', 1500), round(2, 'black', 'loss', 1500), round(3, 'white', 'win', 1500),
    round(4, 'black', 'loss', 1500), round(5, 'white', 'draw', null), round(6, null, 'win', null, { opponent: 'bye', played: false }),
    round(7, 'white', 'win', 1600, { played: false })
  ]);
  await game(juneId, 1, 'white', 20, 5);
  await game(juneId, 2, 'black', 40, 1); // the blunder is the opponent's
  await tournament('September Open', 'classical', '2026.09.03', { rating: 1490, ratingChange: 30 }, [
    ...[1, 2, 3].map(n => round(n, 'white', 'win', 1490)), ...[4, 5, 6].map(n => round(n, 'black', 'loss', 1490))
  ]);
  await tournament('Blitz night', 'blitz', '2026.09.10', { rating: 1400, ratingChange: null }, [round(1, 'white', 'win', 1400)]);
  await tournament('Nobody came', 'classical', '2026.10.01', {}, []);
});

test('months are kept apart by time class, and a month without PGNs still has its results', async () => {
  const { classes, months } = await buildReport(db, userId);
  expect(months).toEqual(['2026.09', '2026.06']);
  expect(classes.map(part => [part.timeClass, part.months.map(m => m.month)])).toEqual([['classical', ['2026.09', '2026.06']], ['blitz', ['2026.09']]]);
  const [september, june] = classes[0].months;
  expect(september).toMatchObject({ rating: 1490, ratingChange: 30, results: { total: { score: 3, games: 6, expected: 3 } }, moves: { games: 0, accuracy: null, blundersPerGame: null } });
  // the bye and the forfeit count for the score; only the four rated rounds can be predicted
  expect(june).toMatchObject({ results: { total: { score: 4.5, games: 7, expected: null }, rated: { games: 4, expected: 2 }, played: 5 }, moves: { games: 2, blundersPerGame: 0.5 } });
  expect(classes[1].months[0].ratingChange).toBeNull();
});

test('only his own moves and blunders count', async () => {
  const [first, second] = (await buildReport(db, userId)).classes[0].tournaments[1].rounds.map(r => r.game);
  expect(first).toMatchObject({ analysed: true, moves: 3, loss: 60, blunders: 1, causes: { lost_material: 1 } });
  expect(second).toMatchObject({ moves: 3, loss: 120, blunders: 0, causes: {}, positions: [] });
  // half-move 5 is White's third move; the link shows the position after 4 half-moves
  expect(first.positions).toEqual([{ id: expect.any(Number), studied: false, move: 3, phase: 'opening', cause: 'lost_material', played: 'd4', better: 'a3', loss: 20, link: `https://lichess.org/analysis/pgn/${MOVES.join('_')}?color=white#4` }]);
  expect(first.links.chessCom).toBe('https://www.chess.com/analysis?pgn=e4%20c5%20Nf3%20d6%20d4%20cxd4');
});

test('findings carry their numbers and need at least 5 games', async () => {
  const { classes } = await buildReport(db, userId);
  expect(classes[0].findings).toEqual(['Scores more with White: 5.5 from 6 as White, 0 from 5 as Black.']);
  expect(classes[1].findings).toEqual([]);
});

describe('findings from the moves', () => {
  const none = { games: 0, score: 0, expected: null };
  const month = (name, blundersPerGame, games = 6) => ({ month: name, moves: { games, blundersPerGame } });
  const find = (months, byColor = [{ games: 0 }, { games: 0 }], phases = []) =>
    findings({ results: { total: none, white: none, black: none, higher: none, lower: none }, openings: [], months, byColor, phases });
  test('a run of months in one direction is told from its start', () => {
    expect(find([month('2026.11', 0.7), month('2026.09', 0.9), month('2026.06', 1.2)])).toEqual(['Fewer blunders per game than in June 2026: 1.2, then 0.9, then 0.7.']);
    // September was the turning point, so June is left out
    expect(find([month('2026.11', 1.4), month('2026.09', 0.9), month('2026.06', 1.2)])).toEqual(['More blunders per game than in September 2026: 0.9, then 1.4.']);
  });
  test('small steps and months with few games say nothing', () => {
    expect(find([month('2026.11', 0.7), month('2026.09', 0.9)])).toEqual([]);
    expect(find([month('2026.11', 0.2, 4), month('2026.09', 1.9)])).toEqual([]);
  });
  test('colours and phases', () => {
    const phases = [0, 15, 8].map((blunders, i) => ({ phase: ['opening', 'middlegame', 'endgame'][i], games: 6, blunders }));
    expect(find([], [{ games: 5, blundersPerGame: 0.5 }, { games: 5, blundersPerGame: 1.3 }], phases)).toEqual([
      'Of 23 blunders, none came in the first 10 moves, 15 in moves 11 to 30 and 8 after that.', 'Fewer blunders per game as White than as Black: 0.5 and 1.3.'
    ]);
  });
});

test('a period leaves out the other months, but still lists them', async () => {
  const report = await buildReport(db, userId, { from: '2026.09', to: '2026.09' });
  expect(report.months).toEqual(['2026.09', '2026.06']);
  expect(report.classes.flatMap(part => part.tournaments.map(t => t.name))).toEqual(['September Open', 'Blitz night']);
});

test('older entries: other date form, "standard", and a class known only from the games', async () => {
  const old = `${userId}-old`;
  await db.run('INSERT INTO users (id, email) VALUES (?, ?)', [old, `${old}@example.test`]);
  const add = async (name, eventType, startDate, timeClass) => {
    const { id } = await db.insertTournament({ name, eventType, startDate, endDate: startDate, userId: old });
    const { id: gameId } = await db.insertGame({ whitePlayer: 'A', blackPlayer: 'B', result: '1-0', date: '2026.05.02', tournamentId: id, userId: old, userColor: 'white' }, `[Event "${old} ${name}"]\n\n1. e4 *`);
    await db.run('UPDATE games SET time_class = ? WHERE id = ?', [timeClass, gameId]);
  };
  await add('Old standard', 'standard', '2026-05-02', null);
  await add('Hidden rapid', null, '2026.05.03', 'rapid');
  await add('Hidden blitz', null, '2026.05.04', 'blitz');
  const { classes } = await buildReport(db, old, { from: '2026.05' });
  expect(Object.fromEntries(classes.map(part => [part.timeClass, part.months.map(m => m.month)]))).toEqual({ classical: ['2026.05'], rapid: ['2026.05'], blitz: ['2026.05'] });
});

describe('coach page', () => {
  test('is one closed file: nothing is loaded, nothing runs, search engines stay out', async () => {
    const html = renderCoachPage(await buildReport(db, userId));
    expect(html).not.toMatch(/<script|<link|<img|@import|url\(/i);
    expect(html).toContain('noindex');
    expect(html).toContain('June &lt;Open&gt;');
    expect(html).not.toContain('<Open>');
    expect(html).toContain('Example, Player');
    expect(html).not.toMatch(/undefined|NaN|\[object|>null</);
    // the three classical months with a rating draw a line; one month of blitz does not
    expect(html.match(/aria-label="Rating: [^"]*"/g)).toEqual(['aria-label="Rating: Jun 2026 1500, Sep 2026 1490"']);
  });
  test('a topic shows its advice and the puzzles; a topic without them shows neither', async () => {
    const report = await buildReport(db, userId);
    const item = { date: null, round: 1, link: 'https://lichess.org/x', text: 'move 5' };
    report.classes[0].nextSteps = [
      { title: 'Lost material', why: '6 of 11 blunders.', advice: 'Check first.', practice: { text: 'Puzzles', link: 'https://lichess.org/training/hangingPiece' }, items: [item] },
      { title: 'For the coach', why: '5 of 11 blunders.', items: [item] }
    ];
    const html = renderCoachPage(report);
    expect(html).toContain('<p>6 of 11 blunders. Check first. <a href="https://lichess.org/training/hangingPiece" target="_blank" rel="noopener noreferrer">Puzzles</a>.</p>');
    expect(html).toContain('<p>5 of 11 blunders.</p>');
  });
  test('can leave out the opponents', async () => {
    const report = await buildReport(db, userId);
    expect(renderCoachPage(report)).toContain('Rival 2');
    const hidden = renderCoachPage(report, { hideOpponents: true });
    expect(hidden).not.toContain('Rival'); // also not the forfeit
    expect(hidden).toContain('6. bye');
  });
  test('another login sees nothing of it', async () => {
    expect((await buildReport(db, 'someone-else')).classes).toEqual([]);
  });
});
