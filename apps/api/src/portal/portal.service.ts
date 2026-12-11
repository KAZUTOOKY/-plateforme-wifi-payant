import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { isIP } from 'node:net';
import type { PortalContextDto } from './dto/portal-context.dto';

const SAFE_NETWORK_NAME = 'Réseau Wi-Fi';

interface PortalConfiguration {
  networkName: string;
  networkId: string | null;
  routerId: string | null;
  publicPortalUrl: string | null;
  ssid: string | null;
  walledGardenHosts: string[];
}

@Injectable()
export class PortalService {
  getPublicConfiguration() {
    const config = this.readConfiguration();
    return {
      networkName: config.networkName,
      networkId: config.networkId,
      publicPortalUrl: config.publicPortalUrl,
      simulationMode: true as const,
      networkAvailability: 'UNKNOWN' as const,
    };
  }

  getAdminConfiguration() {
    const config = this.readConfiguration();
    return {
      ...config,
      simulationMode: true as const,
      returnOrigins: this.readAllowedReturnOrigins(),
    };
  }

  captureContext(input: PortalContextDto) {
    this.assertSimulationEnabled();
    const config = this.readConfiguration();
    const returnUrlValidated = input.returnUrl
      ? this.validateReturnUrl(input.returnUrl)
      : null;

    return {
      simulationMode: true as const,
      trusted: false as const,
      networkName: config.networkName,
      networkId: input.networkId ?? config.networkId,
      networkIdMatchesConfiguration: Boolean(
        input.networkId && config.networkId && input.networkId === config.networkId,
      ),
      routerId: input.routerId ?? config.routerId,
      routerIdMatchesConfiguration: Boolean(
        input.routerId && config.routerId && input.routerId === config.routerId,
      ),
      clientIp: input.clientIp ?? null,
      sessionId: input.sessionId ?? null,
      deviceIdentifierReceived: Boolean(input.deviceId),
      returnUrlValidated,
    };
  }

  private readConfiguration(): PortalConfiguration {
    const publicPortalUrl = process.env.PORTAL_PUBLIC_URL?.trim();
    const normalizedPortalUrl = publicPortalUrl
      ? this.validatePublicPortalUrl(publicPortalUrl)
      : null;

    const networkName = process.env.PORTAL_NETWORK_NAME?.trim() || SAFE_NETWORK_NAME;
    const networkId = process.env.PORTAL_NETWORK_ID?.trim() || null;
    const routerId = process.env.PORTAL_ROUTER_ID?.trim() || null;
    const ssid = process.env.PORTAL_WIFI_SSID?.trim() || null;
    if (networkName.length > 80) {
      throw new InternalServerErrorException('PORTAL_NETWORK_NAME est trop long.');
    }
    if ([networkId, routerId].some((identifier) =>
      identifier !== null && !/^[a-zA-Z0-9._:-]{1,80}$/.test(identifier),
    )) {
      throw new InternalServerErrorException('Un identifiant de configuration réseau est invalide.');
    }
    if (ssid && Buffer.byteLength(ssid, 'utf8') > 32) {
      throw new InternalServerErrorException('PORTAL_WIFI_SSID dépasse 32 octets UTF-8.');
    }

    return {
      networkName,
      networkId,
      routerId,
      publicPortalUrl: normalizedPortalUrl,
      ssid,
      walledGardenHosts: this.readWalledGardenHosts(
        normalizedPortalUrl ? new URL(normalizedPortalUrl).hostname : null,
      ),
    };
  }

  private validatePublicPortalUrl(value: string): string {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new InternalServerErrorException('PORTAL_PUBLIC_URL n’est pas une URL valide.');
    }

    if (
      url.protocol !== 'https:' ||
      !this.isPublicHostname(url.hostname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !['/', '/portal', '/portal/'].includes(url.pathname)
    ) {
      throw new InternalServerErrorException(
        'PORTAL_PUBLIC_URL doit être une URL HTTPS publique vers /portal.',
      );
    }

    url.pathname = '/portal';
    return url.toString();
  }

