/**
 * Migration 024: Lichess's rule for forced mates in games that are already stored
 *
 * Labels of moves that allow or give up a forced mate follow the rule in
 * TacticalDetector.judgeMate. A winning chance of 0 was stored as empty (analysis)
 * or as 50 (blunder_details); it is worked out again from the evaluations.
 *
 * Related: docs/adr/006-lichess-evaluation-alignment.md
 */

const { Chess } = require('chess.js');
const TacticalDetector = require('../tactical-detector');
const WinProbability = require('../win-probability');
const BlunderCategorizer = require('../blunder-categorizer');
const { storePhaseStats } = require('../game-phase');

const LABELS = ['blunder', 'mistake', 'inaccuracy'];

class Migration024 {
  constructor(db) {
    this.db = db;
    this.version = 24;
    this.name = 'mate_labels';
  }

  async up() {
    const games = await this.db.all('SELECT id, user_color FROM games');
    for (const game of games) await this.correctGame(game);
  }

  async correctGame({ id, user_color: color }) {
    const rows = await this.db.all('SELECT * FROM analysis WHERE game_id = ? ORDER BY move_number', [id]);
    for (const [index, row] of rows.entries()) {
      const previous = rows[index - 1];
      if (previous?.move_number === row.move_number - 1) await this.correct(row, previous);
    }
    await storePhaseStats(this.db, id, color, rows);
  }

  async correct(row, previous) {
    // Evaluations are stored from White's side; White has the odd half-moves
    const side = row.move_number % 2 ? 1 : -1;
    const [before, after] = [previous.evaluation * side, row.evaluation * side];

    if (row.win_probability_before === null || row.win_probability_after === null) {
      row.win_probability_before = Math.round(WinProbability.cpToWinProbability(before) * 10) / 10;
      row.win_probability_after = Math.round(WinProbability.cpToWinProbability(after) * 10) / 10;
      for (const [table, id] of [['analysis', 'id'], ['blunder_details', 'move_number']]) {
        await this.db.run(
          `UPDATE ${table} SET win_probability_before = ?, win_probability_after = ? WHERE game_id = ? AND ${id} = ?`,
          [row.win_probability_before, row.win_probability_after, row.game_id, row[id]]
        );
      }
    }

    const label = row.move === row.best_move ? null : TacticalDetector.judgeMate(before, after);
    if (!label || label === row.move_quality) return;
    row.move_quality = label;
    LABELS.forEach(name => { row[`is_${name}`] = name === label; });
    const flags = LABELS.map(name => row[`is_${name}`]);
    await this.db.run(
      'UPDATE analysis SET move_quality = ?, is_blunder = ?, is_mistake = ?, is_inaccuracy = ?, is_best = ?, is_excellent = ?, is_good = ? WHERE id = ?',
      [label, ...flags, false, false, false, row.id]
    );
    const listed = await this.db.get('SELECT id FROM blunder_details WHERE game_id = ? AND move_number = ?', [row.game_id, row.move_number]);
    if (listed) {
      await this.db.run('UPDATE blunder_details SET is_blunder = ?, is_mistake = ?, is_inaccuracy = ? WHERE id = ?', [...flags, listed.id]);
    } else if (row.fen_before) {
      await this.db.insertBlunderDetails(row.game_id, { ...row, alternatives: JSON.parse(row.alternatives || '[]'), categorization: this.categorize(row, before, after) });
    }
  }

  categorize(row, before, after) {
    const uci = san => {
      const { from, to, promotion = '' } = new Chess(row.fen_before).move(san);
      return from + to + promotion;
    };
    return new BlunderCategorizer().categorizeBlunder({
      fen: row.fen_before, moveNumber: Math.ceil(row.move_number / 2), playerMove: uci(row.move), bestMove: uci(row.best_move),
      evaluationBefore: before, evaluationAfter: after, centipawnLoss: row.centipawn_loss
    }, new Chess(row.fen_before));
  }

  async down() {} // the old labels were wrong; there is nothing to go back to
}

module.exports = Migration024;
