/** Migration 024: labels of moves that allow or give up a forced mate, in games stored before the rule was exact. */
const { getDatabase } = require('../../src/models/database');
const Migration024 = require('../../src/models/migrations/024_mate_labels');

const FEN = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';

describe('Migration 024', () => {
  let db;
  let gameId;

  // Evaluations are stored from White's side; the player has White
  const store = (move, evaluation, label, more = {}) => db.insertAnalysis(gameId, {
    move_number: move, move: 'e3', best_move: 'e4', evaluation, centipawn_loss: 500, move_quality: label,
    is_blunder: label === 'blunder', is_mistake: label === 'mistake', is_inaccuracy: label === 'inaccuracy', is_good: label === 'good',
    fen_before: FEN, win_probability_before: 40, win_probability_after: 30,
    ...(label !== 'good' && { categorization: { phase: 'opening', tactical_theme: 'fork', position_type: 'tactical', blunder_severity: 'major', difficulty_level: 2 } }),
    ...more
  });
  const labels = () => db.all(`
    SELECT a.move_number, a.move_quality, a.is_good, bd.is_blunder, bd.is_mistake, bd.is_inaccuracy, a.win_probability_after, bd.win_probability_after AS detail_after
    FROM analysis a LEFT JOIN blunder_details bd ON bd.game_id = a.game_id AND bd.move_number = a.move_number WHERE a.game_id = ? ORDER BY a.move_number`, [gameId]);

  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    db = getDatabase();
    await db.initialize();
  });

  beforeEach(async () => {
    gameId = (await db.run("INSERT INTO games (pgn_file_path, white_player, black_player, result, user_color) VALUES ('', 'Player, A', 'Player, B', '0-1', 'white')")).id;
  });

  afterEach(async () => {
    for (const table of ['analysis', 'blunder_details', 'phase_stats']) await db.run(`DELETE FROM ${table} WHERE game_id = ?`, [gameId]);
    await db.run('DELETE FROM games WHERE id = ?', [gameId]);
  });

  it('stores a winning chance of nothing as nothing', async () => {
    await store(1, -10000, 'blunder', { win_probability_after: 0 });
    expect((await labels())[0]).toMatchObject({ win_probability_after: 0, detail_after: 0 });
  });

  it('corrects the labels and the winning chances, and leaves other moves alone', async () => {
    await store(2, -800, 'good');
    await store(3, -10000, 'blunder', { win_probability_after: null }); // already lost: a mistake
    await store(4, 10000, 'good');
    await store(5, 600, 'inaccuracy'); // the mate is gone and the win in doubt: a blunder
    await store(6, 10000, 'good');
    await store(7, 800, 'good'); // was not listed at all
    await store(9, 100, 'blunder'); // no mate, and the move before it is not stored

    const game = { id: gameId, user_color: 'white' };
    await new Migration024(db).correctGame(game);
    await new Migration024(db).correctGame(game); // changes nothing the second time

    const rows = await labels();
    expect(rows.filter(r => r.move_number % 2).map(r => [r.move_number, r.move_quality, r.is_blunder, r.is_mistake, r.is_inaccuracy, r.is_good])).toEqual([
      [3, 'mistake', 0, 1, 0, 0],
      [5, 'blunder', 1, 0, 0, 0],
      [7, 'mistake', 0, 1, 0, 0],
      [9, 'blunder', 1, 0, 0, 0]
    ]);
    expect(rows.find(r => r.move_number === 3)).toMatchObject({ win_probability_after: 0, detail_after: 0 });
    expect(await db.get('SELECT opening_blunders FROM phase_stats WHERE game_id = ?', [gameId])).toEqual({ opening_blunders: 2 });
  });
});
