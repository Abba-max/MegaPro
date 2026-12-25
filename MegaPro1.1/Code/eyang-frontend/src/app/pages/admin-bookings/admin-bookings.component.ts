import { Component, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  LucideAngularModule,
  Calendar, Loader, Phone, Trash2, Search, CheckCircle, XCircle,
  Info, AlertCircle, Eye, FileText, ChevronLeft, ChevronRight,
  UserCheck, Clock, CreditCard, Printer
} from 'lucide-angular';
import { EstateService, Reservation } from '../../services/estate.service';
import { AuthService } from '../../services/auth.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

export interface Toast { id: number; type: 'success' | 'error' | 'info' | 'warning'; message: string; }

export type WorkflowStatus = 'PENDING' | 'IN_TREATMENT' | 'AWAIT' | 'ACCEPTED' | 'PAID' | 'REJECTED' | 'CANCELLED';

@Component({
  selector: 'app-admin-bookings',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, TranslateModule],
  templateUrl: './admin-bookings.component.html',
  styleUrl: './admin-bookings.component.css'
})
export class AdminBookingsComponent implements OnInit {
  readonly CalendarIcon    = Calendar;
  readonly LoaderIcon      = Loader;
  readonly PhoneIcon       = Phone;
  readonly TrashIcon       = Trash2;
  readonly SearchIcon      = Search;
  readonly CheckCircleIcon = CheckCircle;
  readonly XCircleIcon     = XCircle;
  readonly InfoIcon        = Info;
  readonly AlertIcon       = AlertCircle;
  readonly EyeIcon         = Eye;
  readonly FileIcon        = FileText;
  readonly PrevIcon        = ChevronLeft;
  readonly NextIcon        = ChevronRight;
  readonly UserCheckIcon   = UserCheck;
  readonly ClockIcon       = Clock;
  readonly CreditCardIcon  = CreditCard;
  readonly PrinterIcon     = Printer;

  isLoading    = signal(true);
  isUpdating   = signal(false);
  allBookings  = signal<Reservation[]>([]);
  searchQuery  = signal('');
  statusFilter = signal('ALL');

  currentPage = signal(1);
  pageSize    = signal(10);

  // Status counts for quick filter tabs
  statusCounts = computed(() => {
    const list = this.allBookings();
    const counts: Record<string, number> = {
      ALL: list.length,
      PENDING: 0,
      IN_TREATMENT: 0,
      AWAIT: 0,
      ACCEPTED: 0,
      PAID: 0,
    };
    for (const b of list) {
      const wf = this.getWorkflowStatus(b);
      if (counts[wf] !== undefined) counts[wf]++;
    }
    return counts;
  });

  filtered = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const s = this.statusFilter();

