/** Pages shaped like chess-results.com, written from what a browser shows there. All data is made up. */
const row = (...cells) => `<tr>${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`;
const wrap = inner => `<html><body><form method="post"><input type="hidden" name="__VIEWSTATE" value="abc"/><table><tr><td>${inner}</td></tr></table></form></body></html>`;
const SQUARE = { white: '<div class="FarbewT"></div>', black: '<div class="FarbesT"></div>' };

function playerPage(t, { details = true, player = t.player } = {}) {
  const head = details
    ? `<table>${row('Location', `<a href="#">${t.location}</a>`)}${row(`Time control (${t.speed || 'Standard'})`, t.timeText)}${row('Date', t.dates)}</table>`
    : '<h3>Note</h3><p><input type="submit" name="cb_alleDetails" value="Show tournament details"/></p>';
  const rounds = t.rounds.map(r => row(r.round, r.board || 1, 5, '', r.opponent, r.rating || 0, 'IND', '4,5',
    `<table><tr><td>${r.color === undefined ? '' : SQUARE[r.color] || ''}</td><td>${r.res}</td></tr></table>`)).join('');
  return wrap(`<h2>${t.name}</h2>${head}<h2>Player info</h2><table>${row('Name', player.name)}${row('Rating international', player.rating)}${row('Performance rating', 1500)}${row('FIDE rtg +/-', '-78,8')}${row('Points', '4,5')}${row('Rank', 59)}${row('Fide-ID', player.fideId)}</table>
    <table class="CRs1"><tr><th>Rd.</th><th>Bo.</th><th>SNo</th><th></th><th>Name</th><th>RtgI</th><th>FED</th><th>Pts.</th><th>Res.</th></tr>${rounds}</table>`);
}
const schedulePage = t => wrap(`<table>${row('Round', 'Date', 'Time')}${t.rounds.map(r => row(r.round, r.date || 'unknown', '10:00 AM')).join('')}</table>`);
const startPage = players => wrap(`<table><tr><th>No.</th><th></th><th>Name</th><th>FideID</th><th>RtgI</th></tr>${players.map(p => row(p.snr, '', p.name, `<a href="#">${p.fideId}</a>`, p.rating)).join('')}</table>`);

/** Answers like the site: start list, schedule, player page, and details only after the button. */
function site(t, others = [], { buttonWorks = true, recent = false } = {}) {
  const calls = [];
  const fetchImpl = async (address, options = {}) => {
    const url = new URL(address);
    calls.push({ url, method: options.method || 'GET' });
    const art = url.searchParams.get('art');
    if (art === '0') return new Response(startPage([t.player, ...others]));
    if (art === '14') return new Response(schedulePage(t));
    const player = [t.player, ...others].find(p => String(p.snr) === url.searchParams.get('snr'));
    return new Response(playerPage(t, { details: recent || (buttonWorks && options.method === 'POST'), player }));
  };
  return { fetchImpl, calls };
}
module.exports = { site, playerPage };
