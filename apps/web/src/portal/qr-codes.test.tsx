// @vitest-environment node

import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { buildPortalQrPayload, buildWifiQrPayload } from './qr-codes';

async function decodeQrPayload(payload: string): Promise<string | null> {
  const png = await QRCode.toBuffer(payload, {
    errorCorrectionLevel: 'Q',
    margin: 4,
    width: 512,
  });
  const image = PNG.sync.read(png);
  const decoded = jsQR(
    new Uint8ClampedArray(image.data),
    image.width,
    image.height,
  );
  return decoded?.data ?? null;
}

describe('local QR code generation', () => {
  it('generates a decodable HTTPS portal QR code', async () => {
    const url = buildPortalQrPayload('https://wifi.example.test/portal');
    expect(await decodeQrPayload(url)).toBe(url);
  });

  it('generates decodable Wi-Fi QR codes with escaped credentials', async () => {
    const payload = buildWifiQrPayload('Cafe; WiFi', 'WPA', 'pass;word:123');
    expect(payload).toBe('WIFI:T:WPA;S:Cafe\\; WiFi;P:pass\\;word\\:123;H:false;;');
    expect(await decodeQrPayload(payload)).toBe(payload);
    expect(await decodeQrPayload(buildWifiQrPayload('Open, network', 'nopass', ''))).toBe(
      'WIFI:T:nopass;S:Open\\, network;H:false;;',
    );
  });

  it('rejects unsafe portal URLs and invalid Wi-Fi credentials', () => {
    expect(() => buildPortalQrPayload('http://localhost:5173/portal')).toThrow(/HTTPS publique/);
    expect(() => buildWifiQrPayload('réseau-avec-un-nom-beaucoup-trop-long-pour-le-standard-wifi', 'nopass', '')).toThrow(/32 octets/);
    expect(() => buildWifiQrPayload('Cafe', 'WPA', 'short')).toThrow(/8 à 63 octets/);
  });
});
