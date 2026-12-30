/** The numbers behind Insights and the trends, from stored moves to the answer. */
const { getDatabase } = require('../../src/models/database');
const { phaseOfHalfMove, phaseStats } = require('../../src/models/game-phase');
const Migration023 = require('../../src/models/migrations/023_fill_phase_stats');
const GameStorageService = require('../../src/services/GameStorageService');
const InsightsService = require('../../src/services/InsightsService');
const DashboardService = require('../../src/services/DashboardService');
const BlunderService = require('../../src/services/BlunderService');
const blunderController = require('../../src/api/controllers/blunder.controller');

describe('phases', () => {
  test.each([[1, 'opening'], [20, 'opening'], [21, 'middlegame'], [60, 'middlegame'], [61, 'endgame']])(
    'half-move %i is the %s', (halfMove, phase) => expect(phaseOfHalfMove(halfMove)).toBe(phase));
  test('only his moves count, and a phase not reached has no accuracy', () => {
    const stats = phaseStats([{ move_number: 1, centipawn_loss: 30, is_blunder: 1 }, { move_number: 2, centipawn_loss: 300, is_blunder: 1 }], 'white');
    expect(stats.opening).toEqual({ accuracy: 90, blunders: 1, moves: 1 });
    expect(stats.endgame.accuracy).toBeNull();
  });
});

