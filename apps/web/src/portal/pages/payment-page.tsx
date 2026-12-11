import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LoadingState, PortalAlert, PortalButton } from '../components';
import { formatPrice } from '../format';
import {
  CustomerApiError,
  getCustomerPaymentStatus,
  getCustomerPurchase,
  getPaymentConfiguration,
  initializeCustomerPayment,
  simulateCustomerPayment,
  type CustomerPayment,
  type CustomerPurchase,
  type PaymentConfiguration,
} from '../customer-api';

type PaymentMethod = 'ORANGE_MONEY' | 'MTN_MOBILE_MONEY' | 'WAVE';

const methods: Array<{ id: PaymentMethod; name: string }> = [
  { id: 'ORANGE_MONEY', name: 'Orange Money' },
  { id: 'MTN_MOBILE_MONEY', name: 'MTN Mobile Money' },
  { id: 'WAVE', name: 'Wave' },
];

const statusLabels: Record<CustomerPayment['status'], string> = {
  INITIALIZED: 'Paiement en cours d’initialisation',
  PENDING: 'Paiement en attente',
  CONFIRMED: 'Paiement confirmé',
  FAILED: 'Paiement échoué',
  CANCELLED: 'Paiement annulé',
  EXPIRED: 'Paiement expiré',
  UNKNOWN: 'Paiement en cours de vérification',
};

