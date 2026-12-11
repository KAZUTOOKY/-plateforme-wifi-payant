export const ACCESS_CONTROL_PROVIDER = Symbol('ACCESS_CONTROL_PROVIDER');

export interface AccessControlResult {
  authorized: boolean;
  mode: 'MOCK';
  internetAccess: false;
  reference: string;
  message: string;
}

export interface AccessControlProvider {
  readonly mode: 'MOCK';
  provisionAccess(accessPassId: string, trustedDeviceIdentifier: string): Promise<AccessControlResult>;
  authorizeDevice(accessPassId: string, trustedDeviceIdentifier: string): Promise<AccessControlResult>;
  suspendAccess(accessPassId: string): Promise<AccessControlResult>;
  resumeAccess(accessPassId: string): Promise<AccessControlResult>;
  revokeAccess(accessPassId: string): Promise<AccessControlResult>;
  getAccessStatus(accessPassId: string): Promise<AccessControlResult>;
}
