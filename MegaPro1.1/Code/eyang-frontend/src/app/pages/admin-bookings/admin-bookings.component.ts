import { Component, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  LucideAngularModule,
  Calendar, Loader, Phone, Trash2, Search, CheckCircle, XCircle,
  Info, AlertCircle, Eye, FileText, ChevronLeft, ChevronRight,
  UserCheck, Clock, CreditCard, Printer, MessageSquare
} from 'lucide-angular';
import { EstateService, Reservation } from '../../services/estate.service';
import { AuthService } from '../../services/auth.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
  ConfigurableInvoiceData,
  buildInvoiceFormFromBooking,
  computeInvoiceTotal,
  openPrintableInvoicePdf
} from '../../utils/invoice-pdf';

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
  readonly NoteIcon        = MessageSquare;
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
  invoiceForm: ConfigurableInvoiceData = buildInvoiceFormFromBooking({ id: 0 } as Reservation);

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

  isVisitRequired(b: Reservation): boolean {
    const details = (b as any).reservation_details_json || {};
    return !!details.visit_required || (Array.isArray(details.visits) && details.visits.some((v: any) => v.status === 'SCHEDULED'));
  }

  getNextVisit(b: Reservation): any | null {
    const details = (b as any).reservation_details_json || {};
    const list = Array.isArray(details.visits) ? details.visits : [];
    return list.find((v: any) => v.status === 'SCHEDULED') || list[0] || null;
  }

  getNotesCount(b: Reservation): number {
    const details = (b as any).reservation_details_json || {};
    return Array.isArray(details.tracking_notes) ? details.tracking_notes.length : 0;
  }

  getTrackingNotes(b: Reservation | null): any[] {
    if (!b) return [];
    const details = (b as any).reservation_details_json || {};
    return Array.isArray(details.tracking_notes) ? details.tracking_notes : [];
  }

  showNoteModal = false;
  noteTarget: Reservation | null = null;
  newNoteText = '';
  isSavingNote = false;

  openNoteModal(b: Reservation): void {
    this.noteTarget = b;
    this.newNoteText = '';
    this.showNoteModal = true;
  }

  closeNoteModal(): void {
    this.showNoteModal = false;
    this.noteTarget = null;
    this.newNoteText = '';
  }

  saveQuickNote(): void {
    const b = this.noteTarget;
    const txt = this.newNoteText.trim();
    if (!b || !txt || this.isSavingNote) return;
    this.isSavingNote = true;
    const entry = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      author: this.savedHandlerName || 'Admin',
      text: txt,
      created_at: new Date().toISOString(),
    };
    const nextNotes = [entry, ...this.getTrackingNotes(b)];
    this.estateService.updateReservationWorkflow(b.id, { tracking_notes: nextNotes } as any).subscribe({
      next: (updated) => {
        this.isSavingNote = false;
        this.allBookings.update(list => list.map(x => x.id === b.id && !x.is_legacy ? updated : x));
        this.noteTarget = updated;
        this.newNoteText = '';
        this.showToast('Note / remarque enregistrée.', 'success');
      },
      error: () => {
        this.isSavingNote = false;
        this.showToast('Erreur lors de l’enregistrement de la note.', 'error');
      }
    });
  }

  removeQuickNote(noteId: string): void {
    const b = this.noteTarget;
    if (!b || this.isSavingNote) return;
    this.isSavingNote = true;
    const nextNotes = this.getTrackingNotes(b).filter(n => n.id !== noteId);
    this.estateService.updateReservationWorkflow(b.id, { tracking_notes: nextNotes } as any).subscribe({
      next: (updated) => {
        this.isSavingNote = false;
        this.allBookings.update(list => list.map(x => x.id === b.id && !x.is_legacy ? updated : x));
        this.noteTarget = updated;
        this.showToast('Note supprimée.', 'info');
      },
      error: () => {
        this.isSavingNote = false;
        this.showToast('Erreur lors de la suppression.', 'error');
      }
    });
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

  onStatusSelect(booking: Reservation, nextStatus: WorkflowStatus): void {
    if (nextStatus === this.getWorkflowStatus(booking)) return;
    if (nextStatus === 'IN_TREATMENT' && !this.getHandlerName(booking)) {
      if (this.savedHandlerName) {
        this.setWorkflowStatus(booking, 'IN_TREATMENT', this.savedHandlerName);
      } else {
        this.openTreatmentPrompt(booking);
      }
      return;
    }
    this.setWorkflowStatus(booking, nextStatus);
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
    this.invoiceForm = buildInvoiceFormFromBooking(booking, this.getCustomInvoice(booking));
    this.showInvoiceModal = true;
  }

  closeInvoiceModal(): void {
    this.showInvoiceModal = false;
    this.invoiceTarget = null;
  }

  get invoiceTotal(): number {
    return computeInvoiceTotal(this.invoiceForm);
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
        this.showToast('Facture & contrat enregistrés.', 'success');
      },
      error: () => {
        this.isSavingInvoice = false;
        this.showToast('Erreur lors de l’enregistrement de la facture.', 'error');
      }
    });
  }

  printMinimalInvoice(): void {
    if (!this.invoiceTarget) return;
    openPrintableInvoicePdf(this.invoiceTarget.id, this.invoiceForm);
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
