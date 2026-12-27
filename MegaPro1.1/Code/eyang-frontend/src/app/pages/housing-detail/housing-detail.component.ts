import { Component, OnInit, HostListener, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
  LucideAngularModule,
  MapPin, Star, Building, ChevronLeft, ChevronRight, Users, Bed, BedDouble,
  LayoutDashboard, Wifi, Zap, Droplets, Utensils, Calendar,
  MessageSquare, Send, X, Images, Loader, CheckCircle, XCircle, AlertCircle,
  Heart, Tv, Thermometer, Phone, Info, Tag, Gift, Package, CheckSquare,
  ParkingCircle, ShieldCheck, Video, Sparkles, Dribbble, Droplet, Box
} from 'lucide-angular';
import { EstateService, Estate, Review, Conversation, RoomCategory, PhysicalRoom, AverageRating, getAbsoluteUrl, Supplement, EstateCharacteristic, RecommendedEstate } from '../../services/estate.service';
import { AuthService, User } from '../../services/auth.service';
import { ActivityTrackerService } from '../../services/activity-tracker.service';
import { RoomGalleryComponent } from '../../components/room-gallery/room-gallery.component';
import { VirtualTour3dComponent, TourScene } from '../../components/virtual-tour-3d/virtual-tour-3d.component';
export interface Toast {
  id: number;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
}

@Component({
  selector: 'app-housing-detail',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, RouterModule, FormsModule, TranslateModule, RoomGalleryComponent, VirtualTour3dComponent],
  templateUrl: './housing-detail.component.html',
  styleUrl: './housing-detail.component.css'
})
export class HousingDetailComponent implements OnInit {
  @ViewChild('msgScroll') msgScroll!: ElementRef;

  readonly ChevronLeftIcon = ChevronLeft;
  readonly ChevronRightIcon = ChevronRight;
  readonly MapPinIcon = MapPin;
  readonly StarIcon = Star;
  readonly BuildingIcon = Building;
  readonly UsersIcon = Users;
  readonly BedIcon = Bed;
  readonly BedDoubleIcon = BedDouble;
  readonly LayoutIcon = LayoutDashboard;
  readonly MessageIcon = MessageSquare;
  readonly CalendarIcon = Calendar;
  readonly SendIcon = Send;
  readonly XIcon = X;
  readonly ZapIconRef = Zap;
  readonly ImagesIcon = Images;
  readonly LoaderIcon = Loader;
  readonly WifiIcon = Wifi;
  readonly DropletsIcon = Droplets;
  readonly UtensilsIcon = Utensils;
  readonly CheckCircleIcon = CheckCircle;
  readonly XCircleIcon = XCircle;
  readonly AlertCircleIcon = AlertCircle;
  readonly HeartIcon = Heart;
  readonly TvIcon = Tv;
  readonly FridgeIcon = Thermometer;
  readonly PhoneIcon = Phone;
  readonly InfoIcon = Info;
  readonly TagIcon = Tag;
  readonly GiftIcon = Gift;
  readonly PackageIcon = Package;
  readonly CheckSquareIcon = CheckSquare;
  readonly ParkingIcon = ParkingCircle;
  readonly SecurityIcon = ShieldCheck;
  readonly VideoIcon = Video;
  readonly SparklesIcon = Sparkles;
  readonly DribbbleIcon = Dribbble;
  readonly DropletIcon = Droplet;
  readonly BoxIcon = Box;

  showVirtualTour = false;
  virtualTourMode: '360' | '3d' = '360';

  housing: Estate | null = null;
  recommendedEstates: RecommendedEstate[] = [];
  hosingEquipmentsWithIcons: { name: string; icon: any; color: string; colorKey: string }[] = [];
  photos: string[] = [];
  reviews: Review[] = [];
  currentUser: User | null = null;
  isLoading = true;
  errorMessage = '';
  isSubmitting = false;
  submitSuccess = false;
  whatsappUrl: string | null = null;
  /** The booking modal scrolls: bring the next actions into view once they render. */
  @ViewChild('bookingDone') set bookingDone(button: ElementRef<HTMLElement> | undefined) {
    button?.nativeElement.scrollIntoView({ block: 'end' });
  }

  // ── Review "show more" ──────────────────────────────────
  readonly REVIEWS_PER_PAGE = 3;
  reviewsDisplayed = 3;

  // ── Room category & physical room selection ───────────────
  selectedRoomCategory: RoomCategory | null = null;
  selectedRoom: PhysicalRoom | null = null;
  selectedRoomLocation = '';
  inspectedRoomSlot: {
    room: PhysicalRoom;
    category: RoomCategory;
    buildingName: string;
    floorLabel: string;
    shortLabel: string;
    corridorPosition?: string;
    unitMeta?: any;
  } | null = null;
  updatingRoomId: number | null = null;
  managerEditMode = false;

  activePhotoIndex = 0;
  showLightbox = false;
  showContactModal = false;
  showMessageModal = false;

  contactForm = { name: '', phone: '', message: '', checkIn: '', checkOut: '', paymentPreference: 'annuel_10' };
  selectedSupplementIds: number[] = [];
  messageText = '';
  isSendingMessage = false;
  isLoadingConversation = false;
  activeConversation: Conversation | null = null;

  // ── Room Gallery state ──────────────────────────────────
  showRoomGallery = false;
  roomGalleryImages: any[] = [];
  roomGalleryIndex = 0;
  supplements: Supplement[] = [];
  characteristics: EstateCharacteristic[] = [];

  // ── Description "show more" ──────────────────────────────
  descriptionExpanded = false;
  readonly DESC_LIMIT = 300;

  // ── Room category pagination ──────────────────────────────
  roomPage = 1;
  roomPageSize = 4;

  get pagedRoomCategories(): RoomCategory[] {
    if (!this.housing) return [];
    const start = (this.roomPage - 1) * this.roomPageSize;
    return this.housing.room_categories.slice(start, start + this.roomPageSize);
  }

