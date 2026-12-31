/** Topics to work on, and the charts of the months. No database, no engine. */
const { nextSteps } = require('../../src/services/next-steps');
const { trendCharts } = require('../../src/services/trend-chart');

const position = (move, loss, phase = 'middlegame') => ({ move, phase, played: 'a4', better: 'h4', loss, link: `link-${move}-${loss}` });
const round = (n, color, outcome, positions = [], more = {}) => {
  const count = phase => ({ blunders: positions.filter(item => item.phase === phase).length });
  return {
    round: n, date: '2026.06.05', color, outcome, played: true, ownRating: 1500, opponentRating: 1600,
    game: { analysed: true, blunders: positions.length, positions, winningUntil: null, links: { lichess: `game-${n}` },
      phases: { opening: count('opening'), middlegame: count('middlegame'), endgame: count('endgame') } },
    ...more
  };
};
const none = { games: 0, score: 0, expected: null };
const steps = (rounds, lower = none) => nextSteps({ rounds, results: { lower } });
const quiet = color => [1, 2, 3, 4, 5].map(n => round(n, color, 'win'));

test('nothing is said about fewer than 5 games', () => {
  expect(steps([1, 2, 3, 4].map(n => round(n, 'white', 'loss', [position(n, 400)])))).toEqual([]);
  expect(steps([...quiet('white'), round(6, 'black', 'loss', [position(1, 400), position(2, 300)])])).toEqual([]);
});

test('the weaker colour comes with its costliest positions first, and without repeating them', () => {
  const black = [1, 2, 3, 4, 5].map(n => round(n, 'black', 'loss', [position(n, 100 * n), position(n + 20, 50)]));
  const [colour, phase] = steps([...quiet('white'), ...black]);
  expect(colour).toMatchObject({ title: 'His games as Black', why: '2 blunders per game as Black, 0 as White.' });
  expect(colour.items).toHaveLength(6);
  expect(colour.items[0]).toEqual({ date: '2026.06.05', round: 5, link: 'link-5-500', text: 'move 5: played a4, better was h4' });
  expect(phase).toMatchObject({ title: 'Decisions in moves 11 to 30', why: '10 of his 10 blunders came there.' });
  expect(phase.items.map(item => item.link).filter(link => colour.items.some(item => item.link === link))).toEqual([]);
});

test('a studied position makes room for the next one, and the topic stays when all are studied', () => {
  const games = studied => [1, 2, 3, 4, 5].map(n => round(n, 'white', 'loss', [{ ...position(n, 100 * n), id: n, studied: studied(n) }, { ...position(n + 20, 50), id: n + 20, studied: studied(n + 20) }]));
  const [some] = steps(games(n => n === 5));
  expect(some.items.map(item => item.id)).toEqual([4, 3, 2, 1, 21, 22]);
  expect(some.studied).toEqual([{ id: 5, date: '2026.06.05', round: 5, link: 'link-5-500', text: 'move 5: played a4, better was h4' }]);
  const [all] = steps(games(() => true));
  expect(all.items).toEqual([]);
  expect(all.studied).toHaveLength(10);
});

test('won positions count from three games on', () => {
  const ahead = { winningUntil: { move: 30, atEnd: false, link: 'ahead' } };
  const slip = (n, outcome) => { const own = round(n, 'white', outcome); Object.assign(own.game, ahead); return own; };
  // a won game is no missed win
  expect(steps([...quiet('white'), slip(6, 'draw'), slip(7, 'loss'), slip(8, 'win')])).toEqual([]);
  const [topic] = steps([...quiet('white'), slip(6, 'draw'), slip(7, 'loss'), slip(8, 'draw')]);
  expect(topic.why).toBe("In 3 of 8 games he was at least 3 pawns ahead by the engine's count and did not win.");
  expect(topic.items[1]).toMatchObject({ round: 7, link: 'ahead', text: 'lost, ahead until move 30' });
});

test('points left against lower-rated opponents: losses first, wins never', () => {
  const lower = { opponentRating: 1400 };
  const rounds = [round(1, 'white', 'draw', [], lower), round(2, 'white', 'loss', [], lower), round(3, 'white', 'win', [], lower), round(4, 'white', 'loss'), round(5, 'white', 'win', [], lower)];
  const [topic] = steps(rounds, { games: 5, score: 2.5, expected: 3.6 });
  expect(topic.items.map(item => [item.round, item.text])).toEqual([[2, 'lost against 1400'], [1, 'draw against 1400']]);
  expect(steps(rounds, { games: 5, score: 3, expected: 3.6 })).toEqual([]);
});

