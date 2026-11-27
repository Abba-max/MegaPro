import { Injectable, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { Subscription } from 'rxjs';
import { environment } from '../../environments/environment';

export function getOrCreateVisitorId(): string {
  const KEY = 'eyang_vid';
  try {
    let vid = localStorage.getItem(KEY);
    if (!vid || vid.length < 10) {
      const rand = Math.random().toString(36).substring(2, 10);
      const ts = Date.now().toString(36);
      vid = `v-${ts}-${rand}`;
      localStorage.setItem(KEY, vid);
    }
    return vid;
  } catch {
    return `v-mem-${Math.random().toString(36).substring(2, 12)}`;
  }
}

export interface TrackEventPayload {
  event_type: string;
  action_label?: string;
  path?: string;
  referrer?: string;
  estate_id?: number | null;
  room_category_id?: number | null;
  metadata?: Record<string, any>;
}

@Injectable({ providedIn: 'root' })
export class ActivityTrackerService implements OnDestroy {
  private readonly trackUrl = `${environment.apiUrl}/activity/track/`;
  private initialized = false;
  private routerSub?: Subscription;
  private heartbeatTimer?: any;
  private searchTimer?: any;
  private lastTrackedPath = '';

  constructor(private http: HttpClient, private router: Router) {}

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    // Initial page load
    setTimeout(() => {
      this.handleRouteVisit(this.router.url || window.location.pathname || '/');
    }, 350);

    // Subsequent SPA navigations
    this.routerSub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(ev => {
        this.handleRouteVisit(ev.urlAfterRedirects || ev.url);
      });

    // Heartbeat every 60s when tab is active to keep "En direct" accurate
    this.heartbeatTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        const cur = this.router.url || '/';
        if (!cur.startsWith('/app-admin')) {
          this.send({
            event_type: cur.startsWith('/map-search') ? 'map_explore' : 'page_view',
            path: cur,
            metadata: { heartbeat: true }
          });
        }
      }
    }, 60000);
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  private handleRouteVisit(url: string): void {
    if (!url || url.startsWith('/app-admin')) return;
    if (url === this.lastTrackedPath) return;
    this.lastTrackedPath = url;

    if (url.startsWith('/map-search')) {
      this.send({
        event_type: 'map_explore',
        action_label: 'Exploration des cités sur la carte interactive',
        path: url,
      });
      return;
    }

    if (url.startsWith('/housing/')) {
      const cleanId = Number(url.split('/housing/')[1]?.split('/')[0]?.split('?')[0]);
      this.send({
        event_type: 'estate_view',
        path: url,
        estate_id: !isNaN(cleanId) && cleanId > 0 ? cleanId : null,
      });
      return;
    }

    this.send({
      event_type: 'page_view',
      path: url,
      referrer: typeof document !== 'undefined' ? document.referrer : '',
    });
  }

  trackSearch(query: string, filters: string[], path = '/'): void {
    const q = (query || '').trim();
    if (!q && (!filters || filters.length === 0)) return;

    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      const summary = filters.length > 0 ? filters.join(', ') : 'recherche texte';
      const label = q
        ? `Recherche « ${q} » (${summary})`
        : `Filtrage cités : ${summary}`;
      this.send({
        event_type: 'search',
        action_label: label,
        path,
        metadata: { query: q, filters },
      });
    }, 900);
  }

  trackRoomView(estateId: number, estateName: string, roomCategoryId: number, roomName: string): void {
    this.send({
      event_type: 'room_view',
      action_label: `A inspecté la chambre « ${roomName} » à « ${estateName} »`,
      path: `/housing/${estateId}`,
      estate_id: estateId,
      room_category_id: roomCategoryId,
      metadata: { room_name: roomName, estate_name: estateName },
    });
  }

  trackContactClick(estateId: number, estateName: string, mode: 'booking_modal' | 'chat'): void {
    const isChat = mode === 'chat';
    this.send({
      event_type: isChat ? 'message_start' : 'contact_click',
      action_label: isChat
        ? `A ouvert la messagerie avec le bailleur de « ${estateName} »`
        : `A ouvert le formulaire de réservation sur « ${estateName} »`,
      path: `/housing/${estateId}`,
      estate_id: estateId,
    });
  }

  send(payload: TrackEventPayload): void {
    try {
      const body = {
        ...payload,
        session_key: getOrCreateVisitorId(),
        referrer: payload.referrer ?? (typeof document !== 'undefined' ? document.referrer : ''),
      };
      this.http.post(this.trackUrl, body).subscribe({
        next: () => {},
        error: () => {},
      });
    } catch {
      // Never block UI on analytics failure
    }
  }
}
