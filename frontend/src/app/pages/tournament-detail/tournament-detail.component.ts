import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { LayoutComponent } from '../../components/layout/layout.component';
import { ChessApiService, TournamentResults } from '../../services/chess-api.service';
import { changeTone, expectsMoves, formatChange, formatDates, formatScore } from '../tournaments/results-format';

type Round = TournamentResults['rounds'][number];

@Component({
  selector: 'app-tournament-detail',
  standalone: true,
  imports: [CommonModule, RouterModule, LayoutComponent],
  template: `
    <app-layout>
      <div class="space-y-6 pb-8">
        <a routerLink="/tournaments" class="text-sm underline underline-offset-2">All tournaments</a>
        <div *ngIf="loading" role="status" class="panel p-6 space-y-4 animate-pulse"><span class="sr-only">Loading tournament</span><div class="h-8 w-2/3 rounded bg-muted"></div><div class="h-24 rounded bg-muted/60"></div></div>
        <p *ngIf="error" role="alert" class="alert-error">{{ error }}</p>

        <ng-container *ngIf="tournament as t">
          <div>
            <h1 class="text-3xl sm:text-4xl font-bold tracking-tight mb-2">{{ t.name }}</h1>
            <p class="text-sm sm:text-base text-muted-foreground">{{ dates(t.startDate, t.endDate) }}<ng-container *ngIf="t.player?.rating">, rated {{ t.player?.rating }}</ng-container><span *ngIf="!t.chessResultsId" class="badge ml-2">From PGNs</span></p>
          </div>

          <section class="panel">
            <div class="panel-head"><h2 class="panel-title">{{ t.chessResultsId ? 'Results, all ' + t.rounds.length + ' rounds' : 'Results, based on ' + t.rounds.length + (t.rounds.length === 1 ? ' game' : ' games') }}</h2></div>
            <div class="p-4 sm:p-6 space-y-3">
            <div *ngIf="!t.chessResultsId" class="space-y-3 pb-3">
              <p class="text-sm text-muted-foreground">Only the games you added count here. Byes and games without a PGN are missing.</p>
              <div class="flex flex-wrap gap-3">
                <a routerLink="/upload" [queryParams]="{ name: t.name }" class="button-secondary">Add games</a>
                <a routerLink="/upload" [queryParams]="{ event: t.id }" class="button-secondary">Add its chess-results link</a>
              </div>
            </div>
            <dl class="grid grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
              <div *ngFor="let fact of resultFacts"><dt class="text-sm text-muted-foreground">{{ fact.label }}</dt><dd class="text-2xl font-bold" [ngClass]="fact.tone ?? ''">{{ fact.value }}</dd></div>
            </dl>
            </div>
          </section>

          <section *ngIf="t.moves.games || expectsMoves(t.timeClass)" class="panel">
            <div class="panel-head"><h2 class="panel-title">Moves, based on {{ t.moves.games }} of {{ t.results.played }} games</h2></div>
            <div class="p-4 sm:p-6 space-y-3">
            <dl *ngIf="t.moves.games; else noMoves" class="grid grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
              <div><dt class="text-sm text-muted-foreground">Accuracy</dt><dd class="text-2xl font-bold">{{ t.moves.accuracy ?? '–' }}%</dd></div>
              <div><dt class="text-sm text-muted-foreground">Blunders per game</dt><dd class="text-2xl font-bold">{{ t.moves.blundersPerGame }}</dd></div>
            </dl>
            <ng-template #noMoves><p class="text-sm text-muted-foreground">No PGN yet, so there is no accuracy, blunder or opening analysis.</p></ng-template>
            <a *ngIf="t.chessResultsId && expectsMoves(t.timeClass) && t.results.withPgn < t.results.played" routerLink="/upload" [queryParams]="{ tournament: t.chessResultsId }"
              class="button-secondary">Add missing PGNs</a>
            </div>
          </section>

          <section class="panel">
            <div class="panel-head"><h2 class="panel-title">Rounds</h2></div>
            <ul class="divide-y divide-border px-4 sm:px-6 py-2">
              <li *ngFor="let r of t.rounds" class="py-3 flex items-start justify-between gap-4">
                <div class="min-w-0">
                  <p class="font-medium">{{ r.round }}. {{ r.opponent }}<span *ngIf="r.played" class="font-normal text-muted-foreground"> ({{ r.opponentRating ?? 'no rating' }})</span></p>
                  <p class="text-sm text-muted-foreground">
                    <ng-container *ngIf="r.gameId; else without">{{ r.game?.opening || 'Opening unknown' }}<ng-container *ngIf="r.game?.analysed">, {{ r.game!.accuracy }}% accuracy, {{ r.game!.blunders }} {{ r.game!.blunders === 1 ? 'blunder' : 'blunders' }}</ng-container></ng-container>
                    <ng-template #without>{{ !r.played ? 'Bye or forfeit' : expectsMoves(t.timeClass) ? 'No PGN' : 'Result only' }}</ng-template>
                  </p>
                  <ul *ngIf="r.game?.positions?.length" class="text-sm list-disc pl-5 my-1">
                    <li *ngFor="let p of r.game!.positions"><a [href]="p.link" target="_blank" rel="noopener" class="underline underline-offset-2">Move {{ p.move }}</a>: played {{ p.played }}, better was {{ p.better }}</li>
                  </ul>
                  <p *ngIf="r.gameId" class="text-sm flex flex-wrap gap-x-4 gap-y-1">
                    <ng-container *ngIf="r.game as game">
                      <a [href]="game.links.lichess" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Lichess</a>
                      <a [href]="game.links.chessCom" target="_blank" rel="noopener" class="underline underline-offset-2">Open in Chess.com</a>
                    </ng-container>
                    <a [routerLink]="['/games', r.gameId]" class="underline underline-offset-2">Move list here</a>
                  </p>
                </div>
                <p class="text-sm text-right shrink-0"><span class="badge" [ngClass]="r.outcome ? tones[r.outcome] : ''">{{ resultOf(r) }}</span><span *ngIf="r.played && r.color" class="mt-1 block text-muted-foreground">{{ r.color === 'white' ? 'White' : 'Black' }}</span></p>
              </li>
            </ul>
          </section>
        </ng-container>
      </div>
    </app-layout>
  `
})
export class TournamentDetailComponent implements OnInit {
  readonly dates = formatDates;
  readonly expectsMoves = expectsMoves;
  tournament: TournamentResults | null = null;
  resultFacts: Array<{ label: string; value: string | number; tone?: string }> = [];
  readonly tones = { win: 'badge-good', draw: '', loss: 'badge-bad' };
  loading = true;
  error = '';

