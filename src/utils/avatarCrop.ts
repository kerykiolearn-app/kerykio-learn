export const AVATAR_CROP_VIEWPORT_SIZE = 224;
export const AVATAR_EXPORT_SIZE = 400;

export interface AvatarCropOffset {
  x: number;
  y: number;
}

export interface AvatarCropGeometry {
  naturalWidth: number;
  naturalHeight: number;
  viewportSize: number;
  zoom: number;
  baseWidth: number;
  baseHeight: number;
  scaledWidth: number;
  scaledHeight: number;
  maxOffsetX: number;
  maxOffsetY: number;
  clampedOffsetX: number;
  clampedOffsetY: number;
  /** Lewy górny róg przeskalowanego obrazu we współrzędnych viewportu [0..viewportSize] */
  viewportLeft: number;
  viewportTop: number;
  /** Prostokąt wycinka w pikselach źródłowego obrazu (naturalWidth × naturalHeight) */
  sourceCropX: number;
  sourceCropY: number;
  sourceCropWidth: number;
  sourceCropHeight: number;
  /** Znormalizowany punkt skupienia (0..1) na obrazie źródłowym odpowiadający środkowi kadru */
  focalPointX: number;
  focalPointY: number;
}

/**
 * Oblicza spójną geometrię kadrowania (cover-fit + zoom + przesunięcie środka)
 * używaną identycznie przez podgląd DOM w modalu oraz eksport Canvas.
 */
export function computeAvatarCropGeometry(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number = AVATAR_CROP_VIEWPORT_SIZE,
  zoom: number = 1,
  offset: AvatarCropOffset = { x: 0, y: 0 }
): AvatarCropGeometry {
  const safeW = Number.isFinite(naturalWidth) && naturalWidth > 0 ? naturalWidth : viewportSize;
  const safeH = Number.isFinite(naturalHeight) && naturalHeight > 0 ? naturalHeight : viewportSize;
  const safeViewport = Number.isFinite(viewportSize) && viewportSize > 0 ? viewportSize : AVATAR_CROP_VIEWPORT_SIZE;
  const safeZoom = Number.isFinite(zoom) ? Math.min(3, Math.max(1, zoom)) : 1;

  // Dopasowanie cover-fit zachowujące oryginalne proporcje (aspect ratio) bez rozciągania
  const coverScale = Math.max(safeViewport / safeW, safeViewport / safeH);
  const baseWidth = safeW * coverScale;
  const baseHeight = safeH * coverScale;

  const scaledWidth = baseWidth * safeZoom;
  const scaledHeight = baseHeight * safeZoom;

  // Maksymalne przesunięcie gwarantujące, że obraz zawsze całkowicie wypełnia kadr bez pustych narożników
  const maxOffsetX = Math.max(0, (scaledWidth - safeViewport) / 2);
  const maxOffsetY = Math.max(0, (scaledHeight - safeViewport) / 2);

  const rawX = Number.isFinite(offset?.x) ? offset.x : 0;
  const rawY = Number.isFinite(offset?.y) ? offset.y : 0;

  const clampedOffsetX = Math.min(maxOffsetX, Math.max(-maxOffsetX, rawX));
  const clampedOffsetY = Math.min(maxOffsetY, Math.max(-maxOffsetY, rawY));

  const viewportLeft = safeViewport / 2 - scaledWidth / 2 + clampedOffsetX;
  const viewportTop = safeViewport / 2 - scaledHeight / 2 + clampedOffsetY;

  const sourceCropWidth = Math.min(safeW, (safeViewport / scaledWidth) * safeW);
  const sourceCropHeight = Math.min(safeH, (safeViewport / scaledHeight) * safeH);
  const sourceCropX = Math.min(
    Math.max(0, (-viewportLeft / scaledWidth) * safeW),
    Math.max(0, safeW - sourceCropWidth)
  );
  const sourceCropY = Math.min(
    Math.max(0, (-viewportTop / scaledHeight) * safeH),
    Math.max(0, safeH - sourceCropHeight)
  );

  const focalPointX = Math.min(1, Math.max(0, (sourceCropX + sourceCropWidth / 2) / safeW));
  const focalPointY = Math.min(1, Math.max(0, (sourceCropY + sourceCropHeight / 2) / safeH));

  return {
    naturalWidth: safeW,
    naturalHeight: safeH,
    viewportSize: safeViewport,
    zoom: safeZoom,
    baseWidth,
    baseHeight,
    scaledWidth,
    scaledHeight,
    maxOffsetX,
    maxOffsetY,
    clampedOffsetX,
    clampedOffsetY,
    viewportLeft,
    viewportTop,
    sourceCropX,
    sourceCropY,
    sourceCropWidth,
    sourceCropHeight,
    focalPointX,
    focalPointY
  };
}

/**
 * Renderuje wykadrowany kwadrat awatara na Canvas dokładnie według parametrów
 * podglądu DOM (`viewportLeft`, `viewportTop`, `scaledWidth`, `scaledHeight`),
 * dzięki czemu okrągły komponent `<UserAvatar />` wyświetla identyczny wycinek w każdym miejscu aplikacji.
 */
export function renderCroppedAvatarDataUrl(
  img: HTMLImageElement,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number = AVATAR_CROP_VIEWPORT_SIZE,
  zoom: number = 1,
  offset: AvatarCropOffset = { x: 0, y: 0 },
  outputSize: number = AVATAR_EXPORT_SIZE
): string {
  const geom = computeAvatarCropGeometry(naturalWidth, naturalHeight, viewportSize, zoom, offset);

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Nie można zainicjalizować kontekstu Canvas 2D.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const outScale = outputSize / geom.viewportSize;
  const drawX = geom.viewportLeft * outScale;
  const drawY = geom.viewportTop * outScale;
  const drawW = geom.scaledWidth * outScale;
  const drawH = geom.scaledHeight * outScale;

  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  return canvas.toDataURL('image/png');
}
