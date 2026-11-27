import { Component, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import {
  LucideAngularModule,
  Activity, Building2, Globe, Search, RotateCw, Home,
  ChevronLeft, ChevronRight, ArrowLeft, X
} from 'lucide-angular';
import { EstateService, getAbsoluteUrl } from '../../services/estate.service';
import { catchError, of, Subscription } from 'rxjs';
import {
  AnalyticsModule, AnySubTab, ANALYTICS_MODULES, ModuleConfig,
  paginateList, PageSlice, resolveTabRoute,
  resolveDeviceIcon, resolveDeviceLabel, resolveRoleClass,
  resolveEventStyle, formatRelativeFr, formatExactFr, formatFcfa
} from './admin-analytics.helpers';

@Component({
  selector: 'app-admin-analytics',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, RouterModule],
  templateUrl: './admin-analytics.component.html',
  styleUrl: './admin-analytics.component.css'
})
export class AdminAnalyticsComponent implements OnInit, OnDestroy {
  readonly ActivityIcon = Activity;
  readonly HostelsIcon  = Building2;
  readonly VisitorsIcon = Globe;
  readonly SearchIcon   = Search;
  readonly RotateCwIcon = RotateCw;
  readonly HomeIcon     = Home;
  readonly PrevIcon     = ChevronLeft;
  readonly NextIcon     = ChevronRight;
  readonly BackIcon     = ArrowLeft;
  readonly XIcon        = X;

  readonly modules = ANALYTICS_MODULES;

  activeModule = signal<AnalyticsModule>('activity');
  activeSubTab = signal<AnySubTab>('history');
  period       = signal<'today' | '7d' | '30d' | 'all'>('30d');

  // Universal pagination state
  currentPage = signal(1);
  pageSize    = signal(6);
  drawerPage  = signal(1);
  readonly drawerPageSize = 8;

  // Filters for Journal d'actions
  actorFilter  = signal('all');
  eventFilter  = signal('all');
  estateFilter = signal('');
  searchQuery  = '';
  private searchTimer?: any;

  isLoading    = signal(true);
  isRefreshing = signal(false);
  hasError     = signal(false);

  // Raw data signals for reactive pagination
  kpis               = signal<any>({});
  plainSummary       = signal<any>({});
  liveNow            = signal<any[]>([]);
  activityFeed       = signal<any[]>([]);
  usersSummary       = signal<any[]>([]);
  interestingEstates = signal<any[]>([]);
  bestEstates        = signal<any[]>([]);
  allEstatesList     = signal<{ id: number; name: string }[]>([]);
  searchInsights     = signal<any>({ total_searches: 0, top_filters: [], recent_queries: [], detailed_searches: [] });
  visitorBreakdown   = signal<any>({
    by_device: { mobile: 0, desktop: 0, tablet: 0 },
    by_actor: { anonymous: 0, student: 0, owner: 0, admin: 0 },
    by_os: [], by_browser: [], top_pages: [], time_slots: [], daily_traffic: []
  });
  recentSessions     = signal<any[]>([]);

  // Paginated slices for every sub-module
  pagedLive        = computed<PageSlice<any>>(() => paginateList(this.liveNow(), this.currentPage(), this.pageSize()));
  pagedHistory     = computed<PageSlice<any>>(() => paginateList(this.activityFeed(), this.currentPage(), this.pageSize()));
  pagedUsers       = computed<PageSlice<any>>(() => paginateList(this.usersSummary(), this.currentPage(), this.pageSize()));
  pagedInterest    = computed<PageSlice<any>>(() => paginateList(this.interestingEstates(), this.currentPage(), this.pageSize()));
  pagedBest        = computed<PageSlice<any>>(() => paginateList(this.bestEstates(), this.currentPage(), this.pageSize()));
  pagedSearches    = computed<PageSlice<any>>(() => paginateList(this.searchInsights()?.detailed_searches || [], this.currentPage(), this.pageSize()));
  pagedVisitors    = computed<PageSlice<any>>(() => paginateList(this.recentSessions(), this.currentPage(), this.pageSize()));
  pagedTopPages    = computed<PageSlice<any>>(() => paginateList(this.visitorBreakdown()?.top_pages || [], this.currentPage(), this.pageSize()));

  // Journey Drawer
  journeyOpen    = signal(false);
  journeyLoading = signal(false);
  journeyData    = signal<any | null>(null);
  pagedTimeline  = computed<PageSlice<any>>(() =>
    paginateList(this.journeyData()?.timeline || [], this.drawerPage(), this.drawerPageSize)
  );

  currentModuleConfig = computed<ModuleConfig>(() =>
    this.modules.find(m => m.id === this.activeModule()) || this.modules[0]
  );

  currentSubHint = computed<string>(() => {
    const sub = this.currentModuleConfig().subTabs.find(s => s.id === this.activeSubTab());
    return sub?.hint || '';
  });

