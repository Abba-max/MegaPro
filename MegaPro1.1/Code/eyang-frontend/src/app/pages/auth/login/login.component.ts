import { Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { LucideAngularModule, Mail, Lock, Eye, EyeOff, ArrowRight, AlertCircle, CheckCircle2 } from 'lucide-angular';
import { AuthService } from '../../../services/auth.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ActivatedRoute } from '@angular/router';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, LucideAngularModule, TranslateModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent {
  readonly MailIcon     = Mail;
  readonly LockIcon     = Lock;
  readonly EyeIcon     = Eye;
  readonly EyeOffIcon  = EyeOff;
  readonly ArrowIcon   = ArrowRight;
  readonly AlertIcon   = AlertCircle;
  readonly CheckIcon   = CheckCircle2;

  email = '';
  password = '';
  showPassword = false;
  error = '';
  successMessage = '';
  isLoading = signal(false);

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      if (params['registered'] === 'true') {
        this.successMessage = this.translate.instant('auth.registration_success_login');
      }
    });
  }



  constructor(
    private authService: AuthService,
    private router: Router,
    private route: ActivatedRoute,
    private translate: TranslateService
  ) {}

  handleLogin(): void {
    if (!this.email || !this.password) {
      this.error = this.translate.instant('auth.error_missing_fields');
      return;
    }

    this.error = '';
    this.isLoading.set(true);

    this.authService.login(this.email, this.password).subscribe({
      next: () => {
        // Smooth transition to dashboard
        this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.isLoading.set(false);
        let detail = err.error?.detail || err.error?.message;
        
        if (err.status === 401 || (detail && typeof detail === 'string' && detail.toLowerCase().includes('credential'))) {
          detail = this.translate.instant('auth.error_invalid_credentials') || 'Email ou mot de passe incorrect.';
        } else if (err.status === 0 || err.status >= 500) {
          detail = 'Erreur de connexion au serveur. Veuillez réessayer plus tard.';
        }
        
        this.error = detail || this.translate.instant('auth.error_invalid_credentials') || 'Une erreur s\'est produite.';
      }
    });
  }
}




