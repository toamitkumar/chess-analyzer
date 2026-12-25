/**
 * Dashboard Service
 *
 * Orchestrates dashboard data retrieval and aggregation.
 * Uses centralized services (BlunderService) and calculator classes for consistency.
 * Handles database queries and data transformation for dashboard endpoints.
 */

const { getDatabase } = require('../models/database');
const TrendCalculator = require('../models/trend-calculator');
const HeatmapCalculator = require('../models/HeatmapCalculator');
const AccuracyCalculator = require('../models/accuracy-calculator');
const BlunderService = require('./BlunderService');
const { loadResults, summarise } = require('./results');

class DashboardService {
  constructor({ database = null, trendCalculator = null, heatmapCalculator = null, blunderService = null } = {}) {
    this.database = database || getDatabase();
    this.trendCalculator = trendCalculator || new TrendCalculator();
    this.heatmapCalculator = heatmapCalculator || new HeatmapCalculator();
    this.blunderService = blunderService || new BlunderService(this.database);
  }

  /**
   * Get performance metrics from database
   */
  async getPerformanceMetrics(tournamentId, userId) {
    return this.database.getPerformanceMetrics(tournamentId, userId);
  }

  /**
   * Calculate overall player performance from all games
   */
  async getPlayerPerformance(userId) {
    const games = await this.database.all(`
      SELECT id, user_color, result, white_elo, black_elo, created_at
      FROM games WHERE user_id = ? ORDER BY created_at ASC
    `, [userId]);

    const blunders = { white: 0, black: 0 };
    for (const game of games) {
      if (game.user_color in blunders) {
        blunders[game.user_color] += await this.blunderService.getBlunderCountForGame(game.id, game.user_color);
      }
    }

    const gamesWithAnalysis = [];
    for (const game of games) {
      const analysis = await this.database.all(`
        SELECT centipawn_loss, move_number FROM analysis WHERE game_id = ? ORDER BY move_number
      `, [game.id]);
      if (analysis.length > 0) {
        gamesWithAnalysis.push({
          ...game, analysis,
          white_player: game.user_color === 'white' ? 'user' : 'opponent',
          black_player: game.user_color === 'black' ? 'user' : 'opponent'
        });
      }
    }

    const avgAccuracy = AccuracyCalculator.calculateOverallAccuracy(gamesWithAnalysis, 'user');

    // Results count every round, also those without a PGN; blunders and accuracy need the moves
    const { total, white, black } = summarise((await loadResults(this.database, userId)).flatMap(entry => entry.rounds));
    const winRate = ({ wins, games: played }) => (played > 0 ? Math.round((wins / played) * 100) : 0);
    const forColor = (result, color) => ({
      games: result.games, wins: result.wins, losses: result.losses, draws: result.draws,
      winRate: winRate(result), avgAccuracy, blunders: blunders[color]
    });
    return {
      overall: { overallWinRate: winRate(total), avgAccuracy, totalGames: total.games, totalBlunders: blunders.white + blunders.black },
      white: forColor(white, 'white'),
      black: forColor(black, 'black')
    };
  }

  /** Average centipawn loss of his own moves, per game with a PGN, oldest first. */
  async ownLossPerGame(userId, tournamentId = null) {
    const rows = await this.database.all(`
      SELECT g.id, g.date, g.created_at, g.result, g.time_class, AVG(a.centipawn_loss) AS loss, COUNT(a.id) AS moves
      FROM games g JOIN analysis a ON a.game_id = g.id
      WHERE g.user_id = ? ${tournamentId ? 'AND g.tournament_id = ?' : ''}
        AND ((g.user_color = 'white' AND a.move_number % 2 = 1) OR (g.user_color = 'black' AND a.move_number % 2 = 0))
      GROUP BY g.id ORDER BY g.date, g.id
    `, tournamentId ? [userId, tournamentId] : [userId]);
    return rows.map(row => ({ ...row, loss: Number(row.loss) || 0, moves: Number(row.moves) }));
  }

