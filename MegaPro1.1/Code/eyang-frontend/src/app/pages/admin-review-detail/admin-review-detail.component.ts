import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  ArrowLeft, Star, Trash2, Save, Home, User, Calendar, ThumbsUp, ExternalLink
} from 'lucide-angular';
import { EstateService, Review } from '../../services/estate.service';
import { catchError, of } from 'rxjs';

@Component({
  selector: 'app-admin-review-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule],
  templateUrl: './admin-review-detail.component.html',
  styleUrl: './admin-review-detail.component.css'
})
export class AdminReviewDetailComponent implements OnInit {
  readonly BackIcon     = ArrowLeft;
  readonly StarIcon     = Star;
  readonly TrashIcon    = Trash2;
  readonly SaveIcon     = Save;
  readonly HomeIcon     = Home;
  readonly UserIcon     = User;
  readonly CalIcon      = Calendar;
  readonly LikeIcon     = ThumbsUp;
  readonly ExternalIcon = ExternalLink;

  isLoading  = signal(true);
  isSaving   = signal(false);
  isDeleting = signal(false);
  errorMsg   = signal('');
  notice     = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  review = signal<Review | null>(null);
  editRating = 5;
  editComment = '';

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private estateService: EstateService
  ) {}

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!id) {
      this.errorMsg.set('Identifiant avis invalide.');
      this.isLoading.set(false);
      return;
    }

    this.estateService.getAdminReviewById(id).pipe(
      catchError(() => of(null))
    ).subscribe(rv => {
      if (rv) {
        this.applyReview(rv);
        this.isLoading.set(false);
      } else {
        // Fallback to admin reviews list if single endpoint unavailable
        this.estateService.getAdminReviews().pipe(catchError(() => of([]))).subscribe(list => {
          const found = (list || []).find(r => r.id === id) || null;
          if (!found) {
            this.errorMsg.set('Avis introuvable.');
          } else {
            this.applyReview(found);
          }
          this.isLoading.set(false);
        });
      }
    });
  }

  private applyReview(rv: Review): void {
    this.review.set(rv);
    this.editRating = rv.rating || 5;
    this.editComment = rv.comment || '';
  }

  saveChanges(): void {
    const rv = this.review();
    if (!rv || this.isSaving()) return;
    if (!this.editComment.trim()) {
      this.notice.set({ type: 'error', text: 'Le commentaire ne peut pas être vide.' });
      return;
    }
    this.isSaving.set(true);
    this.notice.set(null);

    this.estateService.updateReview(rv.id, {
      rating: Number(this.editRating),
      comment: this.editComment.trim()
    }).subscribe({
      next: (updated) => {
        this.isSaving.set(false);
        this.review.set({ ...rv, ...updated });
        this.notice.set({ type: 'success', text: 'Avis mis à jour avec succès.' });
      },
      error: (err) => {
        this.isSaving.set(false);
        this.notice.set({
          type: 'error',
          text: err?.error?.detail || err?.error?.error || 'Impossible de modifier cet avis.'
        });
      }
    });
  }

  deleteReview(): void {
    const rv = this.review();
    if (!rv || this.isDeleting()) return;
    if (!confirm(`Supprimer définitivement l'avis de "${rv.name}" ?`)) return;

    this.isDeleting.set(true);
    this.estateService.deleteAdminReview(rv.id).subscribe({
      next: () => {
        this.router.navigate(['/app-admin/reviews']);
      },
      error: () => {
        this.isDeleting.set(false);
        this.notice.set({ type: 'error', text: 'Erreur lors de la suppression.' });
      }
    });
  }

  formatDate(d?: string): string {
    if (!d) return '–';
    return new Date(d).toLocaleDateString('fr-FR', {
      day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  goBack(): void {
    this.router.navigate(['/app-admin/reviews']);
  }
}
