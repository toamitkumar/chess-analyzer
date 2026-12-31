/**
 * Imports one tournament: the chess-results link gives everything except the moves,
 * the pasted PGNs give the moves. An event without a link takes its facts from the PGN tags (PgnEvent.js).
 *
 * check() reads and reports, and stores nothing.
 * startSync() stores the results of all rounds, and the games of the rounds with a good PGN. It runs in the background
 * because the engine needs minutes for a whole tournament.
 */

const crypto = require('crypto');
const { Chess } = require('chess.js');
const { getDatabase } = require('../models/database');
const { ChessResults, ImportError } = require('./ChessResults');
const { checkRoundPgn, assignGames } = require('./RoundPgnCheck');
const { readEvent, numberRounds, checkRow } = require('./PgnEvent');
const { mainLine, nameMatch, timeClassOf } = require('./PgnText');
const { gameLinks } = require('./report');
const GameAnalysisService = require('./GameAnalysisService');
const GameStorageService = require('./GameStorageService');

const ANALYSIS_TABLES = [
  'analysis', 'alternative_moves', 'position_evaluations',
  'blunder_details', 'tactical_opportunities', 'opponent_blunders'
];
// One more when the analysis stores something new or different: games from before are then analysed again when they are uploaded again
const ANALYSIS_VERSION = 2;
const JOB_LIFETIME_MS = 60 * 60 * 1000;
const isColor = value => value === 'white' || value === 'black';

function resultFor(color, outcome) {
  if (outcome === 'draw') return '1/2-1/2';
  return (outcome === 'win') === (color === 'white') ? '1-0' : '0-1';
}

