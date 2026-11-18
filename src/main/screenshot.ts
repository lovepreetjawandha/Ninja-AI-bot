import { desktopCapturer, nativeImage, screen } from 'electron';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  devicePixelRatio: number;
}

export async function capturePrimaryDisplayPng(): Promise<{ dataUrl: string; width: number; height: number }> {
  const display = screen.getPrimaryDisplay();
  const scaleFactor = display.scaleFactor || 1;
  const width = Math.round(display.bounds.width * scaleFactor);
  const height = Math.round(display.bounds.height * scaleFactor);

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height },
  });

  const primarySource =
    sources.find((s) => s.display_id === String(display.id)) ?? sources[0];

  if (!primarySource) {
    throw new Error('No display source available for screen capture.');
  }

  return {
    dataUrl: primarySource.thumbnail.toDataURL(),
    width,
    height,
  };
}

export function cropDataUrl(dataUrl: string, rect: CropRect): string {
  const img = nativeImage.createFromDataURL(dataUrl);
  const size = img.getSize();
  const dpr = rect.devicePixelRatio || 1;

  const x = Math.max(0, Math.min(size.width - 1, Math.round(rect.x * dpr)));
  const y = Math.max(0, Math.min(size.height - 1, Math.round(rect.y * dpr)));
  const width = Math.max(8, Math.min(size.width - x, Math.round(rect.width * dpr)));
  const height = Math.max(8, Math.min(size.height - y, Math.round(rect.height * dpr)));

  const cropped = img.crop({ x, y, width, height });
  return cropped.toDataURL();
}
