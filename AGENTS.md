# AGENTS.md

How to work on this repository. For people and for coding agents (Claude Code, GitHub Copilot and others).

## What it is

ChessPulse builds a player's profile from over-the-board tournaments. After a tournament, the player's chess-results.com link brings in every round; PGNs are optional and add the move analysis. The app compares months and tournaments and writes one page for the coach. Single games are looked at in Lichess or Chess.com, not here.

## Rules that must hold

These come from the ADRs in `docs/adr`. Read the ones that touch your change first.

1. A tournament comes in through its chess-results link plus optional PGNs, and a PGN supplies only the moves. Only an event that has no link takes its facts from the PGN tags, and the user checks them first (ADR 011).
2. Results count every round. Figures from moves (accuracy, blunders, openings, phases) say how many games they rest on (ADR 013).
3. Classical, rapid and blitz are never added together (ADR 013).
4. Statements about the player are fixed rules with their numbers in the sentence, and need at least 5 games (ADR 013).
5. Every query on a player's data is filtered by user id. No player's name in the code (ADR 012).
6. The login stays. `AUTH_MODE=mock` is for one person on their own computer (ADR 012).
7. The loss of a move is the evaluation before minus after. The engine's own move costs nothing (ADR 006).
8. Each position gets a fresh engine, so that the same game always gives the same result (ADR 004).
9. **No real names of players, no database, no `.env` and no coach page in this repository.** It is public, and many players are children. Tests use invented names.
10. Keep it small. One way to do a thing; no second entry point and no layer for later.

## Where things are

| Path | What it does |
|---|---|
| `src/services/ChessResults.js` | Reads the pages of chess-results.com |
| `src/services/RoundPgnCheck.js`, `PgnText.js` | Check pasted PGNs against their round |
| `src/services/PgnEvent.js` | Reads the facts of an event without a link from its PGNs |
| `src/services/TournamentImportService.js` | The import: check, store, analyse |
| `src/models/analyzer.js`, `tactical-detector.js` | Stockfish evaluation and what counts as a blunder |
| `src/services/results.js` | Results from every round |
| `src/services/report.js` | Months, openings, phases, findings; all figures of the Tournaments page and the coach page |
| `src/services/next-steps.js`, `trend-chart.js` | What to work on next; the small charts |
| `src/services/coach-page.js` | The coach page as one HTML file |
| `src/models/migrations/` | Database changes, numbered, run at the start |
| `frontend/src/app/pages/` | One folder per page (Angular) |
| `docs/adr/` | Decisions; `000-template.md` for a new one |
| `docs/coach-page/` | Workflow and steps to publish the coach page from a private repository |

SQL must run on SQLite and PostgreSQL. `?` marks a parameter and may not appear anywhere else in a query.

## Commands

```bash
npm install && (cd frontend && npm install)
AUTH_MODE=mock npm start                  # http://localhost:3000, needs Stockfish and the built frontend
(cd frontend && npm run build)            # after a change in frontend/
npx jest <part of a file name>            # a few tests
npm test                                  # all; the ones with the real engine take minutes
```

## A change, step by step

1. Read the ADRs it touches. If the change goes against one, the ADR comes first: update it or write a new one.
2. Write a test that fails without the change. Mock the engine, except when the engine itself is the subject.
3. Make the change, and remove what it replaces.
4. Run the tests of the files you touched, then the whole suite. Build the frontend if it changed.
5. Update README or ADR if they no longer say what the code does.
6. In the pull request, say what was not tested.

## GitHub Issue Management Workflow

**IMPORTANT: Automatically create and close GitHub issues for all code changes.**

When making any code changes, follow this workflow:

1. **Create Issues**: After implementing changes and pushing commits, create GitHub issues documenting what was done:
   ```bash
   gh issue create --title "Descriptive title" --body "Detailed description including:
   - What changed
   - Why it changed
   - Files modified
   - Impact
   - Commit reference"
   ```

2. **Close Issues**: Immediately after creating issues for completed work, close them:
   ```bash
   gh issue close <issue-number> --comment "Completed in commit <hash>. Brief summary of implementation."
   ```

3. **Issue Content Guidelines**:
   - Use clear, descriptive titles
   - Include sections: Description, Changes Made, Impact, Files Modified, Commit reference
   - Reference specific commit hashes
   - Explain technical decisions and trade-offs
   - Document any breaking changes or migration steps

4. **When to Create Issues**:
   - Feature implementations
   - Bug fixes
   - Refactoring work
   - Configuration changes
   - Documentation updates
   - Build/tooling improvements

This ensures all code changes are documented in GitHub's issue tracker for future reference and project history.
