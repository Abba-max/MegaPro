import { Component, OnInit, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import {
  LucideAngularModule,
  Activity, Clock, Eye, Award, Globe, Search, RotateCw,
  Users, Home, Calendar, Star, Smartphone, Monitor, Tablet,
  ChevronRight, ArrowLeft, X, CheckCircle, AlertCircle, Info, MapPin
} from 'lucide-angular';
import { EstateService, getAbsoluteUrl } from '../../services/estate.service';
import { catchError, of, Subscription } from 'rxjs';
import {
  AnalyticsTab, VALID_ANALYTICS_TABS,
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
  readonly ActivityIcon   = Activity;
  readonly ClockIcon      = Clock;
  readonly EyeIcon        = Eye;
  readonly AwardIcon      = Award;
  readonly GlobeIcon      = Globe;
  readonly SearchIcon     = Search;
  readonly RotateCwIcon   = RotateCw;
  readonly UsersIcon      = Users;
  readonly HomeIcon       = Home;
  readonly CalendarIcon   = Calendar;
  readonly StarIcon       = Star;
  readonly SmartphoneIcon = Smartphone;
  readonly MonitorIcon    = Monitor;
  readonly TabletIcon     = Tablet;
  readonly ChevronIcon    = ChevronRight;
  readonly BackIcon       = ArrowLeft;
  readonly XIcon          = X;
  readonly CheckIcon      = CheckCircle;
  readonly AlertIcon      = AlertCircle;
  readonly InfoIcon       = Info;
  readonly MapPinIcon     = MapPin;

  activeTab = signal<AnalyticsTab>('live');
  period = signal<'today' | '7d' | '30d' | 'all'>('30d');
  historyViewMode = signal<'stream' | 'by_user'>('stream');

  // Filters for History stream
  actorFilter = signal('all');
  eventFilter = signal('all');
  estateFilter = signal('');
  searchQuery = '';
  private searchTimer?: any;

  isLoading = signal(true);
  isRefreshing = signal(false);
  hasError = signal(false);

  // Backend Payload
  kpis: any = {};
  plainSummary: any = {};
  liveNow: any[] = [];
  usersSummary: any[] = [];
  interestingEstates: any[] = [];
  bestEstates: any[] = [];
  allEstatesList: { id: number; name: string }[] = [];
  searchInsights: any = { total_searches: 0, top_filters: [], recent_queries: [], detailed_searches: [] };
  visitorBreakdown: any = {
    by_device: { mobile: 0, desktop: 0, tablet: 0 },
    by_actor: { anonymous: 0, student: 0, owner: 0, admin: 0 },
    by_os: [],
    by_browser: [],
    top_pages: [],
    time_slots: [],
    daily_traffic: []
  };
  recentSessions: any[] = [];
  activityFeed: any[] = [];

  maxSlotCount = 1;
  maxPageViews = 1;

  // Journey Drawer
  journeyOpen = signal(false);
  journeyLoading = signal(false);
  journeyData = signal<any | null>(null);

  private routeSub?: Subscription;
  private pollTimer?: any;

  // Bind pure helpers for template
  readonly getDeviceIcon = resolveDeviceIcon;
  readonly getDeviceLabel = resolveDeviceLabel;
  readonly getRoleClass = resolveRoleClass;
  readonly getEventStyle = resolveEventStyle;
  readonly relTime = formatRelativeFr;
  readonly exactDate = formatExactFr;
  readonly fcfa = formatFcfa;

  constructor(
    private estateService: EstateService,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.routeSub = this.route.queryParams.subscribe(params => {
      const t = params['tab'] as AnalyticsTab;
      if (t && VALID_ANALYTICS_TABS.includes(t)) {
        this.activeTab.set(t);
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

  selectTab(tab: AnalyticsTab): void {
    this.activeTab.set(tab);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  setPeriod(p: 'today' | '7d' | '30d' | 'all'): void {
    if (this.period() === p) return;
    this.period.set(p);
    this.load(true);
  }

  onFilterChange(): void {
    this.load(true);
  }

  onSearchInput(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.load(true), 350);
  }

  resetFilters(): void {
    this.actorFilter.set('all');
    this.eventFilter.set('all');
    this.estateFilter.set('');
    this.searchQuery = '';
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

        this.kpis = data.kpis || {};
        this.plainSummary = data.plain_summary || {};
        this.liveNow = data.live_now || [];
        this.usersSummary = data.users_activity_summary || [];
        this.interestingEstates = (data.top_interesting_estates || []).map((e: any) => ({
          ...e, image: getAbsoluteUrl(e.image, 320)
        }));
        this.bestEstates = (data.best_choice_estates || []).map((e: any) => ({
          ...e, image: getAbsoluteUrl(e.image, 320)
        }));
        this.allEstatesList = data.all_estates_list || [];
        this.searchInsights = data.search_insights || { total_searches: 0, top_filters: [], recent_queries: [], detailed_searches: [] };
        this.visitorBreakdown = data.visitor_breakdown || this.visitorBreakdown;
        this.recentSessions = data.recent_sessions || [];
        this.activityFeed = data.activity_feed || [];

        const slots = this.visitorBreakdown?.time_slots || [];
        this.maxSlotCount = Math.max(1, ...slots.map((s: any) => s.count || 0));
        const pages = this.visitorBreakdown?.top_pages || [];
        this.maxPageViews = Math.max(1, ...pages.map((p: any) => p.views || 0));
      });
  }

  openJourney(sessionKey?: string | null, userId?: number | null): void {
    if (!sessionKey && !userId) return;
    this.journeyOpen.set(true);
    this.journeyLoading.set(true);
    this.journeyData.set(null);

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
    const d = this.visitorBreakdown?.by_device || {};
    const tot = (d.mobile || 0) + (d.desktop || 0) + (d.tablet || 0);
    return tot ? Math.round(((d[type] || 0) / tot) * 100) : 0;
  }

  actorPct(type: 'anonymous' | 'student' | 'owner' | 'admin'): number {
    const a = this.visitorBreakdown?.by_actor || {};
    const tot = (a.anonymous || 0) + (a.student || 0) + (a.owner || 0) + (a.admin || 0);
    return tot ? Math.round(((a[type] || 0) / tot) * 100) : 0;
  }

  slotPct(cnt: number): number {
    return cnt ? Math.max(6, Math.round((cnt / this.maxSlotCount) * 100)) : 0;
  }

  pagePct(views: number): number {
    return views ? Math.max(6, Math.round((views / this.maxPageViews) * 100)) : 0;
  }

  scorePct(pts: number, max: number): number {
    return max ? Math.min(100, Math.round((pts / max) * 100)) : 0;
  }
}
