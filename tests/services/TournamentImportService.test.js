const crypto = require('crypto');
const { Chess } = require('chess.js');
const { getDatabase } = require('../../src/models/database');
const TournamentImportService = require('../../src/services/TournamentImportService');
const GameStorageService = require('../../src/services/GameStorageService');
const { ChessResults, parseLink } = require('../../src/services/ChessResults');
const { site } = require('../helpers/chess-results-pages');

const { loadResults } = require('../../src/services/results');

const LINK = 'https://s2.chess-results.com/tnr1234567.aspx?lan=1&art=9&snr=20&SNode=S0';
const OTHER = { snr: 68, name: 'Other Person', rating: 1700, fideId: '222' };
const tournament = () => ({
  name: 'Sample State Open 2026', location: 'Pune', timeText: '60 minutes with 30 seconds increment from move 1', dates: '2026/06/05 to 2026/06/07',
  player: { snr: 20, name: 'Player, Sample', rating: 1676, fideId: '111' },
  rounds: [
    { round: 1, opponent: 'Rival One', rating: 1488, color: 'black', res: '0', date: '2026/06/05' },
    { round: 2, opponent: 'Player Two Surname', rating: 1421, color: 'white', res: '½', date: '2026/06/06' },
    { round: 3, opponent: 'Rival Three', rating: 0, color: 'white', res: '1', date: '2026/06/06' },
    { round: 4, opponent: 'Rival Four', rating: 1500, color: 'black', res: '+', date: '2026/06/07' }
  ]
});
const g1 = '[White "One, Rival"]\n[Black "SamplePlayer1213"]\n[WhiteElo "9"]\n[TimeControl "90+30"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const g2 = '[White "SamplePlayer1213"]\n[Black "Surname, Player Two"]\n\n1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3 Be7 5. Bg5 O-O 6. e3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 1/2-1/2';

class FakeAnalysis {
  constructor() { this.calls = 0; this.fail = false; }
  async ensureReady() {}
  async analyzeGame(game) {
    this.calls++;
    if (this.fail) return { ...game, analysis: null, analysisError: 'engine stopped' };
    return { ...game, analysis: { fullAnalysis: game.moves.map((move, i) => ({ move, move_number: i + 1, centipawn_loss: 10, evaluation: 0 })) } };
  }
}

