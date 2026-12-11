import type { Request } from 'express';
import type { AdminRole } from '@prisma/client';

export interface AuthenticatedRequest extends Request {
  user: {
    sub: string;
    email: string;
    role: AdminRole;
  };
}
