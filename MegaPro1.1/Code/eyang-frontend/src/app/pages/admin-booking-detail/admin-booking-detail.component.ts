import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  ArrowLeft, Calendar, User, Phone, Mail, Home, Bed,
  FileText, Printer, CheckCircle, XCircle, UserCheck, Loader
} from 'lucide-angular';
import { EstateService, Reservation } from '../../services/estate.service';
import { AuthService } from '../../services/auth.service';
import { WorkflowStatus } from '../admin-bookings/admin-bookings.component';
import { catchError, of } from 'rxjs';

@Component({
  selector: 'app-admin-booking-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule],
  templateUrl: './admin-booking-detail.component.html',
  styleUrl: './admin-booking-detail.component.css'
})
export class AdminBookingDetailComponent implements OnInit {
  readonly BackIcon      = ArrowLeft;
  readonly CalendarIcon  = Calendar;
  readonly UserIcon      = User;
  readonly PhoneIcon     = Phone;
  readonly MailIcon      = Mail;
  readonly HomeIcon      = Home;
  readonly BedIcon       = Bed;
  readonly FileIcon      = FileText;
  readonly PrinterIcon   = Printer;
  readonly CheckIcon     = CheckCircle;
  readonly XIcon         = XCircle;
  readonly UserCheckIcon = UserCheck;
  readonly LoaderIcon    = Loader;

  isLoading  = signal(true);
  isUpdating = signal(false);
  booking    = signal<Reservation | null>(null);
  errorMsg   = signal('');
  notice     = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  // Treatment modal
  showTreatmentModal = false;
  handlerNameInput = '';

  // Minimalistic Invoice Configurator
  showInvoiceModal = false;
  isSavingInvoice = false;
  invoiceForm = {
    invoice_number: '',
    client_name: '',
    estate_name: '',
    room_label: '',
    monthly_rent: 0,
    months: 1,
    deposit: 0,
    extra_fees: 0,
    discount: 0,
    note: '',
  };

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private estateService: EstateService,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    const isLegacy = this.route.snapshot.queryParamMap.get('legacy') === '1';
    if (!id) {
      this.errorMsg.set('Identifiant de réservation invalide.');
      this.isLoading.set(false);
      return;
    }

