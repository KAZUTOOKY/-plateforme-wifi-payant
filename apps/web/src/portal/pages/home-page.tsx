import { Link } from 'react-router';
import { usePortalRuntime } from '../portal-runtime';
import { ActivePlanOffers } from './plans-page';

export function PortalHomePage() {
  const {
    configurationError,
    redirectContext,
    redirectContextError,
    redirectContextLoading,
  } = usePortalRuntime();

  return (
    <div className="portal-page">
      <section className="portal-hero">
        <div className="portal-hero-copy">
          <p className="portal-eyebrow">ACCÈS WI-FI À LA DEMANDE</p>
          <h1>Votre connexion,<br /><span>à votre rythme.</span></h1>
          <p className="portal-lead">
            Choisissez un forfait adapté à vos besoins. Les tarifs et durées proposés sont ceux configurés pour ce réseau.
          </p>
          <div className="portal-hero-actions">
            <Link className="portal-button portal-button-primary" to="/portal/plans">Voir les forfaits <span aria-hidden="true">→</span></Link>
            <Link className="portal-button portal-button-secondary" to="/portal/help">Comment ça marche ?</Link>
          </div>
          <p className="portal-availability">
            <span className="portal-availability-dot" aria-hidden="true" />
            La disponibilité du réseau ne peut pas être confirmée par ce portail.
          </p>
        </div>
        <aside className="portal-hero-card" aria-label="Informations sur l’accès">
          <div className="portal-hero-card-icon" aria-hidden="true">Wi-Fi</div>
          <p className="portal-eyebrow">SIMPLE ET TRANSPARENT</p>
          <h2>Comment obtenir votre accès</h2>
          <ol className="portal-steps">
            <li><span>01</span>Choisissez un forfait</li>
            <li><span>02</span>Consultez les options de paiement</li>
            <li><span>03</span>Suivez l’état de votre accès</li>
          </ol>
          <p className="portal-card-note">Le paiement et l’activation sont présentés en simulation à cette étape.</p>
        </aside>
      </section>
      <section className="portal-home-note">
        <span className="portal-note-icon" aria-hidden="true">i</span>
        <p>Ouvrir cette page ne signifie pas que vous êtes connecté à Internet. L’accès ne peut être confirmé qu’après une intégration réelle du réseau.</p>
      </section>
      {configurationError && <p className="portal-alert portal-alert-error" role="alert">{configurationError}</p>}
      {redirectContextLoading && <p className="portal-loading" role="status">Validation du contexte Hotspot simulé…</p>}
      {redirectContextError && <p className="portal-alert portal-alert-error" role="alert">{redirectContextError} Aucune redirection ni autorisation réseau n’a été effectuée.</p>}
      {redirectContext && (
        <section className="portal-context-card" aria-label="Contexte de redirection">
          <p className="portal-eyebrow">CONTEXTE HOTSPOT — SIMULATION NON VÉRIFIÉE</p>
          <p>
            Réseau : <strong>{redirectContext.networkName}</strong>
            {redirectContext.networkId && <> · Identifiant reçu : <code>{redirectContext.networkId}</code>{redirectContext.networkIdMatchesConfiguration ? ' (correspond à la configuration)' : ' (non vérifié)'}</>}
          </p>
          {redirectContext.routerId && <p>Routeur déclaré : <code>{redirectContext.routerId}</code> (non authentifié)</p>}
          {redirectContext.clientIp && <p>Adresse IP déclarée : <code>{redirectContext.clientIp}</code> (non vérifiée)</p>}
          {redirectContext.deviceIdentifierReceived && <p>Un identifiant technique a été reçu, mais il n’est utilisé ni comme preuve d’identité ni pour une autorisation.</p>}
          {redirectContext.returnUrlValidated && <p>URL de retour autorisée par le serveur : <code>{new URL(redirectContext.returnUrlValidated).origin}</code>. Aucune redirection automatique n’est faite.</p>}
        </section>
      )}
      <section className="portal-benefits" aria-label="Informations importantes">
        <article><span aria-hidden="true">◷</span><h2>Temps maîtrisé</h2><p>Le temps restant dépend de l’état communiqué par le serveur.</p></article>
        <article><span aria-hidden="true">▣</span><h2>Un appareil</h2><p>Chaque forfait est prévu pour un appareil associé.</p></article>
        <article><span aria-hidden="true">?</span><h2>Besoin d’aide ?</h2><p><Link to="/portal/help">Consultez les réponses aux questions fréquentes.</Link></p></article>
      </section>
      <ActivePlanOffers compact />
      <section className="portal-captive-fallback">
        <p>Si le mini-navigateur Wi-Fi empêche de poursuivre, ouvrez ce portail dans votre navigateur habituel.</p>
        <a
          href={`${window.location.origin}/portal`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Ouvrir dans le navigateur habituel
        </a>
        <p>Si l’ouverture est bloquée, copiez l’adresse publique communiquée sur place. Ce lien ne transmet aucun paramètre Hotspot.</p>
      </section>
      <Link
        className="portal-simulation-link"
        to="/portal?networkId=demo-network&routerId=demo-router&clientIp=192.0.2.10&sessionId=demo-session&deviceId=demo-device"
      >
        Tester un contexte de redirection simulé
      </Link>
    </div>
  );
}
