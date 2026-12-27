import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  ArrowLeft, Calendar, User, Phone, Mail, Home, Bed,
  FileText, Printer, CheckCircle, XCircle, UserCheck, Loader, Save, SlidersHorizontal
} from 'lucide-angular';
import { EstateService, Reservation, Estate, RoomCategory, Supplement, EstateCharacteristic, getAbsoluteUrl } from '../../services/estate.service';
import { AuthService } from '../../services/auth.service';
import { WorkflowStatus } from '../admin-bookings/admin-bookings.component';
import {
  ConfigurableInvoiceData,
  buildInvoiceFormFromBooking,
  computeInvoiceTotal,
  openPrintableInvoicePdf
} from '../../utils/invoice-pdf';
import { catchError, forkJoin, of } from 'rxjs';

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
  readonly SaveIcon      = Save;
  readonly ConfigIcon    = SlidersHorizontal;

  isLoading  = signal(true);
  isUpdating = signal(false);
  booking    = signal<Reservation | null>(null);
  estate     = signal<Estate | null>(null);
  characteristics = signal<EstateCharacteristic[]>([]);
  supplements     = signal<Supplement[]>([]);
  lightboxUrl     = signal<string | null>(null);
  errorMsg   = signal('');
  notice     = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  // Treatment modal
  showTreatmentModal = false;
  handlerNameInput = '';

  // Full reservation configuration form
  isSavingConfig = false;
  configForm = {
    room_id: '' as string | number,
    check_in: '',
    check_out: '',
    total_price: 0,
    workflow_status: 'PENDING' as WorkflowStatus,
    handler_name: '',
    note: '',
    admin_note: '',
    selected_supplements: [] as number[],
  };

  // Visits & Tracking Notes
  isSavingVisits = false;
  isSavingNotes  = false;
  newVisit = {
    scheduled_at: '',
    location: '',
    agent: '',
    note: '',
  };
  newTrackingNote = '';

  // Minimalistic Invoice Configurator
  showInvoiceModal = false;
  isSavingInvoice = false;
  invoiceForm: ConfigurableInvoiceData = buildInvoiceFormFromBooking({ id: 0 } as Reservation);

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
          this.initConfigForm(match);
          this.loadFullEstateDetails(match);
        }
        this.isLoading.set(false);
      });
  }

  private loadFullEstateDetails(b: Reservation): void {
    const details = (b as any).reservation_details_json || {};
    const estId = Number(details.estate?.id || (b as any).estate || 0);
    if (estId > 0) {
      this.fetchEstateBundle(estId);
      return;
    }
    if (b.room_category) {
      this.estateService.getRoomCategory(b.room_category).pipe(catchError(() => of(null))).subscribe(rc => {
        if (rc?.estate) this.fetchEstateBundle(rc.estate);
      });
    }
  }

  private fetchEstateBundle(estateId: number): void {
    forkJoin({
      estate: this.estateService.getEstate(estateId).pipe(catchError(() => of(null))),
      chars: this.estateService.getEstateCharacteristics(estateId).pipe(catchError(() => of([]))),
      supps: this.estateService.getEstateSupplements(estateId).pipe(catchError(() => of([]))),
    }).subscribe(({ estate, chars, supps }) => {
      if (estate) this.estate.set(estate);
      this.characteristics.set(chars || []);
      this.supplements.set(supps || []);
    });
  }

  get reservedRoomCategory(): RoomCategory | null {
    const b = this.booking();
    const e = this.estate();
    if (!b || !e) return null;
    return (e.room_categories || []).find(rc => rc.id === b.room_category) || null;
  }

  get estatePhotos(): string[] {
    const e = this.estate();
    if (!e?.images?.length) return [];
    return e.images.map(img => getAbsoluteUrl(img.image, 800)).filter(Boolean);
  }

  get roomPhotos(): string[] {
    const rc = this.reservedRoomCategory;
    if (!rc?.images?.length) return [];
    return rc.images.map(img => getAbsoluteUrl(img.image, 800)).filter(Boolean);
  }

  get estateEquipmentsList(): string[] {
    const e = this.estate() as any;
    if (!e) return [];
    const list: string[] = [];
    const flags: [string, string][] = [
      ['forage', 'Forage autonome'],
      ['borehole_forage', 'Forage autonome'],
      ['generator', 'Groupe électrogène'],
      ['generator_available', 'Groupe électrogène'],
      ['wifi', 'WiFi Résidence'],
      ['fence', 'Clôture & Barrière'],
      ['security_guard', 'Gardien de sécurité'],
      ['caretaker', 'Concierge résident'],
      ['cctv', 'Caméras de surveillance'],
      ['parking', 'Parking interne'],
      ['cleaning_service', 'Service de propreté'],
      ['restaurant', 'Restaurant / Cantine'],
      ['restaurant_on_site', 'Restaurant / Cantine'],
      ['water_bills', 'Eau incluse'],
      ['electricity_bills', 'Électricité incluse'],
      ['Terrain_de_sport', 'Espace sport'],
    ];
    for (const [key, label] of flags) {
      if (e[key] && !list.includes(label)) list.push(label);
    }
    const ep = e.custom_characteristics?.extra_perks || {};
    const epLabels: Record<string, string> = {
      water_tank: 'Château d’eau / Cuve réserve',
      solar_backup: 'Éclairage solaire de secours',
      night_lighting: 'Éclairage extérieur nocturne',
      study_room: 'Salle d’étude',
      laundry_area: 'Lavoir & séchoir',
      shared_kitchen: 'Cuisine commune',
    };
    for (const [k, lbl] of Object.entries(epLabels)) {
      if (ep[k] && !list.includes(lbl)) list.push(lbl);
    }
    return list;
  }

  get selectedSupplementsDetailed(): Supplement[] {
    const b = this.booking() as any;
    const ids: number[] = Array.isArray(b?.selected_supplements) ? b.selected_supplements : [];
    const all = this.supplements();
    return all.filter(s => ids.includes(s.id));
  }

  get freeSupplementsList(): Supplement[] {
    return this.supplements().filter(s => !s.is_paid_service);
  }

  get paidSupplementsList(): Supplement[] {
    return this.supplements().filter(s => s.is_paid_service);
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

  initConfigForm(b: Reservation): void {
    const details = (b as any).reservation_details_json || {};
    this.configForm = {
      room_id: (b as any).room || '',
      check_in: (b.check_in || '').slice(0, 10),
      check_out: (b.check_out || '').slice(0, 10),
      total_price: Number(b.total_price) || 0,
      workflow_status: this.workflowStatus,
      handler_name: details.handler_name || '',
      note: b.note || '',
      admin_note: details.admin_note || '',
      selected_supplements: Array.isArray((b as any).selected_supplements) ? [...(b as any).selected_supplements] : [],
    };
    if (!this.newVisit.location) {
      this.newVisit.location = b.estate_name || '';
    }
    if (!this.newVisit.agent) {
      this.newVisit.agent = details.handler_name || this.savedHandlerName || '';
    }
  }

  get visitRequired(): boolean {
    const details = ((this.booking() as any)?.reservation_details_json) || {};
    return !!details.visit_required;
  }

  get visitsList(): any[] {
    const details = ((this.booking() as any)?.reservation_details_json) || {};
    return Array.isArray(details.visits) ? details.visits : [];
  }

  get trackingNotesList(): any[] {
    const details = ((this.booking() as any)?.reservation_details_json) || {};
    return Array.isArray(details.tracking_notes) ? details.tracking_notes : [];
  }

  toggleVisitRequired(): void {
    const b = this.booking();
    if (!b || b.is_legacy || this.isSavingVisits) return;
    const nextVal = !this.visitRequired;
    this.isSavingVisits = true;
    this.estateService.updateReservationWorkflow(b.id, {
      visit_required: nextVal,
    } as any).subscribe({
      next: (updated) => {
        this.isSavingVisits = false;
        this.booking.set(updated);
        this.flash('success', nextVal ? 'Visite client marquée comme requise.' : 'Indicateur de visite désactivé.');
      },
      error: () => {
        this.isSavingVisits = false;
        this.flash('error', 'Impossible de mettre à jour la visite.');
      }
    });
  }

  addVisit(): void {
    const b = this.booking();
    if (!b || b.is_legacy || this.isSavingVisits) return;
    if (!this.newVisit.scheduled_at) {
      this.flash('error', 'Veuillez choisir une date et heure pour la visite.');
      return;
    }
    this.isSavingVisits = true;
    const visitItem = {
      id: `vis-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      scheduled_at: this.newVisit.scheduled_at,
      location: this.newVisit.location.trim() || b.estate_name || '',
      agent: this.newVisit.agent.trim() || this.handlerName || this.savedHandlerName || '',
      note: this.newVisit.note.trim(),
      status: 'SCHEDULED',
      created_at: new Date().toISOString(),
    };
    const nextVisits = [visitItem, ...this.visitsList];
    this.estateService.updateReservationWorkflow(b.id, {
      visit_required: true,
      visits: nextVisits,
    } as any).subscribe({
      next: (updated) => {
        this.isSavingVisits = false;
        this.booking.set(updated);
        this.newVisit.scheduled_at = '';
        this.newVisit.note = '';
        this.flash('success', 'Visite planifiée et enregistrée.');
      },
      error: () => {
        this.isSavingVisits = false;
        this.flash('error', 'Erreur lors de la planification de la visite.');
      }
    });
  }

  updateVisitStatus(visitId: string, status: 'SCHEDULED' | 'DONE' | 'CANCELLED'): void {
    const b = this.booking();
    if (!b || b.is_legacy || this.isSavingVisits) return;
    this.isSavingVisits = true;
    const nextVisits = this.visitsList.map(v => v.id === visitId ? { ...v, status } : v);
    this.estateService.updateReservationWorkflow(b.id, { visits: nextVisits } as any).subscribe({
      next: (updated) => {
        this.isSavingVisits = false;
        this.booking.set(updated);
        this.flash('success', 'Statut de visite mis à jour.');
      },
      error: () => {
        this.isSavingVisits = false;
        this.flash('error', 'Erreur lors de la mise à jour de la visite.');
      }
    });
  }

  removeVisit(visitId: string): void {
    const b = this.booking();
    if (!b || b.is_legacy || this.isSavingVisits) return;
    this.isSavingVisits = true;
    const nextVisits = this.visitsList.filter(v => v.id !== visitId);
    this.estateService.updateReservationWorkflow(b.id, { visits: nextVisits } as any).subscribe({
      next: (updated) => {
        this.isSavingVisits = false;
        this.booking.set(updated);
        this.flash('success', 'Visite supprimée.');
      },
      error: () => {
        this.isSavingVisits = false;
        this.flash('error', 'Erreur lors de la suppression.');
      }
    });
  }

  addTrackingNote(): void {
    const b = this.booking();
    const txt = this.newTrackingNote.trim();
    if (!b || b.is_legacy || !txt || this.isSavingNotes) return;
    this.isSavingNotes = true;
    const entry = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      author: this.savedHandlerName || 'Admin',
      text: txt,
      created_at: new Date().toISOString(),
    };
    const nextNotes = [entry, ...this.trackingNotesList];
    this.estateService.updateReservationWorkflow(b.id, { tracking_notes: nextNotes } as any).subscribe({
      next: (updated) => {
        this.isSavingNotes = false;
        this.booking.set(updated);
        this.newTrackingNote = '';
        this.flash('success', 'Note ajoutée au suivi du dossier.');
      },
      error: () => {
        this.isSavingNotes = false;
        this.flash('error', 'Erreur lors de l’ajout de la note.');
      }
    });
  }

  removeTrackingNote(noteId: string): void {
    const b = this.booking();
    if (!b || b.is_legacy || this.isSavingNotes) return;
    this.isSavingNotes = true;
    const nextNotes = this.trackingNotesList.filter(n => n.id !== noteId);
    this.estateService.updateReservationWorkflow(b.id, { tracking_notes: nextNotes } as any).subscribe({
      next: (updated) => {
        this.isSavingNotes = false;
        this.booking.set(updated);
        this.flash('success', 'Note supprimée.');
      },
      error: () => {
        this.isSavingNotes = false;
        this.flash('error', 'Erreur lors de la suppression.');
      }
    });
  }

  toggleConfigSupplement(id: number): void {
    const list = this.configForm.selected_supplements;
    const idx = list.indexOf(id);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(id);
  }

  isConfigSupplementSelected(id: number): boolean {
    return this.configForm.selected_supplements.includes(id);
  }

  saveFullConfiguration(): void {
    const b = this.booking();
    if (!b || b.is_legacy || this.isSavingConfig) return;
    this.isSavingConfig = true;
    this.estateService.updateReservationWorkflow(b.id, {
      workflow_status: this.configForm.workflow_status as any,
      handler_name: this.configForm.handler_name.trim(),
      room_id: this.configForm.room_id ? Number(this.configForm.room_id) : null,
      check_in: this.configForm.check_in || undefined,
      check_out: this.configForm.check_out || undefined,
      total_price: Number(this.configForm.total_price) || 0,
      note: this.configForm.note,
      admin_note: this.configForm.admin_note,
      selected_supplements: this.configForm.selected_supplements,
    } as any).subscribe({
      next: (updated) => {
        this.isSavingConfig = false;
        this.booking.set(updated);
        this.initConfigForm(updated);
        this.loadFullEstateDetails(updated);
        this.flash('success', 'Configuration complète du dossier enregistrée.');
      },
      error: (err) => {
        this.isSavingConfig = false;
        this.flash('error', err?.error?.error || 'Erreur lors de la sauvegarde de la configuration.');
      }
    });
  }

  onStatusSelect(nextStatus: WorkflowStatus): void {
    if (nextStatus === this.workflowStatus) return;
    if (nextStatus === 'IN_TREATMENT' && !this.handlerName) {
      if (this.savedHandlerName) {
        this.setWorkflowStatus('IN_TREATMENT', this.savedHandlerName);
      } else {
        this.openTreatmentPrompt();
      }
      return;
    }
    this.setWorkflowStatus(nextStatus);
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
        this.initConfigForm(updated);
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
    this.invoiceForm = buildInvoiceFormFromBooking(b, existing);
    if (!existing) {
      this.invoiceForm.equipments_summary = this.estateEquipmentsList;
      this.invoiceForm.characteristics_summary = this.characteristics()
        .map(c => c.characteristic_name || '')
        .filter(Boolean);
      this.invoiceForm.included_services = this.freeSupplementsList.map(s => s.name);
      const rc = this.reservedRoomCategory;
      if (rc) {
        const roomParts: string[] = [];
        if (rc.surface_area) roomParts.push(`${rc.surface_area} m²`);
        if (rc.wifi) roomParts.push('WiFi');
        if (rc.tv) roomParts.push('TV');
        if (rc.fridge) roomParts.push('Frigo');
        if (rc.description) roomParts.push(rc.description);
        this.invoiceForm.room_description = roomParts.join(' · ');
      }
      const selSupps = this.selectedSupplementsDetailed;
      if (selSupps.length > 0 && !this.invoiceForm.extra_fees) {
        this.invoiceForm.extra_fees = selSupps.reduce((s, x) => s + (Number(x.price) || 0), 0) * this.durationMonths;
      }
    }
    this.showInvoiceModal = true;
  }

  get invoiceTotal(): number {
    return computeInvoiceTotal(this.invoiceForm);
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
        this.flash('success', 'Facture & contrat enregistrés.');
        this.printMinimalInvoice();
      },
      error: () => {
        this.isSavingInvoice = false;
        this.flash('error', 'Erreur lors de l’enregistrement.');
      }
    });
  }

  printMinimalInvoice(): void {
    const b = this.booking();
    if (!b) return;
    openPrintableInvoicePdf(b.id, this.invoiceForm);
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
