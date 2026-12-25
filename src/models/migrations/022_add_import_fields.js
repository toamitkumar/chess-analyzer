/**
 * Migration 022: Fields for importing a tournament from chess-results.com
 *
 * games: one row per round of a tournament.
 *   moves_hash is written only after the engine analysis is fully stored, so a
 *   row without it is an interrupted import and is redone the next time.
 * tournaments: chess_results_id is the number in the link; chess_results is the
 *   player and every round as shown there (JSON), also rounds without a PGN.
 *
 * Related: docs/adr/011-chess-results-link-and-pgns.md
 */

const GAME_COLUMNS = {
  // Belongs to migration 017, but databases that already had another version 17 never got it.
  user_color: 'TEXT',
  round: 'TEXT',
  time_control: 'TEXT',
  time_class: 'TEXT',
  moves_hash: 'TEXT'
};

class Migration022 {
  constructor(db) {
    this.db = db;
    this.version = 22; // 20 and 21 are taken in databases made on another branch
    this.name = 'add_import_fields';
  }

  async columnsOf(table) {
    const rows = this.db.usePostgres
      ? await this.db.all('SELECT column_name AS name FROM information_schema.columns WHERE table_name = ?', [table])
      : await this.db.all(`PRAGMA table_info(${table})`);
    return new Set(rows.map(row => row.name));
  }

  async up() {
    const gameColumns = await this.columnsOf('games');
    for (const [column, type] of Object.entries(GAME_COLUMNS)) {
      if (!gameColumns.has(column)) {
        await this.db.run(`ALTER TABLE games ADD COLUMN ${column} ${type}`);
      }
    }
    const tournamentColumns = await this.columnsOf('tournaments');
    for (const column of ['chess_results_id', 'chess_results']) {
      if (!tournamentColumns.has(column)) await this.db.run(`ALTER TABLE tournaments ADD COLUMN ${column} TEXT`);
    }

    // Totals are counted by user_color, so fill it in for older games where exactly one
    // of the two names is the name of the login that owns the game.
    const owns = side => `EXISTS (SELECT 1 FROM users u WHERE u.id = games.user_id
      AND LOWER(games.${side}) IN (LOWER(u.chess_username), LOWER(u.username), LOWER(u.display_name)))`;
    await this.db.run(`
      UPDATE games SET user_color = CASE WHEN ${owns('white_player')} THEN 'white' ELSE 'black' END
      WHERE user_color IS NULL AND (${owns('white_player')}) <> (${owns('black_player')})
    `);

    // Games entered the old way have no round, and NULLs never collide.
    await this.db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_games_tournament_round ON games(tournament_id, round)');
    await this.db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_tournaments_user_chess_results ON tournaments(user_id, chess_results_id)');
  }

  async down() {
    await this.db.run('DROP INDEX IF EXISTS idx_games_tournament_round');
    await this.db.run('DROP INDEX IF EXISTS idx_tournaments_user_chess_results');
    for (const column of Object.keys(GAME_COLUMNS).filter(name => name !== 'user_color')) {
      await this.db.run(`ALTER TABLE games DROP COLUMN ${column}`);
    }
    await this.db.run('ALTER TABLE tournaments DROP COLUMN chess_results_id');
    await this.db.run('ALTER TABLE tournaments DROP COLUMN chess_results');
  }
}

module.exports = Migration022;
