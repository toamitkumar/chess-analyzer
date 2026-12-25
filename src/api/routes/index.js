/**
 * API Routes Index
 *
 * Central router that aggregates all domain-specific routes
 *
 * Note: Upload routes require special middleware to be passed in
 * from api-server.js (uploadLimiter, checkAccessCode, multer)
 */

const express = require('express');

// Import domain routes
const tournamentRoutes = require('./tournament.routes');
const gameRoutes = require('./game.routes');
const blunderRoutes = require('./blunder.routes');
const healthRoutes = require('./health.routes');
const dashboardRoutes = require('./dashboard.routes');
const insightsRoutes = require('./insights.routes');
const rateLimit = require('express-rate-limit');
const UploadController = require('../controllers/upload.controller');
const TournamentImportController = require('../controllers/tournament-import.controller');
// TODO: Add other routes as they're created
// const puzzleRoutes = require('./puzzle.routes');
// const learningPathRoutes = require('./learningPath.routes');

/**
 * Configure all API routes
 * @param {Object} middleware - Required middleware and services for upload routes
 * @param {Function} middleware.uploadLimiter - Rate limiter for uploads
 * @param {Function} middleware.checkAccessCode - Access code validator
 * @param {Function} middleware.multerUpload - Multer file upload middleware
 * @param {Function} middleware.sharedAnalyzer - Function that returns shared Stockfish analyzer instance
 */
function configureRoutes(middleware = {}) {
  const router = express.Router();

  // Create upload controller with shared analyzer (if available)
  const sharedAnalyzer = middleware.sharedAnalyzer ? middleware.sharedAnalyzer() : null;
  const uploadController = new UploadController(sharedAnalyzer);

  // Tournament import. Every pasted PGN is checked, so it gets its own, higher limit;
  // reading progress is not limited.
  const importController = new TournamentImportController(sharedAnalyzer);
  const importLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 150,
    message: { error: 'Too many requests, please try again in a few minutes' }
  });
  router.post('/tournament-import/check', importLimiter, importController.check.bind(importController));
  router.post('/tournament-import/start', importLimiter, importController.start.bind(importController));
  router.get('/tournament-import/:id', importController.progress.bind(importController));

  // Mount standard routes
  router.use('/tournaments', tournamentRoutes);
  router.use('/games', gameRoutes);
  router.use('/blunders', blunderRoutes);
  router.use('/health', healthRoutes);
  router.use('/insights', insightsRoutes);  // Insights routes at /api/insights/
  router.use('/', dashboardRoutes);  // Dashboard routes mounted at root /api/

  // Mount upload routes with required middleware
  // Note: Authentication is handled by global requireAuth middleware in api-server.js
  if (middleware.uploadLimiter && middleware.multerUpload) {
    // File upload endpoints (multipart/form-data)
    router.post('/upload',
      middleware.uploadLimiter,
      middleware.multerUpload.single('pgn'),
      uploadController.upload.bind(uploadController)
    );
    router.post('/upload/pgn',
      middleware.uploadLimiter,
      middleware.multerUpload.single('pgn'),
      uploadController.upload.bind(uploadController)
    );

    // Manual PGN entry endpoint (JSON)
    router.post('/manual-pgn',
      middleware.uploadLimiter,
      uploadController.manualEntry.bind(uploadController)
    );
  }

  // TODO: Mount other routes
  // router.use('/puzzles', puzzleRoutes);
  // router.use('/learning-path', learningPathRoutes);

  // Special route for tournament-folders (doesn't fit the pattern)
  const tournamentController = require('../controllers/tournament.controller');
  router.get('/tournament-folders', tournamentController.listFolders.bind(tournamentController));

  return router;
}

module.exports = configureRoutes;