describe('insights and trends', () => {
  const userId = `trends-${process.pid}-${Date.now()}`;
  let db, dashboard, insights;

  const facts = (rating, rounds) => JSON.stringify({ player: { rating }, rounds });
  const round = (n, outcome) => ({ round: n, opponent: `Rival ${n}`, opponentRating: 1500, color: 'white', outcome, played: true });

  async function tournament(name, timeClass, date, rating, rounds) {
    const { id } = await db.insertTournament({ name, eventType: timeClass, startDate: date, endDate: date, userId });
    await db.run('UPDATE tournaments SET chess_results = ?, chess_results_id = ? WHERE id = ?', [facts(rating, rounds), `${name}-${userId}`, id]);
    return id;
  }
  /** loss: centipawn loss of his moves; the opponent always loses 300 per move and blunders */
  async function game(tournamentId, n, { color, result, date, moves, loss, blunderAt }) {
    const { id } = await db.insertGame({ whitePlayer: 'A', blackPlayer: 'B', result, date, tournamentId, userId, userColor: color }, `1. e4 { ${userId} ${n} ${tournamentId} }`);
    await db.run('UPDATE games SET round = ?, time_class = ? WHERE id = ?', [String(n), 'classical', id]);
    await new GameStorageService(db, {}).storeAnalysisData(id, Array.from({ length: moves }, (_, i) => {
      const own = (i % 2 === 0) === (color === 'white');
      const isBlunder = i + 1 === blunderAt;
      return {
        move_number: i + 1, move: 'e4', best_move: 'e4', centipawn_loss: own ? loss : 300, evaluation: 0, is_blunder: isBlunder,
        fen_before: `x ${i % 2 === 0 ? 'w' : 'b'} - - 0 1`,
        categorization: isBlunder ? { phase: 'endgame', tactical_theme: 'fork', position_type: 'tactical', blunder_severity: 'major', difficulty_level: 2 } : null
      };
    }), color);
    return id;
  }

  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    db = getDatabase();
    await db.initialize();
    await db.run('INSERT INTO users (id, email, username) VALUES (?, ?, ?)', [userId, `${userId}@x`, userId]);
    const june = await tournament(`June ${userId}`, 'classical', '2026.06.05', 1676, [round(1, 'win'), round(2, 'win'), round(3, 'loss')]);
    await tournament(`Rapid ${userId}`, 'rapid', '2026.08.01', 1500, [round(1, 'loss')]);
    const november = await tournament(`November ${userId}`, 'classical', '2026.11.10', 1693, [round(1, 'draw')]);
    await game(june, 1, { color: 'white', result: '1-0', date: '2026.06.05', moves: 20, loss: 30 });
    await game(june, 2, { color: 'black', result: '0-1', date: '2026.06.06', moves: 60, loss: 60, blunderAt: 42 });
    await game(november, 1, { color: 'white', result: '1/2-1/2', date: '2026.11.10', moves: 64, loss: 90, blunderAt: 63 });
    dashboard = new DashboardService({ database: db });
    insights = new InsightsService(db);
  });

  test('accuracy by phase averages only games that reached the phase', async () => {
    expect(await insights.getAccuracyByPhase(userId)).toEqual({
      opening: { accuracy: 80, gamesWithData: 3 }, middlegame: { accuracy: 75, gamesWithData: 2 }, endgame: { accuracy: 70, gamesWithData: 1 }
    });
  });

  test('accuracy by result keeps wins of both colours', async () => {
    // 10 moves losing 30 and 30 moves losing 60
    expect(await insights.getAccuracyByResult(userId)).toEqual({
      overall: { games: 3, accuracy: 77 }, wins: { games: 2, accuracy: 83 }, draws: { games: 1, accuracy: 70 }, losses: { games: 0, accuracy: 0 }
    });
  });

  test('the centipawn trend has only his moves', async () => {
    const { data } = await dashboard.getCentipawnLossTrends(null, userId);
    expect(data.map(d => d.avgCentipawnLoss)).toEqual([30, 60, 90]);
  });

  test('time classes are apart, and an event without PGNs still has its rating', async () => {
    const trends = await dashboard.getTrendsData(userId);
    expect(trends).toMatchObject({ timeClass: 'classical', summary: { ratingChange: 17, totalGames: 4, averageCentipawnLoss: 60 } });
    expect(trends.ratingProgression.map(r => r.rating)).toEqual([1676, 1693]);
    expect(trends.byTimeClass.map(c => [c.timeClass, c.rounds, c.centipawnTrend.length])).toEqual([['classical', 4, 3], ['rapid', 1, 0]]);
    expect((await dashboard.getRatingTrends(null, userId)).data.map(d => d.timeClass)).toEqual(['classical', 'classical', 'classical', 'rapid', 'classical']);
  });

  test('blunders are on the day the game was played', async () => {
    const service = new BlunderService(db);
    expect(await service.getBlunderTimeline(userId)).toEqual([
      { date: '2026-11-10', count: 1, avgLoss: 90 }, { date: '2026-06-06', count: 1, avgLoss: 60 }
    ]);
    expect(await service.getBlunderTimeline(userId, '2026-07-01')).toHaveLength(1);
  });

  test('the SQL has as many question marks as parameters, because PostgreSQL numbers them', async () => {
    const calls = [];
    const service = new BlunderService({ all: async (sql, params) => { calls.push([sql.split('?').length - 1, params.length]); return []; } });
    await service.getBlunderTimeline(userId, '2026-01-01', '2026-12-31');
    await service.getMonthlyTrend(userId);
    expect(calls).toEqual([[3, 3], [1, 1]]);
  });

  test('months are compared by blunders per game', async () => {
    // June: 1 in 2 games, November: 1 in 1 game
    expect(await new BlunderService(db).getMonthlyTrend(userId)).toEqual({
      lastMonth: 1, lastMonthName: '2026.11', previousMonth: 0.5, previousMonthName: '2026.06', change: '100.0', improving: false
    });
  });

  test('the upgrade fills older games and corrects the phase of stored blunders', async () => {
    await db.run('DELETE FROM phase_stats WHERE game_id IN (SELECT id FROM games WHERE user_id = ?)', [userId]);
    await new Migration023(db).up();
    expect((await insights.getAccuracyByPhase(userId)).endgame).toEqual({ accuracy: 70, gamesWithData: 1 });
    const rows = await db.all('SELECT bd.phase FROM blunder_details bd JOIN games g ON g.id = bd.game_id WHERE g.user_id = ? ORDER BY g.date', [userId]);
    expect(rows.map(row => row.phase)).toEqual(['middlegame', 'endgame']);
  });

  // Last, because it adds a game
  test('all of Insights can be asked for one time class and one colour', async () => {
    const { id: rapid } = await db.get("SELECT id FROM tournaments WHERE user_id = ? AND event_type = 'rapid'", [userId]);
    // The game itself says classical, as an older upload may; the class of the tournament counts
    const id = await game(rapid, 1, { color: 'black', result: '1-0', date: '2026.08.01', moves: 20, loss: 150, blunderAt: 2 });
    await db.run("INSERT INTO tactical_opportunities (game_id, move_number, player_color, tactic_type, was_found) VALUES (?, 2, 'black', 'fork', 1)", [id]);
    await db.run("INSERT INTO opponent_blunders (game_id, move_number, player_color, opponent_piece, was_captured) VALUES (?, 2, 'black', 'N', 0)", [id]);
    const read = async only => {
      const dashboardOf = new Promise((resolve, reject) => {
        blunderController.getDashboard({ userId, query: only }, { json: resolve, status: () => ({ json: reject }) });
      });
      const openings = await insights.getOpeningPerformance(userId, 10, only);
      return {
        phase: (await insights.getAccuracyByPhase(userId, only)).opening,
        result: (await insights.getAccuracyByResult(userId, only)).overall.games,
        ends: (await insights.getPhaseDistribution(userId, only)).totalGames,
        openings: openings.reduce((sum, opening) => sum + opening.games, 0),
        tactics: (await insights.getTacticalOpportunities(userId, only)).total,
        free: (await insights.getFreePieces(userId, only)).total,
        blunders: (await dashboardOf).overview.totalBlunders
      };
    };
    const rapidOnly = { phase: { accuracy: 50, gamesWithData: 1 }, result: 1, ends: 1, openings: 1, tactics: 1, free: 1, blunders: 1 };
    expect(await read({ timeClass: 'rapid' })).toEqual(rapidOnly);
    expect(await read({ timeClass: 'rapid', color: 'black' })).toEqual(rapidOnly);
    expect(await read({ timeClass: 'classical' })).toEqual({ phase: { accuracy: 80, gamesWithData: 3 }, result: 3, ends: 3, openings: 3, tactics: 0, free: 0, blunders: 2 });
    expect(await read({ timeClass: 'blitz' })).toEqual({ phase: { accuracy: null, gamesWithData: 0 }, result: 0, ends: 0, openings: 0, tactics: 0, free: 0, blunders: 0 });
    expect(await read({})).toMatchObject({ result: 4, blunders: 3 });
  });
});
