import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  addAdminCustomerNote,
  ApiError,
  getAdminCustomer,
  getAdminCustomers,
  updateAdminCustomerStatus,
  type AdminCustomerDetails,
  type AdminCustomerSummary,
} from '../api';
import type { CustomerAccountStatus } from '../portal/customer-api';
import { formatDuration, formatPrice } from '../portal/format';

const customerStatuses: Array<{ value: CustomerAccountStatus | ''; label: string }> = [
  { value: '', label: 'Tous les statuts' },
  { value: 'ACTIVE', label: 'Actif' },
  { value: 'SUSPENDED', label: 'Suspendu' },
  { value: 'PENDING_VERIFICATION', label: 'En attente de vérification' },
  { value: 'DELETED', label: 'Supprimé / anonymisé' },
];

function messageFor(reason: unknown, fallback: string): string {
  return reason instanceof ApiError ? reason.message : fallback;
}

function formatAdminDate(value: string | null): string {
  if (!value) return 'Jamais';
  return new Intl.DateTimeFormat('fr-CI', { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(value));
}

function labelFor(value: string): string {
  const labels: Record<string, string> = {
    ACTIVE: 'Actif',
    SUSPENDED: 'Suspendu',
    PENDING_VERIFICATION: 'Vérification en attente',
    DELETED: 'Supprimé / anonymisé',
    PAID: 'Payé',
    PENDING: 'En attente',
    FAILED: 'Échoué',
    CANCELLED: 'Annulé',
    READY: 'Prêt',
    ACTIVE_SESSION: 'Connecté',
    PAUSED: 'En pause',
    EXPIRED: 'Expiré',
    REVOKED: 'Révoqué',
    CONNECTED: 'Connexion',
    DISCONNECTED: 'Déconnexion / pause',
  };
  return labels[value] ?? value;
}

function CustomerTable({ customers }: { customers: AdminCustomerSummary[] }) {
  if (customers.length === 0) {
    return <p className="customer-admin-empty">Aucun compte ne correspond à ces filtres.</p>;
  }
  return (
    <div className="customer-admin-table-wrap">
      <table className="customer-admin-table">
        <thead>
          <tr>
            <th>Client</th>
            <th>Statut</th>
            <th>Créé</th>
            <th>Dernière connexion</th>
            <th>Achats</th>
            <th>Accès</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((customer) => (
            <tr key={customer.id}>
              <td>
                <Link to={`/admin/customers/${encodeURIComponent(customer.id)}`}>
                  {customer.phoneMasked ?? customer.id}
                </Link>
                <small>{customer.id}</small>
              </td>
              <td>{labelFor(customer.status)}</td>
              <td>{formatAdminDate(customer.createdAt)}</td>
              <td>{formatAdminDate(customer.lastLoginAt)}</td>
              <td>{customer.purchaseCount}</td>
              <td>{customer.accessPassCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminCustomersPage() {
  const [customers, setCustomers] = useState<AdminCustomerSummary[]>([]);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [statusInput, setStatusInput] = useState<CustomerAccountStatus | ''>('');
  const [status, setStatus] = useState<CustomerAccountStatus | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void getAdminCustomers({
      page,
      ...(query ? { q: query } : {}),
      ...(status ? { status } : {}),
    })
      .then((result) => {
        if (!active) return;
        setCustomers(result.items);
        setPageSize(result.pageSize);
        setTotal(result.total);
      })
      .catch((reason: unknown) => {
        if (active) setError(messageFor(reason, 'Impossible de charger les comptes clients.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [page, query, status]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery(queryInput.trim());
    setStatus(statusInput);
    setPage(1);
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/">Retour au tableau de bord</Link>
      </header>
      <section className="dashboard-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">GESTION DES COMPTES</p>
            <h1>Clients</h1>
            <p className="muted">Consultation réservée aux rôles administrateur.</p>
          </div>
          <span className="role-pill">{total} compte(s)</span>
        </div>
        <form className="customer-admin-filters" onSubmit={applyFilters}>
          <div className="customer-admin-filter-field">
            <label htmlFor="customer-search">Rechercher par téléphone ou identifiant</label>
            <input
              id="customer-search"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              maxLength={100}
              autoComplete="off"
            />
          </div>
          <div className="customer-admin-filter-field">
            <label htmlFor="customer-status">Statut</label>
            <select
              id="customer-status"
              value={statusInput}
              onChange={(event) => setStatusInput(event.target.value as CustomerAccountStatus | '')}
            >
              {customerStatuses.map((item) => (
                <option value={item.value} key={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
          <button className="primary-button" type="submit">Rechercher</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? (
          <p className="loading-state" role="status">Chargement des clients…</p>
        ) : !error ? (
          <>
            <CustomerTable customers={customers} />
            <nav className="customer-admin-pager" aria-label="Pagination des clients">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
              <span>Page {page} sur {pageCount}</span>
              <button type="button" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Suivant</button>
            </nav>
          </>
        ) : null}
      </section>
    </main>
  );
}

function CustomerDetailSections({ detail }: { detail: AdminCustomerDetails }) {
  return (
    <>
      <section className="customer-profile-card">
        <div>
          <p className="eyebrow">FICHE CLIENT</p>
          <h2>{detail.customer.phoneMasked ?? 'Numéro masqué'}</h2>
          <p className="muted">{detail.customer.id}</p>
        </div>
        <dl>
          <div><dt>Statut</dt><dd>{labelFor(detail.customer.status)}</dd></div>
          <div><dt>Numéro vérifié</dt><dd>{detail.customer.phoneVerified ? 'Oui' : 'Non'}</dd></div>
          <div><dt>Créé</dt><dd>{formatAdminDate(detail.customer.createdAt)}</dd></div>
          <div><dt>Dernière connexion</dt><dd>{formatAdminDate(detail.customer.lastLoginAt)}</dd></div>
        </dl>
      </section>
      <section className="customer-data-section">
        <h2>Achats ({detail.purchases.total})</h2>
        <div className="customer-record-list">
          {detail.purchases.items.map((purchase) => (
            <article className="customer-record" key={purchase.id}>
              <div><strong>{purchase.plan.name}</strong><p>{purchase.id} · {formatAdminDate(purchase.createdAt)}</p></div>
              <div className="customer-record-value"><strong>{formatPrice(purchase.amount)}</strong><span>{labelFor(purchase.status)}</span></div>
            </article>
          ))}
          {detail.purchases.items.length === 0 && <p className="muted">Aucun achat enregistré.</p>}
        </div>
      </section>
      <section className="customer-data-section">
        <h2>Accès associés ({detail.accessPasses.total})</h2>
        <div className="customer-record-list">
          {detail.accessPasses.items.map((pass) => (
            <article className="customer-record" key={pass.id}>
              <div><strong>{pass.planName}</strong><p>{pass.id} · {labelFor(pass.status)}</p></div>
              <div className="customer-record-value"><strong>{formatDuration(pass.remainingSeconds)}</strong><span>sur {formatDuration(pass.initialSeconds)}</span></div>
            </article>
          ))}
          {detail.accessPasses.items.length === 0 && <p className="muted">Aucun accès associé.</p>}
        </div>
      </section>
      <section className="customer-data-section">
        <h2>Événements de session ({detail.sessions.total})</h2>
        <ol className="customer-audit-list">
          {detail.sessions.items.map((event) => (
            <li key={event.id}>
              <strong>{labelFor(event.type)} · {event.planName}</strong>
              <span>{formatAdminDate(event.occurredAt)}</span>
              <small>Référence {event.purchaseId}</small>
            </li>
          ))}
          {detail.sessions.items.length === 0 && <li>Aucun événement enregistré.</li>}
        </ol>
      </section>
    </>
  );
}

export function AdminCustomerDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<AdminCustomerDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      setDetail(await getAdminCustomer(id));
    } catch (reasonValue) {
      setError(messageFor(reasonValue, 'Impossible de charger la fiche client.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function changeStatus(status: 'ACTIVE' | 'SUSPENDED') {
    const action = status === 'SUSPENDED' ? 'suspendre' : 'réactiver';
    if (!window.confirm(`Confirmer l’action : ${action} ce compte client ?`)) return;
    setSaving(true);
    setError('');
    try {
      await updateAdminCustomerStatus(id, status, reason);
      setReason('');
      await reload();
    } catch (reasonValue) {
      setError(messageFor(reasonValue, 'Impossible de modifier le statut du compte.'));
    } finally {
      setSaving(false);
    }
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await addAdminCustomerNote(id, note);
      setNote('');
      await reload();
    } catch (reasonValue) {
      setError(messageFor(reasonValue, 'Impossible d’enregistrer la note.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/admin/customers">Retour aux clients</Link>
      </header>
      <section className="dashboard-content customer-admin-detail">
        <div className="page-heading">
          <div><p className="eyebrow">DOSSIER CLIENT</p><h1>Fiche client</h1></div>
          <button className="text-button" type="button" onClick={() => navigate('/admin/customers')}>Fermer</button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? (
          <p className="loading-state" role="status">Chargement de la fiche…</p>
        ) : detail ? (
          <>
            <CustomerDetailSections detail={detail} />
            <section className="customer-admin-actions">
              <h2>Actions administrateur</h2>
              <label htmlFor="customer-status-reason">Justification obligatoire</label>
              <textarea
                id="customer-status-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={500}
              />
              {detail.customer.status === 'ACTIVE' && (
                <button className="customer-danger-button" type="button" disabled={saving || reason.trim().length < 3} onClick={() => void changeStatus('SUSPENDED')}>
                  Suspendre le compte
                </button>
              )}
              {detail.customer.status === 'SUSPENDED' && (
                <button className="primary-button" type="button" disabled={saving || reason.trim().length < 3} onClick={() => void changeStatus('ACTIVE')}>
                  Réactiver le compte
                </button>
              )}
            </section>
            <section className="customer-data-section">
              <h2>Note administrative</h2>
              <form className="customer-note-form" onSubmit={(event) => void addNote(event)}>
                <label htmlFor="customer-note">Note interne (visible uniquement aux administrateurs)</label>
                <textarea id="customer-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} required />
                <button className="primary-button" type="submit" disabled={saving || note.trim().length < 3}>Ajouter une note</button>
              </form>
              <ol className="customer-audit-list">
                {detail.notes.map((item) => (
                  <li key={item.id}>
                    <strong>{item.authorAdmin?.name ?? 'Administrateur'}</strong>
                    <span>{formatAdminDate(item.createdAt)}</span>
                    <p>{item.content}</p>
                  </li>
                ))}
                {detail.notes.length === 0 && <li>Aucune note.</li>}
              </ol>
            </section>
            <section className="customer-data-section">
              <h2>Historique des actions</h2>
              <ol className="customer-audit-list">
                {detail.auditLogs.map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.action}</strong>
                    <span>{formatAdminDate(entry.createdAt)}</span>
                    {entry.adminId && <small>Administrateur {entry.adminId}</small>}
                  </li>
                ))}
                {detail.auditLogs.length === 0 && <li>Aucune action enregistrée.</li>}
              </ol>
            </section>
          </>
        ) : (
          <p className="muted">Fiche client indisponible.</p>
        )}
      </section>
    </main>
  );
}
