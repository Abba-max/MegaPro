import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  Users,
  Home,
  Calendar,
  Star,
  Activity,
  FileText,
  Ban,
  RotateCw,
  ChevronRight,
  ShieldCheck,
  TrendingUp,
  CreditCard,
  Sparkles,
  ArrowUpRight
} from 'lucide-angular';
import { EstateService } from '../../services/estate.service';
import { catchError, of } from 'rxjs';

export interface StatCard {
  id: string;
  title: string;
  subtitle: string;
  value: string;
  trend: string;
  icon: any;
  iconColor: string;
  badgeBg: string;
  link: string;
}

export interface DashboardActivity {
  type: string;
  title: string;
  subtitle: string;
  date: string;
  icon: any;
  iconColor: string;
}

export interface ShortcutItem {
  title: string;
  description: string;
  link: string;
  icon: any;
  color: string;
  bg: string;
}

interface MonthBar {
  month: string;
  value: number;
}

@Component({
  selector: 'app-admin-overview',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, TranslateModule, RouterModule],
  templateUrl: './admin-overview.component.html',
  styleUrl: './admin-overview.component.css'
})
export class AdminOverviewComponent implements OnInit {
  readonly RotateCwIcon = RotateCw;
  readonly ChevronRightIcon = ChevronRight;
  readonly ArrowUpRightIcon = ArrowUpRight;
  readonly SparklesIcon = Sparkles;
  readonly TrendingUpIcon = TrendingUp;
  readonly ActivityIcon = Activity;

  isLoading = signal(true);
  hasError = signal(false);

  stats: StatCard[] = [];
  recentActivities: DashboardActivity[] = [];
  monthlyReservations: MonthBar[] = [];
  maxMonthValue = 1;

  pendingPaymentsCount = 0;
  pendingVerificationsCount = 0;

  shortcuts: ShortcutItem[] = [
    {
      title: 'État du Système',
      description: 'Supervisez l’état de la BDD et des services',
      link: '/app-admin/monitoring',
      icon: Activity,
      color: '#2563EB',
      bg: '#EFF6FF'
    },
    {
      title: 'Journaux d’Audit',
      description: 'Logs de connexions, sécurité & actions',
      link: '/app-admin/logs',
      icon: FileText,
      color: '#7C3AED',
      bg: '#F5F3FF'
    },
    {
      title: 'Modération de Mots',
      description: 'Termes interdits, règles & filtres',
      link: '/app-admin/banned-words',
      icon: Ban,
      color: '#DC2626',
      bg: '#FEF2F2'
    },
    {
      title: 'Gestion Utilisateurs',
      description: 'Bailleurs, étudiants et administrateurs',
      link: '/app-admin/users',
      icon: Users,
      color: '#059669',
      bg: '#ECFDF5'
    }
  ];

  constructor(private estateService: EstateService) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.hasError.set(false);

    this.estateService.getAdminStats()
      .pipe(catchError(() => {
        this.hasError.set(true);
        return of(null);
      }))
      .subscribe(data => {
        this.isLoading.set(false);
        if (!data) return;

        this.pendingPaymentsCount = data.pending_payments ?? 0;
        this.pendingVerificationsCount = data.pending_verifications ?? 0;

        this.stats = [
          {
            id: 'users',
            title: 'Utilisateurs',
            subtitle: 'Comptes enregistrés',
            value: String(data.total_users ?? 0),
            trend: 'Inscrits',
            icon: Users,
            iconColor: '#2563EB',
            badgeBg: '#EFF6FF',
            link: '/app-admin/users'
          },
          {
            id: 'estates',
            title: 'Cités & Logements',
            subtitle: 'Hébergements en ligne',
            value: String(data.total_estates ?? 0),
            trend: 'Actifs',
            icon: Home,
            iconColor: '#059669',
            badgeBg: '#ECFDF5',
            link: '/app-admin/logements'
          },
          {
            id: 'bookings',
            title: 'Réservations',
            subtitle: 'Demandes totales',
            value: String(data.total_orders ?? 0),
            trend: 'Demandes',
            icon: Calendar,
            iconColor: '#D97706',
            badgeBg: '#FFFBEB',
            link: '/app-admin/bookings'
          },
          {
            id: 'reviews',
            title: 'Avis & Remarques',
            subtitle: 'Retours étudiants',
            value: String(data.total_reviews ?? 0),
            trend: 'Avis reçus',
            icon: Star,
            iconColor: '#7C3AED',
            badgeBg: '#F5F3FF',
            link: '/app-admin/reviews'
          }
        ];

        this.recentActivities = (data.recent_activities ?? []).map((a: any) => ({
          type: a.type,
          title: a.title,
          subtitle: a.subtitle || '',
          date: this.formatDate(a.created_at),
          icon: a.type === 'order' ? Calendar : Star,
          iconColor: a.type === 'order' ? '#D97706' : '#7C3AED'
        }));

        this.monthlyReservations = (data.monthly_orders ?? []).map((m: any) => ({
          month: m.month,
          value: m.value ?? 0
        }));
        this.maxMonthValue = Math.max(1, ...this.monthlyReservations.map(m => m.value));
      });
  }

  barHeightPct(value: number): number {
    return Math.max(8, Math.round((value / this.maxMonthValue) * 100));
  }

  private formatDate(iso: string): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return iso;
    }
  }
}
