/**
 * The halo: light passing through a thin, slightly twisted ribbon of glass.
 *
 * A ribbon is a bundle of fine strands. Each strand sits at a different place
 * across the ribbon's width, and the width narrows and flips as the ribbon
 * turns, so the strands gather into bright folds and spread into faint veils.
 */

export interface RibbonOptions {
  radius: number;
  /** Half the ribbon's greatest width. */
  spread: number;
  strands: number;
  /** Shifts the irregularities, so that layers differ. */
  seed: number;
  /** Twists around the circle. */
  twists: number;
  opacity: number;
  lineWidth: number;
}

const TAU = Math.PI * 2;
const PERIWINKLE = '180, 185, 255';
const ICE = '190, 231, 232';
const DEEP = '122, 134, 224';

/** Periwinkle at the upper left turning into ice blue at the lower right. */
function lightGradient(ctx: CanvasRenderingContext2D, center: number, opacity: number): CanvasGradient {
  const g = ctx.createConicGradient(-Math.PI * 0.75, center, center);
  g.addColorStop(0, `rgba(${PERIWINKLE}, ${opacity})`);
  g.addColorStop(0.2, `rgba(${PERIWINKLE}, ${opacity * 0.85})`);
  g.addColorStop(0.42, `rgba(${ICE}, ${opacity * 0.95})`);
  g.addColorStop(0.55, `rgba(${ICE}, ${opacity})`);
  g.addColorStop(0.74, `rgba(${ICE}, ${opacity * 0.6})`);
  g.addColorStop(0.88, `rgba(${DEEP}, ${opacity * 0.8})`);
  g.addColorStop(1, `rgba(${PERIWINKLE}, ${opacity})`);
  return g;
}

export function drawRibbon(ctx: CanvasRenderingContext2D, center: number, o: RibbonOptions): void {
  const steps = 360;
  const s = o.seed;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = o.lineWidth;
  for (let j = 0; j < o.strands; j++) {
    const across = o.strands === 1 ? 0 : (j / (o.strands - 1)) * 2 - 1;
    // Edges of the ribbon catch more light than its middle.
    const edge = 0.35 + 0.65 * Math.abs(across) ** 1.6;
    ctx.strokeStyle = lightGradient(ctx, center, o.opacity * edge);
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * TAU;
      const turn = Math.sin(a * o.twists + s) * 0.72 + Math.sin(a * (o.twists + 1) + s * 2.3) * 0.28;
      const wander = Math.sin(a * 2 + s * 1.7) * 0.24 + Math.sin(a * 3 - s) * 0.15 + Math.sin(a * 5 + s * 3.1) * 0.05;
      const r = o.radius + o.spread * (across * turn + wander);
      const x = center + Math.sin(a) * r;
      const y = center - Math.cos(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

/** Keeps one arc of what has been drawn, fading over `taper` degrees. */
function maskArc(ctx: CanvasRenderingContext2D, center: number, from: number, to: number, taper: number): void {
  const length = (to - from) / 360;
  if (length >= 1) return;
  const soft = Math.min(taper / 360, length / 2.2);
  const g = ctx.createConicGradient(((from - 90) * Math.PI) / 180, center, center);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(soft, 'rgba(0,0,0,1)');
  g.addColorStop(length - soft, 'rgba(0,0,0,1)');
  g.addColorStop(length, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, center * 2, center * 2);
  ctx.restore();
}

/**
 * A lit stretch of the halo: the score, the calibration progress or Orbit's
 * target. Its glow fades sooner than its strands, so the ends look like light
 * and not like a cut.
 */
export function drawLitArc(
  canvas: HTMLCanvasElement,
  size: number,
  arc: { from: number; to: number },
  glow: { radius: number; width: number; opacity: number } | null,
  ribbon: RibbonOptions,
): void {
  const ctx = prepareCanvas(canvas, size);
  const center = size / 2;
  if (glow) {
    drawGlow(ctx, center, glow.radius, glow.width, glow.opacity);
    maskArc(ctx, center, arc.from, arc.to, 26);
  }
  const layer = document.createElement('canvas');
  const strands = prepareCanvas(layer, size);
  drawRibbon(strands, center, ribbon);
  maskArc(strands, center, arc.from, arc.to, 5);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(layer, 0, 0, size, size);
  ctx.restore();
}

/** A diffuse band of light under the strands. The centre stays clean. */
export function drawGlow(ctx: CanvasRenderingContext2D, center: number, radius: number, width: number, opacity: number): void {
  ctx.save();
  ctx.filter = `blur(${width}px)`;
  ctx.lineWidth = width * 0.7;
  ctx.strokeStyle = lightGradient(ctx, center, opacity);
  ctx.beginPath();
  ctx.arc(center, center, radius, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

/** Sizes a canvas for the display and returns a context in CSS pixels. */
export function prepareCanvas(canvas: HTMLCanvasElement, size: number): CanvasRenderingContext2D {
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(size * ratio);
  canvas.height = Math.round(size * ratio);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, size, size);
  return ctx;
}
