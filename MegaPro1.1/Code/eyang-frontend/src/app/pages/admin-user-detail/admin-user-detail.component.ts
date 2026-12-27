import { Component, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  ArrowLeft, User, Mail, Phone, Calendar, ShieldCheck,
  ToggleLeft, ToggleRight, Clock, Home, Search, Globe, Star, Loader, Pencil
} from 'lucide-angular';
import { EstateService, AdminUser, Reservation } from '../../services/estate.service';
import { PaginationComponent } from '../../components/pagination/pagination.component';
import { catchError, forkJoin, of } from 'rxjs';
import { formatExactFr, formatRelativeFr, resolveEventStyle } from '../admin-analytics/admin-analytics.helpers';

export type UserDetailTab = 'timeline' | 'bookings' | 'estates' | 'sessions';

@Component({
  selector: 'app-admin-user-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule, PaginationComponent],
  templateUrl: './admin-user-detail.component.html',
  styleUrl: './admin-user-detail.component.css'
})
export class AdminUserDetailComponent implements OnInit {
  readonly BackIcon    = ArrowLeft;
  readonly UserIcon    = User;
  readonly MailIcon    = Mail;
  readonly PhoneIcon   = Phone;
  readonly CalIcon     = Calendar;
  readonly ShieldIcon  = ShieldCheck;
  readonly OnIcon      = ToggleRight;
  readonly OffIcon     = ToggleLeft;
  readonly ClockIcon   = Clock;
  readonly HomeIcon    = Home;
  readonly SearchIcon  = Search;
  readonly GlobeIcon   = Globe;
  readonly StarIcon    = Star;
  readonly LoaderIcon  = Loader;
  readonly EditIcon    = Pencil;

  readonly relTime   = formatRelativeFr;
  readonly exactDate = formatExactFr;
  readonly evStyle   = resolveEventStyle;

  isLoading  = signal(true);
  isUpdating = signal(false);
  errorMsg   = signal('');
  notice     = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  user         = signal<AdminUser | null>(null);
  journey      = signal<any | null>(null);
  userBookings = signal<Reservation[]>([]);
  activeTab    = signal<UserDetailTab>('timeline');

  typeFilter = signal('all');
  searchText = signal('');

  readonly pageSize = 10;
  timelinePage = signal(1);
  bookingsPage = signal(1);
  estatesPage  = signal(1);
  searchesPage = signal(1);
  reviewsPage  = signal(1);
  sessionsPage = signal(1);

  filteredTimeline = computed<any[]>(() => {
    const raw = this.journey()?.timeline || [];
    const tf = this.typeFilter();
    const q = this.searchText().trim().toLowerCase();
    return raw.filter((t: any) => {
      if (tf === 'estate_view' && !['estate_view', 'room_view', 'favorite_add'].includes(t.event_type)) return false;
      if (tf === 'search' && !['search', 'map_explore'].includes(t.event_type)) return false;
      if (tf === 'booking' && !t.event_type?.startsWith('booking_')) return false;
      if (tf === 'contact' && !['contact_click', 'contact_submit', 'message_start', 'message_send'].includes(t.event_type)) return false;
      if (tf === 'review' && !['review_created', 'review_liked'].includes(t.event_type)) return false;
      if (q && !(
        (t.action_label || '').toLowerCase().includes(q) ||
        (t.estate_name || '').toLowerCase().includes(q) ||
        (t.path || '').toLowerCase().includes(q)
      )) return false;
      return true;
    });
  });

  pagedTimeline = computed<any[]>(() => this.slicePage(this.filteredTimeline(), this.timelinePage()));
  pagedBookings = computed<Reservation[]>(() => this.slicePage(this.userBookings(), this.bookingsPage()));
  pagedEstates  = computed<any[]>(() => this.slicePage(this.journey()?.interested_estates || [], this.estatesPage()));
  pagedSearches = computed<any[]>(() => this.slicePage(this.journey()?.searches_made || [], this.searchesPage()));
  pagedReviews  = computed<any[]>(() => this.slicePage(this.journey()?.reviews_made || [], this.reviewsPage()));
  pagedSessions = computed<any[]>(() => this.slicePage(this.journey()?.sessions || [], this.sessionsPage()));

