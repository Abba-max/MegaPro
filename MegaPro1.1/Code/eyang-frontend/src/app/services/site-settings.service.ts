import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, catchError, map, of, tap } from 'rxjs';
import { environment } from '../../environments/environment';

export interface SiteSettings {
  siteName: string;
  siteEmail: string;
  sitePhone: string;
  siteAddress: string;
  description: string;
  language: 'fr' | 'en';
  defaultTheme: 'light' | 'dark';
  emailOnOrder: boolean;
  emailOnReview: boolean;
  emailOnContact: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

const STORAGE_KEY = 'eyang_site_settings';

const DEFAULTS: SiteSettings = {
  siteName: 'Eyang Estate',
  siteEmail: 'eyangestate@gmail.com',
  sitePhone: '+237 692 570 294',
  siteAddress: 'Yaoundé, Cameroun',
  description: 'Plateforme de logements pour étudiants près du campus.',
  language: 'fr',
  defaultTheme: 'light',
  emailOnOrder: true,
  emailOnReview: true,
  emailOnContact: true,
  maintenanceMode: false,
  maintenanceMessage: 'La plateforme est momentanément en maintenance. Merci de réessayer dans quelques instants.',
};

@Injectable({ providedIn: 'root' })
export class SiteSettingsService {
  private readonly API = environment.apiUrl;
  private _settings$ = new BehaviorSubject<SiteSettings>(this.loadLocal());
  readonly settings$ = this._settings$.asObservable();

  constructor(private http: HttpClient) {}

  get current(): SiteSettings { return this._settings$.value; }

  private loadLocal(): SiteSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
    } catch {}
    return { ...DEFAULTS };
  }

  loadFromServer(): Observable<SiteSettings> {
    return this.http.get<Partial<SiteSettings>>(`${this.API}/settings/`).pipe(
      map(res => ({ ...DEFAULTS, ...res })),
      tap(merged => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        this._settings$.next(merged);
      }),
      catchError(() => of(this.current))
    );
  }

  save(settings: SiteSettings): Observable<SiteSettings> {
    const merged: SiteSettings = { ...DEFAULTS, ...settings };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    this._settings$.next(merged);
    return this.http.patch<Partial<SiteSettings>>(`${this.API}/admin/settings/`, merged).pipe(
      map(res => ({ ...DEFAULTS, ...merged, ...res })),
      tap(saved => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
        this._settings$.next(saved);
      })
    );
  }

  get siteName(): string { return this.current.siteName; }
  get language(): 'fr' | 'en' { return this.current.language; }
}
