import { Injectable } from '@nestjs/common';
import type { NetworkProvider } from './network-provider';

@Injectable()
export class SimulatedNetworkProvider implements NetworkProvider {
  readonly mode = 'SIMULATION' as const;

  async authorize(_accessPassId: string) {
    return this.noInternetResult();
  }

  async suspend(_accessPassId: string) {
    return this.noInternetResult();
  }

  async revoke(_accessPassId: string) {
    return this.noInternetResult();
  }

  private noInternetResult() {
    return {
      mode: this.mode,
      internetAccess: false as const,
    };
  }
}
