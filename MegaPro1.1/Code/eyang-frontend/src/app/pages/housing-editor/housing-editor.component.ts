import { Component, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import * as L from 'leaflet';
import {
  LucideAngularModule,
  ArrowLeft, Save, Plus, Trash2, Check, Home, Building2,
  MapPin, Upload, X, Search, LocateFixed, UserPlus, Sparkles,
  Droplets, Zap, Wifi, ShieldCheck, Car, Utensils, Tv,
  CheckCircle, AlertCircle, ChevronRight, ChevronDown, Eye
} from 'lucide-angular';
import {
  EstateService, EstateImage, AdminUser, getAbsoluteUrl
} from '../../services/estate.service';
import { AuthService } from '../../services/auth.service';
import { forkJoin, of, Observable } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import {
  BuilderTab, EYANG_LOCATION_PRESETS, ROOM_TEMPLATES,
  EditableRoomDraft, QuickPresetLocation, RoomTemplatePreset, createBlankRoomDraft
} from './housing-editor.models';

@Component({
  selector: 'app-housing-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, RouterModule],
  templateUrl: './housing-editor.component.html',
  styleUrl: './housing-editor.component.css'
})
export class HousingEditorComponent implements OnInit, OnDestroy {
  readonly BackIcon    = ArrowLeft;
  readonly SaveIcon    = Save;
  readonly PlusIcon    = Plus;
  readonly TrashIcon   = Trash2;
  readonly CheckIcon   = Check;
  readonly HomeIcon    = Home;
  readonly RoomIcon    = Building2;
  readonly MapPinIcon  = MapPin;
  readonly UploadIcon  = Upload;
  readonly XIcon       = X;
  readonly SearchIcon  = Search;
  readonly LocateIcon  = LocateFixed;
  readonly UserPlusIcon= UserPlus;
  readonly SparklesIcon= Sparkles;
  readonly WaterIcon   = Droplets;
  readonly PowerIcon   = Zap;
  readonly WifiIcon    = Wifi;
  readonly ShieldIcon  = ShieldCheck;
  readonly CarIcon     = Car;
  readonly FoodIcon    = Utensils;
  readonly TvIcon      = Tv;
  readonly OkIcon      = CheckCircle;
  readonly AlertIcon   = AlertCircle;
  readonly NextIcon    = ChevronRight;
  readonly DownIcon    = ChevronDown;
  readonly EyeIcon     = Eye;

  readonly locationPresets = EYANG_LOCATION_PRESETS;
  readonly roomTemplates   = ROOM_TEMPLATES;

  isAdminMode = signal(true);
  isEditMode  = signal(false);
  editId      = signal<number | null>(null);
  activeTab   = signal<BuilderTab>('general');

  isLoading = signal(true);
  isSaving  = signal(false);
  feedback  = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  // Core Estate Fields
  name           = '';
  location       = '';
  distance       = 350;
  etages         = 1;
  maxCapacity: number | null = null;
  allowedGender: 'all' | 'male' | 'female' = 'all';
  status: 'published' | 'draft' | 'archived' = 'published';
  description    = '';
  ownerId: number | null = null;
  lat            = 3.884041;
  lng            = 11.390736;

  // Unified Amenity Booleans
  borehole_forage     = false;
  generator_available = false;
  wifi                = false;
  water_bills         = false;
  electricity_bills   = false;
  fence               = false;
  security_guard      = false;
  caretaker           = false;
  cctv                = false;
  parking             = false;
  cleaning_service    = false;
  restaurant_on_site  = false;
  tv                  = false;
  fridge              = false;
  Terrain_de_sport    = false;

  // Owners & Quick Owner Creation (Admin only)
  owners          = signal<AdminUser[]>([]);
  ownerSearch     = signal('');
  filteredOwners  = computed(() => {
    const q = this.ownerSearch().toLowerCase().trim();
    const list = this.owners();
    if (!q) return list;
    return list.filter(u =>
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q)
    );
  });
  showQuickOwner     = signal(false);
  isCreatingOwner    = signal(false);
  quickOwnerName     = '';
  quickOwnerPhone    = '';
  quickOwnerEmail    = '';

  // Characteristics & Supplements
  globalCharacteristics   = signal<any[]>([]);
  selectedCharacteristics = signal<number[]>([]);
  newCharName             = '';
  supplements             = signal<{ name: string; price: number; is_paid_service: boolean; description?: string }[]>([]);

  // Rooms (Inline Builder!)
  rooms            = signal<EditableRoomDraft[]>([]);
  deletedRoomIds: number[] = [];

  // Estate Photos
  existingImages: EstateImage[] = [];
  removedImageIds: number[]     = [];
  selectedFiles: File[]         = [];
  previewImages: string[]       = [];

  // Map state
  private map: L.Map | null = null;
  private marker: L.Marker | null = null;
  searchAddressQuery = '';
  isGeocoding = false;

  constructor(
    private estateService: EstateService,
    private authService: AuthService,
    private http: HttpClient,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit(): void {
    const url = this.router.url || '';
    this.isAdminMode.set(url.startsWith('/app-admin'));

    const idParam = this.route.snapshot.paramMap.get('id');
    const tabParam = this.route.snapshot.queryParamMap.get('section') as BuilderTab | null;
    if (tabParam && ['general', 'rooms', 'amenities', 'gps', 'photos'].includes(tabParam)) {
      this.activeTab.set(tabParam);
    }

    if (idParam && !isNaN(Number(idParam))) {
      this.isEditMode.set(true);
      this.editId.set(Number(idParam));
    } else {
      // Start new hostels with 1 ready-to-fill room category so price is never 0 by mistake
      this.rooms.set([createBlankRoomDraft(ROOM_TEMPLATES[0])]);
    }

    this.loadInitialData();
  }

  ngOnDestroy(): void {
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }

  private loadInitialData(): void {
    this.isLoading.set(true);
    const currentUser = this.authService.currentUser;
    if (currentUser?.id && !this.ownerId) {
      this.ownerId = currentUser.id;
    }

    const reqs: Record<string, Observable<any>> = {
      chars: this.estateService.getCharacteristicList().pipe(catchError(() => of([]))),
      users: this.isAdminMode()
        ? this.estateService.getAdminUsers().pipe(catchError(() => of([])))
        : of([])
    };

    if (this.isEditMode() && this.editId()) {
      const eid = this.editId()!;
      reqs['estate'] = this.estateService.getEstate(eid);
      reqs['estChars'] = this.estateService.getEstateCharacteristics(eid).pipe(catchError(() => of([])));
      reqs['estSupps'] = this.estateService.getEstateSupplements(eid).pipe(catchError(() => of([])));
    }

    forkJoin(reqs).subscribe({
      next: (res: any) => {
        this.globalCharacteristics.set(res.chars || []);
        if (this.isAdminMode()) {
          const landlordUsers = (res.users || []).filter(
            (u: AdminUser) => u.type === 'Owner' || u.type === 'Proprietaire' || u.type === 'Admin'
          );
          this.owners.set(landlordUsers);
          if (!this.isEditMode() && !this.ownerId && landlordUsers.length > 0) {
            this.ownerId = landlordUsers[0].id;
          }
        }

        if (res.estate) {
          this.populateFromEstate(res.estate, res.estChars || [], res.estSupps || []);
        }
        this.isLoading.set(false);
        if (this.activeTab() === 'gps') {
          setTimeout(() => this.initMap(), 120);
        }
      },
      error: () => {
        this.isLoading.set(false);
        this.showNotice('error', 'Impossible de charger les données du logement.');
      }
    });
  }

  private populateFromEstate(e: any, chars: any[], supps: any[]): void {
    this.name = e.name || '';
    this.location = e.location || '';
    this.distance = e.distance ?? 350;
    this.etages = e.etages ?? 1;
    this.maxCapacity = e.max_capacity ?? null;
    this.allowedGender = e.allowed_gender || 'all';
    this.status = e.status || 'published';
    this.description = e.description || '';
    this.ownerId = e.owner?.id || this.ownerId;
    this.lat = Number(e.lat) || 3.884041;
    this.lng = Number(e.lng) || 11.390736;

    this.borehole_forage     = !!(e.borehole_forage || e.forage === true || e.forage === '1');
    this.generator_available = !!(e.generator_available || e.generator === true || e.generator === '1');
    this.wifi                = !!e.wifi;
    this.water_bills         = !!e.water_bills;
    this.electricity_bills   = !!e.electricity_bills;
    this.fence               = !!e.fence;
    this.security_guard      = !!e.security_guard;
    this.caretaker           = !!e.caretaker;
    this.cctv                = !!e.cctv;
    this.parking             = !!e.parking;
    this.cleaning_service    = !!e.cleaning_service;
    this.restaurant_on_site  = !!(e.restaurant_on_site || e.restaurant === true || e.restaurant === '1');
    this.tv                  = !!e.tv;
    this.fridge              = !!e.fridge;
    this.Terrain_de_sport    = !!e.Terrain_de_sport;

    this.existingImages = [...(e.images || [])].map(img => ({
      ...img, image: getAbsoluteUrl(img.image, 500)
    }));

    this.selectedCharacteristics.set(chars.map((c: any) => c.characteristic));
    this.supplements.set((supps || []).map((s: any) => ({
      name: s.name, price: Number(s.price) || 0, is_paid_service: s.is_paid_service, description: s.description || ''
    })));

    const mappedRooms: EditableRoomDraft[] = (e.room_categories || []).map((rc: any, idx: number) => ({
      uid: `existing-${rc.id}`,
      id: rc.id,
      name: rc.name || '',
      price: Number(rc.price) || 0,
      occupancy: rc.occupancy || 'single',
      room_size: rc.room_size || '2',
      total_rooms: rc.total_rooms ?? 1,
      available_rooms: rc.available_rooms ?? 1,
      initial_available_rooms: rc.available_rooms ?? 1,
      surface_area: rc.surface_area ?? null,
      wifi: !!rc.wifi,
      tv: !!rc.tv,
      fridge: !!rc.fridge,
      description: rc.description || '',
      existingImages: (rc.images || []).map((ri: any) => ({ ...ri, image: getAbsoluteUrl(ri.image, 400) })),
      removedImageIds: [],
      newFiles: [],
      previewUrls: [],
      expanded: idx === 0
    }));
    this.rooms.set(mappedRooms);
  }

  selectTab(t: BuilderTab): void {
    this.activeTab.set(t);
    if (t === 'gps') {
      setTimeout(() => {
        if (this.map) this.map.invalidateSize();
        else this.initMap();
      }, 120);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  applyLocationPreset(p: QuickPresetLocation): void {
    this.location = p.location;
    this.distance = p.distance;
    this.lat = p.lat;
    this.lng = p.lng;
    if (this.map && this.marker) {
      this.marker.setLatLng([p.lat, p.lng]);
      this.map.setView([p.lat, p.lng], 15);
    }
  }

  get walkingMinutes(): number {
    return Math.max(1, Math.round((this.distance || 0) / 80));
  }

  get minRoomPrice(): number {
    const prices = this.rooms().map(r => Number(r.price) || 0).filter(p => p > 0);
    return prices.length ? Math.min(...prices) : 0;
  }

  get totalRoomsCount(): number {
    return this.rooms().reduce((acc, r) => acc + (Number(r.total_rooms) || 0), 0);
  }

  get activePerksList(): string[] {
    const p: string[] = [];
    if (this.borehole_forage) p.push('Forage');
    if (this.generator_available) p.push('Groupe élec.');
    if (this.wifi) p.push('WiFi');
    if (this.fence || this.security_guard || this.cctv) p.push('Sécurisé');
    if (this.water_bills) p.push('Eau incluse');
    if (this.electricity_bills) p.push('Élec. incluse');
    if (this.restaurant_on_site) p.push('Restaurant');
    if (this.parking) p.push('Parking');
    return p;
  }

  get coverPreview(): string | null {
    if (this.previewImages.length > 0) return this.previewImages[0];
    if (this.existingImages.length > 0) return this.existingImages[0].image;
    return null;
  }

  // ── Quick Inline Owner Creation (Admin) ───────────────────────────────────
  submitQuickOwner(): void {
    const full = this.quickOwnerName.trim();
    if (!full) {
      this.showNotice('error', 'Indiquez le nom du bailleur.');
      return;
    }
    this.isCreatingOwner.set(true);
    this.estateService.quickCreateOwner({
      full_name: full,
      phone: this.quickOwnerPhone.trim(),
      email: this.quickOwnerEmail.trim()
    }).subscribe({
      next: created => {
        this.isCreatingOwner.set(false);
        this.owners.update(list => {
          const exists = list.some(u => u.id === created.id);
          return exists ? list : [created, ...list];
        });
        this.ownerId = created.id;
        this.showQuickOwner.set(false);
        this.quickOwnerName = '';
        this.quickOwnerPhone = '';
        this.quickOwnerEmail = '';
        this.showNotice('success', `Bailleur « ${created.name} » ajouté et sélectionné.`);
      },
      error: err => {
        this.isCreatingOwner.set(false);
        this.showNotice('error', err?.error?.error || 'Impossible de créer ce bailleur.');
      }
    });
  }

  // ── Rooms Management ──────────────────────────────────────────────────────
  addRoomFromTemplate(tpl?: RoomTemplatePreset): void {
    this.rooms.update(list => [
      ...list.map(r => ({ ...r, expanded: false })),
      createBlankRoomDraft(tpl)
    ]);
  }

  toggleRoomExpand(uid: string): void {
    this.rooms.update(list => list.map(r => r.uid === uid ? { ...r, expanded: !r.expanded } : r));
  }

  onTotalRoomsChange(rm: EditableRoomDraft, val: number): void {
    const n = Math.max(1, Number(val) || 1);
    rm.total_rooms = n;
    if (!rm.id || rm.available_rooms > n) {
      rm.available_rooms = n;
    }
  }

  removeRoom(idx: number): void {
    const current = [...this.rooms()];
    const target = current[idx];
    if (target?.id) {
      this.deletedRoomIds.push(target.id);
    }
    current.splice(idx, 1);
    this.rooms.set(current);
  }

  onRoomFiles(event: Event, rm: EditableRoomDraft): void {
    const input = event.target as HTMLInputElement;
    if (!input.files) return;
    Array.from(input.files).forEach(file => {
      rm.newFiles.push(file);
      const reader = new FileReader();
      reader.onload = e => rm.previewUrls.push(e.target?.result as string);
      reader.readAsDataURL(file);
    });
    input.value = '';
  }

  removeRoomNewFile(rm: EditableRoomDraft, i: number): void {
    rm.newFiles.splice(i, 1);
    rm.previewUrls.splice(i, 1);
  }

  removeRoomExistingImg(rm: EditableRoomDraft, i: number): void {
    const img = rm.existingImages.splice(i, 1)[0];
    if (img?.id) rm.removedImageIds.push(img.id);
  }

  // ── Characteristics & Supplements ─────────────────────────────────────────
  toggleCharacteristic(id: number): void {
    this.selectedCharacteristics.update(list =>
      list.includes(id) ? list.filter(x => x !== id) : [...list, id]
    );
  }

  addCustomCharacteristic(): void {
    const cname = this.newCharName.trim();
    if (!cname) return;
    this.estateService.createCharacteristic({ name: cname }).subscribe({
      next: c => {
        this.globalCharacteristics.update(list =>
          list.some(x => x.id === c.id) ? list : [...list, c]
        );
        if (!this.selectedCharacteristics().includes(c.id)) {
          this.toggleCharacteristic(c.id);
        }
        this.newCharName = '';
      }
    });
  }

  addSupplement(): void {
    this.supplements.update(list => [...list, { name: '', price: 0, is_paid_service: false, description: '' }]);
  }

  removeSupplement(i: number): void {
    this.supplements.update(list => list.filter((_, idx) => idx !== i));
  }

  // ── Estate Photos ─────────────────────────────────────────────────────────
  onEstateFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files) return;
    Array.from(input.files).forEach(file => {
      this.selectedFiles.push(file);
      const reader = new FileReader();
      reader.onload = e => this.previewImages.push(e.target?.result as string);
      reader.readAsDataURL(file);
    });
    input.value = '';
  }

  removePreview(i: number): void {
    this.selectedFiles.splice(i, 1);
    this.previewImages.splice(i, 1);
  }

  removeExistingImage(i: number): void {
    const img = this.existingImages.splice(i, 1)[0];
    if (img?.id) this.removedImageIds.push(img.id);
  }

  // ── Leaflet GPS Picker ────────────────────────────────────────────────────
  private initMap(): void {
    const el = document.getElementById('dedicated-map-picker');
    if (!el || this.map) return;

    this.map = L.map(el).setView([this.lat, this.lng], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 20
    }).addTo(this.map);

    const icon = L.icon({
      iconUrl: 'assets/leaflet/marker-icon.png',
      iconRetinaUrl: 'assets/leaflet/marker-icon-2x.png',
      shadowUrl: 'assets/leaflet/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41]
    });

    this.marker = L.marker([this.lat, this.lng], { icon, draggable: true }).addTo(this.map);
    this.marker.on('dragend', () => {
      const pos = this.marker!.getLatLng();
      this.lat = Number(pos.lat.toFixed(6));
      this.lng = Number(pos.lng.toFixed(6));
    });
    this.map.on('click', (e: L.LeafletMouseEvent) => {
      this.lat = Number(e.latlng.lat.toFixed(6));
      this.lng = Number(e.latlng.lng.toFixed(6));
      this.marker?.setLatLng(e.latlng);
    });
  }

  syncMapMarker(): void {
    if (this.map && this.marker && !isNaN(this.lat) && !isNaN(this.lng)) {
      this.marker.setLatLng([this.lat, this.lng]);
      this.map.setView([this.lat, this.lng], 16);
    }
  }

  centerOnCampus(): void {
    this.lat = 3.884041;
    this.lng = 11.390736;
    this.syncMapMarker();
  }

  useMyGeolocation(): void {
    if (!navigator.geolocation) {
      this.showNotice('error', 'La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        this.lat = Number(pos.coords.latitude.toFixed(6));
        this.lng = Number(pos.coords.longitude.toFixed(6));
        this.syncMapMarker();
        this.showNotice('success', 'Position GPS actuelle récupérée.');
      },
      () => this.showNotice('error', 'Impossible de lire votre position GPS.')
    );
  }

  searchMapAddress(): void {
    const q = this.searchAddressQuery.trim();
    if (!q) return;
    this.isGeocoding = true;
    this.http.get<any[]>(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}`)
      .subscribe({
        next: res => {
          this.isGeocoding = false;
          if (res?.length) {
            this.lat = Number(parseFloat(res[0].lat).toFixed(6));
            this.lng = Number(parseFloat(res[0].lon).toFixed(6));
            this.syncMapMarker();
          } else {
            this.showNotice('error', 'Aucun lieu trouvé pour cette recherche.');
          }
        },
        error: () => { this.isGeocoding = false; }
      });
  }

  // ── Full Unified Save (Estate + Images + Rooms + Room Images) ─────────────
  saveAll(): void {
    if (!this.name.trim() || !this.location.trim()) {
      this.activeTab.set('general');
      this.showNotice('error', 'Veuillez renseigner au minimum le nom de la cité et son quartier.');
      return;
    }

    const validRooms = this.rooms().filter(r => r.name.trim().length > 0);
    for (const rm of validRooms) {
      if (rm.price < 0 || rm.total_rooms < 1) {
        this.activeTab.set('rooms');
        this.showNotice('error', `Vérifiez le tarif et le nombre de chambres pour « ${rm.name} ».`);
        return;
      }
    }

    if (this.maxCapacity && this.maxCapacity > 0) {
      const sumRooms = validRooms.reduce((acc, r) => acc + Number(r.total_rooms || 0), 0);
      if (sumRooms > this.maxCapacity) {
        this.maxCapacity = sumRooms;
      }
    }

    this.isSaving.set(true);

    const estatePayload: any = {
      name: this.name.trim(),
      location: this.location.trim(),
      distance: Number(this.distance) || 0,
      etages: Math.max(0, Number(this.etages) || 1),
      max_capacity: this.maxCapacity || null,
      allowed_gender: this.allowedGender,
      status: this.status,
      description: this.description.trim(),
      lat: Number(this.lat) || 3.884041,
      lng: Number(this.lng) || 11.390736,
      borehole_forage: this.borehole_forage,
      forage: this.borehole_forage ? '1' : '0',
      generator_available: this.generator_available,
      generator: this.generator_available ? '1' : '0',
      restaurant_on_site: this.restaurant_on_site,
      restaurant: this.restaurant_on_site ? '1' : '0',
      wifi: this.wifi,
      water_bills: this.water_bills,
      electricity_bills: this.electricity_bills,
      fence: this.fence,
      security_guard: this.security_guard,
      caretaker: this.caretaker,
      cctv: this.cctv,
      parking: this.parking,
      cleaning_service: this.cleaning_service,
      tv: this.tv,
      fridge: this.fridge,
      Terrain_de_sport: this.Terrain_de_sport,
      characteristics: this.selectedCharacteristics(),
      supplements: this.supplements().filter(s => s.name.trim().length > 0)
    };

    if (this.isAdminMode() && this.ownerId) {
      estatePayload.owner_id = this.ownerId;
    }

    const saveEstate$ = (this.isEditMode() && this.editId())
      ? this.estateService.updateEstate(this.editId()!, estatePayload)
      : this.estateService.createEstate(estatePayload);

    saveEstate$.pipe(
      switchMap(savedEstate => {
        const eid = savedEstate.id;
        const tasks: Observable<any>[] = [];

        // 1. Delete removed estate images
        for (const imgId of this.removedImageIds) {
          tasks.push(this.estateService.deleteEstateImage(eid, imgId).pipe(catchError(() => of(null))));
        }
        // 2. Upload new estate images
        if (this.selectedFiles.length > 0) {
          tasks.push(this.estateService.uploadEstateImages(eid, this.selectedFiles).pipe(catchError(() => of(null))));
        }
        // 3. Delete removed room categories
        for (const delRid of this.deletedRoomIds) {
          tasks.push(this.estateService.deleteRoomCategory(delRid).pipe(catchError(() => of(null))));
        }
        // 4. Create or Update each room category + its images
        for (const rm of validRooms) {
          const roomBody: any = {
            estate: eid,
            name: rm.name.trim(),
            price: Number(rm.price) || 0,
            price_per_month: Number(rm.price) || 0,
            occupancy: rm.occupancy,
            room_size: rm.room_size,
            total_rooms: Math.max(1, Number(rm.total_rooms) || 1),
            surface_area: rm.surface_area || null,
            wifi: rm.wifi,
            tv: rm.tv,
            fridge: rm.fridge,
            description: rm.description.trim()
          };
          if (!rm.id || rm.available_rooms !== rm.initial_available_rooms) {
            roomBody.available_rooms = Math.min(roomBody.total_rooms, Math.max(0, Number(rm.available_rooms) || 0));
          }

          const rmSave$ = rm.id
            ? this.estateService.updateRoomCategory(rm.id, roomBody)
            : this.estateService.createRoomCategory(roomBody);

          tasks.push(
            rmSave$.pipe(
              switchMap(savedRm => {
                const subTasks: Observable<any>[] = [];
                for (const rImgId of rm.removedImageIds) {
                  subTasks.push(this.estateService.deleteRoomImage(savedRm.id, rImgId).pipe(catchError(() => of(null))));
                }
                if (rm.newFiles.length > 0) {
                  subTasks.push(this.estateService.uploadRoomImages(savedRm.id, rm.newFiles).pipe(catchError(() => of(null))));
                }
                return subTasks.length ? forkJoin(subTasks) : of(savedRm);
              }),
              catchError(() => of(null))
            )
          );
        }

        return tasks.length ? forkJoin(tasks).pipe(switchMap(() => of(savedEstate))) : of(savedEstate);
      })
    ).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.goBack();
      },
      error: err => {
        this.isSaving.set(false);
        const detail = err?.error?.detail || err?.error?.non_field_errors?.[0] || 'Erreur lors de l’enregistrement de la cité.';
        this.showNotice('error', detail);
      }
    });
  }

  goBack(): void {
    if (this.isAdminMode()) {
      this.router.navigate(['/app-admin/logements']);
    } else {
      this.router.navigate(['/dashboard']);
    }
  }

  private showNotice(type: 'success' | 'error', text: string): void {
    this.feedback.set({ type, text });
    setTimeout(() => {
      if (this.feedback()?.text === text) this.feedback.set(null);
    }, 5000);
  }
}
