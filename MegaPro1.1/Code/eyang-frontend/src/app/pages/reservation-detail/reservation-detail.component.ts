import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  LucideAngularModule,
  ArrowLeft, Calendar, Home, Bed, MapPin, FileText,
  Printer, CheckCircle, XCircle, MessageSquare, Sparkles,
  ShieldCheck, Layers, DollarSign, ExternalLink
} from 'lucide-angular';
import {
  EstateService,
  Reservation,
  Estate,
  RoomCategory,
  Supplement,
  EstateCharacteristic,
  getAbsoluteUrl
} from '../../services/estate.service';
import { openPrintableInvoicePdf, buildInvoiceFormFromBooking } from '../../utils/invoice-pdf';
import { catchError, forkJoin, of } from 'rxjs';

@Component({
  selector: 'app-reservation-detail',
  standalone: true,
  imports: [CommonModule, RouterModule, LucideAngularModule],
  templateUrl: './reservation-detail.component.html',
  styleUrl: './reservation-detail.component.css'
})
export class ReservationDetailComponent implements OnInit {
  readonly BackIcon = ArrowLeft;
  readonly CalendarIcon = Calendar;
  readonly HomeIcon = Home;
  readonly BedIcon = Bed;
  readonly MapPinIcon = MapPin;
  readonly FileIcon = FileText;
  readonly PrinterIcon = Printer;
  readonly CheckIcon = CheckCircle;
  readonly XIcon = XCircle;
  readonly MessageIcon = MessageSquare;
  readonly SparklesIcon = Sparkles;
  readonly ShieldIcon = ShieldCheck;
  readonly LayersIcon = Layers;
  readonly DollarIcon = DollarSign;
  readonly ExternalIcon = ExternalLink;

