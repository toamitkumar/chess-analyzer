import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ChessApiService, Color, ImportCheck, ImportJob, ImportRound } from '../../services/chess-api.service';

const POLL_MS = 2000;
const TYPING_MS = 500;

@Component({
  selector: 'app-tournament-import',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <form (ngSubmit)="load()" class="rounded-xl border border-border bg-card text-card-foreground p-4 sm:p-6 space-y-3">
      <label for="tournamentLink" class="text-sm font-semibold">chess-results link of the player</label>
      <div class="flex flex-col sm:flex-row gap-3">
        <input id="tournamentLink" name="link" [(ngModel)]="link" (ngModelChange)="reset()" [disabled]="busy"
          placeholder="https://chess-results.com/tnr1234567.aspx?art=9&snr=20" autocomplete="off"
          class="w-full h-11 rounded-md border border-input bg-background px-3 text-base" />
        <button type="submit" [disabled]="busy || !link.trim()"
          class="h-11 px-6 shrink-0 rounded-md border border-primary text-primary font-semibold disabled:opacity-50">
          {{ loading ? 'Reading…' : 'Show rounds' }}
        </button>
      </div>
    </form>

    <p *ngIf="error" role="alert" class="rounded-md border border-destructive p-4 text-sm text-foreground">{{ error }}</p>

    <section *ngIf="tournament as t" class="rounded-xl border border-border bg-card text-card-foreground p-4 sm:p-6 space-y-4">
      <div class="space-y-1">
        <h2 class="text-xl font-bold">{{ t.name }}</h2>
        <p class="text-sm text-muted-foreground">
          {{ t.player.name }}<ng-container *ngIf="t.player.rating"> ({{ t.player.rating }})</ng-container><ng-container *ngIf="t.player.points !== null">, {{ t.player.points }} points from {{ t.rounds.length }} rounds</ng-container><ng-container *ngIf="t.startDate">, {{ t.startDate }}</ng-container>
        </p>
        <p class="text-sm text-muted-foreground">
          <ng-container *ngIf="t.timeControl; else noTime">{{ t.timeControl }}<ng-container *ngIf="t.timeClass">, {{ t.timeClass }}</ng-container></ng-container>
          <ng-template #noTime>chess-results shows no time control, so the one in each PGN is used.</ng-template>
        </p>
        <p *ngIf="t.notice" role="status" class="rounded-md border border-border bg-muted p-3 text-sm">{{ t.notice }}</p>
      </div>

      <div class="space-y-2">
        <label class="inline-flex items-center h-11 px-6 rounded-md border border-primary text-primary font-semibold cursor-pointer focus-within:ring-2 focus-within:ring-ring"
          [class.opacity-50]="busy">
          Add PGN files
          <input type="file" accept=".pgn,.txt" multiple class="sr-only" [disabled]="busy" (change)="addFiles($event)" />
        </label>
        <p class="text-sm text-muted-foreground">Each game goes to the round of its opponent. You can also paste one game next to its round. Rounds without a PGN still count in the results.</p>
        <p *ngIf="t.unplaced.length" role="alert" class="text-sm">No round found for: {{ t.unplaced.join('; ') }}. Paste {{ t.unplaced.length === 1 ? 'it' : 'them' }} next to the right round.</p>
      </div>

      <ul class="divide-y divide-border">
        <li *ngFor="let r of t.rounds; trackBy: trackRound" class="py-4 space-y-2">
          <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p class="font-semibold">{{ r.round }}. {{ r.opponent }}<span *ngIf="r.played" class="font-normal text-muted-foreground"> ({{ r.opponentRating ?? 'no rating' }})</span></p>
            <p class="text-sm" [class.font-semibold]="needsAttention(r)">{{ statusOf(r) }}</p>
          </div>
          <p *ngIf="r.played" class="text-sm text-muted-foreground">
            {{ r.outcome ?? 'no result yet' }}<ng-container *ngIf="r.date">, {{ r.date }}</ng-container><ng-container *ngIf="r.movesCount">, {{ r.movesCount }} moves</ng-container>
          </p>

          <ul *ngIf="r.errors.length || r.warnings.length" class="list-disc pl-5 text-sm">
            <li *ngFor="let problem of r.errors" class="font-semibold">{{ problem }}</li>
            <li *ngFor="let warning of r.warnings">{{ warning }}</li>
          </ul>
          <label *ngIf="r.played" class="flex items-center gap-3 text-sm">
            <span [class.font-semibold]="needsColor(r)">His colour</span>
            <select [name]="'color' + r.round" [ngModel]="colorOf(r)" (ngModelChange)="choose(r.round, $event)" [disabled]="syncing"
              [class.border-foreground]="needsColor(r)" class="h-11 rounded-md border border-input bg-background px-3 text-base">
              <option value="" disabled>Choose</option>
              <option value="white">White</option>
              <option value="black">Black</option>
            </select>
          </label>

          <details *ngIf="r.played" class="text-sm">
            <summary class="cursor-pointer py-1 underline underline-offset-2">{{ games[r.round] ? 'Show or change the PGN' : 'Paste the PGN' }}</summary>
            <textarea [attr.aria-label]="'PGN of round ' + r.round" [ngModel]="games[r.round]" (ngModelChange)="paste(r.round, $event)" [disabled]="syncing"
              rows="5" spellcheck="false" class="mt-2 w-full rounded-md border border-input bg-background p-3 text-base font-mono"></textarea>
          </details>
          <p *ngIf="r.links && !r.errors.length" class="flex flex-wrap gap-4 text-sm">
            <a [href]="r.links!.lichess" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Lichess</a>
            <a [href]="r.links!.chessCom" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Chess.com</a>
          </p>
        </li>
      </ul>

      <div *ngIf="job as j" aria-live="polite" class="space-y-2">
        <div *ngIf="j.status === 'running'" class="h-2 rounded-full bg-muted overflow-hidden">
          <div class="h-full bg-primary" [style.width.%]="j.total ? 100 * j.done / j.total : 0"></div>
        </div>
        <p class="text-sm font-semibold">{{ summaryOf(j) }}</p>
        <a *ngIf="j.status === 'done'" routerLink="/tournaments" class="text-sm underline underline-offset-2">Open tournaments</a>
      </div>

      <button *ngIf="job?.status !== 'done'" type="button" (click)="start()" [disabled]="busy || !hasResults(t)"
        class="h-11 px-6 rounded-md bg-primary text-primary-foreground font-semibold disabled:opacity-50">
        {{ syncing ? 'Importing…' : t.ready ? 'Import results and ' + t.ready + (t.ready === 1 ? ' game' : ' games') : 'Import results only' }}
      </button>
    </section>
  `
})
export class TournamentImportComponent implements OnInit, OnDestroy {
  link = '';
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
    const texts = await Promise.all(Array.from(input.files ?? []).map(file => file.text()));
    input.value = '';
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

  needsAttention(round: ImportRound) { return Boolean(this.needsColor(round) || round.errors.length); }

  statusOf(round: ImportRound): string {
    const game = this.job?.games.find(g => g.round === round.round);
    if (game) return game.action === 'failed' ? `Failed: ${game.problem ?? 'unknown error'}` : game.action.charAt(0).toUpperCase() + game.action.slice(1);
    if (this.job?.status === 'running' && this.job.current === round.round) return 'Analysing…';
    if (!round.played) return round.outcome ? 'No game, result counts' : 'Not played';
    if (round.errors.length) return 'Not ready';
    if (this.needsColor(round)) return 'Choose the colour';
    if (round.unchanged || (round.gameId && !round.text)) return 'Already imported';
    return round.ready ? (round.gameId ? 'Will be updated' : 'Ready') : 'No PGN yet';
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
