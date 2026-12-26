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
  template: `<router-outlet></router-outlet><app-assistant-chat *ngIf="!isAdminRoute"></app-assistant-chat>`
})
export class AppComponent implements OnInit {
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
    const savedLang = this.siteSettings.language
      || localStorage.getItem('lang') as 'fr' | 'en'
      || 'fr';
    this.translate.setDefaultLang('fr');
    this.translate.onLangChange.subscribe(e => document.documentElement.lang = e.lang);
    this.translate.use(savedLang);
    this.activityTracker.init();
  }
}




