/**
 * Migration 023: One definition of the game phases
 *
 * phase_stats was never filled, and stored blunders used another boundary between
 * middlegame and endgame (move 40). Both are derived again from the stored moves.
 *
 * Related: docs/adr/009-chesscom-insights-dashboard.md
 */

const { OPENING_END, MIDDLEGAME_END, storePhaseStats } = require('../game-phase');

class Migration023 {
  constructor(db) {
    this.db = db;
    this.version = 23;
    this.name = 'fill_phase_stats';
  }

  async up() {
    await this.db.run(`
      UPDATE blunder_details SET phase = CASE
        WHEN move_number <= ${OPENING_END * 2} THEN 'opening'
        WHEN move_number <= ${MIDDLEGAME_END * 2} THEN 'middlegame'
        ELSE 'endgame' END
    `);
    const games = await this.db.all("SELECT id, user_color FROM games WHERE user_color IN ('white', 'black')");
    for (const game of games) {
      const analysis = await this.db.all('SELECT move_number, centipawn_loss, is_blunder FROM analysis WHERE game_id = ?', [game.id]);
      await storePhaseStats(this.db, game.id, game.user_color, analysis);
    }
  }

  async down() {
    await this.db.run('DELETE FROM phase_stats');
  }
}

module.exports = Migration023;
