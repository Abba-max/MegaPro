import { Component, OnInit, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import {
  LucideAngularModule,
  Users, Home, Calendar, Star, Activity, FileText, Ban,
  RotateCw, ChevronRight, ShieldCheck, TrendingUp, Eye,
  Award, Smartphone, Monitor, Tablet, Search, MapPin,
  MessageSquare, LogIn, UserPlus, Clock, ArrowUpRight,
  X, CheckCircle, Filter, Globe, Heart, Compass
} from 'lucide-angular';
import { EstateService, getAbsoluteUrl } from '../../services/estate.service';
import { catchError, of, Subscription } from 'rxjs';

export type OverviewTab = 'overview' | 'activity' | 'hostels' | 'visitors';

export interface StatCard {
  id: string;
  title: string;
  subtitle: string;
  value: string;
  trend: string;
  icon: any;
  iconColor: string;
  badgeBg: string;
  actionTab?: OverviewTab;
  link?: string;
}

@Component({
  selector: 'app-admin-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, TranslateModule, RouterModule],
  templateUrl: './admin-overview.component.html',
  styleUrl: './admin-overview.component.css'
})
export class AdminOverviewComponent implements OnInit, OnDestroy {
  readonly RotateCwIcon     = RotateCw;
  readonly ChevronRightIcon = ChevronRight;
  readonly ArrowUpRightIcon = ArrowUpRight;
  readonly EyeIcon          = Eye;
  readonly AwardIcon        = Award;
  readonly UsersIcon        = Users;
  readonly HomeIcon         = Home;
  readonly CalendarIcon     = Calendar;
  readonly StarIcon         = Star;
  readonly ActivityIcon     = Activity;
  readonly SmartphoneIcon   = Smartphone;
  readonly MonitorIcon      = Monitor;
  readonly TabletIcon       = Tablet;
  readonly SearchIcon       = Search;
  readonly MapPinIcon       = MapPin;
  readonly MessageIcon      = MessageSquare;
  readonly ClockIcon        = Clock;
  readonly XIcon            = X;
  readonly CheckIcon        = CheckCircle;
  readonly FilterIcon       = Filter;
  readonly GlobeIcon        = Globe;
  readonly ShieldIcon       = ShieldCheck;

  activeTab = signal<OverviewTab>('overview');
  period = signal<'today' | '7d' | '30d' | 'all'>('30d');

  // Activity stream filters
  actorFilter = signal<string>('all');
  eventFilter = signal<string>('all');
  estateFilter = signal<string>('');
  searchQuery = '';
  private searchDebounce?: any;

  isLoading = signal(true);
  isRefreshing = signal(false);
  hasError = signal(false);

  // Analytics payload
  kpis: any = {};
  stats: StatCard[] = [];
  liveNow: any[] = [];
  topInterestingEstates: any[] = [];
  bestChoiceEstates: any[] = [];
  allEstatesList: { id: number; name: string }[] = [];
  searchInsights: { top_filters: { name: string; count: number }[]; recent_queries: string[] } = {
    top_filters: [],
    recent_queries: []
  };
  visitorBreakdown: any = {
    by_device: { mobile: 0, desktop: 0, tablet: 0 },
    by_actor: { anonymous: 0, student: 0, owner: 0, admin: 0 },
    daily_traffic: []
  };
  recentSessions: any[] = [];
  activityFeed: any[] = [];

  maxDailyViews = 1;
  maxInterestScore = 1;

  // Visitor Journey Drawer
  journeyOpen = signal(false);
  journeyLoading = signal(false);
  journeyData = signal<any | null>(null);

  shortcuts = [
    {
      title: 'État du Système',
      description: 'Supervisez la BDD et la présence',
      link: '/app-admin/monitoring',
      icon: Activity,
      color: '#2563EB',
      bg: '#EFF6FF'
    },
    {
      title: 'Journaux d’Audit',
      description: 'Sécurité, connexions & actions',
      link: '/app-admin/logs',
      icon: FileText,
      color: '#7C3AED',
      bg: '#F5F3FF'
    },
    {
      title: 'Modération de Mots',
      description: 'Filtres anti-fraude messagerie',
      link: '/app-admin/banned-words',
      icon: Ban,
      color: '#DC2626',
      bg: '#FEF2F2'
    },
    {
      title: 'Gestion Utilisateurs',
      description: 'Bailleurs, étudiants et comptes',
      link: '/app-admin/users',
      icon: Users,
      color: '#059669',
      bg: '#ECFDF5'
    }
  ];

  private routeSub?: Subscription;
  private pollInterval?: any;

  constructor(
    private estateService: EstateService,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.routeSub = this.route.queryParams.subscribe(params => {
      const t = params['tab'] as OverviewTab;
      if (t && ['overview', 'activity', 'hostels', 'visitors'].includes(t)) {
        this.activeTab.set(t);
      } else if (!params['tab']) {
        this.activeTab.set('overview');
      }
    });

    this.load(false);

    // Auto-refresh live activity every 30s when page is visible
    this.pollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && !this.journeyOpen()) {
        this.load(true);
      }
    }, 30000);
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    if (this.pollInterval) clearInterval(this.pollInterval);
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
  }

  selectTab(tab: OverviewTab): void {
    this.activeTab.set(tab);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: tab === 'overview' ? { tab: null } : { tab },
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
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    this.searchDebounce = setTimeout(() => this.load(true), 350);
  }

  resetActivityFilters(): void {
    this.actorFilter.set('all');
    this.eventFilter.set('all');
    this.estateFilter.set('');
    this.searchQuery = '';
    this.load(true);
  }

  load(silent = false): void {
    if (!silent) {
      this.isLoading.set(true);
    } else {
      this.isRefreshing.set(true);
    }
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
        this.liveNow = data.live_now || [];
        this.topInterestingEstates = (data.top_interesting_estates || []).map((e: any) => ({
          ...e,
          image: getAbsoluteUrl(e.image, 300)
        }));
        this.bestChoiceEstates = (data.best_choice_estates || []).map((e: any) => ({
          ...e,
          image: getAbsoluteUrl(e.image, 300)
        }));
        this.allEstatesList = data.all_estates_list || [];
        this.searchInsights = data.search_insights || { top_filters: [], recent_queries: [] };
        this.visitorBreakdown = data.visitor_breakdown || this.visitorBreakdown;
        this.recentSessions = data.recent_sessions || [];
        this.activityFeed = data.activity_feed || [];

        const traffic = this.visitorBreakdown?.daily_traffic || [];
        this.maxDailyViews = Math.max(1, ...traffic.map((d: any) => Math.max(d.views || 0, d.actions || 0)));
        this.maxInterestScore = Math.max(1, ...this.topInterestingEstates.map(e => e.interest_score || 0));

        this.buildKpiCards();
      });
  }

  private buildKpiCards(): void {
    const k = this.kpis;
    this.stats = [
      {
        id: 'visitors',
        title: 'Visiteurs Uniques',
        subtitle: `${k.today_visitors ?? 0} aujourd'hui`,
        value: String(k.unique_visitors ?? 0),
        trend: 'Audience',
        icon: Globe,
        iconColor: '#0284C7',
        badgeBg: '#E0F2FE',
        actionTab: 'visitors'
      },
      {
        id: 'views',
        title: 'Pages & Cités Vues',
        subtitle: `${k.total_estate_views ?? 0} vues de cités`,
        value: String(k.total_page_views ?? 0),
        trend: 'Intérêt',
        icon: Eye,
        iconColor: '#2563EB',
        badgeBg: '#EFF6FF',
        actionTab: 'hostels'
      },
      {
        id: 'users',
        title: 'Inscrits',
        subtitle: `${k.students_count ?? 0} étud. · ${k.owners_count ?? 0} baill.`,
        value: String(k.total_users ?? 0),
        trend: 'Comptes',
        icon: Users,
        iconColor: '#059669',
        badgeBg: '#ECFDF5',
        link: '/app-admin/users'
      },
      {
        id: 'estates',
        title: 'Cités & Logements',
        subtitle: `${k.published_estates ?? 0} publiée(s)`,
        value: String(k.total_estates ?? 0),
        trend: 'Offre',
        icon: Home,
        iconColor: '#0D9488',
        badgeBg: '#CCFBF1',
        link: '/app-admin/logements'
      },
      {
        id: 'bookings',
        title: 'Réservations',
        subtitle: `${k.total_inquiries ?? 0} discussions/contacts`,
        value: String(k.total_bookings ?? 0),
        trend: 'Demandes',
        icon: Calendar,
        iconColor: '#D97706',
        badgeBg: '#FFFBEB',
        link: '/app-admin/bookings'
      },
      {
        id: 'reviews',
        title: 'Avis & Notes',
        subtitle: 'Retours vérifiés',
        value: String(k.total_reviews ?? 0),
        trend: 'Avis',
        icon: Star,
        iconColor: '#7C3AED',
        badgeBg: '#F5F3FF',
        link: '/app-admin/reviews'
      }
    ];
  }

  onKpiClick(card: StatCard): void {
    if (card.actionTab) {
      this.selectTab(card.actionTab);
    } else if (card.link) {
      this.router.navigateByUrl(card.link);
    }
  }

  openVisitorJourney(sessionKey?: string | null, userId?: number | null): void {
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

  closeVisitorJourney(): void {
    this.journeyOpen.set(false);
    this.journeyData.set(null);
  }

  barHeightPct(val: number): number {
    return Math.max(8, Math.round((val / this.maxDailyViews) * 100));
  }

  interestWidthPct(score: number): number {
    if (!score) return 6;
    return Math.max(8, Math.min(100, Math.round((score / this.maxInterestScore) * 100)));
  }

  devicePct(type: 'mobile' | 'desktop' | 'tablet'): number {
    const d = this.visitorBreakdown?.by_device || {};
    const tot = (d.mobile || 0) + (d.desktop || 0) + (d.tablet || 0);
    if (!tot) return 0;
    return Math.round(((d[type] || 0) / tot) * 100);
  }

  actorPct(type: 'anonymous' | 'student' | 'owner' | 'admin'): number {
    const a = this.visitorBreakdown?.by_actor || {};
    const tot = (a.anonymous || 0) + (a.student || 0) + (a.owner || 0) + (a.admin || 0);
    if (!tot) return 0;
    return Math.round(((a[type] || 0) / tot) * 100);
  }

  getDeviceIcon(device: string): any {
    if (device === 'mobile') return Smartphone;
    if (device === 'tablet') return Tablet;
    return Monitor;
  }

  getDeviceLabel(device: string): string {
    if (device === 'mobile') return 'Téléphone';
    if (device === 'tablet') return 'Tablette';
    return 'Ordinateur';
  }

  getEventStyle(type: string): { icon: any; color: string; bg: string; tag: string } {
    if (type === 'estate_view' || type === 'room_view') {
      return { icon: Eye, color: '#2563EB', bg: '#EFF6FF', tag: 'Consultation cité' };
    }
    if (type === 'search' || type === 'map_explore') {
      return { icon: Search, color: '#0284C7', bg: '#E0F2FE', tag: 'Recherche' };
    }
    if (type?.startsWith('booking_')) {
      return { icon: Calendar, color: '#D97706', bg: '#FFFBEB', tag: 'Réservation' };
    }
    if (type === 'contact_click' || type === 'contact_submit' || type === 'message_start' || type === 'message_send') {
      return { icon: MessageSquare, color: '#059669', bg: '#ECFDF5', tag: 'Contact / Message' };
    }
    if (type === 'review_created' || type === 'review_liked') {
      return { icon: Star, color: '#7C3AED', bg: '#F5F3FF', tag: 'Avis' };
    }
    if (type === 'favorite_add') {
      return { icon: Heart, color: '#E11D48', bg: '#FFF1F2', tag: 'Coup de cœur' };
    }
    if (type === 'auth_signup') {
      return { icon: UserPlus, color: '#059669', bg: '#ECFDF5', tag: 'Inscription' };
    }
    if (type?.startsWith('auth_')) {
      return { icon: LogIn, color: '#475569', bg: '#F1F5F9', tag: 'Connexion' };
    }
    if (type?.startsWith('estate_')) {
      return { icon: Home, color: '#0D9488', bg: '#CCFBF1', tag: 'Publication cité' };
    }
    return { icon: Compass, color: '#64748B', bg: '#F1F5F9', tag: 'Navigation' };
  }

  getRoleClass(role: string): string {
    const r = (role || '').toLowerCase();
    if (r.includes('étudiant') || r.includes('student')) return 'role-student';
    if (r.includes('bailleur') || r.includes('owner')) return 'role-owner';
    if (r.includes('admin')) return 'role-admin';
    return 'role-visitor';
  }

  formatRelativeTime(iso: string): string {
    if (!iso) return '';
    try {
      const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
      if (diffSec < 45) return 'À l’instant';
      if (diffSec < 3600) return `Il y a ${Math.floor(diffSec / 60)} min`;
      if (diffSec < 86400) return `Il y a ${Math.floor(diffSec / 3600)} h`;
      const days = Math.floor(diffSec / 86400);
      if (days === 1) return 'Hier';
      if (days < 7) return `Il y a ${days} j`;
      return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
    } catch {
      return iso;
    }
  }

  formatExactDate(iso: string): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('fr-FR', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch {
      return iso;
    }
  }

  formatPrice(price: number): string {
    if (!price) return 'Sur demande';
    return price.toLocaleString('fr-FR') + ' FCFA';
  }
}
