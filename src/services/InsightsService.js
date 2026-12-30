/**
 * Insights Service
 *
 * Handles all chess insights analytics - accuracy by result, phase distribution,
 * accuracy by phase, opening performance, and tactical patterns.
 * 
 * Reference: ADR 009 - Chess.com Insights Dashboard
 */

const { getDatabase } = require('../models/database');
const AccuracyCalculator = require('../models/accuracy-calculator');
const { phaseOfHalfMove } = require('../models/game-phase');
const { loadResults } = require('./results');
const TacticalOpportunityService = require('./TacticalOpportunityService');
const OpponentBlunderService = require('./OpponentBlunderService');

class InsightsService {
  constructor(database = null) {
    this.database = database || getDatabase();
  }

  /**
   * Get accuracy breakdown by game result (win/draw/loss)
   * @param {string} userId - User ID
   * @param {string|null} color - Optional filter by player color ('white' or 'black')
   * @returns {Promise<Object>} Accuracy stats grouped by result
   */
  async getAccuracyByResult(userId, color = null) {
    // All his moves of a group count equally, as in the accuracy on the dashboard
    let query = `
      SELECT g.result, g.user_color, COUNT(DISTINCT g.id) AS games,
        COUNT(*) AS moves, COALESCE(SUM(a.centipawn_loss), 0) AS loss
      FROM games g
      JOIN analysis a ON a.game_id = g.id
      WHERE g.user_id = ?
        AND ((g.user_color = 'white' AND a.move_number % 2 = 1) OR (g.user_color = 'black' AND a.move_number % 2 = 0))
    `;
    const params = [userId];

    if (color) {
      query += ' AND g.user_color = ?';
      params.push(color);
    }

    query += ' GROUP BY g.result, g.user_color';

    const rows = await this.database.all(query, params);

    const groups = { overall: [], wins: [], draws: [], losses: [] };
    for (const row of rows) {
      const won = (row.user_color === 'white') === (row.result === '1-0');
      groups.overall.push(row);
      groups[row.result === '1/2-1/2' ? 'draws' : won ? 'wins' : 'losses'].push(row);
    }

    const sum = (group, key) => group.reduce((total, row) => total + Number(row[key]), 0);
    return Object.fromEntries(Object.entries(groups).map(([name, group]) => {
      const moves = sum(group, 'moves');
      return [name, {
        games: sum(group, 'games'),
        accuracy: moves > 0 ? AccuracyCalculator.calculateAccuracy(sum(group, 'loss') / moves) : 0
      }];
    }));
  }

  /**
   * Get distribution of which game phase games typically end in
   * @param {string} userId - User ID
   * @param {string|null} color - Optional filter by player color
   * @returns {Promise<Object>} Phase distribution stats
   */
  async getPhaseDistribution(userId, color = null) {
    let query = `
      SELECT 
        g.id,
        g.user_color,
        (SELECT MAX(move_number) FROM analysis WHERE game_id = g.id) as total_moves
      FROM games g
      WHERE g.user_id = ?
    `;
    const params = [userId];

    if (color) {
      query += ' AND g.user_color = ?';
      params.push(color);
    }

    const games = (await this.database.all(query, params)).filter(game => game.total_moves);

    const distribution = {
      totalGames: games.length,
      overall: {
        opening: { count: 0, percentage: 0 },
        middlegame: { count: 0, percentage: 0 },
        endgame: { count: 0, percentage: 0 }
      }
    };

    for (const game of games) {
      distribution.overall[phaseOfHalfMove(game.total_moves)].count++;
    }

    const total = distribution.totalGames || 1;
    distribution.overall.opening.percentage = Math.round((distribution.overall.opening.count / total) * 100);
    distribution.overall.middlegame.percentage = Math.round((distribution.overall.middlegame.count / total) * 100);
    distribution.overall.endgame.percentage = Math.round((distribution.overall.endgame.count / total) * 100);

    return distribution;
  }

  /**
   * Accuracy by phase, one entry per time class with the most games first (ADR 013: never mixed)
   * @param {string} userId - User ID
   * @param {string|null} color - Optional filter by player color
   * @returns {Promise<Array>} { timeClass, games, opening, middlegame, endgame }
   */
  async getAccuracyByPhase(userId, color = null) {
    const rows = await this.database.all(`
      SELECT g.tournament_id, g.time_class, ps.opening_accuracy AS opening, ps.middlegame_accuracy AS middlegame, ps.endgame_accuracy AS endgame
      FROM games g JOIN phase_stats ps ON ps.game_id = g.id
      WHERE g.user_id = ?${color ? ' AND g.user_color = ?' : ''}
    `, color ? [userId, color] : [userId]);
    // The class of the tournament counts, as on the Tournaments page
    const tournamentClass = new Map((await loadResults(this.database, userId)).map(entry => [entry.id, entry.timeClass]));
    const classOf = row => (row.tournament_id && tournamentClass.get(row.tournament_id)) || row.time_class || null;

    const average = (own, phase) => {
      const reached = own.filter(row => row[phase] !== null);
      const sum = reached.reduce((total, row) => total + Number(row[phase]), 0);
      return { accuracy: reached.length ? Math.round(sum / reached.length * 10) / 10 : null, gamesWithData: reached.length };
    };
    return [...new Set(rows.map(classOf))].map(timeClass => {
      const own = rows.filter(row => classOf(row) === timeClass);
      return { timeClass, games: own.length, opening: average(own, 'opening'), middlegame: average(own, 'middlegame'), endgame: average(own, 'endgame') };
    }).sort((a, b) => b.games - a.games);
  }