  private readAllowedReturnOrigins(): string[] {
    const rawOrigins = process.env.PORTAL_ALLOWED_RETURN_ORIGINS
      ?.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean) ?? [];
    return rawOrigins.map((origin) => {
      let url: URL;
      try {
        url = new URL(origin);
      } catch {
        throw new InternalServerErrorException(
          'PORTAL_ALLOWED_RETURN_ORIGINS contient une origine invalide.',
        );
      }

      const localDevelopmentOrigin =
        process.env.NODE_ENV !== 'production' &&
        process.env.SIMULATION_MODE === 'true' &&
        url.protocol === 'http:' &&
        this.isLocalHostname(url.hostname);
      if (
        (!localDevelopmentOrigin &&
          (url.protocol !== 'https:' || !this.isPublicHostname(url.hostname))) ||
        url.origin !== origin ||
        url.username ||
        url.password ||
        url.pathname !== '/' ||
        url.search ||
        url.hash
      ) {
        throw new InternalServerErrorException(
          'PORTAL_ALLOWED_RETURN_ORIGINS doit contenir uniquement des origines HTTPS exactes.',
        );
      }
      return url.origin;
    });
  }

  private validateReturnUrl(value: string): string {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new BadRequestException('URL de retour invalide.');
    }

    const allowedOrigins = this.readAllowedReturnOrigins();
    const localDevelopmentUrl =
      process.env.NODE_ENV !== 'production' &&
      process.env.SIMULATION_MODE === 'true' &&
      url.protocol === 'http:' &&
      this.isLocalHostname(url.hostname);
    if (
      (!localDevelopmentUrl &&
        (url.protocol !== 'https:' || !this.isPublicHostname(url.hostname))) ||
      !allowedOrigins.includes(url.origin) ||
      url.username ||
      url.password ||
      url.hash ||
      [...url.searchParams.keys()].some((key) =>
        /^(access[_-]?token|api[_-]?key|auth(?:orization)?|chap(?:[-_].*)?|client(?:[_-]?(?:id|secret))?|credential(?:s)?|device(?:[_-]?id)?|email|login|mac|msisdn|network[_-]?id|pass(?:word)?|phone(?:[_-]?number)?|pwd|router[_-]?id|secret|session(?:[_-]?id)?|token|user(?:name)?)$/i.test(key),
      )
    ) {
      throw new BadRequestException('URL de retour non autorisée.');
    }

    return url.toString();
  }

  private isLocalHostname(hostname: string): boolean {
    return ['localhost', '127.0.0.1', '[::1]'].includes(hostname.toLowerCase());
  }

  private isPublicHostname(hostname: string): boolean {
    const normalizedHostname = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
      normalizedHostname.includes('.') &&
      isIP(normalizedHostname) === 0 &&
      normalizedHostname !== 'localhost' &&
      !normalizedHostname.endsWith('.localhost') &&
      !normalizedHostname.endsWith('.local')
    );
  }

  private readWalledGardenHosts(portalHost: string | null): string[] {
    const configuredHosts = process.env.PORTAL_WALLED_GARDEN_HOSTS
      ?.split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean) ?? [];
    for (const host of configuredHosts) {
      if (
        host.length > 253 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/.test(
          host,
        )
      ) {
        throw new InternalServerErrorException(
          'PORTAL_WALLED_GARDEN_HOSTS contient un nom d’hôte invalide.',
        );
      }
    }
    return [...new Set([...configuredHosts, ...(portalHost ? [portalHost] : [])])];
  }

  private assertSimulationEnabled(): void {
    if (
      process.env.NODE_ENV === 'production' ||
      process.env.SIMULATION_MODE !== 'true'
    ) {
      throw new ForbiddenException('Le contexte Hotspot simulé est désactivé.');
    }
  }
}
