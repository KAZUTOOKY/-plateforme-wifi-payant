import {
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AdminRole, AdminStatus } from '@prisma/client';
import { hash, verify } from '@node-rs/argon2';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateAdminDto } from './dto/create-admin.dto';

const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AdminIdentity {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
}

interface AuthResult {
  accessToken: string;
  refreshToken: string;
  admin: AdminIdentity;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JwtService) private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string): Promise<AuthResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const admin = await this.prisma.adminUser.findUnique({
      where: { email: normalizedEmail },
    });

    if (
      !admin ||
      admin.status !== AdminStatus.ACTIVE ||
      !(await verify(admin.passwordHash, password))
    ) {
      await this.prisma.auditLog.create({
        data: {
          action: 'ADMIN_LOGIN_FAILED',
          resource: 'AdminUser',
          details: { email: normalizedEmail },
        },
      });
      throw new UnauthorizedException('Identifiants invalides.');
    }

    const refreshToken = randomBytes(32).toString('base64url');
    const now = new Date();
    const session = await this.prisma.$transaction(async (transaction) => {
      const createdSession = await transaction.refreshToken.create({
        data: {
          tokenHash: this.digest(refreshToken),
          adminId: admin.id,
          expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
        },
      });
      await transaction.adminUser.update({
        where: { id: admin.id },
        data: { lastLoginAt: now },
      });
      await transaction.auditLog.create({
        data: {
          adminId: admin.id,
          action: 'ADMIN_LOGIN',
          resource: 'AdminUser',
          resourceId: admin.id,
        },
      });
      return createdSession;
    });
    return {
      accessToken: await this.issueAccessToken(admin, session.id),
      refreshToken,
      admin: this.toIdentity(admin),
    };
  }

  async refresh(rawToken: string | undefined): Promise<AuthResult> {
    if (!rawToken) throw new UnauthorizedException('Session invalide ou expirée.');
    const tokenHash = this.digest(rawToken);
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { admin: true },
    });
    const now = new Date();
    if (
      !record ||
      record.revokedAt ||
      record.expiresAt <= now ||
      record.admin.status !== AdminStatus.ACTIVE
    ) {
      throw new UnauthorizedException('Session invalide ou expirée.');
    }

    const nextRefreshToken = randomBytes(32).toString('base64url');
    const newSession = await this.prisma.$transaction(async (transaction) => {
      const revoked = await transaction.refreshToken.updateMany({
        where: { id: record.id, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now },
      });
      if (revoked.count !== 1) {
        throw new UnauthorizedException('Session déjà utilisée.');
      }
      const createdSession = await transaction.refreshToken.create({
        data: {
          tokenHash: this.digest(nextRefreshToken),
          adminId: record.adminId,
          expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId: record.adminId,
          action: 'ADMIN_SESSION_REFRESHED',
          resource: 'RefreshToken',
          resourceId: record.id,
        },
      });
      return createdSession;
    });
    return {
      accessToken: await this.issueAccessToken(record.admin, newSession.id),
      refreshToken: nextRefreshToken,
      admin: this.toIdentity(record.admin),
    };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const tokenHash = this.digest(rawToken);
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });
    if (!record || record.revokedAt) return;

    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: record.id },
        data: { revokedAt: new Date() },
      }),
      this.prisma.auditLog.create({
        data: {
          adminId: record.adminId,
          action: 'ADMIN_LOGOUT',
          resource: 'RefreshToken',
          resourceId: record.id,
        },
      }),
    ]);
  }

  async createAdmin(input: CreateAdminDto, actorId: string): Promise<AdminIdentity> {
    const email = input.email.trim().toLowerCase();
    if (input.role === AdminRole.SUPER_ADMIN) {
      const actor = await this.prisma.adminUser.findUnique({
        where: { id: actorId },
        select: { role: true },
      });
      if (actor?.role !== AdminRole.SUPER_ADMIN) {
        throw new UnauthorizedException('Permission insuffisante.');
      }
    }

    const passwordHash = await hash(input.password, {
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    try {
      const admin = await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.adminUser.create({
          data: {
            name: input.name.trim(),
            email,
            passwordHash,
            role: input.role,
          },
        });
        await transaction.auditLog.create({
          data: {
            adminId: actorId,
            action: 'ADMIN_CREATED',
            resource: 'AdminUser',
            resourceId: created.id,
            details: { role: created.role },
          },
        });
        return created;
      });
      return this.toIdentity(admin);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Un administrateur avec cet e-mail existe déjà.');
      }
      throw error;
    }
  }

  private issueAccessToken(
    admin: {
    id: string;
    name: string;
    email: string;
    role: AdminRole;
    },
    sessionId: string,
  ): Promise<string> {
    return this.jwt.signAsync({
        sub: admin.id,
        email: admin.email,
        role: admin.role,
        sid: sessionId,
      });
  }

  private toIdentity(admin: {
    id: string;
    name: string;
    email: string;
    role: AdminRole;
  }): AdminIdentity {
    return {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
    };
  }

  private digest(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
