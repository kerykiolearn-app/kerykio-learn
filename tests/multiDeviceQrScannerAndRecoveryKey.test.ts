import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateQrCodeMatrix } from '../src/utils/qrCodeGenerator.ts';
import { decodeQrWithJsQr } from '../src/utils/qrScannerDecoder.ts';
import { extractClientPairingToken } from '../src/services/existingAccountConnect.ts';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('QR Scanner (1/3): Leniwy dekoder jsQR bezbłędnie odczytuje wygenerowany lokalny kod QR parowania', async () => {
  const pairingToken = 'kqp_abcdef0123456789abcdef0123456789abcdef01';
  const pairingUrl = `https://192.168.0.69:5173/?pair=${pairingToken}`;
  const matrix = generateQrCodeMatrix(pairingUrl);

  const scale = 6;
  const quiet = 4;
  const width = (matrix.size + quiet * 2) * scale;
  const height = width;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // Białe tło ze strefą ciszy
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255;
    rgba[i + 1] = 255;
    rgba[i + 2] = 255;
    rgba[i + 3] = 255;
  }

  for (let row = 0; row < matrix.size; row += 1) {
    for (let col = 0; col < matrix.size; col += 1) {
      if (!matrix.modules[row][col]) continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const px = (col + quiet) * scale + dx;
          const py = (row + quiet) * scale + dy;
          const idx = (py * width + px) * 4;
          rgba[idx] = 15;
          rgba[idx + 1] = 23;
          rgba[idx + 2] = 42;
          rgba[idx + 3] = 255;
        }
      }
    }
  }

  const decoded = await decodeQrWithJsQr(rgba, width, height);
  assert.equal(decoded, pairingUrl);
  assert.equal(extractClientPairingToken(decoded!), pairingToken);
  assert.equal(extractClientPairingToken('https://example.com/random-qr'), '');
});

test('QR Scanner (2/3): Aparat działa wyłącznie wewnątrz aplikacji, ładowany na żądanie i z dostępem po wylogowaniu', () => {
  const scannerCode = readWorkspaceFile('src/components/auth/QrCameraScanner.tsx');
  const decoderCode = readWorkspaceFile('src/utils/qrScannerDecoder.ts');
  const onboardingCode = readWorkspaceFile('src/components/profile/OnboardingModal.tsx');
  const qrPanelCode = readWorkspaceFile('src/components/profile/QrPairingPanel.tsx');
  const devicesPanelCode = readWorkspaceFile('src/components/profile/ConnectedDevicesPanel.tsx');

  // Skaner wewnętrzny ładowany leniwie, bez przekierowań na zewnętrzne aplikacje i z pełnym zatrzymywaniem kamery
  assert.ok(onboardingCode.includes("React.lazy(() => import('../auth/QrCameraScanner'))"));
  assert.ok(onboardingCode.includes('open-qr-camera-btn'));
  assert.ok(onboardingCode.includes('initialAutoScanQr'));
  assert.ok(scannerCode.includes("facingMode: { ideal: facingMode }"));
  assert.ok(scannerCode.includes('track.stop()'));
  assert.ok(scannerCode.includes('rounded-[28px]'));
  assert.ok(!scannerCode.includes('intent://') && !scannerCode.includes('lens.google.com'));

  // Natywny BarcodeDetector z dynamicznym fallbackiem jsqr
  assert.ok(decoderCode.includes('BarcodeDetector'));
  assert.ok(decoderCode.includes("import('jsqr')"));

  // Dostępność skanera po wylogowaniu / bez aktywnej sesji w Profilu i Ustawieniach Bezpieczeństwa
  assert.ok(qrPanelCode.includes('qr-panel-scan-camera-btn'));
  assert.ok(qrPanelCode.includes("onOpenExistingAccount('qr', { autoScanQr: true })"));
  assert.ok(devicesPanelCode.includes("onOpenExistingAccount('qr', { autoScanQr: true })"));

  // Wyśrodkowane overlaye (aparat QR + oczekiwanie na zatwierdzenie na obu urządzeniach) i ponawianie fetch
  assert.ok(scannerCode.includes('createPortal') && scannerCode.includes('fixed inset-0'));
  assert.ok(onboardingCode.includes('qr-awaiting-approval-overlay') && onboardingCode.includes('fixed inset-0'));
  assert.ok(qrPanelCode.includes('qr-owner-approval-overlay') && qrPanelCode.includes('fixed inset-0'));
  const authServiceCode = readWorkspaceFile('src/services/authService.ts');
  assert.ok(authServiceCode.includes("fetchWithTransientRetry('/api/auth/pairing/create'"));
});

test('Recovery Key (3/3): Nowy Klucz Odzyskiwania ma jednorazowe oczko, jednorazowe kopiowanie i pobieranie pliku .txt z natychmiastowym czyszczeniem', () => {
  const devicesPanelCode = readWorkspaceFile('src/components/profile/ConnectedDevicesPanel.tsx');

  assert.ok(devicesPanelCode.includes('KREC-••••-••••-••••-••••'));
  assert.ok(devicesPanelCode.includes('recovery-key-eye-btn'));
  assert.ok(devicesPanelCode.includes('recovery-key-copy-once-btn'));
  assert.ok(devicesPanelCode.includes('recovery-key-download-once-btn'));
  assert.ok(devicesPanelCode.includes('recovery-key-consumed-notice'));
  assert.ok(devicesPanelCode.includes("consumeOneTimeRecoveryKey('peeked')"));
  assert.ok(devicesPanelCode.includes("consumeOneTimeRecoveryKey('copied')"));
  assert.ok(devicesPanelCode.includes("consumeOneTimeRecoveryKey('downloaded')"));
  assert.ok(devicesPanelCode.includes('authService.clearLastIssuedRecoveryKey()'));
  assert.ok(devicesPanelCode.includes('URL.revokeObjectURL(url)'));
});
