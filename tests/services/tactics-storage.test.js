/**
 * Stores and reads tactics through the real services and the test database.
 * The unit tests of these services use a fake getDb(), which hid that it did not exist.
 */

const { getDatabase } = require('../../src/models/database');
const TacticalOpportunityService = require('../../src/services/TacticalOpportunityService');
const OpponentBlunderService = require('../../src/services/OpponentBlunderService');

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('Tactics storage', () => {
  let database;
  let gameId;

  beforeAll(async () => {
    database = getDatabase();
    await database.initialize();
    // Only base columns: the model tests rebuild this table without the newer ones
    const game = await database.run(
      'INSERT INTO games (pgn_file_path, white_player, black_player, result) VALUES (?, ?, ?, ?)',
      ['test', 'Sample Player', 'Rival', '1-0']
    );
    gameId = game.id;
  });

  afterAll(async () => {
    await database.run('DELETE FROM games WHERE id = ?', [gameId]);
    await database.close();
  });

  it('stores and reads back a tactical opportunity', async () => {
    const service = new TacticalOpportunityService(database);
    const saved = await service.recordOpportunity(gameId, {
      moveNumber: 15, playerColor: 'white', tacticType: 'fork', attackingPiece: 'N', targetPieces: ['Q', 'R'],
      wasFound: true, bestMove: 'Nf7', playedMove: 'Nf7', evalGain: 300, fenPosition: FEN
    });

    const rows = await service.getOpportunitiesForGame(gameId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: saved.id, move_number: 15, targetPieces: ['Q', 'R'], wasFound: true });
  });

  it('stores and reads back an opponent blunder', async () => {
    const service = new OpponentBlunderService(database);
    const saved = await service.recordOpponentBlunder(gameId, {
      moveNumber: 9, playerColor: 'white', opponentPiece: 'R', wasCaptured: false,
      captureMove: 'Bxh8', playedMove: 'O-O', fenPosition: FEN
    });

    const rows = await service.getBlundersForGame(gameId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: saved.id, opponent_piece: 'R', wasCaptured: false });
  });

  it('rejects when the database refuses the record', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const service = new OpponentBlunderService(database);
    await expect(service.recordOpponentBlunder(gameId, {})).rejects.toThrow(/constraint/i);
  });
});
