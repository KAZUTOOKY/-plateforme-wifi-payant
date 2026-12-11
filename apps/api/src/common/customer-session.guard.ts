import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { CustomerStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const CUSTOMER_SESSION_COOKIE = 'wifi_customer';

export interface CustomerRequest extends Request {
  customer: { id: string };
  customerSessionId: string;
}

@Injectable()
export class CustomerSessionGuard implements CanActivate {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<CustomerRequest>();
    const token = request.cookies?.[CUSTOMER_SESSION_COOKIE];
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new UnauthorizedException('Session client invalide ou expirée.');
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const session = await this.prisma.customerSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        customer: { select: { id: true, status: true } },
      },
    });
    const now = new Date();
    if (session && !session.revokedAt && session.expiresAt <= now) {
      await this.prisma.customerSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.customer.status !== CustomerStatus.ACTIVE
    ) {
      throw new UnauthorizedException('Session client invalide ou expirée.');
    }

    request.customer = { id: session.customer.id };
    request.customerSessionId = session.id;
    return true;
  }
}
