import { Component, Input, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ChessApiService, EventCheck, EventRow, ImportJob, PgnFile } from '../../services/chess-api.service';
import { FileDropComponent } from './file-drop.component';
import { ImportProgressComponent, messageOf } from './import-progress.component';

const TYPING_MS = 500;

/** An event that is not on chess-results: the PGN tags fill in the table, and the user corrects it (ADR 011). */
@Component({
  selector: 'app-pgn-event',
  standalone: true,
  imports: [CommonModule, FormsModule, FileDropComponent, ImportProgressComponent],
  template: `
    <section class="panel p-4 sm:p-6 space-y-4">
      <app-file-drop hint="All games of one event, played at the board. The next step shows what the files say." [disabled]="busy" (added)="add($event)"></app-file-drop>
      <details class="text-sm">
        <summary class="cursor-pointer underline underline-offset-2">Paste a PGN instead</summary>
        <div class="mt-3 space-y-3">
          <textarea aria-label="PGN text" [(ngModel)]="pasted" rows="5" spellcheck="false" class="w-full rounded-md border border-input bg-background p-3 text-base font-mono"></textarea>
          <button type="button" (click)="addPasted()" [disabled]="busy || !pasted.trim()" class="button-secondary">Add games</button>
        </div>
      </details>
    </section>

    <p *ngIf="error" role="alert" class="alert-error">{{ error }}</p>

    <section *ngIf="rows.length" class="panel">
      <div class="panel-head flex flex-wrap items-center justify-between gap-3">
        <h2 class="panel-title">Check the event</h2>
        <button type="button" (click)="startAgain()" [disabled]="busy" class="button-secondary">Start again</button>
      </div>
      <div class="p-4 sm:p-6 space-y-5">
        <div class="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <label class="space-y-1"><span class="font-semibold">Name of the event</span>
            <input [(ngModel)]="name" (ngModelChange)="changed()" [disabled]="locked" autocomplete="off" class="field w-full" /></label>
          <label class="space-y-1"><span class="font-semibold">Time control<span *ngIf="report?.timeClass" class="font-normal text-muted-foreground"> ({{ report?.timeClass }})</span></span>
            <input [(ngModel)]="timeControl" (ngModelChange)="changed()" [disabled]="locked" placeholder="90+30" autocomplete="off" class="field w-full" /></label>
        </div>
        <ul *ngIf="report?.errors?.length || report?.warnings?.length" role="alert" class="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm space-y-1">
          <li *ngFor="let problem of report!.errors">{{ problem }}.</li>
          <li *ngFor="let warning of report!.warnings" class="font-semibold">{{ warning }}.</li>
        </ul>

        <ul class="divide-y divide-border">
          <li *ngFor="let r of rows; index as i; trackBy: trackRow" class="py-4 space-y-3">
            <div class="flex items-center justify-between gap-3">
              <p class="font-semibold min-w-0 truncate">{{ r.round }}. {{ r.opponent || 'Opponent unknown' }}<span class="font-normal text-muted-foreground">, {{ r.movesCount }} moves</span></p>
              <span class="badge shrink-0" [ngClass]="toneOf(r)">{{ statusOf(r) }}</span>
            </div>
            <div class="grid grid-cols-2 gap-3 text-sm lg:grid-cols-[4.5rem_10rem_minmax(8rem,1fr)_6rem_6rem_8rem_8.5rem]">
              <label class="space-y-1"><span class="text-muted-foreground">Round</span>
                <input type="number" min="1" max="99" [(ngModel)]="r.round" (ngModelChange)="changed()" [disabled]="locked" class="field w-full" /></label>
              <label class="space-y-1"><span class="text-muted-foreground">Date</span>
                <input type="date" [ngModel]="dashed(r.date)" (ngModelChange)="r.date = $event; changed()" [disabled]="locked" class="field w-full" /></label>
              <label class="space-y-1 col-span-2 lg:col-span-1"><span class="text-muted-foreground">Opponent</span>
                <input [(ngModel)]="r.opponent" (ngModelChange)="changed()" [disabled]="locked" autocomplete="off" class="field w-full" /></label>
              <label class="space-y-1"><span class="text-muted-foreground">Their rating</span>
                <input type="number" min="1" max="3500" [(ngModel)]="r.opponentRating" (ngModelChange)="changed()" [disabled]="locked" class="field w-full" /></label>
              <label class="space-y-1"><span class="text-muted-foreground">Own rating</span>
                <input type="number" min="1" max="3500" [(ngModel)]="r.ownRating" (ngModelChange)="changed()" [disabled]="locked" class="field w-full" /></label>
              <label class="space-y-1"><span class="text-muted-foreground">Own colour</span>
                <select [(ngModel)]="r.color" (ngModelChange)="changed()" [disabled]="locked" [class.border-warning]="!r.color" class="field w-full">
                  <option [ngValue]="null" disabled>Choose</option><option value="white">White</option><option value="black">Black</option>
                </select></label>
              <label class="space-y-1"><span class="text-muted-foreground">Result</span>
                <select [(ngModel)]="r.result" (ngModelChange)="changed()" [disabled]="locked" [class.border-warning]="!r.result" class="field w-full">
                  <option [ngValue]="null" disabled>Choose</option><option value="1-0">White won</option><option value="1/2-1/2">Draw</option><option value="0-1">Black won</option>
                </select></label>
            </div>
            <ul *ngIf="r.errors.length || r.warnings.length || r.askColor" class="list-disc pl-5 text-sm">
              <li *ngIf="r.askColor" class="font-semibold">Played by {{ namesOf(r) }}. Choose the colour of the player</li>
              <li *ngFor="let problem of r.errors" class="font-semibold">{{ problem }}</li>
              <li *ngFor="let warning of r.warnings">{{ warning }}</li>
            </ul>
            <p class="flex flex-wrap gap-4 text-sm">
              <a *ngIf="r.links" [href]="r.links!.lichess" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Lichess</a>
              <button *ngIf="!locked" type="button" (click)="remove(i)" [attr.aria-label]="'Leave out round ' + r.round" class="underline underline-offset-2">Leave out</button>
            </p>
          </li>
        </ul>

        <app-import-progress [(job)]="job" (ended)="ended($event)"></app-import-progress>
        <button *ngIf="job?.status !== 'done'" type="button" (click)="start()" [disabled]="locked || checking || !toImport" class="button-primary">{{ label }}</button>
        <p *ngIf="notReady && !locked" class="text-sm text-muted-foreground">{{ notReady }} {{ notReady === 1 ? 'game is' : 'games are' }} not ready and will be left out.</p>
      </div>
    </section>
  `
})
export class PgnEventComponent implements OnDestroy {
  /** Filled in when the user comes from an event that exists */
  @Input() name: string | null = null;
  timeControl: string | null = null;
  rows: EventRow[] = [];
  report: EventCheck | null = null;
  pasted = '';
  job: ImportJob | null = null;
  checking = false;
  syncing = false;
  private adding = false;
  error = '';
  private request = 0;
  private typing?: ReturnType<typeof setTimeout>;

