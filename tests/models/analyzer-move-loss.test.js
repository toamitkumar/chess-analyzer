/** What a move costs. The engine is played by a script, so this needs no Stockfish. */
const { EventEmitter } = require('events');
jest.mock('child_process', () => ({ spawn: jest.fn() }));
const { spawn } = require('child_process');
const ChessAnalyzer = require('../../src/models/analyzer');

function engine(onGo) {
  const process = new EventEmitter();
  process.stdout = new EventEmitter();
  process.stderr = new EventEmitter();
  process.kill = jest.fn();
  let fen;
  process.stdin = { end() {}, write(text) {
    const say = lines => setTimeout(() => process.stdout.emit('data', lines));
    if (text.startsWith('uci')) say('uciok\n');
    else if (text.startsWith('isready')) say('readyok\n');
    else if (text.startsWith('position fen')) fen = text.slice(13).trim();
    else if (text.startsWith('go')) say(onGo(fen));
  } };
  return process;
}

test('the alternatives have the scores of the deepest search, not of the first ten lines', async () => {
  const at = (depth, base) => Array.from({ length: 10 }, (_, i) =>
    `info depth ${depth} multipv ${i + 1} score cp ${base - i} pv ${['e2e4', 'd2d4', 'g1f3', 'c2c4', 'b1c3', 'e2e3', 'd2d3', 'g2g3', 'b2b3', 'a2a3'][depth === 1 ? 9 - i : i]}`).join('\n');
  spawn.mockImplementation(() => engine(() => `${at(1, 500)}\n${at(12, 30)}\nbestmove e2e4\n`));
  const found = await new ChessAnalyzer().generateAlternatives('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { depth: 12 }, 10);
  expect(found.map(item => item.evaluation)).toEqual([30, 29, 28, 27, 26, 25, 24, 23, 22, 21]);
  expect(found[0]).toMatchObject({ move: 'e4', depth: 12 });
});

test("the engine's own move costs nothing, and no position is searched twice", async () => {
  const searched = [];
  spawn.mockImplementation(() => engine(fen => {
    searched.push(fen);
    // Start: e4 is best. After it the score is 40 lower, which is only noise. Then f6 throws away 300.
    if (/ w KQkq - 0 1$/.test(fen)) return 'info depth 12 score cp 60 pv e2e4\nbestmove e2e4\n';
    if (/ b /.test(fen)) return 'info depth 12 score cp -20 pv e7e5\nbestmove e7e5\n';
    return 'info depth 12 score cp 320 pv d2d4\nbestmove d2d4\n';
  }));
  const analyzer = new ChessAnalyzer();
  while (!analyzer.isReady) await new Promise(resolve => setTimeout(resolve, 20));
  const { moves } = await analyzer.analyzeGame(['e4', 'f6'], false);
  expect(moves[0]).toMatchObject({ centipawn_loss: 0, move_quality: 'best', is_blunder: false });
  expect(moves[1]).toMatchObject({ centipawn_loss: 300, is_blunder: true });
  expect(new Set(searched).size).toBe(searched.length);
});
