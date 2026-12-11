import QRCode from 'qrcode';

export type WifiQrSecurity = 'WPA' | 'nopass';

const QR_OPTIONS: QRCode.QRCodeToDataURLOptions = {
  errorCorrectionLevel: 'Q',
  margin: 4,
  width: 512,
  color: {
    dark: '#101c32',
    light: '#ffffff',
  },
};

function escapeWifiField(value: string): string {
  return value.replace(/[\\;,:"]/g, '\\$&');
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function buildPortalQrPayload(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('L’URL publique du portail n’est pas valide.');
  }
  if (
    url.protocol !== 'https:' ||
    !url.hostname ||
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.localhost') ||
    url.hostname.endsWith('.local') ||
    /^[\d.]+$/.test(url.hostname) ||
    url.hostname.startsWith('[') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['/', '/portal'].includes(url.pathname.replace(/\/$/, '') || '/')
  ) {
    throw new Error('Le QR du portail exige une URL HTTPS publique sans paramètres.');
  }
  return url.toString();
}

export function buildWifiQrPayload(
  ssid: string,
  security: WifiQrSecurity,
  password: string,
): string {
  const normalizedSsid = ssid.trim();
  if (!normalizedSsid || byteLength(normalizedSsid) > 32) {
    throw new Error('Le SSID doit contenir entre 1 et 32 octets UTF-8.');
  }
  const passwordBytes = byteLength(password);
  const validWpaPassword =
    (passwordBytes >= 8 && passwordBytes <= 63) ||
    (passwordBytes === 64 && /^[\da-fA-F]{64}$/.test(password));
  if (security === 'WPA' && !validWpaPassword) {
    throw new Error('Pour WPA/WPA2, le mot de passe doit contenir de 8 à 63 octets.');
  }

  const escapedSsid = escapeWifiField(normalizedSsid);
  if (security === 'nopass') return `WIFI:T:nopass;S:${escapedSsid};H:false;;`;
  return `WIFI:T:WPA;S:${escapedSsid};P:${escapeWifiField(password)};H:false;;`;
}

export function createQrPngDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, QR_OPTIONS);
}
