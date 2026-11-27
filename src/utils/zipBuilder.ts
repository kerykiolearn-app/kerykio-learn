/**
 * Lekki generator poprawnych plików ZIP w czystym TypeScript (Store mode, bez zewnętrznych zależności).
 * Kompatybilny z Microsoft Office (Word, Excel, PowerPoint), LibreOffice i Google Docs.
 */

// Tablica CRC32
const crcTable: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ data[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  content: string | Uint8Array;
}

export function buildZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const fileRecords: Array<{
    nameBytes: Uint8Array;
    dataBytes: Uint8Array;
    crc: number;
    offset: number;
  }> = [];

  const parts: Uint8Array[] = [];
  let currentOffset = 0;

  // 1. Zapis nagłówków lokalnych i danych plików
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const crc = computeCrc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(localHeader.buffer);

    // Sygnatura Local File Header: 0x04034b50
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true); // Wersja
    view.setUint16(6, 0x0800, true); // Flaga: UTF-8
    view.setUint16(8, 0, true); // Kompresja: 0 (Store)
    view.setUint16(10, 0x4980, true); // Czas
    view.setUint16(12, 0x546b, true); // Data
    view.setUint32(14, crc, true); // CRC32
    view.setUint32(18, dataBytes.length, true); // Rozmiar skompresowany
    view.setUint32(22, dataBytes.length, true); // Rozmiar nieskompresowany
    view.setUint16(26, nameBytes.length, true); // Długość nazwy
    view.setUint16(28, 0, true); // Długość pola dodatkowego

    localHeader.set(nameBytes, 30);

    fileRecords.push({
      nameBytes,
      dataBytes,
      crc,
      offset: currentOffset
    });

    parts.push(localHeader);
    parts.push(dataBytes);
    currentOffset += localHeader.length + dataBytes.length;
  }

  // 2. Central Directory
  const centralDirectoryOffset = currentOffset;
  let centralDirectorySize = 0;

  for (const record of fileRecords) {
    const cdHeader = new Uint8Array(46 + record.nameBytes.length);
    const view = new DataView(cdHeader.buffer);

    // Sygnatura Central Directory: 0x02014b50
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 20, true);
    view.setUint16(8, 0x0800, true); // UTF-8
    view.setUint16(10, 0, true); // Store
    view.setUint16(12, 0x4980, true);
    view.setUint16(14, 0x546b, true);
    view.setUint32(16, record.crc, true);
    view.setUint32(20, record.dataBytes.length, true);
    view.setUint32(24, record.dataBytes.length, true);
    view.setUint16(28, record.nameBytes.length, true);
    view.setUint16(30, 0, true);
    view.setUint16(32, 0, true);
    view.setUint16(34, 0, true);
    view.setUint16(36, 0, true);
    view.setUint32(38, 0, true);
    view.setUint32(42, record.offset, true);

    cdHeader.set(record.nameBytes, 46);
    parts.push(cdHeader);
    centralDirectorySize += cdHeader.length;
  }

  // 3. End of Central Directory Record (EOCD: 0x06054b50)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, fileRecords.length, true);
  eocdView.setUint16(10, fileRecords.length, true);
  eocdView.setUint32(12, centralDirectorySize, true);
  eocdView.setUint32(16, centralDirectoryOffset, true);
  eocdView.setUint16(20, 0, true);
  parts.push(eocd);

  // Połączenie w jeden bufor
  const totalLength = parts.reduce((acc, p) => acc + p.length, 0);
  const result = new Uint8Array(totalLength);
  let writeOffset = 0;
  for (const part of parts) {
    result.set(part, writeOffset);
    writeOffset += part.length;
  }

  return result;
}
