import { Component, Input, Output, EventEmitter, OnChanges, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule, X, RotateCw, ZoomIn, ZoomOut, Box, Eye, Bed, CheckCircle } from 'lucide-angular';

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
  @Output() close = new EventEmitter<void>();
  @Output() reserveSlot = new EventEmitter<any>();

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

  // 3D Isometric Building state
  activeBuildingIdx = 0;
  rotX = 52;
  rotZ = -28;
  selectedSlot: any = null;

  ngOnChanges(): void {
    if (this.isOpen) {
      this.mode = this.initialMode;
      if (this.mode === '360' && !this.photos.length && this.buildingDispositions.length) {
        this.mode = '3d';
      } else if (this.mode === '3d' && !this.buildingDispositions.length && this.photos.length) {
        this.mode = '360';
      }
      if (this.mode === '360') this.startAutoRotate();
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
