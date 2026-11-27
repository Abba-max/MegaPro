import {
  Eye, Search, Calendar, MessageSquare, Star, Heart,
  UserPlus, LogIn, Home, Compass, Smartphone, Tablet, Monitor
} from 'lucide-angular';

export type AnalyticsTab = 'live' | 'history' | 'interest' | 'best' | 'visitors' | 'searches';

export const VALID_ANALYTICS_TABS: AnalyticsTab[] = [
  'live', 'history', 'interest', 'best', 'visitors', 'searches'
];

export function resolveDeviceIcon(device: string): any {
  if (device === 'mobile') return Smartphone;
  if (device === 'tablet') return Tablet;
  return Monitor;
}

export function resolveDeviceLabel(device: string): string {
  if (device === 'mobile') return 'Téléphone mobile';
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
  if (type === 'estate_view') {
    return { icon: Eye, color: '#2563EB', bg: '#EFF6FF', tag: 'Consultation de cité' };
  }
  if (type === 'room_view') {
    return { icon: Home, color: '#0284C7', bg: '#E0F2FE', tag: 'Inspection de chambre' };
  }
  if (type === 'search' || type === 'map_explore') {
    return { icon: Search, color: '#0D9488', bg: '#CCFBF1', tag: 'Recherche / Carte' };
  }
  if (type?.startsWith('booking_')) {
    return { icon: Calendar, color: '#D97706', bg: '#FFFBEB', tag: 'Réservation' };
  }
  if (type === 'contact_click' || type === 'contact_submit' || type === 'message_start' || type === 'message_send') {
    return { icon: MessageSquare, color: '#059669', bg: '#ECFDF5', tag: 'Contact / Message' };
  }
  if (type === 'review_created' || type === 'review_liked') {
    return { icon: Star, color: '#7C3AED', bg: '#F5F3FF', tag: 'Avis étudiant' };
  }
  if (type === 'favorite_add') {
    return { icon: Heart, color: '#E11D48', bg: '#FFF1F2', tag: 'Favori' };
  }
  if (type === 'auth_signup') {
    return { icon: UserPlus, color: '#059669', bg: '#ECFDF5', tag: 'Inscription' };
  }
  if (type?.startsWith('auth_')) {
    return { icon: LogIn, color: '#475569', bg: '#F1F5F9', tag: 'Connexion' };
  }
  if (type?.startsWith('estate_')) {
    return { icon: Home, color: '#0D9488', bg: '#CCFBF1', tag: 'Gestion cité' };
  }
  return { icon: Compass, color: '#64748B', bg: '#F1F5F9', tag: 'Navigation' };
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
    if (days < 7) return `Il y a ${days} jours`;
    return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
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
  if (!price) return 'Prix non défini';
  return `${price.toLocaleString('fr-FR')} FCFA`;
}
