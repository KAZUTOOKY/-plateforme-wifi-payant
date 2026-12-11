import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AccessPassStatus } from '@wifi/shared';
import { formatDateTime, formatDuration } from '../format';
import { LoadingState, PortalAlert, PortalButton } from '../components';
import { PortalApiError, getAccessSnapshot } from '../portal-api';
import type { AccessPassSnapshot } from '@wifi/shared';

const statusInfo = {
  READY: { title: 'En attente d’activation', description: 'Le forfait n’a pas encore de session active.', style: 'ready' },
  ACTIVE: { title: 'Connecté (état serveur)', description: 'Le serveur indique une session active. Cela ne confirme pas le fonctionnement d’un routeur.', style: 'active' },
  PAUSED: { title: 'En pause', description: 'Le temps restant est conservé par le serveur.', style: 'paused' },
  EXPIRED: { title: 'Forfait expiré', description: 'Le serveur indique que ce forfait a expiré.', style: 'expired' },
  REVOKED: { title: 'Accès suspendu', description: 'Le serveur indique que cet accès a été révoqué.', style: 'revoked' },
} as const;

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function SessionPage() {
  const [accessPassId, setAccessPassId] = useState('');
  const [snapshot, setSnapshot] = useState<AccessPassSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [previewStatus, setPreviewStatus] = useState<keyof typeof statusInfo | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSnapshot(null);
    setPreviewStatus(null);
    const id = accessPassId.trim();
    if (!isUuid(id)) {
      setError('Saisissez une référence d’accès valide.');
      return;
    }
    setLoading(true);
    try {
      setSnapshot(await getAccessSnapshot(id));
    } catch (reason) {
      setError(reason instanceof PortalApiError ? reason.message : 'Impossible de récupérer l’état de cet accès.');
    } finally {
      setLoading(false);
    }
  }

  const displayedStatus = snapshot?.status ?? previewStatus;
  const info = displayedStatus ? statusInfo[displayedStatus] : null;

  return (
    <section className="portal-page portal-narrow-page">
      <div className="portal-page-heading">
        <p className="portal-eyebrow">SUIVI DE VOTRE ACCÈS</p>
        <h1>État de connexion</h1>
        <p className="portal-lead">Le temps restant est lu depuis le serveur; l’horloge de votre navigateur ne fait pas foi.</p>
      </div>
      <PortalAlert variant="info">La consultation réelle disponible actuellement est une simulation de développement. Aucun routeur n’est interrogé.</PortalAlert>
      <form className="portal-session-form" onSubmit={(event) => void handleSubmit(event)}>
        <label htmlFor="access-pass-id">Référence de l’accès</label>
        <p id="access-pass-hint">Saisissez l’identifiant d’accès fourni par le système.</p>
        <input
          id="access-pass-id"
          name="accessPassId"
          value={accessPassId}
          onChange={(event) => setAccessPassId(event.target.value)}
          autoComplete="off"
          aria-describedby="access-pass-hint"
          placeholder="Identifiant de l’accès"
        />
        <PortalButton className="portal-button-primary" type="submit" disabled={loading}>
          {loading ? 'Recherche…' : 'Consulter mon accès'}
        </PortalButton>
      </form>
      {loading && <LoadingState>Récupération de l’état auprès du serveur…</LoadingState>}
      {error && <PortalAlert>{error}</PortalAlert>}
      {snapshot && info && (
        <article className="portal-session-card">
          <div className="portal-session-status">
            <span className={`portal-state-indicator portal-state-${info.style}`} aria-hidden="true" />
            <div><p className="portal-eyebrow">ÉTAT COMMUNIQUÉ PAR LE SERVEUR</p><h2>{info.title}</h2></div>
          </div>
          <p className="portal-session-description">{info.description}</p>
          <dl className="portal-session-facts">
            <div><dt>Temps initial acheté</dt><dd>{formatDuration(snapshot.initialSeconds)}</dd></div>
            <div><dt>Temps restant (dernière réponse)</dt><dd>{formatDuration(snapshot.remainingSeconds)}</dd></div>
            <div><dt>Session active depuis</dt><dd>{snapshot.status === AccessPassStatus.ACTIVE ? formatDateTime(snapshot.sessionStartedAt) : 'Aucune session active'}</dd></div>
            <div><dt>Appareil associé</dt><dd>{snapshot.deviceBindingStatus === 'ACTIVE' ? 'Associé (identifiant masqué)' : snapshot.deviceBindingStatus === 'REVOKED' ? 'Association révoquée' : 'Aucun appareil associé'}</dd></div>
            <div><dt>Dernière mise à jour</dt><dd>{formatDateTime(snapshot.remainingSecondsAt)}</dd></div>
          </dl>
          <p className="portal-demo-disclaimer">Le temps affiché est une réponse serveur à l’instant indiqué. Cette page ne le décrémente pas localement.</p>
        </article>
      )}
      {!snapshot && !loading && (
        <section className="portal-preview">
          <p className="portal-eyebrow">APERÇU VISUEL UNIQUEMENT</p>
          <h2>Voir les états possibles</h2>
          <p>Ces exemples locaux ne représentent aucun forfait réel.</p>
          <div className="portal-preview-options">
            {(Object.keys(statusInfo) as Array<keyof typeof statusInfo>).map((status) => (
              <PortalButton
                key={status}
                className={previewStatus === status ? 'portal-button-primary' : 'portal-button-secondary'}
                aria-pressed={previewStatus === status}
                onClick={() => { setPreviewStatus(status); setError(''); }}
              >
                {statusInfo[status].title}
              </PortalButton>
            ))}
          </div>
          {info && (
            <div className="portal-preview-result">
              <span className={`portal-state-indicator portal-state-${info.style}`} aria-hidden="true" />
              <strong>{info.title}</strong>
              <p>{info.description} Les données du forfait ne sont pas disponibles dans cet aperçu.</p>
            </div>
          )}
        </section>
      )}
      <Link className="portal-back-link" to="/portal/plans">← Voir les forfaits</Link>
    </section>
  );
}
