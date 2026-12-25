import { Component } from '@angular/core';
import { LayoutComponent } from '../../components/layout/layout.component';
import { TournamentImportComponent } from './tournament-import.component';

@Component({
  selector: 'app-upload',
  standalone: true,
  imports: [LayoutComponent, TournamentImportComponent],
  template: `
    <app-layout>
      <div class="mx-auto max-w-4xl space-y-6 pb-8">
        <div>
          <h1 class="text-3xl sm:text-4xl font-bold tracking-tight mb-2">Import a tournament</h1>
          <p class="text-sm sm:text-base text-muted-foreground">The chess-results link gives the rounds, opponents, ratings and results. You add the moves.</p>
        </div>

        <app-tournament-import class="block space-y-6"></app-tournament-import>
      </div>
    </app-layout>
  `
})
export class UploadComponent {}
