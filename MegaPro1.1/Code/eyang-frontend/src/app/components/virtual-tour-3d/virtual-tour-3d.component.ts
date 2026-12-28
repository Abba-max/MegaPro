import {
  Component, Input, Output, EventEmitter, OnChanges, OnDestroy, SimpleChanges,
  ViewChild, ElementRef, AfterViewInit, HostListener
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import {
  LucideAngularModule, X, RotateCw, ZoomIn, ZoomOut, Box, Eye, Bed,
  CheckCircle, ChevronLeft, ChevronRight, ChevronUp, ChevronDown,
  ChevronsLeft, ChevronsRight, List, Navigation, Flag, Maximize2, Upload, MapPin, Pencil
} from 'lucide-angular';

export type CubeFaceKey = 'front' | 'back' | 'left' | 'right' | 'up' | 'down';

export interface Tour3dViewsInput {
  front?: string;
  back?: string;
  left?: string;
  right?: string;
  up?: string;
  down?: string;
  interior?: string;
  panorama?: string;
}

export interface TourHotspot {
  id: string;
  targetSceneId: string;
  label: string;
  yaw: number;   // -180 .. 180 deg
  pitch: number; // -80 .. 80 deg
}

export interface TourScene {
  id: string;
  name: string;
  category: 'hall' | 'corridor' | 'room' | 'bathroom' | 'exterior' | 'common' | 'other';
  isStart?: boolean;
  mode?: 'cubemap' | 'equirectangular';
  image: string;
  faces?: Partial<Record<CubeFaceKey, string>>;
  hotspots: TourHotspot[];
}

export interface ProjectedHotspot {
  hotspot: TourHotspot;
  xPercent: number;
  yPercent: number;
  visible: boolean;
}

@Component({
  selector: 'app-virtual-tour-3d',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './virtual-tour-3d.component.html',
  styleUrls: ['./virtual-tour-3d.component.css']
})
export class VirtualTour3dComponent implements OnChanges, OnDestroy, AfterViewInit {
  @Input() isOpen = false;
  @Input() initialMode: '360' | '3d' = '360';
  @Input() estateName = '';
  @Input() photos: string[] = [];
  @Input() scenes: TourScene[] = [];
  @Input() buildingDispositions: any[] = [];
  @Input() tourViews: Tour3dViewsInput = {};
  @Input() externalTourUrl = '';
  @Input() editable = false;
  @Output() close = new EventEmitter<void>();
  @Output() reserveSlot = new EventEmitter<any>();
  @Output() sceneFaceUpload = new EventEmitter<{ sceneId: string; face: CubeFaceKey; file: File }>();
  @Output() sceneImageUpload = new EventEmitter<{ sceneId: string; file: File }>();
  @Output() tourViewUpload = new EventEmitter<{ side: 'front' | 'back' | 'left' | 'right'; file: File }>();
  @Output() addHotspotAt = new EventEmitter<{ sceneId: string; targetSceneId: string; label: string; yaw: number; pitch: number }>();
  @Output() removeHotspot = new EventEmitter<{ sceneId: string; hotspotId: string }>();
  @Output() renameScene = new EventEmitter<{ sceneId: string; name: string }>();
  @Output() setStart = new EventEmitter<string>();

  @ViewChild('glCanvas') glCanvasRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('vtModal') vtModalRef?: ElementRef<HTMLElement>;

  readonly XIcon = X;
  readonly RotateIcon = RotateCw;
  readonly ZoomInIcon = ZoomIn;
  readonly ZoomOutIcon = ZoomOut;
  readonly BoxIcon = Box;
  readonly EyeIcon = Eye;
  readonly BedIcon = Bed;
  readonly CheckIcon = CheckCircle;
  readonly LeftIcon = ChevronLeft;
  readonly RightIcon = ChevronRight;
  readonly UpIcon = ChevronUp;
  readonly DownIcon = ChevronDown;
  readonly PrevSceneIcon = ChevronsLeft;
  readonly NextSceneIcon = ChevronsRight;
  readonly ListIcon = List;
  readonly NavIcon = Navigation;
  readonly FlagIcon = Flag;
  readonly FullscreenIcon = Maximize2;
  readonly UploadIcon = Upload;
  readonly PinIcon = MapPin;
  readonly EditIcon = Pencil;

  editPanelOpen = false;
  placeMode = false;
  editTargetSceneId = '';
  editHotspotLabel = '';
  editSceneName = '';
  private pointerDownX = 0;
  private pointerDownY = 0;

  readonly cubeFaceDefs: { key: CubeFaceKey; label: string }[] = [
    { key: 'front', label: 'Avant' },
    { key: 'right', label: 'Droite' },
    { key: 'back', label: 'Arrière' },
    { key: 'left', label: 'Gauche' },
    { key: 'up', label: 'Haut' },
    { key: 'down', label: 'Bas' }
  ];

  mode: '360' | '3d' = '360';
  activeSceneIdx = 0;
  activePhotoIdx = 0;
  showSceneDrawer = false;
  visitedHistory: number[] = [];
  isTransitioning = false;

  // 360 Spherical / Cubemap camera state (degrees) with Kuula/Matterport smooth inertia
  yaw = 0;
  pitch = 0;
  fov = 75; // 40..100
  private targetYaw = 0;
  private targetPitch = 0;
  private targetFov = 75;
  private velYaw = 0;
  private velPitch = 0;
  autoRotate = false;
  webglSupported = true;
  webglReady = false;

  private isDragging = false;
  private lastX = 0;
  private lastY = 0;
  private animId: number | null = null;
  private gl: WebGLRenderingContext | null = null;
  private glCanvasEl: HTMLCanvasElement | null = null;
  private equirectProgram: WebGLProgram | null = null;
  private cubeProgram: WebGLProgram | null = null;
  private equirectTexture: WebGLTexture | null = null;
  private cubeTexture: WebGLTexture | null = null;
  private loadedSceneKey = '';

  // 3D Isometric Building & Directional Cube state
  activeBuildingIdx = 0;
  sub3dView: 'cube' | 'floors' = 'cube';
  cubeRotX = -10;
  cubeRotY = -28;
  rotX = 52;
  rotZ = -28;
  selectedSlot: any = null;

  constructor(private sanitizer: DomSanitizer) {}

  get activeScenes(): TourScene[] {
    if (this.scenes && this.scenes.length > 0) {
      if (this.editable) {
        return this.scenes;
      }
      return this.scenes.filter(s => {
        const f = s.faces || {};
        return !!(s.image || f.front || f.back || f.left || f.right || f.up || f.down);
      });
    }
    return this.photos
      .filter(url => typeof url === 'string' && url.trim().length > 0)
      .map((url, idx) => ({
        id: `photo-${idx}`,
        name: `Vue ${idx + 1}`,
        category: 'other' as const,
        mode: 'equirectangular' as const,
        image: url,
        hotspots: []
      }));
  }

  get skyboxPerspective(): number {
    return Math.round(920 - (this.fov - 38) * 6);
  }

  get skyboxTransform(): string {
    return `translateZ(${this.skyboxPerspective}px) rotateX(${this.pitch.toFixed(2)}deg) rotateY(${this.yaw.toFixed(2)}deg)`;
  }

  get cssPanoTransform(): string {
    const scale = 1 + (100 - this.fov) / 70;
    const tiltX = Math.max(-18, Math.min(18, this.pitch * 0.22));
    return `perspective(900px) rotateX(${tiltX.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
  }

  get has360Content(): boolean {
    return this.activeScenes.length > 0 || !!this.safeExternalUrl;
  }

  get has3dContent(): boolean {
    return this.hasDirectionalViews || this.editable;
  }

  get currentScene(): TourScene | null {
    const list = this.activeScenes;
    if (!list.length) return null;
    const idx = Math.max(0, Math.min(this.activeSceneIdx, list.length - 1));
    return list[idx];
  }

  get currentDirectionKey(): 'front' | 'right' | 'back' | 'left' | 'up' | 'down' {
    if (this.pitch >= 42) return 'up';
    if (this.pitch <= -42) return 'down';
    const norm = ((this.yaw % 360) + 360) % 360;
    if (norm >= 45 && norm < 135) return 'right';
    if (norm >= 135 && norm < 225) return 'back';
    if (norm >= 225 && norm < 315) return 'left';
    return 'front';
  }

  get isCubemapScene(): boolean {
    const sc = this.currentScene;
    if (!sc) return false;
    const f = sc.faces || {};
    const hasFaces = !!(f.front || f.back || f.left || f.right || f.up || f.down);
    return (sc.mode === 'cubemap' || (!sc.image && hasFaces)) && hasFaces;
  }

  get currentImageUrl(): string {
    const sc = this.currentScene;
    if (sc?.image) return sc.image;
    const f = sc?.faces || {};
    return f.front || f.back || f.left || f.right || this.photos[this.activePhotoIdx] || '';
  }

  get hasDirectionalViews(): boolean {
    const v = this.tourViews || {};
    return !!(v.front || v.back || v.left || v.right || v.up || v.down);
  }

  get safeExternalUrl(): SafeResourceUrl | null {
    const raw = (this.externalTourUrl || '').trim();
    if (!raw || (!raw.startsWith('https://') && !raw.startsWith('http://'))) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(raw);
  }

  get projectedHotspots(): ProjectedHotspot[] {
    const scene = this.currentScene;
    if (!scene?.hotspots?.length) return [];

    const canvas = this.glCanvasRef?.nativeElement;
    const aspect = canvas && canvas.clientHeight ? canvas.clientWidth / canvas.clientHeight : 16 / 9;
    const fovRad = (this.fov * Math.PI) / 180;
    const halfH = Math.tan(fovRad / 2);
    const halfW = halfH * aspect;

    const camYaw = (this.yaw * Math.PI) / 180;
    const camPitch = (this.pitch * Math.PI) / 180;

    return scene.hotspots.map(hs => {
      const hYaw = (hs.yaw * Math.PI) / 180;
      const hPitch = (hs.pitch * Math.PI) / 180;

      const wx = Math.cos(hPitch) * Math.sin(hYaw);
      const wy = Math.sin(hPitch);
      const wz = Math.cos(hPitch) * Math.cos(hYaw);

      const cosY = Math.cos(-camYaw);
      const sinY = Math.sin(-camYaw);
      const rx = wx * cosY + wz * sinY;
      const rz1 = -wx * sinY + wz * cosY;

      const cosP = Math.cos(-camPitch);
      const sinP = Math.sin(-camPitch);
      const ry = wy * cosP - rz1 * sinP;
      const rz = wy * sinP + rz1 * cosP;

      if (rz <= 0.15) {
        return { hotspot: hs, xPercent: 50, yPercent: 50, visible: false };
      }

      const ndcX = rx / (rz * halfW);
      const ndcY = ry / (rz * halfH);
      const xPercent = 50 + ndcX * 50;
      const yPercent = 50 - ndcY * 50;
      const visible = xPercent >= 4 && xPercent <= 96 && yPercent >= 6 && yPercent <= 92;

      return { hotspot: hs, xPercent, yPercent, visible };
    });
  }

  ngAfterViewInit(): void {
    if (this.isOpen && this.mode === '360' && !this.safeExternalUrl) {
      this.initLoop();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    const justOpened = !!(changes['isOpen'] && this.isOpen);
    if (this.isOpen) {
      if (justOpened || changes['initialMode']) {
        this.mode = this.initialMode;
        if (this.mode === '360' && !this.activeScenes.length && !this.safeExternalUrl && this.hasDirectionalViews) {
          this.mode = '3d';
        } else if (this.mode === '3d' && !this.hasDirectionalViews && (this.activeScenes.length || this.safeExternalUrl)) {
          this.mode = '360';
        }
        this.sub3dView = 'cube';
        const startIdx = this.activeScenes.findIndex(s => s.isStart);
        this.activeSceneIdx = startIdx >= 0 ? startIdx : 0;
        this.visitedHistory = [this.activeSceneIdx];
        this.yaw = 0;
        this.pitch = 0;
        this.fov = 75;
        this.targetYaw = 0;
        this.targetPitch = 0;
        this.targetFov = 75;
        this.velYaw = 0;
        this.velPitch = 0;
        this.isTransitioning = false;
        this.webglSupported = true;
        this.editPanelOpen = this.editable;
        this.placeMode = false;
      }
      this.editSceneName = this.currentScene?.name || '';
      if (!this.editTargetSceneId && this.activeScenes.length > 1) {
        const other = this.activeScenes.find((_, idx) => idx !== this.activeSceneIdx);
        this.editTargetSceneId = other?.id || '';
      }
      this.webglReady = false;
      this.loadedSceneKey = '';
      setTimeout(() => this.initLoop(), 30);
    } else {
      this.stopLoop();
    }
  }

  ngOnDestroy(): void {
    this.stopLoop();
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (e.key === 'Escape') { this.close.emit(); return; }
    if (this.mode !== '360') return;
    if (e.key === 'ArrowLeft')  { this.nudgeCamera(-25, 0); }
    else if (e.key === 'ArrowRight') { this.nudgeCamera(25, 0); }
    else if (e.key === 'ArrowUp')    { this.nudgeCamera(0, 15); }
    else if (e.key === 'ArrowDown')  { this.nudgeCamera(0, -15); }
    else if (e.key === '+' || e.key === '=') { this.zoomIn(); }
    else if (e.key === '-') { this.zoomOut(); }
  }

  setMode(m: '360' | '3d'): void {
    this.mode = m;
    if (m === '360' && !this.safeExternalUrl) {
      setTimeout(() => this.initLoop(), 30);
    } else {
      this.stopLoop();
    }
  }

  selectScene(index: number, pushHistory = true): void {
    if (!this.activeScenes.length) return;
    const nextIdx = (index + this.activeScenes.length) % this.activeScenes.length;
    this.activeSceneIdx = nextIdx;
    this.activePhotoIdx = nextIdx;
    if (pushHistory && this.visitedHistory[this.visitedHistory.length - 1] !== nextIdx) {
      this.visitedHistory.push(nextIdx);
    }
    this.yaw = 0;
    this.pitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.fov = 88;
    this.targetFov = 75;
    this.velYaw = 0;
    this.velPitch = 0;
    this.loadedSceneKey = '';
    this.editSceneName = this.currentScene?.name || '';
    this.loadSceneTextures();
  }

  onEditFaceFile(face: CubeFaceKey, event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    const sc = this.currentScene;
    if (file && sc) {
      this.sceneFaceUpload.emit({ sceneId: sc.id, face, file });
      const dirMap: Record<CubeFaceKey, [number, number]> = {
        front: [0, 0], right: [90, 0], back: [180, 0], left: [-90, 0], up: [0, 70], down: [0, -70]
      };
      const [y, p] = dirMap[face];
      this.lookDirection(y, p);
    }
  }

  hasFaceImage(sc: TourScene | null, face: CubeFaceKey): boolean {
    return !!(sc?.faces && sc.faces[face]);
  }

  onEditEquirectFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    const sc = this.currentScene;
    if (file && sc) {
      this.sceneImageUpload.emit({ sceneId: sc.id, file });
    }
  }

  onEditTourViewFile(side: 'front' | 'back' | 'left' | 'right', event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) {
      this.tourViewUpload.emit({ side, file });
    }
  }

  emitRenameCurrentScene(): void {
    const sc = this.currentScene;
    const nm = this.editSceneName.trim();
    if (sc && nm && nm !== sc.name) {
      this.renameScene.emit({ sceneId: sc.id, name: nm });
    }
  }

  placeHotspotAtCenter(): void {
    const sc = this.currentScene;
    if (!sc || !this.editTargetSceneId || this.editTargetSceneId === sc.id) return;
    let y = Math.round(((this.yaw % 360) + 360) % 360);
    if (y > 180) y -= 360;
    const p = Math.round(Math.max(-80, Math.min(80, this.pitch)));
    this.addHotspotAt.emit({
      sceneId: sc.id,
      targetSceneId: this.editTargetSceneId,
      label: this.editHotspotLabel.trim(),
      yaw: y,
      pitch: p
    });
    this.editHotspotLabel = '';
  }

  onStageClick(e: MouseEvent): void {
    if (!this.editable || !this.placeMode || this.mode !== '360') return;
    if (Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) > 6) return;
    const sc = this.currentScene;
    if (!sc || !this.editTargetSceneId || this.editTargetSceneId === sc.id) return;

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    const aspect = rect.height > 0 ? rect.width / rect.height : 16 / 9;
    const halfH = Math.tan((this.fov * Math.PI) / 360);
    const halfW = halfH * aspect;
    const lx = ndcX * halfW;
    const ly = ndcY * halfH;
    const lz = 1;

    const camPitch = (this.pitch * Math.PI) / 180;
    const camYaw = (this.yaw * Math.PI) / 180;
    const cosP = Math.cos(camPitch), sinP = Math.sin(camPitch);
    const wy = ly * cosP + lz * sinP;
    const rz1 = -ly * sinP + lz * cosP;
    const cosY = Math.cos(camYaw), sinY = Math.sin(camYaw);
    const wx = lx * cosY + rz1 * sinY;
    const wz = -lx * sinY + rz1 * cosY;

    const hitYaw = Math.round((Math.atan2(wx, wz) * 180) / Math.PI);
    const len = Math.hypot(wx, wy, wz) || 1;
    const hitPitch = Math.round(Math.max(-80, Math.min(80, (Math.asin(Math.max(-1, Math.min(1, wy / len))) * 180) / Math.PI)));

    this.addHotspotAt.emit({
      sceneId: sc.id,
      targetSceneId: this.editTargetSceneId,
      label: this.editHotspotLabel.trim(),
      yaw: hitYaw,
      pitch: hitPitch
    });
    this.editHotspotLabel = '';
    this.placeMode = false;
  }

  goToSceneById(sceneId: string, hotspot?: TourHotspot): void {
    const idx = this.activeScenes.findIndex(s => s.id === sceneId);
    if (idx < 0) return;
    if (hotspot) {
      // Matterport-style dolly-zoom walk toward the doorway before crossfading
      this.targetYaw = hotspot.yaw;
      this.targetPitch = hotspot.pitch;
      this.targetFov = 38;
      this.isTransitioning = true;
      setTimeout(() => {
        this.selectScene(idx, true);
        setTimeout(() => { this.isTransitioning = false; }, 180);
      }, 280);
    } else {
      this.selectScene(idx, true);
    }
  }

  toggleFullscreen(): void {
    const el = this.vtModalRef?.nativeElement;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  goBackScene(): void {
    if (this.visitedHistory.length <= 1) return;
    this.visitedHistory.pop();
    const prevIdx = this.visitedHistory[this.visitedHistory.length - 1];
    this.selectScene(prevIdx, false);
  }

  prevScene(): void {
    this.selectScene(this.activeSceneIdx - 1);
  }

  nextScene(): void {
    this.selectScene(this.activeSceneIdx + 1);
  }

  toggleAutoRotate(): void {
    this.autoRotate = !this.autoRotate;
  }

  lookDirection(yaw: number, pitch: number): void {
    this.targetYaw = yaw;
    this.targetPitch = pitch;
    this.velYaw = 0;
    this.velPitch = 0;
  }

  nudgeCamera(dYaw: number, dPitch: number): void {
    this.targetYaw = this.targetYaw + dYaw;
    this.targetPitch = Math.max(-85, Math.min(85, this.targetPitch + dPitch));
  }

  zoomIn(): void {
    this.targetFov = Math.max(38, this.targetFov - 9);
  }

  zoomOut(): void {
    this.targetFov = Math.min(100, this.targetFov + 9);
  }

  setCubeAngle(rx: number, ry: number): void {
    this.cubeRotX = rx;
    this.cubeRotY = ry;
  }

  onPointerDown(e: PointerEvent): void {
    this.isDragging = true;
    this.velYaw = 0;
    this.velPitch = 0;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
  }

  onPointerMove(e: PointerEvent): void {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    if (this.mode === '360') {
      const stepY = -dx * 0.28;
      const stepP = dy * 0.22;
      this.yaw += stepY;
      this.pitch = Math.max(-85, Math.min(85, this.pitch + stepP));
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
      this.velYaw = stepY * 0.65;
      this.velPitch = stepP * 0.65;
    } else if (this.hasDirectionalViews) {
      this.cubeRotY = this.cubeRotY + dx * 0.45;
      this.cubeRotX = Math.max(-45, Math.min(25, this.cubeRotX - dy * 0.3));
    }
  }

  onPointerUp(e?: PointerEvent): void {
    this.isDragging = false;
    if (e) {
      (e.currentTarget as HTMLElement)?.releasePointerCapture?.(e.pointerId);
    }
  }

  onWheel(e: WheelEvent): void {
    if (this.mode !== '360') return;
    e.preventDefault();
    if (e.deltaY < 0) this.zoomIn();
    else this.zoomOut();
  }

  // ── WebGL 360° Equirectangular + 6-Face Cubemap Renderer ──────────────────
  private initLoop(): void {
    if (!this.isOpen || this.mode !== '360' || this.safeExternalUrl) return;

    if (!this.isCubemapScene) {
      const canvas = this.glCanvasRef?.nativeElement;
      if (canvas) {
        if (!this.gl || this.glCanvasEl !== canvas) {
          const ctx = canvas.getContext('webgl') || (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
          if (!ctx) {
            this.webglSupported = false;
          } else {
            this.gl = ctx;
            this.glCanvasEl = canvas;
            this.loadedSceneKey = '';
            this.setupWebGL(ctx);
          }
        }
        this.loadSceneTextures();
      }
    }

    if (this.animId === null) {
      const tick = () => {
        if (!this.isOpen || this.mode !== '360') {
          this.animId = null;
          return;
        }
        if (this.autoRotate && !this.isDragging) {
          this.targetYaw += 0.14;
        }
        if (!this.isDragging) {
          if (Math.abs(this.velYaw) > 0.01 || Math.abs(this.velPitch) > 0.01) {
            this.targetYaw += this.velYaw;
            this.targetPitch = Math.max(-85, Math.min(85, this.targetPitch + this.velPitch));
            this.velYaw *= 0.9;
            this.velPitch *= 0.9;
          }
          this.yaw += (this.targetYaw - this.yaw) * 0.16;
          this.pitch += (this.targetPitch - this.pitch) * 0.16;
        }
        this.fov += (this.targetFov - this.fov) * 0.18;
        if (!this.isCubemapScene) {
          this.renderWebGL();
        }
        this.animId = requestAnimationFrame(tick);
      };
      this.animId = requestAnimationFrame(tick);
    }
  }

  private stopLoop(): void {
    if (this.animId !== null) {
      cancelAnimationFrame(this.animId);
      this.animId = null;
    }
  }

  private compileShaderProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    return prog;
  }

  private setupWebGL(gl: WebGLRenderingContext): void {
    const vsSrc = `
      attribute vec2 aPos;
      varying vec2 vUv;
      void main() {
        vUv = aPos;
        gl_Position = vec4(aPos, 0.0, 1.0);
      }
    `;
    const eqFsSrc = `
      precision mediump float;
      varying vec2 vUv;
      uniform sampler2D uTex;
      uniform float uYaw;
      uniform float uPitch;
      uniform float uFov;
      uniform float uAspect;
      const float PI = 3.14159265359;
      void main() {
        float halfH = tan(uFov * 0.5);
        float halfW = halfH * uAspect;
        vec3 dir = normalize(vec3(vUv.x * halfW, vUv.y * halfH, 1.0));
        float cp = cos(uPitch); float sp = sin(uPitch);
        vec3 pDir = vec3(dir.x, dir.y * cp - dir.z * sp, dir.y * sp + dir.z * cp);
        float cy = cos(uYaw); float sy = sin(uYaw);
        vec3 wDir = vec3(pDir.x * cy + pDir.z * sy, pDir.y, -pDir.x * sy + pDir.z * cy);
        float lon = atan(wDir.x, wDir.z);
        float lat = asin(clamp(wDir.y, -1.0, 1.0));
        gl_FragColor = texture2D(uTex, vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI));
      }
    `;
    const cubeFsSrc = `
      precision mediump float;
      varying vec2 vUv;
      uniform samplerCube uCube;
      uniform float uYaw;
      uniform float uPitch;
      uniform float uFov;
      uniform float uAspect;
      void main() {
        float halfH = tan(uFov * 0.5);
        float halfW = halfH * uAspect;
        vec3 dir = normalize(vec3(vUv.x * halfW, vUv.y * halfH, 1.0));
        float cp = cos(uPitch); float sp = sin(uPitch);
        vec3 pDir = vec3(dir.x, dir.y * cp - dir.z * sp, dir.y * sp + dir.z * cp);
        float cy = cos(uYaw); float sy = sin(uYaw);
        vec3 wDir = vec3(pDir.x * cy + pDir.z * sy, pDir.y, -pDir.x * sy + pDir.z * cy);
        gl_FragColor = textureCube(uCube, wDir);
      }
    `;

    this.equirectProgram = this.compileShaderProgram(gl, vsSrc, eqFsSrc);
    this.cubeProgram = this.compileShaderProgram(gl, vsSrc, cubeFsSrc);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    for (const prog of [this.equirectProgram, this.cubeProgram]) {
      gl.useProgram(prog);
      const loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.equirectTexture = tex;

    const cTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, cTex);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.cubeTexture = cTex;
  }

  private loadSceneTextures(): void {
    const sc = this.currentScene;
    if (!sc || !this.gl) return;
    const key = JSON.stringify({ id: sc.id, mode: sc.mode, image: sc.image, faces: sc.faces });
    if (key === this.loadedSceneKey) return;
    this.loadedSceneKey = key;
    this.webglReady = false;

    if (this.isCubemapScene) {
      this.loadCubemapFaces(sc.faces || {});
    } else {
      this.loadEquirectTexture(this.currentImageUrl);
    }
  }

  private loadEquirectTexture(url: string): void {
    if (!url || !this.gl || !this.equirectTexture) return;
    const img = new Image();
    if (url.startsWith('http') && typeof window !== 'undefined' && !url.startsWith(window.location.origin)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (!this.gl || !this.equirectTexture) return;
      try {
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.equirectTexture);
        this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, img);
        this.webglReady = true;
      } catch {
        this.webglReady = false;
      }
    };
    img.onerror = () => {
      this.webglReady = false;
    };
    img.src = url;
  }

  private createSquareFaceCanvas(size: number, fillCss: string, img?: HTMLImageElement): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    ctx.fillStyle = fillCss;
    ctx.fillRect(0, 0, size, size);
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
    }
    return c;
  }

  private loadCubemapFaces(faces: Partial<Record<CubeFaceKey, string>>): void {
    const gl = this.gl;
    if (!gl || !this.cubeTexture) return;
    const FACE_SIZE = 512;
    const fallbackUrl = faces.front || faces.back || faces.left || faces.right || faces.up || faces.down || '';
    if (!fallbackUrl) {
      this.webglReady = false;
      return;
    }
    const faceMap: { target: number; url: string; fill: string }[] = [
      { target: gl.TEXTURE_CUBE_MAP_POSITIVE_Z, url: faces.front || fallbackUrl, fill: '#1E293B' },
      { target: gl.TEXTURE_CUBE_MAP_NEGATIVE_Z, url: faces.back || fallbackUrl,  fill: '#1E293B' },
      { target: gl.TEXTURE_CUBE_MAP_POSITIVE_X, url: faces.right || fallbackUrl, fill: '#1E293B' },
      { target: gl.TEXTURE_CUBE_MAP_NEGATIVE_X, url: faces.left || fallbackUrl,  fill: '#1E293B' },
      { target: gl.TEXTURE_CUBE_MAP_POSITIVE_Y, url: faces.up || '',             fill: '#E2E8F0' },
      { target: gl.TEXTURE_CUBE_MAP_NEGATIVE_Y, url: faces.down || '',           fill: '#334155' }
    ];

    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubeTexture);
    for (const fm of faceMap) {
      const ph = this.createSquareFaceCanvas(FACE_SIZE, fm.fill);
      gl.texImage2D(fm.target, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ph);
    }

    for (const fm of faceMap) {
      if (!fm.url) continue;
      const img = new Image();
      if (fm.url.startsWith('http') && typeof window !== 'undefined' && !fm.url.startsWith(window.location.origin)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (!this.gl || !this.cubeTexture) return;
        try {
          const sq = this.createSquareFaceCanvas(FACE_SIZE, fm.fill, img);
          this.gl.bindTexture(this.gl.TEXTURE_CUBE_MAP, this.cubeTexture);
          this.gl.texImage2D(fm.target, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, sq);
          this.webglReady = true;
        } catch {
          this.webglSupported = false;
          this.webglReady = false;
        }
      };
      img.onerror = () => {
        this.webglSupported = false;
        this.webglReady = false;
      };
      img.src = fm.url;
    }
  }

  private renderWebGL(): void {
    const gl = this.gl;
    const canvas = this.glCanvasRef?.nativeElement;
    if (!gl || !canvas || !this.webglReady) return;

    const useCube = this.isCubemapScene;
    const prog = useCube ? this.cubeProgram : this.equirectProgram;
    if (!prog) return;

    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog);
    if (useCube) {
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubeTexture);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.equirectTexture);
    }
    gl.uniform1f(gl.getUniformLocation(prog, 'uYaw'), (this.yaw * Math.PI) / 180);
    gl.uniform1f(gl.getUniformLocation(prog, 'uPitch'), (this.pitch * Math.PI) / 180);
    gl.uniform1f(gl.getUniformLocation(prog, 'uFov'), (this.fov * Math.PI) / 180);
    gl.uniform1f(gl.getUniformLocation(prog, 'uAspect'), canvas.height > 0 ? canvas.width / canvas.height : 1.77);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  get activeBuilding(): any {
    return this.buildingDispositions[this.activeBuildingIdx] || null;
  }

  get activeBuildingFloors(): any[] {
    const b = this.activeBuilding;
    if (!b?.floors) return [];
    return [...b.floors].reverse();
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
