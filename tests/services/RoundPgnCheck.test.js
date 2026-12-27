const fs = require('fs');
const path = require('path');
const { checkRoundPgn } = require('../../src/services/RoundPgnCheck');

const MOVES = '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3 Be7 5. Bg5 O-O 6. e3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 11. Rc1 Be6';
const TAGS = '[White "?"]\n[Black "?"]\n[Result "*"]\n\n';
const ROUND = { color: 'white', player: 'Kumar Sample', opponent: 'Rival One', result: '1-0' };
const check = (text, round = ROUND, others = []) => checkRoundPgn(text, round, others);
const clean = result => expect(result).toMatchObject({ ok: true, errors: [], warnings: [], movesCount: 11 });

describe('accepted without complaint', () => {
  test('tags with ? and *', () => clean(check(`${TAGS}${MOVES} *`)));
  test('a speed in the Variant tag, as the old form wrote it', () => clean(check(`[Variant "Rapid"]\n\n${MOVES}`)));
  test('no tags at all', () => clean(check(MOVES)));
  test('no blank line, everything wrapped', () => clean(check(`${TAGS.trim()}\n${MOVES.replace(/ /g, '\n')}`)));
  test('comments, clock times, marks and nested side lines', () => clean(check(
    `${TAGS}${MOVES.replace('1. d4 d5', '1. d4! { [%clk 1:30:00] [White "x"] } 1... d5 $1 (1... Nf6 2. c4 (2. Nf3 d5) 2... e6)')} 1-0`)));
  test('castling written with zeros', () => clean(check(MOVES.replace('O-O', '0-0'))));
  test.each([
    ['iPhone', '\u200e[24/12/26, 3:15:20\u202fpm] Sample: '],
    ['Android export', '24/12/2026, 15:15 - Sample Kumar: '],
    ['WhatsApp Web', '[15:15, 24/12/2026] +91 98765 43210: ']
  ])('%s chat text in front', (_, prefix) => {
    clean(check(`${prefix}${TAGS}${MOVES} *`));
    clean(check(`${prefix}${MOVES}`));
  });
  test('a few words before the game', () => clean(check(`Round 3, I won!\n\n${TAGS}${MOVES}`)));
  test('checkmate in a short game', () => expect(check('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#')).toMatchObject({ ok: true, warnings: [] }));
});

describe('stops the game', () => {
  const stopped = (text, message, ...rest) => {
    const result = check(text, ...rest);
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(message);
  };
  test.each([[''], ['see you at 5pm'], [TAGS], ['https://lichess.org/abcd1234'], [undefined]])('no moves in %j', text => stopped(text, /No chess moves/));
  test('illegal move, with its number', () => {
    stopped(MOVES.replace('5. Bg5', '5. Bh7'), /Move 5\. Bh7 is not legal/);
    stopped(MOVES.replace('4. Nf3 Be7', '4. Nf3 Ke4'), /Move 4\.\.\. Ke4 is not legal/);
  });
  test('words between the moves', () => stopped(MOVES.replace('8. cxd5', 'sorry 8. cxd5'), /"sorry" at move 8\. is not a chess move/));
  test('more than one game', () => {
    stopped(`${TAGS}${MOVES} 1-0\n\n${TAGS}1. e4 e5 0-1`, /more than one game/);
    stopped(`${MOVES} 1-0\n1. e4 e5`, /more than one game/);
    stopped(`${MOVES}\n1. e4 e5`, /more than one game/);
    stopped(`${MOVES}\n\n${TAGS}1. e4 e5`, /more than one game/);
  });
  test('the same game twice', () => {
    const { moves } = check(MOVES);
    stopped(`${TAGS}${MOVES} *`, /same game as round 2/, ROUND, [{ round: '2', moves }]);
  });
  test('cut off', () => {
    stopped(`${MOVES} { good`, /cut off after move 11/);
    stopped(`${MOVES} (11... c5`, /cut off after move 11/);
    stopped(`${MOVES} 12. N`, /cut off at move 12\. "N"/);
    stopped('[White "?"]\n[Black "Riv', /cut off before the moves/);
  });
  test('another variant or a set-up position', () => {
    stopped(`[Variant "Chess960"]\n\n${MOVES}`, /Chess960/);
    stopped(`[FEN "8/8/8/4k3/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4`, /set-up position/);
  });
});

describe('warns but accepts', () => {
  const warned = (text, message, round) => {
    const result = check(text, round);
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([expect.stringMatching(message)]);
  };
  test('checkmate against the official result', () => warned('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0', /checkmate \(1-0\), but chess-results says 0-1/, { ...ROUND, result: '0-1' }));
  test('written result differs, in the tag or after the moves', () => {
    warned(`[Result "0-1"]\n\n${MOVES}`, /PGN says 0-1/);
    warned(`${MOVES} 1/2-1/2`, /PGN says 1\/2-1\/2/);
  });
  test('another opponent', () => warned(`[White "Kumar"]\n[Black "Somebody Else"]\n\n${MOVES}`, /names "Somebody Else"/));
  test('colours swapped', () => warned(`[White "Rival One"]\n[Black "Sample, Kumar"]\n\n${MOVES}`, /he has Black, but chess-results says White/));
  test('very short', () => warned('1. e4 e5 2. Nf3 Nc6', /Only 2 moves/));
  test('no official result yet: nothing to compare', () => expect(check(`${MOVES} 0-1`, { ...ROUND, result: null }).warnings).toEqual([]));
});

test('real game files in the test folder are read completely', () => {
  const dir = path.join(__dirname, '../fixtures');
  const files = fs.readdirSync(dir).filter(file => file.endsWith('.pgn') && !file.startsWith('lichess-study'));
  const read = files.map(file => ({ file, ...checkRoundPgn(fs.readFileSync(path.join(dir, file), 'utf8')) }));
  expect(read.filter(r => !r.ok && !/more than one game/.test(r.errors[0]))).toEqual([]);
});
