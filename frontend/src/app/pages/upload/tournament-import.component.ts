import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { expectsMoves, formatDates } from '../tournaments/results-format';
import { ChessApiService, Color, ImportCheck, ImportJob, ImportRound } from '../../services/chess-api.service';

const POLL_MS = 2000;
const TYPING_MS = 500;

@Component({
  selector: 'app-tournament-import',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <form (ngSubmit)="load()" class="panel p-4 sm:p-6 space-y-3">
      <label for="tournamentLink" class="font-semibold">chess-results link of the player</label>
      <div class="flex flex-col sm:flex-row gap-3">
        <input id="tournamentLink" name="link" [(ngModel)]="link" (ngModelChange)="reset()" [disabled]="busy"
          placeholder="https://chess-results.com/tnr1234567.aspx?art=9&snr=20" autocomplete="off" class="field w-full" />
        <button type="submit" [disabled]="busy || !link.trim()" class="shrink-0" [ngClass]="tournament ? 'button-secondary' : 'button-primary'">
          {{ loading ? 'Reading…' : 'Show rounds' }}
        </button>
      </div>
    </form>

    <p *ngIf="error" role="alert" class="alert-error">{{ error }}</p>

    <div *ngIf="loading" role="status" class="panel p-6 space-y-4 animate-pulse">
      <span class="sr-only">Reading the tournament</span>
      <div class="h-6 w-2/3 rounded bg-muted"></div>
      <div *ngFor="let line of [1, 2, 3, 4]" class="h-12 rounded bg-muted/60"></div>
    </div>

    <section *ngIf="!tournament && !loading" class="panel">
      <div class="panel-head"><h2 class="panel-title">How it works</h2></div>
      <ol class="p-4 sm:p-6 space-y-4">
        <li *ngFor="let step of steps; index as i" class="flex items-start gap-4">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground font-bold">{{ i + 1 }}</span>
          <span class="pt-1">{{ step }}</span>
        </li>
      </ol>
    </section>

    <section *ngIf="tournament as t" class="panel">
      <div class="panel-head space-y-1">
        <h2 class="panel-title">{{ t.name }}</h2>
        <p class="text-sm text-muted-foreground">
          {{ playerName(t) }}<ng-container *ngIf="t.player.rating"> ({{ t.player.rating }})</ng-container><ng-container *ngIf="t.player.points !== null">, {{ t.player.points }} points from {{ t.rounds.length }} rounds</ng-container><ng-container *ngIf="t.startDate">, {{ dates(t.startDate, t.endDate) }}</ng-container><ng-container *ngIf="t.timeControl">, {{ t.timeControl }}<ng-container *ngIf="t.timeClass"> {{ t.timeClass }}</ng-container></ng-container>
        </p>
        <p *ngIf="!t.timeControl" class="text-sm text-muted-foreground">chess-results shows no time control, so the one in each PGN is used.</p>
        <p *ngIf="t.notice" role="status" class="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">{{ t.notice }}</p>
      </div>

      <div class="p-4 sm:p-6 space-y-4">
        <label (dragover)="dragOver($event)" (dragleave)="dragging = false" (drop)="drop($event)"
          class="flex flex-col items-center gap-1 rounded-xl border-2 border-dashed p-5 text-center transition-colors focus-within:ring-2 focus-within:ring-ring"
          [ngClass]="[dragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50', busy ? 'opacity-50' : 'cursor-pointer']">
          <span class="font-semibold">Drop PGN files here, or click to choose</span>
          <span class="text-sm text-muted-foreground">Each game goes to the round of its opponent. Rounds without a PGN still count in the results.</span>
          <input type="file" accept=".pgn,.txt" multiple class="sr-only" [disabled]="busy" (change)="addFiles($event)" />
        </label>
        <p *ngIf="t.unplaced.length" role="alert" class="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">No round found for: {{ t.unplaced.join('; ') }}. Paste {{ t.unplaced.length === 1 ? 'it' : 'them' }} next to the right round.</p>

        <ul class="divide-y divide-border">
          <li *ngFor="let r of t.rounds; trackBy: trackRound" class="py-3 space-y-2">
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div class="min-w-0 basis-full md:basis-0 md:flex-1">
                <p class="font-semibold">{{ r.round }}. {{ r.opponent }}<span *ngIf="r.played" class="font-normal text-muted-foreground"> ({{ r.opponentRating ?? 'no rating' }})</span></p>
                <p *ngIf="r.played" class="text-sm text-muted-foreground">
                  {{ r.outcome ? outcomes[r.outcome] : 'No result yet' }}<ng-container *ngIf="r.date">, {{ dates(r.date) }}</ng-container><ng-container *ngIf="r.movesCount">, {{ r.movesCount }} moves</ng-container>
                </p>
              </div>
              <ng-container *ngIf="r.played">
                <select [name]="'color' + r.round" [attr.aria-label]="'Colour played in round ' + r.round" [ngModel]="colorOf(r)" (ngModelChange)="choose(r.round, $event)" [disabled]="syncing"
                  [class.border-warning]="needsColor(r)" class="field">
                  <option value="" disabled>Colour played</option>
                  <option value="white">White</option>
                  <option value="black">Black</option>
                </select>
                <button type="button" (click)="open[r.round] = !open[r.round]" [attr.aria-expanded]="!!open[r.round]" [attr.aria-controls]="'pgn' + r.round"
                  class="h-11 text-sm underline underline-offset-2 md:w-28 text-left">{{ open[r.round] ? 'Hide PGN' : games[r.round] ? 'Show PGN' : r.gameId ? 'Replace PGN' : 'Paste PGN' }}</button>
              </ng-container>
              <span class="md:w-44 md:text-right"><span class="badge" [ngClass]="toneOf(r)">{{ statusOf(r) }}</span></span>
            </div>

            <ul *ngIf="r.errors.length || r.warnings.length" class="list-disc pl-5 text-sm">
              <li *ngFor="let problem of r.errors" class="font-semibold">{{ problem }}</li>
              <li *ngFor="let warning of r.warnings">{{ warning }}</li>
            </ul>
            <textarea *ngIf="r.played && open[r.round]" [id]="'pgn' + r.round" [attr.aria-label]="'PGN of round ' + r.round" [ngModel]="games[r.round]" (ngModelChange)="paste(r.round, $event)" [disabled]="syncing"
              rows="5" spellcheck="false" class="w-full rounded-md border border-input bg-background p-3 text-base font-mono"></textarea>
            <p *ngIf="r.links && !r.errors.length" class="flex flex-wrap gap-4 text-sm">
              <a [href]="r.links!.lichess" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Lichess</a>
              <a [href]="r.links!.chessCom" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Chess.com</a>
            </p>
          </li>
        </ul>

        <div *ngIf="job as j" aria-live="polite" class="space-y-2">
          <div *ngIf="j.status === 'running'" class="h-3 rounded-full bg-muted overflow-hidden">
            <div class="h-full rounded-full bg-success transition-all" [style.width.%]="j.total ? 100 * j.done / j.total : 0"></div>
          </div>
          <p class="text-sm font-semibold">{{ summaryOf(j) }}</p>
          <a *ngIf="j.status === 'done'" routerLink="/tournaments" class="button-primary">Open tournaments</a>
        </div>

        <ng-container *ngIf="job?.status !== 'done'">
          <div *ngIf="nothingNew(t) && !syncing; else importButton" class="flex flex-wrap items-center gap-3">
            <p class="basis-full text-sm font-semibold" role="status">Every game of this tournament is already imported.</p>
            <a routerLink="/tournaments" class="button-primary">Open tournaments</a>
            <button type="button" (click)="start()" [disabled]="busy || !hasResults(t)" class="button-secondary">Update results</button>
          </div>
          <ng-template #importButton>
            <button type="button" (click)="start()" [disabled]="busy || !hasResults(t)" class="button-primary">{{ importLabel(t) }}</button>
          </ng-template>
        </ng-container>
      </div>
    </section>
  `
})
export class TournamentImportComponent implements OnInit, OnDestroy {
  readonly steps = [
    'Paste the link of the player\'s own page on chess-results.com.',
    'Add the PGN files you have. Each game is matched to its round.',
    'Import. Stockfish checks the moves, and the Tournaments page shows the figures.'
  ];
  readonly outcomes = { win: 'Won', draw: 'Draw', loss: 'Lost' };
  readonly dates = formatDates;
  link = '';
  open: Record<number, boolean> = {};
  dragging = false;
  games: Record<number, string> = {};
  colors: Record<number, Color> = {};
  tournament: ImportCheck | null = null;
  job: ImportJob | null = null;
  loading = false;
  checking = false;
  syncing = false;
  error = '';
  private request = 0;
  private typing?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  constructor(private chessApi: ChessApiService, private route: ActivatedRoute) {}

  get busy() { return this.loading || this.checking || this.syncing; }

  /** "Add PGNs" on a tournament comes here with its number. */
  ngOnInit() {
    const id = this.route.snapshot.queryParamMap.get('tournament');
    if (id && /^\d+$/.test(id)) {
      this.link = `https://chess-results.com/tnr${id}.aspx`;
      this.load();
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.typing);
    clearTimeout(this.timer);
  }

  /** Games of one tournament must not stay on screen next to another link. */
  reset() {
    clearTimeout(this.typing);
    this.request++;
    this.tournament = null;
    this.job = null;
    this.games = {};
    this.colors = {};
    this.open = {};
    this.error = '';
  }

  trackRound(_: number, round: ImportRound) { return round.round; }

  async load() {
    this.reset();
    this.loading = true;
    await this.check();
    this.loading = false;
  }

  async addFiles(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    await this.read(files);
  }

  dragOver(event: DragEvent) {
    event.preventDefault();
    this.dragging = !this.busy;
  }

  async drop(event: DragEvent) {
    event.preventDefault(); // or the browser would leave the page to show the file
    this.dragging = false;
    if (!this.busy) await this.read(Array.from(event.dataTransfer?.files ?? []));
  }

  private async read(files: File[]) {
    const texts = await Promise.all(files.map(file => file.text()));
    if (texts.length) await this.check(texts.join('\n\n'));
  }

  paste(round: number, text: string) {
    this.games[round] = text;
    this.checking = true;
    clearTimeout(this.typing);
    this.typing = setTimeout(() => this.check(), TYPING_MS);
  }

  choose(round: number, color: Color) {
    this.colors[round] = color;
    this.check();
  }

  private async check(text = '') {
    const request = ++this.request;
    this.checking = true;
    this.error = '';
    this.job = null;
    try {
      const result = await firstValueFrom(this.chessApi.checkImport({ link: this.link.trim(), games: this.games, colors: this.colors, text }));
      if (request !== this.request) return;
      this.tournament = result;
      for (const round of result.rounds) if (round.text) this.games[round.round] = round.text;
    } catch (error) {
      if (request === this.request) this.error = this.messageOf(error);
    } finally {
      if (request === this.request) this.checking = false;
    }
  }

  async start() {
    this.syncing = true;
    this.error = '';
    try {
      this.job = await firstValueFrom(this.chessApi.startImport({ link: this.link.trim(), games: this.games, colors: this.colors }));
      this.pollLater();
    } catch (error) {
      this.syncing = false;
      this.error = this.messageOf(error);
    }
  }

  private pollLater(failures = 0) {
    if (this.destroyed) return;
    this.timer = setTimeout(async () => {
      try {
        this.job = await firstValueFrom(this.chessApi.getImport(this.job!.id));
        if (this.job.status === 'running') return this.pollLater();
        if (this.job.status === 'failed') this.error = this.job.error || 'The import stopped.';
        this.syncing = false;
      } catch (error: any) {
        // A dropped mobile connection should not look like a failed import.
        if (error?.status !== 404 && failures < 5) return this.pollLater(failures + 1);
        this.syncing = false;
        this.error = this.messageOf(error);
      }
    }, POLL_MS);
  }

  colorOf(round: ImportRound): Color | '' { return this.colors[round.round] ?? (round.askColor ? '' : round.color ?? ''); }

  needsColor(round: ImportRound) { return round.played && !this.colorOf(round); }

  hasResults(tournament: ImportCheck) { return tournament.rounds.some(round => round.outcome); }

  /** chess-results ends some names with a comma */
  playerName(tournament: ImportCheck) { return tournament.player.name.replace(/[,\s]+$/, ''); }

  /** Every game is stored as it is shown here, so an import could only refresh the results. */
  nothingNew(tournament: ImportCheck) {
    const played = tournament.rounds.filter(round => round.played);
    return played.length > 0 && !Object.keys(this.colors).length && played.every(round => round.unchanged || (round.gameId && !round.text));
  }

  importLabel(tournament: ImportCheck): string {
    if (this.syncing) return 'Importing…';
    const count = tournament.rounds.filter(round => round.ready && !round.unchanged).length;
    return count ? `Import results and ${count} ${count === 1 ? 'game' : 'games'}` : 'Import results only';
  }

  toneOf(round: ImportRound): string {
    const status = this.statusOf(round);
    if (status.startsWith('Failed') || status === 'Not ready') return 'badge-bad';
    if (['Choose the colour', 'Will be updated', 'Analysing…'].includes(status)) return 'badge-warn';
    return ['Ready', 'Already imported', 'Imported', 'Updated', 'Unchanged'].includes(status) ? 'badge-good' : '';
  }

  statusOf(round: ImportRound): string {
    const game = this.job?.games.find(g => g.round === round.round);
    if (game) return game.action === 'failed' ? `Failed: ${game.problem ?? 'unknown error'}` : game.action.charAt(0).toUpperCase() + game.action.slice(1);
    if (this.job?.status === 'running' && this.job.current === round.round) return 'Analysing…';
    if (!round.played) return round.outcome ? 'No game, result counts' : 'Not played';
    if (round.errors.length) return 'Not ready';
    if (this.needsColor(round)) return 'Choose the colour';
    if (round.unchanged || (round.gameId && !round.text)) return 'Already imported';
    return round.ready ? (round.gameId ? 'Will be updated' : 'Ready') : expectsMoves(this.tournament?.timeClass) ? 'No PGN yet' : 'Result only';
  }

  summaryOf(job: ImportJob): string {
    if (job.status === 'running') return `${job.done} of ${job.total} games done. The import continues if you leave this page.`;
    const count = (action: string) => job.games.filter(g => g.action === action).length;
    const games = ['imported', 'updated', 'unchanged', 'failed'].filter(count).map(action => `${count(action)} ${action}`);
    return `Results saved.${games.length ? ` Games: ${games.join(', ')}.` : ''}`;
  }

  private messageOf(error: any): string {
    if (typeof error?.error?.error === 'string') return error.error.error;
    return error?.status === 0 ? 'No connection to the server. Try again.' : 'Something went wrong. Try again.';
  }
}
