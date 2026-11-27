import { Component, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { 
  LucideAngularModule, Mail, Lock, Eye, EyeOff, User, 
  Phone, ArrowRight, ArrowLeft, Check, GraduationCap, 
  Users, Building, Shield, Upload, X, CheckCircle, AlertCircle
} from 'lucide-angular';
import { AuthService } from '../../../services/auth.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-signup',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, LucideAngularModule, TranslateModule],
  templateUrl: './signup.component.html',
  styleUrl: './signup.component.css'
})
export class SignupComponent {
  // Icons
  readonly MailIcon     = Mail;
  readonly LockIcon     = Lock;
  readonly EyeIcon      = Eye;
  readonly EyeOffIcon   = EyeOff;
  readonly UserIcon     = User;
  readonly PhoneIcon    = Phone;
  readonly ArrowRIcon   = ArrowRight;
  readonly ArrowLIcon   = ArrowLeft;
  readonly CheckIcon    = Check;
  readonly StudentIcon  = GraduationCap;
  readonly ParentIcon   = Users;
  readonly OwnerIcon    = Building;
  readonly ShieldIcon   = Shield;
  readonly UploadIcon   = Upload;
  readonly XIcon        = X;
  readonly SuccessIcon  = CheckCircle;
  readonly AlertIcon    = AlertCircle;

  // Step state
  currentStep = 1;
  totalSteps = 3;
  isLoading = signal(false);
  error = '';
  showPassword = false;

  // Form data
  signupForm = {
    role: 'Student', // 'Student', 'Parent', 'Owner'
    email: '',
    username: '',
    password: '',
    firstName: '',
    lastName: '',
    phone: '',
    address: '',
    idCardFile: null as File | null
  };

  idCardPreview: string | null = null;

  constructor(
    private authService: AuthService,
    private router: Router,
    private translate: TranslateService
  ) {}

  // ── Step Navigation ─────────────────────────────────────────
  nextStep(): void {
    this.error = '';

    // Validation for Step 1
    if (this.currentStep === 1) {
      if (!this.signupForm.email || !this.signupForm.username || !this.signupForm.password) {
        this.error = this.translate.instant('auth.error_missing_fields') || 'Veuillez remplir tous les champs obligatoires.';
        return;
      }
      
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(this.signupForm.email)) {
        this.error = 'Veuillez entrer une adresse email valide.';
        return;
      }

      if (this.signupForm.password.length < 8) {
        const trans = this.translate.instant('auth.error_password_too_short');
        this.error = (trans && trans !== 'auth.error_password_too_short') 
          ? trans 
          : 'Le mot de passe doit comporter au moins 8 caractères.';
        return;
      }

      this.currentStep = 2;
      return;
    }

    // Validation for Step 2
    if (this.currentStep === 2) {
      if (!this.signupForm.firstName || !this.signupForm.lastName) {
        this.error = this.translate.instant('auth.error_missing_fields') || 'Le prénom et le nom sont requis.';
        return;
      }

      if (this.signupForm.phone && this.signupForm.phone.length < 8) {
        this.error = 'Veuillez entrer un numéro de téléphone valide.';
        return;
      }
      
      // If Student/Parent, Step 2 is final
      if (this.signupForm.role !== 'Owner') {
        this.handleSignup();
        return;
      }
      
      this.currentStep = 3;
      return;
    }

