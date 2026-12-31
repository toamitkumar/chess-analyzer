// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const HeatmapCalculator = require('../models/HeatmapCalculator');
const { getDatabase } = require('../models/database');
const { getFileStorage } = require('../models/file-storage');
const { getTournamentManager } = require('../models/tournament-manager');
const { getTournamentAnalyzer } = require('../models/tournament-analyzer');
const { API_CONFIG } = require('../config/app-config');
const { checkAccessCode } = require('../middleware/access-code');
const { requireAuth } = require('../middleware/supabase-auth');
const { isMockAuth, localOnly } = require('../middleware/mock-auth');

// Import route configuration function
const configureRoutes = require('./routes');

const app = express();
const port = API_CONFIG.port;

// Rate limiter for upload endpoint
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 uploads per 15 minutes per IP
  message: 'Too many uploads from this IP, please try again later',
  standardHeaders: true,
  legacyHeaders: false
});

// Multer configuration for file uploads (stored in memory)
const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB file size limit
  }
});

// Initialize database, file storage, tournament manager, analyzer, and shared Stockfish instance
let database = null;
let fileStorage = null;
let tournamentManager = null;
let tournamentAnalyzer = null;
let sharedAnalyzer = null;

async function initializeServices() {
  try {
    database = getDatabase();
    await database.initialize();

    fileStorage = getFileStorage();

    tournamentManager = getTournamentManager();
    await tournamentManager.initialize();

    tournamentAnalyzer = getTournamentAnalyzer();
    await tournamentAnalyzer.initialize();

    // Initialize shared Stockfish analyzer (SINGLETON)
    console.log('🔧 Initializing shared Stockfish engine...');
    const ChessAnalyzer = require('../models/analyzer');
    sharedAnalyzer = new ChessAnalyzer();

    // Wait for Stockfish to be ready
    await new Promise((resolve) => {
      const checkReady = () => {
        if (sharedAnalyzer.isReady) {
          console.log('✅ Shared Stockfish engine ready');
          resolve();
        } else {
          setTimeout(checkReady, 200);
        }
      };

      // Timeout after 60 seconds (some machines need more time)
      setTimeout(() => {
        console.log('⚠️ Stockfish initialization timeout after 60s, server will continue but analysis may fail');
        resolve();
      }, 60000);

      checkReady();
    });

    console.log('✅ All services initialized');
  } catch (error) {
    console.error('❌ Service initialization failed:', error);
    process.exit(1);
  }
}

// With mock login there is no token to protect the data, so refuse other sites and addresses
app.use(localOnly);

// CORS middleware
app.use((req, res, next) => {
  // and other websites open in the same browser must not be able to read the answers
  if (isMockAuth()) return next();

  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Access-Code');
  
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
  } else {
    next();
  }
});

// Serve Angular static files
app.use(express.static(path.join(__dirname, '../../frontend/dist/chess-analyzer')));
app.use(express.json({ limit: '10mb' }));
app.use(express.text({ limit: '10mb', type: 'text/plain' }));

// Tells the frontend which login to use. Public, and also used as the container health check
app.get('/api/auth/mode', (req, res) => {
  res.json({ mode: isMockAuth() ? 'mock' : 'supabase' });
});

// Authentication middleware
// Require authentication for all API endpoints except health check
app.use('/api/health', (req, res, next) => next()); // Skip auth for health check
app.use('/api/*', requireAuth);

// NOTE: API routes are configured AFTER services initialize in startServer()
// This ensures sharedAnalyzer is ready before routes are created

app.get('/api/heatmap', async (req, res) => {
  try {
    const calculator = new HeatmapCalculator();
    const mockGames = [
      {
        blunders: [
          { move: 'Nf3-e5', square: 'e5', severity: 2 },
          { move: 'Qd1-h5', square: 'h5', severity: 1 }
        ]
      },
      {
        blunders: [
          { move: 'Bc8-g4', square: 'g4', severity: 3 },
          { move: 'Ke8-f7', square: 'f7', severity: 2 },
          { move: 'Nf3-e5', square: 'e5', severity: 1 }
        ]
      }
    ];
    
    const heatmap = calculator.calculateHeatmap(mockGames);
    const problematicSquares = calculator.getMostProblematicSquares();
    res.json({ heatmap, problematicSquares });
  } catch (error) {
    console.error('Heatmap API error:', error);
    res.status(500).json({ error: 'Failed to generate heatmap data' });
  }
});