export function PaymentPage() {
  const [searchParams] = useSearchParams();
  const purchaseId = searchParams.get('purchaseId');
  const [purchase, setPurchase] = useState<CustomerPurchase | null>(null);
  const [configuration, setConfiguration] = useState<PaymentConfiguration | null>(null);
  const [payment, setPayment] = useState<CustomerPayment | null>(null);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [authRequired, setAuthRequired] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setAuthRequired(false);
    try {
      const [purchaseValue, configValue] = await Promise.all([
        purchaseId ? getCustomerPurchase(purchaseId) : Promise.resolve(null),
        getPaymentConfiguration(),
      ]);
      setPurchase(purchaseValue);
      setConfiguration(configValue);
    } catch (reason) {
      if (reason instanceof CustomerApiError && reason.status === 401) setAuthRequired(true);
      setError(reason instanceof CustomerApiError ? reason.message : 'Impossible de charger le paiement.');
    } finally {
      setLoading(false);
    }
  }, [purchaseId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!payment || ['CONFIRMED', 'FAILED', 'CANCELLED', 'EXPIRED'].includes(payment.status)) return;
    const timer = window.setInterval(() => {
      void getCustomerPaymentStatus(payment.id)
        .then(setPayment)
        .catch((reason) => {
          if (reason instanceof CustomerApiError) setError(reason.message);
        });
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [payment]);

  async function initialize() {
    if (!purchaseId || !method || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const created = await initializeCustomerPayment(purchaseId, method);
      setPayment(created);
      if (created.checkoutUrl && created.provider === 'CINETPAY') {
        window.location.assign(created.checkoutUrl);
      }
    } catch (reason) {
      if (reason instanceof CustomerApiError && reason.status === 401) setAuthRequired(true);
      setError(reason instanceof CustomerApiError ? reason.message : 'Impossible d’initialiser le paiement.');
    } finally {
      setSubmitting(false);
    }
  }

  async function simulate(status: 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED') {
    if (!payment) return;
    try {
      setPayment(await simulateCustomerPayment(payment.id, status));
    } catch (reason) {
      setError(reason instanceof CustomerApiError ? reason.message : 'Impossible de simuler cet état.');
    }
  }

  const available = methods.filter((item) => configuration?.methods.includes(item.id));

  return (
    <section className="portal-page portal-narrow-page">
      <div className="portal-page-heading">
        <p className="portal-eyebrow">{configuration?.simulationMode ? 'PAIEMENT SIMULÉ' : 'PAIEMENT MOBILE MONEY'}</p>
        <h1>Payer le forfait</h1>
        <p className="portal-lead">Le montant vient de la commande enregistrée côté serveur.</p>
      </div>
      {loading && <LoadingState>Vérification de la transaction…</LoadingState>}
      {error && (
        <PortalAlert>
          {error}
          {authRequired && <><br /><Link to={`/portal/account/login?returnTo=${encodeURIComponent(`/portal/payment?purchaseId=${purchaseId ?? ''}`)}`}>Se connecter par OTP</Link></>}
        </PortalAlert>
      )}
      {!loading && !error && purchase && configuration && (
        <>
          <article className="portal-payment-order">
            <div><span>Forfait</span><strong>{purchase.plan.name}</strong></div>
            <div><span>Montant exact</span><strong>{formatPrice(purchase.amount)}</strong></div>
            <div><span>Commande</span><strong>{purchase.id}</strong></div>
          </article>
          {configuration.simulationMode && (
            <PortalAlert variant="info">PAIEMENT SIMULÉ — aucun fournisseur, aucune transaction réelle et aucun droit Internet réel.</PortalAlert>
          )}
          {!payment ? (
            <>
              <fieldset className="portal-methods">
                <legend>Moyen de paiement</legend>
                {available.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`portal-method${method === item.id ? ' is-selected' : ''}`}
                    aria-pressed={method === item.id}
                    onClick={() => setMethod(item.id)}
                  >
                    <span className="portal-method-radio" aria-hidden="true" />
                    <span><strong>{item.name}</strong><small>{configuration.simulationMode ? 'Simulation locale uniquement' : 'Paiement CinetPay'}</small></span>
                  </button>
                ))}
              </fieldset>
              <PortalButton className="portal-button-primary" onClick={() => void initialize()} disabled={!method || submitting}>
                {submitting ? 'Initialisation…' : 'Continuer vers le paiement'}
              </PortalButton>
              <p className="portal-demo-disclaimer">Saisissez uniquement vos informations sur l’interface officielle du fournisseur. Ne renseignez aucun PIN dans cette plateforme.</p>
            </>
          ) : (
            <section className="portal-payment-state" aria-live="polite">
              <div className="portal-payment-state-heading">
                <span className={`portal-state-indicator portal-state-${payment.status.toLowerCase()}`} aria-hidden="true" />
                <h2>{statusLabels[payment.status]}</h2>
              </div>
              <p>{payment.simulationMode
                ? 'Cette transaction est simulée. Aucun paiement n’a été transmis à un opérateur.'
                : 'La confirmation dépend d’une notification authentifiée et d’une vérification auprès du fournisseur.'}</p>
              <dl className="portal-summary-facts">
                <div><dt>Référence fournisseur</dt><dd>{payment.merchantTransactionReference}</dd></div>
                <div><dt>Montant</dt><dd>{formatPrice(payment.amount)}</dd></div>
                {payment.expiresAt && <div><dt>Expiration</dt><dd>{new Date(payment.expiresAt).toLocaleString('fr-CI')}</dd></div>}
              </dl>
              {payment.status === 'CONFIRMED' && (
                <PortalAlert variant="info">Paiement confirmé côté serveur. Le droit d’accès a été enregistré, mais son activation réseau reste hors périmètre.</PortalAlert>
              )}
              {payment.status === 'UNKNOWN' && (
                <PortalAlert>État non confirmé. La vérification se poursuit; aucun accès n’est accordé sur cette seule page.</PortalAlert>
              )}
              {payment.simulationMode && (
                <div className="portal-payment-controls">
                  <PortalButton className="portal-button-secondary" onClick={() => void simulate('CONFIRMED')}>Aperçu confirmé</PortalButton>
                  <PortalButton className="portal-button-secondary" onClick={() => void simulate('FAILED')}>Aperçu échoué</PortalButton>
                  <PortalButton className="portal-button-secondary" onClick={() => void simulate('CANCELLED')}>Aperçu annulé</PortalButton>
                  <PortalButton className="portal-button-secondary" onClick={() => void simulate('EXPIRED')}>Aperçu expiré</PortalButton>
                </div>
              )}
            </section>
          )}
        </>
      )}
      <Link className="portal-back-link" to={purchase ? `/portal/checkout?planId=${encodeURIComponent(purchase.planId)}` : '/portal/plans'}>← Retour au récapitulatif</Link>
    </section>
  );
}
