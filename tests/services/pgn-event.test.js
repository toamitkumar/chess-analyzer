const { getDatabase } = require('../../src/models/database');
const TournamentImportService = require('../../src/services/TournamentImportService');
const GameStorageService = require('../../src/services/GameStorageService');
const { ChessResults } = require('../../src/services/ChessResults');
const { loadResults } = require('../../src/services/results');
const { readEvent } = require('../../src/services/PgnEvent');
const { site } = require('../helpers/chess-results-pages');

const LINK = 'https://s2.chess-results.com/tnr7654321.aspx?lan=1&art=9&snr=20&SNode=S0';
const ME = 'SamplePlayer1213';
const MOVES = {
  mate: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#',
  long: '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Nf3 Be7 5. Bg5 O-O 6. e3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5',
  short: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6'
};
const pgn = (white, black, result, moves, { date = '2026.03.07', extra = '' } = {}) =>
  `[Event "Sample Club Open"]\n[Date "${date}"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n[WhiteElo "1500"]\n[BlackElo "1600"]\n[TimeControl "90+30"]\n${extra}\n${moves} ${result}`;
const FILES = [
  { name: '4th-lost.pgn', text: pgn('Rival Four', ME, '1-0', MOVES.mate, { date: '2026.03.08' }) },
  { name: '2nd-draw.pgn', text: pgn(ME, 'Rival Two', '1/2-1/2', MOVES.long) }
];