describe('TournamentImportService', () => {
  let db, data, analysis, service, userId;
  let n = 0;
  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    db = getDatabase();
    await db.initialize();
  });
  beforeEach(async () => {
    userId = `import-test-${process.pid}-${Date.now()}-${n++}`;
    await db.run('INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)', [userId, `${userId}@x`, userId, 'Sample Player']);
    data = tournament();
    analysis = new FakeAnalysis();
    fresh();
  });
  afterEach(async () => {
    for (const table of ['games', 'tournaments']) await db.run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
    await db.run('DELETE FROM users WHERE id = ?', [userId]);
  });
  function fresh(others = [OTHER]) {
    service = new TournamentImportService({
      database: db, chessResults: new ChessResults(site(data, others)), analysisService: analysis, storageService: new GameStorageService(db, {})
    });
  }
  const run = async (extra = {}) => {
    const { id } = await service.startSync({ link: LINK, text: `${g1}\n\n${g2}`, userId, ...extra });
    await service.jobs.get(id).finished;
    return service.getJob(id, userId).games.map(game => game.action);
  };
  const check = (extra = {}) => service.check({ link: LINK, userId, ...extra });
  const games = () => db.all('SELECT * FROM games WHERE user_id = ? ORDER BY round', [userId]);

  test('reads the facts from chess-results and stores nothing', async () => {
    const report = await check();
    expect(report).toMatchObject({
      name: 'Sample State Open 2026', timeControl: '60+30', timeClass: 'classical', startDate: '2026.06.05', endDate: '2026.06.07', notice: null,
      player: { name: 'Player, Sample', rating: 1676, points: 4.5, ratingChange: -78.8, fideId: '111' }, ready: 0
    });
    expect(report.rounds.map(r => [r.color, r.outcome, r.opponentRating, r.played, r.date])).toEqual([
      ['black', 'loss', 1488, true, '2026.06.05'], ['white', 'draw', 1421, true, '2026.06.06'],
      ['white', 'win', null, true, '2026.06.06'], ['black', 'win', 1500, false, '2026.06.07']
    ]);
    expect(await games()).toHaveLength(0);
  });

  test('several games in one text go to the right rounds; a shared name is no colour change', async () => {
    const { rounds, unplaced } = await check({ text: `${g2}\n\n${g1}` });
    expect(rounds.map(r => Boolean(r.ready))).toEqual([true, true, false, false]);
    expect(rounds[1].warnings).toEqual([]);
    expect(unplaced).toEqual([]);
    expect((await check({ text: g1.replace('One, Rival', 'Somebody Else') })).unplaced).toHaveLength(1);
  });

  test('stores the chess-results facts, not the PGN tags', async () => {
    expect(await run()).toEqual(['imported', 'imported']);
    const stored = await games();
    expect(stored[0]).toMatchObject({
      round: '1', white_player: 'Rival One', black_player: 'Player, Sample', white_elo: 1488, black_elo: 1676, result: '1-0',
      user_color: 'black', time_control: '60+30', time_class: 'classical', date: '2026.06.05'
    });
    expect(stored[1]).toMatchObject({ result: '1/2-1/2', user_color: 'white' });
    const saved = await db.get('SELECT * FROM tournaments WHERE user_id = ?', [userId]);
    expect(saved).toMatchObject({ total_games: 2, chess_results_id: '1234567' });
    expect(JSON.parse(saved.chess_results).rounds).toHaveLength(4);
  });

  test('importing again changes nothing, and later rounds are added', async () => {
    await run();
    expect(await run()).toEqual(['unchanged', 'unchanged']);
    expect(analysis.calls).toBe(2);
    expect(await run({ text: '', games: { 3: '1. e4 e5 2. Bc4 Nc6 3. Qf3 Nd4 4. Qxf7#' } })).toEqual(['imported']);
    expect(await games()).toHaveLength(3);
    expect((await check()).rounds[0].gameId).toBeTruthy();
  });

  test('a corrected rating needs no new analysis, corrected moves do', async () => {
    await run();
    data.rounds[0].rating = 1495;
    fresh();
    expect(await run()).toEqual(['updated', 'unchanged']);
    expect(analysis.calls).toBe(2);
    expect(await run({ text: `${g1}\n\n${g2.replace(' 10. Nxd5 exd5', '')}` })).toEqual(['unchanged', 'updated']);
    expect(analysis.calls).toBe(3);
    expect(await games()).toHaveLength(2);
  });

  test('a colour difference must be settled by the user', async () => {
    data.rounds[1].color = 'black';
    fresh();
    const before = await check({ text: g2 });
    expect(before.rounds[1]).toMatchObject({ askColor: true, ready: false });
    expect(await run({ text: g2 })).toEqual([]);
    expect(await games()).toHaveLength(0);
    expect(await run({ text: g2, colors: { 2: 'white' } })).toEqual(['imported']);
    expect((await games())[0]).toMatchObject({ user_color: 'white', white_player: 'Player, Sample' });
  });

  test('a missing colour is taken from the PGN, or asked for', async () => {
    data.rounds[0].color = undefined;
    fresh();
    expect((await check({ text: g1 })).rounds[0]).toMatchObject({ color: 'black', ready: true });
    expect((await check({ games: { 1: g1.replace(/\[.*\]\n/g, '') } })).rounds[0]).toMatchObject({ askColor: true, ready: false });
  });

  test("a link to another player is corrected, or marked when the player is not there", async () => {
    const wrong = LINK.replace('snr=20', 'snr=68');
    expect(await check({ link: wrong })).toMatchObject({ player: { name: 'Player, Sample' }, notice: expect.stringContaining('Other Person') });
    expect(await check({ link: LINK.replace('&snr=20', '') })).toMatchObject({ player: { name: 'Player, Sample' }, notice: null });
    await db.run('UPDATE users SET display_name = ? WHERE id = ?', ['Unknown Parent', userId]);
    expect((await check({ link: wrong })).notice).toMatch(/This page is for Other Person/);
  });

  test('engine failure stores no game and the next import retries', async () => {
    analysis.fail = true;
    expect(await run()).toEqual(['failed', 'failed']);
    expect(await games()).toHaveLength(0);
    analysis.fail = false;
    expect(await run()).toEqual(['imported', 'imported']);
  });

  test('a game from before the last change of the analysis is analysed again, in its place', async () => {
    await run();
    const [first] = await db.all('SELECT * FROM games WHERE user_id = ? ORDER BY id', [userId]);
    const moves = new Chess();
    moves.loadPgn(first.pgn_content);
    const before = crypto.createHash('sha256').update(`${first.user_color} ${moves.history().join(' ')}`).digest('hex');
    await db.run('UPDATE games SET moves_hash = ? WHERE id = ?', [before, first.id]);
    expect(await run()).toEqual(['updated', 'unchanged']);
    expect(await run()).toEqual(['unchanged', 'unchanged']);
    expect((await db.all('SELECT id FROM games WHERE user_id = ? ORDER BY id', [userId]))).toHaveLength(2);
  });

  test('an interrupted import is redone, not duplicated', async () => {
    await run();
    const [first] = await games();
    await db.run('UPDATE games SET moves_hash = NULL WHERE id = ?', [first.id]);
    expect(await run()).toEqual(['updated', 'unchanged']);
    expect((await db.get('SELECT COUNT(*) AS c FROM analysis WHERE game_id = ?', [first.id])).c).toBe(7);
  });

  test('a game entered earlier by hand is taken over, not duplicated', async () => {
    const { id } = await db.insertGame({ whitePlayer: 'Rival', blackPlayer: 'Old', result: '1-0', date: '2026.06.05', userId, userColor: 'black' }, g1);
    for (let i = 1; i <= 7; i++) await db.insertAnalysis(id, { move_number: i, move: 'x' });
    expect(await run({ text: g1 })).toEqual(['imported']);
    expect(await games()).toMatchObject([{ id, round: '1', white_player: 'Rival One' }]);
    // Nothing says which version made the old analysis, so it is made again, one time
    expect(analysis.calls).toBe(1);
    expect((await db.get('SELECT COUNT(*) AS c FROM analysis WHERE game_id = ?', [id])).c).toBe(7);
    expect(await run({ text: g1 })).toEqual(['unchanged']);
  });

  test.each([[false], [true]])('old uploads keep their move figures after a link-only import (already broken: %s)', async broken => {
    const { buildReport } = require('../../src/services/report');
    const t = await db.insertTournament({ name: 'Sample State Open 2026', eventType: 'classical', location: 'Pune', startDate: '2026.06.05', endDate: null, userId });
    const g = await db.insertGame({ pgnFilePath: 'x', whitePlayer: 'One, Rival', blackPlayer: 'SamplePlayer1213', result: '1-0', userId }, g1);
    await db.run("UPDATE games SET tournament_id = ?, user_color = 'black', date = '2026.06.05' WHERE id = ?", [t.id, g.id]);
    for (let i = 1; i <= 7; i++) await db.run('INSERT INTO analysis (game_id, move_number, move, evaluation, centipawn_loss, is_blunder) VALUES (?,?,?,0,10,FALSE)', [g.id, i, 'x']);
    const figures = async () => (await buildReport(db, userId)).classes[0].moves.games;
    if (broken) await service.saveTournament(await service.chessResults.load(LINK, await service.playerOf(userId)), userId);
    expect(await figures()).toBe(broken ? 0 : 1);
    // The figures stay also when the engine fails; the next import tries again
    analysis.fail = true;
    expect(await run({ text: '' })).toEqual(['failed']);
    expect(await figures()).toBe(1);
    analysis.fail = false;
    analysis.calls = 0;
    expect(await run({ text: g1 })).toEqual(['updated']);
    const all = await games();
    expect({ after: await figures(), rows: all.length, id: all[0].id, round: all[0].round, engine: analysis.calls }).toEqual({ after: 1, rows: 1, id: g.id, round: '1', engine: 1 });
  });

  test('the link alone is enough, and every round counts', async () => {
    expect(await run({ text: '' })).toEqual([]);
    const [entry] = await loadResults(db, userId);
    expect(entry).toMatchObject({ startDate: '2026.06.05', timeClass: 'classical', player: { ratingChange: -78.8 } });
    expect(entry.results).toMatchObject({
      total: { games: 4, wins: 2, draws: 1, losses: 1, score: 2.5 }, // the forfeit win counts here only
      white: { games: 2, score: 1.5 }, black: { games: 1, score: 0 },
      higher: { games: 0 }, lower: { games: 2, score: 0.5 }, withPgn: 0, played: 3
    });
    const metrics = await db.getPerformanceMetrics(null, userId);
    expect(metrics.white).toMatchObject({ games: 2, draws: 1, winRate: 50, avgAccuracy: 0 });

    // Games added later join the same tournament
    expect(await run()).toEqual(['imported', 'imported']);
    const after = await loadResults(db, userId);
    expect(after).toHaveLength(1);
    expect(after[0].results).toMatchObject({ total: { score: 2.5 }, withPgn: 2, played: 3 });
  });

  test('a colour the user settled stays when the link is imported again', async () => {
    data.rounds[1].color = 'black';
    fresh();
    await run({ text: g2, colors: { 2: 'white' } });
    await run({ text: '' });
    expect((await loadResults(db, userId))[0].rounds[1].color).toBe('white');
  });

  test('a colour corrected later is counted again from the stored moves', async () => {
    await run({ text: g2 });
    expect((await games())[0].user_color).toBe('white');
    const calls = analysis.calls;
    expect(await run({ text: '', colors: { 2: 'black' } })).toEqual(['updated']);
    expect((await games())[0]).toMatchObject({ user_color: 'black', black_player: 'Player, Sample' });
    expect(analysis.calls).toBe(calls + 1);
    expect((await loadResults(db, userId))[0].rounds[1].color).toBe('black');
    expect(await run({ text: g1 })).toEqual(['imported']);
    expect(await run({ text: '', colors: { 1: 'white' } })).toEqual(['updated']);
    expect((await games())[0]).toMatchObject({ user_color: 'white', result: '0-1' }); // he lost, whatever the colour
    // The same colour again changes nothing
    expect(await run({ text: '', colors: { 2: 'black' } })).toEqual([]);
  });

  test('a chosen colour works without a PGN and is remembered', async () => {
    data.rounds.forEach(round => { round.color = undefined; });
    fresh();
    await run({ text: '', colors: { 1: 'black', 3: 'white' } });
    let [entry] = await loadResults(db, userId);
    expect(entry.results).toMatchObject({ white: { games: 1, wins: 1 }, black: { games: 1, losses: 1 }, total: { games: 4 } });
    await run({ text: '' });
    expect((await check()).rounds.map(r => r.color)).toEqual(['black', null, 'white', null]);
    // It also decides over a PGN that says something else
    data.rounds[0].color = 'white';
    fresh();
    expect((await check({ text: g1 })).rounds[0]).toMatchObject({ color: 'black', ready: true, warnings: [] });
  });

  test('a school rapid: no round dates, a win by forfeit, minutes written as words', async () => {
    Object.assign(data, { name: 'Sample Inter School Open 2026', speed: 'Rapid', timeText: '15 mins + 5 sec increment from move one', dates: '2026/11/22' });
    data.rounds = [{ round: 1, opponent: 'Rival One', rating: 0, res: '- 1K' }, { round: 2, opponent: 'Rival Two', rating: 1480, color: 'black', res: '1' }];
    fresh();
    const report = await check();
    expect(report).toMatchObject({ timeControl: '15+5', timeClass: 'rapid', startDate: '2026.11.22', endDate: '2026.11.22' });
    expect(report.rounds.map(r => [r.color, r.outcome, r.played, r.date])).toEqual([[null, 'win', false, '2026.11.22'], ['black', 'win', true, '2026.11.22']]);
  });

  test.each([
    ['Rapid', '90 minutes with 30 second increment from move 1', 'classical'],
    ['Blitz', '60 min + 30 sec', 'classical'],
    ['Rapid', '15 mins + 5 sec', 'rapid'],
    ['Standard', '1 hour 30 minutes', 'classical'],
    ['Standard', '45 min + 5 sec', 'classical']
  ])('the word "%s" on chess-results with "%s" is %s', async (speed, timeText, expected) => {
    Object.assign(data, { speed, timeText });
    fresh();
    expect((await check()).timeClass).toBe(expected);
  });

  test('with the details hidden, the title still tells rapid from blitz', async () => {
    const read = async name => {
      Object.assign(data, { name });
      const pages = new ChessResults(site(data, [], { buttonWorks: false }));
      return (await pages.load(LINK)).timeClass;
    };
    expect(await read('Sample Memorial Open Fide Rapid Rating Chess Tournament 2026')).toBe('rapid');
    expect(await read('28TH Sample Open FIDE Rating Blitz Chess Tournament')).toBe('blitz');
    expect(await read('Sample Open FIDE Rating Chess Tournament')).toBeNull();
  });

  test('a tournament without any result yet is refused', async () => {
    data.rounds.forEach(round => { round.res = ''; });
    fresh();
    await expect(service.startSync({ link: LINK, userId })).rejects.toThrow(/no results/);
  });

  test('another user cannot read the job', async () => {
    const { id } = await service.startSync({ link: LINK, text: g1, userId });
    expect(() => service.getJob(id, 'someone-else')).toThrow(/no longer tracked/);
    await service.jobs.get(id).finished;
  });
});