    // Validation for Step 3 (Owner only)
    if (this.currentStep === 3) {
      if (!this.signupForm.idCardFile) {
        this.error = this.translate.instant('auth.error_id_required') || 'La pièce d\'identité est requise pour les propriétaires.';
        return;
      }
      this.handleSignup();
      return;
    }
  }

  prevStep(): void {
    this.error = '';
    this.currentStep--;
  }

  // ── File Handling ───────────────────────────────────────────
  onFileSelected(event: any): void {
    const file = event.target.files[0];
    if (file) {
      this.signupForm.idCardFile = file;
      const reader = new FileReader();
      reader.onload = () => this.idCardPreview = reader.result as string;
      reader.readAsDataURL(file);
    }
  }

  removeFile(): void {
    this.signupForm.idCardFile = null;
    this.idCardPreview = null;
  }

  // ── Submit ──────────────────────────────────────────────────
  handleSignup(): void {
    if (this.signupForm.role === 'Owner' && !this.signupForm.idCardFile) {
        this.error = this.translate.instant('auth.error_id_required');
        return;
    }

    this.isLoading.set(true);
    this.error = '';

    // Prepare FormData
    const fd = new FormData();
    fd.append('username', this.signupForm.username);
    fd.append('email', this.signupForm.email);
    fd.append('password', this.signupForm.password);
    fd.append('first_name', this.signupForm.firstName);
    fd.append('last_name', this.signupForm.lastName);
    fd.append('phone', this.signupForm.phone);
    fd.append('address', this.signupForm.address);
    fd.append('role', this.signupForm.role);
    if (this.signupForm.idCardFile) {
      fd.append('id_card', this.signupForm.idCardFile);
    }

    this.authService.registerFormData(fd).subscribe({
      next: (res) => {
        // Redirection logic: go to home with success flag
        this.isLoading.set(false);
        this.router.navigate(['/'], { queryParams: { registered: 'true' } });
      },
      error: (err) => {
        this.isLoading.set(false);
        const errors = err.error;
        let friendlyMessage = 'Une petite erreur est survenue lors de votre inscription. Veuillez vérifier vos informations.';

        if (errors && typeof errors === 'object') {
          if (typeof errors.detail === 'string') {
            friendlyMessage = errors.detail;
          } else {
            const friendlyTips: string[] = [];

            // 1. Nom d'utilisateur déjà pris
            if (errors['username']) {
              friendlyTips.push("Le nom d'utilisateur choisi à l'étape 1 est déjà utilisé. Cliquez sur « Retour » et essayez-en un autre (ajoutez par exemple votre année de naissance ou quelques chiffres).");
            }

            // 2. Email déjà utilisé
            if (errors['email']) {
              friendlyTips.push("Cette adresse email est déjà associée à un compte existant. Si c'est le vôtre, vous pouvez directement vous connecter.");
            }

            // 3. Mot de passe
            if (errors['password']) {
              const pwdErr = Array.isArray(errors['password']) ? errors['password'].join(', ') : errors['password'];
              friendlyTips.push(`Votre mot de passe doit être plus robuste (${pwdErr}).`);
            }

            // 4. Téléphone
            if (errors['phone']) {
              friendlyTips.push("Le numéro de téléphone semble incomplet ou incorrect.");
            }

            // 5. Nom / Prénom
            if (errors['first_name'] || errors['last_name']) {
              friendlyTips.push("Veuillez renseigner votre prénom et votre nom de famille.");
            }

            // 6. Pièce d'identité pour propriétaire
            if (errors['id_card']) {
              friendlyTips.push("Veuillez joindre une photo de votre pièce d'identité.");
            }

            // Tout autre champ restant non couvert
            const handled = ['username', 'email', 'password', 'phone', 'first_name', 'last_name', 'id_card', 'role', 'address'];
            for (const key of Object.keys(errors)) {
              if (!handled.includes(key)) {
                const val = errors[key];
                const msg = Array.isArray(val) ? val.join(', ') : val;
                friendlyTips.push(`${msg}`);
              }
            }

            if (friendlyTips.length > 0) {
              friendlyMessage = friendlyTips.join(' ');
            }
          }
        } else if (err.status === 0 || err.status >= 500) {
          friendlyMessage = "Impossible de joindre le serveur pour le moment. Vérifiez votre connexion Internet et réessayez dans un instant.";
        }

        this.error = friendlyMessage;
      }
    });
  }

  isLoggedIn(): boolean {
    return this.authService.isAuthenticated();
  }

  goToDashboard(): void {
    this.router.navigate(['/dashboard']);
  }

  resendVerification(): void {
    // Logic for resending verification email
    console.log("Resending verification email...");
  }
}




