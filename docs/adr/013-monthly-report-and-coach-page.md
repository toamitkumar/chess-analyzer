# ADR 013: One report for the months, the tournaments and the coach

**Status**: Accepted and implemented
**Date**: 2026-12-25
**Related issues**: #21, #32, #86, #96, #122

## Context

The coach goes through games one by one in Lichess; what is lost is the view over all of them. The player and the coach need the same numbers: months next to each other, tournaments, openings, phases, and the positions worth discussing. The app runs on one computer, so the coach cannot log in to it.

## Decision

- `services/report.js` works out everything once. The Tournaments page shows it, and `services/coach-page.js` writes it as one HTML file.
- **Time classes are never mixed.** Classical, rapid and blitz each have their own months and totals.
- **Results count every round; figures from moves count games with a PGN**, and always say how many. A month without PGNs still has its results and rating.
- The Tournaments page lists 5 tournaments at a time; the totals below them are always of all.
- Months and phases of the game are on Insights, not on the Tournaments page; blunders by phase are also on Blunders. All of Insights shows one time class at a time. The coach page has everything, because it stands alone.
- A tournament belongs to the month it started in, because its rating change cannot be split.
- "Predicted" is the score expected from the two ratings, with a gap counting as 400 points at most. It makes months comparable that had opponents of different strength.
- Findings are fixed rules with their numbers in the sentence. None is made from fewer than 5 games. They describe; they do not say why.
- "What to work on next" (`services/next-steps.js`) names at most three topics, also by fixed rules, each with links to the positions or games behind it. The rules, in this order: at least 3 games in which he was 3 pawns ahead and did not win; the most frequent cause of the blunders (ADR 009), from 5 blunders on; one colour with at least 0.3 more blunders per game; one phase with more than half of at least 10 blunders; at least one point less than predicted against lower-rated opponents. It chooses where to look; the coach judges why. A cause comes with one fixed sentence on what to check before a move, and a link to free puzzles on Lichess. Blunders with no clear cause get no advice: from 5 on, they come after the three topics, as positions for the coach. The app shows them on a page of their own, opened from Blunders and Tournaments. A blunder can be marked as studied there (`blunder_details.learned`); the next one takes its place, also on the coach page. The list itself is never stored.
- The months are also drawn as small charts, one per measure (`services/trend-chart.js`). The server draws them once for the app and the coach page. Months keep their true distance, and a month with fewer than 5 games has a hollow point.
- The Games page (`/games`) lists every round in pages of 20, and can narrow them down by month, opening, colour, result, opponent's rating and name (#32). The coach page has no scripts, so it lists the games under each opening instead.
- Games open in Lichess or Chess.com. Lichess opens at the position before a blunder; Chess.com can only open the game.
- The coach page has no scripts and loads nothing. It is a copy of that moment: later imports need a new download.
- It holds names of children. It is never kept in this repository. `docs/coach-page` has a workflow for a separate private repository that publishes it on Cloudflare Pages, and only while the address asks for a login. Opponents' names can be left out.

## Not chosen

- One page over several players. A login sees one player's games (ADR 012), so a coach gets one page per player.

## Consequences

- The coach always sees the state of the last upload.
- `GET /api/tournaments/results` is replaced by `/report`; `/coach-page` is the download.
- If chess-results does not show the time control and there is no PGN with one, a tournament is listed under "Time control unknown".
- The accuracy is worked out from the average loss per move. It cannot be compared with the accuracy of Lichess or Chess.com.