describe('ChessResults', () => {
  test('finds the numbers in a link', () => {
    expect(parseLink(LINK)).toEqual({ tournamentId: '1234567', snr: '20' });
    expect(parseLink('chess-results.com/tnr99.aspx')).toEqual({ tournamentId: '99', snr: null });
  });
  test.each([
    'https://evil.example/tnr1.aspx', 'https://chess-results.com.evil.example/tnr1.aspx', 'https://evilchess-results.com/tnr1.aspx', 'https://chess-results.com/other.aspx', ''
  ])('refuses %s', link => expect(() => parseLink(link)).toThrow(/not a chess-results/));
  test('a tournament that just ended needs no button', async () => {
    const page = site(tournament(), [], { recent: true });
    const result = await new ChessResults(page).load(LINK);
    expect(result).toMatchObject({ name: 'Sample State Open 2026', timeControl: '60+30', startDate: '2026.06.05' });
    expect(page.calls.every(call => call.method === 'GET')).toBe(true);
  });
  test.each([
    ['https://s1.chess-results.com', 's1.chess-results.com', '60+30'],
    ['https://chess-results.com.evil.example', 'chess-results.com', null]
  ])('the details button is pressed where %s sent the page', async (server, pressedAt, timeControl) => {
    // As the real site: the plain address redirects, and a redirected form arrives as a plain page request
    const { fetchImpl } = site(tournament(), [OTHER]);
    const pressed = [];
    const redirecting = async (address, options = {}) => {
      const url = new URL(address);
      if (options.method === 'POST') pressed.push(url.hostname);
      const moved = url.hostname === 'chess-results.com';
      const response = await fetchImpl(address, moved ? { ...options, method: 'GET' } : options);
      Object.defineProperty(response, 'url', { value: moved ? server + url.pathname + url.search : address });
      return response;
    };
    const read = await new ChessResults({ fetchImpl: redirecting }).load(LINK, {});
    expect(pressed).toEqual([pressedAt]);
    expect(read.timeControl).toBe(timeControl);
  });

  test('when the button fails, name, dates, colours and results are still there', async () => {
    const result = await new ChessResults(site(tournament(), [], { buttonWorks: false })).load(LINK);
    expect(result).toMatchObject({ name: 'Sample State Open 2026', timeControl: null, startDate: '2026.06.05', endDate: '2026.06.07' });
    expect(result.rounds[0]).toMatchObject({ color: 'black', outcome: 'loss', date: '2026.06.05' });
  });
  test('explains a broken answer and a changed page', async () => {
    const reader = body => new ChessResults({ fetchImpl: async () => body() });
    await expect(reader(() => new Response('', { status: 500 })).load(LINK)).rejects.toThrow(/error \(500\)/);
    await expect(reader(() => new Response('<html>new look</html>')).load(LINK)).rejects.toThrow(/looks different/);
    await expect(reader(() => { throw new Error('offline'); }).load(LINK)).rejects.toThrow(/Could not reach/);
  });
});
