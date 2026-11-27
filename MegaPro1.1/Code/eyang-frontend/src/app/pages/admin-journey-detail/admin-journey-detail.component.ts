import { Component, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import {
  LucideAngularModule,
  ArrowLeft, RotateCw, Search, ChevronLeft, ChevronRight, Home, Clock, Eye, Globe
} from 'lucide-angular';
import { EstateService, getAbsoluteUrl } from '../../services/estate.service';
import { catchError, of, Subscription } from 'rxjs';
import {
  paginateList, PageSlice,
  resolveDeviceIcon, resolveDeviceLabel, resolveRoleClass,
  resolveEventStyle, formatRelativeFr, formatExactFr, formatFcfa
} from '../admin-analytics/admin-analytics.helpers';

export type JourneyDetailTab = 'timeline' | 'estates' | 'engagements' | 'sessions';

@Component({
  selector: 'app-admin-journey-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, RouterModule],
  templateUrl: './admin-journey-detail.component.html',
  styleUrl: './admin-journey-detail.component.css'
})
export class AdminJourneyDetailComponent implements OnInit, OnDestroy {
  readonly BackIcon     = ArrowLeft;
  readonly RotateCwIcon = RotateCw;
  readonly SearchIcon   = Search;
  readonly PrevIcon     = ChevronLeft;
  readonly NextIcon     = ChevronRight;
  readonly HomeIcon     = Home;
  readonly ClockIcon    = Clock;
  readonly EyeIcon      = Eye;
  readonly GlobeIcon    = Globe;

  sessionKey = signal<string | null>(null);
  userId     = signal<number | null>(null);
  fromTab    = signal<string>('history');

  activeTab   = signal<JourneyDetailTab>('timeline');
  currentPage = signal(1);
  pageSize    = signal(10);

  // Filters inside timeline
  typeFilter = signal('all');
  searchText = signal('');

  isLoading = signal(true);
  hasError  = signal(false);

  profile           = signal<any | null>(null);
  interestedEstates = signal<any[]>([]);
  searchesMade      = signal<any[]>([]);
  bookingsList      = signal<any[]>([]);
  inquiriesList     = signal<any[]>([]);
  reviewsList       = signal<any[]>([]);
  sessionsHistory   = signal<any[]>([]);
  rawTimeline       = signal<any[]>([]);

  // Filtered timeline
  filteredTimeline = computed<any[]>(() => {
    let list = this.rawTimeline();
    const tf = this.typeFilter();
    const q = this.searchText().trim().toLowerCase();

    if (tf === 'estate_view') {
      list = list.filter(t => ['estate_view', 'room_view', 'favorite_add'].includes(t.event_type));
    } else if (tf === 'search') {
      list = list.filter(t => ['search', 'map_explore'].includes(t.event_type));
    } else if (tf === 'booking') {
      list = list.filter(t => t.event_type?.startsWith('booking_'));
    } else if (tf === 'contact') {
      list = list.filter(t => ['contact_click', 'contact_submit', 'message_start', 'message_send'].includes(t.event_type));
    } else if (tf === 'review') {
      list = list.filter(t => ['review_created', 'review_liked'].includes(t.event_type));
    } else if (tf === 'auth') {
      list = list.filter(t => t.event_type?.startsWith('auth_'));
    } else if (tf === 'page_view') {
      list = list.filter(t => t.event_type === 'page_view');
    }

    if (q) {
      list = list.filter(t =>
        (t.action_label || '').toLowerCase().includes(q) ||
        (t.estate_name || '').toLowerCase().includes(q) ||
        (t.path || '').toLowerCase().includes(q)
      );
    }
    return list;
  });

  // Combined concrete engagements (searches + bookings + inquiries + reviews)
  allEngagements = computed<any[]>(() => {
    const items: any[] = [];
    for (const b of this.bookingsList()) {
      items.push({
        category: 'Réservation',
        color: '#D97706',
        bg: '#FFFBEB',
        title: `${b.kind} — ${b.estate_name} (${b.room_name})`,
        detail: `Statut : ${b.status}${b.total_price ? ' · ' + formatFcfa(b.total_price) : ''}`,
        estate_id: b.estate_id,
        created_at: b.created_at
      });
    }
    for (const inq of this.inquiriesList()) {
      items.push({
        category: 'Message / Contact',
        color: '#059669',
        bg: '#ECFDF5',
        title: `${inq.kind} — ${inq.estate_name}`,
        detail: `${inq.messages_count} message(s) échangé(s)`,
        estate_id: inq.estate_id,
        created_at: inq.created_at
      });
    }
    for (const rev of this.reviewsList()) {
      items.push({
        category: 'Avis publié',
        color: '#7C3AED',
        bg: '#F5F3FF',
        title: `Note ${rev.rating}/5 sur « ${rev.estate_name} »`,
        detail: rev.comment,
        estate_id: rev.estate_id,
        created_at: rev.created_at
      });
    }
    for (const s of this.searchesMade()) {
      const parts: string[] = [];
      if (s.query) parts.push(`Mot-clé « ${s.query} »`);
      if (s.filters?.length) parts.push(`Critères : ${s.filters.join(', ')}`);
      items.push({
        category: 'Recherche',
        color: '#0D9488',
        bg: '#CCFBF1',
        title: parts.join(' · ') || 'Recherche sur le catalogue',
        detail: `Page : ${s.path || '/'}`,
        estate_id: null,
        created_at: s.created_at
      });
    }
    return items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  });

  // Paginated slices for every sub-tab
  pagedTimeline    = computed<PageSlice<any>>(() => paginateList(this.filteredTimeline(), this.currentPage(), this.pageSize()));
  pagedEstates     = computed<PageSlice<any>>(() => paginateList(this.interestedEstates(), this.currentPage(), this.pageSize()));
  pagedEngagements = computed<PageSlice<any>>(() => paginateList(this.allEngagements(), this.currentPage(), this.pageSize()));
  pagedSessions    = computed<PageSlice<any>>(() => paginateList(this.sessionsHistory(), this.currentPage(), this.pageSize()));

  private routeSub?: Subscription;

  readonly getDeviceIcon  = resolveDeviceIcon;
  readonly getDeviceLabel = resolveDeviceLabel;
  readonly getRoleClass   = resolveRoleClass;
  readonly getEventStyle  = resolveEventStyle;
  readonly relTime        = formatRelativeFr;
  readonly exactDate      = formatExactFr;
  readonly fcfa           = formatFcfa;

  constructor(
    private estateService: EstateService,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.routeSub = this.route.queryParams.subscribe(params => {
      this.sessionKey.set(params['session_key'] || null);
      this.userId.set(params['user_id'] ? Number(params['user_id']) : null);
      if (params['from_tab']) {
        this.fromTab.set(params['from_tab']);
      }
      this.load();
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
  }

  load(): void {
    const sk = this.sessionKey();
    const uid = this.userId();
    if (!sk && !uid) {
      this.hasError.set(true);
      this.isLoading.set(false);
      return;
    }

    this.isLoading.set(true);
    this.hasError.set(false);

    this.estateService.getVisitorJourney({ session_key: sk, user_id: uid })
      .pipe(catchError(() => {
        this.hasError.set(true);
        return of(null);
      }))
      .subscribe(data => {
        this.isLoading.set(false);
        if (!data) return;

        this.profile.set(data.profile || null);
        this.interestedEstates.set((data.interested_estates || []).map((e: any) => ({
          ...e, image: getAbsoluteUrl(e.image, 260)
        })));
        this.searchesMade.set(data.searches_made || []);
        this.bookingsList.set(data.concrete_actions?.bookings || []);
        this.inquiriesList.set(data.concrete_actions?.inquiries || []);
        this.reviewsList.set(data.concrete_actions?.reviews || []);
        this.sessionsHistory.set(data.sessions_history || []);
        this.rawTimeline.set(data.timeline || []);
      });
  }

  selectTab(t: JourneyDetailTab): void {
    this.activeTab.set(t);
    this.currentPage.set(1);
  }

  onFilterUpdate(): void {
    this.currentPage.set(1);
  }

  resetTimelineFilters(): void {
    this.typeFilter.set('all');
    this.searchText.set('');
    this.currentPage.set(1);
  }

  goToPage(p: number, totalPages: number): void {
    if (p >= 1 && p <= totalPages) {
      this.currentPage.set(p);
    }
  }

  onPageSizeChange(sz: number): void {
    this.pageSize.set(Number(sz) || 10);
    this.currentPage.set(1);
  }

  goBack(): void {
    this.router.navigate(['/app-admin/analytics'], {
      queryParams: { tab: this.fromTab() }
    });
  }
}