  constructor(private chessApi: ChessApiService) {}

  ngOnDestroy() { clearTimeout(this.typing); }

  get busy() { return this.checking || this.syncing; }
  /** After an import the table shows what was stored; new files start the next one. */
  get locked() { return this.syncing || this.adding || this.job?.status === 'done'; }
  get toImport() { return this.rows.filter(row => row.ready && !row.unchanged).length; }
  get notReady() { return this.rows.filter(row => !row.ready).length; }
  get label() {
    if (this.syncing) return 'Importing…';
    if (this.rows.every(row => row.unchanged)) return 'Every game is already imported';
    return `Import ${this.toImport} ${this.toImport === 1 ? 'game' : 'games'}`;
  }

  trackRow(index: number) { return index; }
  dashed(date: string | null) { return (date ?? '').replace(/\./g, '-'); }

  add(files: PgnFile[]) {
    // Nothing here is left to import, so new files are another event and must not take over its name
    if (this.job?.status === 'done' || (this.rows.length && this.rows.every(row => row.unchanged || row.elsewhere))) this.startAgain();
    clearTimeout(this.typing);
    return this.check(files);
  }

  startAgain() {
    clearTimeout(this.typing);
    this.request++;
    this.rows = [];
    this.name = this.timeControl = this.report = this.job = null;
    this.checking = this.adding = false;
    this.error = '';
  }

