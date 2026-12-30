import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ClassReport } from '../services/chess-api.service';
import { titleOfClass } from '../pages/tournaments/results-format';

/** Classical, rapid and blitz are never shown together (ADR 013). */
@Component({
  selector: 'app-time-class-tabs',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div *ngIf="classes.length > 1" role="group" aria-label="Time control" class="flex flex-wrap gap-2 border-b-2 border-border">
      <button *ngFor="let group of classes" type="button" (click)="chosen.emit(group.timeClass)" [attr.aria-pressed]="group === current"
        class="-mb-0.5 min-h-11 rounded-t-lg border-b-4 px-4 py-2 font-bold transition-colors"
        [ngClass]="group === current ? 'border-accent bg-accent/10 text-foreground' : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'">
        {{ titleOf(group.timeClass) }} <span class="font-normal">({{ count(group) }})</span></button>
    </div>
  `
})
export class TimeClassTabsComponent {
  @Input({ required: true }) classes: ClassReport[] = [];
  @Input() current: ClassReport | null = null;
  @Input() count: (group: ClassReport) => number = group => group.tournaments.length;
  @Output() chosen = new EventEmitter<string | null>();
  readonly titleOf = titleOfClass;
}
