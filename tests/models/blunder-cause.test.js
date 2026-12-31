const { causeOf, materialChange } = require('../../src/models/blunder-cause');

const cause = (fen, playedLine, bestLine, evaluationBefore = 0, evaluationAfter = -300) =>
  causeOf({ fen, playedLine, bestLine, evaluationBefore, evaluationAfter });

describe('causeOf()', () => {
  // 1.e4 e5 2.Qh5: the queen can be thrown away on f7, or used well
  const QUEEN_OUT = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3';

  test('a queen that is taken at once is lost material', () => {
    expect(cause(QUEEN_OUT, ['h5f7', 'e8f7', 'f1c4', 'f7e8', 'g1f3', 'g8f6'], ['g1f3', 'g8f6', 'h5h4', 'f8e7', 'b1c3', 'd7d6'])).toBe('lost_material');
  });

  test('a piece that falls a few moves later is lost material too', () => {
    // Knight c7+ forks king and rook, and the rook falls two moves later
    const fen = 'r3k3/pp3ppp/8/1N6/8/8/PPP2PPP/4K2R b K - 0 1';
    expect(cause(fen, ['h7h6', 'b5c7', 'e8d7', 'c7a8', 'd7d6', 'e1e2', 'd6c6'], ['e8d7', 'e1e2', 'a7a6', 'b5c3', 'a8e8', 'e2d3'])).toBe('lost_material');
  });

  test('the same fork, not played, is a missed win of material', () => {
    const fen = 'r3k3/pp3ppp/8/1N6/8/8/PPP2PPP/4K2R w K - 0 1';
    expect(cause(fen, ['h2h3', 'e8d7', 'e1e2', 'a7a6', 'b5c3', 'a8e8'], ['b5c7', 'e8d7', 'c7a8', 'd7d6', 'e1e2', 'd6c6', 'h1d1'], 500, 0)).toBe('missed_material');
  });

  test('mates come before material', () => {
    expect(cause(QUEEN_OUT, ['h5f7', 'e8f7'], ['g1f3'], 0, -10000)).toBe('allowed_mate');
    expect(cause(QUEEN_OUT, ['h5f7', 'e8f7'], ['g1f3'], 10000, 400)).toBe('gave_up_mate');
    expect(cause(QUEEN_OUT, ['h5f7', 'e8f7'], ['g1f3'], 10000, -10000)).toBe('allowed_mate');
  });

  test('an equal exchange, and material that is lost in any case, is no cause', () => {
    const start = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(cause(start, ['e4d5', 'd8d5', 'b1c3', 'd5a5', 'd2d4', 'g8f6'], ['e4e5', 'c7c5', 'd2d4', 'b8c6', 'c2c3', 'c8f5'])).toBe('no_clear_cause');
    expect(cause(start, ['d2d4', 'd5e4', 'b1c3', 'g8f6', 'c1g5', 'c8f5'], ['b1c3', 'd5e4', 'd2d4', 'g8f6', 'c1g5', 'c8f5'])).toBe('no_clear_cause');
  });

  test('without lines from the engine there is no cause', () => {
    expect(cause(QUEEN_OUT, [], [])).toBe('no_clear_cause');
  });
});

describe('materialChange()', () => {
  test('a line that ends in the middle of an exchange counts up to the last quiet position', () => {
    const fen = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(materialChange(fen, ['e4d5'])).toBe(0);
    expect(materialChange(fen, ['e4d5', 'g8f6', 'd2d4'])).toBe(1);
  });
});
