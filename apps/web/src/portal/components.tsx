import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import type { PublicPlan } from './portal-api';
import { formatDuration, formatPrice } from './format';
import { usePortalRuntime } from './portal-runtime';

export function PortalLayout() {
  const { configuration } = usePortalRuntime();
  return (
    <div className="portal-shell">
      <header className="portal-header">
        <Link className="portal-brand" to="/portal" aria-label="Accueil du portail Wi-Fi">
          <span className="portal-logo-placeholder">Logo</span>
          <span>{configuration?.networkName ?? 'Réseau Wi-Fi'}</span>
        </Link>
        <nav className="portal-nav" aria-label="Navigation principale">
          <NavLink to="/portal" end>Accueil</NavLink>
          <NavLink to="/portal/plans">Forfaits</NavLink>
          <NavLink to="/portal/session">Mon accès</NavLink>
          <NavLink to="/portal/account">Mon compte</NavLink>
          <NavLink to="/portal/help">Aide</NavLink>
        </nav>
      </header>
      <div className="portal-simulation-banner" role="status">
        <span className="portal-simulation-indicator" aria-hidden="true" />
        <span><strong>MODE SIMULATION —</strong> Aucun routeur réel n’est actuellement connecté.</span>
      </div>
      <main className="portal-main">
        <Outlet />
      </main>
      <footer className="portal-footer">
        <span>Identité du réseau à personnaliser</span>
        <nav aria-label="Liens utiles">
          <Link to="/portal/help#conditions">Conditions d’utilisation</Link>
          <Link to="/portal/help">Assistance</Link>
        </nav>
      </footer>
    </div>
  );
}

export function PortalButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`portal-button ${className}`.trim()} {...props}>{children}</button>;
}

export function PortalAlert({
  children,
  variant = 'error',
}: {
  children: ReactNode;
  variant?: 'error' | 'info' | 'success';
}) {
  return <div className={`portal-alert portal-alert-${variant}`} role={variant === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function LoadingState({ children }: { children: ReactNode }) {
  return <p className="portal-loading" role="status">{children}</p>;
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="portal-empty">
      <span className="portal-empty-mark" aria-hidden="true">—</span>
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  );
}

export function PlanCard({
  plan,
  to,
}: {
  plan: PublicPlan;
  to: string;
}) {
  return (
    <article className="portal-plan-card">
      <div className="portal-plan-top">
        <div>
          <p className="portal-eyebrow">{plan.featured ? 'FORFAIT EN VEDETTE' : 'FORFAIT'}</p>
          <h2>{plan.name}</h2>
        </div>
        <span className="portal-plan-mark" aria-hidden="true">{plan.icon ?? 'Wi-Fi'}</span>
      </div>
      {(plan.shortDescription ?? plan.description) && (
        <p className="portal-plan-description">{plan.shortDescription ?? plan.description}</p>
      )}
      <p className="portal-plan-price">{formatPrice(plan.price)}</p>
      <dl className="portal-plan-facts">
        <div><dt>Temps de connexion</dt><dd>{formatDuration(plan.durationSeconds)}</dd></div>
        <div><dt>Validité</dt><dd>{plan.validitySeconds === null ? 'Sans limite indiquée' : formatDuration(plan.validitySeconds)}</dd></div>
        {plan.validitySeconds !== null && (
          <div>
            <dt>Début de validité</dt>
            <dd>{plan.validityStartRule === 'FIRST_CONNECTION' ? 'Première connexion' : 'Paiement confirmé'}</dd>
          </div>
        )}
        <div><dt>Appareils</dt><dd>1 appareil</dd></div>
      </dl>
      <Link className="portal-button portal-button-primary portal-plan-action" to={to}>Choisir ce forfait</Link>
    </article>
  );
}

export function PortalNotFound() {
  return (
    <section className="portal-page portal-not-found">
      <p className="portal-eyebrow">PAGE INTROUVABLE</p>
      <h1>Cette page n’existe pas.</h1>
      <p className="portal-lead">Vérifiez l’adresse ou revenez à l’accueil du portail.</p>
      <Link className="portal-button portal-button-primary" to="/portal">Retour à l’accueil</Link>
    </section>
  );
}
