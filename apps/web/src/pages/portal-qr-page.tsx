import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError, getPortalAdminConfiguration, type PortalAdminConfiguration } from '../api';
import {
  buildPortalQrPayload,
  buildWifiQrPayload,
  createQrPngDataUrl,
  type WifiQrSecurity,
} from '../portal/qr-codes';
import { PortalAlert } from '../portal/components';

function printQr(kind: 'portal' | 'wifi') {
  document.body.dataset.qrPrint = kind;
  const reset = () => {
    delete document.body.dataset.qrPrint;
    window.removeEventListener('afterprint', reset);
  };
  window.addEventListener('afterprint', reset, { once: true });
  window.print();
  window.setTimeout(reset, 1_000);
}

export function PortalQrPage() {
  const [configuration, setConfiguration] = useState<PortalAdminConfiguration | null>(null);
  const [loading, setLoading] = useState(true);
  const [configurationError, setConfigurationError] = useState('');
  const [portalQr, setPortalQr] = useState('');
  const [portalQrError, setPortalQrError] = useState('');
  const [ssid, setSsid] = useState('');
  const [security, setSecurity] = useState<WifiQrSecurity>('WPA');
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [wifiQr, setWifiQr] = useState('');
  const [wifiPayload, setWifiPayload] = useState('');
  const [wifiError, setWifiError] = useState('');
  const [generatingWifiQr, setGeneratingWifiQr] = useState(false);

  useEffect(() => {
    let active = true;
    void getPortalAdminConfiguration()
      .then((result) => {
        if (active) {
          setConfiguration(result);
          setSsid(result.ssid ?? '');
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setConfigurationError(
            reason instanceof ApiError
              ? reason.message
              : 'Impossible de charger la configuration du portail.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!configuration?.publicPortalUrl) {
      setPortalQr('');
      setPortalQrError('');
      return;
    }

    let active = true;
    setPortalQr('');
    setPortalQrError('');
    try {
      const payload = buildPortalQrPayload(configuration.publicPortalUrl);
      void createQrPngDataUrl(payload)
        .then((dataUrl) => {
          if (active) setPortalQr(dataUrl);
        })
        .catch(() => {
          if (active) setPortalQrError('Le QR du portail n’a pas pu être généré.');
        });
    } catch (reason) {
      setPortalQrError(reason instanceof Error ? reason.message : 'URL publique invalide.');
    }
    return () => { active = false; };
  }, [configuration?.publicPortalUrl]);

  async function handleWifiQrSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWifiError('');
    setWifiQr('');
    setWifiPayload('');
    if (!confirmed) {
      setWifiError('Confirmez que vous êtes autorisé à encoder ces paramètres Wi-Fi.');
      return;
    }

    setGeneratingWifiQr(true);
    try {
      const payload = buildWifiQrPayload(ssid, security, password);
      const dataUrl = await createQrPngDataUrl(payload);
      setWifiPayload(payload);
      setWifiQr(dataUrl);
    } catch (reason) {
      setWifiError(reason instanceof Error ? reason.message : 'Le QR Wi-Fi n’a pas pu être généré.');
    } finally {
      setGeneratingWifiQr(false);
    }
  }

  function invalidateWifiQr() {
    setWifiQr('');
    setWifiPayload('');
    setWifiError('');
    setConfirmed(false);
  }

  function clearWifiQr() {
    invalidateWifiQr();
    setPassword('');
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <a className="wordmark" href="/">WIFI<span>PAYANT</span></a>
        <Link className="text-button portal-qr-back" to="/">Retour au tableau de bord</Link>
      </header>
      <section className="dashboard-content portal-qr-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">OUTILS DE L’EXPLOITANT</p>
            <h1>QR codes du portail</h1>
            <p className="muted">Création locale. Aucun mot de passe Wi-Fi n’est envoyé au serveur.</p>
          </div>
          <span className="role-pill">SIMULATION</span>
        </div>

        {loading && <p className="loading-state" role="status">Chargement de la configuration…</p>}
        {configurationError && <p className="form-error" role="alert">{configurationError}</p>}
        {configuration && (
          <>
            <div className="simulation-banner" role="status">
              <span className="simulation-dot" />
              <div><strong>MODE SIMULATION</strong><p>Aucun routeur réel n’est connecté; la génération du QR ne l’authentifie pas.</p></div>
            </div>

            <div className="portal-qr-grid">
              <section className="portal-qr-card">
                <p className="eyebrow">QR CODE PRINCIPAL</p>
                <h2>Ouvrir le portail public</h2>
                <p className="muted">Le QR est généré depuis l’URL HTTPS configurée côté serveur. Aucune adresse provisoire n’est utilisée.</p>
                {configuration.publicPortalUrl ? (
                  <>
                    <p className="portal-qr-payload"><strong>Contenu vérifiable</strong><code>{configuration.publicPortalUrl}</code></p>
                    {portalQrError && <p className="form-error" role="alert">{portalQrError}</p>}
                    {!portalQr && !portalQrError && <p className="loading-state" role="status">Génération locale du QR…</p>}
                    {portalQr && (
                      <div className="portal-qr-result qr-print-area" data-qr-kind="portal">
                        <img src={portalQr} alt="QR code du portail public" />
                        <a className="primary-button portal-qr-download" href={portalQr} download="portail-wifi.png">Télécharger le PNG</a>
                        <button className="text-button portal-qr-print" type="button" onClick={() => printQr('portal')}>Imprimer</button>
                      </div>
                    )}
                  </>
                ) : (
                  <PortalAlert variant="info">Domaine public non configuré. Définissez `PORTAL_PUBLIC_URL` avec une URL HTTPS publique pour générer le QR.</PortalAlert>
                )}
              </section>

              <section className="portal-qr-card">
                <p className="eyebrow">QR CODE WI-FI DISTINCT</p>
                <h2>Rejoindre le réseau</h2>
                <p className="muted">Saisissez les paramètres que vous êtes autorisé à publier. Ils restent uniquement dans cette page.</p>
                <form className="portal-qr-form" onSubmit={(event) => void handleWifiQrSubmit(event)}>
                  <label htmlFor="wifi-ssid">Nom du réseau (SSID)</label>
                  <input id="wifi-ssid" value={ssid} onChange={(event) => { setSsid(event.target.value); invalidateWifiQr(); }} maxLength={32} autoComplete="off" required />
                  <label htmlFor="wifi-security">Sécurité Wi-Fi</label>
                  <select id="wifi-security" value={security} onChange={(event) => { const nextSecurity = event.target.value === 'nopass' ? 'nopass' : 'WPA'; setSecurity(nextSecurity); if (nextSecurity === 'nopass') setPassword(''); invalidateWifiQr(); }}>
                    <option value="WPA">WPA / WPA2 (mot de passe requis)</option>
                    <option value="nopass">Réseau ouvert (sans mot de passe)</option>
                  </select>
                  {security === 'WPA' && (
                    <>
                      <label htmlFor="wifi-password">Mot de passe Wi-Fi</label>
                      <input
                        id="wifi-password"
                        type="password"
                        value={password}
                        onChange={(event) => { setPassword(event.target.value); invalidateWifiQr(); }}
                        autoComplete="new-password"
                        required
                      />
                    </>
                  )}
                  <label className="portal-qr-consent">
                    <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
                    <span>Je confirme être autorisé à publier ces paramètres dans un QR code.</span>
                  </label>
                  {wifiError && <p className="form-error" role="alert">{wifiError}</p>}
                  <button className="primary-button" type="submit" disabled={generatingWifiQr || !confirmed}>
                    {generatingWifiQr ? 'Génération…' : 'Générer le QR Wi-Fi'}
                  </button>
                </form>
                {wifiQr && (
                  <div className="portal-qr-result qr-print-area" data-qr-kind="wifi">
                    <img src={wifiQr} alt="QR code pour rejoindre le réseau Wi-Fi" />
                    <details className="portal-qr-payload">
                      <summary>Vérifier le contenu encodé</summary>
                      <code>{wifiPayload}</code>
                    </details>
                    <p className="muted">Le QR contient des informations de connexion. Ne l’affichez et ne le partagez qu’avec l’autorisation requise.</p>
                    <a className="primary-button portal-qr-download" href={wifiQr} download="wifi-reseau.png">Télécharger le PNG</a>
                    <button className="text-button portal-qr-print" type="button" onClick={() => printQr('wifi')}>Imprimer</button>
                    <button className="text-button portal-qr-clear" type="button" onClick={clearWifiQr}>Effacer le QR et la confirmation</button>
                  </div>
                )}
              </section>
            </div>

            <section className="portal-qr-config">
              <h2>Configuration non secrète chargée</h2>
              <dl>
                <div><dt>Réseau</dt><dd>{configuration.networkName}</dd></div>
                <div><dt>SSID configuré</dt><dd>{configuration.ssid ?? 'Non renseigné'}</dd></div>
                <div><dt>Identifiant réseau</dt><dd>{configuration.networkId ?? 'Non renseigné'}</dd></div>
                <div><dt>Routeur déclaré</dt><dd>{configuration.routerId ?? 'Non renseigné'}</dd></div>
                <div><dt>Domaines Walled Garden à préparer</dt><dd>{configuration.walledGardenHosts.length ? configuration.walledGardenHosts.join(', ') : 'À configurer'}</dd></div>
                <div><dt>Origines de retour autorisées</dt><dd>{configuration.returnOrigins.length ? configuration.returnOrigins.join(', ') : 'Aucune'}</dd></div>
              </dl>
              <p className="muted">Aucun secret d’administration ni mot de passe n’est retourné par cette configuration.</p>
            </section>
          </>
        )}
      </section>
    </main>
  );
}
