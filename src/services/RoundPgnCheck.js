/**
 * Checks the text pasted for one round and reads the game out of it.
 *
 * errors stop the game from being added, warnings do not. Missing tags, "?" names and
 * a "*" result are normal: chess-results supplies those.
 * No database, network or engine here.
 */

const { Chess } = require('chess.js');
const { mainLine, nameKey, nameMatch } = require('./PgnText');

const START_FEN = new Chess().fen();
const SHORT_GAME_MOVES = 10;
const TAG = /^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/;
const OPEN_TAG = /^\s*\[\w+(\s+"[^"]*)?$/;
const MOVE = /^(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNqrbn])?|O-O(?:-O)?)[+#]*$/;
// Named one by one: the old entry form wrote the speed ("Rapid", "Classic") into this tag.
const OTHER_GAMES = /960|fischer|freestyle|crazyhouse|bughouse|antichess|suicide|giveaway|atomic|horde|king of the hill|racing kings|three[- ]?check/i;
const NO_NAME = new Set(['', 'white', 'black', 'anonymous', 'unknown', 'nn', 'player', 'opponent', 'your opponent']);

/** WhatsApp puts "[24/12/26, 3:15 pm] Name: " or "24/12/2026, 15:15 - Name: " before a copied message. */
function removeChatText(text) {
  return String(text || '')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/^\[[^\]"%\n]*\d{1,2}[:.]\d{2}[^\]"%\n]*\] [^:\n"]{1,60}: ?/gm, '')
    .replace(/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},? \d{1,2}[:.]\d{2}(?::\d{2})?(?: ?[ap]\.?m\.?)? - [^:\n"]{1,60}: ?/gim, '')
    .replace(/<This message was edited>/gi, '')
    .replace(/½-½|1\/2 ?- ?1\/2/g, '1/2-1/2')
    .replace(/\b0-0-0\b/g, 'O-O-O')
    .replace(/\b0-0\b/g, 'O-O');
}

/** Separates tags from moves. Lines inside { comments } never count as tags. */
function split(text) {
  const tags = {};
  const moveLines = [];
  let tagBlocks = 0;
  let inTags = false;
  let inComment = false;
  let movesBeforeTags = false;
  let openTag = false;

  for (const line of text.split('\n')) {
    const tag = !inComment && line.match(TAG);
    if (tag) {
      if (!inTags) {
        tagBlocks++;
        // Words before the first tag, such as "round 3", are chat; moves are another game.
        if (tagBlocks === 1) {
          movesBeforeTags = /\b1\s*\.\s*[a-hNO]/.test(moveLines.join(' '));
          moveLines.length = 0;
        }
      }
      inTags = true;
      if (!(tag[1] in tags)) tags[tag[1]] = tag[2].replace(/\\(["\\])/g, '$1').trim();
      continue;
    }
    if (!inComment && OPEN_TAG.test(line)) {
      openTag = true;
      continue;
    }
    if (line.trim()) inTags = false;
    moveLines.push(line);
    for (const char of line) {
      if (char === '{') inComment = true;
      else if (char === '}') inComment = false;
    }
  }

  let moveText = moveLines.join('\n');
  if (tagBlocks === 0) {
    const start = moveText.search(/\b1\s*\.\s*[a-hNO]/);
    if (start > 0) moveText = moveText.slice(start);
  }
  return { tags, moveText, tagBlocks, movesBeforeTags, openTag, openComment: inComment };
}

/** The moves without comments and side lines, but with numbers and results still in place. */
function outline(moveText) {
  let depth = 0;
  let inComment = false;
  let kept = '';
  for (const char of moveText) {
    if (inComment) inComment = char !== '}';
    else if (char === '{') inComment = true;
    else if (char === '(') depth++;
    else if (char === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) kept += char;
  }
  return { kept, openSideLine: depth > 0 };
}

const isName = name => !NO_NAME.has(nameKey(name));
const place = ply => `${Math.floor(ply / 2) + 1}${ply % 2 ? '...' : '.'}`;

/**
 * @param {string} text what was pasted
 * @param {Object} [round] from chess-results: color, player, opponent, result ('1-0', '0-1', '1/2-1/2')
 * @param {Array}  [otherGames] games already added: { round, moves }
 */
function checkRoundPgn(text, round = {}, otherGames = []) {
  const errors = [];
  const warnings = [];
  let colorConflict = false;
  let colorWarning = null;
  const parts = split(removeChatText(text));
  const { tags, moveText } = parts;
  const { kept, openSideLine } = outline(moveText);
  const chess = new Chess();
  const answer = () => {
    const moves = chess.history();
    const final = chess.isCheckmate() ? (chess.turn() === 'w' ? '0-1' : '1-0') : chess.isStalemate() ? '1/2-1/2' : null;
    return { ok: errors.length === 0, errors, warnings, colorConflict, colorWarning, moves, movesCount: Math.ceil(moves.length / 2), tags, final };
  };

  const several = parts.tagBlocks > 1 || parts.movesBeforeTags ||
    /(?:^|\s)(?:1-0|0-1|1\/2-1\/2|\*)\s+\S*\s*[a-hKQRBNO]/.test(kept) ||
    (kept.match(/(?:^|\s)1\s*\.(?!\s*\.)/g) || []).length > 1;
  if (several) {
    errors.push('This is more than one game. Paste only the game of this round');
    return answer();
  }
  if (OTHER_GAMES.test(tags.Variant || '')) {
    errors.push(`This is a ${tags.Variant} game, not standard chess`);
    return answer();
  }
  if (tags.FEN && tags.FEN !== START_FEN) {
    errors.push('This starts from a set-up position, not from the beginning of the game');
    return answer();
  }

  const tokens = mainLine(moveText);
  const cutOff = parts.openComment || openSideLine || parts.openTag;
  if (!tokens.some(token => MOVE.test(token))) {
    errors.push(cutOff ? 'The text is cut off before the moves. Copy the whole message again' : 'No chess moves found in this text');
    return answer();
  }

  for (const [index, token] of tokens.entries()) {
    try {
      chess.move(token);
    } catch {
      const at = place(chess.history().length);
      if (MOVE.test(token)) errors.push(`Move ${at} ${token} is not legal. Check it against the scoresheet`);
      else if (index === tokens.length - 1 && /^[KQRBNOa-h][a-h1-8x=-]{0,4}$/.test(token)) errors.push(`The text is cut off at move ${at} "${token}". Copy the whole message again`);
      else errors.push(`"${token.slice(0, 30)}" at move ${at} is not a chess move`);
      return answer();
    }
  }
  if (cutOff) {
    errors.push(`The text is cut off after move ${Math.ceil(chess.history().length / 2)}. Copy the whole message again`);
    return answer();
  }

  const played = chess.history().join(' ');
  const same = otherGames.find(game => game.moves.join(' ') === played);
  if (same) {
    errors.push(`This is the same game as round ${same.round}`);
    return answer();
  }

  const { final } = answer();
  const written = ['1-0', '0-1', '1/2-1/2'].find(result => result === tags.Result) ||
    (kept.trim().match(/(?:^|\s)(1-0|0-1|1\/2-1\/2)$/) || [])[1];
  if (round.result && final && final !== round.result) {
    warnings.push(`The game ends in ${chess.isCheckmate() ? 'checkmate' : 'stalemate'} (${final}), but chess-results says ${round.result}`);
  } else if (round.result && written && written !== round.result) {
    warnings.push(`The PGN says ${written}, but chess-results says ${round.result}`);
  }

  if (round.color) {
    const [own, other] = round.color === 'white' ? [tags.White, tags.Black] : [tags.Black, tags.White];
    // The better match counts: an opponent can share a surname with the player.
    if (round.player && isName(other) && nameMatch(round.player, other) > nameMatch(round.player, own)) {
      colorConflict = true;
      colorWarning = `In the PGN he has ${round.color === 'white' ? 'Black' : 'White'}, but chess-results says ${round.color === 'white' ? 'White' : 'Black'}`;
      warnings.push(colorWarning);
    } else if (round.opponent && isName(other) && nameMatch(round.opponent, other) === 0) {
      warnings.push(`The PGN names "${other}" as the opponent, but this round was against ${round.opponent}`);
    }
  }

  const count = Math.ceil(chess.history().length / 2);
  if (count < SHORT_GAME_MOVES && !final) warnings.push(`Only ${count} ${count === 1 ? 'move' : 'moves'}. Check that nothing is missing`);
  return answer();
}

/** Cuts a text with several games into one piece per tag block. */
function splitGames(text) {
  const games = [];
  let hasMoves = true;
  let inComment = false;
  for (const line of removeChatText(text).split('\n')) {
    const isTag = !inComment && TAG.test(line);
    if (isTag && hasMoves) {
      games.push([]);
      hasMoves = false;
    } else if (!isTag && line.trim()) {
      if (games.length === 0) games.push([]);
      hasMoves = true;
      for (const char of line) {
        if (char === '{') inComment = true;
        else if (char === '}') inComment = false;
      }
    }
    if (games.length) games[games.length - 1].push(line);
  }
  return games.map(lines => lines.join('\n').trim()).filter(Boolean);
}

/** Finds the round of each game by the opponent's name. The Round tag only decides between equals. */
function assignGames(text, rounds, player) {
  const placed = {};
  const unplaced = [];
  for (const game of splitGames(text)) {
    const { tags } = split(game);
    const names = [tags.White, tags.Black].filter(isName);
    const opponent = names.length === 2 && nameMatch(player, names[0]) > nameMatch(player, names[1]) ? names[1] : names[0];
    const ranked = rounds
      .filter(round => round.played && !(round.round in placed))
      .map(round => ({ round: round.round, score: nameMatch(round.opponent, opponent || '') + (String(round.round) === tags.Round ? 0.1 : 0) }))
      .filter(({ score }) => score >= 0.5)
      .sort((a, b) => b.score - a.score);
    if (ranked.length && ranked[0].score !== ranked[1]?.score) placed[ranked[0].round] = game;
    else unplaced.push(names.join(' – ') || `${game.slice(0, 40)}…`);
  }
  return { placed, unplaced };
}

const tagsOf = text => split(removeChatText(text)).tags;

module.exports = { checkRoundPgn, removeChatText, assignGames, splitGames, tagsOf };
