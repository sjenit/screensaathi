// Screenshot encoding for `frame` messages: JPEG, at most 1280 px wide.

export const MAX_FRAME_WIDTH = 1280;
const JPEG_QUALITY = 0.6;

export function stripDataUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

export function fitWidth(width: number, height: number, maxWidth = MAX_FRAME_WIDTH): { width: number; height: number } {
  if (width <= maxWidth) return { width, height };
  return { width: maxWidth, height: Math.round((height * maxWidth) / width) };
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

/** captureVisibleTab returns device pixels (2x on Retina); downscale when needed. */
export async function dataUrlToJpegBase64(dataUrl: string): Promise<string> {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  try {
    const size = fitWidth(bitmap.width, bitmap.height);
    if (size.width === bitmap.width) return stripDataUrl(dataUrl);
    const canvas = new OffscreenCanvas(size.width, size.height);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, size.width, size.height);
    return blobToBase64(await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY }));
  } finally {
    bitmap.close();
  }
}