    return this.allBookings().filter(b => {
      const matchSearch = !q || (
        (b.client_name || '').toLowerCase().includes(q) ||
        (b.estate_name || '').toLowerCase().includes(q) ||
        (b.client_phone || '').includes(q) ||
        (this.getHandlerName(b) || '').toLowerCase().includes(q)
      );
      const wf = this.getWorkflowStatus(b);
      const matchStatus = s === 'ALL' || wf === s;
      return matchSearch && matchStatus;
    });
  });

  totalPages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize())));

  pagedBookings = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  toasts: Toast[] = [];
  private toastCounter = 0;

  // View Modal
  showViewModal = false;
  viewBooking: Reservation | null = null;

  // Treatment (Admin Name) Modal
  showTreatmentModal = false;
  treatmentTarget: Reservation | null = null;
  treatmentAdminName = '';

  // Minimalistic Invoice Configurator Modal
  showInvoiceModal = false;
  invoiceTarget: Reservation | null = null;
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
    private estateService: EstateService,
    private authService: AuthService,
    private translate: TranslateService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    this.estateService.getUnifiedReservations('admin').subscribe(data => {
      this.allBookings.set(data);
      this.isLoading.set(false);
    });
  }

  onSearch(val: string): void {
    this.searchQuery.set(val);
    this.currentPage.set(1);
  }

  onFilter(val: string): void {
    this.statusFilter.set(val);
    this.currentPage.set(1);
  }

  setPage(p: number): void {
    if (p >= 1 && p <= this.totalPages()) this.currentPage.set(p);
  }
  nextPage(): void { if (this.currentPage() < this.totalPages()) this.currentPage.update(n => n + 1); }
  prevPage(): void { if (this.currentPage() > 1) this.currentPage.update(n => n - 1); }

  // ── Workflow Status & Handler Helpers ──────────────────────────────────────
  getWorkflowStatus(b: Reservation): WorkflowStatus {
    const details = (b as any).reservation_details_json || {};
    const wf = (details.workflow_status || '').toUpperCase();
    if (['PENDING', 'IN_TREATMENT', 'AWAIT', 'ACCEPTED', 'PAID', 'REJECTED', 'CANCELLED'].includes(wf)) {
      return wf as WorkflowStatus;
    }
    const raw = (b.status || 'PENDING').toUpperCase();
    if (raw === 'PAID') return 'PAID';
    return (raw as WorkflowStatus) || 'PENDING';
  }

  getHandlerName(b: Reservation): string {
    const details = (b as any).reservation_details_json || {};
    return (details.handler_name || '').trim();
  }

  getCustomInvoice(b: Reservation): any | null {
    const details = (b as any).reservation_details_json || {};
    return details.custom_invoice || null;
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

  quickTakeOver(booking: Reservation): void {
    const name = this.savedHandlerName;
    if (name) {
      localStorage.setItem('eyang_admin_handler_name', name);
      this.setWorkflowStatus(booking, 'IN_TREATMENT', name);
    } else {
      this.openTreatmentPrompt(booking);
    }
  }

  saveAndPrintInvoice(): void {
    if (!this.invoiceTarget) return;
    this.isSavingInvoice = true;
    const payload = {
      ...this.invoiceForm,
      total: this.invoiceTotal,
      generated_at: new Date().toISOString(),
    };
    this.estateService.updateReservationWorkflow(this.invoiceTarget.id, {
      custom_invoice: payload,
    }).subscribe({
      next: (updated) => {
        this.isSavingInvoice = false;
        this.updateBookingInList(this.invoiceTarget!.id, updated, false);
        this.invoiceTarget = updated;
        this.showToast('Facture enregistrée.', 'success');
        this.printMinimalInvoice();
      },
      error: () => {
        this.isSavingInvoice = false;
        this.showToast('Erreur lors de l’enregistrement de la facture.', 'error');
      }
    });
  }

  // ── Multi-Admin Treatment Prompt ───────────────────────────────────────────
  openTreatmentPrompt(booking: Reservation): void {
    this.treatmentTarget = booking;
    const saved = localStorage.getItem('eyang_admin_handler_name') || '';
    const userFull = this.authService.currentUser?.name || '';
    this.treatmentAdminName = saved || userFull || '';
    this.showTreatmentModal = true;
  }

  closeTreatmentModal(): void {
    this.showTreatmentModal = false;
    this.treatmentTarget = null;
  }

  confirmTreatment(): void {
    const name = this.treatmentAdminName.trim();
    if (!name || !this.treatmentTarget) {
      this.showToast('Veuillez saisir votre nom (ex : Natacha).', 'warning');
      return;
    }
    localStorage.setItem('eyang_admin_handler_name', name);
    const target = this.treatmentTarget;
    this.closeTreatmentModal();
    this.setWorkflowStatus(target, 'IN_TREATMENT', name);
  }

  setWorkflowStatus(booking: Reservation, wfStatus: WorkflowStatus, handlerName?: string): void {
    if (!booking.id || this.isUpdating()) return;

    if (booking.is_legacy) {
      if (wfStatus === 'ACCEPTED') {
        this.estateService.acceptQuickOrder(booking.id).subscribe({
          next: () => { this.updateBookingInList(booking.id, 'ACCEPTED', true); this.showToast('Réservation acceptée.', 'success'); },
          error: () => this.showToast('Erreur lors de la mise à jour.', 'error')
        });
      } else if (wfStatus === 'REJECTED') {
        this.estateService.rejectQuickOrder(booking.id).subscribe({
          next: () => { this.updateBookingInList(booking.id, 'REJECTED', true); this.showToast('Réservation refusée.', 'warning'); },
          error: () => this.showToast('Erreur lors de la mise à jour.', 'error')
        });
      }
      return;
    }

    this.isUpdating.set(true);
    this.estateService.updateReservationWorkflow(booking.id, {
      workflow_status: wfStatus as any,
      handler_name: handlerName,
    }).subscribe({
      next: (updated) => {
        this.isUpdating.set(false);
        this.updateBookingInList(booking.id, updated, false);
        if (this.viewBooking?.id === booking.id) this.viewBooking = updated;
        this.showToast(`Statut mis à jour : ${this.statusLabel(wfStatus)}`, 'success');
      },
      error: (err) => {
        this.isUpdating.set(false);
        this.showToast(err?.error?.error || 'Impossible de mettre à jour le statut.', 'error');
      }
    });
  }

  // ── Minimalistic Invoice Builder ───────────────────────────────────────────
  openInvoiceBuilder(booking: Reservation): void {
    this.invoiceTarget = booking;
    const existing = this.getCustomInvoice(booking);
    const details = (booking as any).reservation_details_json || {};
    const roomCat = details.room_category || {};

    let defaultMonths = 1;
    if (booking.check_in && booking.check_out) {
      const d1 = new Date(booking.check_in);
      const d2 = new Date(booking.check_out);
      defaultMonths = Math.max(1, (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth()));
    }

    if (existing) {
      this.invoiceForm = { ...existing };
    } else {
      const rent = Number(roomCat.price_per_month || roomCat.price || 0);
      this.invoiceForm = {
        invoice_number: `FAC-${new Date().getFullYear()}-${String(booking.id).padStart(4, '0')}`,
        client_name: booking.client_name || 'Client',
        estate_name: booking.estate_name || 'Cité',
        room_label: `${booking.room_category_name || 'Chambre'}${(booking as any).room_number ? ' · ' + (booking as any).room_number : ''}`,
        monthly_rent: rent,
        months: defaultMonths,
        deposit: rent,
        extra_fees: 0,
        discount: 0,
        note: 'Paiement par Mobile Money ou en espèces auprès de la caisse.',
      };
    }
    this.showInvoiceModal = true;
  }

  closeInvoiceModal(): void {
    this.showInvoiceModal = false;
    this.invoiceTarget = null;
  }

  get invoiceTotal(): number {
    const f = this.invoiceForm;
    const rentTotal = (Number(f.monthly_rent) || 0) * Math.max(1, Number(f.months) || 1);
    return Math.max(0, rentTotal + (Number(f.deposit) || 0) + (Number(f.extra_fees) || 0) - (Number(f.discount) || 0));
  }

  saveCustomInvoice(): void {
    if (!this.invoiceTarget) return;
    this.isSavingInvoice = true;
    const payload = {
      ...this.invoiceForm,
      total: this.invoiceTotal,
      generated_at: new Date().toISOString(),
    };
    this.estateService.updateReservationWorkflow(this.invoiceTarget.id, {
      custom_invoice: payload,
    }).subscribe({
      next: (updated) => {
        this.isSavingInvoice = false;
        this.updateBookingInList(this.invoiceTarget!.id, updated, false);
        this.invoiceTarget = updated;
        this.showToast('Facture enregistrée et prête à imprimer.', 'success');
      },
      error: () => {
        this.isSavingInvoice = false;
        this.showToast('Erreur lors de l’enregistrement de la facture.', 'error');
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
        .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #E2E8F0; padding-bottom: 16px; margin-bottom: 24px; }
        .brand { font-size: 20px; font-weight: 800; }
        .inv-no { font-size: 13px; color: #475569; text-align: right; }
        .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; font-size: 14px; }
        .meta div span { display: block; font-size: 11px; text-transform: uppercase; color: #64748B; margin-bottom: 3px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px; }
        th, td { padding: 10px 8px; border-bottom: 1px solid #E2E8F0; text-align: left; }
        th { font-size: 11px; text-transform: uppercase; color: #64748B; }
        td:last-child, th:last-child { text-align: right; }
        .total-row td { font-size: 16px; font-weight: 800; border-top: 2px solid #0F172A; border-bottom: none; padding-top: 14px; }
        .note { font-size: 12px; color: #475569; background: #F8FAFC; padding: 12px; border-radius: 8px; border: 1px solid #E2E8F0; }
      </style></head><body>
        <div class="top">
          <div><div class="brand">Eyang Estate</div><div style="font-size:12px;color:#64748B;">Facture de réservation</div></div>
          <div class="inv-no"><strong>${f.invoice_number}</strong><br>${new Date().toLocaleDateString('fr-FR')}</div>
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
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    }
  }

  openView(booking: Reservation): void {
    this.router.navigate(['/app-admin/bookings', booking.id], {
      queryParams: booking.is_legacy ? { legacy: '1' } : undefined
    });
  }

  closeViewModal(): void {
    this.showViewModal = false;
    this.viewBooking = null;
  }

  private updateBookingInList(id: number, data: any, isLegacy: boolean): void {
    this.allBookings.update(list => {
      const idx = list.findIndex(b => b.id === id && !!b.is_legacy === isLegacy);
      if (idx !== -1) {
        if (typeof data === 'string') {
          list[idx] = { ...list[idx], status: data as any };
        } else {
          list[idx] = data;
        }
      }
      return [...list];
    });
  }

  delete(booking: Reservation): void {
    const msg = `Supprimer la réservation de "${booking.client_name}" ?`;
    if (!confirm(msg)) return;

    if (booking.is_legacy) {
      this.estateService.deleteAdminBooking(booking.id).subscribe({
        next: () => {
          this.allBookings.update(list => list.filter(b => !(b.id === booking.id && b.is_legacy)));
          this.showToast('Réservation supprimée.', 'info');
        },
        error: () => this.showToast('Erreur lors de la suppression.', 'error')
      });
      return;
    }

    this.estateService.cancelReservation(booking.id).subscribe({
      next: () => {
        this.allBookings.update(list => list.filter(b => !(b.id === booking.id && !b.is_legacy)));
        this.showToast('Réservation annulée.', 'info');
      },
      error: () => this.showToast('Erreur lors de l’annulation.', 'error')
    });
  }

  openBill(booking: Reservation): void {
    this.estateService.openBill(booking);
  }

  formatDate(d: string): string {
    if (!d) return '–';
    return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  dismissToast(id: number): void { this.toasts = this.toasts.filter(t => t.id !== id); }

  showToast(message: string, type: Toast['type'] = 'success'): void {
    const id = ++this.toastCounter;
    this.toasts.push({ id, type, message });
    setTimeout(() => this.toasts = this.toasts.filter(t => t.id !== id), 4000);
  }
}
