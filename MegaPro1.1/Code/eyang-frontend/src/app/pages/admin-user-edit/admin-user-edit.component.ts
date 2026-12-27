import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  ArrowLeft, Save, Eye, EyeOff, User, ShieldCheck, KeyRound
} from 'lucide-angular';
import { EstateService, AdminUser } from '../../services/estate.service';
import { catchError, forkJoin, of } from 'rxjs';

@Component({
  selector: 'app-admin-user-edit',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule],
  templateUrl: './admin-user-edit.component.html',
  styleUrl: './admin-user-edit.component.css'
})
export class AdminUserEditComponent implements OnInit {
  readonly BackIcon   = ArrowLeft;
  readonly SaveIcon   = Save;
  readonly EyeIcon    = Eye;
  readonly EyeOffIcon = EyeOff;
  readonly UserIcon   = User;
  readonly ShieldIcon = ShieldCheck;
  readonly KeyIcon    = KeyRound;

  isLoading    = signal(true);
  isSaving     = signal(false);
  errorMsg     = signal('');
  notice       = signal<{ type: 'success' | 'error'; text: string } | null>(null);
  showPassword = false;

  userId = 0;
  loadedUser = signal<AdminUser | null>(null);

  form = {
    first_name: '',
    last_name: '',
    username: '',
    email: '',
    contact: '',
    role: 'Student' as 'Student' | 'Parent' | 'Resident' | 'Visitor' | 'Owner' | 'Admin',
    is_active: true,
    is_verified: false,
    password: ''
  };

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private estateService: EstateService
  ) {}

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!id) {
      this.errorMsg.set('Identifiant utilisateur invalide.');
      this.isLoading.set(false);
      return;
    }
    this.userId = id;

    forkJoin({
      users: this.estateService.getAdminUsers().pipe(catchError(() => of([]))),
      journey: this.estateService.getVisitorJourney({ user_id: id }).pipe(catchError(() => of(null))),
    }).subscribe(({ users, journey }) => {
      const found = (users || []).find(u => u.id === id) || null;
      if (!found) {
        this.errorMsg.set('Utilisateur introuvable.');
        this.isLoading.set(false);
        return;
      }

      this.loadedUser.set(found);
      const parts = (found.name || '').trim().split(/\s+/);
      this.form = {
        first_name: parts[0] || '',
        last_name: parts.slice(1).join(' ') || '',
        username: found.username || found.email.split('@')[0] || '',
        email: found.email || '',
        contact: found.phone || journey?.profile?.phone || '',
        role: this.normalizeRole(found.type),
        is_active: found.active !== false,
        is_verified: !!found.is_verified,
        password: ''
      };
      this.isLoading.set(false);
    });
  }

  private normalizeRole(t?: string): 'Student' | 'Parent' | 'Resident' | 'Visitor' | 'Owner' | 'Admin' {
    const v = (t || '').toLowerCase();
    if (v === 'owner' || v === 'proprietaire') return 'Owner';
    if (v === 'admin') return 'Admin';
    if (v === 'parent') return 'Parent';
    if (v === 'resident') return 'Resident';
    if (v === 'visitor') return 'Visitor';
    return 'Student';
  }

  save(): void {
    if (!this.form.email.trim()) {
      this.notice.set({ type: 'error', text: "L'adresse email est obligatoire." });
      return;
    }
    if (!this.form.username.trim()) {
      this.notice.set({ type: 'error', text: "Le nom d'utilisateur est obligatoire." });
      return;
    }

    this.isSaving.set(true);
    this.notice.set(null);

    const payload: Record<string, any> = {
      first_name: this.form.first_name.trim(),
      last_name: this.form.last_name.trim(),
      username: this.form.username.trim(),
      email: this.form.email.trim(),
      contact: this.form.contact.trim(),
      role: this.form.role,
      is_active: this.form.is_active,
      is_verified: this.form.is_verified,
    };
    if (this.form.password.trim()) {
      payload['password'] = this.form.password.trim();
    }

    this.estateService.updateAdminUser(this.userId, payload).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.notice.set({ type: 'success', text: 'Utilisateur mis à jour avec succès.' });
        setTimeout(() => this.router.navigate(['/app-admin/users', this.userId]), 700);
      },
      error: (err) => {
        this.isSaving.set(false);
        const msg =
          err?.error?.error ||
          err?.error?.email?.[0] ||
          err?.error?.username?.[0] ||
          err?.error?.password?.[0] ||
          err?.error?.detail ||
          'Impossible de mettre à jour cet utilisateur.';
        this.notice.set({ type: 'error', text: msg });
      }
    });
  }

  goBack(): void {
    this.router.navigate(['/app-admin/users', this.userId]);
  }
}
