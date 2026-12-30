/**
 * POST /api/tournament-import/check      what chess-results has, and what is wrong with the PGNs
 * POST /api/tournament-import/start      start importing, answers at once with a job
 * GET  /api/tournament-import/:id        progress of that job
 */

const TournamentImportService = require('../../services/TournamentImportService');
const GameAnalysisService = require('../../services/GameAnalysisService');

class TournamentImportController {
  constructor(sharedAnalyzer = null, service = null) {
    this.service = service || new TournamentImportService({
      analysisService: sharedAnalyzer ? new GameAnalysisService(sharedAnalyzer) : null
    });
  }

  async respond(res, status, work) {
    try {
      res.status(status).json(await work());
    } catch (error) {
      if (!error.status) console.error('Tournament import request failed:', error);
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong while reading the tournament' });
    }
  }

  request(req) {
    const { link, games, text, colors, event, files, eventId } = req.body || {};
    const object = value => (value && typeof value === 'object' ? value : {});
    const list = value => (Array.isArray(value) ? value.slice(0, 200) : []);
    return {
      link, games: object(games), text: String(text || ''), colors: object(colors), eventId: Number(eventId) || null, userId: req.userId,
      event: event && typeof event === 'object' ? { ...event, games: list(event.games) } : null,
      files: list(files).map(file => ({ name: String(file?.name || ''), text: String(file?.text || '') }))
    };
  }

  check(req, res) {
    return this.respond(res, 200, () => this.service.check(this.request(req)));
  }

  start(req, res) {
    return this.respond(res, 202, () => this.service.startSync(this.request(req)));
  }

  progress(req, res) {
    return this.respond(res, 200, async () => this.service.getJob(req.params.id, req.userId));
  }
}

module.exports = TournamentImportController;
