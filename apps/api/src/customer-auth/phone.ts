import { BadRequestException } from '@nestjs/common';
import { parsePhoneNumber } from 'libphonenumber-js';

export function normalizePhone(value: string): string {
  const parsed = parsePhoneNumber(value.trim(), 'CI');
  if (!parsed || !parsed.isValid()) {
    throw new BadRequestException('Numéro de téléphone invalide.');
  }
  return parsed.number;
}

export function maskPhone(value: string): string {
  const parsed = parsePhoneNumber(value);
  if (!parsed) return 'Numéro masqué';
  return `+${parsed.countryCallingCode} ••••••${parsed.nationalNumber.slice(-2)}`;
}