  get totalRoomPages(): number {
    if (!this.housing) return 0;
    return Math.ceil(this.housing.room_categories.length / this.roomPageSize);
  }

  setRoomPage(p: number): void {
    if (p >= 1 && p <= this.totalRoomPages) this.roomPage = p;
  }

  openRoomGallery(rc: RoomCategory, index: number = 0): void {
    if (!rc.images || rc.images.length === 0) return;
    this.roomGalleryImages = rc.images.map(img => ({
      image: img.image,
      url: img.image,
      caption: img.caption || rc.name
    }));
    this.roomGalleryIndex = index;
    this.showRoomGallery = true;
  }

  closeRoomGallery(): void {
    this.showRoomGallery = false;
  }

  // ── Review form ──────────────────────────────────────────
  showReviewForm = false;
  isSubmittingReview = false;
  reviewForm = { rating: 0, comment: '' };
  reviewHover = 0;

  toasts: Toast[] = [];
  private toastCounter = 0;
  private expandedRoomEquipmentIds = new Set<number>();
  get freeSupplements(): Supplement[] {
    return this.supplements.filter(s => !s.is_paid_service && s.is_available !== false);
  }
  get paidSupplements(): Supplement[] {
    return this.supplements.filter(s => s.is_paid_service);
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private estateService: EstateService,
    private authService: AuthService,
    private translate: TranslateService,
    private tracker: ActivityTrackerService
  ) { }

  ngOnInit(): void {
    this.authService.currentUser$.subscribe(u => {
      this.currentUser = u;
      if (u && !this.contactForm.name) {
        this.contactForm.name = u.name || '';
      }
    });
    this.route.paramMap.subscribe(params => {
      const id = params.get('id');
      if (id) {
        this.recommendedEstates = [];
        this.selectedRoom = null;
        this.selectedRoomCategory = null;
        this.loadEstate(Number(id));
        this.loadReviews(Number(id));
        this.loadSupplementsAndCharacteristics(Number(id));
        this.initDates();
      }
    });
  }

  // ── Toast helpers ─────────────────────────────────────────

  showToast(message: string, type: Toast['type'] = 'success'): void {
    const id = ++this.toastCounter;
    this.toasts.push({ id, type, message });
    setTimeout(() => this.dismissToast(id), 4000);
  }

  dismissToast(id: number): void {
    this.toasts = this.toasts.filter(t => t.id !== id);
  }

  // ── Data loading ──────────────────────────────────────────

  loadEstate(id: number): void {
    this.isLoading = true;
    this.estateService.getEstate(id).subscribe({
      next: (data) => {
        this.hosingEquipmentsWithIcons = this.getEquipmentsWithIcons(data);
        this.housing = data;
        this.photos = data.images.map((img: any) => getAbsoluteUrl(img.image, 1200)).filter(Boolean);
        this.isLoading = false;
        const available = (data.room_categories || []).filter(rc => rc.quantity_available > 0);
        if (available.length === 1) {
          this.selectedRoomCategory = available[0];
        }
        if (data.free === 0 || available.length === 0) {
          this.loadRecommendations(data.id, this.selectedRoomCategory?.id);
        }
      },
      error: () => {
        this.errorMessage = this.translate.instant('admin.error_load');
        this.isLoading = false;
        this.showToast(this.translate.instant('admin.error_load'), 'error');
      }
    });
  }
  loadRecommendations(estateId: number, roomCategoryId?: number): void {
    const sessionKey = localStorage.getItem('eyang_session_key') || undefined;
    this.estateService.getRecommendations({
      estate_id: estateId,
      room_category_id: roomCategoryId,
      session_key: sessionKey,
      limit: 3,
    }).subscribe({
      next: (res) => {
        this.recommendedEstates = res.recommendations || [];
      }
    });
  }

