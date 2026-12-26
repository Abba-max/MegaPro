import { RoomImage } from '../../services/estate.service';

export type BuilderTab = 'identity' | 'architecture' | 'amenities' | 'media_gps';

export interface QuickPresetLocation {
  label: string;
  location: string;
  distance: number;
  lat: number;
  lng: number;
}

export const EYANG_LOCATION_PRESETS: QuickPresetLocation[] = [
  { label: 'Entrée Campus IUSJC', location: 'Eyang — Entrée Campus IUSJC', distance: 150, lat: 3.8851, lng: 11.3911 },
  { label: 'Eyang Centre',        location: 'Eyang Centre',                distance: 350, lat: 3.8840, lng: 11.3907 },
  { label: 'Carrefour Eyang',     location: 'Carrefour Eyang',             distance: 500, lat: 3.8828, lng: 11.3895 },
  { label: 'Axe Autoroute',       location: 'Eyang — Axe Autoroute',       distance: 800, lat: 3.8812, lng: 11.3879 },
  { label: 'Lobo',                location: 'Lobo',                        distance: 1500, lat: 3.8910, lng: 11.3950 },
  { label: 'Nkolbisson',          location: 'Yaoundé — Nkolbisson',        distance: 3500, lat: 3.8712, lng: 11.4538 }
];

export interface FloorUnitSupplement {
  name: string;
  price: number;
  is_paid_service: boolean;
}

export interface FloorUnitConfig {
  uid: string;
  roomId?: number;
  kind: 'chambre' | 'studio' | 'double';
  name: string;
  price: number | null;
  status: 'AVAILABLE' | 'PENDING' | 'OCCUPIED' | 'MAINTENANCE';
  description: string;
  characteristics: string[];
  supplements: FloorUnitSupplement[];
  wifi: boolean;
  tv: boolean;
  fridge: boolean;
  balcony: boolean;
  internal_kitchen: boolean;
  internal_shower: boolean;
}

export interface FloorPlanConfig {
  level: number;        // 0 = RDC, 1 = 1er étage, 2 = 2e étage...
  label: string;        // 'Rez-de-chaussée (RDC)', '1er étage (R+1)', ...
  shortLabel: string;   // 'RDC', 'R+1', 'R+2'...
  chambres: number;     // Chambres individuelles
  studios: number;      // Studios modernes
  doubles: number;      // Chambres doubles / binômes
  note: string;         // Optionnel (ex: balcon commun, calme...)
  units?: FloorUnitConfig[];
}

