import { Component, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import * as L from 'leaflet';
import { attachMapTypeControl, SMOOTH_MAP_OPTIONS } from '../../utils/leaflet-layers';
import {
  LucideAngularModule,
  ArrowLeft, Save, Plus, Trash2, Home, Building2, Upload,
  LocateFixed, UserPlus, CheckCircle, AlertCircle, ChevronRight, Copy, Check, Sparkles, Box, Eye
} from 'lucide-angular';
import { VirtualTour3dComponent, TourScene, TourHotspot, CubeFaceKey } from '../../components/virtual-tour-3d/virtual-tour-3d.component';
import {
  EstateService, EstateImage, AdminUser, Equipment, getAbsoluteUrl
} from '../../services/estate.service';
import { AuthService } from '../../services/auth.service';
import { forkJoin, of, Observable } from 'rxjs';
import { catchError, switchMap, map } from 'rxjs/operators';
import {
  BuilderTab, EYANG_LOCATION_PRESETS, QuickPresetLocation,
  BuildingPlanConfig, FloorPlanConfig, FloorUnitConfig, RentalConditionsConfig, ExtraPerksConfig,
  EditableRoomDraft, RoomEquipmentDraft, floorLabel, createDefaultBuilding, createBlankRoomDraft, syncFloorUnits
} from './housing-editor.models';

@Component({
  selector: 'app-housing-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, RouterModule, VirtualTour3dComponent],
  templateUrl: './housing-editor.component.html',
  styleUrl: './housing-editor.component.css'
})
export class HousingEditorComponent implements OnInit, OnDestroy {
  readonly BackIcon = ArrowLeft;
  readonly SaveIcon = Save;
  readonly PlusIcon = Plus;
  readonly TrashIcon = Trash2;
  readonly HomeIcon = Home;
  readonly BuildingIcon = Building2;
  readonly UploadIcon = Upload;
  readonly LocateIcon = LocateFixed;
  readonly UserPlusIcon = UserPlus;
  readonly OkIcon = CheckCircle;
  readonly AlertIcon = AlertCircle;
  readonly NextIcon = ChevronRight;
  readonly CopyIcon = Copy;
  readonly CheckIcon = Check;
  readonly SparklesIcon = Sparkles;
  readonly BoxIcon = Box;
  readonly EyeIcon = Eye;

  tour3dConfig: {
    enabled: boolean;
    show_360: boolean;
    show_3d: boolean;
    external_tour_url: string;
    scenes: TourScene[];
    views: {
      front: string;
      back: string;
      left: string;
      right: string;
      interior: string;
      panorama: string;
    };
  } = {
      enabled: false,
      show_360: false,
      show_3d: false,
      external_tour_url: '',
      scenes: [],
      views: { front: '', back: '', left: '', right: '', interior: '', panorama: '' }
    };
  tourSceneFiles: Record<string, File> = {};
  tourScenePreviews: Record<string, string> = {};
  tourSceneFaceFiles: Record<string, Partial<Record<CubeFaceKey, File>>> = {};
  tourSceneFacePreviews: Record<string, Partial<Record<CubeFaceKey, string>>> = {};
  readonly cubeFaceSlots: { key: CubeFaceKey; label: string; yaw: number; pitch: number }[] = [
    { key: 'front', label: 'Avant (Front)', yaw: 0, pitch: 0 },
    { key: 'right', label: 'Droite (Right)', yaw: 90, pitch: 0 },
    { key: 'back', label: 'Arrière (Back)', yaw: 180, pitch: 0 },
    { key: 'left', label: 'Gauche (Left)', yaw: -90, pitch: 0 },
    { key: 'up', label: 'Haut (Up)', yaw: 0, pitch: 65 },
    { key: 'down', label: 'Bas (Down)', yaw: 0, pitch: -65 }
  ];
  activeEditorSceneId: string | null = null;

  newHotspotFromId = '';
  newHotspotTargetId = '';
  newHotspotLabel = '';
  newHotspotFace: CubeFaceKey = 'front';
  autoReturnRoute = true;
  readonly tourViewSlots: { key: 'front' | 'back' | 'left' | 'right' | 'interior' | 'panorama'; label: string; hint: string }[] = [
    { key: 'front', label: 'Façade avant (Front)', hint: 'Entrée principale' },
    { key: 'back', label: 'Façade arrière (Back)', hint: 'Vue arrière du bâtiment' },
    { key: 'left', label: 'Côté gauche (Left)', hint: 'Profil gauche' },
    { key: 'right', label: 'Côté droit (Right)', hint: 'Profil droit' },
    { key: 'interior', label: 'Cour / Intérieur', hint: 'Espace commun ou chambre témoin' },
    { key: 'panorama', label: 'Photo panoramique 360°', hint: 'Image large ou équirectangulaire' }
  ];
  tourViewFiles: Partial<Record<'front' | 'back' | 'left' | 'right' | 'interior' | 'panorama', File>> = {};
  tourViewPreviews: Partial<Record<'front' | 'back' | 'left' | 'right' | 'interior' | 'panorama', string>> = {};
  showTourPreview = false;
  tourPreviewMode: '360' | '3d' = '3d';

  readonly locationPresets = EYANG_LOCATION_PRESETS;
  readonly roomEquipmentPresets = [
    'Lit', 'Matelas', 'Chaise', 'Table d’étude', 'Armoire / Placard', 'Bureau', 'Ventilateur', 'Multiprise'
  ];
  globalEquipment = signal<Equipment[]>([]);
  newEstateEquipName = '';

  isAdminMode = signal(true);
  isEditMode = signal(false);
  editId = signal<number | null>(null);
  activeTab = signal<BuilderTab>('identity');

  isLoading = signal(true);
  isSaving = signal(false);
  showValidation = signal(false);
  feedback = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  // ── 1. Identity & Conditions ──────────────────────────────────────────────
  name = '';
  location = '';
  distance = 350;
  allowedGender: 'all' | 'male' | 'female' = 'all';
  status: 'published' | 'draft' | 'archived' = 'published';
  description = '';
  ownerId: number | null = null;
  lat = 3.884041;
  lng = 11.390736;

  conditions: RentalConditionsConfig = {
    landmark: '',
    road_access: 'bitume',
    payment_cycle: 'annuel_10',
    payment_custom_label: '',
    payment_tranches: [
      { label: 'Tranche 1', months: 6 },
      { label: 'Tranche 2', months: 3 }
    ],
    deposit_policy: '1_mois',
    deposit_custom_label: '',
    deposit_amount: null,
    min_lease_months: 10,
    electricity_meter: 'cashpower_indiv',
    electricity_custom_label: '',
    water_supply: 'forage_24h',
    water_custom_label: '',
    gate_curfew: 'libre_24h',
    curfew_custom_label: '',
    visitors_rule: 'autorises_jour',
    custom_rules: []
  };

  // Owners & Quick Owner Creation (Admin)
  owners = signal<AdminUser[]>([]);
  ownerSearch = signal('');
  filteredOwners = computed(() => {
    const q = this.ownerSearch().toLowerCase().trim();
    const list = this.owners();
    if (!q) return list;
    return list.filter(u =>
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q)
    );
  });
  showQuickOwner = signal(false);
  isCreatingOwner = signal(false);
  newOwnerPassword = signal<{ email: string; password: string } | null>(null);
  quickOwnerName = '';
  quickOwnerPhone = '';
  quickOwnerEmail = '';

  // ── 2. Buildings, Floors & Room Categories ────────────────────────────────
  buildings = signal<BuildingPlanConfig[]>([createDefaultBuilding(0)]);
  activeBuildingIdx = signal(0);
  autoSyncRooms = signal(true);
  rooms = signal<EditableRoomDraft[]>([]);
  deletedRoomIds: number[] = [];
  selectedUnitRef = signal<{ buildingIdx: number; floorLevel: number; unitUid: string } | null>(null);
  newUnitCharText = '';
  readonly unitQuickCharPresets = ['Calme', 'Extrémité', 'Vue cour', 'Proche escalier', 'Lumineuse', 'Rénovée'];

  // ── 3. Amenities & Extra Perks ────────────────────────────────────────────
  borehole_forage = true;
  generator_available = false;
  wifi = false;
  water_bills = false;
  electricity_bills = false;
  fence = true;
  security_guard = false;
  caretaker = true;
  cctv = false;
  parking = false;
  cleaning_service = false;
  restaurant_on_site = false;
  tv = false;
  fridge = false;
  Terrain_de_sport = false;

  extraPerks: ExtraPerksConfig = {
    water_tank: true,
    solar_backup: false,
    night_lighting: true,
    study_room: false,
    laundry_area: true,
    shared_kitchen: false
  };

  globalCharacteristics = signal<any[]>([]);
  selectedCharacteristics = signal<number[]>([]);
  newCharName = '';
  supplements = signal<{ name: string; price: number; is_paid_service: boolean }[]>([]);

  // ── 4. GPS & Photos ───────────────────────────────────────────────────────
  existingImages: EstateImage[] = [];
  removedImageIds: number[] = [];
  selectedFiles: File[] = [];
  previewImages: string[] = [];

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
  ) { }

  ngOnInit(): void {
    const url = this.router.url || '';
    this.isAdminMode.set(url.startsWith('/app-admin'));

    const idParam = this.route.snapshot.paramMap.get('id');
    const sec = this.route.snapshot.queryParamMap.get('section');
    if (sec === 'rooms' || sec === 'architecture') {
      this.activeTab.set('architecture');
    } else if (sec === 'amenities') {
      this.activeTab.set('amenities');
    } else if (sec === 'gps' || sec === 'photos' || sec === 'media_gps') {
      this.activeTab.set('media_gps');
    }

    if (idParam && !isNaN(Number(idParam))) {
      this.isEditMode.set(true);
      this.editId.set(Number(idParam));
    } else {
      this.ensureAllBuildingsUnits();
      this.syncRoomsFromBuildings();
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
      equip: this.estateService.getEquipmentList().pipe(catchError(() => of([]))),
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
        this.globalEquipment.set(res.equip || []);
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
        if (this.activeTab() === 'media_gps') {
          setTimeout(() => this.initMap(), 120);
        }
      },
      error: () => {
        this.isLoading.set(false);
        this.showNotice('error', 'Impossible de charger les données de la cité.');
      }
    });
  }

  private populateFromEstate(e: any, chars: any[], supps: any[]): void {
    this.name = e.name || '';
    this.location = e.location || '';
    this.distance = e.distance ?? 350;
    this.allowedGender = e.allowed_gender || 'all';
    this.status = e.status || 'published';
    this.description = e.description || '';
    this.ownerId = e.owner?.id || this.ownerId;
    this.lat = Number(e.lat) || 3.884041;
    this.lng = Number(e.lng) || 11.390736;

    this.borehole_forage = !!(e.borehole_forage || e.forage === true || e.forage === '1');
    this.generator_available = !!(e.generator_available || e.generator === true || e.generator === '1');
    this.wifi = !!e.wifi;
    this.water_bills = !!e.water_bills;
    this.electricity_bills = !!e.electricity_bills;
    this.fence = !!e.fence;
    this.security_guard = !!e.security_guard;
    this.caretaker = !!e.caretaker;
    this.cctv = !!e.cctv;
    this.parking = !!e.parking;
    this.cleaning_service = !!e.cleaning_service;
    this.restaurant_on_site = !!(e.restaurant_on_site || e.restaurant === true || e.restaurant === '1');
    this.tv = !!e.tv;
    this.fridge = !!e.fridge;
    this.Terrain_de_sport = !!e.Terrain_de_sport;

    const cc = e.custom_characteristics || {};
    if (cc.conditions) {
      this.conditions = { ...this.conditions, ...cc.conditions };
    }
    if (cc.extra_perks) {
      this.extraPerks = {
        ...this.extraPerks,
        ...cc.extra_perks,
        custom_equipments: Array.isArray(cc.extra_perks.custom_equipments) ? [...cc.extra_perks.custom_equipments] : []
      };
    }
    if (cc.tour_3d) {
      const rv = cc.tour_3d.views || {};
      this.tour3dConfig = {
        enabled: cc.tour_3d.enabled === true,
        show_360: cc.tour_3d.show_360 === true,
        show_3d: cc.tour_3d.show_3d === true,
        external_tour_url: cc.tour_3d.external_tour_url || '',
        scenes: Array.isArray(cc.tour_3d.scenes) ? cc.tour_3d.scenes.map((s: any, idx: number) => {
          const rf = s.faces || {};
          return {
            id: s.id || `sc-${Math.random().toString(36).slice(2, 7)}`,
            name: s.name || 'Espace',
            category: s.category || 'other',
            isStart: s.isStart === true || (idx === 0 && !cc.tour_3d.scenes.some((x: any) => x.isStart)),
            mode: s.mode || (rf.front || rf.back || rf.left || rf.right || rf.up || rf.down ? 'cubemap' : 'equirectangular'),
            image: s.image || '',
            faces: {
              front: rf.front || '',
              back: rf.back || '',
              left: rf.left || '',
              right: rf.right || '',
              up: rf.up || '',
              down: rf.down || ''
            },
            hotspots: Array.isArray(s.hotspots) ? [...s.hotspots] : []
          };
        }) : [],
        views: {
          front: rv.front || '',
          back: rv.back || '',
          left: rv.left || '',
          right: rv.right || '',
          interior: rv.interior || '',
          panorama: rv.panorama || ''
        }
      };
      if (this.tour3dConfig.scenes.length) {
        this.activeEditorSceneId = this.tour3dConfig.scenes[0].id;
      }
    }

    this.existingImages = [...(e.images || [])].map(img => ({
      ...img, image: getAbsoluteUrl(img.image, 500)
    }));
    this.selectedCharacteristics.set(chars.map((c: any) => c.characteristic));
    this.supplements.set((supps || []).map((s: any) => ({
      name: s.name, price: Number(s.price) || 0, is_paid_service: !!s.is_paid_service
    })));

    // Restore saved room categories first
    const mappedRooms: EditableRoomDraft[] = (e.room_categories || []).map((rc: any, idx: number) => {
      const nm = (rc.name || '').toLowerCase();
      let kind: 'chambre' | 'studio' | 'double' | 'custom' = 'custom';
      if (nm.includes('studio')) kind = 'studio';
      else if (nm.includes('double') || rc.occupancy === 'double') kind = 'double';
      else if (nm.includes('chambre')) kind = 'chambre';

      return {
        uid: `existing-${rc.id}`,
        id: rc.id,
        linkedKind: kind,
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
        internal_shower: true,
        internal_kitchen: kind === 'studio',
        balcony: false,
        description: rc.description || '',
        equipments: (rc.equipment || rc.equipments || []).map((eq: any): RoomEquipmentDraft => ({
          id: eq.id,
          equipmentId: eq.equipment,
          name: eq.equipment_name || eq.name || 'Équipement',
          quantity: Number(eq.quantity) || 1,
          condition: (eq.condition as 'NEW' | 'GOOD' | 'BAD') || 'GOOD'
        })),
        removedEquipmentIds: [],
        newEquipmentName: '',
        existingImages: (rc.images || []).map((ri: any) => ({ ...ri, image: getAbsoluteUrl(ri.image, 400) })),
        removedImageIds: [],
        newFiles: [],
        previewUrls: [],
        expanded: idx === 0
      };
    });
    this.rooms.set(mappedRooms);

    // Restore or infer building/floor plan
    if (Array.isArray(cc.buildings) && cc.buildings.length > 0) {
      this.buildings.set(cc.buildings);
      this.autoSyncRooms.set(false); // Preserve exact DB rooms until user edits floors
    } else {
      const numUpper = Math.max(0, (Number(e.etages) || 1) - 1);
      const totalLevels = numUpper + 1;
      const totCh = mappedRooms.filter(r => r.linkedKind === 'chambre').reduce((s, r) => s + r.total_rooms, 0);
      const totSt = mappedRooms.filter(r => r.linkedKind === 'studio').reduce((s, r) => s + r.total_rooms, 0);
      const totDb = mappedRooms.filter(r => r.linkedKind === 'double').reduce((s, r) => s + r.total_rooms, 0);

      const floors: FloorPlanConfig[] = [];
      for (let lv = 0; lv < totalLevels; lv++) {
        const lbl = floorLabel(lv);
        floors.push({
          level: lv,
          label: lbl.label,
          shortLabel: lbl.shortLabel,
          chambres: lv === 0 ? totCh : 0,
          studios: lv === 0 ? totSt : 0,
          doubles: lv === 0 ? totDb : 0,
          note: ''
        });
      }
      this.buildings.set([{ uid: 'bld-1', name: 'Bâtiment A', floors }]);
      this.autoSyncRooms.set(false);
    }

    this.ensureAllBuildingsUnits(e.room_categories || []);
  }

  selectTab(t: BuilderTab): void {
    this.activeTab.set(t);
    if (t === 'media_gps') {
      setTimeout(() => {
        if (this.map) this.map.invalidateSize();
        else this.initMap();
      }, 120);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  nextFromIdentity(): void {
    if (!this.name.trim() || !this.location.trim()) {
      this.showValidation.set(true);
      this.showNotice('error', 'Veuillez renseigner le nom de la cité et son quartier avant de continuer.');
      return;
    }
    this.showValidation.set(false);
    this.selectTab('architecture');
  }

  applyLocationPreset(p: QuickPresetLocation): void {
    this.location = p.location;
    this.distance = p.distance;
    this.lat = p.lat;
    this.lng = p.lng;
    if (this.map && this.marker) {
      this.marker.setLatLng([p.lat, p.lng]);
      this.map.flyTo([p.lat, p.lng], 15, { duration: 0.55, easeLinearity: 0.25 });
    }
  }

  // ── Building & Floor Plan Operations + Visual Preview Helpers ─────────────
  get activeBuilding(): BuildingPlanConfig {
    const list = this.buildings();
    const idx = Math.min(this.activeBuildingIdx(), Math.max(0, list.length - 1));
    return list[idx];
  }

  addTourScene(category: TourScene['category'], defaultName: string): void {
    const id = `sc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const count = this.tour3dConfig.scenes.filter(s => s.category === category).length + 1;
    const name = count > 1 ? `${defaultName} ${count}` : defaultName;
    const isStart = this.tour3dConfig.scenes.length === 0;
    this.tour3dConfig.scenes.push({
      id,
      name,
      category,
      isStart,
      mode: 'cubemap',
      image: '',
      faces: { front: '', back: '', left: '', right: '', up: '', down: '' },
      hotspots: []
    });
    this.activeEditorSceneId = id;
  }

  setStartScene(sceneId: string): void {
    for (const sc of this.tour3dConfig.scenes) {
      sc.isStart = sc.id === sceneId;
    }
  }

  removeTourScene(idx: number): void {
    const [removed] = this.tour3dConfig.scenes.splice(idx, 1);
    if (removed) {
      delete this.tourSceneFiles[removed.id];
      delete this.tourScenePreviews[removed.id];
      delete this.tourSceneFaceFiles[removed.id];
      delete this.tourSceneFacePreviews[removed.id];
      for (const sc of this.tour3dConfig.scenes) {
        sc.hotspots = sc.hotspots.filter(h => h.targetSceneId !== removed.id);
      }
      if (removed.isStart && this.tour3dConfig.scenes.length > 0) {
        this.tour3dConfig.scenes[0].isStart = true;
      }
      if (this.activeEditorSceneId === removed.id) {
        this.activeEditorSceneId = this.tour3dConfig.scenes[0]?.id || null;
      }
    }
  }

  onSceneFaceSelected(sceneId: string, face: CubeFaceKey, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!this.tourSceneFaceFiles[sceneId]) this.tourSceneFaceFiles[sceneId] = {};
    if (!this.tourSceneFacePreviews[sceneId]) this.tourSceneFacePreviews[sceneId] = {};
    this.tourSceneFaceFiles[sceneId][face] = file;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.tourSceneFacePreviews[sceneId][face] = reader.result;
      }
    };
    reader.readAsDataURL(file);
  }

  clearSceneFace(sceneId: string, face: CubeFaceKey): void {
    delete this.tourSceneFaceFiles[sceneId]?.[face];
    delete this.tourSceneFacePreviews[sceneId]?.[face];
    const sc = this.tour3dConfig.scenes.find(s => s.id === sceneId);
    if (sc?.faces) sc.faces[face] = '';
  }

  getSceneFacePreview(sc: TourScene, face: CubeFaceKey): string {
    const local = this.tourSceneFacePreviews[sc.id]?.[face];
    if (local) return local;
    const raw = sc.faces?.[face];
    return raw ? getAbsoluteUrl(raw, 600) : '';
  }

  addDirectionalHotspot(sc: TourScene): void {
    const fromId = this.newHotspotFromId || sc?.id;
    const fromScene = this.tour3dConfig.scenes.find(s => s.id === fromId) || sc;
    if (!fromScene || !this.newHotspotTargetId) {
      this.showNotice('error', 'Choisissez la position de départ et la destination.');
      return;
    }
    if (fromScene.id === this.newHotspotTargetId) {
      this.showNotice('error', 'La destination doit être différente de la position de départ.');
      return;
    }
    const slot = this.cubeFaceSlots.find(f => f.key === this.newHotspotFace) || this.cubeFaceSlots[0];
    const targetScene = this.tour3dConfig.scenes.find(s => s.id === this.newHotspotTargetId);
    const label = this.newHotspotLabel.trim() || (targetScene ? `Aller vers : ${targetScene.name}` : 'Continuer');
    fromScene.hotspots.push({
      id: `hs-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      targetSceneId: this.newHotspotTargetId,
      label,
      yaw: slot.yaw,
      pitch: slot.pitch
    });
    if (this.autoReturnRoute && targetScene) {
      this.ensureReturnHotspot(fromScene, targetScene, slot.yaw, slot.pitch);
    }
    this.newHotspotLabel = '';
  }

  private ensureReturnHotspot(fromScene: TourScene, targetScene: TourScene, yaw: number, pitch: number): void {
    const already = targetScene.hotspots.some(h => h.targetSceneId === fromScene.id);
    if (already) return;
    let oppYaw = ((yaw + 180) % 360);
    if (oppYaw > 180) oppYaw -= 360;
    if (oppYaw < -180) oppYaw += 360;
    const oppPitch = Math.max(-65, Math.min(65, -pitch));
    targetScene.hotspots.push({
      id: `hs-ret-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      targetSceneId: fromScene.id,
      label: `Retour : ${fromScene.name}`,
      yaw: Math.round(oppYaw),
      pitch: Math.round(oppPitch)
    });
  }

  getSceneFaceCount(sc: TourScene): number {
    const keys: CubeFaceKey[] = ['front', 'back', 'left', 'right', 'up', 'down'];
    return keys.filter(k => !!this.getSceneFacePreview(sc, k)).length;
  }

  getFaceHotspots(sc: TourScene, face: CubeFaceKey): { hs: TourHotspot; index: number }[] {
    const out: { hs: TourHotspot; index: number }[] = [];
    sc.hotspots.forEach((hs, index) => {
      if (hs.pitch >= 45) {
        if (face === 'up') out.push({ hs, index });
      } else if (hs.pitch <= -45) {
        if (face === 'down') out.push({ hs, index });
      } else {
        const norm = ((hs.yaw % 360) + 360) % 360;
        if (norm >= 45 && norm < 135 && face === 'right') out.push({ hs, index });
        else if (norm >= 135 && norm < 225 && face === 'back') out.push({ hs, index });
        else if (norm >= 225 && norm < 315 && face === 'left') out.push({ hs, index });
        else if ((norm < 45 || norm >= 315) && face === 'front') out.push({ hs, index });
      }
    });
    return out;
  }

  directionLabelFromYawPitch(yaw: number, pitch: number): string {
    if (pitch >= 45) return 'Haut (Up)';
    if (pitch <= -45) return 'Bas (Down)';
    const norm = ((yaw % 360) + 360) % 360;
    if (norm >= 45 && norm < 135) return 'Droite (Right)';
    if (norm >= 135 && norm < 225) return 'Arrière (Back)';
    if (norm >= 225 && norm < 315) return 'Gauche (Left)';
    return 'Avant (Front)';
  }

  get allTourRoutes(): { fromScene: TourScene; hs: TourHotspot; hsIndex: number; targetName: string; dirLabel: string }[] {
    const out: { fromScene: TourScene; hs: TourHotspot; hsIndex: number; targetName: string; dirLabel: string }[] = [];
    for (const sc of this.tour3dConfig.scenes) {
      sc.hotspots.forEach((hs, idx) => {
        const tgt = this.tour3dConfig.scenes.find(x => x.id === hs.targetSceneId);
        out.push({
          fromScene: sc,
          hs,
          hsIndex: idx,
          targetName: tgt?.name || 'Espace supprimé',
          dirLabel: this.directionLabelFromYawPitch(hs.yaw, hs.pitch)
        });
      });
    }
    return out;
  }

  placeHotspotOnFace(sc: TourScene, face: CubeFaceKey, event: MouseEvent): void {
    if (!this.newHotspotTargetId) {
      this.showNotice('error', 'Sélectionnez d’abord la destination (Hall, Couloir, Chambre...).');
      return;
    }
    const slot = this.cubeFaceSlots.find(f => f.key === face) || this.cubeFaceSlots[0];
    const target = event.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const xRatio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const yaw = Math.round(slot.yaw + (xRatio - 0.5) * 70);
    const pitch = Math.round(Math.max(-80, Math.min(80, slot.pitch + (0.5 - yRatio) * 60)));
    const targetScene = this.tour3dConfig.scenes.find(s => s.id === this.newHotspotTargetId);
    const label = this.newHotspotLabel.trim() || (targetScene ? `Aller à : ${targetScene.name}` : 'Continuer');
    sc.hotspots.push({
      id: `hs-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      targetSceneId: this.newHotspotTargetId,
      label,
      yaw,
      pitch
    });
    if (this.autoReturnRoute && targetScene) {
      this.ensureReturnHotspot(sc, targetScene, yaw, pitch);
    }
    this.newHotspotLabel = '';
  }

  get activeEditorScene(): TourScene | null {
    return this.tour3dConfig.scenes.find(s => s.id === this.activeEditorSceneId) || this.tour3dConfig.scenes[0] || null;
  }

  private readPreviewFile(file: File, onDataUrl: (url: string) => void): void {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  }

  onPreviewSceneFaceUpload(ev: { sceneId: string; face: CubeFaceKey; file: File }): void {
    if (!this.tourSceneFaceFiles[ev.sceneId]) this.tourSceneFaceFiles[ev.sceneId] = {};
    if (!this.tourSceneFacePreviews[ev.sceneId]) this.tourSceneFacePreviews[ev.sceneId] = {};
    this.tourSceneFaceFiles[ev.sceneId][ev.face] = ev.file;
    this.readPreviewFile(ev.file, (url) => {
      this.tourSceneFacePreviews[ev.sceneId][ev.face] = url;
    });
  }

  onPreviewSceneImageUpload(ev: { sceneId: string; file: File }): void {
    this.tourSceneFiles[ev.sceneId] = ev.file;
    this.readPreviewFile(ev.file, (url) => {
      this.tourScenePreviews[ev.sceneId] = url;
    });
  }

  onPreviewTourViewUpload(ev: { side: 'front' | 'back' | 'left' | 'right'; file: File }): void {
    this.tourViewFiles[ev.side] = ev.file;
    this.readPreviewFile(ev.file, (url) => {
      this.tourViewPreviews[ev.side] = url;
    });
  }

  onPreviewAddHotspot(ev: { sceneId: string; targetSceneId: string; label: string; yaw: number; pitch: number }): void {
    const sc = this.tour3dConfig.scenes.find(s => s.id === ev.sceneId);
    const target = this.tour3dConfig.scenes.find(s => s.id === ev.targetSceneId);
    if (!sc || !target) return;
    sc.hotspots.push({
      id: `hs-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      targetSceneId: ev.targetSceneId,
      label: ev.label || `Aller vers : ${target.name}`,
      yaw: ev.yaw,
      pitch: ev.pitch
    });
    if (this.autoReturnRoute) {
      this.ensureReturnHotspot(sc, target, ev.yaw, ev.pitch);
    }
  }

  onPreviewRemoveHotspot(ev: { sceneId: string; hotspotId: string }): void {
    const sc = this.tour3dConfig.scenes.find(s => s.id === ev.sceneId);
    if (sc) {
      sc.hotspots = sc.hotspots.filter(h => h.id !== ev.hotspotId);
    }
  }

  onPreviewRenameScene(ev: { sceneId: string; name: string }): void {
    const sc = this.tour3dConfig.scenes.find(s => s.id === ev.sceneId);
    if (sc && ev.name.trim()) {
      sc.name = ev.name.trim();
    }
  }

  onSceneImageSelected(sceneId: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.tourSceneFiles[sceneId] = file;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.tourScenePreviews[sceneId] = reader.result;
      }
    };
    reader.readAsDataURL(file);
  }

  getScenePreviewUrl(sc: TourScene): string {
    if (this.tourScenePreviews[sc.id]) return this.tourScenePreviews[sc.id];
    return sc.image ? getAbsoluteUrl(sc.image, 800) : '';
  }

  placeHotspotOnScene(sc: TourScene, event: MouseEvent): void {
    if (!this.newHotspotTargetId) {
      this.showNotice('error', 'Sélectionnez d’abord la scène de destination pour ce point de passage.');
      return;
    }
    const target = event.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const xRatio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const yaw = Math.round((xRatio - 0.5) * 360);
    const pitch = Math.round((0.5 - yRatio) * 120);
    const targetScene = this.tour3dConfig.scenes.find(s => s.id === this.newHotspotTargetId);
    const label = this.newHotspotLabel.trim() || (targetScene ? `Aller à : ${targetScene.name}` : 'Continuer');

    const hs: TourHotspot = {
      id: `hs-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      targetSceneId: this.newHotspotTargetId,
      label,
      yaw,
      pitch
    };
    sc.hotspots.push(hs);
    this.newHotspotLabel = '';
  }

  removeSceneHotspot(sc: TourScene, hsIdx: number): void {
    sc.hotspots.splice(hsIdx, 1);
  }

  get previewTourScenes(): TourScene[] {
    return this.tour3dConfig.scenes
      .map(s => {
        const faces: Partial<Record<CubeFaceKey, string>> = {
          front: this.getSceneFacePreview(s, 'front'),
          back: this.getSceneFacePreview(s, 'back'),
          left: this.getSceneFacePreview(s, 'left'),
          right: this.getSceneFacePreview(s, 'right'),
          up: this.getSceneFacePreview(s, 'up'),
          down: this.getSceneFacePreview(s, 'down')
        };
        const img = this.getScenePreviewUrl(s);
        return { ...s, image: img, faces };
      })
      .filter(s => !!(s.image || s.faces?.front || s.faces?.back || s.faces?.left || s.faces?.right || s.faces?.up || s.faces?.down));
  }

  openTourPreview(mode: '360' | '3d' = '3d'): void {
    this.tourPreviewMode = mode;
    this.showTourPreview = true;
  }

  onTourViewSelected(side: 'front' | 'back' | 'left' | 'right' | 'interior' | 'panorama', event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.tourViewFiles[side] = file;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.tourViewPreviews[side] = reader.result;
      }
    };
    reader.readAsDataURL(file);
  }

  clearTourView(side: 'front' | 'back' | 'left' | 'right' | 'interior' | 'panorama'): void {
    delete this.tourViewFiles[side];
    delete this.tourViewPreviews[side];
    this.tour3dConfig.views[side] = '';
  }

  getTourViewPreview(side: 'front' | 'back' | 'left' | 'right' | 'interior' | 'panorama'): string {
    if (this.tourViewPreviews[side]) return this.tourViewPreviews[side]!;
    const raw = this.tour3dConfig.views[side];
    return raw ? getAbsoluteUrl(raw, 500) : '';
  }

  get previewTourViews(): { front: string; back: string; left: string; right: string; interior: string; panorama: string } {
    return {
      front: this.getTourViewPreview('front'),
      back: this.getTourViewPreview('back'),
      left: this.getTourViewPreview('left'),
      right: this.getTourViewPreview('right'),
      interior: this.getTourViewPreview('interior'),
      panorama: this.getTourViewPreview('panorama')
    };
  }

  get hasConfiguredTourViews(): boolean {
    const v = this.previewTourViews;
    return !!(v.front || v.back || v.left || v.right || v.interior || v.panorama);
  }

  get previewTourPhotos(): string[] {
    const v = this.previewTourViews;
    const list = [v.panorama, v.interior, v.front, v.back, v.left, v.right].filter(Boolean);
    return Array.from(new Set(list));
  }

  get previewBuildingDispositions(): any[] {
    const drafts = this.rooms();
    const defaultPriceByKind = (kind: string): number => {
      const match = drafts.find((d: EditableRoomDraft) => d.linkedKind === kind);
      return Number(match?.price) || 0;
    };

    return this.buildings().map((b, bi) => {
      const floors = [...(b.floors || [])].reverse().map(fl => {
        const units = this.floorUnits(fl);
        const slots = units.map((u, ui) => {
          const catMatch = drafts.find((d: EditableRoomDraft) => d.linkedKind === u.kind);
          const price = u.price != null ? Number(u.price) : defaultPriceByKind(u.kind);
          return {
            room: {
              id: `${bi}-${fl.level}-${ui}-${u.uid}`,
              room_number: u.name || `Ch. ${ui + 1}`,
              status: (u as any).status || 'AVAILABLE'
            },
            category: {
              name: catMatch?.name || (u.kind === 'studio' ? 'Studio' : u.kind === 'double' ? 'Chambre Double' : 'Chambre Simple'),
              price,
              equipment: (u as any).equipments || catMatch?.equipments || []
            },
            buildingName: b.name || `Bâtiment ${bi + 1}`,
            floorLabel: fl.label || fl.shortLabel,
            shortLabel: fl.shortLabel
          };
        });
        return {
          floorLabel: fl.label || fl.shortLabel,
          shortLabel: fl.shortLabel,
          slots
        };
      });
      return {
        buildingName: b.name || `Bâtiment ${bi + 1}`,
        floors
      };
    });
  }

  addBuilding(): void {
    const nextIdx = this.buildings().length;
    this.buildings.update(list => [...list, createDefaultBuilding(nextIdx)]);
    this.activeBuildingIdx.set(nextIdx);
    this.onArchitectureChanged();
  }

  duplicateActiveBuilding(): void {
    const bld = this.activeBuilding;
    if (!bld) return;
    const nextIdx = this.buildings().length;
    const letter = String.fromCharCode(65 + (nextIdx % 26));
    const clone: BuildingPlanConfig = {
      uid: `bld-${Date.now()}-${nextIdx}`,
      name: `Bâtiment ${letter}`,
      floors: bld.floors.map(f => ({ ...f }))
    };
    this.buildings.update(list => [...list, clone]);
    this.activeBuildingIdx.set(nextIdx);
    this.onArchitectureChanged();
  }

  applyBuildingPreset(preset: 'small' | 'standard' | 'large'): void {
    const bld = this.activeBuilding;
    if (!bld) return;
    if (preset === 'small') {
      bld.floors = [
        { level: 0, label: 'Rez-de-chaussée (RDC)', shortLabel: 'RDC', chambres: 6, studios: 0, doubles: 0, note: '' }
      ];
    } else if (preset === 'standard') {
      bld.floors = [
        { level: 0, label: 'Rez-de-chaussée (RDC)', shortLabel: 'RDC', chambres: 6, studios: 2, doubles: 0, note: '' },
        { level: 1, label: '1er étage (R+1)', shortLabel: 'R+1', chambres: 6, studios: 2, doubles: 0, note: '' }
      ];
    } else {
      bld.floors = [
        { level: 0, label: 'Rez-de-chaussée (RDC)', shortLabel: 'RDC', chambres: 6, studios: 2, doubles: 1, note: '' },
        { level: 1, label: '1er étage (R+1)', shortLabel: 'R+1', chambres: 6, studios: 2, doubles: 1, note: '' },
        { level: 2, label: '2e étage (R+2)', shortLabel: 'R+2', chambres: 6, studios: 2, doubles: 1, note: '' }
      ];
    }
    this.buildings.set([...this.buildings()]);
    this.onArchitectureChanged();
  }

  removeBuilding(idx: number): void {
    if (this.buildings().length <= 1) return;
    this.buildings.update(list => list.filter((_, i) => i !== idx));
    if (this.activeBuildingIdx() >= this.buildings().length) {
      this.activeBuildingIdx.set(this.buildings().length - 1);
    }
    this.onArchitectureChanged();
  }

  addFloorToActive(): void {
    const bld = this.activeBuilding;
    if (!bld || bld.floors.length >= 12) return;
    const nextLevel = bld.floors.length;
    const rdc = bld.floors[0];
    const lbl = floorLabel(nextLevel);
    bld.floors.push({
      level: nextLevel,
      label: lbl.label,
      shortLabel: lbl.shortLabel,
      chambres: rdc ? rdc.chambres : 4,
      studios: rdc ? rdc.studios : 1,
      doubles: rdc ? rdc.doubles : 0,
      note: ''
    });
    this.buildings.set([...this.buildings()]);
    this.onArchitectureChanged();
  }

  removeTopFloorFromActive(): void {
    const bld = this.activeBuilding;
    if (!bld || bld.floors.length <= 1) return;
    bld.floors.pop();
    this.buildings.set([...this.buildings()]);
    this.onArchitectureChanged();
  }

  copyRdcToAllFloors(): void {
    const bld = this.activeBuilding;
    if (!bld || bld.floors.length <= 1) return;
    const rdc = bld.floors[0];
    for (let i = 1; i < bld.floors.length; i++) {
      bld.floors[i].chambres = rdc.chambres;
      bld.floors[i].studios = rdc.studios;
      bld.floors[i].doubles = rdc.doubles;
    }
    this.buildings.set([...this.buildings()]);
    this.onArchitectureChanged();
  }

  stepFloorUnit(fl: FloorPlanConfig, field: 'chambres' | 'studios' | 'doubles', delta: number): void {
    fl[field] = Math.max(0, (Number(fl[field]) || 0) + delta);
    this.buildings.set([...this.buildings()]);
    this.onArchitectureChanged();
  }

  onFloorInput(): void {
    for (const b of this.buildings()) {
      for (const f of b.floors) {
        f.chambres = Math.max(0, Number(f.chambres) || 0);
        f.studios = Math.max(0, Number(f.studios) || 0);
        f.doubles = Math.max(0, Number(f.doubles) || 0);
      }
    }
    this.buildings.set([...this.buildings()]);
    this.onArchitectureChanged();
  }

  onArchitectureChanged(): void {
    this.ensureAllBuildingsUnits();
    this.autoSyncRooms.set(true);
    this.syncRoomsFromBuildings();
  }

  ensureAllBuildingsUnits(apiRoomCategories?: any[]): void {
    const blds = this.buildings();
    for (const b of blds) {
      for (const f of b.floors) {
        syncFloorUnits(f);
      }
    }

    if (apiRoomCategories?.length) {
      const queues: Record<'chambre' | 'studio' | 'double', any[]> = { chambre: [], studio: [], double: [] };
      for (const rc of apiRoomCategories) {
        const nm = (rc.name || '').toLowerCase();
        const kind: 'chambre' | 'studio' | 'double' =
          nm.includes('studio') ? 'studio' :
            (nm.includes('double') || rc.occupancy === 'double') ? 'double' : 'chambre';
        for (const pr of (rc.physical_rooms || [])) {
          queues[kind].push(pr);
        }
      }
      for (const b of blds) {
        const floorsAsc = [...b.floors].sort((a, z) => a.level - z.level);
        for (const f of floorsAsc) {
          for (const u of (f.units || [])) {
            const match = u.roomId
              ? queues[u.kind].find(p => p.id === u.roomId)
              : queues[u.kind].shift();
            if (match) {
              u.roomId = match.id;
              if (!u.name) u.name = match.room_number;
              u.status = match.status || u.status || 'AVAILABLE';
            }
          }
        }
      }
    }
  }

  floorUnits(fl: FloorPlanConfig): FloorUnitConfig[] {
    return fl.units || syncFloorUnits(fl);
  }

  selectUnitForConfig(buildingIdx: number, floorLevel: number, unit: FloorUnitConfig): void {
    this.activeBuildingIdx.set(buildingIdx);
    this.selectedUnitRef.set({ buildingIdx, floorLevel, unitUid: unit.uid });
  }

  get activeConfiguredUnit(): { building: BuildingPlanConfig; floor: FloorPlanConfig; unit: FloorUnitConfig } | null {
    const ref = this.selectedUnitRef();
    if (!ref) return null;
    const b = this.buildings()[ref.buildingIdx];
    if (!b) return null;
    const f = b.floors.find(fl => fl.level === ref.floorLevel);
    if (!f) return null;
    const u = (f.units || []).find(item => item.uid === ref.unitUid);
    if (!u) return null;
    return { building: b, floor: f, unit: u };
  }

  toggleUnitCharacteristic(unit: FloorUnitConfig, tag: string): void {
    if (!unit.characteristics) unit.characteristics = [];
    const idx = unit.characteristics.indexOf(tag);
    if (idx >= 0) unit.characteristics.splice(idx, 1);
    else unit.characteristics.push(tag);
  }

  addUnitCharacteristic(unit: FloorUnitConfig): void {
    const t = this.newUnitCharText.trim();
    if (!t) return;
    if (!unit.characteristics) unit.characteristics = [];
    if (!unit.characteristics.includes(t)) unit.characteristics.push(t);
    this.newUnitCharText = '';
  }

  addUnitSupplement(unit: FloorUnitConfig): void {
    if (!unit.supplements) unit.supplements = [];
    unit.supplements.push({ name: '', price: 0, is_paid_service: true });
  }

  removeUnitSupplement(unit: FloorUnitConfig, idx: number): void {
    unit.supplements?.splice(idx, 1);
  }

  applyUnitToFloor(floor: FloorPlanConfig, source: FloorUnitConfig): void {
    for (const u of (floor.units || [])) {
      if (u.uid === source.uid || u.kind !== source.kind) continue;
      u.price = source.price;
      u.description = source.description;
      u.characteristics = [...(source.characteristics || [])];
      u.supplements = (source.supplements || []).map(s => ({ ...s }));
      u.wifi = source.wifi;
      u.tv = source.tv;
      u.fridge = source.fridge;
      u.balcony = source.balcony;
      u.internal_kitchen = source.internal_kitchen;
      u.internal_shower = source.internal_shower;
    }
    this.showNotice('success', `Configuration appliquée à toutes les unités de ce type sur ${floor.shortLabel}.`);
  }

  unitStatusLabel(st: string): string {
    const m: Record<string, string> = {
      AVAILABLE: 'Disponible',
      PENDING: 'En attente',
      OCCUPIED: 'Occupée',
      MAINTENANCE: 'Maintenance'
    };
    return m[st] || st;
  }

  /** Visual floors from top (R+N) down to RDC (0) for architectural elevation preview */
  reversedFloors(b: BuildingPlanConfig): FloorPlanConfig[] {
    return [...(b?.floors || [])].sort((a, z) => z.level - a.level);
  }

  /** Generate up to 14 mini visual unit cells per floor for the live building preview */
  floorVisualCells(fl: FloorPlanConfig): { type: 'C' | 'S' | 'D'; label: string }[] {
    const cells: { type: 'C' | 'S' | 'D'; label: string }[] = [];
    const maxCells = 14;
    for (let i = 1; i <= (fl.studios || 0) && cells.length < maxCells; i++) {
      cells.push({ type: 'S', label: `S${i}` });
    }
    for (let i = 1; i <= (fl.chambres || 0) && cells.length < maxCells; i++) {
      cells.push({ type: 'C', label: `C${i}` });
    }
    for (let i = 1; i <= (fl.doubles || 0) && cells.length < maxCells; i++) {
      cells.push({ type: 'D', label: `D${i}` });
    }
    return cells;
  }

  floorTotalUnits(fl: FloorPlanConfig): number {
    return (fl.chambres || 0) + (fl.studios || 0) + (fl.doubles || 0);
  }

  floorOverflowCount(fl: FloorPlanConfig): number {
    return Math.max(0, this.floorTotalUnits(fl) - 14);
  }

  get archTotals(): { buildings: number; maxFloors: number; chambres: number; studios: number; doubles: number; totalUnits: number } {
    const blds = this.buildings();
    let maxF = 1;
    let ch = 0, st = 0, db = 0;
    for (const b of blds) {
      if (b.floors.length > maxF) maxF = b.floors.length;
      for (const f of b.floors) {
        ch += Number(f.chambres) || 0;
        st += Number(f.studios) || 0;
        db += Number(f.doubles) || 0;
      }
    }
    return {
      buildings: blds.length,
      maxFloors: maxF,
      chambres: ch,
      studios: st,
      doubles: db,
      totalUnits: ch + st + db
    };
  }

  syncRoomsFromBuildings(): void {
    const t = this.archTotals;
    const current = [...this.rooms()];
    const updated: EditableRoomDraft[] = [];

    const upsertKind = (
      kind: 'chambre' | 'studio' | 'double',
      count: number,
      defaults: { name: string; price: number; occ: 'single' | 'double'; size: '1' | '2'; area: number; kitchen: boolean; desc: string }
    ) => {
      const existing = current.find(r => r.linkedKind === kind);
      if (count > 0) {
        if (existing) {
          const diff = count - existing.total_rooms;
          existing.total_rooms = count;
          existing.available_rooms = Math.max(0, Math.min(count, existing.available_rooms + diff));
          updated.push(existing);
        } else {
          updated.push(createBlankRoomDraft({
            linkedKind: kind,
            name: defaults.name,
            price: defaults.price,
            occupancy: defaults.occ,
            room_size: defaults.size,
            total_rooms: count,
            surface_area: defaults.area,
            internal_kitchen: defaults.kitchen,
            description: defaults.desc,
            expanded: updated.length === 0
          }));
        }
      } else if (existing?.id) {
        // Keep DB room if already persisted unless explicitly deleted by admin
        updated.push(existing);
      }
    };

    upsertKind('chambre', t.chambres, {
      name: 'Chambre Moderne Individuelle',
      price: 35000,
      occ: 'single',
      size: '2',
      area: 14,
      kitchen: false,
      desc: 'Chambre individuelle avec douche interne et coin étude.'
    });

    upsertKind('studio', t.studios, {
      name: 'Studio Moderne',
      price: 55000,
      occ: 'single',
      size: '1',
      area: 22,
      kitchen: true,
      desc: 'Studio spacieux avec coin cuisine interne et salle d’eau privative.'
    });

    upsertKind('double', t.doubles, {
      name: 'Chambre Double / Binôme',
      price: 45000,
      occ: 'double',
      size: '1',
      area: 20,
      kitchen: false,
      desc: 'Grande chambre prévue pour deux étudiants.'
    });

    // Preserve any custom categories added manually
    for (const customRm of current.filter(r => r.linkedKind === 'custom')) {
      updated.push(customRm);
    }

    this.rooms.set(updated);
  }

  addCustomRoomCategory(): void {
    this.rooms.update(list => [
      ...list.map(r => ({ ...r, expanded: false })),
      createBlankRoomDraft({ linkedKind: 'custom', name: 'Catégorie Spéciale', price: 65000, total_rooms: 2, expanded: true })
    ]);
  }

  toggleRoomExpand(uid: string): void {
    this.rooms.update(list => list.map(r => r.uid === uid ? { ...r, expanded: !r.expanded } : r));
  }

  removeRoom(idx: number): void {
    const list = [...this.rooms()];
    const rm = list[idx];
    if (rm?.id) this.deletedRoomIds.push(rm.id);
    list.splice(idx, 1);
    this.rooms.set(list);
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

  // ── Computed Summary Getters ──────────────────────────────────────────────
  get walkingMinutes(): number {
    return Math.max(1, Math.round((this.distance || 0) / 80));
  }

  get minRoomPrice(): number {
    const prices = this.rooms().map(r => Number(r.price) || 0).filter(p => p > 0);
    return prices.length ? Math.min(...prices) : 0;
  }

  get totalConfiguredRooms(): number {
    return this.rooms().reduce((s, r) => s + (Number(r.total_rooms) || 0), 0);
  }

  get checkedPerksCount(): number {
    const flags = [
      this.borehole_forage, this.generator_available, this.wifi, this.water_bills,
      this.electricity_bills, this.fence, this.security_guard, this.caretaker,
      this.cctv, this.parking, this.cleaning_service, this.restaurant_on_site,
      this.tv, this.fridge, this.Terrain_de_sport,
      this.extraPerks.water_tank, this.extraPerks.solar_backup, this.extraPerks.night_lighting,
      this.extraPerks.study_room, this.extraPerks.laundry_area, this.extraPerks.shared_kitchen
    ];
    return flags.filter(Boolean).length;
  }

  get waterEnergyCount(): number {
    return [
      this.borehole_forage, this.extraPerks.water_tank, this.generator_available,
      this.extraPerks.solar_backup, this.wifi, this.water_bills, this.electricity_bills
    ].filter(Boolean).length;
  }

  get securityCount(): number {
    return [
      this.fence, this.security_guard, this.caretaker, this.cctv,
      this.extraPerks.night_lighting, this.parking, this.cleaning_service
    ].filter(Boolean).length;
  }

  get studentLifeCount(): number {
    return [
      this.extraPerks.study_room, this.extraPerks.laundry_area, this.restaurant_on_site,
      this.extraPerks.shared_kitchen, this.Terrain_de_sport, this.tv
    ].filter(Boolean).length;
  }

  get isIdentityComplete(): boolean {
    return this.name.trim().length > 0 && this.location.trim().length > 0;
  }

  get isArchitectureComplete(): boolean {
    return this.archTotals.totalUnits > 0 && this.minRoomPrice > 0;
  }

  get isMediaComplete(): boolean {
    return this.existingImages.length + this.selectedFiles.length > 0;
  }

  get primaryActionLabel(): string {
    if (this.isSaving()) return 'Enregistrement...';
    if (this.isEditMode()) return 'Enregistrer les modifications';
    if (this.status === 'draft') return 'Enregistrer le brouillon';
    if (this.status === 'archived') return 'Enregistrer (archivée)';
    return 'Publier la cité';
  }

  selectEssentialAmenities(): void {
    this.borehole_forage = true;
    this.fence = true;
    this.caretaker = true;
    this.extraPerks.water_tank = true;
    this.extraPerks.night_lighting = true;
    this.extraPerks.laundry_area = true;
    this.showNotice('success', 'Équipements essentiels cochés.');
  }

  // ── Quick Owner Creation ──────────────────────────────────────────────────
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
        this.owners.update(list => list.some(u => u.id === created.id) ? list : [created, ...list]);
        this.ownerId = created.id;
        this.showQuickOwner.set(false);
        this.quickOwnerName = '';
        this.quickOwnerPhone = '';
        this.quickOwnerEmail = '';
        if (created.temporary_password) {
          this.newOwnerPassword.set({ email: created.email, password: created.temporary_password });
        }
        this.showNotice('success', `Bailleur « ${created.name} » créé et sélectionné.`);
      },
      error: err => {
        this.isCreatingOwner.set(false);
        this.showNotice('error', err?.error?.error || 'Impossible de créer ce bailleur.');
      }
    });
  }

  // ── Rental Conditions: Tranches & Custom Rules ────────────────────────────
  addPaymentTranche(): void {
    if (!this.conditions.payment_tranches) this.conditions.payment_tranches = [];
    const idx = this.conditions.payment_tranches.length + 1;
    this.conditions.payment_tranches.push({ label: `Tranche ${idx}`, months: 3 });
  }

  removePaymentTranche(i: number): void {
    this.conditions.payment_tranches?.splice(i, 1);
  }

  applyTranchePreset(preset: '6_3' | '4_3_3' | '6_6'): void {
    this.conditions.payment_cycle = 'tranches';
    if (preset === '6_3') {
      this.conditions.payment_tranches = [
        { label: '1re tranche (entrée)', months: 6 },
        { label: '2e tranche', months: 3 }
      ];
    } else if (preset === '4_3_3') {
      this.conditions.payment_tranches = [
        { label: '1re tranche', months: 4 },
        { label: '2e tranche', months: 3 },
        { label: '3e tranche', months: 3 }
      ];
    } else {
      this.conditions.payment_tranches = [
        { label: '1er semestre', months: 6 },
        { label: '2e semestre', months: 6 }
      ];
    }
  }

  get totalTranchesMonths(): number {
    return (this.conditions.payment_tranches || []).reduce((s, t) => s + (Number(t.months) || 0), 0);
  }

  addCustomRule(): void {
    if (!this.conditions.custom_rules) this.conditions.custom_rules = [];
    this.conditions.custom_rules.push({ label: '', value: '' });
  }

  removeCustomRule(i: number): void {
    this.conditions.custom_rules?.splice(i, 1);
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
        this.globalCharacteristics.update(list => list.some(x => x.id === c.id) ? list : [...list, c]);
        if (!this.selectedCharacteristics().includes(c.id)) this.toggleCharacteristic(c.id);
        this.newCharName = '';
      }
    });
  }

  addSupplement(): void {
    this.supplements.update(list => [...list, { name: '', price: 0, is_paid_service: false }]);
  }

  removeSupplement(i: number): void {
    this.supplements.update(list => list.filter((_, idx) => idx !== i));
  }

  // ── Estate Photos & Map ───────────────────────────────────────────────────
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

  private initMap(): void {
    const el = document.getElementById('dedicated-map-picker');
    if (!el || this.map) return;

    this.map = L.map(el, SMOOTH_MAP_OPTIONS).setView([this.lat, this.lng], 15);
    attachMapTypeControl(this.map);

    const icon = L.icon({
      iconUrl: 'assets/leaflet/marker-icon.png',
      iconRetinaUrl: 'assets/leaflet/marker-icon-2x.png',
      shadowUrl: 'assets/leaflet/marker-shadow.png',
      iconSize: [25, 41], iconAnchor: [12, 41]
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
      this.map?.panTo(e.latlng, { animate: true, duration: 0.35 });
    });
  }

  syncMapMarker(): void {
    if (this.map && this.marker && !isNaN(this.lat) && !isNaN(this.lng)) {
      this.marker.setLatLng([this.lat, this.lng]);
      this.map.flyTo([this.lat, this.lng], 16, { duration: 0.55, easeLinearity: 0.25 });
    }
  }

  centerOnCampus(): void {
    this.lat = 3.884041;
    this.lng = 11.390736;
    this.syncMapMarker();
  }

  useMyGeolocation(): void {
    if (!navigator.geolocation) {
      this.showNotice('error', 'Géolocalisation indisponible sur cet appareil.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        this.lat = Number(pos.coords.latitude.toFixed(6));
        this.lng = Number(pos.coords.longitude.toFixed(6));
        this.syncMapMarker();
        this.showNotice('success', 'Coordonnées GPS mises à jour.');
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
            this.showNotice('error', 'Lieu introuvable.');
          }
        },
        error: () => { this.isGeocoding = false; }
      });
  }

  // ── Full Unified Save ─────────────────────────────────────────────────────
  availableRoomEquipmentNames(): string[] {
    const set = new Set<string>(this.roomEquipmentPresets);
    for (const eq of this.globalEquipment()) {
      if (eq.part_name) set.add(eq.part_name);
    }
    return Array.from(set);
  }

  hasRoomEquipment(rm: EditableRoomDraft, name: string): boolean {
    const low = name.trim().toLowerCase();
    return (rm.equipments || []).some(e => e.name.trim().toLowerCase() === low);
  }

  toggleRoomEquipmentPreset(rm: EditableRoomDraft, name: string): void {
    if (!rm.equipments) rm.equipments = [];
    if (!rm.removedEquipmentIds) rm.removedEquipmentIds = [];
    const low = name.trim().toLowerCase();
    const idx = rm.equipments.findIndex(e => e.name.trim().toLowerCase() === low);
    if (idx >= 0) {
      const removed = rm.equipments.splice(idx, 1)[0];
      if (removed.id) rm.removedEquipmentIds.push(removed.id);
    } else {
      const match = this.globalEquipment().find(g => g.part_name.trim().toLowerCase() === low);
      rm.equipments.push({ equipmentId: match?.id, name: name.trim(), quantity: 1, condition: 'GOOD' });
    }
  }

  addCustomRoomEquipment(rm: EditableRoomDraft): void {
    const val = (rm.newEquipmentName || '').trim();
    if (!val) return;
    if (!rm.equipments) rm.equipments = [];
    if (!this.hasRoomEquipment(rm, val)) {
      const match = this.globalEquipment().find(g => g.part_name.trim().toLowerCase() === val.toLowerCase());
      rm.equipments.push({ equipmentId: match?.id, name: val, quantity: 1, condition: 'GOOD' });
    }
    rm.newEquipmentName = '';
  }

  removeRoomEquipment(rm: EditableRoomDraft, idx: number): void {
    if (!rm.equipments) return;
    if (!rm.removedEquipmentIds) rm.removedEquipmentIds = [];
    const [removed] = rm.equipments.splice(idx, 1);
    if (removed?.id) rm.removedEquipmentIds.push(removed.id);
  }

  addCustomEstateEquipment(): void {
    const val = this.newEstateEquipName.trim();
    if (!val) return;
    if (!this.extraPerks.custom_equipments) this.extraPerks.custom_equipments = [];
    if (!this.extraPerks.custom_equipments.some(x => x.toLowerCase() === val.toLowerCase())) {
      this.extraPerks.custom_equipments.push(val);
    }
    this.newEstateEquipName = '';
  }

  removeCustomEstateEquipment(idx: number): void {
    this.extraPerks.custom_equipments?.splice(idx, 1);
  }

  saveAll(): void {
    if (!this.name.trim() || !this.location.trim()) {
      this.showValidation.set(true);
      this.activeTab.set('identity');
      this.showNotice('error', 'Indiquez au minimum le nom de la cité et son quartier.');
      return;
    }

    const validRooms = this.rooms().filter(r => r.name.trim().length > 0 && r.total_rooms > 0);
    const totals = this.archTotals;

    this.isSaving.set(true);

    const estatePayload: any = {
      name: this.name.trim(),
      location: this.location.trim(),
      distance: Number(this.distance) || 0,
      etages: totals.maxFloors,
      max_capacity: Math.max(totals.totalUnits, this.totalConfiguredRooms) || null,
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
      custom_characteristics: {
        buildings: this.buildings(),
        architecture_summary: totals,
        conditions: this.conditions,
        extra_perks: this.extraPerks,
        tour_3d: this.tour3dConfig
      },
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

        for (const imgId of this.removedImageIds) {
          tasks.push(this.estateService.deleteEstateImage(eid, imgId).pipe(catchError(() => of(null))));
        }
        if (this.selectedFiles.length > 0) {
          tasks.push(this.estateService.uploadEstateImages(eid, this.selectedFiles).pipe(catchError(() => of(null))));
        }
        for (const delRid of this.deletedRoomIds) {
          tasks.push(this.estateService.deleteRoomCategory(delRid).pipe(catchError(() => of(null))));
        }
        for (const b of this.buildings()) {
          for (const f of b.floors) {
            for (const u of (f.units || [])) {
              if (u.roomId) {
                tasks.push(
                  this.estateService.updateRoom(u.roomId, {
                    room_number: (u.name || '').trim() || undefined,
                    status: u.status
                  }).pipe(catchError(() => of(null)))
                );
              }
            }
          }
        }
        for (const rm of validRooms) {
          const comfortTags: string[] = [];
          if (rm.internal_shower) comfortTags.push('Douche interne');
          if (rm.internal_kitchen) comfortTags.push('Coin cuisine');
          if (rm.balcony) comfortTags.push('Balcon');
          const baseDesc = rm.description.trim();
          const finalDesc = comfortTags.length && !baseDesc.includes(comfortTags[0])
            ? `${comfortTags.join(' · ')}${baseDesc ? ' · ' + baseDesc : ''}`
            : baseDesc;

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
            description: finalDesc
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
                for (const delEqId of (rm.removedEquipmentIds || [])) {
                  subTasks.push(this.estateService.deleteRoomEquipment(delEqId).pipe(catchError(() => of(null))));
                }
                for (const eq of (rm.equipments || [])) {
                  if (eq.id) {
                    subTasks.push(
                      this.estateService.updateRoomEquipment(eq.id, {
                        quantity: Math.max(1, Number(eq.quantity) || 1),
                        condition: eq.condition
                      }).pipe(catchError(() => of(null)))
                    );
                  } else {
                    subTasks.push(
                      this.estateService.addRoomEquipment({
                        room_category: savedRm.id,
                        equipment: eq.equipmentId,
                        custom_name: eq.equipmentId ? undefined : eq.name,
                        quantity: Math.max(1, Number(eq.quantity) || 1),
                        condition: eq.condition
                      }).pipe(catchError(() => of(null)))
                    );
                  }
                }
                return subTasks.length ? forkJoin(subTasks) : of(savedRm);
              }),
              catchError(() => of(null))
            )
          );
        }

        const pendingTourSides = (Object.keys(this.tourViewFiles) as ('front' | 'back' | 'left' | 'right' | 'interior' | 'panorama')[]).filter(
          k => !!this.tourViewFiles[k]
        );
        const pendingSceneIds = Object.keys(this.tourSceneFiles).filter(id => !!this.tourSceneFiles[id]);
        const pendingFaceEntries: { sceneId: string; face: CubeFaceKey; file: File }[] = [];
        for (const sid of Object.keys(this.tourSceneFaceFiles)) {
          const mapFaces = this.tourSceneFaceFiles[sid] || {};
          for (const fk of Object.keys(mapFaces) as CubeFaceKey[]) {
            const f = mapFaces[fk];
            if (f) pendingFaceEntries.push({ sceneId: sid, face: fk, file: f });
          }
        }

        if (pendingTourSides.length > 0 || pendingSceneIds.length > 0 || pendingFaceEntries.length > 0) {
          const viewUploads$ = pendingTourSides.map(side =>
            this.estateService.uploadEstateImages(eid, [this.tourViewFiles[side]!]).pipe(
              map(res => ({ kind: 'view' as const, key: side, face: 'front' as CubeFaceKey, url: res?.[0]?.image || '' })),
              catchError(() => of({ kind: 'view' as const, key: side, face: 'front' as CubeFaceKey, url: '' }))
            )
          );
          const sceneUploads$ = pendingSceneIds.map(sceneId =>
            this.estateService.uploadEstateImages(eid, [this.tourSceneFiles[sceneId]]).pipe(
              map(res => ({ kind: 'scene' as const, key: sceneId, face: 'front' as CubeFaceKey, url: res?.[0]?.image || '' })),
              catchError(() => of({ kind: 'scene' as const, key: sceneId, face: 'front' as CubeFaceKey, url: '' }))
            )
          );
          const faceUploads$ = pendingFaceEntries.map(entry =>
            this.estateService.uploadEstateImages(eid, [entry.file]).pipe(
              map(res => ({ kind: 'face' as const, key: entry.sceneId, face: entry.face, url: res?.[0]?.image || '' })),
              catchError(() => of({ kind: 'face' as const, key: entry.sceneId, face: entry.face, url: '' }))
            )
          );

          const uploadTour$ = forkJoin([...viewUploads$, ...sceneUploads$, ...faceUploads$]).pipe(
            switchMap(results => {
              for (const r of results) {
                if (!r.url) continue;
                if (r.kind === 'view') {
                  this.tour3dConfig.views[r.key] = r.url;
                } else if (r.kind === 'scene') {
                  const sc = this.tour3dConfig.scenes.find(s => s.id === r.key);
                  if (sc) sc.image = r.url;
                } else {
                  const sc = this.tour3dConfig.scenes.find(s => s.id === r.key);
                  if (sc) {
                    if (!sc.faces) sc.faces = {};
                    sc.faces[r.face] = r.url;
                  }
                }
              }
              return this.estateService.updateEstate(eid, {
                custom_characteristics: {
                  ...estatePayload.custom_characteristics,
                  tour_3d: this.tour3dConfig
                }
              }).pipe(catchError(() => of(null)));
            })
          );
          tasks.push(uploadTour$);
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
        const detail = err?.error?.detail || err?.error?.non_field_errors?.[0] || 'Erreur lors de l’enregistrement.';
        this.showNotice('error', detail);
      }
    });
  }

  goBack(): void {
    this.router.navigate([this.isAdminMode() ? '/app-admin/logements' : '/dashboard']);
  }

  private showNotice(type: 'success' | 'error', text: string): void {
    this.feedback.set({ type, text });
    setTimeout(() => {
      if (this.feedback()?.text === text) this.feedback.set(null);
    }, 5000);
  }
}