  openRecommendedEstate(id: number): void {
    this.router.navigate(['/housing', id]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  toggleRoomEquipment(roomCategoryId: number): void {
    if (this.expandedRoomEquipmentIds.has(roomCategoryId)) {
      this.expandedRoomEquipmentIds.delete(roomCategoryId);
    } else {
      this.expandedRoomEquipmentIds.add(roomCategoryId);
    }
  }

  isRoomEquipmentExpanded(roomCategoryId: number): boolean {
    return this.expandedRoomEquipmentIds.has(roomCategoryId);
  }
  private loadSupplementsAndCharacteristics(estateId: number): void {
    this.estateService.getEstateSupplements(estateId).subscribe({
      next: (data) => { this.supplements = data; },
      error: () => { this.supplements = []; }
    });

    this.estateService.getEstateCharacteristics(estateId).subscribe({
      next: (data) => { this.characteristics = data; },
      error: () => { this.characteristics = []; }
    });
  }

  loadReviews(estateId: number): void {
    this.estateService.getReviews(estateId).subscribe({
      next: (data) => { this.reviews = data; },
      error: () => { }
    });
  }

  private initDates(): void {
    const today = new Date();
    const nextMonth = new Date();
    nextMonth.setMonth(today.getMonth() + 1);
    this.contactForm.checkIn = this.toDateInput(today);
    this.contactForm.checkOut = this.toDateInput(nextMonth);
  }

  /** yyyy-MM-dd in local time; toISOString() is UTC and can give yesterday. */
  private toDateInput(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  private getEquipmentsWithIcons(h: Estate): any[] {
    const iconMap: Record<string, any> = {
      wifi: this.WifiIcon,
      generator: this.ZapIconRef,
      forage: this.DropletsIcon,
      restaurant: this.UtensilsIcon,
      tv: this.TvIcon,
      fridge: this.FridgeIcon,
      parking: this.ParkingIcon,
      security_guard: this.SecurityIcon,
      cctv: this.VideoIcon,
      cleaning: this.SparklesIcon,
      sport_field: this.DribbbleIcon,
      water_bills: this.DropletIcon,
      electricity_bills: this.ZapIconRef,
      fence: this.SecurityIcon,
      caretaker: this.UsersIcon
    };

    return (h.equipments || []).map(eq => ({
      ...eq,
      icon: iconMap[eq.colorKey] || this.InfoIcon,
      name: this.translate.instant('admin.' + eq.colorKey)
    }));
  }

  // ── Room category & physical room selection ───────────────

  get canManageRooms(): boolean {
    if (!this.currentUser || !this.housing) return false;
    const role = (this.currentUser.role || (this.currentUser as any).user_type || '').toLowerCase();
    if (role === 'admin' || !!(this.currentUser as any).is_staff) return true;
    if ((role === 'owner' || role === 'proprietaire') && this.currentUser.id && this.housing.owner?.id) {
      return Number(this.housing.owner.id) === Number(this.currentUser.id);
    }
    return false;
  }

  toggleManagerEditMode(event?: Event): void {
    event?.stopPropagation();
    if (!this.canManageRooms) return;
    this.managerEditMode = !this.managerEditMode;
  }

  selectRoomCategory(rc: RoomCategory): void {
    this.selectedRoomCategory = rc;
    if (this.selectedRoom && this.selectedRoom.category !== rc.id) {
      this.selectedRoom = null;
    }
    if (!this.selectedRoom && rc.physical_rooms?.length) {
      const firstAvail = rc.physical_rooms.find(r => r.status === 'AVAILABLE');
      if (firstAvail) this.selectedRoom = firstAvail;
    }
    if (this.housing) {
      this.tracker.trackRoomView(this.housing.id, this.housing.name, rc.id, rc.name);
    }
  }

  selectPhysicalRoom(rc: RoomCategory, room: PhysicalRoom, locationLabel = ''): void {
    if (room.status !== 'AVAILABLE') {
      this.showToast(`La chambre ${room.room_number} est actuellement : ${this.roomStatusLabel(room.status)}.`, 'info');
      return;
    }
    this.selectedRoomCategory = rc;
    this.selectedRoom = room;
    this.selectedRoomLocation = locationLabel;
    if (this.housing) {
      this.tracker.trackRoomView(this.housing.id, this.housing.name, rc.id, `${rc.name} (${room.room_number})`);
    }
  }

  bookPhysicalRoom(rc: RoomCategory, room: PhysicalRoom, event?: Event): void {
    event?.stopPropagation();
    this.selectPhysicalRoom(rc, room);
    if (room.status === 'AVAILABLE') {
      this.openContact();
    }
  }

  getEstateFloorDisposition(): {
    buildingName: string;
    floors: {
      floorLabel: string;
      shortLabel: string;
      floorNote?: string;
      slots: {
        room: PhysicalRoom;
        category: RoomCategory;
        buildingName: string;
        floorLabel: string;
        shortLabel: string;
        unitMeta?: any;
      }[];
    }[];
  }[] {
    const cats = this.housing?.room_categories || [];
    if (!cats.length) return [];

    const classifyCat = (rc: RoomCategory): 'studios' | 'doubles' | 'chambres' => {
      const nm = (rc.name || '').toLowerCase();
      if (nm.includes('studio')) return 'studios';
      if (nm.includes('double') || rc.occupancy === 'double') return 'doubles';
      return 'chambres';
    };

    const queues: Record<'studios' | 'doubles' | 'chambres', { room: PhysicalRoom; category: RoomCategory }[]> = {
      chambres: [],
      studios: [],
      doubles: []
    };

    for (const rc of cats) {
      const kind = classifyCat(rc);
      for (const rm of (rc.physical_rooms || [])) {
        queues[kind].push({ room: rm, category: rc });
      }
    }

    const result: {
      buildingName: string;
      floors: {
        floorLabel: string;
        shortLabel: string;
        floorNote?: string;
        slots: {
          room: PhysicalRoom;
          category: RoomCategory;
          buildingName: string;
          floorLabel: string;
          shortLabel: string;
          unitMeta?: any;
        }[];
      }[];
    }[] = [];

    if (this.savedBuildings.length > 0) {
      for (const b of this.savedBuildings) {
        const bName = b.name || 'Bâtiment';
        const floorsAsc = [...(b?.floors || [])].sort((a: any, z: any) => (a.level || 0) - (z.level || 0));
        const bFloors: {
          floorLabel: string;
          shortLabel: string;
          floorNote?: string;
          slots: {
            room: PhysicalRoom;
            category: RoomCategory;
            buildingName: string;
            floorLabel: string;
            shortLabel: string;
            unitMeta?: any;
          }[];
        }[] = [];

        for (const fl of floorsAsc) {
          const fLabel = fl.label || fl.shortLabel || 'Niveau';
          const sLabel = fl.shortLabel || 'RDC';
          const flUnits: any[] = Array.isArray(fl.units) ? fl.units : [];
          const slots: {
            room: PhysicalRoom;
            category: RoomCategory;
            buildingName: string;
            floorLabel: string;
            shortLabel: string;
            unitMeta?: any;
          }[] = [];

          for (const kind of ['chambres', 'studios', 'doubles'] as const) {
            const kindKey = kind === 'chambres' ? 'chambre' : kind === 'studios' ? 'studio' : 'double';
            const kindUnits = flUnits.filter(u => u.kind === kindKey);
            const count = Math.max(0, Number(fl[kind]) || 0);
            for (let i = 0; i < count && queues[kind].length > 0; i++) {
              const item = queues[kind].shift()!;
              const unitMeta = kindUnits[i] || null;
              slots.push({ ...item, buildingName: bName, floorLabel: fLabel, shortLabel: sLabel, unitMeta });
            }
          }

          if (slots.length > 0) {
            bFloors.push({ floorLabel: fLabel, shortLabel: sLabel, floorNote: fl.note || '', slots });
          }
        }

        if (bFloors.length > 0) {
          result.push({ buildingName: bName, floors: bFloors.reverse() });
        }
      }
    }

    const leftovers = [...queues.chambres, ...queues.studios, ...queues.doubles];
    if (leftovers.length > 0) {
      const floorsCount = Math.max(1, Number(this.housing?.etages) || 1);
      const perFloor = Math.max(1, Math.ceil(leftovers.length / floorsCount));
      const fallbackFloors: {
        floorLabel: string;
        shortLabel: string;
        floorNote?: string;
        slots: {
          room: PhysicalRoom;
          category: RoomCategory;
          buildingName: string;
          floorLabel: string;
          shortLabel: string;
          unitMeta?: any;
        }[];
      }[] = [];

      for (let lv = 0; lv * perFloor < leftovers.length; lv++) {
        const sLabel = lv === 0 ? 'RDC' : `R+${lv}`;
        const fLabel = lv === 0 ? 'Rez-de-chaussée (RDC)' : `${lv === 1 ? '1er' : lv + 'e'} étage (R+${lv})`;
        const slice = leftovers.slice(lv * perFloor, (lv + 1) * perFloor).map(item => ({
          ...item,
          buildingName: 'Bâtiment principal',
          floorLabel: fLabel,
          shortLabel: sLabel
        }));
        fallbackFloors.push({ floorLabel: fLabel, shortLabel: sLabel, slots: slice });
      }
      result.push({ buildingName: 'Bâtiment principal', floors: fallbackFloors.reverse() });
    }

    return result;
  }

  inspectRoomSlot(
    slot: {
      room: PhysicalRoom;
      category: RoomCategory;
      buildingName: string;
      floorLabel: string;
      shortLabel: string;
      unitMeta?: any;
    },
    index = 0,
    totalInFloor = 1
  ): void {
    let corridorPosition = 'Centre du couloir';
    if (totalInFloor <= 1) {
      corridorPosition = 'Logement unique sur ce niveau';
    } else if (index === 0) {
      corridorPosition = 'Extrémité gauche (bout de couloir)';
    } else if (index === totalInFloor - 1) {
      corridorPosition = 'Extrémité droite (bout de couloir)';
    }
    this.inspectedRoomSlot = { ...slot, corridorPosition };
    if (slot.room.status === 'AVAILABLE') {
      this.selectedRoomCategory = slot.category;
      this.selectedRoom = slot.room;
      this.selectedRoomLocation = `${slot.buildingName} · ${slot.shortLabel}`;
    }
    if (this.housing) {
      this.tracker.trackRoomView(this.housing.id, this.housing.name, slot.category.id, `${slot.category.name} (${slot.room.room_number})`);
    }
  }

  isExtremitySlot(index: number, total: number): boolean {
    return total > 1 && (index === 0 || index === total - 1);
  }

  closeRoomInspector(): void {
    this.inspectedRoomSlot = null;
  }

  reserveInspectedRoom(): void {
    if (!this.inspectedRoomSlot) return;
    const slot = this.inspectedRoomSlot;
    if (slot.room.status !== 'AVAILABLE') {
      this.showToast(`La chambre ${slot.room.room_number} est actuellement : ${this.roomStatusLabel(slot.room.status)}.`, 'info');
      return;
    }
    this.selectedRoomCategory = slot.category;
    this.selectedRoom = slot.room;
    this.selectedRoomLocation = `${slot.buildingName} · ${slot.shortLabel}`;
    this.inspectedRoomSlot = null;
    this.openContact();
  }

  get totalEstateRoomCounts(): { available: number; pending: number; occupied: number } {
    let available = 0, pending = 0, occupied = 0;
    for (const rc of (this.housing?.room_categories || [])) {
      for (const rm of (rc.physical_rooms || [])) {
        if (rm.status === 'AVAILABLE') available++;
        else if (rm.status === 'PENDING') pending++;
        else if (rm.status === 'OCCUPIED') occupied++;
      }
    }
    return { available, pending, occupied };
  }

  getCategoryFloorGroups(rc: RoomCategory): { buildingName: string; floorLabel: string; shortLabel: string; rooms: PhysicalRoom[] }[] {
    const rooms = rc.physical_rooms || [];
    if (!rooms.length) return [];

    const nm = (rc.name || '').toLowerCase();
    const field: 'studios' | 'doubles' | 'chambres' =
      nm.includes('studio') ? 'studios' :
        (nm.includes('double') || rc.occupancy === 'double') ? 'doubles' : 'chambres';

    const groups: { buildingName: string; floorLabel: string; shortLabel: string; rooms: PhysicalRoom[] }[] = [];
    let cursor = 0;

    if (this.savedBuildings.length > 0) {
      for (const b of this.savedBuildings) {
        const floorsAsc = [...(b?.floors || [])].sort((a: any, z: any) => (a.level || 0) - (z.level || 0));
        const bGroups: { buildingName: string; floorLabel: string; shortLabel: string; rooms: PhysicalRoom[] }[] = [];
        for (const fl of floorsAsc) {
          const count = Math.max(0, Number(fl[field]) || 0);
          if (count > 0 && cursor < rooms.length) {
            const slice = rooms.slice(cursor, cursor + count);
            cursor += slice.length;
            bGroups.push({
              buildingName: b.name || 'Bâtiment',
              floorLabel: fl.label || fl.shortLabel || 'Niveau',
              shortLabel: fl.shortLabel || 'RDC',
              rooms: slice
            });
          }
        }
        // Display top floor down to RDC (architectural elevation)
        groups.push(...bGroups.reverse());
      }
    }

    if (cursor < rooms.length) {
      const remaining = rooms.slice(cursor);
      const floorsCount = Math.max(1, Number(this.housing?.etages) || 1);
      const perFloor = Math.max(1, Math.ceil(remaining.length / floorsCount));
      const fallbackGroups: { buildingName: string; floorLabel: string; shortLabel: string; rooms: PhysicalRoom[] }[] = [];
      for (let lv = 0; lv * perFloor < remaining.length; lv++) {
        const slice = remaining.slice(lv * perFloor, (lv + 1) * perFloor);
        fallbackGroups.push({
          buildingName: 'Bâtiment principal',
          floorLabel: lv === 0 ? 'Rez-de-chaussée (RDC)' : `${lv === 1 ? '1er' : lv + 'e'} étage (R+${lv})`,
          shortLabel: lv === 0 ? 'RDC' : `R+${lv}`,
          rooms: slice
        });
      }
      groups.push(...fallbackGroups.reverse());
    }

    return groups;
  }

  get extraPerksList(): { label: string; desc: string }[] {
    const ep = this.housing?.custom_characteristics?.['extra_perks'];
    if (!ep) return [];
    const defs: { key: string; label: string; desc: string }[] = [
      { key: 'water_tank', label: 'Château d’eau / Cuve réserve', desc: 'Stockage d’eau sous pression' },
      { key: 'solar_backup', label: 'Éclairage solaire de secours', desc: 'Cour & couloirs éclairés' },
      { key: 'night_lighting', label: 'Éclairage extérieur nocturne', desc: 'Accès éclairés toute la nuit' },
      { key: 'study_room', label: 'Salle d’étude / révision', desc: 'Espace calme dédié au travail' },
      { key: 'laundry_area', label: 'Lavoir & séchoir aménagés', desc: 'Bacs à laver et cordes à linge' },
      { key: 'shared_kitchen', label: 'Cuisine commune', desc: 'Espace cuisine partagé' },
    ];
    return defs.filter(d => !!ep[d.key]).map(d => ({ label: d.label, desc: d.desc }));
  }

  changeRoomStatus(
    rc: RoomCategory,
    room: PhysicalRoom,
    newStatus: 'AVAILABLE' | 'PENDING' | 'OCCUPIED' | 'MAINTENANCE',
    event?: Event
  ): void {
    event?.stopPropagation();
    if (!this.canManageRooms || this.updatingRoomId === room.id || room.status === newStatus) return;
    this.updatingRoomId = room.id;
    this.estateService.setRoomStatus(room.id, newStatus).subscribe({
      next: (res) => {
        room.status = newStatus;
        rc.available_rooms = res.category_available_rooms;
        rc.quantity_available = res.category_available_rooms;
        if (this.selectedRoom?.id === room.id && newStatus !== 'AVAILABLE') {
          this.selectedRoom = null;
        }
        this.updatingRoomId = null;
        this.showToast(`${room.room_number} → ${this.roomStatusLabel(newStatus)}`, 'success');
      },
      error: () => {
        this.updatingRoomId = null;
        this.showToast('Impossible de modifier le statut de cette chambre.', 'error');
      }
    });
  }

  roomStatusLabel(status: string): string {
    const map: Record<string, string> = {
      AVAILABLE: 'Libre',
      PENDING: 'En attente',
      OCCUPIED: 'Occupée',
      MAINTENANCE: 'Indispo'
    };
    return map[status] || status;
  }

  countRoomsByStatus(rc: RoomCategory, status: string): number {
    return (rc.physical_rooms || []).filter(r => r.status === status).length;
  }

  scrollToSection(sectionId: string): void {
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  clearRoomCategory(): void {
    this.selectedRoomCategory = null;
    this.selectedRoom = null;
    this.selectedRoomLocation = '';
  }

  // ── Description expansion ───────────────────────────────
  toggleDescription(): void {
    this.descriptionExpanded = !this.descriptionExpanded;
  }

  get isDescriptionLong(): boolean {
    return (this.housing?.description?.length || 0) > this.DESC_LIMIT;
  }

  get displayDescription(): string {
    const desc = this.housing?.description || '';
    if (this.descriptionExpanded || desc.length <= this.DESC_LIMIT) return desc;
    return desc.substring(0, this.DESC_LIMIT) + '...';
  }

  get allTourPhotos(): string[] {
    const list = [...this.photos];
    for (const rc of (this.housing?.room_categories || [])) {
      for (const img of (rc.images || [])) {
        const url = getAbsoluteUrl(img.image, 1200);
        if (url && !list.includes(url)) list.push(url);
      }
    }
    return list;
  }

  openVirtualTour(mode: '360' | '3d' = '360'): void {
    this.virtualTourMode = mode;
    this.showVirtualTour = true;
  }

  get floorDisposition(): any[] {
    return this.getEstateFloorDisposition();
  }

  get activeEquipCategory(): RoomCategory | null {
    return this.selectedRoomCategory || this.housing?.room_categories?.[0] || null;
  }

  get hasAnyRoomEquipments(): boolean {
    return (this.housing?.room_categories || []).some(
      rc => (rc.equipment?.length || 0) > 0 || rc.wifi || rc.tv || rc.fridge
    );
  }

  get tour3dConfig(): {
    enabled: boolean;
    show_360: boolean;
    show_3d: boolean;
    external_tour_url: string;
    views: { front: string; back: string; left: string; right: string; interior: string; panorama: string };
  } {
    const cfg = this.housing?.custom_characteristics?.['tour_3d'];
    const rawViews = cfg?.views || {};
    const resolve = (u: any) => (typeof u === 'string' && u.trim() ? getAbsoluteUrl(u.trim(), 1200) : '');
    return {
      enabled: cfg?.enabled === true,
      show_360: cfg?.show_360 === true,
      show_3d: cfg?.show_3d === true,
      external_tour_url: (cfg?.external_tour_url || '').trim(),
      views: {
        front: resolve(rawViews.front),
        back: resolve(rawViews.back),
        left: resolve(rawViews.left),
        right: resolve(rawViews.right),
        interior: resolve(rawViews.interior),
        panorama: resolve(rawViews.panorama)
      }
    };
  }

  get tour3dPhotos(): string[] {
    const v = this.tour3dConfig.views;
    const list = [v.panorama, v.interior, v.front, v.back, v.left, v.right].filter(Boolean);
    return Array.from(new Set(list));
  }

  get hasDirectional3dViews(): boolean {
    const v = this.tour3dConfig.views;
    return !!(v.front || v.back || v.left || v.right);
  }

  get tour3dScenes(): TourScene[] {
    const cfg = this.housing?.custom_characteristics?.['tour_3d'];
    const rawScenes = Array.isArray(cfg?.scenes) ? cfg.scenes : [];
    const resolve = (u: any) => (typeof u === 'string' && u.trim() ? getAbsoluteUrl(u.trim(), 1600) : '');
    return rawScenes
      .map((s: any) => {
        const rf = s?.faces || {};
        const faces = {
          front: resolve(rf.front),
          back: resolve(rf.back),
          left: resolve(rf.left),
          right: resolve(rf.right),
          up: resolve(rf.up),
          down: resolve(rf.down)
        };
        const img = resolve(s?.image);
        return {
          id: s?.id || `sc-${Math.random().toString(36).slice(2, 7)}`,
          name: s?.name || 'Espace',
          category: s?.category || 'other',
          isStart: !!s?.isStart,
          mode: s?.mode || (faces.front || faces.back || faces.left || faces.right || faces.up || faces.down ? 'cubemap' : 'equirectangular'),
          image: img,
          faces,
          hotspots: Array.isArray(s?.hotspots) ? s.hotspots : []
        } as TourScene;
      })
      .filter((s: TourScene) => !!(s.image || s.faces?.front || s.faces?.back || s.faces?.left || s.faces?.right || s.faces?.up || s.faces?.down));
  }

  get canShow360(): boolean {
    const cfg = this.tour3dConfig;
    return cfg.enabled && cfg.show_360 && (this.tour3dScenes.length > 0 || this.tour3dPhotos.length > 0 || !!cfg.external_tour_url);
  }

  get canShow3d(): boolean {
    const cfg = this.tour3dConfig;
    return cfg.enabled && cfg.show_3d && this.hasDirectional3dViews;
  }

  get savedBuildings(): any[] {
    return this.housing?.custom_characteristics?.['buildings'] || [];
  }

  get savedConditions(): any | null {
    return this.housing?.custom_characteristics?.['conditions'] || null;
  }

  reversedBuildingFloors(b: any): any[] {
    return [...(b?.floors || [])].sort((a: any, z: any) => (z.level || 0) - (a.level || 0));
  }

  paymentCycleLabel(v: string): string {
    const sc = this.savedConditions;
    if (v === 'tranches' && sc?.payment_tranches?.length) {
      return sc.payment_tranches
        .filter((t: any) => t.months > 0)
        .map((t: any) => `${t.label || 'Tranche'} : ${t.months} mois`)
        .join(' · ');
    }
    if (v === 'custom' && sc?.payment_custom_label) {
      return sc.payment_custom_label;
    }
    const m: Record<string, string> = {
      annuel_10: 'Annuel académique (10 mois)',
      annuel_12: 'Annuel (12 mois)',
      semestriel: 'Semestriel (6 mois)',
      trimestriel: 'Trimestriel (3 mois)',
      mensuel: 'Mensuel',
      tranches: 'Paiement par tranches',
      custom: 'Personnalisé'
    };
    return m[v] || v;
  }

  depositLabel(sc: any): string {
    if (!sc) return '';
    if (sc.deposit_policy === 'custom' && sc.deposit_custom_label) return sc.deposit_custom_label;
    const m: Record<string, string> = {
      aucune: 'Aucune caution exigée',
      '1_mois': '1 mois de caution remboursable',
      '2_mois': '2 mois de caution',
      fixe: 'Montant forfaitaire fixe'
    };
    const base = m[sc.deposit_policy] || sc.deposit_policy || '';
    if (sc.deposit_amount) {
      return base ? `${base} (${Number(sc.deposit_amount).toLocaleString('fr-FR')} FCFA)` : `${Number(sc.deposit_amount).toLocaleString('fr-FR')} FCFA`;
    }
    return base;
  }

  meterLabel(v: string): string {
    const sc = this.savedConditions;
    if (v === 'custom' && sc?.electricity_custom_label) return sc.electricity_custom_label;
    const m: Record<string, string> = {
      cashpower_indiv: 'Compteur prépayé individuel (CashPower)',
      sous_compteur: 'Sous-compteur individuel',
      inclus: 'Électricité incluse',
      partage: 'Compteur partagé'
    };
    return m[v] || v;
  }

  waterLabel(v: string): string {
    const sc = this.savedConditions;
    if (v === 'custom' && sc?.water_custom_label) return sc.water_custom_label;
    const m: Record<string, string> = {
      forage_24h: 'Forage autonome 24h/24',
      camwater_forage: 'CAMWATER + Forage',
      camwater: 'CAMWATER',
      puits: 'Puits aménagé'
    };
    return m[v] || v;
  }

  curfewLabel(v: string): string {
    const sc = this.savedConditions;
    if (v === 'custom' && sc?.curfew_custom_label) return sc.curfew_custom_label;
    const m: Record<string, string> = {
      libre_24h: 'Accès libre 24h/24',
      cle_resident: 'Clé individuelle résident',
      '23h': 'Fermeture portail à 23h00',
      '22h': 'Fermeture portail à 22h00'
    };
    return m[v] || v;
  }

  // ── Star helpers ──────────────────────────────────────────

  getStarArray(rating: number | string): number[] {
    const n = Math.round(Number(rating));
    return Array(n > 0 ? n : 0).fill(0);
  }

  getEmptyStarArray(rating: number | string): number[] {
    const n = Math.round(Number(rating));
    return Array(Math.max(0, 5 - n)).fill(0);
  }

  getRatingAsNumber(rating: string): number { return Number(rating); }

  /**
   * Returns the percentage width for a star-breakdown bar.
   * @param breakdown  The AverageRating.breakdown object
   * @param star       The star level (1-5)
   * @param total      Total number of reviews
   */
  // ── Room category image swiper ─────────────────────────
  private rccSlideIndexMap = new Map<number, number>();
  private rccTouchStartX = 0;
  private rccMouseStartX = 0;

  getRccActiveIndex(rc: { id: number }): number {
    return this.rccSlideIndexMap.get(rc.id) ?? 0;
  }
  nextRccSlide(rc: { id: number; images: any[] }): void {
    const cur = this.rccSlideIndexMap.get(rc.id) ?? 0;
    this.rccSlideIndexMap.set(rc.id, (cur + 1) % rc.images.length);
  }
  prevRccSlide(rc: { id: number; images: any[] }): void {
    const cur = this.rccSlideIndexMap.get(rc.id) ?? 0;
    this.rccSlideIndexMap.set(rc.id, (cur - 1 + rc.images.length) % rc.images.length);
  }
  onRccTouchStart(e: TouchEvent, rc: any): void { this.rccTouchStartX = e.touches[0].clientX; }
  onRccTouchEnd(e: TouchEvent, rc: any): void {
    const dx = e.changedTouches[0].clientX - this.rccTouchStartX;
    if (Math.abs(dx) > 35) { dx < 0 ? this.nextRccSlide(rc) : this.prevRccSlide(rc); }
  }
  onRccMouseDown(e: MouseEvent, rc: any): void { this.rccMouseStartX = e.clientX; }
  onRccMouseUp(e: MouseEvent, rc: any): void {
    const dx = e.clientX - this.rccMouseStartX;
    if (Math.abs(dx) > 35) { dx < 0 ? this.nextRccSlide(rc) : this.prevRccSlide(rc); }
  }

  getBreakdownPct(breakdown: AverageRating['breakdown'], star: number, total: number): number {
    if (!total || !breakdown) return 0;
    return Math.round(((breakdown[star] || 0) / total) * 100);
  }

  // ── Review form ───────────────────────────────────────────

  toggleReviewForm(): void {
    if (!this.currentUser) {
      this.showToast('Connectez-vous pour laisser un avis.', 'info');
      this.openLogin();
      return;
    }
    this.showReviewForm = !this.showReviewForm;
    if (!this.showReviewForm) {
      this.reviewForm = { rating: 0, comment: '' };
      this.reviewHover = 0;
    }
  }

  reviewRatingLabel(): string {
    const labels: Record<number, string> = {
      1: this.translate.instant('review.rating_1'),
      2: this.translate.instant('review.rating_2'),
      3: this.translate.instant('review.rating_3'),
      4: this.translate.instant('review.rating_4'),
      5: this.translate.instant('review.rating_5')
    };
    return labels[this.reviewForm.rating] || '';
  }

  submitReview(): void {
    if (!this.currentUser) {
      this.showToast('Connectez-vous pour laisser un avis', 'info');
      return;
    }
    if (!this.reviewForm.rating || !this.reviewForm.comment.trim()) {
      this.showToast('Veuillez choisir une note et écrire un commentaire', 'warning');
      return;
    }
    this.isSubmittingReview = true;
    this.estateService.createReview({
      estate: this.housing!.id,
      name: this.currentUser.name || 'Anonyme',
      rating: this.reviewForm.rating,
      comment: this.reviewForm.comment.trim(),
    }).subscribe({
      next: () => {
        this.isSubmittingReview = false;
        this.showToast(this.translate.instant('review.submit_success'), 'success');
        this.showReviewForm = false;
        this.reviewForm = { rating: 0, comment: '' };
        // Reload both reviews list AND estate (to update average_rating in the UI)
        this.loadReviews(this.housing!.id);
        this.loadEstate(this.housing!.id);
      },
      error: () => {
        this.isSubmittingReview = false;
        this.showToast(this.translate.instant('review.submit_error'), 'error');
      }
    });
  }

  // ── Like ──────────────────────────────────────────────────

  likeReview(review: Review, event: Event): void {
    event.stopPropagation();
    if (!this.currentUser) {
      this.showToast('Connectez-vous pour liker un avis.', 'info');
      this.openLogin();
      return;
    }
    this.estateService.likeReview(review.id).subscribe({
      next: (res) => {
        review.likes_count = res.likes_count;
        review.liked_by_me = res.liked;
      },
      error: () => this.showToast('Erreur lors du like', 'error')
    });
  }

  // ── Review "show more" ────────────────────────────────────

  get visibleReviews(): Review[] {
    return this.reviews.slice(0, this.reviewsDisplayed);
  }

  hasMoreReviews(): boolean {
    return this.reviewsDisplayed < this.reviews.length;
  }

  loadMoreReviews(): void {
    this.reviewsDisplayed += this.REVIEWS_PER_PAGE;
  }

  // ── Messaging ─────────────────────────────────────────────

  openMessageModal(): void {
    if (this.housing) {
      this.tracker.trackContactClick(this.housing.id, this.housing.name, 'chat');
    }
    if (!this.currentUser) {
      this.showToast('Connectez-vous pour envoyer un message', 'info');
      this.openLogin();
      return;
    }
    if (!this.housing?.owner) {
      this.showToast('Propriétaire introuvable', 'error');
      return;
    }
    this.showMessageModal = true;
    this.isLoadingConversation = true;
    this.activeConversation = null;

    this.estateService.startConversation(this.housing.id, this.housing.owner.id).subscribe({
      next: (conv) => {
        this.activeConversation = conv;
        this.isLoadingConversation = false;
        setTimeout(() => this.scrollMessages(), 100);
      },
      error: () => {
        this.isLoadingConversation = false;
        this.showToast('Impossible d\'ouvrir la conversation', 'error');
      }
    });
  }

  closeMessageModal(): void {
    this.showMessageModal = false;
    this.messageText = '';
    this.activeConversation = null;
    this.isLoadingConversation = false;
  }

  sendMessage(): void {
    const text = this.messageText.trim();
    if (!text || !this.activeConversation || this.isSendingMessage) return;

    this.isSendingMessage = true;
    this.messageText = '';

    this.estateService.sendMessage(this.activeConversation.id, text).subscribe({
      next: (msg) => {
        if (!this.activeConversation!.messages) this.activeConversation!.messages = [];
        this.activeConversation!.messages.push(msg);
        this.isSendingMessage = false;
        setTimeout(() => this.scrollMessages(), 50);
      },
      error: (err) => {
        this.isSendingMessage = false;
        this.messageText = text;
        if (err.error && err.error.message) {
          this.showToast(err.error.message, 'error');
        } else {
          this.showToast('Erreur lors de l\'envoi', 'error');
        }
      }
    });
  }

  private scrollMessages(): void {
    try {
      const el = this.msgScroll?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    } catch { }
  }

  // ── Navigation ────────────────────────────────────────────

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent) {
    if (!this.showLightbox) return;
    if (event.key === 'ArrowLeft') this.prevPhoto();
    if (event.key === 'ArrowRight') this.nextPhoto();
    if (event.key === 'Escape') this.closeLightbox();
  }

  goBack(): void { this.router.navigate(['/']); }
  setActivePhoto(i: number): void { this.activePhotoIndex = i; }
  prevPhoto(): void { this.activePhotoIndex = (this.activePhotoIndex - 1 + this.photos.length) % this.photos.length; }
  nextPhoto(): void { this.activePhotoIndex = (this.activePhotoIndex + 1) % this.photos.length; }
  openLightbox(i: number): void { this.activePhotoIndex = i; this.showLightbox = true; }
  closeLightbox(): void { this.showLightbox = false; }
  toggleBookingSupplement(id: number): void {
    const idx = this.selectedSupplementIds.indexOf(id);
    if (idx >= 0) this.selectedSupplementIds.splice(idx, 1);
    else this.selectedSupplementIds.push(id);
  }

  get bookingMonths(): number {
    if (!this.contactForm.checkIn || !this.contactForm.checkOut) return 1;
    const d1 = new Date(this.contactForm.checkIn);
    const d2 = new Date(this.contactForm.checkOut);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime()) || d2 <= d1) return 1;
    return Math.max(1, (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth()));
  }

  get bookingSupplementsMonthly(): number {
    return this.paidSupplements
      .filter(s => this.selectedSupplementIds.includes(s.id))
      .reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  }

  get bookingEstimatedTotal(): number {
    const base = Number(this.selectedRoomCategory?.price ?? this.housing?.price ?? 0);
    return (base + this.bookingSupplementsMonthly) * this.bookingMonths;
  }

  setBookingDuration(months: number): void {
    const start = this.contactForm.checkIn ? new Date(this.contactForm.checkIn) : new Date();
    const end = new Date(start);
    end.setMonth(end.getMonth() + months);
    this.contactForm.checkIn = this.toDateInput(start);
    this.contactForm.checkOut = this.toDateInput(end);
  }

  openContact(): void {
    if (!this.currentUser) {
      this.showToast('Connectez-vous pour effectuer une réservation.', 'info');
      this.openLogin();
      return;
    }
    if (this.housing?.room_categories?.length && !this.selectedRoomCategory) {
      const firstAvailCat = this.housing.room_categories.find(rc => rc.quantity_available > 0);
      if (firstAvailCat) {
        this.selectRoomCategory(firstAvailCat);
      }
    }
    this.showContactModal = true;
    if (this.housing) {
      this.tracker.trackContactClick(this.housing.id, this.housing.name, 'booking_modal');
    }
  }
  closeContact(): void {
    this.showContactModal = false;
    this.submitSuccess = false;
    this.whatsappUrl = null;
  }
  goToBookings(): void {
    this.closeContact();
    this.router.navigate(['/dashboard']);
  }
  openLogin(): void {
    this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
  }

  // ── Reservation submit ────────────────────────────────────

  handleSendRequest(): void {
    if (!this.currentUser) {
      this.showToast('Connectez-vous pour effectuer une réservation.', 'info');
      this.openLogin();
      return;
    }
    if (!this.contactForm.checkIn || !this.contactForm.checkOut || !this.housing || !this.selectedRoomCategory) {
      this.showToast('Veuillez sélectionner des dates et un type de chambre', 'warning');
      return;
    }
    this.isSubmitting = true;
    this.submitSuccess = false;

    const prefLabels: Record<string, string> = {
      annuel_10: 'Annuel (10 mois)',
      tranches: 'Paiement par tranches',
      semestriel: 'Semestriel (6 mois)',
      mensuel: 'Mensuel'
    };
    const parts: string[] = [];
    if (this.selectedRoom) {
      parts.push(`Chambre: ${this.selectedRoom.room_number}${this.selectedRoomLocation ? ' (' + this.selectedRoomLocation + ')' : ''}`);
    }
    if (this.contactForm.phone.trim()) {
      parts.push(`Tél/WhatsApp: ${this.contactForm.phone.trim()}`);
    }
    if (this.contactForm.paymentPreference) {
      parts.push(`Paiement souhaité: ${prefLabels[this.contactForm.paymentPreference] || this.contactForm.paymentPreference}`);
    }
    if (this.contactForm.message.trim()) {
      parts.push(`Précisions: ${this.contactForm.message.trim()}`);
    }

    this.estateService.createReservation({
      room_category: this.selectedRoomCategory.id,
      room: this.selectedRoom?.id,
      check_in: this.contactForm.checkIn,
      check_out: this.contactForm.checkOut,
      num_rooms: 1,
      selected_supplements: [...this.selectedSupplementIds],
      note: parts.join(' | ')
    }).subscribe({
      next: (reservation) => {
        this.isSubmitting = false;
        this.submitSuccess = true;
        this.whatsappUrl = reservation.whatsapp_url ?? null;
        if (this.selectedRoom) {
          this.selectedRoom.status = 'PENDING';
        }
        this.showToast('Réservation effectuée ! Votre facture sera générée après acceptation par le propriétaire.', 'success');
      },
      error: (err) => {
        this.isSubmitting = false;
        if (err.error?.error === 'FULL' && this.housing) {
          this.loadRecommendations(this.housing.id, this.selectedRoomCategory?.id);
        }
        const first = Object.values(err.error ?? {}).flat()[0];
        const msg = typeof first === 'string' ? first : 'Erreur lors de la réservation. Veuillez réessayer.';
        this.showToast(msg, 'error');
      }
    });
  }
}




