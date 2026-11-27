import { RoomImage } from '../../services/estate.service';

export type BuilderTab = 'general' | 'rooms' | 'amenities' | 'gps' | 'photos';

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
  { label: 'Axe Autoroute Eyang', location: 'Eyang — Axe Autoroute',       distance: 800, lat: 3.8812, lng: 11.3879 },
  { label: 'Lobo',                location: 'Lobo',                        distance: 1500, lat: 3.8910, lng: 11.3950 },
  { label: 'Nkolbisson',          location: 'Yaoundé — Nkolbisson',        distance: 3500, lat: 3.8712, lng: 11.4538 }
];

export interface EditableRoomDraft {
  uid: string;
  id?: number; // Present if already saved in DB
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
  description: string;
  existingImages: RoomImage[];
  removedImageIds: number[];
  newFiles: File[];
  previewUrls: string[];
  expanded: boolean;
}

export interface RoomTemplatePreset {
  btnLabel: string;
  name: string;
  price: number;
  occupancy: 'single' | 'double' | 'shared';
  room_size: '1' | '2' | '3';
  total_rooms: number;
  surface_area: number;
  description: string;
}

export const ROOM_TEMPLATES: RoomTemplatePreset[] = [
  {
    btnLabel: '+ Chambre Moderne Simple',
    name: 'Chambre Moderne Individuelle',
    price: 35000,
    occupancy: 'single',
    room_size: '2',
    total_rooms: 10,
    surface_area: 14,
    description: 'Chambre individuelle propre avec douche interne et coin étude.'
  },
  {
    btnLabel: '+ Studio Haut Standing',
    name: 'Studio Moderne avec Cuisine',
    price: 55000,
    occupancy: 'single',
    room_size: '1',
    total_rooms: 6,
    surface_area: 22,
    description: 'Studio spacieux avec coin cuisine interne, salle d’eau privative et balcon.'
  },
  {
    btnLabel: '+ Chambre Double / Binôme',
    name: 'Chambre Double Étudiants',
    price: 45000,
    occupancy: 'double',
    room_size: '1',
    total_rooms: 4,
    surface_area: 20,
    description: 'Grande chambre adaptée pour deux étudiants en colocation.'
  }
];

export function createBlankRoomDraft(preset?: Partial<RoomTemplatePreset>): EditableRoomDraft {
  const tot = preset?.total_rooms ?? 5;
  return {
    uid: `rm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: preset?.name ?? '',
    price: preset?.price ?? 35000,
    occupancy: preset?.occupancy ?? 'single',
    room_size: preset?.room_size ?? '2',
    total_rooms: tot,
    available_rooms: tot,
    surface_area: preset?.surface_area ?? null,
    wifi: false,
    tv: false,
    fridge: false,
    description: preset?.description ?? '',
    existingImages: [],
    removedImageIds: [],
    newFiles: [],
    previewUrls: [],
    expanded: true
  };
}
