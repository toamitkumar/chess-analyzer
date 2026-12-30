import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { LayoutComponent } from '../../components/layout/layout.component';
import { ChessApiService, ClassReport, ResultRecord, TournamentReport } from '../../services/chess-api.service';
import { PagerComponent, pagesFor, pageWithin } from '../../components/pager.component';
import { TimeClassTabsComponent } from '../../components/time-class-tabs.component';
import { StatCardComponent } from '../../components/stat-card.component';
import { Target, TrendingUp, TriangleAlert, Trophy } from 'lucide-angular';
import { changeTone, formatChange, formatDates, formatMonth, formatScore, periodOf, titleOfClass } from './results-format';

const PAGE_SIZE = 5;

@Component({
  selector: 'app-tournaments',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LayoutComponent, PagerComponent, StatCardComponent, TimeClassTabsComponent],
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

        <section *ngIf="data?.months?.length" class="flex flex-wrap items-end gap-x-6 gap-y-4">
            <label class="text-sm"><span class="block text-muted-foreground mb-1">From</span>
              <select [(ngModel)]="from" (ngModelChange)="choosePeriod()" class="field">
                <option value="">First month</option>
                <option *ngFor="let month of data!.months" [value]="month">{{ monthName(month) }}</option>
              </select></label>
            <label class="text-sm"><span class="block text-muted-foreground mb-1">To</span>
              <select [(ngModel)]="to" (ngModelChange)="choosePeriod()" class="field">
                <option value="">Latest month</option>
                <option *ngFor="let month of data!.months" [value]="month">{{ monthName(month) }}</option>
              </select></label>
        </section>

        <p *ngIf="data?.months?.length && !data!.classes.length" class="text-sm">No tournament in this period. Choose other months.</p>

        <ng-container *ngIf="data?.classes?.length">
          <app-time-class-tabs class="block" [classes]="data!.classes" [current]="current" [count]="tournamentCount" (chosen)="choose($event)"></app-time-class-tabs>

          <section *ngIf="current as group" class="space-y-6">
            <h2 class="sr-only">{{ titleOf(group.timeClass) }}</h2>
            <div class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              <app-stat-card [compact]="true" title="Score" [value]="score(group.results.total)" [icon]="Trophy" [subtitle]="recordOf(group.results.total)"></app-stat-card>
              <app-stat-card [compact]="true" title="Rating" [value]="group.months[0]?.rating ?? '–'" [icon]="TrendingUp" variant="success" [subtitle]="change(changeIn(group)) + ' over these tournaments'"></app-stat-card>
              <ng-container *ngIf="group.moves.games; else byColour">
                <app-stat-card [compact]="true" title="Accuracy" [value]="group.moves.accuracy === null ? '–' : group.moves.accuracy + '%'" [icon]="Target" [subtitle]="gamesWithMoves(group)"></app-stat-card>
                <app-stat-card [compact]="true" title="Blunders per game" [value]="group.moves.blundersPerGame ?? '–'" [icon]="TriangleAlert" variant="warning" [subtitle]="gamesWithMoves(group)"></app-stat-card>
              </ng-container>
              <ng-template #byColour>
                <app-stat-card [compact]="true" title="Score as White" [value]="score(group.results.white)" [icon]="Target" [subtitle]="recordOf(group.results.white)"></app-stat-card>
                <app-stat-card [compact]="true" title="Score as Black" [value]="score(group.results.black)" [icon]="Target" [subtitle]="recordOf(group.results.black)"></app-stat-card>
              </ng-template>
            </div>

            <ng-template #allGames>
              <a routerLink="/games" [queryParams]="{ time: group.timeClass, from: from || null, to: to || null }"
                class="panel flex items-center justify-between gap-4 p-4 sm:px-6 transition-colors hover:border-accent">
                <span><span class="font-bold">All games:</span> find them by opening, colour, result or opponent</span><span aria-hidden="true" class="text-xl">→</span></a>
            </ng-template>
            <div class="md:hidden"><ng-container *ngTemplateOutlet="allGames"></ng-container></div>

            <div *ngIf="group.findings.length" class="panel border-accent/30">
              <div class="panel-head"><h3 class="panel-title">What stands out</h3></div>
              <ul class="space-y-3 p-4 sm:p-6">
                <li *ngFor="let finding of group.findings" class="flex items-start gap-3"><span class="mt-2 h-2 w-2 shrink-0 rounded-full bg-accent"></span><span>{{ finding }}</span></li>
              </ul>
            </div>

            <a *ngIf="group.nextSteps.length" routerLink="/blunders/work-on" [queryParams]="{ time: group.timeClass }"
              class="panel flex items-center justify-between gap-4 p-4 sm:px-6 transition-colors hover:border-accent">
              <span><span class="font-bold">Work on:</span> {{ topicsOf(group) }}</span><span aria-hidden="true" class="text-xl">→</span></a>

            <h3 #listTop class="panel-title scroll-mt-20">Tournaments</h3>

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
                  <tr *ngFor="let t of pageOf(group)" class="border-b border-border transition-colors hover:bg-muted/50">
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
                    <th scope="row" class="px-4 py-3 text-left">{{ togetherOf(group) }}</th>
                    <td *ngFor="let column of columns" class="px-3 py-3 text-right whitespace-nowrap">{{ score(group.results[column.key]) }}</td>
                    <td class="px-3 py-3 text-right whitespace-nowrap" [ngClass]="tone(changeIn(group))">{{ change(changeIn(group)) }}</td>
                    <td *ngIf="group.moves.games" class="px-4 py-3 text-right whitespace-nowrap">{{ group.results.withPgn }} of {{ group.results.played }}</td>
                  </tr>
                </tfoot>
              </table>
              <app-pager label="Pages of tournaments" [page]="page" [pages]="pagesOf(group)" (chosen)="goTo($event, listTop)"></app-pager>
            </div>

            <ul class="md:hidden space-y-3">
              <li *ngFor="let t of pageOf(group)" class="panel p-4 space-y-3">
                <div>
                  <a [routerLink]="['/tournaments', t.id]" class="font-medium underline underline-offset-2">{{ t.name }}</a>
                  <p class="text-sm text-muted-foreground">{{ dates(t.startDate, t.endDate) }}</p>
                </div>
                <ng-container *ngTemplateOutlet="facts; context: { results: t.results, ratingChange: t.player?.ratingChange, withMoves: group.moves.games }"></ng-container>
              </li>
              <li *ngIf="group.tournaments.length > 1" class="panel border-foreground p-4 space-y-3">
                <p class="font-semibold">{{ togetherOf(group) }}</p>
                <ng-container *ngTemplateOutlet="facts; context: { results: group.results, ratingChange: changeIn(group), withMoves: group.moves.games }"></ng-container>
              </li>
              <li *ngIf="pagesOf(group) > 1" class="panel"><app-pager label="Pages of tournaments" [page]="page" [pages]="pagesOf(group)" (chosen)="goTo($event, listTop)"></app-pager></li>
            </ul>

            <div class="hidden md:block"><ng-container *ngTemplateOutlet="allGames"></ng-container></div>

            <details *ngIf="group.months.length" class="panel fold">
              <summary>Month by month</summary>
            <div *ngIf="group.charts.length" class="grid gap-x-3 gap-y-6 px-4 pb-4 sm:grid-cols-2 sm:px-6 xl:grid-cols-4">
              <figure *ngFor="let chart of group.charts" class="min-w-0">
                <figcaption class="text-sm font-medium">{{ chart.title }}</figcaption>
                <div [innerHTML]="drawing(chart.svg)" style="--chart-surface: hsl(var(--card))"></div>
              </figure>
            </div>
            <div class="overflow-x-auto border-t border-border" tabindex="0" role="region" [attr.aria-label]="titleOf(group.timeClass) + ', month by month'">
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
            </details>
          </section>
          <p class="text-sm text-muted-foreground">Predicted is the score the two ratings lead one to expect. A tournament counts in the month it started. With fewer than 5 games, a difference says little; the charts show such months as hollow points. Higher rated and lower rated compare the opponent with his rating at that tournament. Unrated opponents, byes and forfeits are only in the score.</p>

          <section class="space-y-2 border-t border-border pt-6">
            <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
              <button type="button" (click)="downloadCoachPage()" [disabled]="saving" class="button-secondary">{{ saving ? 'Making the page…' : 'Download coach page' }}</button>
              <label class="flex h-11 items-center gap-2 text-sm"><input type="checkbox" [(ngModel)]="hideOpponents"> Leave out opponents' names</label>
            </div>
            <p class="text-sm text-muted-foreground">One file with everything above, all time controls and every game. It contains names of children: share it only behind a login.</p>
            <p *ngIf="saveError" role="alert" class="text-sm text-destructive">{{ saveError }}</p>
          </section>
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
  readonly score = formatScore;
  readonly change = formatChange;
  readonly tone = changeTone;
  readonly titleOf = titleOfClass;
  readonly tournamentCount = (group: ClassReport) => group.tournaments.length;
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
  page = 1;
  from = '';
  to = '';
  hideOpponents = false;
  saving = false;
  saveError = '';

  private readonly drawings = new Map<string, SafeHtml>();

  constructor(private chessApi: ChessApiService, private sanitizer: DomSanitizer, private route: ActivatedRoute, private router: Router) {}

  /** Our own server draws these from numbers alone (trend-chart.js); Angular would remove any SVG otherwise. */
  drawing(svg: string): SafeHtml {
    if (!this.drawings.has(svg)) this.drawings.set(svg, this.sanitizer.bypassSecurityTrustHtml(svg));
    return this.drawings.get(svg)!;
  }

  ngOnInit() {
    const address = this.route.snapshot.queryParamMap;
    this.timeClass = address.get('time') ?? undefined;
    this.from = address.get('from') ?? '';
    this.to = address.get('to') ?? '';
    this.page = Number(address.get('page'));
    return this.load();
  }

  choose(timeClass: string | null) {
    this.timeClass = timeClass;
    this.page = 1;
    this.keepInAddress();
  }

  choosePeriod() {
    this.page = 1;
    this.keepInAddress();
    return this.load();
  }

  goTo(page: number, listTop: HTMLElement) {
    this.page = page;
    this.keepInAddress();
    // The last page can be shorter, which would leave the reader below the list
    listTop.scrollIntoView();
  }

  pagesOf(group: ClassReport) { return pagesFor(group.tournaments.length, PAGE_SIZE); }

  pageOf(group: ClassReport) { return group.tournaments.slice((this.page - 1) * PAGE_SIZE, this.page * PAGE_SIZE); }

  /** The totals are of all tournaments, also of those on other pages */
  togetherOf(group: ClassReport) { return this.pagesOf(group) > 1 ? `All ${group.tournaments.length} together` : 'Together'; }

  /** So that Back returns to the same tournaments */
  private keepInAddress() {
    const address = { time: this.timeClass, from: this.from, to: this.to, page: this.page > 1 ? this.page : null };
    this.router.navigate([], {
      relativeTo: this.route, replaceUrl: true,
      queryParams: Object.fromEntries(Object.entries(address).filter(([, value]) => value))
    });
  }

  async load() {
    this.error = '';
    const period = this.period();
    try {
      const data = await firstValueFrom(this.chessApi.getTournamentReport(period));
      // An answer for a period that has been changed since is of no use
      if (JSON.stringify(period) === JSON.stringify(this.period())) {
        this.data = data;
        this.page = pageWithin(this.page, this.current ? this.pagesOf(this.current) : 1);
      }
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

  private period() { return periodOf(this.from, this.to); }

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

  /** All topics in one line, as in the middle of a sentence */
  topicsOf(group: ClassReport) { return group.nextSteps.map(step => step.title.charAt(0).toLowerCase() + step.title.slice(1)).join('; '); }
}
