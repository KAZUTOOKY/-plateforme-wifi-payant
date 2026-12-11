process.env.NODE_ENV = 'test';
process.env.SIMULATION_MODE = 'true';
process.env.JWT_ACCESS_SECRET ??= 'test-only-secret-that-is-long-enough-123456789';
process.env.WEB_ORIGIN ??= 'http://localhost:5173';
process.env.CUSTOMER_OTP_PROVIDER ??= 'test';
process.env.CUSTOMER_OTP_PEPPER ??= 'test-only-customer-otp-secret-32-characters';
