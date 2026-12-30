# ChessPulse - Multi-User Chess Analysis Platform

A comprehensive Node.js application that analyzes chess games in PGN format using the Stockfish engine. Features user authentication, multi-user support, and provides detailed performance dashboards with trend visualization.

## Run with Docker (Recommended)

For one person on their own computer. You need only [Docker Desktop](https://docs.docker.com/get-started/get-docker/) (macOS, Windows) or Docker Engine with the Compose plugin (Linux). The image contains Node.js, Stockfish and the built app, for Intel/AMD and Apple Silicon/ARM.

> **There is no login in this setup.** `compose.yaml` sets `AUTH_MODE=mock`: anyone who can reach the app is the same user and sees everything. It is therefore published on `127.0.0.1` only and answers only to `localhost`. Do not change that or put it behind a tunnel. To let others reach the app, see [With login](#with-login).

### Start

1. Make a folder for the app, outside any copy of this repository, and save [`compose.yaml`](compose.yaml) in it ("Download raw file" on GitHub).
2. Open a terminal in that folder:

   ```bash
   mkdir chess-data
   docker compose pull
   docker compose up -d
   ```

3. Open http://localhost:3000. The first start can take up to a minute.

If `pull` says `denied` or `unauthorized`, the image is private: [sign in first](#if-the-image-is-private).

**Linux only:** the app writes as user 1000, the usual first user. If `id -u` shows another number, put your own numbers from `id -u` and `id -g` in a file named `.env` next to `compose.yaml`:

```
CHESS_UID=1001
CHESS_GID=1001
```

### Import a tournament

When the tournament is finished, open the **Upload** page and paste the player's chess-results.com link. The app lists every round with opponent, rating, colour and result.

Then add the moves: choose PGN files (one file can hold several games) or paste one game next to its round. Each game is checked against its round. PGNs are optional: every round counts in the results, and games can be added later.

If an event is not on chess-results, choose **No link** and add all its PGNs. The app reads the round, date, opponent, ratings, colour and result from the files, and you correct them in one table. Such an event counts only the games you add. If you find its link later, import the link: the games move to their rounds and are not counted twice.

With a link, the time control, ratings, dates and results always come from chess-results, not from the PGN. Details are in [ADR 011](docs/adr/011-chess-results-link-and-pgns.md).

### Compare months, and send a page to the coach

**Tournaments** compares tournaments, separately for classical, rapid and blitz. Choose the months at the top. **Insights** compares the months, and shows what the moves say. From there, **All games** lists every round in pages, to be narrowed down by month, opening, colour, result or opponent, and **Work on** opens up to three topics to work on next, with links to the positions behind them.

**Download coach page** saves the same as one file, `index.html`, with every game and links to Lichess and Chess.com. It holds names of children, so share it only behind a login. [docs/coach-page](docs/coach-page/README.md) explains how to publish it from a private GitHub repository to Cloudflare Pages. Details are in [ADR 013](docs/adr/013-monthly-report-and-coach-page.md).

### Everyday commands

Run these in the folder with `compose.yaml`.

| To | Run |
|---|---|
| Stop | `docker compose stop` |
| Start again | `docker compose up -d` |
| Update | `docker compose pull`, then `docker compose up -d` |
| See what it is doing | `docker compose logs -f` |
| See if it is healthy | `docker compose ps` |

The app also comes back by itself when Docker starts, unless you stopped it.

### Your data and backups

Everything is in the `chess-data` folder: the database `chess-analysis.db` and uploaded files. Updating or removing the container does not touch it.

To back up, stop the app, copy the whole folder, and start again. To restore, stop the app and put the copy back.

```bash
docker compose stop
cp -r chess-data chess-data-backup
docker compose up -d
```

Back up before updating: a new version may change the database, and an older version may not read it afterwards.

### Go back to a fixed version

Add the version to the `.env` file next to `compose.yaml`, then run `docker compose pull` and `docker compose up -d`:

```
CHESS_VERSION=v1.2.0
```

Any version tag works, and so does any published commit: `sha-` followed by the full commit SHA. If the newer version changed the database, also restore the backup from before the update. Remove the line to follow the latest version again.

### Port 3000 is already in use

Add `CHESS_PORT=3001` to the `.env` file next to `compose.yaml`, run `docker compose up -d`, and open http://localhost:3001.

### If the image is private

On GitHub, create a personal access token (classic) with only the scope `read:packages`. Copy it, then sign in without typing it into the command:

```bash
# macOS
pbpaste | docker login ghcr.io -u YOUR_GITHUB_NAME --password-stdin

# Windows (PowerShell)
Get-Clipboard | docker login ghcr.io -u YOUR_GITHUB_NAME --password-stdin

# Linux (paste the token and press Enter; it is not shown)
read -rs T; printf %s "$T" | docker login ghcr.io -u YOUR_GITHUB_NAME --password-stdin; unset T
```

### Build the image yourself

In a copy of this repository:

```bash
docker build -t ghcr.io/toamitkumar/chess-analyzer:local .
```

Then set `CHESS_VERSION=local` in the `.env` file next to your `compose.yaml` and run `docker compose up -d` (without `pull`).

### How images are published

[`publish-image.yml`](.github/workflows/publish-image.yml) builds the image on GitHub, starts it, and checks it. Pull requests stop there. Otherwise it goes to `ghcr.io/toamitkumar/chess-analyzer`:

| Event | Tags |
|---|---|
| Push to `main` | `latest`, `sha-<commit>` |
| Version tag, for example `v1.2.0` | `v1.2.0`, `sha-<commit>` |
| Manual run (Actions tab) | `sha-<commit>`, and `latest` if run on `main` |

After the first run, check the package's visibility on GitHub (your profile, Packages, chess-analyzer, Package settings). It is separate from the repository's visibility, and **a public package cannot be made private again**.

### With login

Anything that other people can reach needs Supabase login:

- Leave `AUTH_MODE` unset, and supply `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` when the container runs. Never put them in the image. Without them the app refuses every data request.
- The browser part has its Supabase address fixed when the image is built. For another Supabase project, edit the files in `frontend/src/environments` and build the image again.
- Put HTTPS in front of it.

## Run from Source

### Prerequisites

- **Node.js** 20.x
- **npm** 10.x
- **Stockfish** chess engine (required for game analysis)

#### Installing Stockfish

**macOS (Homebrew):**
```bash
brew install stockfish
```

**Ubuntu/Debian:**
```bash
sudo apt-get install stockfish
```

**Windows:**
Download from [stockfishchess.org](https://stockfishchess.org/download/) and add to `PATH`.

Verify installation:
```bash
stockfish --version
```

### Quick Start

Use the Makefile to set up everything in one step:

```bash
make setup   # Install all dependencies (Stockfish + npm packages)
make dev     # Start backend and frontend dev servers
```

Without a Supabase project, start it with `AUTH_MODE=mock make dev`. Login is then switched off, so use it only on your own computer.

### Installation

```bash
npm install
```

## Usage

### Analyze PGN Files

Analyze a single PGN file:
```bash
node src/models/analyzer.js game.pgn
```

Analyze with custom depth (default is 15):
```bash
node src/models/analyzer.js game.pgn 20
```

### Performance Dashboard

Start the dashboard server:
```bash
npm run dashboard
```

Then open http://localhost:3000 in your browser to view the performance dashboard.

## Features

### User Authentication & Multi-User Support
- Supabase authentication integration
- User-specific game analysis and progress tracking
- Secure user sessions and data isolation

### Core Analysis
- Parses PGN files using chess.js
- Evaluates each position with Stockfish
- Outputs detailed analysis in JSON format
- Configurable analysis depth

### Performance Dashboard
- Performance statistics with White/Black split
- Win rate, accuracy, and blunder tracking
- **NEW**: Rating progression over time
- **NEW**: Average centipawn loss trends
- Interactive line charts with hover tooltips
- Responsive design for mobile and desktop

### API Endpoints
- `GET /api/performance` - Get performance statistics
- `GET /api/trends` - Get rating and centipawn loss trends
- `GET /api/health` - Health check

## Dashboard Features

### Performance Overview
- Win rates split by White/Black pieces
- Accuracy percentages based on engine analysis
- Blunder counts (moves with >100 centipawn loss)

### Trend Visualization
- **Rating Progression Chart**: Interactive line chart showing rating changes over time
- **Centipawn Loss Trend**: Track improvement in move accuracy
- Hover tooltips showing game details
- Time-based filtering capabilities

## Output

The analyzer creates a JSON file with move-by-move analysis including:
- Move number and notation
- Position FEN
- Stockfish evaluation
- Best move suggestion

Example output: `game_analysis.json`

## Testing

Run unit tests:
```bash
npm test unit.test.js
npm test trend-calculator.test.js
```

## Project Structure

See [AGENTS.md](AGENTS.md) for the map of the code, the rules and the commands.
