import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from './authenticated-request';

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.header('authorization');
    const token = authorization?.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length)
      : undefined;

    if (!token) {
      throw new UnauthorizedException('Authentification requise.');
    }

    let payload: AuthenticatedRequest['user'] & { sid: string };
    try {
      payload = await this.jwt.verifyAsync<
        AuthenticatedRequest['user'] & { sid: string }
      >(token);
    } catch {
      throw new UnauthorizedException('Jeton invalide ou expiré.');
    }
    if (!payload.sub || !payload.email || !payload.role || !payload.sid) {
      throw new UnauthorizedException('Jeton invalide.');
    }

    const session = await this.prisma.refreshToken.findUnique({
      where: { id: payload.sid },
      select: {
        revokedAt: true,
        expiresAt: true,
        admin: { select: { status: true } },
      },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.admin.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Session invalide ou expirée.');
    }
    request.user = payload;
    return true;
  }
}
