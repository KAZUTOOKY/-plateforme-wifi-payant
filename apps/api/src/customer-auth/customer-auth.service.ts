import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { CustomerOtpPurpose, CustomerStatus, Prisma } from '@prisma/client';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { maskPhone, normalizePhone } from './phone';
import {
  OTP_DELIVERY_PROVIDER,
  type OtpDeliveryProvider,
} from './otp-provider';

const CUSTOMER_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_OTP_ATTEMPTS = 5;

interface IssuedOtp {
  phone: string;
  testCode: string;
  expiresAt: Date;
  resendAfterSeconds: number;
}

@Injectable()
export class CustomerAuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OTP_DELIVERY_PROVIDER) private readonly otpProvider: OtpDeliveryProvider,
  ) {}

  async requestLoginOtp(rawPhone: string) {
    const issued = await this.issueOtp(rawPhone, CustomerOtpPurpose.LOGIN, null);
    return {
      message: 'Code de test créé. Aucun SMS réel n’a été envoyé.',
      phoneMasked: maskPhone(issued.phone),
      expiresAt: issued.expiresAt.toISOString(),
      resendAfterSeconds: issued.resendAfterSeconds,
      simulationMode: true as const,
      testCode: issued.testCode,
    };
  }

  async verifyLoginOtp(rawPhone: string, code: string) {
    this.assertTestOtpMode();
    const phone = normalizePhone(rawPhone);
    const phoneHash = this.digest(`phone:${phone}`);
    const sessionToken = randomBytes(32).toString('base64url');
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (transaction) => {
      await this.lockPhone(transaction, phoneHash);
      const valid = await this.consumeChallenge(
        transaction,
        phoneHash,
        CustomerOtpPurpose.LOGIN,
        null,
        code,
        now,
      );
      if (!valid) return { kind: 'invalid' as const };

      let customer = await transaction.customer.findUnique({ where: { phone } });
      if (customer && customer.status !== CustomerStatus.ACTIVE) {
        await transaction.auditLog.create({
          data: {
            action: 'CUSTOMER_LOGIN_BLOCKED',
            resource: 'Customer',
            resourceId: customer.id,
            details: { reason: 'ACCOUNT_NOT_ACTIVE', method: 'OTP_SIMULATION' },
          },
        });
        return { kind: 'inactive' as const };
      }

      customer = customer
        ? await transaction.customer.update({
            where: { id: customer.id },
            data: { phoneVerifiedAt: customer.phoneVerifiedAt ?? now, lastLoginAt: now },
          })
        : await transaction.customer.create({
            data: {
              identifier: `otp:${randomUUID()}`,
              phone,
              phoneVerifiedAt: now,
              lastLoginAt: now,
              status: CustomerStatus.ACTIVE,
            },
          });

      const sessionExpiresAt = new Date(now.getTime() + CUSTOMER_SESSION_TTL_MS);
      const session = await transaction.customerSession.create({
        data: {
          tokenHash: this.hashSessionToken(sessionToken),
          customerId: customer.id,
          expiresAt: sessionExpiresAt,
        },
      });
      await transaction.auditLog.create({
        data: {
          action: 'CUSTOMER_LOGIN',
          resource: 'Customer',
          resourceId: customer.id,
          details: { method: 'OTP_SIMULATION' },
        },
      });
      return { kind: 'success' as const, customer, session, sessionToken };
    });

    if (outcome.kind === 'invalid') {
      throw new UnauthorizedException('Code invalide ou expiré. Demandez un nouveau code.');
    }
    if (outcome.kind === 'inactive') {
      throw new ForbiddenException('Ce compte client ne peut pas ouvrir de session.');
    }
    return {
      sessionToken: outcome.sessionToken,
      sessionExpiresAt: outcome.session.expiresAt,
      simulationMode: true as const,
      customer: this.toCustomerIdentity(outcome.customer),
    };
  }

  async requestPhoneChangeOtp(customerId: string, rawPhone: string) {
    const phone = normalizePhone(rawPhone);
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { phone: true, status: true },
    });
    if (!customer || customer.status !== CustomerStatus.ACTIVE) {
      throw new ForbiddenException('Ce compte client ne peut pas modifier son numéro.');
    }
    if (customer.phone === phone) {
      throw new ConflictException('Le numéro saisi est déjà associé à ce compte.');
    }
    const issued = await this.issueOtp(
      phone,
      CustomerOtpPurpose.PHONE_CHANGE,
      customerId,
    );
    return {
      message: 'Code de test créé. Aucun SMS réel n’a été envoyé.',
      phoneMasked: maskPhone(issued.phone),
      expiresAt: issued.expiresAt.toISOString(),
      resendAfterSeconds: issued.resendAfterSeconds,
      simulationMode: true as const,
      testCode: issued.testCode,
    };
  }

  async changePhone(customerId: string, rawPhone: string, code: string) {
    this.assertTestOtpMode();
    const phone = normalizePhone(rawPhone);
    const phoneHash = this.digest(`phone:${phone}`);
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (transaction) => {
      await this.lockPhone(transaction, phoneHash);
      const valid = await this.consumeChallenge(
        transaction,
        phoneHash,
        CustomerOtpPurpose.PHONE_CHANGE,
        customerId,
        code,
        now,
      );
      if (!valid) return { kind: 'invalid' as const };

      const currentCustomer = await transaction.customer.findUnique({
        where: { id: customerId },
        select: { status: true },
      });
      if (!currentCustomer || currentCustomer.status !== CustomerStatus.ACTIVE) {
        return { kind: 'inactive' as const };
      }
      const phoneOwner = await transaction.customer.findUnique({
        where: { phone },
        select: { id: true },
      });
      if (phoneOwner && phoneOwner.id !== customerId) {
        await transaction.auditLog.create({
          data: {
            action: 'CUSTOMER_PHONE_CHANGE_REJECTED',
            resource: 'Customer',
            resourceId: customerId,
            details: { reason: 'PHONE_ALREADY_REGISTERED' },
          },
        });
        return { kind: 'taken' as const };
      }

      const customer = await transaction.customer.update({
        where: { id: customerId },
        data: { phone, phoneVerifiedAt: now },
      });
      await transaction.customerSession.updateMany({
        where: { customerId, revokedAt: null },
        data: { revokedAt: now },
      });
      await transaction.auditLog.create({
        data: {
          action: 'CUSTOMER_PHONE_CHANGED',
          resource: 'Customer',
          resourceId: customerId,
          details: { verified: true, sessionsRevoked: true },
        },
      });
      return { kind: 'success' as const, customer };
    });

    if (outcome.kind === 'invalid') {
      throw new UnauthorizedException('Code invalide ou expiré. Demandez un nouveau code.');
    }
    if (outcome.kind === 'inactive') {
      throw new ForbiddenException('Ce compte client ne peut pas modifier son numéro.');
    }
    if (outcome.kind === 'taken') {
      throw new ConflictException('Ce numéro est déjà associé à un compte.');
    }
    return {
      simulationMode: true as const,
      customer: this.toCustomerIdentity(outcome.customer),
    };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken || !/^[A-Za-z0-9_-]{43}$/.test(rawToken)) return;
    const tokenHash = this.hashSessionToken(rawToken);
    const session = await this.prisma.customerSession.findUnique({
      where: { tokenHash },
      select: { id: true, customerId: true, revokedAt: true },
    });
    if (!session || session.revokedAt) return;
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.customerSession.update({
        where: { id: session.id },
        data: { revokedAt: now },
      }),
      this.prisma.auditLog.create({
        data: {
          action: 'CUSTOMER_LOGOUT',
          resource: 'Customer',
          resourceId: session.customerId,
          details: { sessionRevoked: true },
        },
      }),
    ]);
  }

  private async issueOtp(
    rawPhone: string,
    purpose: CustomerOtpPurpose,
    customerId: string | null,
  ): Promise<IssuedOtp> {
    this.assertTestOtpMode();
    const phone = normalizePhone(rawPhone);
    const phoneHash = this.digest(`phone:${phone}`);
    const now = new Date();
    const ttlSeconds = this.setting('CUSTOMER_OTP_TTL_SECONDS', 300, 60, 600);
    const resendAfterSeconds = this.setting('CUSTOMER_OTP_RESEND_SECONDS', 60, 10, 3600);
    const maxDaily = this.setting('CUSTOMER_OTP_MAX_DAILY', 5, 1, 10);
    const code = randomInt(100_000, 1_000_000).toString();
    const challengeId = randomUUID();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    await this.prisma.$transaction(async (transaction) => {
      await this.lockPhone(transaction, phoneHash);
      const recentChallenge = await transaction.customerOtpChallenge.findFirst({
        where: {
          phoneHash,
          purpose,
          createdAt: { gt: new Date(now.getTime() - resendAfterSeconds * 1000) },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (recentChallenge) {
        throw new HttpException('Attendez avant de demander un autre code.', HttpStatus.TOO_MANY_REQUESTS);
      }

      const dailyRequests = await transaction.customerOtpChallenge.count({
        where: { phoneHash, createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
      });
      if (dailyRequests >= maxDaily) {
        throw new HttpException('La limite quotidienne de codes est atteinte.', HttpStatus.TOO_MANY_REQUESTS);
      }

      await transaction.customerOtpChallenge.updateMany({
        where: {
          phoneHash,
          purpose,
          customerId,
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      await transaction.customerOtpChallenge.create({
        data: {
          id: challengeId,
          phoneHash,
          customerId,
          purpose,
          codeHash: this.digest(`otp:${challengeId}:${code}`),
          expiresAt,
        },
      });
      await transaction.auditLog.create({
        data: {
          action: 'CUSTOMER_OTP_REQUESTED',
          resource: 'CustomerOtpChallenge',
          resourceId: challengeId,
          details: { purpose, deliveryMode: 'SIMULATION' },
        },
      });
    });

    const delivery = await this.otpProvider.deliver(phone, code);
    return {
      phone,
      testCode: delivery.testCode,
      expiresAt,
      resendAfterSeconds,
    };
  }

  private async consumeChallenge(
    transaction: Prisma.TransactionClient,
    phoneHash: string,
    purpose: CustomerOtpPurpose,
    customerId: string | null,
    code: string,
    now: Date,
  ): Promise<boolean> {
    const challenge = await transaction.customerOtpChallenge.findFirst({
      where: { phoneHash, purpose, customerId, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge) return false;

    const maxAttempts = this.setting('CUSTOMER_OTP_MAX_ATTEMPTS', DEFAULT_MAX_OTP_ATTEMPTS, 1, 10);
    if (challenge.expiresAt <= now || challenge.attempts >= maxAttempts) {
      await transaction.customerOtpChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: now },
      });
      return false;
    }

    const expectedHash = this.digest(`otp:${challenge.id}:${code}`);
    if (!this.matchesDigest(challenge.codeHash, expectedHash)) {
      const attempts = challenge.attempts + 1;
      await transaction.customerOtpChallenge.update({
        where: { id: challenge.id },
        data: {
          attempts,
          ...(attempts >= maxAttempts ? { consumedAt: now } : {}),
        },
      });
      await transaction.auditLog.create({
        data: {
          action: 'CUSTOMER_OTP_REJECTED',
          resource: 'CustomerOtpChallenge',
          resourceId: challenge.id,
          details: { purpose },
        },
      });
      return false;
    }

    await transaction.customerOtpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: now },
    });
    return true;
  }

  private async lockPhone(
    transaction: Prisma.TransactionClient,
    phoneHash: string,
  ): Promise<void> {
    await transaction.$queryRaw<Array<{ locked: number }>>`
      WITH advisory_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtextextended(${phoneHash}, 0))
      )
      SELECT 1::integer AS locked FROM advisory_lock
    `;
  }

  private assertTestOtpMode(): void {
    if (
      process.env.NODE_ENV === 'production' ||
      process.env.SIMULATION_MODE !== 'true' ||
      process.env.CUSTOMER_OTP_PROVIDER !== 'test'
    ) {
      throw new ForbiddenException('Le fournisseur OTP de test est désactivé.');
    }
    const pepper = process.env.CUSTOMER_OTP_PEPPER;
    if (!pepper || pepper.length < 32 || pepper.startsWith('replace-')) {
      throw new InternalServerErrorException('CUSTOMER_OTP_PEPPER doit être configuré avec une valeur aléatoire.');
    }
  }

  private setting(name: string, fallback: number, min: number, max: number): number {
    const raw = process.env[name];
    if (!raw) return fallback;
    if (!/^\d+$/.test(raw)) {
      throw new InternalServerErrorException(`${name} doit être un entier valide.`);
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw new InternalServerErrorException(`${name} est hors limites.`);
    }
    return value;
  }

  private digest(value: string): string {
    const pepper = process.env.CUSTOMER_OTP_PEPPER;
    if (!pepper) {
      throw new InternalServerErrorException('CUSTOMER_OTP_PEPPER doit être configuré.');
    }
    return createHmac('sha256', pepper).update(value).digest('hex');
  }

  private hashSessionToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private matchesDigest(stored: string, calculated: string): boolean {
    const storedBytes = Buffer.from(stored, 'hex');
    const calculatedBytes = Buffer.from(calculated, 'hex');
    return (
      storedBytes.length === calculatedBytes.length &&
      storedBytes.length > 0 &&
      timingSafeEqual(storedBytes, calculatedBytes)
    );
  }

  private toCustomerIdentity(customer: {
    id: string;
    phone: string | null;
    status: CustomerStatus;
    createdAt: Date;
    phoneVerifiedAt: Date | null;
  }) {
    return {
      id: customer.id,
      phoneMasked: customer.phone ? maskPhone(customer.phone) : null,
      phoneVerified: customer.phoneVerifiedAt !== null,
      status: customer.status,
      createdAt: customer.createdAt.toISOString(),
    };
  }
}
