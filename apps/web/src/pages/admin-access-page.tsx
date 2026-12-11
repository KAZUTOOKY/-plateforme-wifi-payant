import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  ApiError,
  getAdminAccessPass,
  getAdminAccessPasses,
  getAdminSessionStats,
  resetAdminDeviceBinding,
  revokeAdminAccessPass,
  suspendAdminAccessPass,
  type AdminAccessPass,
  type AdminSessionStats,
} from '../api';
import { formatDuration, formatPrice } from '../portal/format';

const statuses = [
  'READY',
  'DEVICE_BINDING_PENDING',
  'PENDING_PROVISIONING',
  'PROVISIONING',
  'AUTHORIZED',
  'ACTIVE',
  'PAUSED',
  'PROVISIONING_FAILED',
  'EXPIRED',
  'REVOKED',
] as const;

export function AdminAccessPage() {
  const [items, setItems] = useState<AdminAccessPass[]>([]);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [timerStats, setTimerStats] = useState<AdminSessionStats | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getAdminAccessPasses({ page, ...(status ? { status } : {}) });
      setItems(result.items);
      setTotal(result.total);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de charger les accès.');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    void getAdminSessionStats()
      .then(setTimerStats)
      .catch((reason) => setError(reason instanceof ApiError ? reason.message : 'Impossible de charger les sessions.'));
  }, []);

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/">Retour au tableau de bord</Link>
      </header>
      <section className="dashboard-content">
        <div className="page-heading"><div><p className="eyebrow">DROITS WI-FI</p><h1>Gestion des accès</h1></div></div>
        <div className="simulation-banner" role="status">
          <span className="simulation-dot" />
          <div><strong>MODE SIMULATION — AUCUN ACCÈS INTERNET RÉEL</strong><p>Les opérations affichées sont fournies par le fournisseur réseau mock.</p></div>
        </div>
        {timerStats && (
          <section className="stats-grid" aria-label="Sessions et chronomètres">
            <article className="stat-card"><p>Sessions actives</p><strong>{timerStats.activeSessions}</strong></article>
            <article className="stat-card"><p>Accès en pause</p><strong>{timerStats.pausedSessions}</strong></article>
            <article className="stat-card"><p>Accès expirés</p><strong>{timerStats.expiredPasses}</strong></article>
            <article className="stat-card"><p>Temps restant total</p><strong>{formatDuration(timerStats.remainingSecondsTotal)}</strong></article>
            <article className="stat-card"><p>À réconcilier</p><strong>{timerStats.reconciliationRequired}</strong></article>
          </section>
        )}
        <div className="customer-admin-filters">
          <div className="customer-admin-filter-field"><label htmlFor="access-status">État</label><select id="access-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">Tous</option>
            {statuses.map((value) => <option key={value} value={value}>{value}</option>)}
          </select></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="loading-state">Chargement des accès…</p> : (
          <div className="customer-admin-table-wrap">
            <table className="customer-admin-table">
              <thead><tr><th>Forfait</th><th>Montant</th><th>Temps</th><th>État</th><th>Appareil</th><th>Action</th></tr></thead>
              <tbody>{items.map((pass) => (
                <tr key={pass.id}>
                  <td>{pass.planName}</td>
                  <td>{formatPrice(pass.amount)}</td>
                  <td>{formatDuration(pass.remainingSeconds)} / {formatDuration(pass.initialSeconds)}</td>
                  <td>{pass.status}</td>
                  <td>{pass.deviceBinding ? `${pass.deviceBinding.identityType} · ${pass.deviceBinding.fingerprint ?? 'masqué'}` : 'Non associé'}</td>
                  <td><Link className="text-button" to={`/admin/access-passes/${encodeURIComponent(pass.id)}`}>Consulter</Link></td>
                </tr>
              ))}</tbody>
            </table>
            {items.length === 0 && <p className="customer-admin-empty">Aucun accès.</p>}
          </div>
        )}
        <nav className="customer-admin-pager"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button><span>{total} accès</span><button type="button" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Suivant</button></nav>
      </section>
    </main>
  );
}

export function AdminAccessDetailPage() {
  const { id } = useParams();
  const [pass, setPass] = useState<AdminAccessPass | null>(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!id) return;
    void getAdminAccessPass(id).then(setPass).catch((reasonValue) =>
      setError(reasonValue instanceof ApiError ? reasonValue.message : 'Impossible de charger cet accès.'));
  }, [id]);

  async function action(action: 'suspend' | 'revoke' | 'reset') {
    if (!id || reason.trim().length < 3) {
      setError('Une justification d’au moins trois caractères est requise.');
      return;
    }
    setError('');
    try {
      if (action === 'suspend') await suspendAdminAccessPass(id, reason.trim());
      if (action === 'revoke') await revokeAdminAccessPass(id, reason.trim());
      if (action === 'reset') await resetAdminDeviceBinding(id, reason.trim());
      setPass(await getAdminAccessPass(id));
    } catch (reasonValue) {
      setError(reasonValue instanceof ApiError ? reasonValue.message : 'Action impossible.');
    }
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar"><Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link><Link className="text-button" to="/admin/access-passes">Retour aux accès</Link></header>
      <section className="dashboard-content">
        <div className="page-heading"><div><p className="eyebrow">FICHE D’ACCÈS</p><h1>{pass?.planName ?? 'Accès'}</h1></div></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!pass ? <p className="loading-state">Chargement…</p> : (
          <>
            <article className="notice"><strong>{pass.status}</strong><p>{formatPrice(pass.amount)} · {formatDuration(pass.remainingSeconds)} restant · mode simulation</p></article>
            <dl className="portal-summary-facts">
              <div><dt>Commande</dt><dd>{pass.purchaseId}</dd></div>
              <div><dt>Appareil</dt><dd>{pass.deviceBinding ? `${pass.deviceBinding.identityType} · ${pass.deviceBinding.fingerprint ?? 'masqué'}` : 'Non associé'}</dd></div>
              <div><dt>Activation</dt><dd>{pass.activatedAt ? new Date(pass.activatedAt).toLocaleString('fr-CI') : '—'}</dd></div>
            </dl>
            <label htmlFor="access-action-reason">Justification de l’action</label>
            <textarea id="access-action-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} />
            <div className="portal-payment-controls">
              <button className="primary-button" type="button" onClick={() => void action('suspend')}>Suspendre</button>
              <button className="primary-button" type="button" onClick={() => void action('revoke')}>Révoquer</button>
              <button className="primary-button" type="button" onClick={() => void action('reset')}>Réinitialiser l’appareil</button>
            </div>
            <h2>Historique</h2>
            {pass.accessEvents.map((event) => (
              <p key={event.id}><strong>{event.eventType}</strong> · {event.previousStatus ?? '—'} → {event.newStatus ?? '—'} · {event.source} · {new Date(event.createdAt).toLocaleString('fr-CI')}</p>
            ))}
            <h2>Tâches de provisioning</h2>
            {pass.provisioningJobs.map((job) => (
              <p key={job.id}><strong>{job.operation}</strong> · {job.status} · tentatives {job.attempts}/{job.maxAttempts} · {job.lastErrorCode ?? 'sans erreur'}</p>
            ))}
          </>
        )}
      </section>
    </main>
  );
}
