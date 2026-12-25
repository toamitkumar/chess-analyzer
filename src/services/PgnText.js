/** Small helpers for reading PGN text. No database, network or engine here. */

const RESULTS = ['1-0', '0-1', '1/2-1/2'];

/** Keep only the moves played: drop comments, side lines (nested too), marks and numbers. */
function mainLine(moveText) {
  let depth = 0;
  let inComment = false;
  let kept = '';
  for (const char of moveText) {
    if (inComment) {
      if (char === '}') inComment = false;
    } else if (char === '{') {
      inComment = true;
      kept += ' ';
    } else if (char === '(') {
      depth++;
      kept += ' ';
    } else if (char === ')') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0) {
      kept += char;
    }
  }
  return kept
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .split(/\s+/)
    .map(token => token.replace(/[!?]+$/, ''))
    .filter(token => token && token !== '*' && !RESULTS.includes(token));
}

/** "Player, Sample" and "sample player" are the same person. */
function nameKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .sort()
    .join(' ');
}

/**
 * How much of a person's name is found in another spelling, from 0 to 1.
 * "SamplePlayer1213" holds all of "Player, Sample"; "Example, Player Two" holds half of it.
 */
function nameMatch(person, written) {
  const words = nameKey(person).split(' ').filter(word => word.length > 1);
  const letters = nameKey(written).replace(/ /g, '');
  const known = nameKey(written).split(' ');
  if (words.length === 0) return 0;
  return words.filter(word => known.includes(word) || (word.length > 3 && letters.includes(word))).length / words.length;
}

/**
 * Accepts 90+30, 15+10 (minutes) or 5400+30, 900+10 (seconds), or just the word.
 * Speed follows FIDE: base time plus 60 increments, 60 min or more is classical,
 * more than 10 min is rapid, the rest is blitz.
 */
function timeClassOf(timeControl) {
  const text = String(timeControl || '').trim().toLowerCase();
  const word = text.match(/^(classic|standard|rapid|blitz)/);
  if (word) return word[1] === 'standard' || word[1] === 'classic' ? 'classical' : word[1];

  const numbers = text.match(/^(\d+)\s*(?:m|min|mins|minutes|s|sec|secs|seconds|')?\s*(?:\+\s*(\d+)\s*(?:s|sec|secs|seconds|")?)?$/);
  if (!numbers) return null;
  const base = Number(numbers[1]);
  if (base === 0) return null;
  // OTB games never give 3 hours as a base, so 180 and up can only be seconds.
  const inSeconds = /^\d+\s*s/.test(text) || (base >= 180 && !/^\d+\s*(m|')/.test(text));
  const minutes = (inSeconds ? base / 60 : base) + Number(numbers[2] || 0);
  if (minutes >= 60) return 'classical';
  return minutes > 10 ? 'rapid' : 'blitz';
}

module.exports = { mainLine, nameKey, nameMatch, timeClassOf };
