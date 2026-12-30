import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { LayoutComponent } from '../../components/layout/layout.component';
import { TimeClassTabsComponent } from '../../components/time-class-tabs.component';
import { ChessApiService, ClassReport, TournamentResults } from '../../services/chess-api.service';
import { expectsMoves, formatDates, formatMonth, periodOf } from '../tournaments/results-format';

type Game = TournamentResults['rounds'][number] & { tournament: string; tournamentId: number; timeClass: string | null };
const POINTS = { win: 1, draw: 0.5, loss: 0 };
const PAGE_SIZE = 20;
const NO_FILTER = { opening: '', color: '', outcome: '', strength: '', opponent: '' };

/** Every round of one time class, newest first, to be narrowed down. Filters and page are in the address, so Back returns to them. */
@Component({
  selector: 'app-games',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LayoutComponent, TimeClassTabsComponent],
  template: `
    <app-layout>
      <div class="mx-auto max-w-5xl space-y-6 pb-8">
        <a routerLink="/tournaments" class="text-sm underline underline-offset-2">Tournaments</a>
        <div>
          <h1 class="page-title">Games</h1>
          <p class="text-sm sm:text-base text-muted-foreground">Every round, newest first, also rounds without a PGN.</p>
        </div>

        <div *ngIf="loading && !classes.length" role="status" class="panel p-6 space-y-4 animate-pulse"><span class="sr-only">Loading games</span><div class="h-7 w-1/2 rounded bg-muted"></div><div class="h-40 rounded bg-muted/60"></div></div>
        <p *ngIf="error" role="alert" class="alert-error">{{ error }}</p>
        <p *ngIf="!loading && !error && !months.length" class="panel p-6">No games yet. <a routerLink="/upload" class="underline underline-offset-2">Import a tournament</a></p>

        <ng-container *ngIf="months.length">
          <app-time-class-tabs class="block" [classes]="classes" [current]="current" [count]="gameCount" (chosen)="choose($event)"></app-time-class-tabs>

          <div class="grid grid-cols-2 gap-3 text-sm sm:flex sm:flex-wrap sm:items-end">
            <label><span class="block text-muted-foreground mb-1">From</span>
              <select [(ngModel)]="from" (ngModelChange)="load()" class="field w-full">
                <option value="">First month</option><option *ngFor="let month of months" [value]="month">{{ monthName(month) }}</option>
              </select></label>
            <label><span class="block text-muted-foreground mb-1">To</span>
              <select [(ngModel)]="to" (ngModelChange)="load()" class="field w-full">
                <option value="">Latest month</option><option *ngFor="let month of months" [value]="month">{{ monthName(month) }}</option>
              </select></label>
            <label><span class="block text-muted-foreground mb-1">Colour</span>
              <select [(ngModel)]="wanted.color" (ngModelChange)="filter()" class="field w-full">
                <option value="">Both</option><option value="white">White</option><option value="black">Black</option>
              </select></label>
            <label><span class="block text-muted-foreground mb-1">Result</span>
              <select [(ngModel)]="wanted.outcome" (ngModelChange)="filter()" class="field w-full">
                <option value="">All</option><option value="win">Won</option><option value="draw">Draw</option><option value="loss">Lost</option>
              </select></label>
            <label><span class="block text-muted-foreground mb-1">Opponent's rating</span>
              <select [(ngModel)]="wanted.strength" (ngModelChange)="filter()" class="field w-full">
                <option value="">All</option><option value="higher">Same or higher</option><option value="lower">Lower</option>
              </select></label>
            <label><span class="block text-muted-foreground mb-1">Opponent's name</span>
              <input type="search" [(ngModel)]="wanted.opponent" (ngModelChange)="filter()" class="field w-full"></label>
            <label *ngIf="openings.length" class="col-span-2 min-w-0"><span class="block text-muted-foreground mb-1">Opening</span>
              <select [(ngModel)]="wanted.opening" (ngModelChange)="filter()" class="field w-full max-w-full">
                <option value="">All</option><option *ngFor="let name of openings" [value]="name">{{ name }}</option>
              </select></label>
            <button *ngIf="filtered" type="button" (click)="clear()" class="button-secondary col-span-2">Clear filters</button>
          </div>

          <section class="panel" aria-label="Games">
            <p class="border-b border-border px-4 py-3 font-semibold sm:px-6" role="status">{{ shown.length ? points + ' from ' + shown.length + (shown.length === 1 ? ' round' : ' rounds') : 'No game fits these filters.' }}</p>
            <ul class="divide-y divide-border">
              <li *ngFor="let g of pageOfGames" class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
                <div class="min-w-0 flex-1">
                  <p><span class="badge mr-2" [ngClass]="badges[g.outcome!]">{{ names[g.outcome!] }}</span><span class="font-semibold">{{ g.opponent }}</span><ng-container *ngIf="g.played"> ({{ g.opponentRating || 'no rating' }})</ng-container></p>
                  <p class="mt-1 text-sm">{{ describe(g) }}</p>
                  <p class="text-sm text-muted-foreground">{{ g.date ? dates(g.date) + ', ' : '' }}<a [routerLink]="['/tournaments', g.tournamentId]" class="underline underline-offset-2">{{ g.tournament }}</a>, round {{ g.round }}</p>
                </div>
                <p *ngIf="g.game as game" class="flex shrink-0 flex-wrap gap-x-4 text-sm">
                  <a [href]="game.links.lichess" target="_blank" rel="noopener" class="py-1 underline underline-offset-2">Lichess</a>
                  <a [href]="game.links.chessCom" target="_blank" rel="noopener" class="py-1 underline underline-offset-2">Chess.com</a>
                  <a [routerLink]="['/games', g.gameId]" class="py-1 underline underline-offset-2">Move list</a>
                </p>
              </li>
            </ul>
            <nav *ngIf="pages > 1" aria-label="Pages" class="flex items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-6">
              <button type="button" (click)="goTo(page - 1)" [disabled]="page === 1" class="button-secondary">Previous</button>
              <span class="text-center text-sm">Page {{ page }} of {{ pages }}</span>
              <button type="button" (click)="goTo(page + 1)" [disabled]="page === pages" class="button-secondary">Next</button>
            </nav>
          </section>
        </ng-container>
      </div>
    </app-layout>
  `
})
export class GamesComponent implements OnInit {
  readonly names = { win: 'Won', draw: 'Draw', loss: 'Lost' };
  readonly badges = { win: 'badge-good', draw: '', loss: 'badge-bad' };
  readonly dates = formatDates;
  readonly monthName = formatMonth;
  readonly gameCount = (group: ClassReport) => group.tournaments.reduce((sum, t) => sum + t.rounds.filter(r => r.outcome).length, 0);
  classes: ClassReport[] = [];
  months: string[] = [];
  from = '';
  to = '';
  wanted = { ...NO_FILTER };
  openings: string[] = [];
  shown: Game[] = [];
  points = 0;
  page = 1;
  loading = true;
  error = '';
  private timeClass: string | null = null;
  private games: Game[] = [];
  private lastLoad = 0;

