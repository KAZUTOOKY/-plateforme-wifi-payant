import { SetMetadata } from '@nestjs/common';
import type { AdminRole } from '@prisma/client';

export const ROLES_KEY = 'allowed-admin-roles';
export const Roles = (...roles: AdminRole[]) => SetMetadata(ROLES_KEY, roles);
