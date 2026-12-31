/**
 * Reads one player's tournament from chess-results.com.
 *
 * Only the tournament and start numbers are taken from the pasted link; the address
 * is always built here, or is where chess-results itself sent us on its own servers.
 */

const { parse } = require('node-html-parser');
const { nameKey, nameMatch, timeClassOf } = require('./PgnText');

class ImportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ImportError';
    this.status = status;
  }
}

const HOST = /(^|\.)chess-results\.com$/i;
const MAX_PAGE_LENGTH = 10 * 1024 * 1024;
const KEEP_MS = 10 * 60 * 1000;
const LAYOUT = 'The chess-results page looks different than expected, so it could not be read.';

const textOf = node => node.text.replace(/&nbsp;|\u00a0/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cellsOf = row => row.childNodes.filter(node => /^t[dh]$/i.test(node.rawTagName || ''));
const rowsOf = table => table.querySelectorAll('tr').filter(row => row.closest('table') === table);
const numberOf = text => (/^-?\d+([.,]\d+)?$/.test(text || '') ? Number(text.replace(',', '.')) : null);

function parseLink(link) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(String(link).trim()) ? String(link).trim() : `https://${String(link).trim()}`);
  } catch {
    url = null;
  }
  const id = url && HOST.test(url.hostname) && url.pathname.match(/^\/tnr(\d{1,10})\.aspx$/i);
  if (!id) throw new ImportError('That is not a chess-results tournament link. It should look like https://chess-results.com/tnr1234567.aspx');
  const snr = url.searchParams.get('snr');
  return { tournamentId: id[1], snr: /^\d{1,5}$/.test(snr || '') ? snr : null };
}

/** "Label" / "value" rows of the details and player tables. */
function labelled(root) {
  const values = {};
  for (const row of root.querySelectorAll('tr')) {
    const cells = cellsOf(row);
    if (cells.length !== 2 || cells[1].querySelector('table')) continue;
    const label = textOf(cells[0]).replace(/:$/, '');
    if (label && label.length < 60 && !(label in values)) values[label] = textOf(cells[1]);
  }
  return values;
}

/** The table that has these column titles, as { titles, rows }. */
function tableWith(root, ...titles) {
  for (const table of root.querySelectorAll('table')) {
    const rows = rowsOf(table);
    for (const [index, row] of rows.entries()) {
      const found = cellsOf(row).map(textOf);
      if (titles.every(title => found.some(text => title.test(text)))) {
        return { titles: found, rows: rows.slice(index + 1).map(cellsOf) };
      }
    }
  }
  return null;
}

/** A small square before the result shows the player's own colour; it is only a style name. */
function colorOf(cell) {
  const styles = cell.querySelectorAll('*').map(node => node.getAttribute('class') || '').join(' ');
  if (/\bFarbew/i.test(styles)) return 'white';
  if (/\bFarbes/i.test(styles)) return 'black';
  return null;
}

const isBye = opponent => /^(bye|spielfrei|not paired|nicht ausgelost)$/i.test(opponent);

function outcomeOf(text) {
  const value = text.replace(/\s/g, '');
  if (/½|0[.,]5/.test(value)) return 'draw';
  if (/^[-+]?1|^\+/.test(value)) return 'win';
  if (/^-?0|^-/.test(value)) return 'loss';
  return null;
}

function parseRounds(root) {
  const table = tableWith(root, /^Rd\.?$/, /^Name$/, /^Res\.?$/);
  if (!table) throw new ImportError(LAYOUT, 502);
  const at = title => table.titles.findIndex(text => title.test(text));
  const [round, board, name, rating, result] = [/^Rd/, /^Bo/, /^Name$/, /^Rtg/, /^Res/].map(at);

  return table.rows.filter(cells => cells.length > result && /^\d+$/.test(textOf(cells[round]))).map(cells => {
    const opponent = textOf(cells[name]);
    const written = textOf(cells[result]);
    // Forfeits are marked with K, + or -; a bye has no opponent.
    const played = !/k|^[-+]/i.test(written) && !isBye(opponent);
    const outcome = outcomeOf(written);
    const color = colorOf(cells[result]);
    return {
      round: Number(textOf(cells[round])),
      board: board < 0 ? null : numberOf(textOf(cells[board])),
      opponent,
      opponentRating: (rating < 0 ? null : numberOf(textOf(cells[rating]))) || null,
      color,
      outcome,
      played
    };
  });
}

