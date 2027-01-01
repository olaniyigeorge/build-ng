import type { viewer } from "../../packages/world-sdk/render.ts";

export type StatItem = {
  label: string;
  value: string;
};

export type Overlay = {
  eyebrow?: string;
  title: string;
  route: string;
  clock: string;
  caption: string;
  summary: string;
  progress: number;
  speed?: number;
  stats?: StatItem[];
  routePath?: { x: number; z: number }[];
  overlayMode?: "overlay" | "baked";
  style?: "strava" | "minimal" | "clean";
  watermark?: "subtle" | "none";
};

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif';

export function videoFormat() {
  if (
    typeof MediaRecorder === "undefined" ||
    !HTMLCanvasElement.prototype.captureStream
  )
    return;
  return ["video/webm;codecs=vp8", "video/mp4", "video/webm"].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawRouteTrace(
  ctx: CanvasRenderingContext2D,
  points: { x: number; z: number }[],
  progress: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
) {
  if (points.length < 2) return;
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const pad = 8;
  const scale = Math.min((boxW - pad * 2) / spanX, (boxH - pad * 2) / spanZ);
  const ox = boxX + (boxW - spanX * scale) / 2;
  const oy = boxY + (boxH - spanZ * scale) / 2;
  const mapX = (x: number) => ox + (x - minX) * scale;
  const mapY = (z: number) => oy + (z - minZ) * scale;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Full route silhouette (Strava-style ghost line)
  ctx.beginPath();
  points.forEach((p, i) => {
    const px = mapX(p.x),
      py = mapY(p.z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Traveled progress segment
  const clamped = Math.max(0, Math.min(1, progress));
  const exact = clamped * (points.length - 1);
  const idx = Math.floor(exact);
  const frac = exact - idx;
  const cur =
    idx >= points.length - 1
      ? points[points.length - 1]
      : {
          x: points[idx].x + (points[idx + 1].x - points[idx].x) * frac,
          z: points[idx].z + (points[idx + 1].z - points[idx].z) * frac,
        };

  ctx.beginPath();
  for (let i = 0; i <= idx; i++) {
    const px = mapX(points[i].x),
      py = mapY(points[i].z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.lineTo(mapX(cur.x), mapY(cur.z));
  ctx.strokeStyle = "#4be3ad";
  ctx.lineWidth = 3;
  ctx.stroke();

  // Live position dot
  const dotX = mapX(cur.x),
    dotY = mapY(cur.z);
  ctx.beginPath();
  ctx.arc(dotX, dotY, 6, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(75, 227, 173, 0.32)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(dotX, dotY, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let row = "";
  for (const word of words) {
    const next = row ? row + " " + word : word;
    if (ctx.measureText(next).width > maxWidth && row) {
      lines.push(row);
      row = word;
      if (lines.length === maxLines - 1) continue;
    } else {
      row = next;
    }
  }
  if (row) lines.push(row);
  return lines.slice(0, maxLines);
}

export function recordTrip(
  world: ReturnType<typeof viewer>,
  format: string,
  read: () => Overlay,
  done: (blob?: Blob) => void,
) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 1280),
    h = (canvas.height = 720);
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const stream = canvas.captureStream(30);
  const chunks: Blob[] = [];
  const release = () => stream.getTracks().forEach((t) => t.stop());
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: format,
      videoBitsPerSecond: 6_000_000,
    });
    recorder.start();
  } catch (error) {
    release();
    throw error;
  }
  let failed = false;
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  recorder.onerror = () => {
    failed = true;
  };
  recorder.onstop = () => {
    world.onFrame();
    release();
    done(
      failed || !chunks.length
        ? undefined
        : new Blob(chunks, { type: recorder.mimeType || format }),
    );
  };
  function stop() {
    world.onFrame();
    if (recorder.state !== "inactive") recorder.stop();
  }

  // Soft bottom veil only — keeps the 3D city bright and unobstructed
  const bottomVeil = ctx.createLinearGradient(0, h * 0.66, 0, h);
  bottomVeil.addColorStop(0, "rgba(7, 16, 15, 0)");
  bottomVeil.addColorStop(1, "rgba(7, 16, 15, 0.64)");

  world.onFrame((source) => {
    if (!source.width || !source.height) return;
    const data = read();
    const overlayMode = data.overlayMode ?? "overlay";
    const style = data.style ?? "strava";
    const watermark = data.watermark ?? "subtle";
    const scale = Math.max(w / source.width, h / source.height);
    const sw = source.width * scale,
      sh = source.height * scale;
    ctx.drawImage(source, (w - sw) / 2, (h - sh) / 2, sw, sh);

    // Mutually exclusive rule: in 'overlay' mode (default), burn ZERO text,
    // watermark, veil, or progress bar into the recorded video pixels.
    if (overlayMode !== "baked" || style === "clean") return;

    ctx.fillStyle = bottomVeil;
    ctx.fillRect(0, h * 0.66, w, h * 0.34);

    // Top-left floating Strava-style route badge
    ctx.save();
    const eyebrow = (data.eyebrow || "AKURE · " + data.title).toUpperCase();
    ctx.font = `300 20px ${FONT_STACK}`;
    const routeW = Math.min(620, ctx.measureText(data.route).width);
    ctx.font = `300 11px ${FONT_STACK}`;
    const eyeW = Math.min(620, ctx.measureText(eyebrow).width);
    const pillW = Math.max(routeW, eyeW) + 40;
    const pillH = 62;
    roundedRect(ctx, 32, 28, pillW, pillH, 16);
    ctx.fillStyle = "rgba(10, 20, 18, 0.46)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `300 11px ${FONT_STACK}`;
    ctx.fillStyle = "rgba(148, 240, 205, 0.9)";
    ctx.fillText(eyebrow, 52, 50, pillW - 40);

    ctx.font = `300 20px ${FONT_STACK}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(data.route, 52, 76, pillW - 40);
    ctx.restore();

    // Subtle, non-distracting watermark tucked into the top-right corner
    if (watermark === "subtle") {
      ctx.save();
      ctx.font = `300 12px ${FONT_STACK}`;
      ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
      ctx.textAlign = "right";
      ctx.fillText("BuildNG · OSM", w - 32, 46);
      ctx.restore();
    }

    // Bottom Strava-style telemetry strip + mini route trace + light caption
    const stats: StatItem[] =
      data.stats && data.stats.length
        ? data.stats
        : [
            { label: "TIME", value: data.clock || "—" },
            { label: "RESULT", value: data.summary || "—" },
          ];
    if (data.speed && data.speed !== 1) {
      stats.push({ label: "SPEED", value: `${data.speed}×` });
    }

    const showTrace =
      style === "strava" && data.routePath && data.routePath.length >= 2;
    const traceW = showTrace ? 82 : 0;
    const cardY = h - 108;
    const cardH = 74;

    // Measure stat columns
    const colWidths = stats.map((st) => {
      ctx.font = `300 23px ${FONT_STACK}`;
      const valW = ctx.measureText(st.value).width;
      ctx.font = `300 10px ${FONT_STACK}`;
      const lblW = ctx.measureText(st.label).width;
      return Math.max(76, Math.min(220, Math.max(valW, lblW) + 28));
    });
    const statsW = colWidths.reduce((a, b) => a + b, 0);
    const cardW = (showTrace ? traceW + 18 : 0) + statsW + 24;

    // Glass telemetry card
    ctx.save();
    roundedRect(ctx, 32, cardY, cardW, cardH, 16);
    ctx.fillStyle = "rgba(10, 20, 18, 0.50)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();

    let cursorX = 44;
    if (showTrace && data.routePath) {
      drawRouteTrace(
        ctx,
        data.routePath,
        data.progress,
        cursorX,
        cardY + 9,
        traceW,
        cardH - 18,
      );
      cursorX += traceW + 14;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.beginPath();
      ctx.moveTo(cursorX, cardY + 16);
      ctx.lineTo(cursorX, cardY + cardH - 16);
      ctx.stroke();
      cursorX += 14;
    }

    stats.forEach((st, i) => {
      if (i > 0) {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
        ctx.beginPath();
        ctx.moveTo(cursorX - 10, cardY + 18);
        ctx.lineTo(cursorX - 10, cardY + cardH - 18);
        ctx.stroke();
      }
      ctx.font = `300 10px ${FONT_STACK}`;
      ctx.fillStyle = "rgba(255, 255, 255, 0.62)";
      ctx.fillText(st.label, cursorX, cardY + 26, colWidths[i] - 18);

      ctx.font = `300 23px ${FONT_STACK}`;
      ctx.fillStyle = i === 1 ? "#8effcf" : "#ffffff";
      ctx.fillText(st.value, cursorX, cardY + 56, colWidths[i] - 18);
      cursorX += colWidths[i];
    });
    ctx.restore();

    // Clean caption pill on the bottom-right
    if (data.caption?.trim()) {
      ctx.save();
      const capX = Math.max(32 + cardW + 18, w * 0.52);
      const capMaxW = Math.max(220, w - 32 - capX);
      ctx.font = `300 17px ${FONT_STACK}`;
      const lines = wrapLines(ctx, data.caption, capMaxW - 32, 2);
      const capH = lines.length === 1 ? 48 : 68;
      const capY = cardY + (cardH - capH) / 2;
      roundedRect(ctx, capX, capY, capMaxW, capH, 14);
      ctx.fillStyle = "rgba(10, 20, 18, 0.48)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
      lines.forEach((ln, idx) => {
        ctx.fillText(
          ln,
          capX + 16,
          capY + (lines.length === 1 ? 29 : 27 + idx * 23),
          capMaxW - 32,
        );
      });
      ctx.restore();
    }

    // Ultra-thin bottom progress hairline
    const barY = h - 3;
    ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
    ctx.fillRect(0, barY, w, 3);
    const px = Math.max(0, Math.min(1, data.progress)) * w;
    ctx.fillStyle = "#4be3ad";
    ctx.fillRect(0, barY, px, 3);
  });
  return stop;
}
