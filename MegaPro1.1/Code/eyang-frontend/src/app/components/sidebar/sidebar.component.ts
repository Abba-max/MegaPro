import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
  LucideAngularModule,
  LayoutDashboard, Users, Home, Calendar, Star,
  BarChart2, Settings, LogOut, Globe, ShieldCheck, X,
  Mail, Activity, FileText, ShieldAlert, Eye, Plus, Sun, Moon
} from 'lucide-angular';
import { AuthService } from '../../services/auth.service';
import { ThemeService } from '../../services/theme.service';
import { SiteSettingsService } from '../../services/site-settings.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterModule, LucideAngularModule, TranslateModule],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css'
})
export class SidebarComponent {
  @Input()  isOpen = false;
  @Output() closeRequest = new EventEmitter<void>();

  readonly DashboardIcon  = LayoutDashboard;
  readonly UsersIcon      = Users;
  readonly HomeIcon       = Home;
  readonly CalendarIcon   = Calendar;
  readonly StarIcon       = Star;
  readonly ReportsIcon    = BarChart2;
  readonly SettingsIcon   = Settings;
  readonly LogOutIcon     = LogOut;
  readonly GlobeIcon      = Globe;
  readonly ShieldIcon     = ShieldCheck;
  readonly XIcon          = X;
  readonly MailIcon       = Mail;
  readonly MonitoringIcon = Activity;
  readonly LogsIcon       = FileText;
  readonly BanIcon        = ShieldAlert;
  readonly EyeIcon        = Eye;
  readonly PlusIcon       = Plus;
  readonly SunIcon        = Sun;
  readonly MoonIcon       = Moon;

  constructor(
    private authService: AuthService,
    private router: Router,
    public themeService: ThemeService,
    private translate: TranslateService,
    private siteSettings: SiteSettingsService
  ) {}

  get currentLang(): string {
    return this.translate.currentLang || localStorage.getItem('lang') || 'fr';
  }

  toggleTheme(): void {
    this.themeService.toggle();
  }

  toggleLang(): void {
    const next = this.currentLang === 'fr' ? 'en' : 'fr';
    this.translate.use(next);
    localStorage.setItem('lang', next);
    this.siteSettings.save({ ...this.siteSettings.current, language: next as 'fr' | 'en' });
  }

  navClick(): void { this.closeRequest.emit(); }

  onLogout(): void {
    this.authService.logout();
    this.closeRequest.emit();
    this.router.navigate(['/']);
  }
}
