import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  LucideAngularModule,
  User, Mail, Phone, MapPin, Calendar, Camera, Save, Loader, ArrowLeft,
  Lock, Eye, EyeOff, ShieldCheck, UserCog, Key, CheckCircle2, AlertCircle, X
} from 'lucide-angular';
import { AuthService, User as AuthUser } from '../../services/auth.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { RouterModule } from '@angular/router';

export interface Toast { id: number; type: 'success' | 'error'; message: string; }

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, TranslateModule, RouterModule],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.css'
})
export class ProfileComponent implements OnInit {
  readonly UserIcon = User;
  readonly MailIcon = Mail;
  readonly PhoneIcon = Phone;
  readonly MapPinIcon = MapPin;
  readonly CalendarIcon = Calendar;
  readonly CameraIcon = Camera;
  readonly SaveIcon = Save;
  readonly LoaderIcon = Loader;
  readonly ArrowLeftIcon = ArrowLeft;
  readonly LockIcon = Lock;
  readonly EyeIcon = Eye;
  readonly EyeOffIcon = EyeOff;
  readonly ShieldCheckIcon = ShieldCheck;
  readonly UserCogIcon = UserCog;
  readonly KeyIcon = Key;
  readonly CheckCircleIcon = CheckCircle2;
  readonly AlertCircleIcon = AlertCircle;
  readonly XIcon = X;

  currentUser: AuthUser | null = null;
  activeTab: 'profile' | 'security' = 'profile';

  isSaving = signal(false);
  isChangingPassword = signal(false);
  isResettingPassword = signal(false);
  avatarPreview: string | null = null;
  avatarLoadFailed = false;
  avatarFile: File | null = null;

  // Profile fields
  firstName = '';
  lastName = '';
  phone = '';
  address = '';
  bio = '';
  gender = '';
  birthDate = '';

  // Validation state
  profileError = '';
  securityError = '';
  confirmTouched = false;

  // Password fields
  oldPassword = '';
  newPassword = '';
  confirmPassword = '';
  showOldPassword = false;
  showNewPassword = false;
  showConfirmPassword = false;

  toasts: Toast[] = [];
  private toastCounter = 0;

  constructor(
    private authService: AuthService,
    private translate: TranslateService
  ) {}

  ngOnInit(): void {
    this.authService.currentUser$.subscribe(user => {
      if (user) {
        this.currentUser = user;
        const parts = (user.name || '').trim().split(/\s+/);
        this.firstName = parts[0] || '';
        this.lastName = parts.slice(1).join(' ') || '';
        this.phone = user.phone || '';
        this.address = user.address || '';
        if (user.profile) {
          this.bio = user.profile.bio || '';
          this.gender = user.profile.gender || '';
          this.birthDate = user.profile.birth_date || '';
          this.avatarPreview = user.profile.avatar || null;
          this.avatarLoadFailed = false;
        }
      }
    });
  }

  get roleLabel(): string {
    const role = this.currentUser?.role;
    const labels: Record<string, string> = {
      Student: 'Étudiant',
      Parent: 'Parent',
      Owner: 'Bailleur',
      Admin: 'Administrateur'
    };
    return (role && labels[role]) ? labels[role] : (role || 'Utilisateur');
  }

  get displayInitials(): string {
    const fn = this.firstName.trim();
    const ln = this.lastName.trim();
    if (fn || ln) {
      return `${fn[0] || ''}${ln[0] || ''}`.toUpperCase();
    }
    return this.currentUser?.initials || 'U';
  }

  get hasValidAvatar(): boolean {
    return !!this.avatarPreview && !this.avatarLoadFailed;
  }

  onAvatarImgError(): void {
    this.avatarLoadFailed = true;
  }

  setTab(tab: 'profile' | 'security'): void {
    this.activeTab = tab;
    this.profileError = '';
    this.securityError = '';
  }

  onAvatarChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      this.showToast('La photo dépasse la taille maximale de 5 Mo.', 'error');
      return;
    }

    this.avatarFile = file;
    this.avatarLoadFailed = false;
    const reader = new FileReader();
    reader.onload = () => {
      this.avatarPreview = reader.result as string;
    };
    reader.readAsDataURL(file);
  }

  clearProfileError(): void {
    if (this.profileError) {
      this.profileError = '';
    }
  }

  clearSecurityError(): void {
    if (this.securityError) {
      this.securityError = '';
    }
  }

  saveProfile(): void {
    if (!this.currentUser || this.isSaving()) return;
    this.profileError = '';

    if (!this.firstName.trim() || !this.lastName.trim()) {
      this.profileError = 'Veuillez renseigner votre prénom et votre nom de famille.';
      return;
    }

    const normalizedPhone = this.phone.replace(/\s+/g, '').trim();
    if (normalizedPhone.length > 13) {
      this.profileError = 'Le numéro de téléphone ne doit pas dépasser 13 caractères (ex: +237675193603).';
      return;
    }

    this.isSaving.set(true);

    const formData = new FormData();
    formData.append('first_name', this.firstName.trim());
    formData.append('last_name', this.lastName.trim());
    formData.append('contact', normalizedPhone);
    formData.append('address', this.address.trim().slice(0, 50));
    formData.append('bio', this.bio.trim());
    formData.append('gender', this.gender);
    formData.append('birth_date', this.birthDate);
    if (this.avatarFile) {
      formData.append('avatar', this.avatarFile);
    }

    this.authService.updateProfile(formData).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.avatarFile = null;
        this.showToast('Vos informations ont bien été enregistrées.', 'success');
      },
      error: (err) => {
        this.isSaving.set(false);
        const errors = err?.error;
        let detailMsg = 'Impossible d\'enregistrer les modifications. Vérifiez vos informations.';
        if (errors && typeof errors === 'object') {
          if (errors.contact) detailMsg = 'Le format du numéro de téléphone est invalide (13 caractères maximum).';
          else if (errors.address) detailMsg = 'L\'adresse est trop longue (50 caractères maximum).';
          else if (typeof errors.detail === 'string') detailMsg = errors.detail;
        }
        this.profileError = detailMsg;
        this.showToast(detailMsg, 'error');
      }
    });
  }

  changePassword(): void {
    if (this.isChangingPassword()) return;
    this.securityError = '';
    this.confirmTouched = true;

    if (!this.oldPassword || !this.newPassword || !this.confirmPassword) {
      this.securityError = 'Veuillez remplir les trois champs de mot de passe.';
      return;
    }
    if (this.newPassword.length < 8) {
      this.securityError = 'Le nouveau mot de passe doit contenir au moins 8 caractères.';
      return;
    }
    if (this.newPassword !== this.confirmPassword) {
      this.securityError = 'La confirmation ne correspond pas au nouveau mot de passe.';
      return;
    }

    this.isChangingPassword.set(true);
    this.authService.changePassword(this.oldPassword, this.newPassword).subscribe({
      next: () => {
        this.isChangingPassword.set(false);
        this.oldPassword = '';
        this.newPassword = '';
        this.confirmPassword = '';
        this.confirmTouched = false;
        this.showToast('Votre mot de passe a été mis à jour avec succès.', 'success');
      },
      error: (err) => {
        this.isChangingPassword.set(false);
        const msg = err?.error?.detail || 'Le mot de passe actuel est incorrect ou le nouveau mot de passe est trop simple.';
        this.securityError = msg;
        this.showToast(msg, 'error');
      }
    });
  }

  requestPasswordReset(): void {
    if (!this.currentUser?.email || this.isResettingPassword()) return;
    this.isResettingPassword.set(true);
    this.authService.forgotPassword(this.currentUser.email).subscribe({
      next: (res) => {
        this.isResettingPassword.set(false);
        this.showToast(res.message || 'Un lien de réinitialisation a été envoyé à votre adresse e-mail.', 'success');
      },
      error: (err) => {
        this.isResettingPassword.set(false);
        this.showToast(err?.error?.error || 'Impossible d\'envoyer le lien pour le moment.', 'error');
      }
    });
  }

  get passwordStrength(): { level: number; label: string; color: string } {
    const p = this.newPassword;
    if (!p) return { level: 0, label: '', color: '' };
    let score = 0;
    if (p.length >= 8) score++;
    if (p.length >= 12) score++;
    if (/[A-Z]/.test(p)) score++;
    if (/[0-9]/.test(p)) score++;
    if (/[^A-Za-z0-9]/.test(p)) score++;
    if (score <= 1) return { level: 1, label: 'Faible', color: '#DC2626' };
    if (score <= 3) return { level: 2, label: 'Moyen', color: '#D97706' };
    return { level: 3, label: 'Robuste', color: '#059669' };
  }

  dismissToast(id: number): void {
    this.toasts = this.toasts.filter(t => t.id !== id);
  }

  showToast(message: string, type: Toast['type'] = 'success'): void {
    const id = ++this.toastCounter;
    this.toasts.push({ id, type, message });
    setTimeout(() => this.dismissToast(id), 4500);
  }
}
