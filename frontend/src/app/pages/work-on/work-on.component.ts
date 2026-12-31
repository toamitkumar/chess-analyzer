import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { LayoutComponent } from '../../components/layout/layout.component';
import { TimeClassTabsComponent } from '../../components/time-class-tabs.component';
import { ChessApiService, ClassReport, NextStep, StepItem } from '../../services/chess-api.service';
import { formatDates, titleOfClass } from '../tournaments/results-format';

/** The topics of next-steps.js, each with the positions or games to go through. */
@Component({
  selector: 'app-work-on',
  standalone: true,
  imports: [CommonModule, RouterModule, LayoutComponent, TimeClassTabsComponent],
  template: `
    <app-layout>
      <div class="mx-auto max-w-5xl space-y-6 pb-8">
        <a routerLink="/blunders" class="text-sm underline underline-offset-2">Blunders</a>
        <div>
          <h1 class="page-title">What to work on</h1>
          <p class="text-sm sm:text-base text-muted-foreground">Fixed rules choose the topics from the results. They say where to look, not why it happened.</p>
        </div>

        <div *ngIf="loading" role="status" class="panel p-6 space-y-4 animate-pulse"><span class="sr-only">Loading topics</span><div class="h-7 w-1/2 rounded bg-muted"></div><div class="h-40 rounded bg-muted/60"></div></div>
        <p *ngIf="error" role="alert" class="alert-error">{{ error }}</p>

        <ng-container *ngIf="current as group">
          <app-time-class-tabs class="block" [classes]="classes" [current]="group" [count]="topicCount" (chosen)="timeClass = $event"></app-time-class-tabs>

          <section *ngFor="let step of group.nextSteps; index as i" class="panel">
            <div class="panel-head">
              <h2 class="panel-title">{{ i + 1 }}. {{ step.title }}</h2>
              <p>{{ step.why }}</p>
              <p *ngIf="step.advice" class="mt-1 flex flex-wrap items-baseline gap-x-2"><strong class="font-semibold">{{ step.advice }}</strong>
                <a *ngIf="step.practice as practice" [href]="practice.link" target="_blank" rel="noopener" class="py-1 underline underline-offset-2">{{ practice.text }}</a></p>
            </div>
            <p *ngIf="!step.items.length" class="px-4 py-4 sm:px-6 font-medium">All examples studied. New ones come with the next import.</p>
            <ul class="divide-y divide-border px-4 sm:px-6">
              <li *ngFor="let item of step.items"><ng-container *ngTemplateOutlet="row; context: { item: item }"></ng-container></li>
            </ul>
            <details *ngIf="step.studied?.length" class="fold border-t border-border">
              <summary>Studied before ({{ step.studied!.length }})</summary>
              <ul class="divide-y divide-border px-4 sm:px-6">
                <li *ngFor="let item of step.studied"><ng-container *ngTemplateOutlet="row; context: { item: item }"></ng-container></li>
              </ul>
            </details>
          </section>

          <section *ngIf="!group.nextSteps.length" class="panel p-6 space-y-2">
            <p class="font-semibold">No topic for {{ titleOf(group.timeClass) }}</p>
            <p class="text-muted-foreground">{{ group.moves.games < 5 ? 'Topics need at least 5 games with moves. There are ' + group.moves.games + '.' : 'No rule found a clear weakness in these games.' }}</p>
          </section>
        </ng-container>
        <p *ngIf="!loading && !error && !classes.length" class="panel p-6">No tournaments yet. <a routerLink="/upload" class="underline underline-offset-2">Import one</a></p>

        <ng-template #row let-item="item">
          <div class="flex items-center gap-4 py-3" [class.opacity-60]="isStudied(item)">
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ upper(item.text) }}</p>
              <p class="text-sm text-muted-foreground">{{ item.date ? dates(item.date) + ', ' : '' }}round {{ item.round }}</p>
              <a [href]="item.link" target="_blank" rel="noopener" class="inline-block py-1 text-sm underline underline-offset-2">Open in Lichess</a>
            </div>
            <label *ngIf="item.id" class="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" class="h-5 w-5 accent-[hsl(var(--success))]" [checked]="isStudied(item)" [disabled]="saving.has(item.id)" (change)="toggle(item, $event)"
                [attr.aria-label]="'Studied: ' + item.text + ', round ' + item.round"> Studied
            </label>
          </div>
        </ng-template>
      </div>
    </app-layout>
  `
})
export class WorkOnComponent implements OnInit {
  readonly dates = formatDates;
  readonly titleOf = titleOfClass;
  readonly topicCount = (group: ClassReport) => group.nextSteps.length;
  readonly saving = new Set<number>();
  classes: ClassReport[] = [];
  timeClass: string | null | undefined;
  loading = true;
  error = '';
  /** A ticked position stays in its place until the page is opened again, so a wrong tick is easy to undo. */
  private readonly studied = new Set<number>();

  constructor(private chessApi: ChessApiService, private route: ActivatedRoute) {}

  async ngOnInit() {
    this.timeClass = this.route.snapshot.queryParamMap.get('time') ?? undefined;
    try {
      this.classes = (await firstValueFrom(this.chessApi.getTournamentReport())).classes;
      const steps: NextStep[] = this.classes.flatMap(group => group.nextSteps);
      for (const item of steps.flatMap(step => step.studied ?? [])) if (item.id) this.studied.add(item.id);
    } catch {
      this.error = 'The topics could not be loaded. Reload the page to try again.';
    }
    this.loading = false;
  }

  /** The chosen time class, else the first one with a topic */
  get current(): ClassReport | null {
    return this.classes.find(group => group.timeClass === this.timeClass) ?? this.classes.find(group => group.nextSteps.length) ?? this.classes[0] ?? null;
  }

  isStudied(item: StepItem) { return item.id !== undefined && this.studied.has(item.id); }

  upper(text: string) { return text.charAt(0).toUpperCase() + text.slice(1); }

  async toggle(item: StepItem, event: Event) {
    const box = event.target as HTMLInputElement;
    const id = item.id!;
    const studied = box.checked;
    this.error = '';
    this.saving.add(id);
    try {
      await firstValueFrom(this.chessApi.setStudied(id, studied));
      if (studied) this.studied.add(id); else this.studied.delete(id);
    } catch {
      box.checked = !studied;
      this.error = 'The tick was not saved. Try again.';
    }
    this.saving.delete(id);
  }
}
