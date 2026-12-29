/* headline painted behind the objects so glass can bend it */
export function paintText(ctx, w, h, text) {
  const lines = text.split(/\n|\\n/).filter(Boolean);
  if (!lines.length) return;
  const font = (s) => `800 ${s}px Poppins, Manrope, "Arial Black", sans-serif`;
  let size = Math.min(h / (lines.length * 1.25), w * 0.3);
  ctx.font = font(size);
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  if (widest > w * 0.9) size *= (w * 0.9) / widest;
  ctx.font = font(size);
  ctx.fillStyle = "#f2f2f6";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.08));
}
