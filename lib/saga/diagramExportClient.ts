'use client';

export interface PngRenderResult {
  blob: Blob;
  width: number;
  height: number;
  effectiveScale: number;
}

const MAX_CANVAS_EDGE = 12000;
const MAX_CANVAS_PIXELS = 48_000_000;

export function parseSvgDimensions(svg: string): { width: number; height: number } {
  const wMatch = svg.match(/\bwidth="(\d+(?:\.\d+)?)"/);
  const hMatch = svg.match(/\bheight="(\d+(?:\.\d+)?)"/);
  if (wMatch && hMatch) {
    const w = Math.max(1, Math.round(Number(wMatch[1])));
    const h = Math.max(1, Math.round(Number(hMatch[1])));
    if (Number.isFinite(w) && Number.isFinite(h)) {
      return { width: w, height: h };
    }
  }
  const vbMatch = svg.match(/\bviewBox="[^"]*?\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)"/);
  if (vbMatch) {
    const w = Math.max(1, Math.round(Number(vbMatch[1])));
    const h = Math.max(1, Math.round(Number(vbMatch[2])));
    if (Number.isFinite(w) && Number.isFinite(h)) {
      return { width: w, height: h };
    }
  }
  return { width: 1200, height: 800 };
}

export async function svgStringToPngBlob(
  svg: string,
  requestedScale: 2 | 3 = 2
): Promise<PngRenderResult> {
  const { width, height } = parseSvgDimensions(svg);

  // Protect against browser Canvas max dimension / memory failures on massive diagrams
  let effectiveScale: number = requestedScale;
  if (width * effectiveScale > MAX_CANVAS_EDGE) {
    effectiveScale = Math.min(effectiveScale, MAX_CANVAS_EDGE / width);
  }
  if (height * effectiveScale > MAX_CANVAS_EDGE) {
    effectiveScale = Math.min(effectiveScale, MAX_CANVAS_EDGE / height);
  }
  if (width * height * effectiveScale * effectiveScale > MAX_CANVAS_PIXELS) {
    effectiveScale = Math.min(
      effectiveScale,
      Math.sqrt(MAX_CANVAS_PIXELS / (width * height))
    );
  }
  effectiveScale = Math.max(1, Number(effectiveScale.toFixed(2)));

  const targetW = Math.max(1, Math.round(width * effectiveScale));
  const targetH = Math.max(1, Math.round(height * effectiveScale));

  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error('Failed to rasterize SVG into image'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable');
    }

    // Guarantee 100% solid pure white background on PNG output
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Canvas PNG export returned empty blob'));
          }
        },
        'image/png',
        1.0
      );
    });

    return {
      blob: pngBlob,
      width: targetW,
      height: targetH,
      effectiveScale,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadRawBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy (useful in restricted iframes)
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function copyPngBlobToClipboard(
  blob: Blob
): Promise<'copied' | 'unsupported'> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return 'unsupported';
  }
  try {
    const item = new ClipboardItem({ 'image/png': blob });
    await navigator.clipboard.write([item]);
    return 'copied';
  } catch {
    return 'unsupported';
  }
}