  private routeSub?: Subscription;
  private pollTimer?: any;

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
      if (params['tab']) {
        const mapped = resolveTabRoute(params['tab']);
        this.activeModule.set(mapped.mod);
        this.activeSubTab.set(mapped.sub);
        this.currentPage.set(1);
      }
    });

    this.load(false);

    this.pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && !this.journeyOpen()) {
        this.load(true);
      }
    }, 30000);
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  selectModule(modId: AnalyticsModule): void {
    const cfg = this.modules.find(m => m.id === modId);
    if (!cfg) return;
    this.activeModule.set(modId);
    const firstSub = cfg.subTabs[0].id;
    this.activeSubTab.set(firstSub);
    this.currentPage.set(1);
    this.syncUrl(firstSub);
  }

  selectSubTab(subId: AnySubTab): void {
    this.activeSubTab.set(subId);
    this.currentPage.set(1);
    this.syncUrl(subId);
  }

  private syncUrl(tabKey: string): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tabKey },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  goToPage(p: number, totalPages: number): void {
    if (p >= 1 && p <= totalPages) {
      this.currentPage.set(p);
    }
  }

  onPageSizeChange(newSize: number): void {
    this.pageSize.set(Number(newSize) || 6);
    this.currentPage.set(1);
  }

  goToDrawerPage(p: number, totalPages: number): void {
    if (p >= 1 && p <= totalPages) {
      this.drawerPage.set(p);
    }
  }

  setPeriod(p: 'today' | '7d' | '30d' | 'all'): void {
    if (this.period() === p) return;
    this.period.set(p);
    this.currentPage.set(1);
    this.load(true);
  }

  onFilterChange(): void {
    this.currentPage.set(1);
    this.load(true);
  }

  onSearchInput(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.currentPage.set(1);
      this.load(true);
    }, 350);
  }

  resetFilters(): void {
    this.actorFilter.set('all');
    this.eventFilter.set('all');
    this.estateFilter.set('');
    this.searchQuery = '';
    this.currentPage.set(1);
    this.load(true);
  }

  load(silent = false): void {
    if (!silent) this.isLoading.set(true);
    else this.isRefreshing.set(true);
    this.hasError.set(false);

    this.estateService.getAdminAnalytics({
      period: this.period(),
      actor_filter: this.actorFilter(),
      event_filter: this.eventFilter(),
      estate_id: this.estateFilter(),
      q: this.searchQuery.trim()
    })
      .pipe(catchError(() => {
        if (!silent) this.hasError.set(true);
        return of(null);
      }))
      .subscribe(data => {
        this.isLoading.set(false);
        this.isRefreshing.set(false);
        if (!data) return;

        this.kpis.set(data.kpis || {});
        this.plainSummary.set(data.plain_summary || {});
        this.liveNow.set(data.live_now || []);
        this.usersSummary.set(data.users_activity_summary || []);
        this.interestingEstates.set((data.top_interesting_estates || []).map((e: any) => ({
          ...e, image: getAbsoluteUrl(e.image, 280)
        })));
        this.bestEstates.set((data.best_choice_estates || []).map((e: any) => ({
          ...e, image: getAbsoluteUrl(e.image, 280)
        })));
        this.allEstatesList.set(data.all_estates_list || []);
        this.searchInsights.set(data.search_insights || { total_searches: 0, top_filters: [], recent_queries: [], detailed_searches: [] });
        this.visitorBreakdown.set(data.visitor_breakdown || this.visitorBreakdown());
        this.recentSessions.set(data.recent_sessions || []);
        this.activityFeed.set(data.activity_feed || []);
      });
  }

  openJourney(sessionKey?: string | null, userId?: number | null): void {
    if (!sessionKey && !userId) return;
    this.journeyOpen.set(true);
    this.journeyLoading.set(true);
    this.journeyData.set(null);
    this.drawerPage.set(1);

    this.estateService.getVisitorJourney({ session_key: sessionKey, user_id: userId })
      .pipe(catchError(() => of(null)))
      .subscribe(res => {
        this.journeyLoading.set(false);
        this.journeyData.set(res);
      });
  }

  closeJourney(): void {
    this.journeyOpen.set(false);
    this.journeyData.set(null);
  }

  devicePct(type: 'mobile' | 'desktop' | 'tablet'): number {
    const d = this.visitorBreakdown()?.by_device || {};
    const tot = (d.mobile || 0) + (d.desktop || 0) + (d.tablet || 0);
    return tot ? Math.round(((d[type] || 0) / tot) * 100) : 0;
  }

  actorPct(type: 'anonymous' | 'student' | 'owner'): number {
    const a = this.visitorBreakdown()?.by_actor || {};
    const tot = (a.anonymous || 0) + (a.student || 0) + (a.owner || 0) + (a.admin || 0);
    return tot ? Math.round(((a[type] || 0) / tot) * 100) : 0;
  }

  slotPct(cnt: number): number {
    const slots = this.visitorBreakdown()?.time_slots || [];
    const mx = Math.max(1, ...slots.map((s: any) => s.count || 0));
    return cnt ? Math.max(6, Math.round((cnt / mx) * 100)) : 0;
  }

  scorePct(pts: number, max: number): number {
    return max ? Math.min(100, Math.round((pts / max) * 100)) : 0;
  }

  moduleBadgeCount(modId: AnalyticsModule): number {
    if (modId === 'activity') return this.activityFeed().length;
    if (modId === 'hostels')  return this.interestingEstates().length;
    return this.kpis()?.unique_visitors || 0;
  }
}
