import { Component, OnInit, signal } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { LucideAngularModule, BarChart3, Users, Home, Star, Calendar, Loader, Globe, Activity } from 'lucide-angular';
import { EstateService } from '../../services/estate.service';
import { catchError, forkJoin, of } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { PaginationComponent } from '../../components/pagination/pagination.component';

@Component({
  selector: 'app-admin-reports',
  standalone: true,
  imports: [CommonModule, DatePipe, LucideAngularModule, TranslateModule, PaginationComponent],
  templateUrl: './admin-reports.component.html',
  styleUrl: './admin-reports.component.css'
})
export class AdminReportsComponent implements OnInit {
  readonly BarChartIcon = BarChart3;
  readonly UsersIcon    = Users;
  readonly HomeIcon     = Home;
  readonly StarIcon     = Star;
  readonly CalendarIcon = Calendar;
  readonly LoaderIcon   = Loader;
  readonly GlobeIcon    = Globe;
  readonly ActivityIcon = Activity;

  isLoading = signal(true);
  data      = signal<any | null>(null);
  analytics = signal<any | null>(null);
  chartMax  = signal(1);
  activityPage = 1;
  readonly activityPageSize = 10;

  get pagedActivities(): any[] {
    const list = this.data()?.recent_activities || [];
    const start = (this.activityPage - 1) * this.activityPageSize;
    return list.slice(start, start + this.activityPageSize);
  }

  constructor(private estateService: EstateService) {}

  ngOnInit(): void {
    forkJoin({
      stats: this.estateService.getAdminStats().pipe(catchError(() => of(null))),
      analytics: this.estateService.getAdminAnalytics({ period: '30d' }).pipe(catchError(() => of(null))),
    }).subscribe(({ stats, analytics }) => {
      this.data.set(stats);
      this.analytics.set(analytics);
      const vals = (stats?.monthly_orders || []).map((m: any) => m.value);
      this.chartMax.set(Math.max(...vals, 1));
      this.isLoading.set(false);
    });
  }

  getBarHeight(value: number): number {
    return Math.round((value / this.chartMax()) * 100);
  }

  getAvgOrders(): string {
    const d = this.data();
    if (!d || !d.monthly_orders?.length) return '–';
    const total = d.monthly_orders.reduce((acc: number, m: any) => acc + m.value, 0);
    return (total / d.monthly_orders.length).toFixed(1);
  }

  getPeakMonth(): string {
    const d = this.data();
    if (!d || !d.monthly_orders?.length) return '–';
    const peak = d.monthly_orders.reduce((a: any, b: any) => (a.value > b.value ? a : b));
    return `${peak.month} (${peak.value})`;
  }

  // ── Audience Donut Segments (SVG stroke-dasharray on r=42, C=263.89) ───────
  get audienceSegments(): { label: string; count: number; pct: number; color: string; dash: string; offset: number }[] {
    const byActor = this.analytics()?.visitor_breakdown?.by_actor || {};
    const items = [
      { label: 'Visiteurs anonymes', count: Number(byActor.anonymous || 0), color: '#64748B' },
      { label: 'Étudiants',          count: Number(byActor.student || 0),   color: '#2563EB' },
      { label: 'Bailleurs',          count: Number(byActor.owner || 0),     color: '#10B981' },
      { label: 'Admins',             count: Number(byActor.admin || 0),     color: '#8B5CF6' },
    ];
    const total = items.reduce((s, i) => s + i.count, 0);
    const C = 263.89;
    let acc = 0;
    return items.map(it => {
      const pct = total > 0 ? Math.round((it.count / total) * 100) : 0;
      const len = total > 0 ? (it.count / total) * C : 0;
      const seg = {
        ...it,
        pct,
        dash: `${len.toFixed(1)} ${(C - len).toFixed(1)}`,
        offset: -acc
      };
      acc += len;
      return seg;
    });
  }

  get totalAudienceCount(): number {
    return this.audienceSegments.reduce((s, i) => s + i.count, 0);
  }

