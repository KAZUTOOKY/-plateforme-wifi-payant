import { ForbiddenException, Injectable } from '@nestjs/common';

export const OTP_DELIVERY_PROVIDER = Symbol('OTP_DELIVERY_PROVIDER');

export interface OtpDeliveryResult {
  mode: 'SIMULATION';
  testCode: string;
}

export interface OtpDeliveryProvider {
  deliver(phone: string, code: string): Promise<OtpDeliveryResult>;
}

@Injectable()
export class TestOtpDeliveryProvider implements OtpDeliveryProvider {
  async deliver(_phone: string, code: string): Promise<OtpDeliveryResult> {
    if (process.env.NODE_ENV === 'production' || process.env.SIMULATION_MODE !== 'true') {
      throw new ForbiddenException('Le fournisseur OTP de test est désactivé.');
    }
    return { mode: 'SIMULATION', testCode: code };
  }
}
