import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { formatDuration, formatPrice } from '../format';
import {
  changeCustomerPhone,
  bindCustomerDevice,
  CustomerApiError,
  getCustomerAccessPasses,
  getCustomerAccessTime,
  getCustomerProfile,
  getCustomerPurchases,
  getCustomerSessions,
  logoutCustomer,
  requestCustomerConnection,
  requestCustomerOtp,
  requestCustomerPhoneOtp,
  verifyCustomerOtp,
  type CustomerAccessPass,
  type CustomerProfile,
  type CustomerPurchase,
  type CustomerSessionEvent,
  type OtpChallengeResult,
  type PageResult,
} from '../customer-api';
import { EmptyState, LoadingState, PortalAlert, PortalButton } from '../components';

function errorMessage(reason: unknown, fallback: string): string {
  return reason instanceof CustomerApiError ? reason.message : fallback;
}

function formatDate(value: string | null): string {
  if (!value) return 'Jamais';
  return new Intl.DateTimeFormat('fr-CI', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    ACTIVE: 'Actif',
    SUSPENDED: 'Suspendu',
    PENDING_VERIFICATION: 'Vérification en attente',
    DELETED: 'Supprimé',
    PAID: 'Payé',
    PENDING: 'En attente',
    FAILED: 'Échoué',
    CANCELLED: 'Annulé',
    READY: 'Prêt',
    DEVICE_BINDING_PENDING: 'En attente d’identification',
    PENDING_PROVISIONING: 'Préparation de votre connexion',
    PROVISIONING: 'Autorisation en cours',
    AUTHORIZED: 'Appareil autorisé',
    PROVISIONING_FAILED: 'Préparation temporairement indisponible',
    PAUSED: 'En pause',
    EXPIRED: 'Expiré',
    REVOKED: 'Révoqué',
  };
  return labels[status] ?? status;
}

function SimulationOtpNotice({ challenge }: { challenge: OtpChallengeResult }) {
  return (
    <PortalAlert variant="info">
      <strong>OTP de test — simulation</strong>
      <p>{challenge.message}</p>
      <p>Code temporaire : <code>{challenge.testCode}</code></p>
      <p>Aucun SMS n’a été envoyé et ce code ne vérifie pas réellement la propriété du numéro.</p>
    </PortalAlert>
  );
}

export function CustomerOtpLoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get('returnTo');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<OtpChallengeResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleRequestOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      setChallenge(await requestCustomerOtp(phone));
      setCode('');
    } catch (reason) {
      setError(errorMessage(reason, 'Impossible de demander un code OTP.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await verifyCustomerOtp(phone, code);
      navigate(safePortalReturnTo(returnTo), { replace: true });
    } catch (reason) {
      setError(errorMessage(reason, 'Le code n’a pas pu être vérifié.'));
    } finally {
      setBusy(false);
    }
  }

  function safePortalReturnTo(value: string | null): string {
    if (!value || !value.startsWith('/portal/') || value.startsWith('/portal/account/login')) {
      return '/portal/account';
    }
    try {
      const target = new URL(value, window.location.origin);
      if (
        target.origin !== window.location.origin ||
        !target.pathname.startsWith('/portal/') ||
        target.pathname === '/portal/account/login'
      ) {
        return '/portal/account';
      }
      return `${target.pathname}${target.search}${target.hash}`;
    } catch {
      return '/portal/account';
    }
  }

  return (
    <section className="portal-page customer-auth-page">
      <p className="portal-eyebrow">ESPACE CLIENT</p>
      <h1>Mon compte</h1>
      <p className="portal-lead">Accédez à vos achats et à l’historique de vos accès Wi-Fi.</p>
      {!challenge ? (
        <form className="customer-form portal-summary-card" onSubmit={(event) => void handleRequestOtp(event)}>
          <label htmlFor="customer-phone">Numéro de téléphone</label>
          <input
            id="customer-phone"
            autoComplete="tel"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+225 01 02 03 04 05"
            maxLength={32}
            required
          />
          <p className="muted">Les numéros internationaux sont acceptés. Le préfixe +225 est utilisé par défaut pour les numéros locaux.</p>
          {error && <PortalAlert>{error}</PortalAlert>}
          <PortalButton type="submit" disabled={busy}>
            {busy ? 'Préparation…' : 'Demander un code de vérification'}
          </PortalButton>
        </form>
      ) : (
        <div className="customer-form portal-summary-card">
          <p>Numéro : <strong>{challenge.phoneMasked}</strong></p>
          <SimulationOtpNotice challenge={challenge} />
          <form onSubmit={(event) => void handleVerifyOtp(event)}>
            <label htmlFor="customer-otp">Code à 6 chiffres</label>
            <input
              id="customer-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              required
            />
            {error && <PortalAlert>{error}</PortalAlert>}
            <PortalButton type="submit" disabled={busy || code.length !== 6}>
              {busy ? 'Vérification…' : 'Vérifier et continuer'}
            </PortalButton>
          </form>
          <button
            className="portal-text-link customer-reset"
            type="button"
            onClick={() => { setChallenge(null); setCode(''); setError(''); }}
          >
            Modifier le numéro
          </button>
        </div>
      )}
      <p className="customer-auth-footnote">Le compte ne s’active qu’après vérification OTP. Le code affiché ici est réservé au mode de test.</p>
    </section>
  );
}

