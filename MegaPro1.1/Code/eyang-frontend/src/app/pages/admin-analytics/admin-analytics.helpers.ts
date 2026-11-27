import {
  Eye, Search, Calendar, MessageSquare, Star, Heart,
  UserPlus, LogIn, Home, Compass, Smartphone, Tablet, Monitor
} from 'lucide-angular';

export type AnalyticsModule = 'activity' | 'hostels' | 'visitors';

export type ActivitySubTab = 'live' | 'history' | 'users';
export type HostelsSubTab  = 'interest' | 'best' | 'searches';
export type VisitorsSubTab = 'list' | 'stats';
export type AnySubTab      = ActivitySubTab | HostelsSubTab | VisitorsSubTab;

export interface ModuleConfig {
  id: AnalyticsModule;
  label: string;
  subTabs: { id: AnySubTab; label: string; hint: string }[];
}

export const ANALYTICS_MODULES: ModuleConfig[] = [
  {
    id: 'activity',
    label: 'Activités',
    subTabs: [
      { id: 'live',    label: 'En direct',          hint: 'Personnes actives sur la plateforme durant les 15 dernières minutes.' },
      { id: 'history', label: 'Journal d’actions',  hint: 'Historique chronologique simple de qui a fait quoi (visiteurs et inscrits).' },
      { id: 'users',   label: 'Par utilisateur',    hint: 'Résumé clair des actions cumulées pour chaque compte inscrit.' }
    ]
  },
  {
    id: 'hostels',
    label: 'Cités & Choix',
    subTabs: [
      { id: 'interest', label: 'Intérêt des cités',    hint: 'Quelles cités attirent le plus de vues, de contacts et de réservations.' },
      { id: 'best',     label: 'Meilleurs choix',      hint: 'Classement qualité sur 100 basé sur les avis, équipements et réservations.' },
      { id: 'searches', label: 'Recherches & besoins', hint: 'Critères, équipements et mots-clés recherchés par les étudiants.' }
    ]
  },
  {
    id: 'visitors',
    label: 'Visiteurs',
    subTabs: [
      { id: 'list',  label: 'Fiches visiteurs',       hint: 'Liste complète des visiteurs anonymes et connectés avec accès à leur parcours.' },
      { id: 'stats', label: 'Appareils & habitudes',  hint: 'Répartition par téléphone/ordinateur, heures de visite et pages populaires.' }
    ]
  }
];

export interface PageSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  startItem: number;
  endItem: number;
  pages: number[];
}

export function paginateList<T>(source: T[], page: number, pageSize: number): PageSlice<T> {
  const total = source?.length || 0;
  const safeSize = Math.max(1, pageSize || 8);
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(Math.max(1, page || 1), totalPages);
  const startIdx = (safePage - 1) * safeSize;
  const items = (source || []).slice(startIdx, startIdx + safeSize);

  const pages: number[] = [];
  const startP = Math.max(1, safePage - 2);
  const endP = Math.min(totalPages, startP + 4);
  for (let p = Math.max(1, endP - 4); p <= endP; p++) {
    pages.push(p);
  }

  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
    startItem: total === 0 ? 0 : startIdx + 1,
    endItem: Math.min(total, startIdx + items.length),
    pages
  };
}

/** Map legacy ?tab=... query param to (module, subTab) */
export function resolveTabRoute(tabParam?: string | null): { mod: AnalyticsModule; sub: AnySubTab } {
  switch (tabParam) {
    case 'live':     return { mod: 'activity', sub: 'live' };
    case 'history':  return { mod: 'activity', sub: 'history' };
    case 'users':    return { mod: 'activity', sub: 'users' };
    case 'interest': return { mod: 'hostels',  sub: 'interest' };
    case 'best':     return { mod: 'hostels',  sub: 'best' };
    case 'searches': return { mod: 'hostels',  sub: 'searches' };
    case 'visitors':
    case 'list':     return { mod: 'visitors', sub: 'list' };
    case 'stats':    return { mod: 'visitors', sub: 'stats' };
    default:         return { mod: 'activity', sub: 'history' };
  }
}

export function resolveDeviceIcon(device: string): any {
  if (device === 'mobile') return Smartphone;
  if (device === 'tablet') return Tablet;
  return Monitor;
}

export function resolveDeviceLabel(device: string): string {
  if (device === 'mobile') return 'Téléphone';
  if (device === 'tablet') return 'Tablette';
  return 'Ordinateur';
}

export function resolveRoleClass(role: string): string {
  const r = (role || '').toLowerCase();
  if (r.includes('étudiant') || r.includes('student')) return 'role-student';
  if (r.includes('bailleur') || r.includes('owner')) return 'role-owner';
  if (r.includes('admin')) return 'role-admin';
  return 'role-visitor';
}

export function resolveEventStyle(type: string): { icon: any; color: string; bg: string; tag: string } {
  if (type === 'estate_view') return { icon: Eye, color: '#2563EB', bg: '#EFF6FF', tag: 'Vue cité' };
  if (type === 'room_view')   return { icon: Home, color: '#0284C7', bg: '#E0F2FE', tag: 'Chambre' };
  if (type === 'search' || type === 'map_explore') return { icon: Search, color: '#0D9488', bg: '#CCFBF1', tag: 'Recherche' };
  if (type?.startsWith('booking_')) return { icon: Calendar, color: '#D97706', bg: '#FFFBEB', tag: 'Réservation' };
  if (type === 'contact_click' || type === 'contact_submit' || type === 'message_start' || type === 'message_send') {
    return { icon: MessageSquare, color: '#059669', bg: '#ECFDF5', tag: 'Message' };
  }
  if (type === 'review_created' || type === 'review_liked') return { icon: Star, color: '#7C3AED', bg: '#F5F3FF', tag: 'Avis' };
  if (type === 'favorite_add') return { icon: Heart, color: '#E11D48', bg: '#FFF1F2', tag: 'Favori' };
  if (type === 'auth_signup')  return { icon: UserPlus, color: '#059669', bg: '#ECFDF5', tag: 'Inscription' };
  if (type?.startsWith('auth_')) return { icon: LogIn, color: '#475569', bg: '#F1F5F9', tag: 'Connexion' };
  if (type?.startsWith('estate_')) return { icon: Home, color: '#0D9488', bg: '#CCFBF1', tag: 'Cité' };
  return { icon: Compass, color: '#64748B', bg: '#F1F5F9', tag: 'Visite' };
}

export function formatRelativeFr(iso: string): string {
  if (!iso) return '—';
  try {
    const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 45) return 'À l’instant';
    if (sec < 3600) return `Il y a ${Math.floor(sec / 60)} min`;
    if (sec < 86400) return `Il y a ${Math.floor(sec / 3600)} h`;
    const days = Math.floor(sec / 86400);
    if (days === 1) return 'Hier';
    if (days < 7) return `Il y a ${days} j`;
    return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  } catch {
    return iso;
  }
}

export function formatExactFr(iso: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('fr-FR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export function formatFcfa(price: number): string {
  if (!price) return '—';
  return `${price.toLocaleString('fr-FR')} FCFA`;
}
