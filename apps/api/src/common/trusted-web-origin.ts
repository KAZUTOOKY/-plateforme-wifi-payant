import { ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';

export function assertTrustedWebOrigin(request: Request): void {
  const origin = request.header('origin');
  const trustedOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
  if (origin !== trustedOrigin) {
    throw new ForbiddenException('Origine non autorisée.');
  }
}