  get deviceBars(): { label: string; count: number; pct: number; color: string }[] {
    const d = this.analytics()?.visitor_breakdown?.by_device || {};
    const items = [
      { label: 'Mobile',     count: Number(d.mobile || 0),  color: '#2563EB' },
      { label: 'Ordinateur', count: Number(d.desktop || 0), color: '#0F172A' },
      { label: 'Tablette',   count: Number(d.tablet || 0),  color: '#10B981' },
    ];
    const tot = items.reduce((s, i) => s + i.count, 0);
    return items.map(i => ({ ...i, pct: tot > 0 ? Math.round((i.count / tot) * 100) : 0 }));
  }

  // ── 14-Day Activity SVG Line & Area Points ─────────────────────────────────
  get dailyTraffic(): any[] {
    return this.analytics()?.visitor_breakdown?.daily_traffic || [];
  }

  get trafficPolyline(): string {
    const list = this.dailyTraffic;
    if (!list.length) return '';
    const maxV = Math.max(1, ...list.map(d => Math.max(d.actions || 0, d.views || 0)));
    const w = 520;
    const h = 130;
    const padX = 12;
    const padY = 12;
    const step = list.length > 1 ? (w - padX * 2) / (list.length - 1) : 0;
    return list.map((d, i) => {
      const val = Math.max(d.actions || 0, d.views || 0);
      const x = padX + i * step;
      const y = h - padY - ((val / maxV) * (h - padY * 2));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  }

  get trafficAreaPath(): string {
    const pts = this.trafficPolyline;
    if (!pts) return '';
    const list = this.dailyTraffic;
    const w = 520;
    const h = 130;
    const padX = 12;
    const padY = 12;
    const lastX = list.length > 1 ? w - padX : padX;
    return `M ${padX},${h - padY} L ${pts} L ${lastX},${h - padY} Z`;
  }

  // ── Conversion Funnel ──────────────────────────────────────────────────────
  get conversionFunnel(): { label: string; count: number; pct: number; color: string }[] {
    const k = this.analytics()?.kpis || {};
    const views = Number(k.total_estate_views || 0);
    const contacts = Number(k.total_inquiries || 0);
    const bookings = Number(this.data()?.total_orders || k.total_bookings || 0);
    const maxVal = Math.max(1, views, contacts, bookings);
    return [
      { label: 'Consultations de cités', count: views,    pct: Math.round((views / maxVal) * 100),    color: '#2563EB' },
      { label: 'Prises de contact / Chat', count: contacts, pct: Math.round((contacts / maxVal) * 100), color: '#F59E0B' },
      { label: 'Demandes de réservation',  count: bookings, pct: Math.round((bookings / maxVal) * 100), color: '#10B981' },
    ];
  }

  // ── Reservation Statuses ───────────────────────────────────────────────────
  get reservationStatuses(): { label: string; count: number; pct: number; color: string }[] {
    const rb = this.data()?.reservation_breakdown || {};
    const items = [
      { label: 'Acceptées',          count: Number(rb.accepted || 0), color: '#10B981' },
      { label: 'En attente',         count: Number(rb.pending || 0),  color: '#F59E0B' },
      { label: 'Refusées / Annulées', count: Number(rb.rejected || 0), color: '#EF4444' },
    ];
    const tot = items.reduce((s, i) => s + i.count, 0);
    return items.map(i => ({ ...i, pct: tot > 0 ? Math.round((i.count / tot) * 100) : 0 }));
  }

  // ── Review Stars Distribution ──────────────────────────────────────────────
  get reviewBars(): { star: number; count: number; pct: number }[] {
    const rb = this.data()?.review_breakdown || {};
    const tot = Number(this.data()?.total_reviews || 0);
    return [5, 4, 3, 2, 1].map(star => {
      const count = Number(rb[String(star)] || 0);
      return { star, count, pct: tot > 0 ? Math.round((count / tot) * 100) : 0 };
    });
  }

  // ── Top Estates by Interest ────────────────────────────────────────────────
  get topEstates(): { name: string; views: number; score: number; pct: number }[] {
    const list = (this.analytics()?.top_interesting_estates || []).slice(0, 5);
    const maxV = Math.max(1, ...list.map((e: any) => Number(e.views_count || 0)));
    return list.map((e: any) => ({
      name: e.name,
      views: Number(e.views_count || 0),
      score: Number(e.score_total || 0),
      pct: Math.round((Number(e.views_count || 0) / maxV) * 100)
    }));
  }
}
