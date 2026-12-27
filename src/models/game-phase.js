/**
 * The one definition of the game phases (ADR 009):
 * opening = moves 1-10, middlegame = moves 11-30, endgame = move 31 and later.
 *
 * analysis.move_number and blunder_details.move_number count half-moves: White's
 * first move is 1, Black's first move is 2.
 */

const AccuracyCalculator = require('./accuracy-calculator');

const OPENING_END = 10;
const MIDDLEGAME_END = 30;
const PHASES = ['opening', 'middlegame', 'endgame'];

function phaseOfMove(move) {
  if (move <= OPENING_END) return 'opening';
  return move <= MIDDLEGAME_END ? 'middlegame' : 'endgame';
}

const phaseOfHalfMove = halfMove => phaseOfMove(Math.ceil(halfMove / 2));

/** Accuracy, blunders and moves of one player in each phase. Accuracy is null in a phase that was not reached. */
function phaseStats(analysis, color) {
  const own = analysis.filter(row => row.move_number % 2 === (color === 'white' ? 1 : 0));
  return Object.fromEntries(PHASES.map(phase => {
    const moves = own.filter(row => phaseOfHalfMove(row.move_number) === phase);
    const loss = moves.reduce((sum, row) => sum + (row.centipawn_loss || 0), 0);
    return [phase, {
      accuracy: moves.length ? AccuracyCalculator.calculateAccuracy(loss / moves.length) : null,
      blunders: moves.filter(row => row.is_blunder).length,
      moves: moves.length
    }];
  }));
}

/** Fills phase_stats for one game. */
async function storePhaseStats(database, gameId, color, analysis) {
  if (!analysis.length || !color) return;
  const stats = phaseStats(analysis, color);
  await database.insertPhaseStats(gameId, Object.fromEntries(PHASES.flatMap(phase => [
    [`${phase}Accuracy`, stats[phase].accuracy], [`${phase}Blunders`, stats[phase].blunders], [`${phase}Moves`, stats[phase].moves]
  ])));
}

module.exports = { OPENING_END, MIDDLEGAME_END, phaseOfMove, phaseOfHalfMove, phaseStats, storePhaseStats };
