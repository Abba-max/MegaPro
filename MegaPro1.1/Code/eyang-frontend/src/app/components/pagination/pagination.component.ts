import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule, ChevronLeft, ChevronRight } from 'lucide-angular';

@Component({
  selector: 'app-pagination',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <div class="pg-bar" *ngIf="totalPages > 1">
      <span class="pg-summary">{{ startItem }}–{{ endItem }} sur {{ totalItems }}</span>
      <div class="pg-controls">
        <button type="button" class="pg-btn" [disabled]="page <= 1" (click)="go(page - 1)" aria-label="Précédent">
          <lucide-icon [img]="PrevIcon" class="pg-ico"></lucide-icon>
          <span class="pg-lbl">Préc.</span>
        </button>

        <button
          *ngFor="let p of visiblePages"
          type="button"
          class="pg-num"
          [class.active]="p === page"
          [disabled]="p === -1"
          (click)="p !== -1 && go(p)"
        >
          {{ p === -1 ? '…' : p }}
        </button>

        <button type="button" class="pg-btn" [disabled]="page >= totalPages" (click)="go(page + 1)" aria-label="Suivant">
          <span class="pg-lbl">Suiv.</span>
          <lucide-icon [img]="NextIcon" class="pg-ico"></lucide-icon>
        </button>
      </div>
    </div>
  `,
  styles: [`
    .pg-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding: 12px 16px;
      border-top: 1px solid var(--border, #E2E8F0);
      background: var(--card-bg, #FFFFFF);
    }
    .pg-summary {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text-muted, #64748B);
    }
    .pg-controls {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }
    .pg-btn, .pg-num {
      height: 32px;
      min-width: 32px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--border, #E2E8F0);
      background: var(--bg-main, #F8FAFC);
      color: var(--heading, #0F172A);
      font-size: 12.5px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .pg-btn:hover:not(:disabled),
    .pg-num:hover:not(:disabled) {
      border-color: #F07C10;
      color: #F07C10;
    }
    .pg-num.active {
      background: #062E56;
      border-color: #062E56;
      color: #FFFFFF;
    }
    .pg-btn:disabled, .pg-num:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .pg-ico {
      width: 14px;
      height: 14px;
    }
    @media (max-width: 540px) {
      .pg-bar { justify-content: center; padding: 10px 12px; }
      .pg-lbl { display: none; }
    }
  `]
})
export class PaginationComponent {
  @Input() page = 1;
  @Input() pageSize = 10;
  @Input() totalItems = 0;
  @Output() pageChange = new EventEmitter<number>();

  readonly PrevIcon = ChevronLeft;
  readonly NextIcon = ChevronRight;

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.totalItems / Math.max(1, this.pageSize)));
  }

  get startItem(): number {
    if (this.totalItems === 0) return 0;
    return (this.page - 1) * this.pageSize + 1;
  }

  get endItem(): number {
    return Math.min(this.totalItems, this.page * this.pageSize);
  }

  get visiblePages(): number[] {
    const total = this.totalPages;
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages: number[] = [1];
    const start = Math.max(2, this.page - 1);
    const end = Math.min(total - 1, this.page + 1);
    if (start > 2) pages.push(-1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (end < total - 1) pages.push(-1);
    pages.push(total);
    return pages;
  }

  go(next: number): void {
    const clamped = Math.max(1, Math.min(this.totalPages, next));
    if (clamped !== this.page) {
      this.pageChange.emit(clamped);
    }
  }
}
