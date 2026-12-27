import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule, Save, Loader, CheckCircle, XCircle, Info, AlertCircle, Globe } from 'lucide-angular';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { SiteSettingsService, SiteSettings } from '../../services/site-settings.service';
import { ThemeService } from '../../services/theme.service';

export interface Toast { id: number; type: 'success'|'error'|'info'|'warning'; message: string; }

@Component({
  selector: 'app-admin-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, TranslateModule],
  templateUrl: './admin-settings.component.html',
  styleUrl: './admin-settings.component.css'
})
export class AdminSettingsComponent implements OnInit {
  readonly SaveIcon        = Save;
  readonly LoaderIcon      = Loader;
  readonly CheckCircleIcon = CheckCircle;
  readonly XCircleIcon     = XCircle;
  readonly InfoIcon        = Info;
  readonly AlertIcon       = AlertCircle;
  readonly GlobeIcon       = Globe;

  isSaving = signal(false);

  siteSettings = {
    siteName:    '',
    siteEmail:   '',
    sitePhone:   '',
    siteAddress: '',
    description: '',
  };

  notifSettings = {
    emailOnOrder:   true,
    emailOnReview:  true,
    emailOnContact: true,
  };

  selectedLang: 'fr' | 'en' = 'fr';
  defaultTheme: 'light' | 'dark' = 'light';
  maintenanceMode = false;
  maintenanceMessage = '';

  toasts: Toast[] = [];
  private toastCounter = 0;

  constructor(
    private siteSettingsService: SiteSettingsService,
    private translate: TranslateService,
    private themeService: ThemeService
  ) {}

  ngOnInit(): void {
    this.applyToForm(this.siteSettingsService.current);
    this.siteSettingsService.loadFromServer().subscribe(s => this.applyToForm(s));
  }

  private applyToForm(s: SiteSettings): void {
    this.siteSettings = {
      siteName:    s.siteName,
      siteEmail:   s.siteEmail,
      sitePhone:   s.sitePhone,
      siteAddress: s.siteAddress,
      description: s.description,
    };
    this.notifSettings = {
      emailOnOrder:   s.emailOnOrder,
      emailOnReview:  s.emailOnReview,
      emailOnContact: s.emailOnContact,
    };
    this.selectedLang = s.language;
    this.defaultTheme = s.defaultTheme || 'light';
    this.maintenanceMode = !!s.maintenanceMode;
    this.maintenanceMessage = s.maintenanceMessage || '';
  }

  save(): void {
    this.isSaving.set(true);

    const updated: SiteSettings = {
      ...this.siteSettings,
      language:           this.selectedLang,
      defaultTheme:       this.defaultTheme,
      emailOnOrder:       this.notifSettings.emailOnOrder,
      emailOnReview:      this.notifSettings.emailOnReview,
      emailOnContact:     this.notifSettings.emailOnContact,
      maintenanceMode:    this.maintenanceMode,
      maintenanceMessage: this.maintenanceMessage,
    };

    this.translate.use(this.selectedLang);
    localStorage.setItem('lang', this.selectedLang);
    this.themeService.setTheme(this.defaultTheme);

    this.siteSettingsService.save(updated).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showToast(this.translate.instant('admin.saving_success'), 'success');
      },
      error: () => {
        this.isSaving.set(false);
        this.showToast('Enregistré localement (erreur de synchronisation serveur).', 'warning');
      }
    });
  }

  dismissToast(id: number): void {
    this.toasts = this.toasts.filter(t => t.id !== id);
  }

  showToast(message: string, type: Toast['type'] = 'success'): void {
    const id = ++this.toastCounter;
    this.toasts.push({ id, type, message });
    setTimeout(() => this.dismissToast(id), 4000);
  }
}
