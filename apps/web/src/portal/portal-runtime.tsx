import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  PortalApiError,
  getPortalConfiguration,
  submitPortalContext,
  type PortalPublicConfiguration,
  type PortalRedirectContext,
  type PortalRedirectInput,
} from './portal-api';

interface PortalRuntimeValue {
  configuration: PortalPublicConfiguration | null;
  configurationError: string;
  redirectContext: PortalRedirectContext | null;
  redirectContextError: string;
  redirectContextLoading: boolean;
}

const PortalRuntimeContext = createContext<PortalRuntimeValue | null>(null);

function firstValue(params: URLSearchParams, ...keys: string[]): string | undefined {
  const found = keys.flatMap((key) => params.getAll(key));
  if (found.length > 1) throw new Error('Un paramètre de redirection est dupliqué.');
  return found[0];
}

function readRedirectInput(search: string): PortalRedirectInput | null {
  const params = new URLSearchParams(search);
  const context: PortalRedirectInput = {};
  const networkId = firstValue(params, 'networkId', 'network_id');
  const routerId = firstValue(params, 'routerId', 'router_id');
  const clientIp = firstValue(params, 'clientIp', 'ip');
  const sessionId = firstValue(params, 'sessionId', 'session_id');
  const deviceId = firstValue(params, 'deviceId', 'device_id', 'mac');
  const returnUrl = firstValue(params, 'returnUrl', 'dst');
  if (networkId) context.networkId = networkId;
  if (routerId) context.routerId = routerId;
  if (clientIp) context.clientIp = clientIp;
  if (sessionId) context.sessionId = sessionId;
  if (deviceId) context.deviceId = deviceId;
  if (returnUrl) context.returnUrl = returnUrl;
  return Object.keys(context).length > 0 ? context : null;
}

export function PortalRuntimeProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [configuration, setConfiguration] = useState<PortalPublicConfiguration | null>(null);
  const [configurationError, setConfigurationError] = useState('');
  const [redirectContext, setRedirectContext] = useState<PortalRedirectContext | null>(null);
  const [redirectContextError, setRedirectContextError] = useState('');
  const [redirectContextLoading, setRedirectContextLoading] = useState(false);

  useEffect(() => {
    let active = true;
    void getPortalConfiguration()
      .then((result) => {
        if (active) {
          setConfiguration(result);
          setConfigurationError('');
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setConfigurationError(
            reason instanceof PortalApiError
              ? reason.message
              : 'Impossible de charger la configuration du portail.',
          );
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (location.pathname.replace(/\/$/, '') !== '/portal') return;
    let input: PortalRedirectInput | null;
    try {
      input = readRedirectInput(location.search);
    } catch (reason) {
      setRedirectContextError(reason instanceof Error ? reason.message : 'Paramètres de redirection invalides.');
      navigate('/portal', { replace: true });
      return;
    }
    if (!input) return;

    let active = true;
    setRedirectContext(null);
    setRedirectContextError('');
    setRedirectContextLoading(true);
    void submitPortalContext(input)
      .then((result) => {
        if (active) setRedirectContext(result);
      })
      .catch((reason: unknown) => {
        if (active) {
          setRedirectContextError(
            reason instanceof PortalApiError
              ? reason.message
              : 'Impossible de valider le contexte de redirection.',
          );
        }
      })
      .finally(() => {
        if (active) {
          setRedirectContextLoading(false);
          navigate('/portal', { replace: true });
        }
      });
    return () => { active = false; };
  }, [location.pathname, location.search, navigate]);

  const value = useMemo(
    () => ({
      configuration,
      configurationError,
      redirectContext,
      redirectContextError,
      redirectContextLoading,
    }),
    [
      configuration,
      configurationError,
      redirectContext,
      redirectContextError,
      redirectContextLoading,
    ],
  );
  return <PortalRuntimeContext.Provider value={value}>{children}</PortalRuntimeContext.Provider>;
}

export function usePortalRuntime(): PortalRuntimeValue {
  const context = useContext(PortalRuntimeContext);
  if (!context) throw new Error('usePortalRuntime must be used within PortalRuntimeProvider.');
  return context;
}
