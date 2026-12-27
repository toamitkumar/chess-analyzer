Follow [AGENTS.md](../AGENTS.md). It has the rules, the map of the code, the commands and the steps of a change.

When reviewing a pull request, check in this order:

1. No real player names, database files, `.env` or coach pages. This repository is public and many players are children.
2. Every query on a player's data is filtered by user id, and runs on SQLite and PostgreSQL.
3. Results count every round; figures from moves say how many games they rest on; classical, rapid and blitz are not added together.
4. The change agrees with the ADRs in `docs/adr`, or changes them in the same pull request.
5. There is a test that would fail without the change.
6. Nothing is left behind that the change replaced.