function parsePlayerPage(html) {
  const root = parse(html);
  const values = labelled(root);
  const headings = root.querySelectorAll('h2').map(textOf).filter(text => text && !/^Player info$/i.test(text));
  const name = headings[0];
  if (!name || !values.Name) throw new ImportError(LAYOUT, 502);

  const timeLabel = Object.keys(values).find(label => /^Time control/i.test(label));
  const timeText = timeLabel ? values[timeLabel] : null;
  const [minutes, seconds] = (timeText?.match(/\d+/g) || []).map(Number);
  const timeControl = minutes ? `${minutes}+${seconds || 0}` : null;
  // Organisers also choose "Rapid" for 90+30. An hour or more is classical, whatever the word says.
  const speed = timeClassOf(timeControl) === 'classical' ? 'classical' : timeLabel?.match(/\((\w+)\)/)?.[1];
  const [start, end] = (values.Date?.match(/\d{4}\/\d{2}\/\d{2}/g) || []).map(date => date.replace(/\//g, '.'));

  return {
    name,
    location: values.Location || null,
    timeControl,
    // With the details hidden, only the title can still tell
    timeClass: timeClassOf(speed) || timeClassOf(timeControl) || timeClassOf(name.match(/\b(rapid|blitz|bullet)\b/i)?.[1]),
    startDate: start || null,
    endDate: end || start || null,
    player: {
      name: values.Name,
      fideId: /^\d+$/.test(values['Fide-ID']) && values['Fide-ID'] !== '0' ? values['Fide-ID'] : null,
      rating: numberOf(values['Rating international']) || numberOf(values.Rating) || null,
      performance: numberOf(values['Performance rating']) || null,
      ratingChange: numberOf(values['FIDE rtg +/-']),
      points: numberOf(values.Points),
      rank: numberOf(values.Rank)
    },
    rounds: parseRounds(root)
  };
}

function parseSchedule(html) {
  const dates = {};
  for (const row of parse(html).querySelectorAll('tr')) {
    const cells = cellsOf(row).map(textOf);
    const date = cells.find(text => /^\d{4}\/\d{2}\/\d{2}$/.test(text));
    if (date && /^\d+$/.test(cells[0])) dates[cells[0]] = date.replace(/\//g, '.');
  }
  return dates;
}

/** Start number of the player, by FIDE ID or else by full name. Null unless exactly one fits. */
function findPlayer(html, { fideId, name }) {
  const table = tableWith(parse(html), /^No\.?$/, /^Name$/);
  if (!table) return null;
  const [number, person] = [/^No/, /^Name$/].map(title => table.titles.findIndex(text => title.test(text)));
  const rows = table.rows.filter(cells => cells.length > person);
  const fits = fideId
    ? rows.filter(cells => cells.some(cell => textOf(cell) === fideId))
    : rows.filter(cells => name && nameKey(textOf(cells[person])) === nameKey(name));
  return fits.length === 1 ? textOf(fits[0][number]) : null;
}

const isPlayer = (player, { fideId, name }) =>
  fideId && player.fideId ? fideId === player.fideId : !name || nameMatch(name, player.name) === 1;

class ChessResults {
  constructor({ fetchImpl = fetch, timeoutMs = 30000 } = {}) {
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.kept = new Map();
  }

  /** @param who { fideId, name } of the login; corrects a link that opens another player. */
  async load(link, who = {}) {
    const { tournamentId, snr } = parseLink(link);
    const key = [tournamentId, snr, who.fideId, who.name].join('|');
    const kept = this.kept.get(key);
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.tournament;

    let tournament = snr ? await this.readPlayer(tournamentId, snr) : null;
    let notice = null;
    if (!tournament || !isPlayer(tournament.player, who)) {
      const own = await this.get(tournamentId, { art: 0, zeilen: 99999 }).then(html => findPlayer(html, who));
      if (own && own !== snr) {
        if (tournament) notice = `The link opens ${tournament.player.name}. ${who.name || 'The player'} was found in the same tournament and is used instead.`;
        tournament = await this.readPlayer(tournamentId, own);
      } else if (!tournament) {
        throw new ImportError("The player was not found in this tournament. Open the player's own page on chess-results and copy that link.");
      } else {
        notice = `This page is for ${tournament.player.name}, not ${who.name || 'the player of this login'}. Check the link before importing.`;
      }
    }

    const dates = parseSchedule(await this.get(tournamentId, { art: 14, turdet: 'YES' }).catch(() => ''));
    // The details can be hidden; the schedule still has a date for every round.
    const played = Object.values(dates).sort();
    tournament = {
      ...tournament, id: tournamentId, notice,
      startDate: tournament.startDate || played[0] || null,
      endDate: tournament.endDate || played[played.length - 1] || null,
      rounds: tournament.rounds.map(round => ({ ...round, date: dates[round.round] || tournament.startDate }))
    };
    this.kept.clear();
    this.kept.set(key, { at: Date.now(), tournament });
    return tournament;
  }

  async readPlayer(tournamentId, snr) {
    const query = { art: 9, turdet: 'YES', snr };
    const { html, address } = await this.fetchPage(this.addressOf(tournamentId, query));
    // Older tournaments hide the time control and dates behind a button.
    const root = parse(html);
    const button = root.querySelectorAll('input').find(input => /tournament details/i.test(input.getAttribute('value') || ''));
    if (button) {
      const form = new URLSearchParams();
      for (const input of root.querySelectorAll('input')) {
        if (/^hidden$/i.test(input.getAttribute('type') || '') && input.getAttribute('name')) {
          form.set(input.getAttribute('name'), input.getAttribute('value') || '');
        }
      }
      form.set(button.getAttribute('name') || '', button.getAttribute('value'));
      try {
        // The site spreads visitors over s1, s2 and so on by a redirect, and a redirect drops the form.
        // So the button is pressed on the server that sent the page.
        return parsePlayerPage((await this.fetchPage(address, form)).html);
      } catch (error) {
        if (!(error instanceof ImportError)) throw error;
      }
    }
    return parsePlayerPage(html);
  }

  addressOf(tournamentId, query) {
    return `https://chess-results.com/tnr${tournamentId}.aspx?${new URLSearchParams({ lan: 1, ...query })}`;
  }

  async get(tournamentId, query) {
    return (await this.fetchPage(this.addressOf(tournamentId, query))).html;
  }

  /** The page, and the address it came from after redirects (only if that is still chess-results). */
  async fetchPage(url, form = null) {
    let response, html;
    try {
      response = await this.fetch(url, {
        ...(form && { method: 'POST', body: form }),
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(this.timeoutMs)
      });
      html = response.ok ? await response.text() : '';
    } catch (error) {
      throw new ImportError(`Could not reach chess-results (${error.message}). Try again in a minute.`, 502);
    }
    if (!response.ok) throw new ImportError(`chess-results answered with an error (${response.status}). Try again in a minute.`, 502);
    if (html.length > MAX_PAGE_LENGTH) throw new ImportError('The chess-results page is too large to read.', 502);
    const last = response.url ? new URL(response.url) : null;
    return { html, address: last?.protocol === 'https:' && HOST.test(last.hostname) ? last.href : url };
  }
}

module.exports = { isBye, ChessResults, ImportError, parseLink, parsePlayerPage, parseSchedule, findPlayer };
