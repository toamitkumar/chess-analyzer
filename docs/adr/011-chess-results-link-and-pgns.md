# ADR 011: A tournament comes in as one chess-results link plus the PGNs

**Status**: Accepted and implemented
**Date**: 2026-12-24, extended 2026-12-31 (events without a link)
**Related issues**: #122 (time control is now stored)

## Context

Games were uploaded one at a time, with colour, opponent, ratings and result typed in each time. That work is why the app stopped being used. The player enters moves in Lichess on his phone and sends the PGN by WhatsApp after each game; that will not change. An import from a Lichess study was built first and dropped, because it moved the typing to Lichess.

## Decision

After the tournament, paste the player's chess-results.com link and add the PGNs. The PGN supplies only the moves. Everything else comes from chess-results, because PGN tags typed on a phone are often wrong or copied from the previous game.

## How it works

- `ChessResults` takes only the tournament and start numbers from the link and builds the address itself.
- If the link opens another player, the right one is looked up in the starting list: by the FIDE ID of an earlier import, or by the name of the login.
- `assignGames` gives each game to the round of its opponent. `checkRoundPgn` then checks it.
- If the PGN and chess-results disagree on the colour, the user must choose. Every round has a White/Black choice, filled in when the colour is known; the user's choice always wins and is remembered. If the moves are already stored, changing the colour analyses them again without pasting the PGN. Nothing is guessed, because the colour decides whose mistakes are counted.
- A game is identified by tournament and round. Importing again updates it; new moves or another colour mean a new analysis.
- The time class comes from the word on chess-results (Standard, Rapid, Blitz). If the time control is 60 minutes or more, counted as base time plus 60 increments, the event is classical whatever the word says.
- `moves_hash` is written last. A game without it was interrupted and is redone.
- Games of this tournament from the old upload have no round. The import finds the round by the opponent and keeps the stored game. It makes the analysis again, because nothing says which version made the old one; a game that fits no round is named on the screen. This needs the stored tournament to have the same name as on chess-results.
- `tournaments.chess_results` keeps every round as shown there, also rounds without a PGN. A tournament can be imported with the link alone.
- `services/results.js` adds up results from every round. Accuracy, blunders and openings use only the rounds with a PGN, and the screens say how many that are.

## Events without a link

Some events are not on chess-results. For these events only, the facts come from the PGN tags, and the user checks them before the import.

- The user gives the name and the time control one time for the event. The tags fill them in when all games agree.
- One table shows the round, date, opponent, ratings, colour and result of each game. The user can correct each value.
- The round comes from the start of the file name ("4th-..."), then from the Round tag, then from the order of the dates.
- The colour is filled in only when a tag names the player. If no tag does, the user must choose.
- The app does not accept games that were played online. They would change the tournament figures.
- Such an event has no `chess_results`. Its games are its rounds, so a bye or a missing PGN is not counted. The screens show the label "From PGNs".
- A game that is already in another tournament is not imported again.
- One table holds one event. The screen shows a warning when the files name different events, or when a time control does not agree. New files start a new table when no game in the table is left to import.
- When the link is available later, the import moves the games to the rounds on chess-results. It keeps their analysis, unless an older version of the app made it. From then on, the facts of chess-results count. The import finds the event by its name, by the button on the tournament page, or by its opponents and dates. The screen shows this before the import.

## Consequences

- chess-results has no public API. If its page layout changes, reading fails with a clear message and `ChessResults.js` has to be adjusted.
- The colour is shown there only as a style name (`Farbew...`, `Farbes...`). If it cannot be read, the side named in the PGN is filled in, or the choice is left open.
- The stored PGN is written from the moves and the chess-results facts. Comments and side lines in the pasted text are not kept.
- Import progress is held in memory. After a server restart, import again; finished rounds are skipped.
- The old pages for file upload and manual entry are removed. The app does not use their API endpoints.
