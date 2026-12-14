// Helpers for the presentation overlays: the route of the hovered train and
// the switch markers. Pictures are drawn on canvases (no image files).
import * as THREE from 'three';

/** a flat strip along a polyline; u runs along the strip in world units / `period`, v across (0..1) */
export function strip(points: THREE.Vector3[], half: number, h: number, period: number, startU = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let u = startU;
  for (let i = 0; i < points.length; ++i) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const t = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    if (t.lengthSq() < 1e-9) t.set(1, 0, 0);
    t.normalize();
    const n = new THREE.Vector3(-t.z, 0, t.x);
    const p = points[i];
    if (i > 0) u += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) / period;
    pos.push(p.x + n.x * half, h, p.z + n.z * half, p.x - n.x * half, h, p.z - n.z * half);
    uv.push(u, 0, u, 1);
    if (i > 0) {
      const k = i * 2;
      idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
  }
  return t;
}

/** chevrons pointing along +u (one per texture period): white with a dark edge */
export function chevronTexture(fill = '#ffffff', edge = 'rgba(0,0,0,0.75)'): THREE.CanvasTexture {
  return canvasTexture(
    64,
    64,
    (g) => {
      g.lineJoin = 'round';
      g.lineCap = 'round';
      const path = () => {
        g.beginPath();
        g.moveTo(14, 10);
        g.lineTo(42, 32);
        g.lineTo(14, 54);
      };
      g.strokeStyle = edge;
      g.lineWidth = 17;
      path();
      g.stroke();
      g.strokeStyle = fill;
      g.lineWidth = 10;
      path();
      g.stroke();
    },
    true,
  );
}

/** diagonal red and white bands (a closed track) */
export function hatchTexture(): THREE.CanvasTexture {
  return canvasTexture(
    64,
    64,
    (g) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#e0201b';
      for (let k = -64; k < 128; k += 32) {
        g.beginPath();
        g.moveTo(k, 0);
        g.lineTo(k + 16, 0);
        g.lineTo(k + 16 - 64, 64);
        g.lineTo(k - 64, 64);
        g.closePath();
        g.fill();
      }
    },
    true,
  );
}

/** a round road sign: a white arrow pointing right (+x) on blue, white rim */
export function arrowSignTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.arc(64, 67, 60, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(64, 64, 60, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1565e0';
    g.beginPath();
    g.arc(64, 64, 52, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(24, 54);
    g.lineTo(70, 54);
    g.lineTo(70, 34);
    g.lineTo(106, 64);
    g.lineTo(70, 94);
    g.lineTo(70, 74);
    g.lineTo(24, 74);
    g.closePath();
    g.fill();
  });
}

export type RouteIcon = 'exit' | 'back' | 'crash' | 'loop';

/** the mark at the end of a route: where the train leaves, turns back, crashes or circles */
export function routeIconTexture(kind: RouteIcon): THREE.CanvasTexture {
  const bg = { exit: '#1aa34a', back: '#e0201b', crash: '#ff7a00', loop: '#1565e0' }[kind];
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.arc(64, 68, 58, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(64, 64, 58, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = bg;
    g.beginPath();
    g.arc(64, 64, 50, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#ffffff';
    g.lineWidth = 13;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (kind === 'exit') {
      g.beginPath();
      g.moveTo(38, 66);
      g.lineTo(56, 84);
      g.lineTo(90, 44);
      g.stroke();
    } else if (kind === 'back') {
      // a U-turn arrow
      g.beginPath();
      g.moveTo(84, 92);
      g.lineTo(84, 58);
      g.arc(64, 58, 20, 0, Math.PI, true);
      g.lineTo(44, 80);
      g.stroke();
      g.beginPath();
      g.moveTo(28, 74);
      g.lineTo(60, 74);
      g.lineTo(44, 96);
      g.closePath();
      g.fill();
    } else if (kind === 'crash') {
      g.fillRect(57, 30, 14, 44);
      g.beginPath();
      g.arc(64, 90, 8, 0, Math.PI * 2);
      g.fill();
    } else {
      g.lineWidth = 11;
      g.beginPath();
      g.ellipse(48, 64, 15, 13, 0, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.ellipse(80, 64, 15, 13, 0, 0, Math.PI * 2);
      g.stroke();
    }
  });
}
