export const NETWORK_PROVIDER = Symbol('NETWORK_PROVIDER');

export interface NetworkProvider {
  readonly mode: 'SIMULATION';
  authorize(accessPassId: string): Promise<{
    mode: 'SIMULATION';
    internetAccess: false;
  }>;
  suspend(accessPassId: string): Promise<{
    mode: 'SIMULATION';
    internetAccess: false;
  }>;
  revoke(accessPassId: string): Promise<{
    mode: 'SIMULATION';
    internetAccess: false;
  }>;
}
