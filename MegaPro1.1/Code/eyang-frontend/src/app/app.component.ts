import { Component, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { SiteSettingsService } from './services/site-settings.service';
import { ActivityTrackerService } from './services/activity-tracker.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  template: `<router-outlet></router-outlet>`
})
export class AppComponent implements OnInit {
  constructor(
    private translate: TranslateService,
    private siteSettings: SiteSettingsService,
    private activityTracker: ActivityTrackerService
  ) {}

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