// Enhanced performance API with tournament filtering (merged with performance-db)
app.get('/api/performance', async (req, res) => {
  try {
    const tournamentId = req.query.tournament ? parseInt(req.query.tournament) : null;
    console.log(`📊 Performance data requested${tournamentId ? ` for tournament ${tournamentId}` : ' (overall)'}`);
    
    if (!database) {
      throw new Error('Database not initialized');
    }
    
    const performanceData = await database.getPerformanceMetrics(tournamentId, req.userId);
    res.json(performanceData);
  } catch (error) {
    console.error('Performance API error:', error);
    
    // Fallback data
    const fallbackData = {
      white: { games: 0, winRate: 0, avgAccuracy: 0, blunders: 0 },
      black: { games: 0, winRate: 0, avgAccuracy: 0, blunders: 0 },
      overall: { avgAccuracy: 0, totalBlunders: 0 }
    };
    
    res.json(fallbackData);
  }
});

// Database-integrated API routes (merged into /api/performance above)

app.get('/api/heatmap-db', async (req, res) => {
  try {
    console.log('🔥 Database heatmap data requested');
    
    if (!database) {
      throw new Error('Database not initialized');
    }
    
    // Get blunder data from database
    const blunderData = await database.all(`
      SELECT 
        SUBSTR(a.move, -2) as square,
        COUNT(*) as count,
        AVG(a.centipawn_loss) as avg_loss
      FROM analysis a
      JOIN games g ON a.game_id = g.id
      WHERE g.user_id = ?
        AND ((g.user_color = 'white' AND a.move_number % 2 = 1) OR (g.user_color = 'black' AND a.move_number % 2 = 0))
        AND a.is_blunder = TRUE
        AND SUBSTR(a.move, -2) GLOB '[a-h][1-8]'
      GROUP BY square
    `, [req.userId]);
    
    // Generate full heatmap with database data
    const heatmapData = [];
    for (let rank = 7; rank >= 0; rank--) {
      for (let file = 0; file < 8; file++) {
        const square = String.fromCharCode(97 + file) + (rank + 1);
        const blunder = blunderData.find(b => b.square === square);
        
        heatmapData.push({
          square,
          file,
          rank,
          count: blunder ? blunder.count : 0,
          severity: blunder ? Math.round(blunder.avg_loss) : 0,
          intensity: blunder ? Math.min(1, blunder.count * 0.3) : 0
        });
      }
    }
    
    res.json(heatmapData);
  } catch (error) {
    console.error('Database heatmap API error:', error);
    
    // Fallback to empty heatmap
    const emptyHeatmap = [];
    for (let rank = 7; rank >= 0; rank--) {
      for (let file = 0; file < 8; file++) {
        const square = String.fromCharCode(97 + file) + (rank + 1);
        emptyHeatmap.push({
          square, file, rank,
          count: 0, severity: 0, intensity: 0
        });
      }
    }
    
    res.json(emptyHeatmap);
  }
});

// NOTE: Catch-all route moved inside startServer() to ensure it's registered AFTER API routes

// Initialize services and start server
async function startServer() {
  try {
    await initializeServices();

    // Configure and mount API routes AFTER services are initialized
    // This ensures sharedAnalyzer is ready when routes are created
    console.log('🔧 Configuring API routes with shared analyzer...');
    const apiRoutes = configureRoutes({
      uploadLimiter: uploadLimiter,
      checkAccessCode: checkAccessCode,
      multerUpload: multerUpload,
      sharedAnalyzer: () => sharedAnalyzer  // Now sharedAnalyzer is initialized!
    });
    app.use('/api', apiRoutes);
    console.log('✅ API routes configured');

    // Serve Angular app for all non-API routes (MUST BE LAST)
    app.get('*', (req, res) => {
      // Only serve Angular for non-API routes
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found' });
      }
      res.sendFile(path.join(__dirname, '../../frontend/dist/chess-analyzer/index-angular.html'));
    });
    console.log('✅ Catch-all route configured');

    const server = app.listen(port, () => {
      console.log(`🚀 Chess Performance Dashboard running at http://localhost:${port}`);
      console.log(`📊 API available at http://localhost:${port}/api/performance`);
      console.log(`💾 Database API at http://localhost:${port}/api/performance-db`);
      console.log(`🔥 Heatmap API at http://localhost:${port}/api/heatmap-db`);
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`❌ Port ${port} is already in use. Please stop the existing server or use a different port.`);
      } else {
        console.error('❌ Server error:', err.message);
      }
      process.exit(1);
    });

    // Graceful shutdown
    process.on('SIGINT', async () => {
      console.log('\n🛑 Shutting down server...');
      server.close(async () => {
        if (sharedAnalyzer) {
          console.log('🔒 Closing shared Stockfish engine...');
          await sharedAnalyzer.close();
        }
        if (database) {
          await database.close();
        }
        console.log('✅ Server shut down gracefully');
        process.exit(0);
      });
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Start the server
startServer();

module.exports = app;