  /**
   * Get performance statistics for most frequently played openings
   * @param {string} userId - User ID
   * @param {number} limit - Number of openings to return
   * @param {string|null} color - Optional filter by player color
   * @returns {Promise<Array>} Opening performance stats
   */
  async getOpeningPerformance(userId, limit = 10, color = null) {
    // First try opening_analysis table
    let query = `
      SELECT 
        oa.eco_code as ecoCode,
        oa.opening_name as name,
        COUNT(*) as games,
        SUM(CASE 
          WHEN (g.user_color = 'white' AND g.result = '1-0') OR 
               (g.user_color = 'black' AND g.result = '0-1') THEN 1 ELSE 0 END) as wins,
        SUM(CASE WHEN g.result = '1/2-1/2' THEN 1 ELSE 0 END) as draws,
        SUM(CASE 
          WHEN (g.user_color = 'white' AND g.result = '0-1') OR 
               (g.user_color = 'black' AND g.result = '1-0') THEN 1 ELSE 0 END) as losses
      FROM games g
      JOIN opening_analysis oa ON g.id = oa.game_id
      WHERE g.user_id = ?
    `;
    const params = [userId];

    if (color) {
      query += ' AND g.user_color = ?';
      params.push(color);
    }

    query += ` GROUP BY oa.eco_code, oa.opening_name ORDER BY games DESC LIMIT ?`;
    params.push(limit);

    let rows = await this.database.all(query, params);

    // Fallback to PGN parsing if no opening_analysis data
    if (rows.length === 0) {
      rows = await this._getOpeningPerformanceFromPGN(userId, limit, color);
    }

    return rows.map(row => ({
      ecoCode: row.ecoCode || 'Unknown',
      name: row.name || 'Unknown Opening',
      games: row.games,
      wins: row.wins,
      draws: row.draws,
      losses: row.losses,
      winRate: row.games > 0 ? Math.round((row.wins / row.games) * 100) : 0,
      drawRate: row.games > 0 ? Math.round((row.draws / row.games) * 100) : 0,
      lossRate: row.games > 0 ? Math.round((row.losses / row.games) * 100) : 0
    }));
  }

  /**
   * Get tactical opportunities statistics (found vs missed)
   * @param {string} userId - User ID
   * @returns {Promise<Object>} Tactical opportunities stats by type
   */
  async getTacticalOpportunities(userId) {
    const tacticalService = new TacticalOpportunityService(this.database);
    return tacticalService.getTacticStats(userId);
  }

  /**
   * Get free pieces statistics (opponent blunders found vs missed)
   * @param {string} userId - User ID
   * @returns {Promise<Object>} Free pieces stats by piece type
   */
  async getFreePieces(userId) {
    const opponentBlunderService = new OpponentBlunderService(this.database);
    return opponentBlunderService.getFreePieceStats(userId);
  }

  // Private helpers

  async _getOpeningPerformanceFromPGN(userId, limit, color) {
    const openingDetector = require('../models/opening-detector');

    let query = `SELECT g.id, g.pgn_content, g.result, g.user_color FROM games g WHERE g.user_id = ? AND g.pgn_content IS NOT NULL`;
    const params = [userId];
    if (color) {
      query += ' AND g.user_color = ?';
      params.push(color);
    }

    const games = await this.database.all(query, params);
    const openingMap = new Map();

    for (const game of games) {
      let ecoCode = null, openingName = null;
      const ecoMatch = game.pgn_content?.match(/\[ECO "([^"]+)"\]/);
      if (ecoMatch) ecoCode = ecoMatch[1];

      const detected = openingDetector.detect(game.pgn_content);
      if (detected) {
        ecoCode = ecoCode || detected.eco || 'Unknown';
        openingName = detected.name;
      }
      if (!openingName) { openingName = 'Unknown Opening'; ecoCode = ecoCode || 'Unknown'; }

      const key = ecoCode;
      const isPlayerWhite = game.user_color === 'white';

      if (!openingMap.has(key)) {
        openingMap.set(key, { ecoCode, name: openingName, games: 0, wins: 0, draws: 0, losses: 0 });
      }

      const stats = openingMap.get(key);
      stats.games++;
      if (game.result === '1/2-1/2') stats.draws++;
      else if ((isPlayerWhite && game.result === '1-0') || (!isPlayerWhite && game.result === '0-1')) stats.wins++;
      else stats.losses++;
    }

    return Array.from(openingMap.values()).sort((a, b) => b.games - a.games).slice(0, limit);
  }
}

module.exports = InsightsService;