  isLoading = signal(true);
  isCancelling = signal(false);
  booking = signal<Reservation | null>(null);
  estate = signal<Estate | null>(null);
  characteristics = signal<EstateCharacteristic[]>([]);
  supplements = signal<Supplement[]>([]);
  lightboxUrl = signal<string | null>(null);
  errorMsg = signal('');
  notice = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private estateService: EstateService
  ) {}

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    const isLegacy = this.route.snapshot.queryParamMap.get('legacy') === '1';
    if (!id) {
      this.errorMsg.set('Identifiant de réservation invalide.');
      this.isLoading.set(false);
      return;
    }

    this.estateService.getUnifiedReservations('client')
      .pipe(catchError(() => of([])))
      .subscribe(list => {
        const match = list.find(b => b.id === id && !!b.is_legacy === isLegacy)
          || list.find(b => b.id === id);
        if (!match) {
          this.errorMsg.set('Réservation introuvable.');
        } else {
          this.booking.set(match);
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
      this.estateService.getRoomCategory(b.room_category)
        .pipe(catchError(() => of(null)))
        .subscribe(rc => {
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

  get detailsJson(): any {
    return (this.booking() as any)?.reservation_details_json || {};
  }

  get snapshotEstate(): any {
    return this.detailsJson.estate || {};
  }

  get snapshotRoom(): any {
    return this.detailsJson.room_category || {};
  }

  get snapshotUnit(): any {
    return this.detailsJson.room || this.detailsJson.unit || {};
  }

  get bookingAny(): any {
    return this.booking() || {};
  }

  get roomAny(): any {
    return this.reservedRoomCategory || this.snapshotRoom || {};
  }

  charName(c: any): string {
    return c?.characteristic_name || c?.title || c?.name || '';
  }

  charDesc(c: any): string {
    return c?.description || c?.value || '';
  }

  get reservedRoomCategory(): RoomCategory | null {
    const b = this.booking();
    const e = this.estate();
    if (!b || !e) return null;
    return (e.room_categories || []).find(rc => rc.id === b.room_category) || null;
  }

  get workflowStatus(): string {
    const b = this.booking();
    if (!b) return 'PENDING';
    const wf = (this.detailsJson.workflow_status || '').toUpperCase();
    if (wf) return wf;
    return (b.status || 'PENDING').toUpperCase();
  }

  get handlerName(): string {
    return (this.detailsJson.handler_name || '').trim();
  }

  get visitRequired(): boolean {
    return !!this.detailsJson.visit_required;
  }

  get scheduledVisits(): any[] {
    const list = Array.isArray(this.detailsJson.visits) ? this.detailsJson.visits : [];
    return list.filter((v: any) => v.status !== 'CANCELLED');
  }

  get customInvoice(): any | null {
    return this.detailsJson.custom_invoice || null;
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

  get roomPositionLabel(): string {
    const u = this.snapshotUnit;
    const d = this.detailsJson;
    const noteRoom = this.parsedNoteItems.find(x => /chambre|room|unit/i.test(x.label))?.value || '';
    const parts: string[] = [];
    const bldg = u.building || d.building || u.building_name;
    const floor = u.floor || d.floor || u.floor_label;
    const num = u.room_number || u.room_name || u.label || d.room_number || (this.booking() as any)?.room_number;
    const ext = u.extremity || d.extremity || u.position;
    if (bldg) parts.push(`Bâtiment ${bldg}`);
    if (floor) parts.push(`Étage ${floor}`);
    if (num) parts.push(`Chambre ${num}`);
    if (ext) parts.push(`Position : ${ext}`);
    if (noteRoom && (!bldg || !floor)) return noteRoom;
    return parts.join(' · ') || noteRoom;
  }

  get roomEquipmentsList(): string[] {
    const rc: any = this.reservedRoomCategory || this.snapshotRoom || {};
    const snap: any = this.snapshotRoom || {};
    const list: string[] = [];
    const eqArrays = [rc.equipment, rc.equipments, snap.equipment, snap.equipments];
    for (const arr of eqArrays) {
      if (!Array.isArray(arr)) continue;
      for (const eq of arr) {
        if (typeof eq === 'string') {
          if (eq && !list.includes(eq)) list.push(eq);
          continue;
        }
        const base = eq?.equipment_name || eq?.name || eq?.title || '';
        if (!base) continue;
        const qty = Number(eq?.quantity || 1);
        const cond = eq?.condition === 'NEW' ? 'Neuf' : eq?.condition === 'GOOD' ? 'Bon état' : '';
        const detail = [qty > 1 ? `×${qty}` : '', cond, eq?.part || ''].filter(Boolean).join(', ');
        const label = detail ? `${base} (${detail})` : base;
        if (!list.includes(label)) list.push(label);
      }
    }
    if (rc.wifi || snap.wifi) list.push('WiFi en chambre');
    if (rc.tv || snap.tv) list.push('Télévision');
    if (rc.fridge || snap.fridge) list.push('Réfrigérateur');
    if (rc.internal_bathroom || snap.internal_bathroom) list.push('Douche interne');
    if (rc.balcony || snap.balcony) list.push('Balcon');
    if (rc.kitchen_corner || snap.kitchen_corner) list.push('Coin cuisine');
    if (rc.furnished || snap.furnished) list.push('Chambre meublée');
    return Array.from(new Set(list));
  }

  get estateEquipmentsList(): string[] {
    const e = (this.estate() || this.snapshotEstate) as any;
    if (!e) return [];
    const list: string[] = [];
    if (Array.isArray(e.equipments)) {
      for (const eq of e.equipments) {
        const name = typeof eq === 'string' ? eq : (eq?.name || eq?.equipment_name || '');
        if (name && !list.includes(name)) list.push(name);
      }
    }
    const flags: [string, string][] = [
      ['forage', 'Forage autonome (Eau)'],
      ['borehole_forage', 'Forage autonome (Eau)'],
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
    if (Array.isArray(ep.custom_equipments)) {
      for (const ce of ep.custom_equipments) {
        if (ce && !list.includes(ce)) list.push(ce);
      }
    }
    return list;
  }

  get selectedSupplementsDetailed(): Supplement[] {
    const b = this.booking() as any;
    const ids: number[] = Array.isArray(b?.selected_supplements) ? b.selected_supplements : [];
    return this.supplements().filter(s => ids.includes(s.id));
  }

  get parsedNoteItems(): { label: string; value: string }[] {
    const raw = (this.booking()?.note || '').trim();
    if (!raw) return [];
    return raw.split('|').map(part => {
      const idx = part.indexOf(':');
      if (idx > 0) {
        return { label: part.slice(0, idx).trim(), value: part.slice(idx + 1).trim() };
      }
      return { label: 'Note', value: part.trim() };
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

  get canDownloadBill(): boolean {
    const wf = this.workflowStatus;
    return wf === 'ACCEPTED' || wf === 'CONFIRMED' || wf === 'PAID' || !!this.customInvoice;
  }

  get canCancel(): boolean {
    const wf = this.workflowStatus;
    return wf === 'PENDING' || wf === 'IN_TREATMENT' || wf === 'AWAIT';
  }

  statusLabel(wf: string): string {
    const map: Record<string, string> = {
      PENDING: 'En attente',
      IN_TREATMENT: 'En traitement',
      AWAIT: 'En attente client',
      ACCEPTED: 'Confirmée',
      CONFIRMED: 'Confirmée',
      PAID: 'Payée',
      REJECTED: 'Refusée',
      CANCELLED: 'Annulée',
    };
    return map[wf] || wf;
  }

  statusClass(wf: string): string {
    if (wf === 'ACCEPTED' || wf === 'CONFIRMED' || wf === 'PAID') return 'st-ok';
    if (wf === 'REJECTED' || wf === 'CANCELLED') return 'st-bad';
    if (wf === 'IN_TREATMENT') return 'st-info';
    return 'st-wait';
  }

  downloadInvoice(): void {
    const b = this.booking();
    if (!b) return;
    const est = this.estate();
    const rc = this.reservedRoomCategory;
    const locParts = [est?.location || this.snapshotEstate?.location, est?.distance ? `${est.distance} m du campus` : ''].filter(Boolean);
    const roomName = rc?.name || this.snapshotRoom?.name || b.room_category_name || 'Chambre';
    const fullRoomLabel = this.roomPositionLabel ? `${roomName} · ${this.roomPositionLabel}` : roomName;
    const enriched = buildInvoiceFormFromBooking(b, {
      ...(this.customInvoice || {}),
      estate_name: est?.name || this.snapshotEstate?.name || b.estate_name || 'Cité',
      estate_location: locParts.join(' · ') || b.estate_location || '',
      room_label: fullRoomLabel,
      room_description: rc?.description || this.snapshotRoom?.description || '',
      equipments_summary: this.roomEquipmentsList,
      included_services: this.estateEquipmentsList,
      characteristics_summary: this.characteristics().map(c => [this.charName(c), this.charDesc(c)].filter(Boolean).join(': ')).filter(Boolean),
    });
    openPrintableInvoicePdf(b.id, enriched);
  }

  cancelBooking(): void {
    const b = this.booking();
    if (!b || this.isCancelling()) return;
    if (!confirm('Voulez-vous vraiment annuler cette réservation ?')) return;
    this.isCancelling.set(true);
    this.estateService.cancelReservation(b.id).subscribe({
      next: () => {
        this.isCancelling.set(false);
        this.booking.set({ ...b, status: 'CANCELLED' });
        this.notice.set({ type: 'success', text: 'Réservation annulée.' });
      },
      error: () => {
        this.isCancelling.set(false);
        this.notice.set({ type: 'error', text: 'Impossible d’annuler pour le moment.' });
      }
    });
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }

  openEstate(): void {
    const estId = this.estate()?.id || this.snapshotEstate?.id;
    if (estId) this.router.navigate(['/housing', estId]);
  }
}
