/**
 * What a poor move cost: a forced mate, material, or nothing that can be counted.
 *
 * Read from the lines of the engine: how the game goes on after the move, and how it
 * would have gone on after the best move. No patterns (fork, pin) are named.
 * See docs/adr/009-chesscom-insights-dashboard.md, "Corrections of 2026-12-31".
 */

const { Chess } = require('chess.js');
const AnalysisConfig = require('./analysis-config');

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
// Long enough for a combination that starts with a quiet move, short enough to be forced
const LOOK_AHEAD = 5;

const isMate = evaluation => AnalysisConfig.isMateEvaluation(evaluation);
const balance = (chess, color) => chess.board().flat()
  .reduce((sum, piece) => sum + (piece ? VALUES[piece.type] * (piece.color === color ? 1 : -1) : 0), 0);

/**
 * Material gained or lost along a line, taken where no exchange is going on:
 * a piece that is about to be taken back is not won.
 */
function materialChange(fen, line) {
  const chess = new Chess(fen);
  const color = chess.turn();
  const start = balance(chess, color);
  const steps = [{ exchange: false, change: 0 }];
  for (const uci of line) {
    let move;
    try {
      move = chess.move(uci);
    } catch {
      break;
    }
    steps.push({ exchange: Boolean(move.captured || move.promotion), change: balance(chess, color) - start });
  }
  const quiet = steps.map((step, index) => ({ ...step, index })).filter(({ exchange, index }) => !exchange && !steps[index + 1]?.exchange);
  return (quiet.find(step => step.index >= LOOK_AHEAD) || quiet.at(-1) || steps[0]).change;
}

/**
 * @param {string} fen - Position before the move
 * @param {string[]} playedLine - The move that was played and the engine's line after it (UCI)
 * @param {string[]} bestLine - The engine's best line from the same position (UCI)
 * @param {number} evaluationBefore - From the side of the player who moved
 * @param {number} evaluationAfter - The same, after the move
 * @returns {'allowed_mate'|'gave_up_mate'|'lost_material'|'missed_material'|'no_clear_cause'}
 */
function causeOf({ fen, playedLine, bestLine, evaluationBefore, evaluationAfter }) {
  if (isMate(evaluationAfter) && evaluationAfter < 0) return 'allowed_mate';
  if (isMate(evaluationBefore) && evaluationBefore > 0 && !isMate(evaluationAfter)) return 'gave_up_mate';

  const played = materialChange(fen, playedLine);
  const best = materialChange(fen, bestLine);
  if (played >= best) return 'no_clear_cause'; // the best move would not have kept more
  return played < 0 ? 'lost_material' : 'missed_material';
}

module.exports = { causeOf, materialChange };
