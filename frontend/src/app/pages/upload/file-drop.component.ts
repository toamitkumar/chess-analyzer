import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PgnFile } from '../../services/chess-api.service';

@Component({
  selector: 'app-file-drop',
  standalone: true,
  imports: [CommonModule],
  template: `
    <label (dragover)="dragOver($event)" (dragleave)="dragging = false" (drop)="drop($event)"
      class="flex flex-col items-center gap-1 rounded-xl border-2 border-dashed p-5 text-center transition-colors focus-within:ring-2 focus-within:ring-ring"
      [ngClass]="[dragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50', disabled ? 'opacity-50' : 'cursor-pointer']">
      <span class="font-semibold">Drop PGN files here, or click to choose</span>
      <span class="text-sm text-muted-foreground">{{ hint }}</span>
      <input type="file" accept=".pgn,.txt" multiple class="sr-only" [disabled]="disabled" (change)="choose($event)" />
    </label>
  `
})
export class FileDropComponent {
  @Input() hint = '';
  @Input() disabled = false;
  @Output() added = new EventEmitter<PgnFile[]>();
  dragging = false;

  dragOver(event: DragEvent) {
    event.preventDefault();
    this.dragging = !this.disabled;
  }

  drop(event: DragEvent) {
    event.preventDefault(); // or the browser would leave the page to show the file
    this.dragging = false;
    if (!this.disabled) this.read(Array.from(event.dataTransfer?.files ?? []));
  }

  choose(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.read(files);
  }

  private async read(files: File[]) {
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const texts = await Promise.all(files.map(async file => ({ name: file.name, text: await file.text() })));
    if (texts.length) this.added.emit(texts);
  }
}
