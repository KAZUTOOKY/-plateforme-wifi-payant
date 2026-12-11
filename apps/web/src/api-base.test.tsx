import { describe, expect, it } from 'vitest';
import { normalizeApiBaseUrl } from './api-base';

describe('API base URL configuration', () => {
  it('accepts a public HTTPS API base and normalizes its trailing slash', () => {
    expect(normalizeApiBaseUrl('https://api.example.test/api/', false))
      .toBe('https://api.example.test/api');
  });

  it('allows HTTP loopback only during development', () => {
    expect(normalizeApiBaseUrl('http://localhost:3000/api', true))
      .toBe('http://localhost:3000/api');
    expect(() => normalizeApiBaseUrl('http://api.example.test/api', true))
      .toThrow('HTTPS publique');
    expect(() => normalizeApiBaseUrl('http://localhost:3000/api', false))
      .toThrow('HTTPS publique');
  });

  it.each([
    'https://user:password@api.example.test/api',
    'https://api.example.test/api?token=secret',
    'https://localhost/api',
    'https://127.0.0.1/api',
    'https://api.example.test/v1',
    'not-an-absolute-url',
  ])('rejects unsafe or malformed API base: %s', (value) => {
    expect(() => normalizeApiBaseUrl(value, false)).toThrow();
  });
});
