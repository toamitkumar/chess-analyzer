import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { LayoutComponent } from '../../components/layout/layout.component';
import { ChessApiService, ClassReport, Period, ResultRecord, TournamentReport } from '../../services/chess-api.service';
import { GamesListComponent } from './games-list.component';
import { StatCardComponent } from '../../components/stat-card.component';
import { Target, TrendingUp, TriangleAlert, Trophy } from 'lucide-angular';
import { changeTone, formatChange, formatDates, formatMonth, formatScore } from './results-format';

@Component({
  selector: 'app-tournaments',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LayoutComponent, GamesListComponent, StatCardComponent],
  template: `
    <app-layout>
      <div class="space-y-8 pb-8">
        <div>
          <h1 class="page-title">Tournaments</h1>
          <p class="text-sm sm:text-base text-muted-foreground">Every round counts here, also rounds without a PGN.</p>
        </div>

        <div *ngIf="loading" role="status" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <span class="sr-only">Loading tournaments</span>
          <div *ngFor="let card of [1, 2, 3, 4]" class="panel h-32 p-6 animate-pulse"><div class="mb-4 h-4 w-1/2 rounded bg-muted"></div><div class="h-8 w-3/4 rounded bg-muted"></div></div>
        </div>
        <p *ngIf="error" role="alert" class="alert-error">{{ error }}</p>

        <section *ngIf="data && !data.months.length" class="panel p-6 space-y-3">
          <p class="font-semibold">No tournaments yet</p>
          <a routerLink="/upload" class="button-primary">Import one with its chess-results link</a>
        </section>

        <section *ngIf="data?.months?.length" class="panel p-4 sm:p-6 space-y-4">
          <div class="flex flex-wrap items-end gap-x-6 gap-y-4">
            <label class="text-sm"><span class="block text-muted-foreground mb-1">From</span>
              <select [(ngModel)]="from" (ngModelChange)="load()" class="field">
                <option value="">First month</option>
                <option *ngFor="let month of data!.months" [value]="month">{{ monthName(month) }}</option>
              </select></label>
            <label class="text-sm"><span class="block text-muted-foreground mb-1">To</span>
              <select [(ngModel)]="to" (ngModelChange)="load()" class="field">
                <option value="">Latest month</option>
                <option *ngFor="let month of data!.months" [value]="month">{{ monthName(month) }}</option>
              </select></label>
          </div>
          <div *ngIf="data!.classes.length" class="flex flex-wrap items-center gap-x-6 gap-y-3">
            <button type="button" (click)="downloadCoachPage()" [disabled]="saving"
              class="button-primary">{{ saving ? 'Making the page…' : 'Download coach page' }}</button>
            <label class="flex h-11 items-center gap-2 text-sm"><input type="checkbox" [(ngModel)]="hideOpponents"> Leave out opponents' names</label>
          </div>
          <p class="text-sm text-muted-foreground">The coach page is one file with everything below, every game, and links to Lichess and Chess.com. It contains names of children: share it only behind a login.</p>
          <p *ngIf="saveError" role="alert" class="text-sm text-destructive">{{ saveError }}</p>
        </section>

        <p *ngIf="data?.months?.length && !data!.classes.length" class="text-sm">No tournament in this period. Choose other months.</p>

        <ng-container *ngIf="data?.classes?.length">
          <div *ngIf="data!.classes.length > 1" role="group" aria-label="Time control" class="flex flex-wrap gap-2 border-b-2 border-border">
            <button *ngFor="let group of data!.classes" type="button" (click)="timeClass = group.timeClass" [attr.aria-pressed]="group === current"
              class="-mb-0.5 min-h-11 rounded-t-lg border-b-4 px-4 py-2 font-bold transition-colors"
              [ngClass]="group === current ? 'border-accent bg-accent/10 text-foreground' : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'">
              {{ titleOf(group.timeClass) }} <span class="font-normal">({{ group.tournaments.length }})</span></button>
          </div>

          <section *ngIf="current as group" class="space-y-6">
            <h2 class="sr-only">{{ titleOf(group.timeClass) }}</h2>
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <app-stat-card title="Score" [value]="score(group.results.total)" [icon]="Trophy" [subtitle]="recordOf(group.results.total)"></app-stat-card>
              <app-stat-card title="Rating" [value]="group.months[0]?.rating ?? '–'" [icon]="TrendingUp" variant="success" [subtitle]="change(changeIn(group)) + ' over these tournaments'"></app-stat-card>
              <ng-container *ngIf="group.moves.games; else byColour">
                <app-stat-card title="Accuracy" [value]="group.moves.accuracy === null ? '–' : group.moves.accuracy + '%'" [icon]="Target" [subtitle]="gamesWithMoves(group)"></app-stat-card>
                <app-stat-card title="Blunders per game" [value]="group.moves.blundersPerGame ?? '–'" [icon]="TriangleAlert" variant="warning" [subtitle]="gamesWithMoves(group)"></app-stat-card>
              </ng-container>
              <ng-template #byColour>
                <app-stat-card title="Score as White" [value]="score(group.results.white)" [icon]="Target" [subtitle]="recordOf(group.results.white)"></app-stat-card>
                <app-stat-card title="Score as Black" [value]="score(group.results.black)" [icon]="Target" [subtitle]="recordOf(group.results.black)"></app-stat-card>
              </ng-template>
            </div>

            <div *ngIf="group.findings.length" class="panel border-accent/30">
              <div class="panel-head"><h3 class="panel-title">What stands out</h3></div>
              <ul class="space-y-3 p-4 sm:p-6">
                <li *ngFor="let finding of group.findings" class="flex items-start gap-3"><span class="mt-2 h-2 w-2 shrink-0 rounded-full bg-accent"></span><span>{{ finding }}</span></li>
              </ul>
            </div>

            <ng-container *ngIf="group.nextSteps.length">
              <h3 class="panel-title">What to work on next</h3>
              <ol class="grid gap-3 lg:grid-cols-3">
                <li *ngFor="let step of group.nextSteps" class="panel p-4 text-sm space-y-2">
                  <p class="font-semibold text-base">{{ step.title }}</p>
                  <p class="text-muted-foreground">{{ step.why }}</p>
                  <ul class="space-y-1">
                    <li *ngFor="let item of step.items"><a [href]="item.link" target="_blank" rel="noopener" class="underline underline-offset-2">{{ item.date ? dates(item.date, null) + ', ' : '' }}round {{ item.round }}</a>: {{ item.text }}</li>
                  </ul>
                </li>
              </ol>
            </ng-container>

            <ng-container *ngIf="group.months.length">
            <h3 class="panel-title">Month by month</h3>
            <div *ngIf="group.charts.length" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <figure *ngFor="let chart of group.charts" class="panel p-4">
                <figcaption class="text-sm font-medium">{{ chart.title }}</figcaption>
                <div [innerHTML]="drawing(chart.svg)" style="--chart-surface: hsl(var(--card))"></div>
              </figure>
            </div>
            <div class="panel overflow-x-auto" tabindex="0" role="region" [attr.aria-label]="titleOf(group.timeClass) + ', month by month'">
              <table class="w-full text-sm tabular-nums">
                <thead>
                  <tr class="border-b border-border text-muted-foreground">
                    <th scope="col" class="px-4 py-3 text-left font-medium">Month</th>
                    <th *ngFor="let name of group.moves.games ? monthColumns : monthColumns.slice(0, 4)" scope="col" class="px-3 py-3 text-right font-medium">{{ name }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  <tr *ngFor="let m of group.months">
                    <th scope="row" class="px-4 py-3 text-left font-medium whitespace-nowrap">{{ monthName(m.month) }}</th>
                    <td class="px-3 py-3 text-right whitespace-nowrap font-semibold">{{ score(m.results.total) }}</td>
                    <td class="px-3 py-3 text-right whitespace-nowrap">{{ m.results.rated.games ? m.results.rated.expected + ' / ' + m.results.rated.games : '–' }}</td>
                    <td class="px-3 py-3 text-right">{{ m.rating ?? '–' }}</td>
                    <td class="px-3 py-3 text-right whitespace-nowrap" [ngClass]="tone(m.ratingChange)">{{ change(m.ratingChange) }}</td>
                    <ng-container *ngIf="group.moves.games">
                      <td class="px-3 py-3 text-right">{{ m.moves.accuracy === null ? '–' : m.moves.accuracy + '%' }}</td>
                      <td class="px-3 py-3 text-right">{{ m.moves.blundersPerGame ?? '–' }}</td>
                      <td class="px-4 py-3 text-right whitespace-nowrap">{{ m.moves.games }} of {{ m.results.played }}</td>
                    </ng-container>
                  </tr>
                </tbody>
              </table>
            </div>
            </ng-container>

            <ng-container *ngIf="group.moves.games">
              <h3 class="panel-title">By phase of the game</h3>
              <dl class="grid sm:grid-cols-3 gap-3 text-sm">
                <div *ngFor="let p of group.phases" class="panel p-4">
                  <dt class="text-muted-foreground">{{ phaseNames[p.phase] }}</dt>
                  <dd class="text-xl font-bold">{{ p.accuracy === null ? '–' : p.accuracy + '%' }}</dd>
                  <dd class="text-muted-foreground">{{ p.blunders }} {{ p.blunders === 1 ? 'blunder' : 'blunders' }} in {{ p.games }} {{ p.games === 1 ? 'game' : 'games' }}</dd>
                </div>
              </dl>
            </ng-container>

            <h3 class="panel-title">Tournaments</h3>

            <div class="panel hidden md:block overflow-x-auto">
              <table class="w-full text-sm tabular-nums">
                <thead>
                  <tr class="border-b border-border text-muted-foreground">
                    <th scope="col" class="px-4 py-3 text-left font-medium">Tournament</th>
                    <th *ngFor="let column of columns" scope="col" class="px-3 py-3 text-right font-medium">{{ column.label }}</th>
                    <th scope="col" class="px-3 py-3 text-right font-medium">Rating change</th>
                    <th *ngIf="group.moves.games" scope="col" class="px-4 py-3 text-right font-medium">With PGN</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let t of group.tournaments" class="border-b border-border transition-colors hover:bg-muted/50">
                    <th scope="row" class="px-4 py-3 text-left font-normal max-w-xs">
                      <a [routerLink]="['/tournaments', t.id]" class="font-medium underline underline-offset-2">{{ t.name }}</a>
                      <span class="block text-muted-foreground">{{ dates(t.startDate, t.endDate) }}</span>
                    </th>
                    <td *ngFor="let column of columns" class="px-3 py-3 text-right whitespace-nowrap" [class.font-semibold]="column.key === 'total'">{{ score(t.results[column.key]) }}</td>
                    <td class="px-3 py-3 text-right whitespace-nowrap" [ngClass]="tone(t.player?.ratingChange)">{{ change(t.player?.ratingChange) }}</td>
                    <td *ngIf="group.moves.games" class="px-4 py-3 text-right whitespace-nowrap">{{ t.results.withPgn }} of {{ t.results.played }}</td>
                  </tr>
                </tbody>
                <tfoot *ngIf="group.tournaments.length > 1">
                  <tr class="font-semibold">
                    <th scope="row" class="px-4 py-3 text-left">Together</th>
                    <td *ngFor="let column of columns" class="px-3 py-3 text-right whitespace-nowrap">{{ score(group.results[column.key]) }}</td>
                    <td class="px-3 py-3 text-right whitespace-nowrap" [ngClass]="tone(changeIn(group))">{{ change(changeIn(group)) }}</td>
                    <td *ngIf="group.moves.games" class="px-4 py-3 text-right whitespace-nowrap">{{ group.results.withPgn }} of {{ group.results.played }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <ul class="md:hidden space-y-3">
              <li *ngFor="let t of group.tournaments" class="panel p-4 space-y-3">
                <div>
                  <a [routerLink]="['/tournaments', t.id]" class="font-medium underline underline-offset-2">{{ t.name }}</a>
                  <p class="text-sm text-muted-foreground">{{ dates(t.startDate, t.endDate) }}</p>
                </div>
                <ng-container *ngTemplateOutlet="facts; context: { results: t.results, ratingChange: t.player?.ratingChange, withMoves: group.moves.games }"></ng-container>
              </li>
              <li *ngIf="group.tournaments.length > 1" class="panel border-foreground p-4 space-y-3">
                <p class="font-semibold">Together</p>
                <ng-container *ngTemplateOutlet="facts; context: { results: group.results, ratingChange: changeIn(group), withMoves: group.moves.games }"></ng-container>
              </li>
            </ul>

            <app-games-list class="block" [tournaments]="group.tournaments"></app-games-list>
          </section>
          <p class="text-sm text-muted-foreground">Predicted is the score the two ratings lead one to expect. A tournament counts in the month it started. With fewer than 5 games, a difference says little; the charts show such months as hollow points. Higher rated and lower rated compare the opponent with his rating at that tournament. Unrated opponents, byes and forfeits are only in the score.</p>
        </ng-container>

        <ng-template #facts let-results="results" let-ratingChange="ratingChange" let-withMoves="withMoves">
          <dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-sm tabular-nums">
            <div *ngFor="let column of columns" class="flex justify-between gap-2"><dt class="text-muted-foreground">{{ column.label }}</dt><dd class="font-medium whitespace-nowrap">{{ score(results[column.key]) }}</dd></div>
            <div class="flex justify-between gap-2"><dt class="text-muted-foreground">Rating</dt><dd class="font-medium whitespace-nowrap" [ngClass]="tone(ratingChange)">{{ change(ratingChange) }}</dd></div>
            <div *ngIf="withMoves" class="flex justify-between gap-2"><dt class="text-muted-foreground">With PGN</dt><dd class="font-medium whitespace-nowrap">{{ results.withPgn }} of {{ results.played }}</dd></div>
          </dl>
        </ng-template>
      </div>
    </app-layout>
  `
})
export class TournamentsComponent implements OnInit {
  readonly columns: Array<{ key: 'total' | 'higher' | 'lower' | 'white' | 'black'; label: string }> = [
    { key: 'total', label: 'Score' },
    { key: 'higher', label: 'Higher rated' },
    { key: 'lower', label: 'Lower rated' },
    { key: 'white', label: 'White' },
    { key: 'black', label: 'Black' }
  ];
  readonly monthColumns = ['Score', 'Predicted', 'Rating', 'Rating change', 'Accuracy', 'Blunders per game', 'With PGN'];
  readonly phaseNames: Record<string, string> = { opening: 'Opening, moves 1–10', middlegame: 'Middlegame, moves 11–30', endgame: 'From move 31' };
  readonly score = formatScore;
  readonly change = formatChange;
  readonly tone = changeTone;
  readonly Trophy = Trophy;
  readonly TrendingUp = TrendingUp;
  readonly Target = Target;
  readonly TriangleAlert = TriangleAlert;
  readonly dates = formatDates;
  readonly monthName = formatMonth;
  data: TournamentReport | null = null;
  timeClass: string | null | undefined; // undefined until one is chosen
  loading = true;
  error = '';
  from = '';
  to = '';
  hideOpponents = false;
  saving = false;
  saveError = '';

