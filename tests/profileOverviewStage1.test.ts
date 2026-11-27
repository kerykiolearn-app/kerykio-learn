import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AVATAR_CROP_VIEWPORT_SIZE,
  AVATAR_EXPORT_SIZE,
  computeAvatarCropGeometry,
  renderCroppedAvatarDataUrl
} from '../src/utils/avatarCrop.ts';

const assertClose = (actual: number, expected: number, epsilon = 1e-4) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
};

describe('Stage 1: Profile Overview & Avatar Crop Pipeline', () => {
  const originalDocument = (globalThis as any).document;
  const originalWindow = (globalThis as any).window;
  const originalLocalStorage = (globalThis as any).localStorage;

  afterEach(() => {
    if (originalDocument === undefined) delete (globalThis as any).document;
    else (globalThis as any).document = originalDocument;

    if (originalWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = originalWindow;

    if (originalLocalStorage === undefined) delete (globalThis as any).localStorage;
    else (globalThis as any).localStorage = originalLocalStorage;
  });

  it('preserves aspect ratio and centers square images (1000x1000) accurately', () => {
    const geom = computeAvatarCropGeometry(1000, 1000, AVATAR_CROP_VIEWPORT_SIZE, 1, { x: 0, y: 0 });
    assert.strictEqual(geom.baseWidth, 224);
    assert.strictEqual(geom.baseHeight, 224);
    assert.strictEqual(geom.maxOffsetX, 0);
    assert.strictEqual(geom.maxOffsetY, 0);
    assertClose(geom.focalPointX, 0.5);
    assertClose(geom.focalPointY, 0.5);
    assertClose(geom.sourceCropX, 0);
    assertClose(geom.sourceCropY, 0);
    assertClose(geom.sourceCropWidth, 1000);
    assertClose(geom.sourceCropHeight, 1000);
  });

  it('handles portrait images without distortion and clamps vertical crop positions', () => {
    const geomCentered = computeAvatarCropGeometry(900, 1800, 224, 1, { x: 0, y: 0 });
    assertClose(geomCentered.baseWidth, 224);
    assertClose(geomCentered.baseHeight, 448);
    assertClose(geomCentered.baseWidth / geomCentered.baseHeight, 900 / 1800);
    assert.strictEqual(geomCentered.maxOffsetX, 0);
    assertClose(geomCentered.maxOffsetY, 112);
    assertClose(geomCentered.sourceCropX, 0);
    assertClose(geomCentered.sourceCropY, 450);
    assertClose(geomCentered.sourceCropWidth, 900);
    assertClose(geomCentered.sourceCropHeight, 900);
    assertClose(geomCentered.focalPointY, 0.5);

    const geomBottom = computeAvatarCropGeometry(900, 1800, 224, 1, { x: 400, y: -999 });
    assert.strictEqual(geomBottom.clampedOffsetX, 0);
    assertClose(geomBottom.clampedOffsetY, -112);
    assertClose(geomBottom.sourceCropY, 900);
    assertClose(geomBottom.focalPointY, 0.75);
  });

  it('handles landscape images across high (3840x1920) and low (160x80) resolutions', () => {
    const hiRes = computeAvatarCropGeometry(3840, 1920, 224, 1, { x: 112, y: 0 });
    assertClose(hiRes.baseHeight, 224);
    assertClose(hiRes.baseWidth, 448);
    assertClose(hiRes.clampedOffsetX, 112);
    assertClose(hiRes.sourceCropX, 0);
    assertClose(hiRes.sourceCropWidth, 1920);
    assertClose(hiRes.focalPointX, 0.25);

    const loRes = computeAvatarCropGeometry(160, 80, 224, 2, { x: -50, y: 20 });
    assertClose(loRes.scaledWidth / loRes.scaledHeight, 160 / 80);
    assert.ok(loRes.viewportLeft <= 0);
    assert.ok(loRes.viewportTop <= 0);
    assert.ok(loRes.viewportLeft + loRes.scaledWidth >= 224);
    assert.ok(loRes.viewportTop + loRes.scaledHeight >= 224);
  });

  it('matches DOM preview geometry 1:1 when rendering Canvas export', () => {
    const drawCalls: any[][] = [];
    (globalThis as any).document = {
      createElement: (tagName: string) => {
        if (tagName.toLowerCase() === 'canvas') {
          return {
            width: 0,
            height: 0,
            getContext: () => ({
              imageSmoothingEnabled: false,
              imageSmoothingQuality: 'low',
              drawImage: (...args: any[]) => drawCalls.push(args)
            }),
            toDataURL: () => 'data:image/png;base64,MOCK'
          };
        }
        return {};
      }
    };

    const fakeImg = { naturalWidth: 1920, naturalHeight: 1080 } as HTMLImageElement;
    const offset = { x: -64, y: 38 };
    const zoom = 1.65;
    const geom = computeAvatarCropGeometry(1920, 1080, AVATAR_CROP_VIEWPORT_SIZE, zoom, offset);

    const out = renderCroppedAvatarDataUrl(
      fakeImg,
      1920,
      1080,
      AVATAR_CROP_VIEWPORT_SIZE,
      zoom,
      offset,
      AVATAR_EXPORT_SIZE
    );

    assert.strictEqual(out, 'data:image/png;base64,MOCK');
    assert.strictEqual(drawCalls.length, 1);

    const scale = AVATAR_EXPORT_SIZE / AVATAR_CROP_VIEWPORT_SIZE;
    const [, dx, dy, dw, dh] = drawCalls[0];
    assertClose(dx, geom.viewportLeft * scale);
    assertClose(dy, geom.viewportTop * scale);
    assertClose(dw, geom.scaledWidth * scale);
    assertClose(dh, geom.scaledHeight * scale);
  });

  it('validates uploadAvatarDataUrl rejects invalid payloads and persists valid guest crops', async () => {
    const mem: Record<string, string> = {};
    const storageMock = {
      getItem: (k: string) => (k in mem ? mem[k] : null),
      setItem: (k: string, v: string) => { mem[k] = v; },
      removeItem: (k: string) => { delete mem[k]; }
    };
    (globalThis as any).window = { localStorage: storageMock };
    (globalThis as any).localStorage = storageMock;

    const { profileService } = await import('../src/services/profileService.ts');
    const bad = await profileService.uploadAvatarDataUrl('not-a-data-url');
    assert.strictEqual(bad.success, false);

    const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const good = await profileService.uploadAvatarDataUrl(samplePng, 'image/png');
    assert.strictEqual(good.success, true);
    assert.strictEqual(good.avatarUrl, samplePng);
    assert.strictEqual(profileService.getProfile().avatarUrl, samplePng);
  });

  it('ProfileView source removes Guest Mode pill, shows creation date + class/field/age order, and renders compact capsules', () => {
    const profileSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'),
      'utf8'
    );
    assert.ok(!profileSrc.includes("'Tryb Gościa'"), 'Guest Mode pill must be removed from ProfileView');
    assert.ok(profileSrc.includes('Konto utworzono:'), 'Account creation label must be present under user name');
    assert.ok(profileSrc.includes('[cleanGrade, cleanField, ageText]'), 'Meta line must order class • field • age');
    assert.ok(profileSrc.includes('Łączny czas nauki'));
    assert.ok(profileSrc.includes('W tym tygodniu'));
    assert.ok(profileSrc.includes('Sesje z Tutorem (tydz.)'));
    assert.ok(profileSrc.includes('Quizy i fiszki łącznie'));
    assert.ok(profileSrc.includes('Błędy (ten tydzień)'));
    assert.ok(profileSrc.includes('rounded-full smoked-liquid-glass'));
    assert.ok(profileSrc.includes('AVATAR_CROP_VIEWPORT_SIZE'));
    assert.ok(profileSrc.includes('renderCroppedAvatarDataUrl'));
  });
});
