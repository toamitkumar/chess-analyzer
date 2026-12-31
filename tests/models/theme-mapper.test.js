const {
  getLichessThemes,
  getBlunderThemes,
  themesMatch,
  getMatchingBlunderThemes
} = require('../../src/models/theme-mapper');

describe('ThemeMapper', () => {
  describe('getLichessThemes', () => {
    it('returns Lichess themes for known blunder theme', () => {
      const themes = getLichessThemes('gave_up_mate');
      expect(themes).toContain('mate');
      expect(themes).toContain('mateIn2');
    });

    it('returns empty array for unknown theme', () => {
      expect(getLichessThemes('unknown_theme')).toEqual([]);
    });
  });

  describe('getBlunderThemes', () => {
    it('returns blunder themes for known Lichess theme', () => {
      const themes = getBlunderThemes('hangingPiece');
      expect(themes).toContain('lost_material');
      expect(themes).toContain('missed_material');
    });

    it('returns empty array for unknown theme', () => {
      expect(getBlunderThemes('unknownTheme')).toEqual([]);
    });
  });

  describe('themesMatch', () => {
    it('returns true when puzzle theme matches blunder theme', () => {
      expect(themesMatch('advantage middlegame short', 'no_clear_cause')).toBe(true);
    });

    it('returns true for hangingPiece matching lost_material', () => {
      expect(themesMatch('hangingPiece endgame', 'lost_material')).toBe(true);
    });

    it('returns false when no themes match', () => {
      expect(themesMatch('fork pin', 'gave_up_mate')).toBe(false);
    });

    it('returns false for unknown blunder theme', () => {
      expect(themesMatch('advantage', 'unknown')).toBe(false);
    });
  });

  describe('getMatchingBlunderThemes', () => {
    it('returns all matching blunder themes for puzzle', () => {
      const matches = getMatchingBlunderThemes('hangingPiece advantage');
      expect(matches).toContain('lost_material');
      expect(matches).toContain('no_clear_cause');
    });

    it('returns empty array when no matches', () => {
      expect(getMatchingBlunderThemes('unknownTheme')).toEqual([]);
    });

    it('deduplicates results', () => {
      const matches = getMatchingBlunderThemes('hangingPiece trappedPiece');
      const uniqueMatches = [...new Set(matches)];
      expect(matches.length).toBe(uniqueMatches.length);
    });
  });
});