  onSearchChange(val: string): void {
    this.searchText.set(val);
    this.timelinePage.set(1);
  }

  onTypeFilterChange(val: string): void {
    this.typeFilter.set(val);
    this.timelinePage.set(1);
  }

  private slicePage<T>(list: T[], page: number): T[] {
    const start = (Math.max(1, page) - 1) * this.pageSize;
    return list.slice(start, start + this.pageSize);
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private estateService: EstateService
  ) {}

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!id) {
      this.errorMsg.set('Identifiant utilisateur invalide.');
      this.isLoading.set(false);
      return;
    }

    forkJoin({
      users: this.estateService.getAdminUsers().pipe(catchError(() => of([]))),
      journey: this.estateService.getVisitorJourney({ user_id: id }).pipe(catchError(() => of(null))),
      bookings: this.estateService.getUnifiedReservations('admin').pipe(catchError(() => of([]))),
    }).subscribe(({ users, journey, bookings }) => {
      const found = (users || []).find(u => u.id === id) || null;
      if (!found && !journey?.profile) {
        this.errorMsg.set('Utilisateur introuvable.');
      } else {
        this.user.set(found);
        this.journey.set(journey);
        const uEmail = (found?.email || journey?.profile?.email || '').toLowerCase();
        const uName = (found?.name || journey?.profile?.name || '').toLowerCase();
        this.userBookings.set(
          (bookings || []).filter(b =>
            (b as any).user === id ||
            (uEmail && (b.client_email || '').toLowerCase() === uEmail) ||
            (uName && (b.client_name || '').toLowerCase() === uName)
          )
        );
      }
      this.isLoading.set(false);
    });
  }

  get initials(): string {
    const nm = this.user()?.name || this.journey()?.profile?.name || 'U';
    return nm.split(/\s+/).map((w: string) => w[0]).join('').slice(0, 2).toUpperCase();
  }

  roleLabel(type?: string): string {
    const m: Record<string, string> = {
      Admin: 'Administrateur',
      Owner: 'Bailleur / Propriétaire',
      Proprietaire: 'Bailleur / Propriétaire',
      Student: 'Étudiant',
      Parent: 'Parent',
    };
    return (type && m[type]) || type || 'Utilisateur';
  }

  toggleStatus(): void {
    const u = this.user();
    if (!u || this.isUpdating()) return;
    this.isUpdating.set(true);
    this.estateService.toggleUser(u.id).subscribe({
      next: (res) => {
        this.isUpdating.set(false);
        this.user.set({ ...u, active: res.active });
        this.flash('success', res.active ? 'Compte activé.' : 'Compte suspendu.');
      },
      error: () => {
        this.isUpdating.set(false);
        this.flash('error', 'Impossible de modifier le statut.');
      }
    });
  }

  verifyOwner(): void {
    const u = this.user();
    if (!u || this.isUpdating()) return;
    this.isUpdating.set(true);
    this.estateService.verifyOwner(u.id, 'approve').subscribe({
      next: () => {
        this.isUpdating.set(false);
        this.flash('success', 'Bailleur vérifié.');
      },
      error: () => {
        this.isUpdating.set(false);
        this.flash('error', 'Erreur lors de la vérification.');
      }
    });
  }

  goBack(): void {
    this.router.navigate(['/app-admin/users']);
  }

  editUser(): void {
    const u = this.user();
    if (u) {
      this.router.navigate(['/app-admin/users', u.id, 'edit']);
    }
  }

  openBooking(b: Reservation): void {
    this.router.navigate(['/app-admin/bookings', b.id], {
      queryParams: b.is_legacy ? { legacy: '1' } : undefined
    });
  }

  private flash(type: 'success' | 'error', text: string): void {
    this.notice.set({ type, text });
    setTimeout(() => { if (this.notice()?.text === text) this.notice.set(null); }, 4500);
  }
}
