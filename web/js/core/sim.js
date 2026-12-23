// Material removal on a height field. Cells hold the surface height; the grid has a one-cell border.
import { clamp } from './geom.js';

export class Sim {
  constructor(w, h, t, maxCells) {
    this.w = w; this.h = h; this.t = t;
    this.cell = Math.max(Math.sqrt((w * h) / maxCells), 0.05);
    this.nx = Math.max(2, Math.round(w / this.cell) + 1); this.ny = Math.max(2, Math.round(h / this.cell) + 1);
    this.cx = w / (this.nx - 1); this.cy = h / (this.ny - 1);
    this.stride = this.nx + 2;
    this.H = new Float32Array(this.stride * (this.ny + 2));
    this.dirty = true;
  }
  reset() { this.H.fill(0); this.dirty = true; }
  setTool(tool) {
    this.r = Math.max(tool.d / 2, 0.02);
    this.kind = tool.kind === 'v' ? 1 : tool.kind === 'ball' ? 2 : 0;
    this.k = tool.kind === 'v' ? 1 / Math.tan((tool.angle * Math.PI) / 360) : 0;
    this.tip = (tool.tip || 0) / 2;
  }
  /** Remove the material swept by the tool on one straight move, in stock coordinates (z = 0 on top). */
  cut(x0, y0, z0, x1, y1, z1) {
    if (z0 >= 0 && z1 >= 0) return;
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), max = Math.max(this.r * 4, this.cx * 24);
    const k = Math.ceil(L / max) || 1;
    for (let i = 0; i < k; i++) {
      const a = i / k, b = (i + 1) / k;
      this.seg(x0 + dx * a, y0 + dy * a, z0 + (z1 - z0) * a, x0 + dx * b, y0 + dy * b, z0 + (z1 - z0) * b);
    }
  }
  seg(x0, y0, z0, x1, y1, z1) {
    const { r, cx, cy, nx, ny, stride, H, kind, k, tip } = this, L = Math.hypot(x1 - x0, y1 - y0), q = Math.max(r, cx * 0.55), r2 = q * q;
    const i0 = clamp(Math.ceil((Math.min(x0, x1) - q) / cx), 0, nx), i1 = clamp(Math.floor((Math.max(x0, x1) + q) / cx), -1, nx - 1);
    const j0 = clamp(Math.ceil((Math.min(y0, y1) - q) / cy), 0, ny), j1 = clamp(Math.floor((Math.max(y0, y1) + q) / cy), -1, ny - 1);
    const still = L < 1e-5, ux = still ? 1 : (x1 - x0) / L, uy = still ? 0 : (y1 - y0) / L, g = still ? 0 : (z1 - z0) / L, zb = still ? Math.min(z0, z1) : z0;
    // On a slope the lowest point of the swept cutter is ahead of or behind the cell; `lead` is that shift.
    const vLead = kind === 1 ? (Math.abs(g) < k * 0.9999 ? -g / Math.sqrt(k * k - g * g) : -Math.sign(g) * 1e9) : 0, bLead = -g / Math.sqrt(1 + g * g);
    for (let j = j0; j <= j1; j++) {
      const py = j * cy - y0;
      let o = (j + 1) * stride + i0 + 1;
      for (let i = i0; i <= i1; i++, o++) {
        const px = i * cx - x0, c = px * uy - py * ux, c2 = c * c;
        if (c2 > r2) continue;
        const s0 = px * ux + py * uy, half = Math.sqrt(r2 - c2);
        const lo = s0 - half > 0 ? s0 - half : 0, hi = s0 + half < L ? s0 + half : L;
        if (lo > hi + 1e-9) { if (!still || s0 * s0 + c2 > r2) continue; }
        let s = still ? 0 : kind === 1 ? s0 + Math.abs(c) * vLead : kind === 2 ? s0 + half * bLead : g > 0 ? lo : g < 0 ? hi : s0;
        s = s < lo ? lo : s > hi ? hi : s;
        if (still) s = 0;
        const d2 = (s - s0) * (s - s0) + c2;
        if (d2 > r2 + 1e-6) continue;
        let z = zb + g * s;
        if (kind === 1) { const d = Math.sqrt(d2) - tip; if (d > 0) z += d * k; } else if (kind === 2) z += r - Math.sqrt(Math.max(0, r * r - d2));
        if (z < H[o]) H[o] = z;
      }
    }
    this.dirty = true;
  }
}