describe('an event without a chess-results link', () => {
  let db, service, userId, calls, pages;
  let n = 0;
  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    db = getDatabase();
    await db.initialize();
  });
  beforeEach(async () => {
    userId = `pgn-event-${process.pid}-${Date.now()}-${n++}`;
    await db.run('INSERT INTO users (id, email, username, display_name) VALUES (?, ?, ?, ?)', [userId, `${userId}@x`, userId, 'Sample Player']);
    calls = 0;
    pages = {
      name: 'Sample Club Open FIDE Rated 2026', location: 'Pune', timeText: '90 minutes with 30 seconds increment from move 1', dates: '2026/03/07 to 2026/03/08',
      player: { snr: 20, name: 'Player, Sample', rating: 1555, fideId: '111' },
      rounds: [
        { round: 1, opponent: 'Rival One', rating: 1400, color: 'white', res: '1', date: '2026/03/07' },
        { round: 2, opponent: 'Rival Zed', rating: 1400, color: 'black', res: '1', date: '2026/03/07' },
        { round: 3, opponent: 'Two, Rival', rating: 1610, color: 'white', res: '½', date: '2026/03/08' },
        { round: 4, opponent: 'Four, Rival', rating: 1490, color: 'black', res: '0', date: '2026/03/08' }
      ]
    };
    const analysisService = {
      ensureReady: async () => {},
      analyzeGame: async game => { calls++; return { ...game, analysis: { fullAnalysis: game.moves.map((move, i) => ({ move, move_number: i + 1, centipawn_loss: 10, evaluation: 0 })) } }; }
    };
    service = new TournamentImportService({
      database: db, chessResults: new ChessResults(site(pages, [])), analysisService, storageService: new GameStorageService(db, {})
    });
  });
  afterEach(async () => {
    for (const table of ['games', 'tournaments']) await db.run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
    await db.run('DELETE FROM users WHERE id = ?', [userId]);
  });
  const check = (files = FILES, event = {}) => service.check({ event: { games: [], ...event }, files, userId });
  const run = async request => {
    const { id } = await service.startSync({ userId, ...request });
    await service.jobs.get(id).finished;
    const job = service.getJob(id, userId);
    expect(job.error).toBeNull();
    return job.games.map(game => game.action);
  };
  const add = (files = FILES, event = {}) => run({ event: { games: [], ...event }, files });
  const games = () => db.all('SELECT * FROM games WHERE user_id = ? ORDER BY round', [userId]);

  test('reads name, time control, round, colour and result, and stores nothing', async () => {
    const report = await check();
    expect(report).toMatchObject({ name: 'Sample Club Open', timeControl: '90+30', timeClass: 'classical', errors: [], ready: 2, startDate: '2026.03.07', endDate: '2026.03.08' });
    expect(report.rounds.map(r => [r.round, r.opponent, r.color, r.outcome, r.ownRating, r.opponentRating, r.ready])).toEqual([
      [4, 'Rival Four', 'black', 'loss', 1600, 1500, true], [2, 'Rival Two', 'white', 'draw', 1500, 1600, true]
    ]);
    expect(await games()).toHaveLength(0);
  });

  test('the games are the rounds, and the ratings of each game are kept', async () => {
    expect(await add()).toEqual(['imported', 'imported']);
    const [entry] = await loadResults(db, userId);
    expect(entry).toMatchObject({ name: 'Sample Club Open', timeClass: 'classical', startDate: '2026.03.07', endDate: '2026.03.08', chessResultsId: null, player: null });
    expect(entry.rounds.map(r => [r.round, r.opponent, r.ownRating, r.outcome])).toEqual([[2, 'Rival Two', 1500, 'draw'], [4, 'Rival Four', 1600, 'loss']]);
    expect(entry.results).toMatchObject({ total: { games: 2, score: 0.5 }, withPgn: 2, played: 2 });
    expect(await add()).toEqual(['unchanged', 'unchanged']);
    expect(calls).toBe(2);
  });

  test('what the user corrected on the screen counts, not the tags', async () => {
    const { rounds } = await check();
    rounds[1] = { ...rounds[1], opponent: 'Rival Corrected', date: '2026-03-06', result: '1-0', opponentRating: 1700, round: 1 };
    expect(await run({ event: { name: 'My Event', timeControl: '25+10', games: rounds } })).toEqual(['imported', 'imported']);
    expect((await games())[0]).toMatchObject({ round: '1', black_player: 'Rival Corrected', black_elo: 1700, result: '1-0', date: '2026.03.06', event: 'My Event', time_class: 'rapid' });
  });

  test('without his name in the tags the colour must be chosen, and it tells who the opponent is', async () => {
    const files = [{ name: 'a.pgn', text: pgn('Somebody', 'Rival Two', '0-1', MOVES.long) }];
    const { rounds } = await check(files);
    expect(rounds[0]).toMatchObject({ color: null, askColor: true, ready: false, opponent: null, errors: [] });
    const chosen = await check([], { games: [{ ...rounds[0], color: 'black' }] });
    expect(chosen.rounds[0]).toMatchObject({ opponent: 'Somebody', opponentRating: 1500, ownRating: 1600, outcome: 'win', ready: true });
    const turned = await check([], { games: [{ ...chosen.rounds[0], color: 'white' }] });
    expect(turned.rounds[0]).toMatchObject({ opponent: 'Rival Two', opponentRating: 1600, outcome: 'loss' });
  });

  test('missing facts are named, and the name and time control are needed', async () => {
    const bare = { name: 'x.pgn', text: `[White "${ME}"]\n[Black "?"]\n[Result "*"]\n[Date "2026.02.31"]\n\n${MOVES.long}` };
    const report = await check([bare]);
    expect(report.errors).toHaveLength(2);
    expect(report.rounds[0].errors).toEqual([expect.stringMatching(/opponent/), expect.stringMatching(/date/), expect.stringMatching(/result/)]);
    await expect(service.startSync({ event: { games: [] }, files: [bare], userId })).rejects.toThrow(/name of the event/);
    await expect(service.startSync({ event: { name: 'A', timeControl: '90+30', games: [] }, files: [bare], userId })).rejects.toThrow(/No game is ready/);
    expect(service.jobs.size).toBe(0);
  });

  test('online games are refused, a mate against the result is shown', async () => {
    const online = { name: '1.pgn', text: pgn(ME, 'Rival Two', '1/2-1/2', MOVES.long, { extra: '[WhiteRatingDiff "+5"]\n' }) };
    const mate = { name: '2.pgn', text: pgn('Rival Four', ME, '0-1', MOVES.mate) };
    const { rounds } = await check([online, mate]);
    expect(rounds[0].errors).toEqual([expect.stringMatching(/online/)]);
    expect(rounds[1]).toMatchObject({ errors: [], warnings: expect.arrayContaining([expect.stringMatching(/1-0/)]) });
  });

  test('games without a round take the free numbers by date; a number used twice is an error', async () => {
    const text = `${pgn(ME, 'Rival Late', '1-0', MOVES.short, { date: '2026.03.09' })}\n\n${pgn(ME, 'Rival Two', '1/2-1/2', MOVES.long)}`;
    const files = [{ name: '1-both.pgn', text }, FILES[0], { name: '4.pgn', text: pgn('Rival Six', ME, '1-0', '1. d4 f5 2. g3') }];
    const { rounds } = await check(files);
    expect(rounds.map(r => r.round)).toEqual([2, 1, 4, 4]);
    expect(rounds[2].errors).toEqual(['Round 4 is used more than once']);
  });

  test('later games join the event, rounds can change places, and no game is overwritten', async () => {
    await add([FILES[0]]);
    expect(await add([FILES[1]])).toEqual(['imported']);
    const [first] = await loadResults(db, userId);
    expect(first).toMatchObject({ startDate: '2026.03.07', endDate: '2026.03.08' });

    const { rounds } = await check();
    const swapped = rounds.map(r => ({ ...r, round: r.round === 4 ? 2 : 4 }));
    expect(await run({ event: { name: 'Sample Club Open', timeControl: '90+30', games: swapped } })).toEqual(['updated', 'updated']);
    expect((await games()).map(g => [g.round, g.white_player])).toEqual([['2', 'Rival Four'], ['4', 'Sample Player']]);
    expect(calls).toBe(2);

    const wrong = await check([{ name: '2.pgn', text: pgn(ME, 'Somebody Else', '1-0', MOVES.short) }]);
    expect(wrong.rounds[0]).toMatchObject({ ready: false, errors: [expect.stringMatching(/already has another game/)] });
  });

  test('corrected moves of the same round and opponent replace the game', async () => {
    await add();
    expect(await add([{ ...FILES[1], text: FILES[1].text.replace(' 10. Nxd5 exd5', '') }])).toEqual(['updated']);
    expect(await games()).toHaveLength(2);
    expect(calls).toBe(3);
  });

  test('files of two events in one table are named, also when the time control does not fit', async () => {
    const other = { name: '7.pgn', text: pgn(ME, 'Rival Seven', '1-0', MOVES.short).replace('Sample Club Open', 'Rapid Cup').replace('90+30', '15+10') };
    expect((await check()).warnings).toEqual([]);
    const report = await check([...FILES, other], { name: 'Sample Club Open', timeControl: '90+30' });
    expect(report.warnings).toEqual(['The files name 2 events: "Sample Club Open", "Rapid Cup". Import one event at a time']);
    expect(report.rounds.map(r => r.warnings.filter(w => /15\+10/.test(w)).length)).toEqual([0, 0, 1]);
  });

  test('changing the time control of a stored event is said before the import', async () => {
    await add();
    const { warnings } = await check([FILES[0]], { timeControl: '15+10' });
    expect(warnings).toEqual(['"Sample Club Open" is stored as classical. The import changes it to rapid']);
  });

  test('a game of another tournament is not counted twice', async () => {
    await add();
    const { rounds } = await check(FILES, { name: 'Other Name' });
    expect(rounds.every(r => r.elsewhere)).toBe(true);
    expect(rounds.map(r => r.errors)).toEqual([[expect.stringMatching(/already in "Sample Club Open"/)], [expect.stringMatching(/already in/)]]);
  });

  test.each([['found by opponents and dates', false], ['chosen by the user', true]])('a link that comes later takes the games over: %s', async (_, chosen) => {
    await add();
    const before = await games();
    if (chosen) await db.run("UPDATE games SET date = '2024.01.01' WHERE user_id = ?", [userId]);
    const request = { link: LINK, eventId: chosen ? before[0].tournament_id : null, userId };
    const report = await service.check(request);
    expect(report).toMatchObject({ earlierEvent: { name: 'Sample Club Open' }, ready: 2, unplaced: [] });
    expect(await run(request)).toEqual(['imported', 'imported']);
    const entries = await loadResults(db, userId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ chessResultsId: '7654321', results: { total: { games: 4, score: 2.5 }, withPgn: 2 } });
    const after = await games();
    expect(after.map(g => [g.id, g.round])).toEqual([[before[0].id, '3'], [before[1].id, '4']]);
    expect(calls).toBe(2);
    expect((await service.check({ link: LINK, userId })).earlierEvent).toBeNull();
    // From now on the link is the way in
    expect((await check()).errors).toEqual([expect.stringMatching(/chess-results link/)]);
  });

  test('a link that comes later does not make an old analysis look new', async () => {
    await add();
    const before = await games();
    await db.run("UPDATE games SET moves_hash = 'made by an older version' WHERE user_id = ?", [userId]);
    expect(await run({ link: LINK, userId })).toEqual(['imported', 'imported']);
    expect(calls).toBe(4);
    expect((await games()).map(game => game.id)).toEqual(before.map(game => game.id));
    expect(await run({ link: LINK, text: before.map(game => game.pgn_content).join('\n\n'), userId })).toEqual(['unchanged', 'unchanged']);
    expect(calls).toBe(4);
  });

  test('an event without a link does not hide the rating of its month', async () => {
    const { buildReport } = require('../../src/services/report');
    pages.name = 'Another Open 2026';
    pages.dates = '2026/03/01 to 2026/03/02';
    pages.rounds.forEach((round, i) => { round.opponent = `Stranger ${'ABCD'[i]}`; round.date = '2026/03/01'; });
    await run({ link: LINK });
    await add();
    const [month] = (await buildReport(db, userId)).classes[0].months;
    expect(month).toMatchObject({ month: '2026.03', tournaments: 2, rating: 1555 });
  });

  test('an event with other opponents or other days is left alone', async () => {
    await add();
    await db.run("UPDATE games SET date = '2026.04.20' WHERE user_id = ?", [userId]);
    expect((await service.check({ link: LINK, userId })).earlierEvent).toBeNull();
    await expect(service.check({ link: LINK, eventId: 999999999, userId })).rejects.toThrow(/does not exist/);
  });

  test('invisible characters from a copied message do not hide the moves', () => {
    const { checkRoundPgn } = require('../../src/services/RoundPgnCheck');
    expect(checkRoundPgn('1.\u2060 \u2060e4 e5 2.\u200b Nf3\u200d Nc6 *')).toMatchObject({ ok: true, moves: ['e4', 'e5', 'Nf3', 'Nc6'] });
  });

  test('a name shared with the opponent does not decide the colour', () => {
    const read = (white, black) => readEvent({ games: [] }, [{ name: '', text: pgn(white, black, '1-0', MOVES.short) }], 'Sample Player').rows[0].color;
    expect(read('Other Player', 'Player, Sample')).toBe('black');
    expect(read('Other Player', 'Third Player')).toBeNull();
    expect(read('Nobody', 'Third')).toBeNull();
  });
});
