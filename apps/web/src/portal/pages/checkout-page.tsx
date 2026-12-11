import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { LoadingState, PortalAlert, PortalButton } from '../components';
import { formatDuration, formatPrice } from '../format';
import { CustomerApiError, prepareCustomerPurchase } from '../customer-api';
import { PortalApiError, getPublicPlan, type PublicPlan } from '../portal-api';

export function CheckoutPage() {
  const [searchParams] = useSearchParams();
  const planId = searchParams.get('planId');
  const navigate = useNavigate();
  const [plan, setPlan] = useState<PublicPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [orderError, setOrderError] = useState('');
  const [signInRequired, setSignInRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitted = useRef(false);

  const loadPlan = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setPlan(planId ? await getPublicPlan(planId) : null);
    } catch (reason) {
      setError(reason instanceof PortalApiError ? reason.message : 'Impossible de vérifier ce forfait.');
    } finally {
      setLoading(false);
    }
  }, [planId]);

  useEffect(() => { void loadPlan(); }, [loadPlan]);

  async function continueToPayment() {
    if (!plan || !planId || submitted.current) return;
    submitted.current = true;
    setSubmitting(true);
    setOrderError('');
    setSignInRequired(false);
    try {
      const purchase = await prepareCustomerPurchase(planId);
      navigate(`/portal/payment?purchaseId=${encodeURIComponent(purchase.id)}`, { replace: true });
    } catch (reason) {
      submitted.current = false;
      if (reason instanceof CustomerApiError && reason.status === 401) {
        setSignInRequired(true);
        setOrderError('Connectez-vous pour préparer une commande. Aucun achat n’a été créé.');
      } else {
        setOrderError(
          reason instanceof CustomerApiError
            ? reason.message
            : 'Impossible de préparer la commande.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  const loginUrl = `/portal/account/login?returnTo=${encodeURIComponent(`/portal/checkout?planId=${planId ?? ''}`)}`;
  const validityStartLabel = plan?.validityStartRule === 'FIRST_CONNECTION'
    ? 'à la première connexion'
    : 'à la confirmation du paiement';

  return (
    <section className="portal-page portal-narrow-page">
      <div className="portal-page-heading">
        <p className="portal-eyebrow">VÉRIFIEZ VOTRE CHOIX</p>
        <h1>Récapitulatif</h1>
        <p className="portal-lead">Vérifiez les détails avant de poursuivre.</p>
      </div>
      {loading && <LoadingState>Vérification de la disponibilité du forfait…</LoadingState>}
      {error && <PortalAlert>{error}<br /><PortalButton className="portal-button-inline" onClick={() => void loadPlan()}>Réessayer</PortalButton></PortalAlert>}
      {!loading && !error && !plan && (
        <PortalAlert>Ce forfait n’est plus disponible ou n’existe pas. Aucun achat n’a été effectué.<br /><Link to="/portal/plans">Choisir un autre forfait</Link></PortalAlert>
      )}
      {!loading && !error && plan && (
        <>
          <article className="portal-summary-card">
            <div className="portal-summary-title"><div><p className="portal-eyebrow">VOTRE FORFAIT</p><h2>{plan.name}</h2></div><strong>{formatPrice(plan.price)}</strong></div>
            {plan.shortDescription && <p className="portal-plan-description">{plan.shortDescription}</p>}
            <dl className="portal-summary-facts">
              <div><dt>Temps acheté</dt><dd>{formatDuration(plan.durationSeconds)}</dd></div>
              <div><dt>Validité calendaire</dt><dd>{plan.validitySeconds === null ? 'Aucune échéance' : formatDuration(plan.validitySeconds)}</dd></div>
              {plan.validitySeconds !== null && <div><dt>Début de validité</dt><dd>{validityStartLabel}</dd></div>}
              <div><dt>Appareils inclus</dt><dd>1 appareil à la fois</dd></div>
            </dl>
            {plan.description && <p className="portal-plan-description">{plan.description}</p>}
            {plan.validitySeconds !== null && (
              <PortalAlert variant="info">
                Si la période calendaire expire, l’accès devient inutilisable même s’il reste du temps de connexion.
              </PortalAlert>
            )}
            {plan.conditions && <p className="portal-plan-description">{plan.conditions}</p>}
            <div className="portal-summary-total"><span>Total à payer</span><strong>{formatPrice(plan.price)}</strong></div>
          </article>
          <PortalAlert variant="info">Un forfait est associé à un seul appareil. Le changement d’appareil nécessitera une procédure dédiée.</PortalAlert>
          <div className="portal-checkout-actions">
            <Link className="portal-button portal-button-secondary" to="/portal/plans">Modifier mon forfait</Link>
            <PortalButton className="portal-button-primary" onClick={() => void continueToPayment()} disabled={submitting}>
              {submitting ? 'Préparation…' : 'Préparer la commande'}
            </PortalButton>
          </div>
          {orderError && (
            <PortalAlert>
              {orderError}
              {signInRequired && <><br /><Link to={loginUrl}>Se connecter par OTP</Link></>}
            </PortalAlert>
          )}
          <p className="portal-terms-line"><Link to="/portal/help#conditions">Lire les conditions d’utilisation</Link></p>
          <p className="portal-demo-disclaimer">Cette étape crée uniquement une commande en attente. Aucun paiement, accès Internet ou forfait utilisable n’est créé.</p>
        </>
      )}
    </section>
  );
}
