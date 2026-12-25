/** Two logins with games against the same opponents: each may see only its own. */
const express = require('express');
const request = require('supertest');
const { getDatabase } = require('../../src/models/database');
const configureRoutes = require('../../src/api/routes');

describe('one login, one player', () => {
  const stamp = `${process.pid}-${Date.now()}`;
  const asha = `asha-${stamp}`;
  const ravi = `ravi-${stamp}`;
  let db, app, tournaments;

  const as = (user, url) => request(app).get(`/api${url}`).set('x-user', user);

  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    db = getDatabase();
    await db.initialize();
    app = express();
    app.use((req, res, next) => { req.userId = req.headers['x-user']; next(); });
    app.use('/api', configureRoutes({ sharedAnalyzer: () => ({ isReady: true }) }));

    tournaments = {};
    // Names differ from game to game on purpose: only the login and the colour may count.
    for (const [user, ownLoss, theirLoss, results] of [
      [asha, 30, 300, [['white', '1-0'], ['black', '0-1'], ['black', '1-0']]],
      [ravi, 90, 0, [['white', '0-1']]]
    ]) {
      const { id } = await db.insertTournament({ name: `Open ${user}`, eventType: 'classical', userId: user });
      tournaments[user] = id;
      for (const [i, [color, result]] of results.entries()) {
        const game = await db.insertGame({
          whitePlayer: `Spelling ${i}`, blackPlayer: `Other ${i}`, result, date: '2026.01.01', tournamentId: id, userId: user, userColor: color
        }, `${user}${i}`);
        for (let move = 1; move <= 4; move++) {
          const own = (move % 2 === 1) === (color === 'white');
          await db.insertAnalysis(game.id, { move_number: move, move: 'e4', centipawn_loss: own ? ownLoss : theirLoss, is_blunder: !own });
        }
      }
      await db.run('UPDATE tournaments SET total_games = ? WHERE id = ?', [results.length, id]);
    }
  });

  afterAll(async () => {
    for (const user of [asha, ravi]) {
      await db.run('DELETE FROM analysis WHERE game_id IN (SELECT id FROM games WHERE user_id = ?)', [user]);
      await db.run('DELETE FROM games WHERE user_id = ?', [user]);
      await db.run('DELETE FROM tournaments WHERE user_id = ?', [user]);
    }
  });

  test('dashboard totals use the login, the colour and only own moves', async () => {
    const { body } = await as(asha, '/performance');
    expect(body.white).toEqual({ games: 1, draws: 0, winRate: 100, avgAccuracy: 90, blunders: 0 });
    expect(body.black).toEqual({ games: 2, draws: 0, winRate: 50, avgAccuracy: 90, blunders: 0 });
    expect(body.overall).toEqual({ avgAccuracy: 90, totalBlunders: 0, overallWinRate: 67 });
    expect((await as(ravi, '/performance')).body.overall).toEqual({ avgAccuracy: 70, totalBlunders: 0, overallWinRate: 0 });
  });

  test('a login without games sees zeros', async () => {
    const { body } = await as('nobody', '/performance');
    expect(body.overall).toEqual({ avgAccuracy: 0, totalBlunders: 0, overallWinRate: 0 });
  });

  test("another login's tournament cannot be opened", async () => {
    expect((await as(asha, `/tournaments/${tournaments[asha]}`)).status).toBe(200);
    expect((await as(asha, `/tournaments/${tournaments[ravi]}`)).status).toBe(404);
    expect((await as(asha, `/tournaments/${tournaments[ravi]}/files`)).status).toBe(404);
    expect((await as(asha, `/tournaments/${tournaments[ravi]}/games`)).body).toEqual([]);
    expect((await as(asha, `/tournaments/${tournaments[ravi]}/summary`)).body.tournament).toBeFalsy();
  });

  test('lists, comparison and ranking show only own tournaments', async () => {
    const names = list => list.map(item => (item.tournament || item).name);
    expect(names((await as(asha, '/tournaments')).body)).toEqual([`Open ${asha}`]);
    expect(names((await as(asha, `/tournaments/compare?ids=${tournaments[asha]},${tournaments[ravi]}`)).body)).toEqual([`Open ${asha}`]);
    expect(names((await as(asha, '/tournaments/rankings')).body)).toEqual([`Open ${asha}`]);
  });
});
