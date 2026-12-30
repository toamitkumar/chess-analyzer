import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ChessApiService, ImportJob } from '../../services/chess-api.service';

const POLL_MS = 2000;

export function messageOf(error: any): string {
  if (typeof error?.error?.error === 'string') return error.error.error;
  return error?.status === 0 ? 'No connection to the server. Try again.' : 'Something went wrong. Try again.';
}

/** Follows a running import and tells the page about each step. */
@Component({
  selector: 'app-import-progress',
  standalone: true,
  imports: [CommonModule, RouterModule],
  template: `
    <div *ngIf="job as j" aria-live="polite" class="space-y-2">
      <div *ngIf="j.status === 'running'" class="h-3 rounded-full bg-muted overflow-hidden">
        <div class="h-full rounded-full bg-success transition-all" [style.width.%]="j.total ? 100 * j.done / j.total : 0"></div>
      </div>
      <p class="text-sm font-semibold">{{ summary }}</p>
      <a *ngIf="j.status === 'done'" routerLink="/tournaments" class="button-primary">Open tournaments</a>
    </div>
  `
})
export class ImportProgressComponent implements OnChanges, OnDestroy {
  @Input() job: ImportJob | null = null;
  @Output() jobChange = new EventEmitter<ImportJob>();
  /** The import ended; with a message when it did not work */
  @Output() ended = new EventEmitter<string>();
  private following = '';
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private chessApi: ChessApiService) {}

  ngOnChanges() {
    if (this.job?.id === this.following) return;
    clearTimeout(this.timer);
    this.following = this.job?.id ?? '';
    if (this.job) this.pollLater(this.job.id);
  }

  ngOnDestroy() {
    this.following = '';
    clearTimeout(this.timer);
  }

  private pollLater(id: string, failures = 0) {
    this.timer = setTimeout(async () => {
      try {
        const job = await firstValueFrom(this.chessApi.getImport(id));
        if (this.following !== id) return;
        this.jobChange.emit(job);
        if (job.status === 'running') return this.pollLater(id);
        this.ended.emit(job.status === 'failed' ? job.error || 'The import stopped.' : '');
      } catch (error: any) {
        if (this.following !== id) return;
        // A dropped mobile connection should not look like a failed import.
        if (error?.status !== 404 && failures < 5) return this.pollLater(id, failures + 1);
        this.ended.emit(messageOf(error));
      }
    }, POLL_MS);
  }

  get summary(): string {
    const job = this.job!;
    if (job.status === 'running') return `${job.done} of ${job.total} games done. The import continues if you leave this page.`;
    const count = (action: string) => job.games.filter(g => g.action === action).length;
    const games = ['imported', 'updated', 'unchanged', 'failed'].filter(count).map(action => `${count(action)} ${action}`);
    return `Results saved.${games.length ? ` Games: ${games.join(', ')}.` : ''}`;
  }
}
