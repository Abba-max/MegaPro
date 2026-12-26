import {
  Component, Input, Output, EventEmitter, OnChanges, OnDestroy,
  ViewChild, ElementRef, AfterViewInit
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import {
  LucideAngularModule, X, RotateCw, ZoomIn, ZoomOut, Box, Eye, Bed,
  CheckCircle, ChevronLeft, ChevronRight, ChevronUp, ChevronDown,
  ChevronsLeft, ChevronsRight, List, Navigation
} from 'lucide-angular';

export interface Tour3dViewsInput {
  front?: string;
  back?: string;
  left?: string;
  right?: string;
  interior?: string;
  panorama?: string;
}

export interface TourHotspot {
  id: string;
  targetSceneId: string;
  label: string;
  yaw: number;   // -180 .. 180 deg
  pitch: number; // -60 .. 60 deg
}

export interface TourScene {
  id: string;
  name: string;
  category: 'exterior' | 'corridor' | 'room' | 'bathroom' | 'common' | 'other';
  image: string;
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
  imports: [CommonModule, LucideAngularModule],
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
  @Output() close = new EventEmitter<void>();
  @Output() reserveSlot = new EventEmitter<any>();

  @ViewChild('glCanvas') glCanvasRef?: ElementRef<HTMLCanvasElement>;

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

  mode: '360' | '3d' = '360';
  activeSceneIdx = 0;
  activePhotoIdx = 0;
  showSceneDrawer = false;

  // 360 Spherical camera state (degrees)
  yaw = 0;
  pitch = 0;
  fov = 75; // 40..100
  autoRotate = false;
  webglSupported = true;
  webglReady = false;

  private isDragging = false;
  private lastX = 0;
  private lastY = 0;
  private animId: number | null = null;
  private gl: WebGLRenderingContext | null = null;
  private glProgram: WebGLProgram | null = null;
  private glTexture: WebGLTexture | null = null;
  private loadedTexUrl = '';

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
    if (this.scenes && this.scenes.length > 0) return this.scenes;
    return this.photos.map((url, idx) => ({
      id: `photo-${idx}`,
      name: `Vue ${idx + 1}`,
      category: 'other' as const,
      image: url,
      hotspots: []
    }));
  }

  get currentScene(): TourScene | null {
    const list = this.activeScenes;
    if (!list.length) return null;
    const idx = Math.max(0, Math.min(this.activeSceneIdx, list.length - 1));
    return list[idx];
  }

  get currentImageUrl(): string {
    return this.currentScene?.image || this.photos[this.activePhotoIdx] || '';
  }

  get hasDirectionalViews(): boolean {
    const v = this.tourViews || {};
    return !!(v.front || v.back || v.left || v.right);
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

      // World direction vector for hotspot
      const wx = Math.cos(hPitch) * Math.sin(hYaw);
      const wy = Math.sin(hPitch);
      const wz = Math.cos(hPitch) * Math.cos(hYaw);

      // Rotate by -camYaw around Y
      const cosY = Math.cos(-camYaw);
      const sinY = Math.sin(-camYaw);
      const rx = wx * cosY + wz * sinY;
      const rz1 = -wx * sinY + wz * cosY;

      // Rotate by -camPitch around X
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

  ngOnChanges(): void {
    if (this.isOpen) {
      this.mode = this.initialMode;
      if (this.mode === '360' && !this.activeScenes.length && !this.safeExternalUrl && (this.hasDirectionalViews || this.buildingDispositions.length)) {
        this.mode = '3d';
      } else if (this.mode === '3d' && !this.hasDirectionalViews && !this.buildingDispositions.length && (this.activeScenes.length || this.safeExternalUrl)) {
        this.mode = '360';
      }
      this.sub3dView = this.hasDirectionalViews ? 'cube' : 'floors';
      this.activeSceneIdx = 0;
      this.yaw = 0;
      this.pitch = 0;
      this.fov = 75;
      setTimeout(() => this.initLoop(), 30);
    } else {
      this.stopLoop();
    }
  }

  ngOnDestroy(): void {
    this.stopLoop();
  }

  setMode(m: '360' | '3d'): void {
    this.mode = m;
    if (m === '360' && !this.safeExternalUrl) {
      setTimeout(() => this.initLoop(), 30);
    } else {
      this.stopLoop();
    }
  }

  selectScene(index: number): void {
    if (!this.activeScenes.length) return;
    this.activeSceneIdx = (index + this.activeScenes.length) % this.activeScenes.length;
    this.activePhotoIdx = this.activeSceneIdx;
    this.yaw = 0;
    this.pitch = 0;
    this.loadedTexUrl = '';
    this.loadSceneTexture();
  }

  goToSceneById(sceneId: string): void {
    const idx = this.activeScenes.findIndex(s => s.id === sceneId);
    if (idx >= 0) this.selectScene(idx);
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

  nudgeCamera(dYaw: number, dPitch: number): void {
    this.yaw = (this.yaw + dYaw) % 360;
    this.pitch = Math.max(-75, Math.min(75, this.pitch + dPitch));
  }

  zoomIn(): void {
    this.fov = Math.max(40, this.fov - 8);
  }

  zoomOut(): void {
    this.fov = Math.min(100, this.fov + 8);
  }

  setCubeAngle(rx: number, ry: number): void {
    this.cubeRotX = rx;
    this.cubeRotY = ry;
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
      this.yaw = (this.yaw - dx * 0.25) % 360;
      this.pitch = Math.max(-75, Math.min(75, this.pitch + dy * 0.2));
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

  onWheel(e: WheelEvent): void {
    if (this.mode !== '360') return;
    e.preventDefault();
    if (e.deltaY < 0) this.zoomIn();
    else this.zoomOut();
  }

  // ── WebGL 360° Equirectangular Sphere Renderer ──────────────────────────────
  private initLoop(): void {
    if (!this.isOpen || this.mode !== '360' || this.safeExternalUrl) return;
    const canvas = this.glCanvasRef?.nativeElement;
    if (!canvas) return;

    if (!this.gl) {
      const ctx = canvas.getContext('webgl') || (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
      if (!ctx) {
        this.webglSupported = false;
        return;
      }
      this.gl = ctx;
      this.setupWebGL(ctx);
    }

    this.loadSceneTexture();

    if (this.animId === null) {
      const tick = () => {
        if (!this.isOpen || this.mode !== '360') {
          this.animId = null;
          return;
        }
        if (this.autoRotate && !this.isDragging) {
          this.yaw = (this.yaw + 0.16) % 360;
        }
        this.renderWebGL();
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

  private setupWebGL(gl: WebGLRenderingContext): void {
    const vsSrc = `
      attribute vec2 aPos;
      varying vec2 vUv;
      void main() {
        vUv = aPos;
        gl_Position = vec4(aPos, 0.0, 1.0);
      }
    `;
    const fsSrc = `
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
        // Rotate by pitch around X
        float cp = cos(uPitch);
        float sp = sin(uPitch);
        vec3 pDir = vec3(dir.x, dir.y * cp - dir.z * sp, dir.y * sp + dir.z * cp);
        // Rotate by yaw around Y
        float cy = cos(uYaw);
        float sy = sin(uYaw);
        vec3 wDir = vec3(pDir.x * cy + pDir.z * sy, pDir.y, -pDir.x * sy + pDir.z * cy);
        float lon = atan(wDir.x, wDir.z);
        float lat = asin(clamp(wDir.y, -1.0, 1.0));
        float u = lon / (2.0 * PI) + 0.5;
        float v = 0.5 - lat / PI;
        gl_FragColor = texture2D(uTex, vec2(u, v));
      }
    `;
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
    gl.useProgram(prog);
    this.glProgram = prog;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.glTexture = tex;
  }

  private loadSceneTexture(): void {
    const url = this.currentImageUrl;
    if (!url || !this.gl || !this.glTexture || url === this.loadedTexUrl) return;
    this.loadedTexUrl = url;
    this.webglReady = false;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!this.gl || !this.glTexture) return;
      try {
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.glTexture);
        this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, img);
        this.webglReady = true;
      } catch {
        this.webglSupported = false;
      }
    };
    img.onerror = () => {
      this.webglSupported = false;
    };
    img.src = url;
  }

  private renderWebGL(): void {
    const gl = this.gl;
    const prog = this.glProgram;
    const canvas = this.glCanvasRef?.nativeElement;
    if (!gl || !prog || !canvas || !this.webglReady) return;

    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog);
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
