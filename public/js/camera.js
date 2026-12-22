/**
 * Mobile camera orientation helpers.
 *
 * Phones can report a landscape sensor buffer while drawing the already
 * rotated portrait picture into <video>. Asking getUserMedia for portrait
 * numbers makes Android Chrome / iOS Safari choose the unrotated wide preset.
 * Ask in landscape numbers, inspect the frame that is actually drawn, and
 * record through a vertical canvas when the track and the picture disagree.
 *
 * Orientation planning adapted from the MIT-licensed web-teleprompter
 * camera helpers by Fuad Laguda (github.com/lagudafuadtosin/web-teleprompter).
 */

const MAX_CANVAS_HEIGHT = 1280;

export async function openPhoneCamera(mode = 'user', { audio = true } = {}) {
  const attempts = [
    { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    { width: { ideal: 720 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    {},
  ];
  let lastError = null;
  for (const video of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, ...video },
        audio,
      });
    } catch (error) {
      lastError = error;
      if (['NotAllowedError', 'SecurityError', 'NotFoundError'].includes(error?.name)) throw error;
    }
  }
  throw lastError || new Error('camera');
}

/** Probe what the browser actually paints, rather than trusting track settings. */
export function measureDrawnFrame(video, reportedW, reportedH) {
  try {
    if (video.readyState < 2) return null;
    const big = Math.max(reportedW, reportedH);
    const small = Math.min(reportedW, reportedH);
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.scale(size / big, size / big);
    ctx.drawImage(video, 0, 0);
    ctx.restore();
    const pixels = ctx.getImageData(0, 0, size, size).data;
    const painted = (x, y) => pixels[(y * size + x) * 4 + 3] > 0;
    const wide = painted(size - 2, 2) && !painted(2, size - 2);
    const tall = painted(2, size - 2) && !painted(size - 2, 2);
    if (wide) return { w: big, h: small };
    if (tall) return { w: small, h: big };
    return null;
  } catch {
    return null;
  }
}

/**
 * Decide whether the raw stream is already a proper portrait recording or
 * whether it must be redrawn through a canvas: whole portrait picture when
 * only the track metadata lies, or a centred 9:16 crop for a truly wide frame.
 */
export function planPortraitRecording(liveVideo, stream, { mirror = false } = {}) {
  const raw = { stream, stop: () => {}, reason: 'raw' };
  const track = stream?.getVideoTracks?.()[0];
  const settings = track?.getSettings?.();
  if (!settings?.width || !settings?.height) return raw;
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return raw;

  const drawn = measureDrawnFrame(liveVideo, settings.width, settings.height) || {
    w: settings.width,
    h: settings.height,
  };
  const pictureLandscape = drawn.w > drawn.h;
  const trackLandscape = settings.width > settings.height;
  let plan = null;
  if (!pictureLandscape && trackLandscape) {
    plan = { W: drawn.w, H: drawn.h, sx: 0, sy: 0, sw: drawn.w, sh: drawn.h, reason: 'canvas-whole' };
  } else if (pictureLandscape) {
    const cropW = Math.round((drawn.h * 9) / 16);
    plan = {
      W: cropW,
      H: drawn.h,
      sx: Math.max(0, Math.round((drawn.w - cropW) / 2)),
      sy: 0,
      sw: cropW,
      sh: drawn.h,
      reason: 'canvas-crop',
    };
  }
  if (!plan) return raw;

  try {
    const scale = Math.min(1, MAX_CANVAS_HEIGHT / plan.H);
    const outW = Math.max(2, Math.round(plan.W * scale));
    const outH = Math.max(2, Math.round(plan.H * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return raw;
    let loop = null;
    const draw = () => {
      ctx.save();
      if (mirror) {
        ctx.translate(outW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(liveVideo, plan.sx, plan.sy, plan.sw, plan.sh, 0, 0, outW, outH);
      ctx.restore();
      loop = requestAnimationFrame(draw);
    };
    draw();
    const captured = canvas.captureStream(30);
    const canvasTrack = captured.getVideoTracks()[0];
    return {
      stream: new MediaStream([canvasTrack, ...stream.getAudioTracks()]),
      stop: () => {
        if (loop != null) cancelAnimationFrame(loop);
        loop = null;
        canvasTrack.stop();
      },
      reason: plan.reason,
      width: outW,
      height: outH,
    };
  } catch {
    return raw;
  }
}