  /**
   * Trends, separately for classical, rapid and blitz, because FIDE rates them separately.
   * The rating comes from the tournaments, so events without a PGN count too;
   * the centipawn loss needs the moves. The top level is the class he played most.
   */
  async getTrendsData(userId) {
    const entries = (await loadResults(this.database, userId)).filter(entry => entry.rounds.length).reverse();
    if (entries.length === 0) return null;
    const losses = await this.ownLossPerGame(userId);

    const byTimeClass = [...new Set(entries.map(entry => entry.timeClass))].map(timeClass => {
      const own = entries.filter(entry => entry.timeClass === timeClass);
      const ratingProgression = this.trendCalculator.calculateRatingProgression(own.map(entry => ({
        date: entry.startDate || entry.rounds[0].date,
        playerRating: entry.player?.rating || entry.rounds.find(round => round.ownRating)?.ownRating
      })));
      const centipawnTrend = this.trendCalculator.calculateCentipawnLossTrend(losses
        .filter(game => (game.time_class || null) === timeClass)
        .map(game => ({ date: game.date || String(game.created_at), avgCentipawnLoss: Math.round(game.loss), moveCount: game.moves })));
      const rounds = own.reduce((sum, entry) => sum + entry.results.total.games, 0);
      return {
        timeClass, rounds, ratingProgression, centipawnTrend,
        summary: { ...this.trendCalculator.generateTrendSummary(ratingProgression, centipawnTrend), totalGames: rounds }
      };
    }).sort((a, b) => b.rounds - a.rounds);

    return { ...byTimeClass[0], byTimeClass, lastUpdated: new Date().toISOString() };
  }

  /**
   * His rating in each round, with the time class it belongs to
   */
  async getRatingTrends(tournamentId, userId) {
    const entries = (await loadResults(this.database, userId)).filter(entry => !tournamentId || entry.id === tournamentId).reverse();
    const rounds = entries.flatMap(entry => entry.rounds.map(round => ({ ...round, timeClass: entry.timeClass }))).filter(round => round.ownRating);
    return {
      data: rounds.map((round, index) => ({ gameNumber: index + 1, rating: round.ownRating, date: round.date, timeClass: round.timeClass }))
    };
  }

  /**
   * Get centipawn loss progression trend
   */
  async getCentipawnLossTrends(tournamentId, userId) {
    const games = await this.ownLossPerGame(userId, tournamentId);
    return {
      data: games.map((game, index) => ({
        gameNumber: index + 1, avgCentipawnLoss: Math.round(game.loss), date: game.date, timeClass: game.time_class || null
      }))
    };
  }

  /**
   * Generate heatmap from blunder data
   */
  async generateHeatmap(userId, tournamentId = null) {
    const blunders = await this.database.all(`
      SELECT bd.square, bd.severity, bd.move_san
      FROM blunder_details bd JOIN games g ON bd.game_id = g.id
      WHERE g.user_id = ? ${tournamentId ? 'AND g.tournament_id = ?' : ''} AND bd.is_blunder = 1
    `, tournamentId ? [userId, tournamentId] : [userId]);

    if (blunders.length === 0) return { heatmap: [], problematicSquares: [] };

    const games = [{ blunders: blunders.map(b => ({ square: b.square, severity: b.severity || 1, move: b.move_san })) }];
    const heatmap = this.heatmapCalculator.calculateHeatmap(games);
    const problematicSquares = this.heatmapCalculator.getMostProblematicSquares();

    return { heatmap, problematicSquares };
  }

  /**
   * Get games list with opening detection
   */
  async getGamesList(userId, limit = 50, tournamentId = null) {
    const tournamentFilter = tournamentId ? 'AND tournament_id = ?' : '';
    const params = tournamentId ? [userId, tournamentId] : [userId];

    const games = await this.database.all(`
      SELECT id, white_player, black_player, result, date, event, white_elo, black_elo, moves_count, created_at, pgn_content
      FROM games WHERE user_id = ? ${tournamentFilter} ORDER BY created_at DESC LIMIT ?
    `, [...params, limit]);

    const gamesWithOpenings = await Promise.all(games.map(async (game) => {
      let opening = null;
      if (game.pgn_content) {
        const ecoMatch = game.pgn_content.match(/\[ECO "([^"]+)"\]/);
        if (ecoMatch) {
          const ecoCode = ecoMatch[1];
          const openingRow = await this.database.get(`SELECT opening_name FROM chess_openings WHERE eco_code = ?`, [ecoCode]);
          opening = openingRow?.opening_name;
        }
        if (!opening) {
          const openingDetector = require('../models/opening-detector');
          const detected = openingDetector.detect(game.pgn_content);
          if (detected) opening = detected.name;
        }
      }
      return { ...game, opening: opening || 'Unknown Opening' };
    }));

    return gamesWithOpenings;
  }
}

module.exports = DashboardService;
