import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { PlanStatus, ValidityStartRule } from '@wifi/shared';
import {
  ApiError,
  createAdminPlan,
  duplicateAdminPlan,
  getAdminPlan,
  getAdminPlans,
  updateAdminPlan,
  updateAdminPlanStatus,
  type AdminPlan,
  type AdminPlanInput,
} from '../api';
import { formatDuration, formatPrice } from '../portal/format';

const statusLabels: Record<PlanStatus, string> = {
  DRAFT: 'Brouillon',
  ACTIVE: 'Actif',
  INACTIVE: 'Inactif',
  ARCHIVED: 'Archivé',
};

function messageFor(reason: unknown, fallback: string): string {
  return reason instanceof ApiError ? reason.message : fallback;
}

function formatPlanDate(value: string): string {
  return new Intl.DateTimeFormat('fr-CI', { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(value));
}

export function AdminPlansPage() {
  const navigate = useNavigate();
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [statusInput, setStatusInput] = useState<PlanStatus | ''>('');
  const [status, setStatus] = useState<PlanStatus | ''>('');
  const [sortBy, setSortBy] = useState<'displayOrder' | 'name' | 'price' | 'createdAt' | 'updatedAt'>('displayOrder');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [busyPlanId, setBusyPlanId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const result = await getAdminPlans({
        page,
        sortBy,
        sortDirection,
        ...(query ? { q: query } : {}),
        ...(status ? { status } : {}),
      });
      setPlans(result.items);
      setPageSize(result.pageSize);
      setTotal(result.total);
    } catch (reason) {
      setError(messageFor(reason, 'Impossible de charger les forfaits.'));
    } finally {
      setLoading(false);
    }
  }, [page, query, sortBy, sortDirection, status]);

  useEffect(() => { void reload(); }, [reload]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery(queryInput.trim());
    setStatus(statusInput);
    setPage(1);
  }

  async function changeStatus(plan: AdminPlan, next: PlanStatus) {
    const consequence = next === 'ARCHIVED'
      ? 'Le forfait sera retiré définitivement de la vente; ses achats historiques seront conservés.'
      : next === 'ACTIVE'
        ? 'Le forfait deviendra visible et achetable par les clients.'
        : 'Le forfait ne sera plus proposé à l’achat.';
    if (!window.confirm(`${consequence}\n\nConfirmer ?`)) return;
    setBusyPlanId(plan.id);
    try {
      await updateAdminPlanStatus(plan.id, next);
      await reload();
    } catch (reason) {
      setError(messageFor(reason, 'Impossible de modifier le statut du forfait.'));
    } finally {
      setBusyPlanId('');
    }
  }

  async function duplicate(plan: AdminPlan) {
    setBusyPlanId(plan.id);
    try {
      const copy = await duplicateAdminPlan(plan.id);
      navigate(`/admin/plans/${encodeURIComponent(copy.id)}/edit`);
    } catch (reason) {
      setError(messageFor(reason, 'Impossible de dupliquer le forfait.'));
    } finally {
      setBusyPlanId('');
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/">Retour au tableau de bord</Link>
      </header>
      <section className="dashboard-content">
        <div className="page-heading plan-admin-heading">
          <div>
            <p className="eyebrow">OFFRES COMMERCIALES</p>
            <h1>Gestion des forfaits</h1>
            <p className="muted">Les modifications ne changent pas les snapshots des achats déjà créés.</p>
          </div>
          <Link className="primary-button plan-create-link" to="/admin/plans/new">Créer un forfait</Link>
        </div>
        <div className="simulation-banner plan-network-notice" role="status">
          <span className="simulation-dot" />
          <div><strong>PARAMÈTRES RÉSEAU NON APPLIQUÉS</strong><p>Les plafonds de débit et quotas sont conservés comme configuration future; aucun routeur ne les applique.</p></div>
        </div>
        <form className="customer-admin-filters plan-admin-filters" onSubmit={applyFilters}>
          <div className="customer-admin-filter-field">
            <label htmlFor="plan-search">Rechercher un forfait</label>
            <input id="plan-search" value={queryInput} onChange={(event) => setQueryInput(event.target.value)} maxLength={100} />
          </div>
          <div className="customer-admin-filter-field">
            <label htmlFor="plan-status-filter">Statut</label>
            <select id="plan-status-filter" value={statusInput} onChange={(event) => setStatusInput(event.target.value as PlanStatus | '')}>
              <option value="">Tous les statuts</option>
              {Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </div>
          <div className="customer-admin-filter-field">
            <label htmlFor="plan-sort">Trier par</label>
            <select id="plan-sort" value={sortBy} onChange={(event) => { setSortBy(event.target.value as typeof sortBy); setPage(1); }}>
              <option value="displayOrder">Ordre d’affichage</option>
              <option value="name">Nom</option>
              <option value="price">Prix</option>
              <option value="createdAt">Date de création</option>
              <option value="updatedAt">Dernière modification</option>
            </select>
          </div>
          <div className="customer-admin-filter-field">
            <label htmlFor="plan-sort-direction">Sens</label>
            <select id="plan-sort-direction" value={sortDirection} onChange={(event) => setSortDirection(event.target.value as 'asc' | 'desc')}>
              <option value="asc">Croissant</option>
              <option value="desc">Décroissant</option>
            </select>
          </div>
          <button className="primary-button" type="submit">Rechercher</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? (
          <p className="loading-state" role="status">Chargement des forfaits…</p>
        ) : !error ? (
          <>
            {plans.length === 0 ? (
              <p className="customer-admin-empty">Aucun forfait ne correspond à ces filtres.</p>
            ) : (
              <div className="customer-admin-table-wrap">
                <table className="customer-admin-table admin-plans-table">
                  <thead><tr>
                    <th>Forfait</th><th>Prix</th><th>Temps acheté</th><th>Validité</th>
                    <th>Statut</th><th>Achats</th><th>Dates</th><th>Actions</th>
                  </tr></thead>
                  <tbody>
                    {plans.map((plan) => (
                      <tr key={plan.id}>
                        <td>
                          <Link to={`/admin/plans/${encodeURIComponent(plan.id)}/edit`}>{plan.name}</Link>
                          <small>Ordre {plan.displayOrder}{plan.featured ? ' · En vedette' : ''}</small>
                        </td>
                        <td>{formatPrice(plan.price)}</td>
                        <td>{formatDuration(plan.durationSeconds)}</td>
                        <td>{plan.validitySeconds === null ? 'Aucune' : `${formatDuration(plan.validitySeconds)} · ${plan.validityStartRule === 'FIRST_CONNECTION' ? '1re connexion' : 'paiement'}`}</td>
                        <td><span className={`plan-status-badge plan-status-${plan.status.toLowerCase()}`}>{statusLabels[plan.status]}</span></td>
                        <td>{plan.purchaseCount}</td>
                        <td><small>Créé {formatPlanDate(plan.createdAt)}</small><small>Modifié {formatPlanDate(plan.updatedAt)}</small></td>
                        <td>
                          <div className="plan-row-actions">
                            {plan.status !== 'ARCHIVED' && <Link className="text-button" to={`/admin/plans/${encodeURIComponent(plan.id)}/edit`}>Modifier</Link>}
                            {plan.status !== 'ARCHIVED' && (
                              <button type="button" className="text-button" disabled={busyPlanId === plan.id} onClick={() => void changeStatus(plan, plan.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}>
                                {plan.status === 'ACTIVE' ? 'Désactiver' : 'Publier'}
                              </button>
                            )}
                            {plan.status !== 'ARCHIVED' && <button type="button" className="text-button plan-danger-link" disabled={busyPlanId === plan.id} onClick={() => void changeStatus(plan, 'ARCHIVED')}>Archiver</button>}
                            <button type="button" className="text-button" disabled={busyPlanId === plan.id} onClick={() => void duplicate(plan)}>Dupliquer</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <nav className="customer-admin-pager" aria-label="Pagination des forfaits">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
              <span>Page {page} sur {pageCount} · {total} forfait(s)</span>
              <button type="button" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Suivant</button>
            </nav>
          </>
        ) : null}
      </section>
    </main>
  );
}

interface PlanFormState {
  name: string;
  shortDescription: string;
  description: string;
  icon: string;
  price: string;
  durationHours: string;
  durationMinutes: string;
  durationRemainderSeconds: string;
  validityEnabled: boolean;
  validityAmount: string;
  validityUnit: 'HOURS' | 'DAYS' | 'SECONDS';
  validityStartRule: ValidityStartRule;
  downloadSpeedLimitKbps: string;
  uploadSpeedLimitKbps: string;
  dataQuotaBytes: string;
  conditions: string;
  displayOrder: string;
  featured: boolean;
}

const emptyPlanForm: PlanFormState = {
  name: '',
  shortDescription: '',
  description: '',
  icon: '',
  price: '',
  durationHours: '1',
  durationMinutes: '0',
  durationRemainderSeconds: '0',
  validityEnabled: false,
  validityAmount: '1',
  validityUnit: 'DAYS',
  validityStartRule: 'PAYMENT_CONFIRMED',
  downloadSpeedLimitKbps: '',
  uploadSpeedLimitKbps: '',
  dataQuotaBytes: '',
  conditions: '',
  displayOrder: '0',
  featured: false,
};

function planToForm(plan: AdminPlan): PlanFormState {
  const durationHours = Math.floor(plan.durationSeconds / 3_600);
  const remaining = plan.durationSeconds % 3_600;
  return {
    name: plan.name,
    shortDescription: plan.shortDescription ?? '',
    description: plan.description ?? '',
    icon: plan.icon ?? '',
    price: String(plan.price),
    durationHours: String(durationHours),
    durationMinutes: String(Math.floor(remaining / 60)),
    durationRemainderSeconds: String(remaining % 60),
    validityEnabled: plan.validitySeconds !== null,
    validityAmount: plan.validitySeconds === null ? '1' : String(
      plan.validitySeconds % 86_400 === 0
        ? plan.validitySeconds / 86_400
        : plan.validitySeconds % 3_600 === 0
          ? plan.validitySeconds / 3_600
          : plan.validitySeconds,
    ),
    validityUnit: plan.validitySeconds === null
      ? 'DAYS'
      : plan.validitySeconds % 86_400 === 0
        ? 'DAYS'
        : plan.validitySeconds % 3_600 === 0
          ? 'HOURS'
          : 'SECONDS',
    validityStartRule: plan.validityStartRule,
    downloadSpeedLimitKbps: plan.downloadSpeedLimitKbps === null ? '' : String(plan.downloadSpeedLimitKbps),
    uploadSpeedLimitKbps: plan.uploadSpeedLimitKbps === null ? '' : String(plan.uploadSpeedLimitKbps),
    dataQuotaBytes: plan.dataQuotaBytes ?? '',
    conditions: plan.conditions ?? '',
    displayOrder: String(plan.displayOrder),
    featured: plan.featured,
  };
}

function PlanPreview({ form }: { form: PlanFormState }) {
  const price = Number(form.price);
  const duration = Number(form.durationHours) * 3_600 +
    Number(form.durationMinutes) * 60 +
    Number(form.durationRemainderSeconds);
  const validity = form.validityEnabled
    ? Number(form.validityAmount) * (
      form.validityUnit === 'DAYS' ? 86_400 : form.validityUnit === 'HOURS' ? 3_600 : 1
    )
    : null;
  return (
    <article className="portal-plan-card admin-plan-preview">
      <div className="portal-plan-top">
        <div><p className="portal-eyebrow">{form.featured ? 'FORFAIT EN VEDETTE' : 'FORFAIT'}</p><h2>{form.name || 'Nom du forfait'}</h2></div>
        <span className="portal-plan-mark" aria-hidden="true">{form.icon || 'Wi-Fi'}</span>
      </div>
      {form.shortDescription && <p className="portal-plan-description">{form.shortDescription}</p>}
      <p className="portal-plan-price">{Number.isSafeInteger(price) && price > 0 ? formatPrice(price) : 'Prix à définir'}</p>
      <dl className="portal-plan-facts">
        <div><dt>Temps de connexion</dt><dd>{Number.isSafeInteger(duration) && duration > 0 ? formatDuration(duration) : 'À définir'}</dd></div>
        <div><dt>Validité</dt><dd>{validity === null ? 'Aucune échéance' : formatDuration(validity)}</dd></div>
        <div><dt>Appareils</dt><dd>1 appareil</dd></div>
      </dl>
      <button className="portal-button portal-button-primary portal-plan-action" type="button" disabled>Choisir ce forfait</button>
    </article>
  );
}

export function AdminPlanFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState<PlanFormState>(emptyPlanForm);
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    void getAdminPlan(id)
      .then((plan) => { if (active) setForm(planToForm(plan)); })
      .catch((reason: unknown) => { if (active) setError(messageFor(reason, 'Impossible de charger ce forfait.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  function setField<Key extends keyof PlanFormState>(key: Key, value: PlanFormState[Key]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const price = Number(form.price);
    const durationHours = Number(form.durationHours);
    const durationMinutes = Number(form.durationMinutes);
    const durationRemainderSeconds = Number(form.durationRemainderSeconds);
    const displayOrder = Number(form.displayOrder);
    if (!Number.isSafeInteger(price) || price <= 0) {
      setError('Le prix doit être un montant entier positif en FCFA.');
      return;
    }
    if (
      !Number.isSafeInteger(durationHours) || durationHours < 0 ||
      !Number.isSafeInteger(durationMinutes) || durationMinutes < 0 || durationMinutes > 59 ||
      !Number.isSafeInteger(durationRemainderSeconds) || durationRemainderSeconds < 0 || durationRemainderSeconds > 59 ||
      durationHours * 3_600 + durationMinutes * 60 + durationRemainderSeconds <= 0
    ) {
      setError('Saisissez une durée valide en heures, minutes et secondes.');
      return;
    }
    if (!Number.isSafeInteger(displayOrder) || displayOrder < 0) {
      setError('L’ordre d’affichage doit être un entier positif ou nul.');
      return;
    }
    const validityAmount = Number(form.validityAmount);
    if (form.validityEnabled && (!Number.isSafeInteger(validityAmount) || validityAmount <= 0)) {
      setError('La période de validité doit être un entier positif.');
      return;
    }
    const speedLimit = (value: string, label: string) => {
      if (value === '') return null;
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new Error(`${label} doit être un entier positif.`);
      }
      return parsed;
    };
    let downloadSpeedLimitKbps: number | null;
    let uploadSpeedLimitKbps: number | null;
    try {
      downloadSpeedLimitKbps = speedLimit(form.downloadSpeedLimitKbps, 'Le débit descendant');
      uploadSpeedLimitKbps = speedLimit(form.uploadSpeedLimitKbps, 'Le débit montant');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Les limites de débit sont invalides.');
      return;
    }
    if (form.dataQuotaBytes !== '' && !/^[1-9]\d{0,17}$/.test(form.dataQuotaBytes)) {
      setError('Le quota doit être un nombre entier positif en octets.');
      return;
    }
    const input: AdminPlanInput = {
      name: form.name.trim(),
      shortDescription: form.shortDescription.trim() || null,
      description: form.description.trim() || null,
      icon: form.icon.trim() || null,
      price,
      currency: 'XOF',
      durationHours,
      durationMinutes,
      durationSecondsRemainder: durationRemainderSeconds,
      ...(form.validityEnabled
        ? form.validityUnit === 'SECONDS'
          ? { validitySeconds: validityAmount }
          : { validityAmount, validityUnit: form.validityUnit }
        : { validitySeconds: null }),
      validityStartRule: form.validityStartRule,
      downloadSpeedLimitKbps,
      uploadSpeedLimitKbps,
      dataQuotaBytes: form.dataQuotaBytes || null,
      conditions: form.conditions.trim() || null,
      displayOrder,
      featured: form.featured,
    };
    setSaving(true);
    try {
      const plan = id
        ? await updateAdminPlan(id, input)
        : await createAdminPlan(input);
      if (!id && plan.status === 'DRAFT') {
        navigate(`/admin/plans/${encodeURIComponent(plan.id)}/edit`, { replace: true });
      } else {
        navigate('/admin/plans', { replace: true });
      }
    } catch (reason) {
      setError(messageFor(reason, 'Impossible d’enregistrer le forfait.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/admin/plans">Retour aux forfaits</Link>
      </header>
      <section className="dashboard-content">
        <div className="page-heading">
          <div><p className="eyebrow">CONFIGURATION COMMERCIALE</p><h1>{id ? 'Modifier le forfait' : 'Créer un forfait'}</h1></div>
          {id && <span className="role-pill">Statut modifiable depuis la liste</span>}
        </div>
        {loading ? <p className="loading-state" role="status">Chargement du forfait…</p> : (
          <div className="admin-plan-editor">
            <form className="admin-plan-form" onSubmit={(event) => void save(event)}>
              <section className="admin-plan-form-section">
                <h2>Informations générales</h2>
                <label htmlFor="plan-name">Nom du forfait</label>
                <input id="plan-name" value={form.name} onChange={(event) => setField('name', event.target.value)} minLength={2} maxLength={100} required />
                <label htmlFor="plan-short-description">Description courte</label>
                <input id="plan-short-description" value={form.shortDescription} onChange={(event) => setField('shortDescription', event.target.value)} maxLength={500} />
                <label htmlFor="plan-description">Description détaillée (facultative)</label>
                <textarea id="plan-description" value={form.description} onChange={(event) => setField('description', event.target.value)} maxLength={5000} />
                <label htmlFor="plan-icon">Icône ou texte court (facultatif)</label>
                <input id="plan-icon" value={form.icon} onChange={(event) => setField('icon', event.target.value)} maxLength={48} />
                <label htmlFor="plan-conditions">Conditions commerciales (facultatives)</label>
                <textarea id="plan-conditions" value={form.conditions} onChange={(event) => setField('conditions', event.target.value)} maxLength={2000} />
                <label htmlFor="plan-order">Ordre d’affichage</label>
                <input id="plan-order" type="number" min="0" step="1" value={form.displayOrder} onChange={(event) => setField('displayOrder', event.target.value)} required />
                <label className="admin-plan-checkbox"><input type="checkbox" checked={form.featured} onChange={(event) => setField('featured', event.target.checked)} /> Mettre en avant</label>
              </section>
              <section className="admin-plan-form-section">
                <h2>Prix et durée</h2>
                <label htmlFor="plan-price">Prix (FCFA, entier)</label>
                <input id="plan-price" type="number" min="1" step="1" value={form.price} onChange={(event) => setField('price', event.target.value)} required />
                <div className="admin-plan-duration-fields">
                  <div><label htmlFor="duration-hours">Heures</label><input id="duration-hours" type="number" min="0" step="1" value={form.durationHours} onChange={(event) => setField('durationHours', event.target.value)} required /></div>
                  <div><label htmlFor="duration-minutes">Minutes</label><input id="duration-minutes" type="number" min="0" max="59" step="1" value={form.durationMinutes} onChange={(event) => setField('durationMinutes', event.target.value)} required /></div>
                  <div><label htmlFor="duration-seconds">Secondes</label><input id="duration-seconds" type="number" min="0" max="59" step="1" value={form.durationRemainderSeconds} onChange={(event) => setField('durationRemainderSeconds', event.target.value)} required /></div>
                </div>
                <p className="muted">La durée totale est calculée côté serveur et n’est consommée que pendant une session active.</p>
                <h2>Validité calendaire</h2>
                <label className="admin-plan-checkbox"><input type="checkbox" checked={form.validityEnabled} onChange={(event) => setField('validityEnabled', event.target.checked)} /> Configurer une date limite d’utilisation</label>
                {form.validityEnabled && (
                  <>
                    <div className="admin-plan-validity-fields">
                      <div><label htmlFor="validity-amount">Durée</label><input id="validity-amount" type="number" min="1" step="1" value={form.validityAmount} onChange={(event) => setField('validityAmount', event.target.value)} required /></div>
                      <div><label htmlFor="validity-unit">Unité</label><select id="validity-unit" value={form.validityUnit} onChange={(event) => setField('validityUnit', event.target.value as PlanFormState['validityUnit'])}><option value="HOURS">Heures</option><option value="DAYS">Jours</option><option value="SECONDS">Secondes</option></select></div>
                    </div>
                    <label htmlFor="validity-start-rule">Début de validité</label>
                    <select id="validity-start-rule" value={form.validityStartRule} onChange={(event) => setField('validityStartRule', event.target.value as ValidityStartRule)}>
                      <option value="PAYMENT_CONFIRMED">À la confirmation du paiement</option>
                      <option value="FIRST_CONNECTION">À la première connexion</option>
                    </select>
                    <p className="muted">À l’échéance, le forfait ne sera plus utilisable même s’il reste du temps de connexion.</p>
                  </>
                )}
              </section>
              <section className="admin-plan-form-section">
                <h2>Paramètres réseau futurs</h2>
                <p className="simulation-copy">Ces paramètres sont enregistrés pour référence; ils ne sont pas appliqués par un routeur ou RADIUS.</p>
                <label htmlFor="plan-download-speed">Débit descendant maximal (kbit/s)</label>
                <input id="plan-download-speed" type="number" min="1" step="1" value={form.downloadSpeedLimitKbps} onChange={(event) => setField('downloadSpeedLimitKbps', event.target.value)} />
                <label htmlFor="plan-upload-speed">Débit montant maximal (kbit/s)</label>
                <input id="plan-upload-speed" type="number" min="1" step="1" value={form.uploadSpeedLimitKbps} onChange={(event) => setField('uploadSpeedLimitKbps', event.target.value)} />
                <label htmlFor="plan-quota">Quota de données (octets)</label>
                <input id="plan-quota" type="text" inputMode="numeric" value={form.dataQuotaBytes} onChange={(event) => setField('dataQuotaBytes', event.target.value)} />
                <p className="muted">Ces limites ne seront jamais présentées comme actives tant qu’elles ne seront pas appliquées et vérifiées sur le réseau.</p>
              </section>
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="admin-plan-form-actions">
                <Link className="portal-button portal-button-secondary" to="/admin/plans">Annuler</Link>
                <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Enregistrement…' : id ? 'Enregistrer les modifications' : 'Créer le brouillon'}</button>
              </div>
            </form>
            <aside className="admin-plan-preview-column">
              <p className="eyebrow">APERÇU CLIENT</p>
              <p className="muted">L’offre reste en brouillon après création. Publiez-la depuis la liste après vérification.</p>
              <PlanPreview form={form} />
            </aside>
          </div>
        )}
      </section>
    </main>
  );
}
