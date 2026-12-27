import { Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TournamentResults } from '../../services/chess-api.service';
import { formatDates } from './results-format';

type Game = TournamentResults['rounds'][number] & { tournament: string };
const POINTS = { win: 1, draw: 0.5, loss: 0 };

/** Every round of one time class, to be narrowed down by opening, colour, result and opponent. */
@Component({
  selector: 'app-games-list',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <details class="rounded-xl border border-border bg-card p-4">
      <summary class="cursor-pointer font-semibold">Find games</summary>
      <div class="flex flex-wrap items-end gap-3 mt-4 text-sm">
        <label><span class="block text-muted-foreground mb-1">Opening</span>
          <select [(ngModel)]="opening" (ngModelChange)="filter()" class="max-w-full rounded-md border border-border bg-background px-3 py-2">
            <option value="">All</option><option *ngFor="let name of openings" [value]="name">{{ name }}</option>
          </select></label>
        <label><span class="block text-muted-foreground mb-1">Colour</span>
          <select [(ngModel)]="color" (ngModelChange)="filter()" class="rounded-md border border-border bg-background px-3 py-2">
            <option value="">Both</option><option value="white">White</option><option value="black">Black</option>
          </select></label>
        <label><span class="block text-muted-foreground mb-1">Result</span>
          <select [(ngModel)]="outcome" (ngModelChange)="filter()" class="rounded-md border border-border bg-background px-3 py-2">
            <option value="">All</option><option value="win">Won</option><option value="draw">Draw</option><option value="loss">Lost</option>
          </select></label>
        <label><span class="block text-muted-foreground mb-1">Opponent's rating</span>
          <select [(ngModel)]="strength" (ngModelChange)="filter()" class="rounded-md border border-border bg-background px-3 py-2">
            <option value="">All</option><option value="higher">Same or higher</option><option value="lower">Lower</option>
          </select></label>
        <label><span class="block text-muted-foreground mb-1">Opponent's name</span>
          <input type="search" [(ngModel)]="opponent" (ngModelChange)="filter()" class="rounded-md border border-border bg-background px-3 py-2"></label>
      </div>
      <p class="mt-4 text-sm font-medium" role="status">{{ shown.length ? points + ' from ' + shown.length + (shown.length === 1 ? ' round' : ' rounds') : 'No game fits. Set a filter back to All.' }}</p>
      <ul class="mt-2 divide-y divide-border text-sm">
        <li *ngFor="let g of shown" class="py-3">
          <p><span class="font-semibold">{{ names[g.outcome!] }}</span> against {{ g.opponent }}<ng-container *ngIf="g.played"> ({{ g.opponentRating || 'no rating' }})</ng-container></p>
          <p class="text-muted-foreground">{{ g.date ? dates(g.date, null) + ', ' : '' }}{{ g.tournament }}, round {{ g.round }}</p>
          <p class="text-muted-foreground">{{ describe(g) }}</p>
          <p *ngIf="g.game as game" class="flex flex-wrap gap-x-4 gap-y-1">
            <a [href]="game.links.lichess" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Lichess</a>
            <a [href]="game.links.chessCom" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Chess.com</a>
          </p>
        </li>
      </ul>
    </details>
  `
})
export class GamesListComponent implements OnChanges {
  @Input({ required: true }) tournaments: TournamentResults[] = [];
  readonly names = { win: 'Won', draw: 'Draw', loss: 'Lost' };
  readonly dates = formatDates;
  opening = '';
  color = '';
  outcome = '';
  strength = '';
  opponent = '';
  openings: string[] = [];
  shown: Game[] = [];
  points = 0;
  private games: Game[] = [];

  ngOnChanges() {
    this.games = this.tournaments.flatMap(t => t.rounds.filter(r => r.outcome).map(r => ({ ...r, tournament: t.name })));
    this.openings = [...new Set(this.games.map(g => g.game?.opening).filter((name): name is string => !!name))].sort();
    if (!this.openings.includes(this.opening)) this.opening = '';
    this.filter();
  }

  filter() {
    const wanted = this.opponent.trim().toLowerCase();
    this.shown = this.games.filter(g =>
      (!this.opening || g.game?.opening === this.opening) &&
      (!this.color || (g.played && g.color === this.color)) &&
      (!this.outcome || g.outcome === this.outcome) &&
      (!this.strength || this.strengthOf(g) === this.strength) &&
      (!wanted || g.opponent.toLowerCase().includes(wanted)));
    this.points = this.shown.reduce((sum, g) => sum + POINTS[g.outcome!], 0);
  }

  describe(g: Game): string {
    if (!g.played) return 'Bye or forfeit';
    const parts = [g.color === 'white' ? 'White' : g.color === 'black' ? 'Black' : 'Colour unknown'];
    if (!g.game) return `${parts[0]}, no PGN`;
    parts.push(g.game.opening || 'Opening unknown');
    if (g.game.analysed) parts.push(`${g.game.accuracy}% accuracy`, `${g.game.blunders} ${g.game.blunders === 1 ? 'blunder' : 'blunders'}`);
    return parts.join(', ');
  }

  private strengthOf(g: Game): string | null {
    if (!g.played || !g.opponentRating || !g.ownRating) return null;
    return g.opponentRating >= g.ownRating ? 'higher' : 'lower';
  }
}