const DAY_MS = 24 * 60 * 60 * 1000;
const LINK_DAYS = 3; // dates typed on a phone can be a few days off
const dayNumber = date => (date ? Date.parse(String(date).replace(/\./g, '-')) / DAY_MS : NaN);
const movesOf = pgn => mainLine(String(pgn || '').replace(/^\[.*\]\s*$/gm, ''));
/** The same moves, however the checks are written */
const keyOf = moves => moves.join(' ').replace(/[+#]/g, '');

class TournamentImportService {
  constructor({ database = null, chessResults = null, analysisService = null, storageService = null } = {}) {
    this.database = database || getDatabase();
    this.chessResults = chessResults || new ChessResults();
    this.analysisService = analysisService || new GameAnalysisService();
    this.storageService = storageService || new GameStorageService(this.database);
    this.jobs = new Map();
  }

  /** Who this login is: the FIDE ID of an earlier import, else the name of the login. */
  async playerOf(userId) {
    const user = await this.database.get('SELECT display_name FROM users WHERE id = ?', [userId]);
    const earlier = await this.database.get(
      'SELECT chess_results FROM tournaments WHERE user_id = ? AND chess_results IS NOT NULL ORDER BY id LIMIT 1', [userId]
    );
    const player = earlier ? JSON.parse(earlier.chess_results).player : null;
    return { fideId: player?.fideId || null, name: player?.name || user?.display_name || null };
  }

  /**
   * @param games  { [round]: text } as pasted
   * @param text   any number of games in one text; each goes to the round of its opponent
   * @param event  an event without a link, see loadEvent; eventId: such an event that now has a link
   * @param colors { [round]: 'white' | 'black' } where the user settled a difference
   */
  async load({ link, games = {}, text = '', colors = {}, event = null, files = [], eventId = null, userId }) {
    if (event) return this.loadEvent(event, files, userId);
    const tournament = await this.chessResults.load(link, await this.playerOf(userId));
    const earlierEvent = await this.eventFor(userId, tournament, eventId);
    const chosenBefore = await this.chosenColors(userId, tournament.id);
    const { placed, unplaced } = assignGames(text, tournament.rounds, tournament.player.name);
    const earlier = assignGames(await this.gamesWithoutRound(userId, tournament, earlierEvent), tournament.rounds, tournament.player.name);
    unplaced.push(...earlier.unplaced);
    const texts = { ...earlier.placed, ...await this.movesToTurn(userId, tournament.id, colors), ...games, ...placed };
    const read = [];

    const rounds = tournament.rounds.map(round => {
      const pasted = String(texts[round.round] || '');
      // What the user chose counts most, now or in an earlier import
      const chosen = [colors[round.round], chosenBefore[round.round]].find(isColor) || null;
      if (!pasted.trim() || !round.played) {
        return { ...round, color: chosen || round.color, chosenColor: chosen, text: '', errors: [], warnings: [], moves: null };
      }

      const facts = color => ({ ...round, color, player: tournament.player.name, result: color && round.outcome ? resultFor(color, round.outcome) : null });
      let checked = checkRoundPgn(pasted, facts(round.color), read);
      let color = chosen || round.color;
      if (!color) {
        // chess-results did not show the colour: take the side where the PGN has him.
        color = ['white', 'black'].find(side => !checkRoundPgn(pasted, facts(side), read).colorConflict && checkRoundPgn(pasted, facts(side === 'white' ? 'black' : 'white'), read).colorConflict) || null;
      }
      if (color && color !== round.color) checked = checkRoundPgn(pasted, facts(color), read);
      const askColor = !chosen && checked.ok && (checked.colorConflict || !color);
      const errors = [...checked.errors];
      if (!round.outcome) errors.push('chess-results shows no result for this round yet');
      if (checked.ok) read.push({ round: round.round, moves: checked.moves });
      return {
        ...round, color, chosenColor: chosen, askColor, text: pasted, errors, moves: checked.moves, movesCount: checked.movesCount,
        // Once the user has chosen, the difference is settled
        links: checked.moves?.length ? gameLinks(checked.moves, color || 'white') : null,
        warnings: chosen ? checked.warnings.filter(warning => warning !== checked.colorWarning) : checked.warnings,
        ready: checked.ok && errors.length === 0 && !askColor,
        timeControl: tournament.timeControl || checked.tags.TimeControl || null
      };
    });
    return { ...tournament, earlierEvent, rounds: rounds.map(round => (round.ready ? this.complete(round, tournament) : round)), unplaced };
  }

  /**
   * An event that is not on chess-results. The answer has the shape of load(), so that the import is the same.
   * @param event  { name, timeControl, games: rows as on the screen }
   * @param files  [{ name, text }] just added
   */
  async loadEvent(event, files, userId) {
    const { name: playerName } = await this.playerOf(userId);
    const { name, timeControl, timeClass, rows, warnings } = readEvent(event, files, playerName);
    const stored = (await this.database.all(`
      SELECT g.id, g.round, g.tournament_id, g.white_player, g.black_player, g.pgn_content, t.name AS tournament
      FROM games g JOIN tournaments t ON t.id = g.tournament_id WHERE g.user_id = ?
    `, [userId])).map(game => ({ ...game, key: keyOf(movesOf(game.pgn_content)) }));
    const row = name ? await this.database.findTournamentByName(name, userId) : null;
    const own = stored.filter(game => game.tournament_id === row?.id);

    const read = [];
    const checked = rows.map(item => {
      const result = checkRow(item, read, timeClass);
      const key = keyOf(result.moves);
      const same = stored.filter(game => key && game.key === key);
      const here = same.find(game => game.tournament_id === row?.id);
      const elsewhere = !here && same.find(game => nameMatch(result.opponent, `${game.white_player} ${game.black_player}`) > 0);
      if (elsewhere) result.errors.push(`This game is already in "${elsewhere.tournament}"`);
      return { ...result, elsewhere: Boolean(elsewhere), round: result.round || Number(here?.round) || null, storedId: here?.id || null };
    });
    const inBatch = new Set(checked.map(item => item.storedId));
    const others = own.filter(game => !inBatch.has(game.id) && game.round);
    numberRounds(checked, others.map(game => Number(game.round)));

    for (const item of checked) {
      const twice = checked.filter(other => other.round === item.round).length > 1;
      if (twice) item.errors.push(`Round ${item.round} is used more than once`);
      // The same opponent in the same round is a corrected game; anybody else is a wrong number
      const holder = others.find(game => Number(game.round) === item.round);
      if (holder && nameMatch(item.opponent, `${holder.white_player} ${holder.black_player}`) > 0) item.storedId = item.storedId || holder.id;
      else if (holder) item.errors.push(`Round ${item.round} of this event already has another game`);
    }

    const errors = [];
    if (row?.chess_results_id) errors.push(`"${name}" was imported with its chess-results link. Add these games there`);
    if (!name) errors.push('Write the name of the event');
    if (!timeClass) errors.push('Write the time control, for example 90+30');
    const storedClass = timeClassOf(row?.event_type);
    if (storedClass && timeClass && storedClass !== timeClass) warnings.push(`"${name}" is stored as ${storedClass}. The import changes it to ${timeClass}`);
    const dates = checked.map(item => item.date).filter(Boolean).sort();
    const summary = {
      id: null, name, timeControl, timeClass, location: null, startDate: dates[0] || null, endDate: dates[dates.length - 1] || null,
      notice: null, player: { name: playerName, rating: null }, tournamentId: row?.id || null, errors, warnings, unplaced: []
    };
    return {
      ...summary,
      rounds: checked.map(item => {
        const ready = !errors.length && !item.errors.length && !item.askColor;
        const round = { ...item, ready, timeControl, links: item.moves.length ? gameLinks(item.moves, item.color || 'white') : null };
        return ready ? this.complete(round, summary) : round;
      })
    };
  }

  /**
   * The event without a link that this link belongs to: the one the user came from, else the same name,
   * else the same opponents on the same days. The screen names it before the import.
   */
  async eventFor(userId, tournament, eventId) {
    const linked = await this.database.get('SELECT id, name FROM tournaments WHERE user_id = ? AND chess_results_id = ?', [userId, tournament.id]);
    if (linked) {
      if (eventId && Number(eventId) !== linked.id) throw new ImportError(`This link is already imported as "${linked.name}".`, 409);
      return null;
    }
    const events = await this.database.all('SELECT id, name FROM tournaments WHERE user_id = ? AND chess_results_id IS NULL', [userId]);
    if (eventId) {
      const chosen = events.find(event => event.id === Number(eventId));
      if (!chosen) throw new ImportError('This event does not exist, or it has a link already.', 404);
      return chosen;
    }
    const sameName = events.find(event => event.name === tournament.name);
    if (sameName) return sameName;

    const [from, to] = [dayNumber(tournament.startDate), dayNumber(tournament.endDate || tournament.startDate)];
    for (const event of events) {
      const games = await this.database.all('SELECT date, pgn_content FROM games WHERE tournament_id = ?', [event.id]);
      const near = games.filter(({ date }) => dayNumber(date) >= from - LINK_DAYS && dayNumber(date) <= to + LINK_DAYS);
      if (near.length < 2 || near.length < games.length) continue;
      const { placed } = assignGames(near.map(game => game.pgn_content || '').join('\n\n'), tournament.rounds, tournament.player.name);
      const found = Object.keys(placed).length;
      if (found >= 2 && found * 2 > games.length) return event;
    }
    return null;
  }

  /** Games that wait for their round on chess-results: from the old upload, or from an event that had no link. */
  async gamesWithoutRound(userId, { id }, earlierEvent) {
    const stored = await this.database.all(`
      SELECT g.pgn_content FROM games g JOIN tournaments t ON t.id = g.tournament_id
      WHERE t.user_id = ? AND ((g.round IS NULL AND t.chess_results_id = ?) OR t.id = ?)
    `, [userId, id, earlierEvent?.id ?? null]);
    return stored.map(game => game.pgn_content || '').join('\n\n');
  }

  /** Moves already stored for the other colour: a changed colour needs a new count, not a new PGN. */
  async movesToTurn(userId, chessResultsId, colors) {
    const stored = await this.database.all(`
      SELECT g.round, g.user_color, g.pgn_content FROM games g JOIN tournaments t ON t.id = g.tournament_id
      WHERE t.user_id = ? AND t.chess_results_id = ?
    `, [userId, chessResultsId]);
    return Object.fromEntries(stored
      .filter(game => isColor(colors[game.round]) && colors[game.round] !== game.user_color)
      .map(game => [game.round, mainLine(game.pgn_content.replace(/^\[.*\]\s*$/gm, '')).join(' ')]));
  }

  async chosenColors(userId, chessResultsId) {
    const row = await this.database.get('SELECT chess_results FROM tournaments WHERE user_id = ? AND chess_results_id = ?', [userId, chessResultsId]);
    const rounds = row?.chess_results ? JSON.parse(row.chess_results).rounds : [];
    return Object.fromEntries(rounds.filter(round => round.chosenColor).map(round => [round.round, round.chosenColor]));
  }

  /** Adds what is stored: names and ratings by colour, and a PGN written from the facts. */
  complete(round, tournament) {
    const { player } = tournament;
    const own = [player.name || 'Player', round.ownRating || player.rating];
    const other = [round.opponent, round.opponentRating];
    const [[white, whiteElo], [black, blackElo]] = round.color === 'white' ? [own, other] : [other, own];
    const result = resultFor(round.color, round.outcome);

    const chess = new Chess();
    for (const move of round.moves) chess.move(move);
    const tags = {
      Event: tournament.name, Site: tournament.location, Date: round.date, Round: String(round.round), White: white, Black: black,
      Result: result, WhiteElo: whiteElo, BlackElo: blackElo, TimeControl: round.timeControl
    };
    for (const [tag, value] of Object.entries(tags)) if (value) chess.setHeader(tag, String(value).replace(/"/g, "'"));
    return {
      ...round, white, black, whiteElo, blackElo, result, pgn: chess.pgn(),
      timeClass: tournament.timeClass || timeClassOf(round.timeControl),
      movesHash: crypto.createHash('sha256').update(`${ANALYSIS_VERSION} ${round.color} ${round.moves.join(' ')}`).digest('hex')
    };
  }

  async check(request) {
    const { rounds, ...tournament } = await this.load(request);
    const stored = await this.database.all(`
      SELECT g.id, g.round, g.moves_hash, g.pgn_content FROM games g JOIN tournaments t ON t.id = g.tournament_id
      WHERE t.user_id = ? AND (t.chess_results_id = ? OR t.id = ?)
    `, [request.userId, tournament.id, tournament.tournamentId ?? null]);
    const byRound = new Map(stored.map(game => [game.round, game]));
    return {
      ...tournament,
      ready: rounds.filter(round => round.ready).length,
      rounds: rounds.map(({ pgn, movesHash, storedId, ...round }) => {
        const game = request.event ? stored.find(item => item.id === storedId) : byRound.get(String(round.round));
        return { ...round, gameId: game?.id || null, unchanged: Boolean(game && round.ready && game.moves_hash === movesHash && game.pgn_content === pgn) };
      })
    };
  }

  async startSync(request) {
    const { userId } = request;
    this.forgetOldJobs();
    if ([...this.jobs.values()].some(job => job.userId === userId && job.status === 'running')) {
      throw new ImportError('A tournament is still being imported. Wait for it to finish.', 409);
    }
    const job = {
      id: crypto.randomUUID(), userId, status: 'running', startedAt: Date.now(),
      total: 0, done: 0, current: null, games: [], error: null
    };
    this.jobs.set(job.id, job);

    let tournament;
    try {
      tournament = await this.load(request);
      if (tournament.errors?.length) throw new ImportError(`${tournament.errors[0]}.`);
      if (request.event && !tournament.rounds.some(round => round.ready)) throw new ImportError('No game is ready to import.');
      if (!tournament.rounds.some(round => round.outcome)) throw new ImportError('chess-results shows no results for this player yet.');
    } catch (error) {
      this.jobs.delete(job.id);
      throw error;
    }
    job.total = tournament.rounds.filter(round => round.ready).length;
    job.finished = this.runSync(job, tournament)
      .then(() => { job.status = 'done'; })
      .catch(error => {
        console.error('Tournament import failed:', error);
        job.status = 'failed';
        job.error = error.message;
      })
      .finally(() => { job.current = null; });
    return this.publicJob(job);
  }

  getJob(jobId, userId) {
    const job = this.jobs.get(jobId);
    if (!job || job.userId !== userId) {
      throw new ImportError('This import is no longer tracked, probably because the server restarted. Import again: finished rounds are skipped.', 404);
    }
    return this.publicJob(job);
  }

  publicJob({ id, status, total, done, current, games, error }) {
    return { id, status, total, done, current, games: [...games], error };
  }

  forgetOldJobs() {
    for (const [id, job] of this.jobs) {
      if (job.status !== 'running' && Date.now() - job.startedAt > JOB_LIFETIME_MS) this.jobs.delete(id);
    }
  }

  async runSync(job, source) {
    const tournament = source.id ? await this.saveTournament(source, job.userId) : await this.saveEvent(source, job.userId);
    for (const round of source.rounds.filter(item => item.ready)) {
      job.current = round.round;
      try {
        job.games.push({ round: round.round, ...await this.syncRound(round, tournament, job.userId) });
      } catch (error) {
        // One bad game must not stop the rest; it is retried on the next import.
        console.error(`Import: round ${round.round} failed:`, error);
        job.games.push({ round: round.round, action: 'failed', problem: error.message });
      }
      job.done++;
    }
    await this.database.run(
      'UPDATE tournaments SET total_games = (SELECT COUNT(*) FROM games WHERE tournament_id = ?) WHERE id = ?', [tournament.id, tournament.id]
    );
    if (!source.id) await this.saveEventDates(tournament.id);
    await this.storageService.updatePerformanceMetrics();
  }

  async saveEvent({ name, timeClass, tournamentId, rounds }, userId) {
    const { id } = tournamentId ? { id: tournamentId } : await this.database.insertTournament({
      name, eventType: timeClass, location: null, startDate: null, endDate: null, userId
    });
    await this.database.run('UPDATE tournaments SET event_type = ? WHERE id = ?', [timeClass, id]);
    // Two games can change places, and a round can hold only one game at a time
    for (const { storedId, round } of rounds.filter(item => item.ready && item.storedId)) {
      await this.database.run('UPDATE games SET round = NULL WHERE id = ? AND round <> ?', [storedId, String(round)]);
    }
    return { id, name };
  }

  async saveEventDates(tournamentId) {
    const games = await this.database.all('SELECT date FROM games WHERE tournament_id = ?', [tournamentId]);
    const dates = games.map(game => game.date).filter(Boolean).map(date => String(date).replace(/-/g, '.')).sort();
    await this.database.run('UPDATE tournaments SET start_date = ?, end_date = ? WHERE id = ?', [dates[0] || null, dates[dates.length - 1] || null, tournamentId]);
  }

  async syncRound(round, tournament, userId) {
    let stored = round.storedId
      ? await this.database.get('SELECT * FROM games WHERE user_id = ? AND id = ?', [userId, round.storedId])
      : await this.database.get('SELECT * FROM games WHERE user_id = ? AND tournament_id = ? AND round = ?', [userId, tournament.id, String(round.round)]);
    const isNew = !stored;
    if (!stored) stored = await this.findEarlierImport(round, userId);

    if (stored && stored.moves_hash === round.movesHash) {
      if (stored.pgn_content === round.pgn && stored.round === String(round.round)) return { action: 'unchanged', gameId: stored.id };
      await this.saveDetails(stored.id, round, tournament, round.movesHash);
      return { action: isNew ? 'imported' : 'updated', gameId: stored.id };
    }

    // Analyse first, so a failing engine leaves the stored game as it was.
    const fullAnalysis = await this.analyse(round);

    let gameId;
    if (stored) {
      gameId = stored.id;
      await this.database.run('UPDATE games SET moves_hash = NULL WHERE id = ?', [gameId]);
      for (const table of ANALYSIS_TABLES) {
        await this.database.run(`DELETE FROM ${table} WHERE game_id = ?`, [gameId]);
      }
    } else {
      const inserted = await this.database.insertGame({
        pgnFilePath: tournament.linked ? 'chess-results' : 'pgn', whitePlayer: round.white, blackPlayer: round.black, result: round.result, userId
      }, round.pgn);
      gameId = inserted.id;
    }
    await this.saveDetails(gameId, round, tournament);
    await this.storageService.storeAnalysisData(gameId, fullAnalysis, round.color);
    await this.database.run('UPDATE games SET moves_hash = ? WHERE id = ?', [round.movesHash, gameId]);
    return { action: isNew ? 'imported' : 'updated', gameId };
  }

  async analyse(round) {
    await this.analysisService.ensureReady();
    const analysed = await this.analysisService.analyzeGame(
      { white: round.white, black: round.black, moves: round.moves }, 0, 1
    );
    const fullAnalysis = analysed.analysis?.fullAnalysis;
    if (!fullAnalysis) throw new Error(`Engine analysis failed: ${analysed.analysisError || 'no result'}`);
    if (fullAnalysis.length !== round.moves.length) {
      throw new Error(`Engine analysed ${fullAnalysis.length} of ${round.moves.length} moves`);
    }
    return fullAnalysis;
  }

  /** A game entered through the old upload pages: the same moves. */
  async findEarlierImport(round, userId) {
    const candidates = await this.database.all('SELECT * FROM games WHERE user_id = ? AND round IS NULL', [userId]);
    for (const game of candidates) {
      const chess = new Chess();
      try {
        chess.loadPgn(game.pgn_content || '');
      } catch {
        continue;
      }
      if (chess.history().join(' ') !== round.moves.join(' ')) continue;
      const { count } = await this.database.get('SELECT COUNT(*) AS count FROM analysis WHERE game_id = ?', [game.id]);
      const complete = Number(count) === round.moves.length && game.user_color === round.color;
      return { ...game, moves_hash: complete ? round.movesHash : null };
    }
    return null;
  }

  /** movesHash stays null until the analysis of these moves is stored. */
  saveDetails(gameId, round, tournament, movesHash = null) {
    return this.database.run(`
      UPDATE games SET
        white_player = ?, black_player = ?, white_elo = ?, black_elo = ?, result = ?, date = ?,
        event = ?, tournament_id = ?, user_color = ?, moves_count = ?, round = ?,
        time_control = ?, time_class = ?, pgn_content = ?, content_hash = ?, moves_hash = ?
      WHERE id = ?
    `, [
      round.white, round.black, round.whiteElo, round.blackElo, round.result, round.date,
      tournament.name, tournament.id, round.color, round.movesCount, String(round.round),
      round.timeControl, round.timeClass, round.pgn,
      crypto.createHash('sha256').update(round.pgn).digest('hex'), movesHash, gameId
    ]);
  }

  async saveTournament(source, userId) {
    let row = await this.database.get('SELECT * FROM tournaments WHERE user_id = ? AND chess_results_id = ?', [userId, source.id]);
    if (!row && source.earlierEvent) row = await this.database.get('SELECT * FROM tournaments WHERE id = ? AND user_id = ?', [source.earlierEvent.id, userId]);
    let name = row?.name || source.name;
    if (!row) {
      row = await this.database.findTournamentByName(name, userId);
      if (row?.chess_results_id) {
        // Yearly events can keep the same name.
        name = `${name} (${source.id})`;
        row = null;
      }
    }
    row = row || await this.database.insertTournament({
      name, eventType: source.timeClass, location: source.location, startDate: null, endDate: null, userId
    });
    // Rounds numbered without a link can be wrong; each game finds its round again by its moves.
    if (!row.chess_results_id) await this.database.run('UPDATE games SET round = NULL WHERE tournament_id = ?', [row.id]);
    // Every round is kept as chess-results shows it, so results without a PGN are not lost.
    const facts = {
      player: source.player,
      rounds: source.rounds.map(({ round, board, date, opponent, opponentRating, color, chosenColor, outcome, played }) =>
        ({ round, board, date, opponent, opponentRating, color, chosenColor, outcome, played }))
    };
    await this.database.run(
      'UPDATE tournaments SET chess_results_id = ?, chess_results = ?, event_type = ?, location = ?, start_date = ?, end_date = ? WHERE id = ?',
      [source.id, JSON.stringify(facts), source.timeClass || row.event_type || null, source.location, source.startDate, source.endDate, row.id]
    );
    return { id: row.id, name, linked: true };
  }
}

module.exports = TournamentImportService;
