import { Component, Input, Output, EventEmitter, OnChanges, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { LucideAngularModule, X, RotateCw, ZoomIn, ZoomOut, Box, Eye, Bed, CheckCircle } from 'lucide-angular';

export interface Tour3dViewsInput {
  front?: string;
  back?: string;
  left?: string;
  right?: string;
  interior?: string;
  panorama?: string;
}

@Component({
  selector: 'app-virtual-tour-3d',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './virtual-tour-3d.component.html',
  styleUrls: ['./virtual-tour-3d.component.css']
})
export class VirtualTour3dComponent implements OnChanges, OnDestroy {
  @Input() isOpen = false;
  @Input() initialMode: '360' | '3d' = '360';
  @Input() estateName = '';
  @Input() photos: string[] = [];
  @Input() buildingDispositions: any[] = [];
  @Input() tourViews: Tour3dViewsInput = {};
  @Input() externalTourUrl = '';
  @Output() close = new EventEmitter<void>();
  @Output() reserveSlot = new EventEmitter<any>();

  private sanitizer = inject(DomSanitizer);

  readonly XIcon = X;
  readonly RotateIcon = RotateCw;
  readonly ZoomInIcon = ZoomIn;
  readonly ZoomOutIcon = ZoomOut;
  readonly BoxIcon = Box;
  readonly EyeIcon = Eye;
  readonly BedIcon = Bed;
  readonly CheckIcon = CheckCircle;

  mode: '360' | '3d' = '360';
  activePhotoIdx = 0;

  // 360 Panorama state
  panX = 50;
  panY = 50;
  zoom = 1.25;
  autoRotate = true;
  private isDragging = false;
  private lastX = 0;
  private lastY = 0;
  private timer: any = null;

  // 3D Isometric Building & Directional Cube state
  activeBuildingIdx = 0;
  sub3dView: 'cube' | 'floors' = 'cube';
  cubeRotX = -10;
  cubeRotY = -28;
  rotX = 52;
  rotZ = -28;
  selectedSlot: any = null;

  get hasDirectionalViews(): boolean {
    const v = this.tourViews || {};
    return !!(v.front || v.back || v.left || v.right);
  }

  get safeExternalUrl(): SafeResourceUrl | null {
    const raw = (this.externalTourUrl || '').trim();
    if (!raw || (!raw.startsWith('https://') && !raw.startsWith('http://'))) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(raw);
  }

  setCubeAngle(rx: number, ry: number): void {
    this.cubeRotX = rx;
    this.cubeRotY = ry;
  }

  ngOnChanges(): void {
    if (this.isOpen) {
      this.mode = this.initialMode;
      if (this.mode === '360' && !this.photos.length && !this.safeExternalUrl && (this.hasDirectionalViews || this.buildingDispositions.length)) {
        this.mode = '3d';
      } else if (this.mode === '3d' && !this.hasDirectionalViews && !this.buildingDispositions.length && (this.photos.length || this.safeExternalUrl)) {
        this.mode = '360';
      }
      this.sub3dView = this.hasDirectionalViews ? 'cube' : 'floors';
      if (this.mode === '360' && this.photos.length) this.startAutoRotate();
      else this.stopAutoRotate();
    } else {
      this.stopAutoRotate();
    }
  }

  ngOnDestroy(): void {
    this.stopAutoRotate();
  }

  setMode(m: '360' | '3d'): void {
    this.mode = m;
    if (m === '360' && this.autoRotate) this.startAutoRotate();
    else this.stopAutoRotate();
  }

  toggleAutoRotate(): void {
    this.autoRotate = !this.autoRotate;
    if (this.autoRotate && this.mode === '360') this.startAutoRotate();
    else this.stopAutoRotate();
  }

  private startAutoRotate(): void {
    this.stopAutoRotate();
    this.timer = setInterval(() => {
      if (this.isOpen && this.mode === '360' && this.autoRotate && !this.isDragging) {
        this.panX = (this.panX + 0.18) % 100;
      }
    }, 30);
  }

  private stopAutoRotate(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  onPointerDown(e: PointerEvent): void {
    this.isDragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  }

  onPointerMove(e: PointerEvent): void {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    if (this.mode === '360') {
      this.panX = Math.max(0, Math.min(100, this.panX - dx * 0.18));
      this.panY = Math.max(0, Math.min(100, this.panY - dy * 0.18));
    } else if (this.sub3dView === 'cube' && this.hasDirectionalViews) {
      this.cubeRotY = this.cubeRotY + dx * 0.45;
      this.cubeRotX = Math.max(-45, Math.min(25, this.cubeRotX - dy * 0.3));
    } else {
      this.rotZ = Math.max(-75, Math.min(75, this.rotZ + dx * 0.35));
      this.rotX = Math.max(20, Math.min(75, this.rotX - dy * 0.25));
    }
  }

  onPointerUp(): void {
    this.isDragging = false;
  }

  zoomIn(): void {
    this.zoom = Math.min(2.4, +(this.zoom + 0.2).toFixed(2));
  }

  zoomOut(): void {
    this.zoom = Math.max(1.0, +(this.zoom - 0.2).toFixed(2));
  }

  get activeBuilding(): any {
    return this.buildingDispositions[this.activeBuildingIdx] || null;
  }

  get activeBuildingFloors(): any[] {
    const b = this.activeBuilding;
    if (!b?.floors) return [];
    return [...b.floors].reverse(); // Top floor on top in 3D stack
  }

  select3dSlot(slot: any): void {
    this.selectedSlot = slot;
  }

  getSlotEquipments(slot: any): string[] {
    const rc = slot?.category || {};
    const list: string[] = [];
    for (const eq of (rc.equipment || rc.equipments || [])) {
      const name = typeof eq === 'string' ? eq : (eq?.equipment_name || eq?.name || '');
      if (name && !list.includes(name)) list.push(name);
    }
    if (rc.wifi) list.push('WiFi');
    if (rc.tv) list.push('TV');
    if (rc.fridge) list.push('Frigo');
    return list;
  }
}