  constructor(private route: ActivatedRoute, private chessApi: ChessApiService) {}

  async ngOnInit() {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    try {
      const report = await firstValueFrom(this.chessApi.getTournamentReport());
      const tournament = report.classes.flatMap(part => part.tournaments).find(t => t.id === id);
      if (!tournament) throw new Error('not found');
      this.show(tournament);
    } catch (error: any) {
      this.error = error?.message === 'not found' ? 'This tournament does not exist.' : 'The tournament could not be loaded. Reload the page to try again.';
    }
    this.loading = false;
  }

  private show(t: TournamentResults) {
    const { total, higher, lower, white, black } = t.results;
    this.resultFacts = [
      { label: 'Score', value: formatScore(total) },
      { label: 'Won, drawn, lost', value: `${total.wins}, ${total.draws}, ${total.losses}` },
      { label: 'Higher rated', value: formatScore(higher) },
      { label: 'Lower rated', value: formatScore(lower) },
      { label: 'White', value: formatScore(white) },
      { label: 'Black', value: formatScore(black) },
      ...(t.player ? [
        { label: 'Performance rating', value: t.player.performance ?? '–' },
        { label: 'Rating change', value: formatChange(t.player.ratingChange), tone: changeTone(t.player.ratingChange) }
      ] : [])
    ];
    this.tournament = t;
  }

  resultOf(round: Round): string {
    return round.outcome ? { win: 'Won', draw: 'Draw', loss: 'Lost' }[round.outcome] : 'No result';
  }
}