export function createDefaultUnit(
  kind: 'chambre' | 'studio' | 'double',
  shortLabel: string,
  indexOnFloor: number
): FloorUnitConfig {
  const prefix = kind === 'studio' ? 'Studio' : kind === 'double' ? 'Double' : 'Ch.';
  return {
    uid: `u-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    name: `${prefix} ${shortLabel}-${indexOnFloor}`,
    price: null,
    status: 'AVAILABLE',
    description: '',
    characteristics: [],
    supplements: [],
    wifi: false,
    tv: false,
    fridge: false,
    balcony: false,
    internal_kitchen: kind === 'studio',
    internal_shower: true
  };
}

export function syncFloorUnits(fl: FloorPlanConfig): FloorUnitConfig[] {
  const existing = fl.units || [];
  const next: FloorUnitConfig[] = [];

  const syncKind = (kind: 'chambre' | 'studio' | 'double', targetCount: number) => {
    const pool = existing.filter(u => u.kind === kind);
    for (let i = 0; i < targetCount; i++) {
      if (pool[i]) {
        next.push(pool[i]);
      } else {
        next.push(createDefaultUnit(kind, fl.shortLabel || 'RDC', i + 1));
      }
    }
  };

  syncKind('chambre', Math.max(0, Number(fl.chambres) || 0));
  syncKind('studio', Math.max(0, Number(fl.studios) || 0));
  syncKind('double', Math.max(0, Number(fl.doubles) || 0));

  fl.units = next;
  return next;
}

export interface BuildingPlanConfig {
  uid: string;
  name: string;         // Ex: 'Bâtiment A'
  floors: FloorPlanConfig[];
}

export interface PaymentTrancheConfig {
  label: string;
  months: number;
}

export interface CustomConditionRule {
  label: string;
  value: string;
}

export interface RentalConditionsConfig {
  landmark: string;         // Point de repère précis
  road_access: string;      // 'bitume' | 'piste_praticable' | 'moto_pieton'
  payment_cycle: string;    // 'mensuel' | 'trimestriel' | 'semestriel' | 'annuel_10' | 'annuel_12' | 'tranches' | 'custom'
  payment_custom_label?: string;
  payment_tranches?: PaymentTrancheConfig[];
  deposit_policy: string;   // 'aucune' | '1_mois' | '2_mois' | 'fixe' | 'custom'
  deposit_custom_label?: string;
  deposit_amount: number | null;
  min_lease_months: number;
  electricity_meter: string;// 'cashpower_indiv' | 'sous_compteur' | 'inclus' | 'partage' | 'custom'
  electricity_custom_label?: string;
  water_supply: string;     // 'forage_24h' | 'camwater_forage' | 'camwater' | 'puits' | 'custom'
  water_custom_label?: string;
  gate_curfew: string;      // 'libre_24h' | '22h' | '23h' | 'cle_resident' | 'custom'
  curfew_custom_label?: string;
  visitors_rule: string;    // 'autorises_jour' | 'libre' | 'reglemente'
  custom_rules?: CustomConditionRule[];
}

export interface ExtraPerksConfig {
  water_tank: boolean;      // Château d'eau / cuve de réserve
  solar_backup: boolean;    // Éclairage solaire de secours
  night_lighting: boolean;  // Éclairage extérieur nocturne
  study_room: boolean;      // Salle d'étude calme
  laundry_area: boolean;    // Buanderie / lavoir aménagé
  shared_kitchen: boolean;  // Cuisine commune
  custom_equipments?: string[]; // Équipements personnalisés de la cité
}

export function floorLabel(level: number): { label: string; shortLabel: string } {
  if (level <= 0) return { label: 'Rez-de-chaussée (RDC)', shortLabel: 'RDC' };
  if (level === 1) return { label: '1er étage (R+1)', shortLabel: 'R+1' };
  return { label: `${level}e étage (R+${level})`, shortLabel: `R+${level}` };
}

export function createDefaultBuilding(index = 0): BuildingPlanConfig {
  const letter = String.fromCharCode(65 + (index % 26));
  return {
    uid: `bld-${Date.now()}-${index}`,
    name: index === 0 ? 'Bâtiment A' : `Bâtiment ${letter}`,
    floors: [
      { level: 0, label: 'Rez-de-chaussée (RDC)', shortLabel: 'RDC', chambres: 6, studios: 2, doubles: 0, note: '' },
      { level: 1, label: '1er étage (R+1)', shortLabel: 'R+1', chambres: 6, studios: 2, doubles: 0, note: '' }
    ]
  };
}

export interface RoomEquipmentDraft {
  id?: number;
  equipmentId?: number;
  name: string;
  quantity: number;
  condition: 'NEW' | 'GOOD' | 'BAD';
}

export interface EditableRoomDraft {
  uid: string;
  id?: number;
  linkedKind?: 'chambre' | 'studio' | 'double' | 'custom';
  name: string;
  price: number;
  occupancy: 'single' | 'double' | 'shared';
  room_size: '1' | '2' | '3';
  total_rooms: number;
  available_rooms: number;
  initial_available_rooms?: number;
  surface_area: number | null;
  wifi: boolean;
  tv: boolean;
  fridge: boolean;
  internal_shower: boolean;
  internal_kitchen: boolean;
  balcony: boolean;
  description: string;
  equipments?: RoomEquipmentDraft[];
  removedEquipmentIds?: number[];
  newEquipmentName?: string;
  existingImages: RoomImage[];
  removedImageIds: number[];
  newFiles: File[];
  previewUrls: string[];
  expanded: boolean;
}

export function createBlankRoomDraft(opts?: {
  linkedKind?: 'chambre' | 'studio' | 'double' | 'custom';
  name?: string;
  price?: number;
  occupancy?: 'single' | 'double' | 'shared';
  room_size?: '1' | '2' | '3';
  total_rooms?: number;
  surface_area?: number | null;
  internal_kitchen?: boolean;
  description?: string;
  expanded?: boolean;
}): EditableRoomDraft {
  const tot = Math.max(1, opts?.total_rooms ?? 4);
  return {
    uid: `rm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    linkedKind: opts?.linkedKind ?? 'custom',
    name: opts?.name ?? '',
    price: opts?.price ?? 35000,
    occupancy: opts?.occupancy ?? 'single',
    room_size: opts?.room_size ?? '2',
    total_rooms: tot,
    available_rooms: tot,
    surface_area: opts?.surface_area ?? null,
    wifi: false,
    tv: false,
    fridge: false,
    internal_shower: true,
    internal_kitchen: opts?.internal_kitchen ?? false,
    balcony: false,
    description: opts?.description ?? '',
    equipments: [],
    removedEquipmentIds: [],
    newEquipmentName: '',
    existingImages: [],
    removedImageIds: [],
    newFiles: [],
    previewUrls: [],
    expanded: opts?.expanded ?? false
  };
}