function PurchaseList({ purchases }: { purchases: CustomerPurchase[] }) {
  if (purchases.length === 0) {
    return <EmptyState title="Aucun achat">Vos achats enregistrés apparaîtront ici.</EmptyState>;
  }
  return (
    <div className="customer-record-list">
      {purchases.map((purchase) => (
        <article className="customer-record" key={purchase.id}>
          <div>
            <strong>{purchase.plan.name}</strong>
            <p>{formatDate(purchase.createdAt)} · Référence {purchase.id}</p>
          </div>
          <div className="customer-record-value">
            <strong>{formatPrice(purchase.amount)}</strong>
            <span>{statusLabel(purchase.status)}</span>
          </div>
        </article>
      ))}
    </div>
  );
}

function AccessPassList({ passes }: { passes: CustomerAccessPass[] }) {
  const [times, setTimes] = useState<Record<string, number>>({});
  if (passes.length === 0) {
    return <EmptyState title="Aucun accès associé">Les accès issus de vos achats apparaîtront ici.</EmptyState>;
  }
  async function bind(pass: CustomerAccessPass, deviceIdentifier: string) {
    if (!deviceIdentifier.trim()) return;
    await bindCustomerDevice(pass.id, deviceIdentifier.trim());
  }
  async function resync(pass: CustomerAccessPass) {
    const time = await getCustomerAccessTime(pass.id);
    setTimes((current) => ({ ...current, [pass.id]: time.remainingSeconds }));
  }
  return (
    <div className="customer-record-list">
      {passes.map((pass) => (
        <article className="customer-record" key={pass.id}>
          <div>
            <strong>{pass.planName}</strong>
            <p>Acheté le {formatDate(pass.purchasedAt)} · {statusLabel(pass.status)}</p>
            {pass.deviceBinding
              ? <p>Appareil associé · empreinte {pass.deviceBinding.fingerprint ?? 'masquée'}</p>
              : <p>En attente de l’identification de votre appareil.</p>}
            {pass.simulationMode && <p>MODE SIMULATION — Aucun accès Internet réel n’est contrôlé.</p>}
          </div>
          <div className="customer-record-value">
            <strong>{formatDuration(times[pass.id] ?? pass.remainingSeconds)}</strong>
            <span>sur {formatDuration(pass.initialSeconds)} · temps serveur</span>
            <button className="portal-text-link" type="button" onClick={() => void resync(pass)}>
              Actualiser le temps
            </button>
            {!pass.deviceBinding && (
              <button
                className="portal-text-link"
                type="button"
                onClick={() => void bind(pass, `network-token-${pass.id.slice(0, 16)}`)}
              >
                Associer cet appareil (simulation)
              </button>
            )}
            {pass.deviceBinding && pass.status !== 'ACTIVE' && pass.status !== 'REVOKED' && pass.status !== 'EXPIRED' && (
              <button
                className="portal-text-link"
                type="button"
                onClick={() => void requestCustomerConnection(pass.id)}
              >
                Préparer ma connexion
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

export function CustomerAccountPage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [purchases, setPurchases] = useState<PageResult<CustomerPurchase> | null>(null);
  const [passes, setPasses] = useState<PageResult<CustomerAccessPass> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneChallenge, setPhoneChallenge] = useState<OtpChallengeResult | null>(null);
  const [phoneBusy, setPhoneBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      getCustomerProfile(),
      getCustomerPurchases(),
      getCustomerAccessPasses(),
    ])
      .then(([customer, customerPurchases, customerPasses]) => {
        if (!active) return;
        setProfile(customer);
        setPurchases(customerPurchases);
        setPasses(customerPasses);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason, 'Impossible de charger votre compte.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function handleLogout() {
    setError('');
    try {
      await logoutCustomer();
      navigate('/portal/account/login', { replace: true });
    } catch (reason) {
      setError(errorMessage(reason, 'Déconnexion impossible. Réessayez.'));
    }
  }

  async function handleRequestPhoneOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setPhoneBusy(true);
    try {
      setPhoneChallenge(await requestCustomerPhoneOtp(phone));
      setPhoneCode('');
    } catch (reason) {
      setError(errorMessage(reason, 'Impossible de demander le code de changement de numéro.'));
    } finally {
      setPhoneBusy(false);
    }
  }

  async function handleChangePhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setPhoneBusy(true);
    try {
      await changeCustomerPhone(phone, phoneCode);
      navigate('/portal/account/login', { replace: true });
    } catch (reason) {
      setError(errorMessage(reason, 'Le numéro n’a pas pu être modifié.'));
    } finally {
      setPhoneBusy(false);
    }
  }

  if (loading) return <section className="portal-page"><LoadingState>Chargement de votre compte…</LoadingState></section>;
  if (error && !profile) {
    return (
      <section className="portal-page">
        <p className="portal-eyebrow">ESPACE CLIENT</p>
        <h1>Mon compte</h1>
        <PortalAlert>{error}</PortalAlert>
        <Link className="portal-button portal-button-primary" to="/portal/account/login">Se connecter par OTP</Link>
      </section>
    );
  }
  if (!profile || !purchases || !passes) return null;

  return (
    <section className="portal-page customer-account-page">
      <p className="portal-eyebrow">ESPACE CLIENT</p>
      <div className="customer-page-title">
        <div>
          <h1>Mon compte</h1>
          <p className="portal-lead">Vos informations et accès enregistrés par le serveur.</p>
        </div>
        <button className="portal-text-link" type="button" onClick={() => void handleLogout()}>Déconnexion</button>
      </div>
      {error && <PortalAlert>{error}</PortalAlert>}
      <section className="customer-profile-card" aria-labelledby="customer-profile-title">
        <div>
          <p className="portal-eyebrow">PROFIL VÉRIFIÉ</p>
          <h2 id="customer-profile-title">{profile.phoneMasked ?? 'Numéro masqué'}</h2>
        </div>
        <dl>
          <div><dt>Statut</dt><dd>{statusLabel(profile.status)}</dd></div>
          <div><dt>Numéro vérifié</dt><dd>{profile.phoneVerified ? 'Oui' : 'Non'}</dd></div>
          <div><dt>Compte créé</dt><dd>{formatDate(profile.createdAt)}</dd></div>
          <div><dt>Dernière connexion</dt><dd>{formatDate(profile.lastLoginAt)}</dd></div>
        </dl>
      </section>
      <section className="customer-data-section">
        <div className="customer-section-heading">
          <h2>Mes achats</h2>
          <Link to="/portal/account/history">Historique complet</Link>
        </div>
        <PurchaseList purchases={purchases.items} />
      </section>
      <section className="customer-data-section">
        <h2>Mes accès Wi-Fi</h2>
        <AccessPassList passes={passes.items} />
        <p className="customer-time-note">Les durées affichées sont fournies par le serveur. Le navigateur ne calcule pas le temps restant.</p>
      </section>
      <section className="customer-data-section">
        <h2>Vérifier un nouveau numéro</h2>
        <p className="muted">Le changement ferme toutes les sessions client ouvertes et exige une nouvelle connexion.</p>
        {!phoneChallenge ? (
          <form className="customer-inline-form" onSubmit={(event) => void handleRequestPhoneOtp(event)}>
            <label htmlFor="new-customer-phone">Nouveau numéro</label>
            <input
              id="new-customer-phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+225 01 02 03 04 05"
              maxLength={32}
              required
            />
            <PortalButton type="submit" disabled={phoneBusy}>
              {phoneBusy ? 'Préparation…' : 'Demander un OTP de test'}
            </PortalButton>
          </form>
        ) : (
          <form className="customer-inline-form" onSubmit={(event) => void handleChangePhone(event)}>
            <SimulationOtpNotice challenge={phoneChallenge} />
            <label htmlFor="new-customer-code">Code reçu</label>
            <input
              id="new-customer-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={phoneCode}
              onChange={(event) => setPhoneCode(event.target.value)}
              required
            />
            <PortalButton type="submit" disabled={phoneBusy || phoneCode.length !== 6}>
              {phoneBusy ? 'Vérification…' : 'Valider le nouveau numéro'}
            </PortalButton>
            <button className="portal-text-link" type="button" onClick={() => setPhoneChallenge(null)}>
              Annuler
            </button>
          </form>
        )}
      </section>
    </section>
  );
}

function Pager({
  result,
  onPage,
}: {
  result: PageResult<unknown>;
  onPage(page: number): void;
}) {
  const pageCount = Math.max(1, Math.ceil(result.total / result.pageSize));
  return (
    <nav className="customer-pager" aria-label="Pagination">
      <button type="button" disabled={result.page <= 1} onClick={() => onPage(result.page - 1)}>Précédent</button>
      <span>Page {result.page} sur {pageCount}</span>
      <button type="button" disabled={result.page >= pageCount} onClick={() => onPage(result.page + 1)}>Suivant</button>
    </nav>
  );
}

function SessionEventList({ events }: { events: CustomerSessionEvent[] }) {
  if (events.length === 0) {
    return <EmptyState title="Aucun événement">Les connexions et déconnexions disponibles apparaîtront ici.</EmptyState>;
  }
  return (
    <div className="customer-record-list">
      {events.map((event) => (
        <article className="customer-record" key={event.id}>
          <div>
            <strong>{event.planName} · {statusLabel(event.type)}</strong>
            <p>Référence d’achat {event.purchaseId}</p>
          </div>
          <span>{formatDate(event.occurredAt)}</span>
        </article>
      ))}
    </div>
  );
}

export function CustomerHistoryPage() {
  const [purchasePage, setPurchasePage] = useState(1);
  const [eventPage, setEventPage] = useState(1);
  const [purchases, setPurchases] = useState<PageResult<CustomerPurchase> | null>(null);
  const [events, setEvents] = useState<PageResult<CustomerSessionEvent> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([getCustomerPurchases(purchasePage), getCustomerSessions(eventPage)])
      .then(([purchaseResult, eventResult]) => {
        if (!active) return;
        setPurchases(purchaseResult);
        setEvents(eventResult);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason, 'Impossible de charger votre historique.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [purchasePage, eventPage]);

  if (loading) return <section className="portal-page"><LoadingState>Chargement de l’historique…</LoadingState></section>;
  if (error || !purchases || !events) {
    return (
      <section className="portal-page">
        <p className="portal-eyebrow">ESPACE CLIENT</p>
        <h1>Historique</h1>
        <PortalAlert>{error || 'Les données de l’historique sont indisponibles.'}</PortalAlert>
        <Link className="portal-button portal-button-primary" to="/portal/account/login">Se connecter par OTP</Link>
      </section>
    );
  }

  return (
    <section className="portal-page customer-history-page">
      <p className="portal-eyebrow">ESPACE CLIENT</p>
      <div className="customer-page-title">
        <div><h1>Historique</h1><p className="portal-lead">Achats et événements de session conservés par le serveur.</p></div>
        <Link className="portal-text-link" to="/portal/account">Retour à mon compte</Link>
      </div>
      <section className="customer-data-section">
        <h2>Achats</h2>
        <PurchaseList purchases={purchases.items} />
        <Pager result={purchases} onPage={setPurchasePage} />
      </section>
      <section className="customer-data-section">
        <h2>Connexions et événements</h2>
        <SessionEventList events={events.items} />
        <Pager result={events} onPage={setEventPage} />
      </section>
    </section>
  );
}
