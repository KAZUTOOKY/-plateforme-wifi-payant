import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  ApiError,
  downloadAdminDashboardCsv,
  getAdminDashboardAlerts,
  getAdminDashboardActivity,
  getAdminDashboardOverview,
  getAdminDashboardPaymentMethods,
  getAdminDashboardPopularPlans,
  getAdminDashboardRevenue,
  getAdminDashboardSales,
  getAdminDashboardSessions,
  getAdminDashboardSystemHealth,
  type DashboardOverview,
} from '../api';
import { useAuth } from '../auth-context';

function formatAmount(amount: number) {
  return new Intl.NumberFormat('fr-CI', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(amount);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('fr-CI', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function DashboardPage() {
  const { admin, signOut } = useAuth();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [revenue, setRevenue] = useState<Array<{ date: string; amount: number }>>([]);
  const [sales, setSales] = useState<Array<{ date: string; count: number }>>([]);
  const [sessions, setSessions] = useState<Array<{ date: string; started: number; ended: number }>>([]);
  const [methods, setMethods] = useState<Array<{ method: string; count: number; amount: number }>>([]);
  const [plans, setPlans] = useState<Array<{ name: string; count: number; amount: number }>>([]);
  const [activity, setActivity] = useState<Array<{ id: string; type: string; description: string; severity: string; resource: string; resourceId: string | null; createdAt: string }>>([]);
  const [alerts, setAlerts] = useState<Array<{ id: string; severity: string; title: string; description: string; status: string }>>([]);
  const [health, setHealth] = useState<Array<{ name: string; status: string; lastCheckedAt: string; details: string }>>([]);
  const [period, setPeriod] = useState('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState('');

  async function load(showLoading = false) {
    if (showLoading) setLoading(true);
    setError('');
    try {
      const customFrom = period === 'custom' ? from : undefined;
      const customTo = period === 'custom' ? to : undefined;
      const [overviewValue, revenueValue, salesValue, sessionsValue, methodsValue, plansValue, activityValue, alertsValue, healthValue] =
        await Promise.all([
          getAdminDashboardOverview(period, customFrom, customTo),
          getAdminDashboardRevenue(period, customFrom, customTo),
          getAdminDashboardSales(period, customFrom, customTo),
          getAdminDashboardSessions(period, customFrom, customTo),
          getAdminDashboardPaymentMethods(period, customFrom, customTo),
          getAdminDashboardPopularPlans(period, customFrom, customTo),
          getAdminDashboardActivity(),
          getAdminDashboardAlerts(),
          getAdminDashboardSystemHealth(),
        ]);
      setOverview(overviewValue);
      setRevenue(revenueValue);
      setSales(salesValue);
      setSessions(sessionsValue);
      setMethods(methodsValue);
      setPlans(plansValue);
      setActivity(activityValue.items);
      setAlerts(alertsValue.items);
      setHealth(healthValue.components);
      setLastUpdated(new Date().toISOString());
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de charger le tableau de bord.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }

  useEffect(() => {
    void load(true);
    const timer = window.setInterval(() => { void load(false); }, 30_000);
    return () => window.clearInterval(timer);
  }, [period, from, to]);

  async function handleSignOut() {
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch {
      setError('Déconnexion impossible.');
    }
  }

  function applyCustomPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPeriod('custom');
  }

  const maxRevenue = Math.max(1, ...revenue.map((item) => item.amount));
  const maxSales = Math.max(1, ...sales.map((item) => item.count));

  return (
    <main className="dashboard-shell admin-dashboard-shell">
      <aside className="admin-sidebar" aria-label="Navigation principale">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <nav>
          <Link className="active" to="/">Tableau de bord</Link>
          <Link to="/admin/customers">Clients</Link>
          <Link to="/admin/plans">Forfaits</Link>
          <Link to="/admin/payments">Paiements</Link>
          <Link to="/admin/access-passes">Accès Wi-Fi</Link>
          <Link to="/admin/access-passes">Sessions et chronomètres</Link>
          <Link to="/admin/access-passes">Réseau et routeurs</Link>
          <Link to="/admin/payments">Rapports</Link>
          <Link to="/admin/portal-qr">QR codes</Link>
        </nav>
        <div className="admin-sidebar-status">
          <strong>MODE SIMULATION</strong>
          <span>Aucune autorisation réseau réelle</span>
        </div>
      </aside>
      <section className="admin-dashboard-main">
        <header className="topbar admin-dashboard-topbar">
          <div>
            <strong>Plateforme Wi-Fi payant</strong>
            <span>{admin?.email} · {admin?.role}</span>
          </div>
          <div className="operator">
            <span className="system-status"><i /> Système surveillé</span>
            <button className="text-button" onClick={() => void handleSignOut()}>Déconnexion</button>
          </div>
        </header>

        <section className="dashboard-content admin-dashboard-content">
          <div className="page-heading admin-overview-heading">
            <div>
              <p className="eyebrow">VUE D’ENSEMBLE</p>
              <h1>Tableau de bord</h1>
              <p className="muted">Données réelles PostgreSQL · actualisation toutes les 30 secondes</p>
            </div>
            <div className="dashboard-period-controls">
              <label htmlFor="dashboard-period">Période</label>
              <select id="dashboard-period" value={period} onChange={(event) => setPeriod(event.target.value)}>
                <option value="7d">7 derniers jours</option>
                <option value="30d">30 derniers jours</option>
                <option value="90d">90 derniers jours</option>
                <option value="year">Cette année</option>
                <option value="custom">Personnalisée</option>
              </select>
            </div>
          </div>

          {period === 'custom' && (
            <form className="dashboard-custom-period" onSubmit={applyCustomPeriod}>
              <label>Du <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} required /></label>
              <label>Au <input type="date" value={to} onChange={(event) => setTo(event.target.value)} required /></label>
              <button className="primary-button" type="submit">Appliquer</button>
            </form>
          )}

          <div className="simulation-banner" role="status">
            <span className="simulation-dot" />
            <div><strong>MODE SIMULATION</strong><p>Aucune connexion Internet réelle n’est contrôlée.</p></div>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          {loading && !overview ? <p className="loading-state">Chargement des indicateurs…</p> : overview && (
            <>
              <section className="stats-grid dashboard-stats-grid" aria-label="Indicateurs principaux">
                <article className="stat-card"><p>Clients inscrits</p><strong>{overview.customers.total}</strong><small>{overview.customers.today} aujourd’hui</small></article>
                <article className="stat-card"><p>Commandes en attente</p><strong>{overview.sales.pending}</strong><small>{overview.sales.today} aujourd’hui</small></article>
                <article className="stat-card"><p>Encaissements confirmés</p><strong>{formatAmount(overview.revenue.period)}</strong><small>{overview.revenue.confirmedCount} transactions historiques</small></article>
                <article className="stat-card"><p>Sessions actives</p><strong>{overview.wifi.activeSessions}</strong><small>{overview.wifi.pausedPasses} en pause</small></article>
                <article className="stat-card"><p>Accès actifs</p><strong>{overview.wifi.activePasses}</strong><small>{overview.wifi.expiredPasses} expirés</small></article>
              </section>

              <section className="dashboard-chart-grid">
                <article className="dashboard-panel">
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">ENCaisseMENTS</p><h2>Revenus confirmés</h2></div><strong>{formatAmount(overview.revenue.period)}</strong></div>
                  <div className="dashboard-bars" aria-label="Graphique des encaissements">
                    {revenue.length === 0 ? <p className="muted">Aucun encaissement confirmé sur la période.</p> : revenue.map((item) => (
                      <div className="dashboard-bar-column" key={item.date}>
                        <div className="dashboard-bar" style={{ height: `${Math.max(6, item.amount / maxRevenue * 100)}%` }} title={`${item.date}: ${formatAmount(item.amount)}`} />
                        <span>{item.date.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="dashboard-panel">
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">VENTES</p><h2>Commandes payées</h2></div></div>
                  <div className="dashboard-bars dashboard-sales-bars" aria-label="Graphique des ventes">
                    {sales.length === 0 ? <p className="muted">Aucune vente confirmée sur la période.</p> : sales.map((item) => (
                      <div className="dashboard-bar-column" key={item.date}>
                        <div className="dashboard-bar" style={{ height: `${Math.max(6, item.count / maxSales * 100)}%` }} title={`${item.date}: ${item.count}`} />
                        <span>{item.date.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="dashboard-panel">
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">PAIEMENTS</p><h2>Moyens de paiement</h2></div></div>
                  {methods.length === 0 ? <p className="muted">Aucune transaction confirmée.</p> : (
                    <div className="dashboard-method-list">
                      {methods.map((item) => <div key={item.method}><span>{item.method}</span><strong>{item.count}</strong><small>{formatAmount(item.amount)}</small></div>)}
                    </div>
                  )}
                </article>

                <article className="dashboard-panel">
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">WI-FI</p><h2>Activité des sessions</h2></div></div>
                  {sessions.length === 0 ? <p className="muted">Aucune session enregistrée.</p> : (
                    <div className="dashboard-session-list">
                      {sessions.slice(-10).map((item) => <div key={item.date}><span>{item.date}</span><small>Démarrées {item.started}</small><small>Terminées {item.ended}</small></div>)}
                    </div>
                  )}
                </article>
              </section>

              <section className="dashboard-bottom-grid">
                <article className="dashboard-panel">
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">FORFAITS</p><h2>Forfaits populaires</h2></div></div>
                  {plans.length === 0 ? <p className="muted">Aucune vente payée sur la période.</p> : <ol className="dashboard-plan-list">{plans.map((item) => <li key={item.name}><span>{item.name}</span><strong>{item.count} achat(s)</strong><small>{formatAmount(item.amount)}</small></li>)}</ol>}
                </article>

                <article className="dashboard-panel">
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">ALERTES</p><h2>Alertes actives</h2></div></div>
                  {alerts.length === 0 ? <p className="muted">Aucune alerte active.</p> : <div className="dashboard-alert-list">{alerts.map((item) => <div className={`dashboard-alert severity-${item.severity.toLowerCase()}`} key={item.id}><strong>{item.title}</strong><p>{item.description}</p><small>{item.severity}</small></div>)}</div>}
                </article>

                <article className="dashboard-panel dashboard-health-panel">
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">SANTÉ</p><h2>États des services</h2></div></div>
                  {health.map((item) => <div className="dashboard-health-row" key={item.name}><span className={`health-dot health-${item.status.toLowerCase()}`} /><div><strong>{item.name}</strong><small>{item.details}</small></div><span>{item.status}</span></div>)}
                </article>
              </section>

              <article className="dashboard-panel dashboard-activity">
                <div className="dashboard-panel-heading"><div><p className="eyebrow">AUDIT</p><h2>Activité récente</h2></div></div>
                {activity.length === 0 ? <p className="muted">Aucune activité enregistrée.</p> : <div className="dashboard-activity-list">{activity.map((item) => <div key={item.id}><span className={`activity-severity activity-${item.severity.toLowerCase()}`} /><div><strong>{item.description}</strong><p>{item.resource}{item.resourceId ? ` · ${item.resourceId}` : ''}</p></div><time>{formatDate(item.createdAt)}</time></div>)}</div>}
              </article>

              <div className="dashboard-export-row">
                <span>Dernière actualisation : {lastUpdated ? formatDate(lastUpdated) : '—'} · Africa/Abidjan</span>
                {(admin?.role === 'SUPER_ADMIN' || admin?.role === 'ADMIN') && (
                  <button className="primary-button" type="button" onClick={() => downloadAdminDashboardCsv(period, period === 'custom' ? from : undefined, period === 'custom' ? to : undefined)}>Exporter CSV</button>
                )}
              </div>
            </>
          )}
        </section>
      </section>
    </main>
  );
}
