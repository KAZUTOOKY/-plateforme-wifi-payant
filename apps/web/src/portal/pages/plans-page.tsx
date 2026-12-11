import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { EmptyState, LoadingState, PlanCard, PortalAlert, PortalButton } from '../components';
import { PortalApiError, getPublicPlans, type PublicPlan } from '../portal-api';

export function ActivePlanOffers({ compact = false }: { compact?: boolean }) {
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setPlans(await getPublicPlans());
    } catch (reason) {
      setError(reason instanceof PortalApiError ? reason.message : 'Impossible de charger les forfaits.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadPlans(); }, [loadPlans]);

  return (
    <section className={compact ? 'portal-offers portal-offers-compact' : 'portal-offers'}>
      {compact && <div className="portal-offers-heading"><p className="portal-eyebrow">OFFRES ACTIVES</p><h2>Choisissez votre forfait</h2></div>}
      {loading && <LoadingState>Chargement des forfaits…</LoadingState>}
      {error && <PortalAlert>{error}<br /><PortalButton className="portal-button-inline" onClick={() => void loadPlans()}>Réessayer</PortalButton></PortalAlert>}
      {!loading && !error && plans.length === 0 && (
        <EmptyState title="Aucun forfait disponible">Aucun forfait actif n’est proposé pour le moment. Revenez ultérieurement ou contactez l’assistance du réseau.</EmptyState>
      )}
      {!loading && !error && plans.length > 0 && (
        <>
          <div className="portal-plan-grid">
            {plans.map((plan) => <PlanCard key={plan.id} plan={plan} to={`/portal/checkout?planId=${encodeURIComponent(plan.id)}`} />)}
          </div>
          <p className="portal-data-note">Les forfaits présentés sont ceux actuellement actifs dans la configuration du réseau.</p>
        </>
      )}
    </section>
  );
}

export function PlansPage() {
  return (
    <section className="portal-page">
      <div className="portal-page-heading">
        <p className="portal-eyebrow">CHOISISSEZ VOTRE ACCÈS</p>
        <h1>Les forfaits disponibles</h1>
        <p className="portal-lead">Les offres et prix ci-dessous sont chargés depuis le serveur.</p>
      </div>
      <ActivePlanOffers />
      <Link className="portal-back-link" to="/portal">← Retour à l’accueil</Link>
    </section>
  );
}
