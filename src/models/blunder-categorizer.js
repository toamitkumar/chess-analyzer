const { phaseOfMove } = require('./game-phase');
const { causeOf } = require('./blunder-cause');

/** Phase, cause, severity (minor to critical) and difficulty (1-5) of a poor move */
class BlunderCategorizer {
  constructor() {
    // Centipawn loss thresholds for severity
    this.SEVERITY_THRESHOLDS = {
      minor: 150,      // 0-150 CP loss
      moderate: 300,   // 150-300 CP loss
      major: 500,      // 300-500 CP loss
      critical: 501    // 500+ CP loss
    };
  }

  /** @param {Object} move - moveNumber, centipawnLoss, and what causeOf needs */
  categorizeBlunder({ moveNumber, centipawnLoss, ...lines }) {
    const phase = this.determinePhase(moveNumber);
    const cause = causeOf(lines);
    return {
      phase,
      tactical_theme: cause,
      blunder_severity: this.calculateSeverity(centipawnLoss),
      difficulty_level: this.calculateDifficulty(centipawnLoss, cause, phase)
    };
  }

  /**
   * Determine game phase based on move number
   */
  determinePhase(moveNumber) {
    return phaseOfMove(moveNumber);
  }

  /**
   * Calculate blunder severity based on centipawn loss
   */
  calculateSeverity(centipawnLoss) {
    if (centipawnLoss > 500) return 'critical';
    if (centipawnLoss >= 300) return 'major';
    if (centipawnLoss >= 150) return 'moderate';
    return 'minor';
  }

  /**
   * Calculate difficulty level (1-5)
   */
  calculateDifficulty(centipawnLoss, cause, phase) {
    let difficulty = 1;

    // Base difficulty on centipawn loss
    if (centipawnLoss > 500) difficulty += 2;
    else if (centipawnLoss > 300) difficulty += 1;

    // A mate or a loss of material is easier to see than a move that only makes the position worse
    if (cause === 'no_clear_cause') difficulty += 1;

    // Endgame blunders can be more subtle
    if (phase === 'endgame') {
      difficulty += 1;
    }

    return Math.min(5, Math.max(1, difficulty));
  }
}

module.exports = BlunderCategorizer;
