/**
 * An event without a chess-results link: its facts come from the PGN tags.
 *
 * Tags are read once, when a file is added. After that the values on the screen count,
 * because the user may have corrected them. No database, network or engine here.
 */

const { checkRoundPgn, splitGames, tagsOf } = require('./RoundPgnCheck');
const { nameMatch, timeClassOf } = require('./PgnText');

const RESULTS = ['1-0', '0-1', '1/2-1/2'];
const COLORS = ['white', 'black'];
const oneOf = (list, value) => (list.includes(value) ? value : null);
const known = value => (/[\p{L}\p{N}]/u.test(value || '') ? String(value).trim() : null);

function wholeNumber(value, max) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= max ? number : null;
}

/** 2026-06-05 or 2026.06.05, and only a day that exists */
function dayOf(value) {
  const parts = String(value || '').match(/^(\d{4})[.-](\d{2})[.-](\d{2})$/);
  if (!parts) return null;
  const [year, month, day] = parts.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? parts.slice(1).join('.') : null;
}

/** The side that carries his name. Nothing is guessed: no name, no colour. */
function sideOf(player, tags) {
  const [white, black] = [tags.White, tags.Black].map(name => nameMatch(player, name));
  if (white === black || Math.max(white, black) < 0.5) return null;
  return white > black ? 'white' : 'black';
}

function rowFromTags(text, player, fileRound) {
  const tags = tagsOf(text);
  const color = sideOf(player, tags);
  const [own, other] = color === 'black' ? ['Black', 'White'] : ['White', 'Black'];
  return {
    text, color,
    round: fileRound || wholeNumber(tags.Round, 99),
    date: dayOf(tags.Date),
    // Without a colour it is not known which of the two is the opponent
    opponent: color ? known(tags[other]) : null,
    ownRating: color ? wholeNumber(tags[`${own}Elo`], 3500) : null,
    opponentRating: color ? wholeNumber(tags[`${other}Elo`], 3500) : null,
    result: oneOf(RESULTS, tags.Result)
  };
}

/** Players name their files "4th-lost-to-rival.pgn", and that is the round. */
function rowsFromFiles(files, player) {
  return files.flatMap(({ name, text }) => {
    const games = splitGames(text);
    const [, number] = String(name || '').match(/^(?:round|rd|r)?[\s_-]*(\d{1,2})(?!\d)/i) || [];
    return games.map(game => rowFromTags(game, player, games.length === 1 ? wholeNumber(number, 30) : null));
  });
}

/** What came back from the screen. Choosing a colour there also tells which name is the opponent. */
function rowFromScreen(row, player) {
  const color = oneOf(COLORS, row.color);
  const text = String(row.text || '');
  const tags = tagsOf(text);
  const [own, other] = color === 'black' ? ['Black', 'White'] : ['White', 'Black'];
  const untouched = color && !sideOf(player, tags) && (!known(row.opponent) || known(row.opponent) === known(tags[own]));
  return {
    text, color,
    round: wholeNumber(row.round, 99),
    date: dayOf(row.date),
    opponent: untouched ? known(tags[other]) : known(row.opponent),
    ownRating: wholeNumber(untouched ? tags[`${own}Elo`] : row.ownRating, 3500),
    opponentRating: wholeNumber(untouched ? tags[`${other}Elo`] : row.opponentRating, 3500),
    result: oneOf(RESULTS, row.result)
  };
}

/** Games without a round take the free numbers, in the order of their dates. */
function numberRounds(rows, taken) {
  const used = new Set([...taken, ...rows.map(row => row.round)]);
  let next = 1;
  const open = rows.filter(row => !row.round).sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')));
  for (const row of open) {
    while (used.has(next)) next++;
    row.round = next;
    used.add(next);
  }
}

const valuesOf = (rows, tag) => [...new Set(rows.map(row => known(tagsOf(row.text)[tag])).filter(Boolean))];

/** The value of a tag when all games that have it agree. */
function common(rows, tag) {
  const values = valuesOf(rows, tag);
  return values.length === 1 ? values[0] : null;
}

const isOnline = tags => 'WhiteRatingDiff' in tags || 'BlackRatingDiff' in tags || /^live chess/i.test(tags.Event || '');

function outcomeOf(result, color) {
  if (!result || !color) return null;
  if (result === '1/2-1/2') return 'draw';
  return (result === '1-0') === (color === 'white') ? 'win' : 'loss';
}

/** One row as the screen and the import need it. read holds the games checked before this one. */
function checkRow(row, read, timeClass) {
  const checked = checkRoundPgn(row.text, {}, read);
  const errors = [...checked.errors];
  const warnings = [...checked.warnings];
  if (checked.ok) read.push({ round: row.round, moves: checked.moves });
  if (isOnline(checked.tags)) errors.push('This game was played online. Only games at the board are counted');
  if (!row.opponent && row.color) errors.push('The name of the opponent is missing');
  if (!row.date) errors.push('The date is missing');
  if (!row.result) errors.push('The result is missing');
  if (row.result && checked.final && checked.final !== row.result) warnings.push(`The moves end the game ${checked.final}, but the result says ${row.result}`);
  const written = checked.tags.TimeControl;
  if (timeClass && timeClassOf(written) && timeClassOf(written) !== timeClass) warnings.push(`The PGN says ${written} (${timeClassOf(written)}), but the event is ${timeClass}`);
  return {
    ...row, errors, warnings, moves: checked.moves, movesCount: checked.movesCount, played: true,
    outcome: outcomeOf(row.result, row.color), askColor: !row.color
  };
}

/**
 * @param event   { name, timeControl, games } from the screen; a name or time control not typed yet is filled in from the tags
 * @param files   [{ name, text }] just added
 */
function readEvent(event, files, player) {
  const rows = [...(event.games || []).map(row => rowFromScreen(row || {}, player)), ...rowsFromFiles(files, player)];
  const timeControl = String(event.timeControl ?? common(rows, 'TimeControl') ?? '').trim();
  const events = valuesOf(rows, 'Event');
  const warnings = events.length > 1 ? [`The files name ${events.length} events: ${events.map(name => `"${name}"`).join(', ')}. Import one event at a time`] : [];
  return { warnings, name: String(event.name ?? common(rows, 'Event') ?? '').trim(), timeControl, timeClass: timeClassOf(timeControl), rows };
}

module.exports = { readEvent, numberRounds, checkRow };
