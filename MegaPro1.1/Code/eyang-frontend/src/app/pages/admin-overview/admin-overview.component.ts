import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  Users, Home, Calendar, Globe, Activity, FileText, Ban,
  RotateCw, ChevronRight, ArrowUpRight, Eye, Award, Search, Clock, Plus, ShieldCheck
} from 'lucide-angular';
import { EstateService } from '../../services/estate.service';
import { catchError, of } from 'rxjs';

export interface OverviewKpiCard {
  title: string;
  value: string;
  subtitle: string;
  tag: string;
  icon: any;
  color: string;
  bg: string;
  link: string;
  queryParams?: Record<string, string>;
}

@Component({
  selector: 'app-admin-overview',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, RouterModule],
  templateUrl: './admin-overview.component.html',
  styleUrl: './admin-overview.component.css'
})
export class AdminOverviewComponent implements OnInit {
  readonly RotateCwIcon     = RotateCw;
  readonly ChevronRightIcon = ChevronRight;
  readonly ArrowUpRightIcon = ArrowUpRight;
  readonly ActivityIcon     = Activity;
  readonly PlusIcon         = Plus;

  isLoading = signal(true);
  hasError  = signal(false);

  kpis: any = {};
  plainSummary = '';
  cards: OverviewKpiCard[] = [];
  dailyTraffic: any[] = [];
  recentHighlights: any[] = [];
  maxTraffic = 1;

  analyticsHubLinks = [
    { label: 'Activités en direct & Journal', desc: 'Qui fait quoi maintenant et tout l’historique', tab: 'history', icon: Clock, color: '#2563EB', bg: '#EFF6FF' },
    { label: 'Cités & Meilleurs choix', desc: 'Intérêt des cités, score /100 & recherches', tab: 'interest', icon: Award, color: '#D97706', bg: '#FFFBEB' },
    { label: 'Visiteurs & Parcours', desc: 'Fiches visiteurs, appareils et habitudes', tab: 'list', icon: Globe, color: '#0284C7', bg: '#E0F2FE' }
  ];

  shortcuts = [
    { title: 'Ajouter une cité', desc: 'Créer un logement pas à pas', link: '/app-admin/logements/new', icon: Plus, color: '#2563EB', bg: '#EFF6FF' },
    { title: 'Gérer les logements', desc: 'Catalogue, statuts & éditions', link: '/app-admin/logements', icon: Home, color: '#0284C7', bg: '#E0F2FE' },
    { title: 'Réservations', desc: 'Valider paiements & demandes', link: '/app-admin/bookings', icon: Calendar, color: '#D97706', bg: '#FFFBEB' },
    { title: 'Vérifications', desc: 'Approuver cités & bailleurs', link: '/app-admin/verification', icon: ShieldCheck, color: '#059669', bg: '#ECFDF5' }
  ];

  systemShortcuts = [
    { title: 'Utilisateurs', desc: 'Comptes étudiants & bailleurs', link: '/app-admin/users', icon: Users, color: '#059669', bg: '#ECFDF5' },
    { title: 'État du Système', desc: 'Santé serveur & base de données', link: '/app-admin/monitoring', icon: Activity, color: '#2563EB', bg: '#EFF6FF' },
    { title: 'Journaux Sécurité', desc: 'Connexions & audit technique', link: '/app-admin/logs', icon: FileText, color: '#7C3AED', bg: '#F5F3FF' },
    { title: 'Mots Interdits', desc: 'Modération de la messagerie', link: '/app-admin/banned-words', icon: Ban, color: '#DC2626', bg: '#FEF2F2' }
  ];

  constructor(private estateService: EstateService) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.hasError.set(false);

    this.estateService.getAdminAnalytics({ period: '30d' })
      .pipe(catchError(() => {
        this.hasError.set(true);
        return of(null);
      }))
      .subscribe(data => {
        this.isLoading.set(false);
        if (!data) return;

        const k = data.kpis || {};
        this.kpis = k;
        this.plainSummary = data.plain_summary?.audience || '';

        this.cards = [
          {
            title: 'Visiteurs (30 jours)',
            value: String(k.unique_visitors ?? 0),
            subtitle: `${k.today_visitors ?? 0} visiteur(s) aujourd’hui`,
            tag: `${k.active_now?.total ?? 0} en direct`,
            icon: Globe,
            color: '#0284C7',
            bg: '#E0F2FE',
            link: '/app-admin/analytics',
            queryParams: { tab: 'visitors' }
          },
          {
            title: 'Utilisateurs Inscrits',
            value: String(k.total_users ?? 0),
            subtitle: `${k.students_count ?? 0} étudiant(s) · ${k.owners_count ?? 0} bailleur(s)`,
            tag: 'Comptes actifs',
            icon: Users,
            color: '#059669',
            bg: '#ECFDF5',
            link: '/app-admin/users'
          },
          {
            title: 'Cités & Logements',
            value: String(k.total_estates ?? 0),
            subtitle: `${k.total_estate_views ?? 0} consultation(s) de cités`,
            tag: `${k.published_estates ?? 0} publiée(s)`,
            icon: Home,
            color: '#2563EB',
            bg: '#EFF6FF',
            link: '/app-admin/logements'
          },
          {
            title: 'Réservations & Avis',
            value: String(k.total_bookings ?? 0),
            subtitle: `${k.total_reviews ?? 0} avis · ${k.total_inquiries ?? 0} contact(s)`,
            tag: 'Demandes',
            icon: Calendar,
            color: '#D97706',
            bg: '#FFFBEB',
            link: '/app-admin/bookings'
          }
        ];

        this.dailyTraffic = data.visitor_breakdown?.daily_traffic || [];
        this.maxTraffic = Math.max(1, ...this.dailyTraffic.map((d: any) => Math.max(d.actions || 0, d.views || 0)));
        this.recentHighlights = (data.activity_feed || []).slice(0, 5);
      });
  }

  barPct(val: number): number {
    return Math.max(8, Math.round((val / this.maxTraffic) * 100));
  }

  relTime(iso: string): string {
    if (!iso) return '';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 60) return 'À l’instant';
    if (sec < 3600) return `Il y a ${Math.floor(sec / 60)} min`;
    if (sec < 86400) return `Il y a ${Math.floor(sec / 3600)} h`;
    return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  }
}
