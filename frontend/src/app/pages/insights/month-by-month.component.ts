import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ClassReport } from '../../services/chess-api.service';
import { changeTone, formatChange, formatMonth, formatScore, titleOfClass } from '../tournaments/results-format';

/** The months of one time class next to each other: charts, and the figures behind them. */
@Component({
  selector: 'app-month-by-month',
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="panel">
      <div class="panel-head">
        <h2 class="panel-title">Month by month</h2>
        <p class="text-sm text-muted-foreground">Score and rating count every round; blunders and accuracy only games with a PGN.</p>
      </div>
      <div *ngIf="group.charts.length" class="grid gap-x-3 gap-y-6 p-4 sm:grid-cols-2 sm:px-6 xl:grid-cols-4">
        <figure *ngFor="let chart of group.charts" class="min-w-0">
          <figcaption class="text-sm font-medium">{{ chart.title }}</figcaption>
          <div [innerHTML]="drawing(chart.svg)" style="--chart-surface: hsl(var(--card))"></div>
        </figure>
      </div>
      <details class="fold border-t border-border" [open]="!group.charts.length">
        <summary>All figures</summary>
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
        <p class="px-4 py-4 text-sm text-muted-foreground sm:px-6">Predicted is the score the two ratings lead one to expect. A tournament counts in the month it started. With fewer than 5 games, a difference says little; the charts show such months as hollow points.</p>
      </details>
    </section>
  `
})
export class MonthByMonthComponent {
  @Input({ required: true }) group!: ClassReport;
  readonly monthColumns = ['Score', 'Predicted', 'Rating', 'Rating change', 'Accuracy', 'Blunders per game', 'With PGN'];
  readonly score = formatScore;
  readonly change = formatChange;
  readonly tone = changeTone;
  readonly monthName = formatMonth;
  readonly titleOf = titleOfClass;
  private readonly drawings = new Map<string, SafeHtml>();

  constructor(private sanitizer: DomSanitizer) {}

  /** Our own server draws these from numbers alone (trend-chart.js); Angular would remove any SVG otherwise. */
  drawing(svg: string): SafeHtml {
    if (!this.drawings.has(svg)) this.drawings.set(svg, this.sanitizer.bypassSecurityTrustHtml(svg));
    return this.drawings.get(svg)!;
  }
}