  async addPasted() {
    await this.add([{ name: '', text: this.pasted }]);
    if (!this.error) this.pasted = '';
  }

  remove(index: number) {
    this.rows.splice(index, 1);
    this.check();
  }

  changed() {
    this.checking = true;
    this.request++; // an answer still on its way would undo what was just typed
    clearTimeout(this.typing);
    this.typing = setTimeout(() => this.check(), TYPING_MS);
  }

  private get event() {
    const games = this.rows.map(({ text, round, date, opponent, opponentRating, ownRating, color, result }) =>
      ({ text, round, date, opponent, opponentRating, ownRating, color, result }));
    return { name: this.name, timeControl: this.timeControl, games };
  }

  private async check(files: PgnFile[] = []) {
    const request = ++this.request;
    this.checking = true;
    this.adding = files.length > 0;
    this.error = '';
    this.job = null;
    try {
      const report = await firstValueFrom(this.chessApi.checkEvent({ event: this.event, files }));
      if (request !== this.request) return;
      this.report = report;
      // The answer has no outer spaces; taking them away would disturb somebody who is still typing
      const typed = this.rows;
      this.rows = report.rounds.map((row, i) => (typed[i]?.opponent?.trim() === row.opponent ? { ...row, opponent: typed[i].opponent } : row));
      this.name ??= report.name || null;
      this.timeControl ??= report.timeControl || null;
      if (files.length && !report.rounds.length) this.error = 'No game found in this text.';
    } catch (error) {
      if (request === this.request) this.error = messageOf(error);
    } finally {
      if (request === this.request) this.checking = this.adding = false;
    }
  }

  async start() {
    this.syncing = true;
    this.error = '';
    try {
      this.job = await firstValueFrom(this.chessApi.startEvent({ event: this.event, files: [] }));
    } catch (error) {
      this.ended(messageOf(error));
    }
  }

  ended(problem: string) {
    this.syncing = false;
    this.error = problem;
  }

  namesOf(row: EventRow) {
    const name = (tag: string) => row.text.match(new RegExp(`\\[${tag} "([^"]*)"`))?.[1] || 'unknown';
    return `${name('White')} (White) and ${name('Black')} (Black)`;
  }

  statusOf(row: EventRow): string {
    const game = this.job?.games.find(g => g.round === row.round);
    if (game) return game.action === 'failed' ? `Failed: ${game.problem ?? 'unknown error'}` : game.action.charAt(0).toUpperCase() + game.action.slice(1);
    if (this.job?.status === 'running' && this.job.current === row.round) return 'Analysing…';
    if (row.errors.length) return 'Not ready';
    if (row.askColor) return 'Choose the colour';
    if (row.unchanged) return 'Already imported';
    if (!row.ready) return 'Waiting';
    return row.gameId ? 'Will be updated' : 'Ready';
  }

  toneOf(row: EventRow): string {
    const status = this.statusOf(row);
    if (status.startsWith('Failed') || status === 'Not ready') return 'badge-bad';
    return ['Choose the colour', 'Will be updated', 'Analysing…', 'Waiting'].includes(status) ? 'badge-warn' : 'badge-good';
  }
}