    this.estateService.getUnifiedReservations('admin')
      .pipe(catchError(() => of([])))
      .subscribe(list => {
        const match = list.find(b => b.id === id && !!b.is_legacy === isLegacy)
          || list.find(b => b.id === id);
        if (!match) {
          this.errorMsg.set('Réservation introuvable.');
        } else {
          this.booking.set(match);
        }
        this.isLoading.set(false);
      });
  }

  get workflowStatus(): WorkflowStatus {
    const b = this.booking();
    if (!b) return 'PENDING';
    const details = (b as any).reservation_details_json || {};
    const wf = (details.workflow_status || '').toUpperCase();
    if (['PENDING', 'IN_TREATMENT', 'AWAIT', 'ACCEPTED', 'PAID', 'REJECTED', 'CANCELLED'].includes(wf)) {
      return wf as WorkflowStatus;
    }
    return ((b.status || 'PENDING').toUpperCase() as WorkflowStatus);
  }

  get handlerName(): string {
    const details = ((this.booking() as any)?.reservation_details_json) || {};
    return (details.handler_name || '').trim();
  }

  get handledAt(): string {
    const details = ((this.booking() as any)?.reservation_details_json) || {};
    return details.handled_at || '';
  }

  get customInvoice(): any | null {
    const details = ((this.booking() as any)?.reservation_details_json) || {};
    return details.custom_invoice || null;
  }

  get snapshotRoom(): any {
    const details = ((this.booking() as any)?.reservation_details_json) || {};
    return details.room_category || {};
  }

  get parsedNoteItems(): { label: string; value: string }[] {
    const raw = (this.booking()?.note || '').trim();
    if (!raw) return [];
    return raw.split('|').map(part => {
      const idx = part.indexOf(':');
      if (idx > 0) {
        return { label: part.slice(0, idx).trim(), value: part.slice(idx + 1).trim() };
      }
      return { label: 'Précision', value: part.trim() };
    }).filter(x => x.value);
  }

  get durationMonths(): number {
    const b = this.booking();
    if (!b?.check_in || !b?.check_out) return 1;
    const d1 = new Date(b.check_in);
    const d2 = new Date(b.check_out);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime()) || d2 <= d1) return 1;
    return Math.max(1, (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth()));
  }

  statusLabel(wf: WorkflowStatus): string {
    const map: Record<WorkflowStatus, string> = {
      PENDING: 'En attente',
      IN_TREATMENT: 'En traitement',
      AWAIT: 'En attente client',
      ACCEPTED: 'Acceptée',
      PAID: 'Payée',
      REJECTED: 'Refusée',
      CANCELLED: 'Annulée',
    };
    return map[wf] || wf;
  }

  get savedHandlerName(): string {
    return (localStorage.getItem('eyang_admin_handler_name') || this.authService.currentUser?.name || '').trim();
  }

  quickTakeOver(): void {
    const name = this.savedHandlerName;
    if (name) {
      localStorage.setItem('eyang_admin_handler_name', name);
      this.setWorkflowStatus('IN_TREATMENT', name);
    } else {
      this.openTreatmentPrompt();
    }
  }

  openTreatmentPrompt(): void {
    this.handlerNameInput = this.savedHandlerName;
    this.showTreatmentModal = true;
  }

  confirmTreatment(): void {
    const name = this.handlerNameInput.trim();
    if (!name) return;
    localStorage.setItem('eyang_admin_handler_name', name);
    this.showTreatmentModal = false;
    this.setWorkflowStatus('IN_TREATMENT', name);
  }

  setWorkflowStatus(wfStatus: WorkflowStatus, handlerName?: string): void {
    const b = this.booking();
    if (!b || this.isUpdating()) return;
    this.isUpdating.set(true);

    if (b.is_legacy) {
      const obs = wfStatus === 'ACCEPTED'
        ? this.estateService.acceptQuickOrder(b.id)
        : this.estateService.rejectQuickOrder(b.id);
      obs.subscribe({
        next: () => {
          this.isUpdating.set(false);
          this.booking.set({ ...b, status: wfStatus as any });
          this.flash('success', `Statut mis à jour : ${this.statusLabel(wfStatus)}`);
        },
        error: () => {
          this.isUpdating.set(false);
          this.flash('error', 'Erreur lors de la mise à jour.');
        }
      });
      return;
    }

    this.estateService.updateReservationWorkflow(b.id, {
      workflow_status: wfStatus as any,
      handler_name: handlerName,
    }).subscribe({
      next: (updated) => {
        this.isUpdating.set(false);
        this.booking.set(updated);
        this.flash('success', `Statut mis à jour : ${this.statusLabel(wfStatus)}`);
      },
      error: (err) => {
        this.isUpdating.set(false);
        this.flash('error', err?.error?.error || 'Action non autorisée ou erreur serveur.');
      }
    });
  }

  openInvoiceBuilder(): void {
    const b = this.booking();
    if (!b) return;
    const existing = this.customInvoice;
    if (existing) {
      this.invoiceForm = { ...existing };
    } else {
      const rent = Number(this.snapshotRoom.price_per_month || this.snapshotRoom.price || 0);
      this.invoiceForm = {
        invoice_number: `FAC-${new Date().getFullYear()}-${String(b.id).padStart(4, '0')}`,
        client_name: b.client_name || 'Client',
        estate_name: b.estate_name || 'Cité',
        room_label: `${b.room_category_name || 'Chambre'}${(b as any).room_number ? ' · ' + (b as any).room_number : ''}`,
        monthly_rent: rent,
        months: this.durationMonths,
        deposit: rent,
        extra_fees: 0,
        discount: 0,
        note: 'Paiement par Mobile Money ou en espèces auprès de la caisse.',
      };
    }
    this.showInvoiceModal = true;
  }

  get invoiceTotal(): number {
    const f = this.invoiceForm;
    const rentTotal = (Number(f.monthly_rent) || 0) * Math.max(1, Number(f.months) || 1);
    return Math.max(0, rentTotal + (Number(f.deposit) || 0) + (Number(f.extra_fees) || 0) - (Number(f.discount) || 0));
  }

  saveAndPrintInvoice(): void {
    const b = this.booking();
    if (!b) return;
    this.isSavingInvoice = true;
    this.estateService.updateReservationWorkflow(b.id, {
      custom_invoice: {
        ...this.invoiceForm,
        total: this.invoiceTotal,
        generated_at: new Date().toISOString(),
      },
    }).subscribe({
      next: (updated) => {
        this.isSavingInvoice = false;
        this.booking.set(updated);
        this.flash('success', 'Facture enregistrée.');
        this.printMinimalInvoice();
      },
      error: () => {
        this.isSavingInvoice = false;
        this.flash('error', 'Erreur lors de l’enregistrement.');
      }
    });
  }

  printMinimalInvoice(): void {
    const f = this.invoiceForm;
    const total = this.invoiceTotal.toLocaleString('fr-FR');
    const rentSub = ((Number(f.monthly_rent) || 0) * Math.max(1, Number(f.months) || 1)).toLocaleString('fr-FR');
    const html = `
      <!doctype html><html><head><meta charset="utf-8"><title>${f.invoice_number}</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0F172A; max-width: 680px; margin: 40px auto; padding: 24px; }
        .top { display: flex; justify-content: space-between; border-bottom: 1px solid #E2E8F0; padding-bottom: 16px; margin-bottom: 24px; }
        .brand { font-size: 20px; font-weight: 800; }
        .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; font-size: 14px; }
        .meta div span { display: block; font-size: 11px; text-transform: uppercase; color: #64748B; margin-bottom: 3px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px; }
        th, td { padding: 10px 8px; border-bottom: 1px solid #E2E8F0; text-align: left; }
        td:last-child, th:last-child { text-align: right; }
        .total-row td { font-size: 16px; font-weight: 800; border-top: 2px solid #0F172A; border-bottom: none; padding-top: 14px; }
        .note { font-size: 12px; color: #475569; background: #F8FAFC; padding: 12px; border-radius: 8px; border: 1px solid #E2E8F0; }
      </style></head><body>
        <div class="top">
          <div><div class="brand">Eyang Estate</div><div style="font-size:12px;color:#64748B;">Facture de réservation</div></div>
          <div style="text-align:right;font-size:13px;color:#475569;"><strong>${f.invoice_number}</strong><br>${new Date().toLocaleDateString('fr-FR')}</div>
        </div>
        <div class="meta">
          <div><span>Client</span><strong>${f.client_name}</strong></div>
          <div><span>Logement</span><strong>${f.estate_name}</strong><br>${f.room_label}</div>
        </div>
        <table>
          <thead><tr><th>Désignation</th><th>Montant</th></tr></thead>
          <tbody>
            <tr><td>Loyer (${f.months} mois × ${Number(f.monthly_rent).toLocaleString('fr-FR')} FCFA)</td><td>${rentSub} FCFA</td></tr>
            ${f.deposit > 0 ? `<tr><td>Caution / Garantie locative</td><td>${Number(f.deposit).toLocaleString('fr-FR')} FCFA</td></tr>` : ''}
            ${f.extra_fees > 0 ? `<tr><td>Frais &amp; Suppléments</td><td>${Number(f.extra_fees).toLocaleString('fr-FR')} FCFA</td></tr>` : ''}
            ${f.discount > 0 ? `<tr><td>Remise</td><td>-${Number(f.discount).toLocaleString('fr-FR')} FCFA</td></tr>` : ''}
            <tr class="total-row"><td>Total à payer</td><td>${total} FCFA</td></tr>
          </tbody>
        </table>
        ${f.note ? `<div class="note">${f.note}</div>` : ''}
        <script>window.onload = function() { window.print(); };</script>
      </body></html>
    `;
    const win = window.open('', '_blank', 'width=800,height=700');
    if (win) { win.document.open(); win.document.write(html); win.document.close(); }
  }

  fmtDate(d?: string): string {
    if (!d) return '–';
    return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
  }

  goBack(): void {
    this.router.navigate(['/app-admin/bookings']);
  }

  private flash(type: 'success' | 'error', text: string): void {
    this.notice.set({ type, text });
    setTimeout(() => { if (this.notice()?.text === text) this.notice.set(null); }, 4500);
  }
}