describe('causes of the blunders', () => {
  const caused = (n, color, causes, first = 0) => {
    const own = round(n, color, 'loss', causes.map((cause, i) => ({ ...position(first + n * 10 + i, 100 + n), cause })));
    own.game.causes = causes.reduce((counts, cause) => ({ ...counts, [cause]: (counts[cause] || 0) + 1 }), {});
    return own;
  };
  const five = (...causes) => [1, 2, 3, 4, 5].map(n => caused(n, n % 2 ? 'white' : 'black', causes));
  const topicOf = (rounds, title) => steps(rounds).find(step => step.title === title);

  test('the most frequent cause comes with its number, one advice, puzzles and only its own positions', () => {
    const rounds = [...five('lost_material', 'missed_material'), caused(6, 'black', ['lost_material'])];
    expect(topicOf(rounds, 'Lost material')).toMatchObject({
      why: '6 of 11 blunders.', advice: 'Before each move, check what the opponent can take.',
      practice: { text: 'Hanging piece puzzles on Lichess', link: 'https://lichess.org/training/hangingPiece' }
    });
    expect(topicOf(rounds, 'Lost material').items.map(item => item.link)).toEqual(['link-60-106', 'link-50-105', 'link-40-104', 'link-30-103', 'link-20-102', 'link-10-101']);
    expect(topicOf(rounds, 'Missed a win of material')).toBeUndefined();
  });

  test('blunders with no clear cause go to the coach: last, without advice, and they do not hide a cause', () => {
    const rounds = [...five('no_clear_cause', 'no_clear_cause', 'lost_material')];
    const found = steps(rounds);
    expect(found.map(step => step.title)).toContain('Lost material');
    const last = found.at(-1);
    expect(last).toMatchObject({ title: 'Blunders to discuss with the coach', why: 'The engine line shows no mate and no loss of material for 10 of 15 blunders.' });
    expect(last).not.toHaveProperty('advice');
    expect(last).not.toHaveProperty('practice');
  });

  test('the coach entry comes on top of the three topics', () => {
    const rounds = five('lost_material', 'no_clear_cause', 'no_clear_cause', 'no_clear_cause', 'no_clear_cause', 'no_clear_cause')
      .concat([6, 7, 8, 9, 10].map(n => round(n, 'black', 'win')));
    rounds.slice(0, 3).forEach(own => { own.color = 'white'; own.game.winningUntil = { move: 30, atEnd: false, link: 'ahead' }; });
    rounds.slice(3, 5).forEach(own => { own.color = 'white'; });
    expect(steps(rounds).map(step => step.title)).toEqual(['Winning the won positions', 'Lost material', 'His games as White', 'Blunders to discuss with the coach']);
  });

  test('fewer than 5 blunders with one cause are no topic', () => {
    expect(topicOf([...quiet('white'), caused(6, 'white', ['lost_material', 'lost_material', 'lost_material', 'lost_material'])], 'Lost material')).toBeUndefined();
  });

  test('games from before the causes are left out of the count, and the sentence says so', () => {
    expect(topicOf([...five('lost_material'), caused(6, 'black', ['positional_error', 'king_safety'])], 'Lost material').why)
      .toBe('5 of 5 blunders. 2 more are from games without causes; upload those again.');
  });
});

describe('charts', () => {
  const month = (name, rating, games, blundersPerGame) => ({ month: name, rating, results: { rated: { games, score: 3, expected: 2.5 } }, moves: { games, blundersPerGame, accuracy: games ? 90 : null } });
  test('month names never overlap, the first and last stay, and every value is in a tooltip', () => {
    const [rating] = trendCharts(['2026.12', '2026.11', '2026.09', '2026.06', '2026.05'].map((name, i) => month(name, 1600 + i, 9, 1)));
    const names = [...rating.svg.matchAll(/<text x="(\d+)"[^>]*font-size="13"[^>]*>([^<]+)</g)].map(([, x, name]) => ({ x: Number(x), name }));
    expect(names.map(({ name }) => name)).toEqual(['May ’26', 'Sep ’26', 'Dec ’26']);
    names.slice(1).forEach(({ x }, i) => expect(x - names[i].x).toBeGreaterThanOrEqual(52));
    expect(rating.svg.match(/<title>/g)).toHaveLength(5);
  });

  test('a chart needs two months; a month without PGNs is left out where moves are needed', () => {
    expect(trendCharts([month('2026.06', 1500, 6, 1)])).toEqual([]);
    const charts = trendCharts([month('2026.09', 1490, 6, 0.5), month('2026.07', 1480, 0, null), month('2026.06', 1500, 4, 1)]);
    expect(charts.map(chart => chart.title)).toEqual(['Rating', 'Points above or below the prediction', 'Blunders per game', 'Accuracy']);
    expect(charts[2].svg).toContain('aria-label="Blunders per game: Jun 2026 1, Sep 2026 0.5"');
    expect(charts[2].svg).toContain('fewer than 5 games');
    expect(charts.map(chart => chart.svg).join('')).not.toMatch(/NaN|undefined|null/);
  });
  test('months keep their distance: July is a third of the way from June to September', () => {
    const [rating] = trendCharts([month('2026.09', 1490, 6, 1), month('2026.07', 1480, 6, 1), month('2026.06', 1500, 6, 1)]);
    expect(rating.svg.match(/points="([^"]+)"/)[1].split(' ').map(point => Number(point.split(',')[0]))).toEqual([28, 109, 272]);
  });
});
