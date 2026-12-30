/**
 * What to look at next: at most three topics by fixed rules, each with its numbers and the
 * games or positions behind it. The rules choose what to look at; the coach judges why.
 */

const MIN_GAMES = 5;
const MAX_TOPICS = 3;
const MAX_ITEMS = 6;

const blundersPerGame = rounds => rounds.reduce((sum, round) => sum + round.game.blunders, 0) / rounds.length;
const round1 = value => Math.round(value * 10) / 10;
const RESULT = { win: 'won', draw: 'draw', loss: 'lost' };
const PLACE = { opening: 'the first 10 moves', middlegame: 'moves 11 to 30', endgame: 'the moves after 30' };

/** @param rounds every round of one time class, newest tournament first */
function nextSteps({ rounds, results }) {
  const analysed = rounds.filter(round => round.game?.analysed && round.outcome);
  if (analysed.length < MIN_GAMES) return [];
  const topics = [];
  const shown = new Set();
  // The costliest first, and no position under two topics. What he has studied makes room for the next one.
  const positions = (own, wanted = () => true) => {
    const items = own.flatMap(round => round.game.positions.filter(wanted).map(position => ({
      id: position.id, studied: position.studied, date: round.date, round: round.round, link: position.link, loss: position.loss,
      text: `move ${position.move}: played ${position.played}, better was ${position.better}`
    }))).filter(item => !shown.has(item.link)).sort((a, b) => b.loss - a.loss);
    const pick = studied => items.filter(item => Boolean(item.studied) === studied).map(({ loss, studied: _, ...item }) => item);
    const found = { items: pick(false).slice(0, MAX_ITEMS), studied: pick(true) };
    [...found.items, ...found.studied].forEach(item => shown.add(item.link));
    return found;
  };

  const slipped = analysed.filter(round => round.outcome !== 'win' && round.game.winningUntil);
  if (slipped.length >= 3) {
    topics.push({
      title: 'Winning the won positions',
      why: `In ${slipped.length} of ${analysed.length} games he was at least 3 pawns ahead by the engine's count and did not win.`,
      items: slipped.slice(0, MAX_ITEMS).map(round => ({
        date: round.date, round: round.round, link: round.game.winningUntil.link,
        text: `${RESULT[round.outcome]}, ${round.game.winningUntil.atEnd ? 'still ahead in the last position' : `ahead until move ${round.game.winningUntil.move}`}`
      }))
    });
  }

  const byColor = ['white', 'black'].map(color => analysed.filter(round => round.color === color));
  if (byColor.every(own => own.length >= MIN_GAMES)) {
    const [white, black] = byColor.map(own => round1(blundersPerGame(own)));
    if (Math.abs(white - black) >= 0.3) {
      const found = positions(byColor[white > black ? 0 : 1]);
      const [weaker, other] = white > black ? ['White', 'Black'] : ['Black', 'White'];
      if (found.items.length || found.studied.length) topics.push({ title: `His games as ${weaker}`, why: `${Math.max(white, black)} blunders per game as ${weaker}, ${Math.min(white, black)} as ${other}.`, ...found });
    }
  }

  const all = analysed.reduce((sum, round) => sum + round.game.blunders, 0);
  for (const phase of Object.keys(PLACE)) {
    const count = analysed.reduce((sum, round) => sum + round.game.phases[phase].blunders, 0);
    if (all < 2 * MIN_GAMES || count * 2 <= all) continue;
    const found = positions(analysed, position => position.phase === phase);
    if (found.items.length || found.studied.length) topics.push({ title: `Decisions in ${PLACE[phase]}`, why: `${count} of his ${all} blunders came there.`, ...found });
  }

  const { lower } = results;
  if (lower.games >= MIN_GAMES && lower.expected !== null && lower.expected - lower.score >= 1) {
    const dropped = rounds.filter(round => round.played && round.game && round.ownRating && round.opponentRating
      && round.opponentRating < round.ownRating && ['loss', 'draw'].includes(round.outcome))
      .sort((a, b) => (a.outcome === b.outcome ? 0 : a.outcome === 'loss' ? -1 : 1));
    if (dropped.length) {
      topics.push({
        title: 'Points left against lower-rated opponents',
        why: `${lower.score} from ${lower.games}; the ratings predict ${lower.expected}.`,
        items: dropped.slice(0, MAX_ITEMS).map(round => ({
          date: round.date, round: round.round, link: round.game.links.lichess, text: `${RESULT[round.outcome]} against ${round.opponentRating}`
        }))
      });
    }
  }
  return topics.slice(0, MAX_TOPICS);
}

module.exports = { nextSteps };