  private readonly drawings = new Map<string, SafeHtml>();

  constructor(private chessApi: ChessApiService, private sanitizer: DomSanitizer) {}

  /** Our own server draws these from numbers alone (trend-chart.js); Angular would remove any SVG otherwise. */
  drawing(svg: string): SafeHtml {
    if (!this.drawings.has(svg)) this.drawings.set(svg, this.sanitizer.bypassSecurityTrustHtml(svg));
    return this.drawings.get(svg)!;
  }

  ngOnInit() {
    return this.load();
  }

  async load() {
    this.error = '';
    const period = this.period();
    try {
      const data = await firstValueFrom(this.chessApi.getTournamentReport(period));
      // An answer for a period that has been changed since is of no use
      if (JSON.stringify(period) === JSON.stringify(this.period())) this.data = data;
    } catch {
      this.error = 'The tournaments could not be loaded. Reload the page to try again.';
    }
    this.loading = false;
  }

  async downloadCoachPage() {
    this.saving = true;
    this.saveError = '';
    try {
      const url = URL.createObjectURL(await firstValueFrom(this.chessApi.getCoachPage(this.period(), this.hideOpponents)));
      const link = Object.assign(document.createElement('a'), { href: url, download: 'index.html' });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      this.saveError = 'The coach page could not be made. Try again.';
    }
    this.saving = false;
  }

  private period(): Period {
    const month = (value: string) => value.replace('.', '-');
    return { ...(this.from && { from: month(this.from) }), ...(this.to && { to: month(this.to) }) };
  }

  /** Only when every tournament has one; a partial sum would mislead. */
  changeIn(group: ClassReport): number | null {
    const changes = group.tournaments.map(t => t.player?.ratingChange);
    return changes.some(change => change === null || change === undefined) ? null : Math.round(changes.reduce((sum: number, change) => sum + change!, 0) * 10) / 10;
  }

  /** The chosen time class; the one with most rounds when none is chosen or the period has none of it. */
  get current(): ClassReport | null {
    return this.data?.classes.find(group => group.timeClass === this.timeClass) ?? this.data?.classes[0] ?? null;
  }

  recordOf({ wins, draws, losses }: ResultRecord) { return `${wins} won, ${draws} drawn, ${losses} lost`; }

  gamesWithMoves({ moves, results }: ClassReport) { return `From ${moves.games} of ${results.played} games`; }

  titleOf(timeClass: string | null): string {
    return timeClass ? timeClass.charAt(0).toUpperCase() + timeClass.slice(1) : 'Time control unknown';
  }
}
