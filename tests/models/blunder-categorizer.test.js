const { Chess } = require('chess.js');
const BlunderCategorizer = require('../../src/models/blunder-categorizer');

describe('BlunderCategorizer', () => {
  let categorizer;

  beforeEach(() => {
    categorizer = new BlunderCategorizer();
  });

  describe('constructor', () => {
    test('should initialize with severity thresholds', () => {
      expect(categorizer.SEVERITY_THRESHOLDS).toEqual({
        minor: 150,
        moderate: 300,
        major: 500,
        critical: 501
      });
    });
  });

  describe('determinePhase()', () => {
    test('should return "opening" for moves 1-10', () => {
      expect(categorizer.determinePhase(1)).toBe('opening');
      expect(categorizer.determinePhase(5)).toBe('opening');
      expect(categorizer.determinePhase(10)).toBe('opening');
    });

    test('should return "middlegame" for moves 11-30', () => {
      expect(categorizer.determinePhase(11)).toBe('middlegame');
      expect(categorizer.determinePhase(25)).toBe('middlegame');
      expect(categorizer.determinePhase(30)).toBe('middlegame');
    });

    test('should return "endgame" for moves 31+', () => {
      expect(categorizer.determinePhase(31)).toBe('endgame');
      expect(categorizer.determinePhase(50)).toBe('endgame');
      expect(categorizer.determinePhase(100)).toBe('endgame');
    });
  });

  describe('calculateSeverity()', () => {
    test('should return "minor" for CP loss < 150', () => {
      expect(categorizer.calculateSeverity(50)).toBe('minor');
      expect(categorizer.calculateSeverity(100)).toBe('minor');
      expect(categorizer.calculateSeverity(149)).toBe('minor');
    });

    test('should return "moderate" for CP loss 150-299', () => {
      expect(categorizer.calculateSeverity(150)).toBe('moderate');
      expect(categorizer.calculateSeverity(200)).toBe('moderate');
      expect(categorizer.calculateSeverity(299)).toBe('moderate');
    });

    test('should return "major" for CP loss 300-499', () => {
      expect(categorizer.calculateSeverity(300)).toBe('major');
      expect(categorizer.calculateSeverity(400)).toBe('major');
      expect(categorizer.calculateSeverity(499)).toBe('major');
    });

    test('should return "critical" for CP loss >= 501', () => {
      expect(categorizer.calculateSeverity(500)).toBe('major');
      expect(categorizer.calculateSeverity(501)).toBe('critical');
      expect(categorizer.calculateSeverity(1000)).toBe('critical');
    });
  });

  describe('calculateDifficulty()', () => {
    test('should return difficulty between 1-5 for a loss of material with low CP loss', () => {
      const difficulty = categorizer.calculateDifficulty(100, 'lost_material', 'opening');
      expect(difficulty).toBeGreaterThanOrEqual(1);
      expect(difficulty).toBeLessThanOrEqual(5);
    });

    test('should increase difficulty for high CP loss', () => {
      const lowDiff = categorizer.calculateDifficulty(100, 'no_clear_cause', 'opening');
      const highDiff = categorizer.calculateDifficulty(600, 'no_clear_cause', 'opening');
      expect(highDiff).toBeGreaterThan(lowDiff);
    });

    test('should increase difficulty when there is no clear cause', () => {
      const easyDiff = categorizer.calculateDifficulty(300, 'lost_material', 'opening');
      const hardDiff = categorizer.calculateDifficulty(300, 'no_clear_cause', 'opening');
      expect(hardDiff).toBeGreaterThan(easyDiff);
    });

    test('should increase difficulty for endgame phase', () => {
      const midDiff = categorizer.calculateDifficulty(300, 'no_clear_cause', 'middlegame');
      const endDiff = categorizer.calculateDifficulty(300, 'no_clear_cause', 'endgame');
      expect(endDiff).toBeGreaterThan(midDiff);
    });

    test('should cap difficulty at 5', () => {
      const difficulty = categorizer.calculateDifficulty(1000, 'no_clear_cause', 'endgame');
      expect(difficulty).toBeLessThanOrEqual(5);
    });

    test('should have minimum difficulty of 1', () => {
      const difficulty = categorizer.calculateDifficulty(50, 'lost_material', 'opening');
      expect(difficulty).toBeGreaterThanOrEqual(1);
    });
  });

  describe('categorizeBlunder()', () => {
    const move = (moveNumber, centipawnLoss) => ({
      fen: new Chess().fen(), moveNumber, centipawnLoss, playedLine: ['e2e4'], bestLine: ['d2d4'], evaluationBefore: 50, evaluationAfter: -150
    });

    test('should put phase, cause, severity and difficulty together', () => {
      expect(categorizer.categorizeBlunder(move(5, 200))).toEqual({
        phase: 'opening', tactical_theme: 'no_clear_cause', blunder_severity: 'moderate', difficulty_level: 2
      });
      expect(categorizer.categorizeBlunder(move(25, 300))).toMatchObject({ phase: 'middlegame', blunder_severity: 'major' });
      expect(categorizer.categorizeBlunder(move(45, 600))).toMatchObject({ phase: 'endgame', blunder_severity: 'critical', difficulty_level: 5 });
    });
  });
});