  constructor(private chessApi: ChessApiService, private route: ActivatedRoute, private router: Router) {}

  ngOnInit() {
    const address = this.route.snapshot.queryParamMap;
    this.timeClass = address.get('time');
    this.from = address.get('from') ?? '';
    this.to = address.get('to') ?? '';
    for (const key of Object.keys(NO_FILTER) as Array<keyof typeof NO_FILTER>) this.wanted[key] = address.get(key) ?? '';
    return this.load(Number(address.get('page')) || 1);
  }

  async load(page = 1) {
    const load = ++this.lastLoad;
    this.loading = true;
    this.error = '';
    try {
      const report = await firstValueFrom(this.chessApi.getTournamentReport(periodOf(this.from, this.to)));
      // A slower answer to an earlier choice of months
      if (load !== this.lastLoad) return;
      this.classes = report.classes;
      this.months = report.months;
      this.collect(page);
    } catch {
      if (load === this.lastLoad) this.error = 'The games could not be loaded. Reload the page to try again.';
    }
    if (load === this.lastLoad) this.loading = false;
  }

  /** The chosen time class, else the one with the most rounds */
  get current(): ClassReport | null {
    return this.classes.find(group => (group.timeClass ?? '') === this.timeClass) ?? this.classes[0] ?? null;
  }

  get pages() { return Math.max(1, Math.ceil(this.shown.length / PAGE_SIZE)); }
  get pageOfGames() { return this.shown.slice((this.page - 1) * PAGE_SIZE, this.page * PAGE_SIZE); }
  get filtered() { return Object.values(this.wanted).some(value => value); }

  choose(timeClass: string | null) {
    this.timeClass = timeClass ?? '';
    this.collect();
  }

  clear() {
    this.wanted = { ...NO_FILTER };
    this.filter();
  }

  goTo(page: number) {
    this.filter(page);
    window.scrollTo({ top: 0 });
  }

  private collect(page = 1) {
    this.games = (this.current?.tournaments ?? []).flatMap(t => t.rounds.filter(r => r.outcome)
      .map(r => ({ ...r, tournament: t.name, tournamentId: t.id, timeClass: t.timeClass })).reverse());
    this.openings = [...new Set(this.games.map(g => g.game?.opening).filter((name): name is string => !!name))].sort();
    if (!this.openings.includes(this.wanted.opening)) this.wanted.opening = '';
    this.filter(page);
  }

  filter(page = 1) {
    const { opening, color, outcome, strength } = this.wanted;
    const opponent = this.wanted.opponent.trim().toLowerCase();
    this.shown = this.games.filter(g =>
      (!opening || g.game?.opening === opening) &&
      (!color || (g.played && g.color === color)) &&
      (!outcome || g.outcome === outcome) &&
      (!strength || this.strengthOf(g) === strength) &&
      (!opponent || g.opponent.toLowerCase().includes(opponent)));
    this.points = this.shown.reduce((sum, g) => sum + POINTS[g.outcome!], 0);
    this.page = Math.min(Math.max(1, Math.floor(page)), this.pages);
    const address = { time: this.current?.timeClass, from: this.from, to: this.to, ...this.wanted, page: this.page > 1 ? this.page : null };
    this.router.navigate([], {
      relativeTo: this.route, replaceUrl: true,
      queryParams: Object.fromEntries(Object.entries(address).filter(([, value]) => value))
    });
  }

  describe(g: Game): string {
    if (!g.played) return 'Bye or forfeit';
    const parts = [g.color === 'white' ? 'White' : g.color === 'black' ? 'Black' : 'Colour unknown'];
    if (!g.game) return `${parts[0]}, ${expectsMoves(g.timeClass) ? 'no PGN' : 'result only'}`;
    parts.push(g.game.opening || 'Opening unknown');
    if (g.game.analysed) parts.push(`${g.game.accuracy}% accuracy`, `${g.game.blunders} ${g.game.blunders === 1 ? 'blunder' : 'blunders'}`);
    return parts.join(', ');
  }

  private strengthOf(g: Game): string | null {
    if (!g.played || !g.opponentRating || !g.ownRating) return null;
    return g.opponentRating >= g.ownRating ? 'higher' : 'lower';
  }
}
