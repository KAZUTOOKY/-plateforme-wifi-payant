import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { AccessControlProvider, AccessControlResult } from './access-control-provider';

@Injectable()
export class MockAccessControlProvider implements AccessControlProvider {
  readonly mode = 'MOCK' as const;

  private result(accessPassId: string, authorized: boolean, message: string): AccessControlResult {
    return {
      authorized,
      mode: 'MOCK',
      internetAccess: false,
      reference: createHash('sha256').update(`${accessPassId}:${randomUUID()}`).digest('hex').slice(0, 32),
      message,
    };
  }

  async provisionAccess(accessPassId: string, _trustedDeviceIdentifier: string) {
    return this.result(accessPassId, true, 'Autorisation mock préparée.');
  }
  async authorizeDevice(accessPassId: string, _trustedDeviceIdentifier: string) {
    return this.result(accessPassId, true, 'Autorisation mock accordée.');
  }
  async suspendAccess(accessPassId: string) {
    return this.result(accessPassId, false, 'Suspension mock appliquée.');
  }
  async resumeAccess(accessPassId: string) {
    return this.result(accessPassId, true, 'Reprise mock appliquée.');
  }
  async revokeAccess(accessPassId: string) {
    return this.result(accessPassId, false, 'Révocation mock appliquée.');
  }
  async getAccessStatus(accessPassId: string) {
    return this.result(accessPassId, false, 'Statut mock seulement.');
  }
}
