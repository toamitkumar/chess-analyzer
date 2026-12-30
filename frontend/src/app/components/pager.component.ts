import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

/** Previous and Next; nothing while everything fits on one page. */
@Component({
  selector: 'app-pager',
  standalone: true,
  imports: [CommonModule],
  template: `
    <nav *ngIf="pages > 1" [attr.aria-label]="label" class="flex items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-6">
      <button type="button" (click)="chosen.emit(page - 1)" [disabled]="page === 1" class="button-secondary">Previous</button>
      <span class="text-center text-sm" role="status">Page {{ page }} of {{ pages }}</span>
      <button type="button" (click)="chosen.emit(page + 1)" [disabled]="page === pages" class="button-secondary">Next</button>
    </nav>
  `
})
export class PagerComponent {
  @Input({ required: true }) page = 1;
  @Input({ required: true }) pages = 1;
  @Input({ required: true }) label = '';
  @Output() chosen = new EventEmitter<number>();
}

export const pagesFor = (count: number, size: number) => Math.max(1, Math.ceil(count / size));
/** A page number from the address or a button, kept between the first and the last */
export const pageWithin = (page: number, pages: number) => Math.min(Math.max(1, Math.floor(page) || 1), pages);
