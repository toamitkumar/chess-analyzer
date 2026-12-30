import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { LayoutComponent } from '../../components/layout/layout.component';
import { PgnEventComponent } from './pgn-event.component';
import { TournamentImportComponent } from './tournament-import.component';

@Component({
  selector: 'app-upload',
  standalone: true,
  imports: [CommonModule, LayoutComponent, PgnEventComponent, TournamentImportComponent],
  template: `
    <app-layout>
      <div class="mx-auto max-w-5xl space-y-6 pb-8">
        <div>
          <h1 class="page-title">Import a tournament</h1>
          <p class="text-sm sm:text-base text-muted-foreground">{{ withLink
            ? 'The chess-results link gives the rounds, opponents, ratings and results. You add the moves.'
            : 'Only for events that are not on chess-results. The PGNs give the facts, and you check them.' }}</p>
        </div>

        <div role="group" aria-label="Source" class="flex flex-wrap gap-2 border-b-2 border-border">
          <button *ngFor="let way of ways" type="button" (click)="withLink = way.withLink" [attr.aria-pressed]="withLink === way.withLink"
            class="-mb-0.5 min-h-11 rounded-t-lg border-b-4 px-4 py-2 font-bold transition-colors"
            [ngClass]="withLink === way.withLink ? 'border-accent bg-accent/10 text-foreground' : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'">{{ way.title }}</button>
        </div>

        <!-- Hidden, not removed: what was filled in stays, and a running import is still followed -->
        <app-tournament-import [hidden]="!withLink" class="space-y-6" [class.block]="withLink"></app-tournament-import>
        <app-pgn-event [hidden]="withLink" class="space-y-6" [class.block]="!withLink" [name]="eventName"></app-pgn-event>
      </div>
    </app-layout>
  `
})
export class UploadComponent {
  readonly ways = [{ withLink: true, title: 'chess-results link' }, { withLink: false, title: 'No link' }];
  /** "Add games" on an event without a link comes here with its name. */
  readonly eventName = this.route.snapshot.queryParamMap.get('name') || null;
  withLink = !this.eventName;

  constructor(private route: ActivatedRoute) {}
}
