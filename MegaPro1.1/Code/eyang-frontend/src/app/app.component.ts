import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterOutlet } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { SiteSettingsService } from './services/site-settings.service';
import { ActivityTrackerService } from './services/activity-tracker.service';
import { ThemeService } from './services/theme.service';
import { AssistantChatComponent } from './components/assistant-chat/assistant-chat.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, AssistantChatComponent],
  template: `
    <div *ngIf="maintenanceNotice" style="background:#FEF3C7;color:#92400E;border-bottom:1px solid #FDE68A;padding:10px 16px;text-align:center;font-size:13px;font-weight:700;">
      {{ maintenanceNotice }}
    </div>
    <router-outlet></router-outlet>
    <app-assistant-chat *ngIf="!isAdminRoute"></app-assistant-chat>
  `
})
export class AppComponent implements OnInit {
  maintenanceNotice = '';

  constructor(
    private translate: TranslateService,
    private siteSettings: SiteSettingsService,
    private activityTracker: ActivityTrackerService,
    private themeService: ThemeService,
    private router: Router
  ) {}

  get isAdminRoute(): boolean {
    return this.router.url.startsWith('/app-admin');
  }

  ngOnInit(): void {
    const savedLang = (localStorage.getItem('lang') as 'fr' | 'en')
      || this.siteSettings.language
      || 'fr';
    this.translate.setDefaultLang('fr');
    this.translate.onLangChange.subscribe(e => document.documentElement.lang = e.lang);
    this.translate.use(savedLang);

    this.siteSettings.settings$.subscribe(s => {
      if (s.siteName) {
        document.title = s.siteName;
      }
      if (s.description) {
        let meta = document.querySelector('meta[name="description"]');
        if (!meta) {
          meta = document.createElement('meta');
          meta.setAttribute('name', 'description');
          document.head.appendChild(meta);
        }
        meta.setAttribute('content', s.description);
      }
      if (!localStorage.getItem('eyang_theme') && s.defaultTheme) {
        this.themeService.setTheme(s.defaultTheme);
      }
      this.maintenanceNotice = s.maintenanceMode && !this.isAdminRoute
        ? (s.maintenanceMessage || 'La plateforme est momentanément en maintenance.')
        : '';
    });

    this.siteSettings.loadFromServer().subscribe();
    this.activityTracker.init();
  }
}




