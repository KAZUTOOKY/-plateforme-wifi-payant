import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminRole, PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApplication } from '../src/create-application';

const prisma = new PrismaClient();
const adminEmail = 'root@example.test';
const adminPassword = 'correct-horse-battery-42';
const portalTestEnvironment = {
  PORTAL_NETWORK_NAME: 'Réseau test',
  PORTAL_NETWORK_ID: 'network-test',
  PORTAL_ROUTER_ID: 'router-test',
  PORTAL_WIFI_SSID: 'Test SSID',
  PORTAL_PUBLIC_URL: 'https://wifi.example.test/portal',
  PORTAL_ALLOWED_RETURN_ORIGINS: 'https://return.example.test,http://localhost:5173',
  PORTAL_WALLED_GARDEN_HOSTS: 'assets.example.test',
};
const originalPortalEnvironment = new Map<string, string | undefined>();
let loginClientAddress = 1;

describe('platform API', () => {
  let app: Awaited<ReturnType<typeof createApplication>>;
  let server: ReturnType<typeof app.getHttpServer>;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes('wifi_platform_test')) {
      throw new Error('E2E tests require DATABASE_URL to target wifi_platform_test.');
    }
    for (const [key, value] of Object.entries(portalTestEnvironment)) {
      originalPortalEnvironment.set(key, process.env[key]);
      process.env[key] = value;
    }
    await prisma.$connect();
    app = await createApplication();
    app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
    await app.init();
    server = app.getHttpServer();
  });

  beforeEach(async () => {
    await prisma.$executeRaw`
      TRUNCATE TABLE
        "SessionEvent", "AuditLog", "CustomerNote", "CustomerOtpChallenge",
        "CustomerSession", "DeviceBinding", "AccessSession", "AccessPass",
        "Payment", "Purchase", "Customer", "Plan",
        "RefreshToken", "AdminUser"
      CASCADE
    `;
    const [passwordHash] = await Promise.all([
      hash(adminPassword, { memoryCost: 19_456, timeCost: 2, parallelism: 1 }),
    ]);
    await prisma.adminUser.createMany({
      data: [
        {
          name: 'Root admin',
          email: adminEmail,
          passwordHash,
          role: AdminRole.SUPER_ADMIN,
        },
        {
          name: 'Support admin',
          email: 'support@example.test',
          passwordHash,
          role: AdminRole.SUPPORT,
        },
      ],
    });
  });

  afterAll(async () => {
    await app?.close();
    await prisma.$disconnect();
    for (const [key, value] of originalPortalEnvironment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function login(email = adminEmail) {
    const response = await request(server)
      .post('/api/auth/login')
      .set('x-forwarded-for', `192.0.2.${loginClientAddress++}`)
      .send({ email, password: adminPassword });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body as { accessToken: string };
  }

  async function createPlan(
    token: string,
    durationSeconds = 120,
    validitySeconds?: number,
  ) {
    const response = await request(server)
      .post('/api/plans')
      .set('authorization', `Bearer ${token}`)
      .send({
        name: 'Forfait test',
        price: 250,
        durationSeconds,
        ...(validitySeconds !== undefined ? { validitySeconds } : {}),
      });
    expect(response.status).toBe(201);
    const plan = response.body as { id: string };
    await request(server)
      .patch(`/api/admin/plans/${plan.id}/status`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'ACTIVE' })
      .expect(200);
    return plan;
  }

  async function createPass(
    token: string,
    durationSeconds = 120,
    validitySeconds?: number,
  ) {
    const plan = await createPlan(token, durationSeconds, validitySeconds);
    const response = await request(server)
      .post('/api/simulation/purchases')
      .send({
        planId: plan.id,
        customerIdentifier: `test-customer-${randomUUID()}`,
      });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body as { purchaseId: string; accessPassId: string };
  }

  function requestCustomerOtp(phone: string) {
    return request(server)
      .post('/api/customer-auth/request-otp')
      .send({ phone });
  }

  async function authenticateCustomer(phone: string) {
    const challenge = await requestCustomerOtp(phone).expect(201);
    expect(challenge.body.simulationMode).toBe(true);
    expect(challenge.body.testCode).toMatch(/^\d{6}$/);
    const verification = await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone, code: challenge.body.testCode })
      .expect(201);
    const setCookie = verification.headers['set-cookie'] as string[];
    const cookie = setCookie[0]?.split(';', 1)[0];
    expect(cookie).toMatch(/^wifi_customer=/);
    return { cookie, customer: verification.body.customer };
  }

  async function createCustomerPurchase(customerId: string, planId: string) {
    const purchase = await prisma.purchase.create({
      data: {
        customerId,
        planId,
        planNameSnapshot: 'Forfait test',
        shortDescriptionSnapshot: null,
        descriptionSnapshot: null,
        amount: 250,
        currency: 'XOF',
        durationSeconds: 120,
        validitySecondsSnapshot: null,
        validityStartRule: 'PAYMENT_CONFIRMED',
        conditionsSnapshot: null,
        status: 'PAID',
      },
    });
    const accessPass = await prisma.accessPass.create({
      data: {
        purchaseId: purchase.id,
        initialSeconds: 120,
        remainingSeconds: 90,
        status: 'PAUSED',
      },
    });
    await prisma.sessionEvent.create({
      data: {
        accessPassId: accessPass.id,
        source: 'SIMULATION',
        externalEventId: randomUUID(),
        type: 'DISCONNECTED',
        details: { simulation: true },
      },
    });
    return { purchase, accessPass };
  }

  it('creates one mock payment attempt, confirms it atomically and creates one access pass', async () => {
    const customer = await authenticateCustomer('+2250102030490');
    const adminToken = (await login()).accessToken;
    const plan = await createPlan(adminToken);
    const purchase = await request(server)
      .post('/api/customer/me/purchases')
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ planId: plan.id })
      .expect(201);

    const first = await request(server)
      .post(`/api/customer/me/purchases/${purchase.body.id}/payments`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ paymentMethod: 'ORANGE_MONEY' })
      .expect(201);
    const second = await request(server)
      .post(`/api/customer/me/purchases/${purchase.body.id}/payments`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ paymentMethod: 'ORANGE_MONEY' })
      .expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect(await prisma.payment.count({ where: { purchaseId: purchase.body.id } })).toBe(1);

    await request(server)
      .post(`/api/customer/me/payments/${first.body.id}/simulate/CONFIRMED`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .expect(201);
    expect(await prisma.purchase.findUniqueOrThrow({ where: { id: purchase.body.id } }))
      .toMatchObject({ status: 'PAID' });
    expect(await prisma.accessPass.count({ where: { purchaseId: purchase.body.id } })).toBe(1);

    await request(server)
      .post(`/api/customer/me/payments/${first.body.id}/simulate/CONFIRMED`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .expect(201);
    expect(await prisma.accessPass.count({ where: { purchaseId: purchase.body.id } })).toBe(1);
  });

  it('binds one trusted device, rejects a second identity and runs mock provisioning', async () => {
    const customer = await authenticateCustomer('+2250102030491');
    const adminToken = (await login()).accessToken;
    const plan = await createPlan(adminToken);
    const purchase = await request(server)
      .post('/api/customer/me/purchases')
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ planId: plan.id })
      .expect(201);
    const payment = await request(server)
      .post(`/api/customer/me/purchases/${purchase.body.id}/payments`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ paymentMethod: 'WAVE' })
      .expect(201);
    await request(server)
      .post(`/api/customer/me/payments/${payment.body.id}/simulate/CONFIRMED`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .expect(201);
    const pass = await prisma.accessPass.findUniqueOrThrow({
      where: { purchaseId: purchase.body.id },
    });

    await request(server)
      .post(`/api/customer/me/access-passes/${pass.id}/bind-device`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ identityType: 'NETWORK_TOKEN', trustedDeviceIdentifier: 'trusted-network-token-A123456789' })
      .expect(201);
    await request(server)
      .post(`/api/customer/me/access-passes/${pass.id}/bind-device`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ identityType: 'NETWORK_TOKEN', trustedDeviceIdentifier: 'trusted-network-token-B123456789' })
      .expect(409);
    await request(server)
      .post(`/api/customer/me/access-passes/${pass.id}/request-connection`)
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .expect(201);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const bound = await prisma.deviceBinding.findUniqueOrThrow({ where: { accessPassId: pass.id } });
    expect(bound.identityType).toBe('NETWORK_TOKEN');
    expect(bound.trustedDeviceIdentifier).toBeTruthy();
    expect(await prisma.accessProvisioningJob.count({ where: { accessPassId: pass.id } })).toBe(1);
  });

  it('pauses and resumes a 120-minute pass with exactly 60 minutes remaining', async () => {
    const adminToken = (await login()).accessToken;
    const passResult = await createPass(adminToken, 7_200);
    const pass = await prisma.accessPass.findUniqueOrThrow({
      where: { id: passResult.accessPassId },
    });
    const deviceToken = 'network-trusted-device-token-09';
    const deviceHash = createHash('sha256').update(deviceToken).digest('hex');
    await prisma.deviceBinding.create({
      data: {
        accessPassId: pass.id,
        identityType: 'NETWORK_TOKEN',
        deviceIdentifier: deviceHash,
        trustedDeviceIdentifier: deviceHash,
        status: 'ACTIVE',
      },
    });

    const accounting = async (
      eventId: string,
      accountingType: 'START' | 'INTERIM' | 'STOP',
      reportedSessionSeconds: number,
      radiusSessionId: string,
    ) => request(server)
      .post('/api/simulation/accounting')
      .send({
        eventId,
        accessPassId: pass.id,
        routerId: 'router-test',
        radiusSessionId,
        trustedDeviceIdentifier: deviceToken,
        reportedSessionSeconds,
        accountingType,
      })
      .expect(201);

    await accounting(randomUUID(), 'START', 0, 'session-one');
    await accounting(randomUUID(), 'INTERIM', 1_200, 'session-one');
    await accounting(randomUUID(), 'STOP', 1_200, 'session-one');
    await accounting(randomUUID(), 'START', 0, 'session-two');
    await accounting(randomUUID(), 'INTERIM', 2_400, 'session-two');
    await accounting(randomUUID(), 'STOP', 2_400, 'session-two');

    const stored = await prisma.accessPass.findUniqueOrThrow({ where: { id: pass.id } });
    expect(stored.remainingSeconds).toBe(3_600);
    expect(stored.status).toBe('PAUSED');
    expect(await prisma.accessTimeLedger.count({ where: { accessPassId: pass.id } })).toBe(2);
  });

  it('rejects webhook and live payment access while live payments are disabled', async () => {
    await request(server)
      .post('/api/webhooks/payments/cinetpay')
      .send({ notify_token: 'invalid', transaction_id: 'unknown' })
      .expect(503);

    const config = await request(server).get('/api/payments/config').expect(200);
    expect(config.body).toMatchObject({
      provider: 'MOCK',
      liveEnabled: false,
      simulationMode: true,
      currency: 'XOF',
    });
  });

  it('returns real central dashboard aggregates and restricts CSV exports', async () => {
    const token = (await login()).accessToken;
    const overview = await request(server)
      .get('/api/admin/dashboard/overview?period=30d')
      .set('authorization', `Bearer ${token}`)
      .expect(200);
    expect(overview.body).toMatchObject({
      customers: { total: 0, suspended: 0 },
      sales: { pending: 0, cancelled: 0 },
      wifi: { activeSessions: 0, expiredPasses: 0 },
      network: { routersConfigured: 0, wireGuard: 'NOT_CONFIGURED', radius: 'NOT_CONFIGURED' },
      mode: 'SIMULATION',
    });

    const supportToken = (await login('support@example.test')).accessToken;
    await request(server)
      .get('/api/admin/dashboard/overview?period=7d')
      .set('authorization', `Bearer ${supportToken}`)
      .expect(200);
    await request(server)
      .get('/api/admin/dashboard/export.csv?period=30d')
      .set('authorization', `Bearer ${supportToken}`)
      .expect(403);

    const csv = await request(server)
      .get('/api/admin/dashboard/export.csv?period=30d')
      .set('authorization', `Bearer ${token}`)
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
  });

  it('authenticates admins, rejects bad credentials, and protects dashboard and roles', async () => {
    expect((await request(server).get('/api/dashboard/stats')).status).toBe(401);
    expect(
      (
        await request(server)
          .post('/api/auth/login')
          .send({ email: adminEmail, password: 'wrong-password-123' })
      ).status,
    ).toBe(401);

    const token = (await login()).accessToken;
    const stats = await request(server)
      .get('/api/dashboard/stats')
      .set('authorization', `Bearer ${token}`);
    expect(stats.status).toBe(200);
    expect(stats.body).toEqual({
      customers: 0,
      plans: 0,
      activeSessions: 0,
      pausedPasses: 0,
      expiredPasses: 0,
      simulationMode: true,
    });

    const supportToken = (await login('support@example.test')).accessToken;
    const denied = await request(server)
      .post('/api/plans')
      .set('authorization', `Bearer ${supportToken}`)
      .send({ name: 'Forbidden', price: 100, durationSeconds: 60 });
    expect(denied.status).toBe(403);
  });

  it('creates plans as drafts, converts durations server-side, publishes them, and filters customer offers', async () => {
    const token = (await login()).accessToken;
    const created = await request(server)
      .post('/api/admin/plans')
      .set('authorization', `Bearer ${token}`)
      .send({
        name: 'Forfait matin',
        shortDescription: 'Accès pour la matinée.',
        description: 'Conditions détaillées du forfait.',
        price: 100,
        currency: 'XOF',
        durationHours: 2,
        durationMinutes: 5,
        displayOrder: 3,
        featured: true,
        conditions: 'Non remboursable.',
        downloadSpeedLimitKbps: 2_000,
        dataQuotaBytes: '1048576',
      })
      .expect(201);
    expect(created.body).toMatchObject({
      name: 'Forfait matin',
      price: 100,
      currency: 'XOF',
      durationSeconds: 7_500,
      validitySeconds: null,
      status: 'DRAFT',
      displayOrder: 3,
      featured: true,
      dataQuotaBytes: '1048576',
      purchaseCount: 0,
    });

    await request(server).get('/api/plans').expect(200).expect([]);
    await request(server).get(`/api/plans/${created.body.id}`).expect(404);
    const published = await request(server)
      .patch(`/api/admin/plans/${created.body.id}/status`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'ACTIVE' })
      .expect(200);
    expect(published.body.status).toBe('ACTIVE');

    const offers = await request(server).get('/api/plans').expect(200);
    expect(offers.body).toHaveLength(1);
    expect(offers.body[0]).toMatchObject({
      id: created.body.id,
      shortDescription: 'Accès pour la matinée.',
      price: 100,
      durationSeconds: 7_500,
      featured: true,
      conditions: 'Non remboursable.',
    });
    expect(offers.body[0]).not.toHaveProperty('downloadSpeedLimitKbps');
    expect(offers.body[0]).not.toHaveProperty('dataQuotaBytes');
    await request(server)
      .patch(`/api/admin/plans/${created.body.id}/status`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'INACTIVE' })
      .expect(200);
    await request(server).get('/api/plans').expect(200).expect([]);
  });

  it('validates positive prices and durations, supports optional validity and records plan audit history', async () => {
    const token = (await login()).accessToken;
    const negativePrice = await request(server)
      .post('/api/admin/plans')
      .set('authorization', `Bearer ${token}`)
      .send({ name: 'Prix invalide', price: 0, durationHours: 1, durationMinutes: 0 });
    expect(negativePrice.status).toBe(400);

    const noDuration = await request(server)
      .post('/api/admin/plans')
      .set('authorization', `Bearer ${token}`)
      .send({ name: 'Durée invalide', price: 100, durationHours: 0, durationMinutes: 0 });
    expect(noDuration.status).toBe(400);

    const created = await request(server)
      .post('/api/admin/plans')
      .set('authorization', `Bearer ${token}`)
      .send({
        name: 'Validité à la première connexion',
        price: 250,
        durationHours: 1,
        durationMinutes: 15,
        validityAmount: 2,
        validityUnit: 'DAYS',
        validityStartRule: 'FIRST_CONNECTION',
      })
      .expect(201);
    expect(created.body).toMatchObject({
      durationSeconds: 4_500,
      validitySeconds: 172_800,
      validityStartRule: 'FIRST_CONNECTION',
      status: 'DRAFT',
    });

    const supportToken = (await login('support@example.test')).accessToken;
    await request(server)
      .get('/api/admin/plans')
      .set('authorization', `Bearer ${supportToken}`)
      .expect(403);
    await request(server)
      .patch(`/api/admin/plans/${created.body.id}/status`)
      .set('authorization', `Bearer ${supportToken}`)
      .send({ status: 'ACTIVE' })
      .expect(403);

    const audit = await prisma.auditLog.findMany({
      where: { resource: 'Plan', resourceId: created.body.id },
    });
    expect(audit.map((entry) => entry.action)).toContain('PLAN_CREATED');
  });

  it('duplicates a plan as a draft and makes archive terminal without deleting historical references', async () => {
    const token = (await login()).accessToken;
    const plan = await createPlan(token);
    const copy = await request(server)
      .post(`/api/admin/plans/${plan.id}/duplicate`)
      .set('authorization', `Bearer ${token}`)
      .expect(201);
    expect(copy.body).toMatchObject({
      name: 'Forfait test (copie)',
      status: 'DRAFT',
      price: 250,
      durationSeconds: 120,
    });
    await request(server)
      .patch(`/api/admin/plans/${copy.body.id}/status`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'ARCHIVED' })
      .expect(200)
      .expect(({ body }) => expect(typeof body.archivedAt).toBe('string'));
    await request(server)
      .patch(`/api/admin/plans/${copy.body.id}/status`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'ACTIVE' })
      .expect(409);
    await request(server)
      .patch(`/api/admin/plans/${copy.body.id}`)
      .set('authorization', `Bearer ${token}`)
      .send({ price: 300 })
      .expect(409);
    expect(await prisma.plan.count({ where: { id: copy.body.id } })).toBe(1);
  });

  it('prepares only pending purchases from active plans and preserves the commercial snapshot after edits', async () => {
    const customer = await authenticateCustomer('+2250102030420');
    const adminToken = (await login()).accessToken;
    const plan = await createPlan(adminToken);
    await prisma.plan.update({
      where: { id: plan.id },
      data: {
        shortDescription: 'Description initiale.',
        conditions: 'Conditions initiales.',
        validitySeconds: 86_400,
      },
    });

    const prepared = await request(server)
      .post('/api/customer/me/purchases')
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ planId: plan.id })
      .expect(201);
    expect(prepared.body).toMatchObject({
      planId: plan.id,
      planNameSnapshot: 'Forfait test',
      amount: 250,
      currency: 'XOF',
      durationSeconds: 120,
      validitySecondsSnapshot: 86_400,
      validityStartRule: 'PAYMENT_CONFIRMED',
      status: 'PENDING',
    });
    expect(await prisma.payment.count({ where: { purchaseId: prepared.body.id } })).toBe(0);
    expect(await prisma.accessPass.count({ where: { purchaseId: prepared.body.id } })).toBe(0);

    await request(server)
      .patch(`/api/admin/plans/${plan.id}`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Forfait modifié',
        price: 500,
        durationHours: 2,
        durationMinutes: 0,
        validitySeconds: null,
        conditions: 'Nouvelles conditions.',
      })
      .expect(200);

    const owned = await request(server)
      .get(`/api/customer/me/purchases/${prepared.body.id}`)
      .set('cookie', customer.cookie)
      .expect(200);
    expect(owned.body).toMatchObject({
      id: prepared.body.id,
      planId: plan.id,
      plan: {
        name: 'Forfait test',
        shortDescription: 'Description initiale.',
      },
      amount: 250,
      durationSeconds: 120,
      validitySeconds: 86_400,
      conditions: 'Conditions initiales.',
      status: 'PENDING',
    });

    const otherCustomer = await authenticateCustomer('+2250102030421');
    await request(server)
      .get(`/api/customer/me/purchases/${prepared.body.id}`)
      .set('cookie', otherCustomer.cookie)
      .expect(404);

    await request(server)
      .patch(`/api/admin/plans/${plan.id}/status`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({ status: 'INACTIVE' })
      .expect(200);
    await request(server)
      .post('/api/customer/me/purchases')
      .set('cookie', customer.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ planId: plan.id })
      .expect(409);
    expect(await prisma.purchase.count()).toBe(1);
  });

  it('serializes order preparation against simultaneous plan deactivation', async () => {
    const customer = await authenticateCustomer('+2250102030422');
    const adminToken = (await login()).accessToken;
    const plan = await createPlan(adminToken);
    const [order, deactivation] = await Promise.all([
      request(server)
        .post('/api/customer/me/purchases')
        .set('cookie', customer.cookie)
        .set('origin', 'http://localhost:5173')
        .send({ planId: plan.id }),
      request(server)
        .patch(`/api/admin/plans/${plan.id}/status`)
        .set('authorization', `Bearer ${adminToken}`)
        .send({ status: 'INACTIVE' }),
    ]);
    expect(deactivation.status).toBe(200);
    expect([201, 409]).toContain(order.status);
    const purchases = await prisma.purchase.findMany({ where: { planId: plan.id } });
    expect(purchases).toHaveLength(order.status === 201 ? 1 : 0);
    if (order.status === 201) {
      expect(purchases[0]).toMatchObject({
        status: 'PENDING',
        amount: 250,
        durationSeconds: 120,
      });
    }
  });

  it('starts first-connection validity only when the simulated access is first used', async () => {
    const token = (await login()).accessToken;
    const plan = await request(server)
      .post('/api/admin/plans')
      .set('authorization', `Bearer ${token}`)
      .send({
        name: 'Validité différée',
        price: 250,
        durationSeconds: 120,
        validitySeconds: 3_600,
        validityStartRule: 'FIRST_CONNECTION',
      })
      .expect(201);
    await request(server)
      .patch(`/api/admin/plans/${plan.body.id}/status`)
      .set('authorization', `Bearer ${token}`)
      .send({ status: 'ACTIVE' })
      .expect(200);
    const simulated = await request(server)
      .post('/api/simulation/purchases')
      .send({ planId: plan.body.id, customerIdentifier: `validity-${randomUUID()}` })
      .expect(201);
    const beforeConnect = await prisma.accessPass.findUniqueOrThrow({
      where: { id: simulated.body.accessPassId },
    });
    expect(beforeConnect.validUntil).toBeNull();
    const before = Date.now();
    await request(server)
      .post(`/api/simulation/access/${simulated.body.accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken: 'test-device-token-a-123456789' })
      .expect(201);
    const afterConnect = await prisma.accessPass.findUniqueOrThrow({
      where: { id: simulated.body.accessPassId },
    });
    expect(afterConnect.validUntil?.getTime()).toBeGreaterThanOrEqual(before + 3_600_000);
    expect(afterConnect.validUntil?.getTime()).toBeLessThanOrEqual(Date.now() + 3_600_000);
  });

  it('creates a verified customer account and keeps OTP and phone values out of the response and audit log', async () => {
    const phone = '+225 01 02 03 04 05';
    const challenge = await requestCustomerOtp(phone).expect(201);
    expect(challenge.body).toMatchObject({
      phoneMasked: '+225 ••••••05',
      simulationMode: true,
    });
    expect(challenge.body.testCode).toMatch(/^\d{6}$/);
    expect(challenge.body).not.toHaveProperty('phone');

    const verification = await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone, code: challenge.body.testCode })
      .expect(201);
    expect(verification.body).toMatchObject({
      simulationMode: true,
      customer: {
        phoneMasked: '+225 ••••••05',
        phoneVerified: true,
        status: 'ACTIVE',
      },
    });
    expect(verification.body).not.toHaveProperty('sessionToken');
    expect(verification.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(verification.headers['set-cookie'][0]).toContain('SameSite=Strict');

    const customer = await prisma.customer.findUniqueOrThrow({
      where: { phone: '+2250102030405' },
    });
    expect(customer.phoneVerifiedAt).toBeInstanceOf(Date);
    expect(customer.lastLoginAt).toBeInstanceOf(Date);
    expect(customer.status).toBe('ACTIVE');

    const auditEntries = await prisma.auditLog.findMany({
      where: { action: { in: ['CUSTOMER_OTP_REQUESTED', 'CUSTOMER_LOGIN'] } },
      select: { details: true },
    });
    const serializedAudit = JSON.stringify(auditEntries);
    expect(serializedAudit).not.toContain(challenge.body.testCode);
    expect(serializedAudit).not.toContain('0102030405');
  });

  it('rejects invalid and expired OTPs and prevents reusing a successful code', async () => {
    const phone = '+2250506070809';
    const challenge = await requestCustomerOtp(phone).expect(201);
    await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone, code: '000000' })
      .expect(401);
    const stored = await prisma.customerOtpChallenge.findFirstOrThrow({
      where: { purpose: 'LOGIN' },
      orderBy: { createdAt: 'desc' },
    });
    expect(stored.attempts).toBe(1);
    expect(stored.codeHash).not.toBe(challenge.body.testCode);

    const success = await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone, code: challenge.body.testCode })
      .expect(201);
    await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone, code: challenge.body.testCode })
      .expect(401);

    const expiredPhone = '+2250708091011';
    const expiredChallenge = await requestCustomerOtp(expiredPhone).expect(201);
    const expiredStored = await prisma.customerOtpChallenge.findFirstOrThrow({
      where: { purpose: 'LOGIN', consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    await prisma.customerOtpChallenge.update({
      where: { id: expiredStored.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone: expiredPhone, code: expiredChallenge.body.testCode })
      .expect(401);
    expect(success.body.customer.id).not.toBe('');
  });

  it('enforces phone-based resend limits and serializes simultaneous account creation', async () => {
    const phone = '+2250102030406';
    const challenge = await requestCustomerOtp(phone).expect(201);
    await requestCustomerOtp(phone).expect(429);

    const [first, second] = await Promise.all([
      request(server)
        .post('/api/customer-auth/verify-otp')
        .set('origin', 'http://localhost:5173')
        .send({ phone, code: challenge.body.testCode }),
      request(server)
        .post('/api/customer-auth/verify-otp')
        .set('origin', 'http://localhost:5173')
        .send({ phone, code: challenge.body.testCode }),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 401]);
    expect(await prisma.customer.count({ where: { phone: '+2250102030406' } })).toBe(1);
    expect(await prisma.customerSession.count()).toBe(1);
  });

  it('locks a challenge after the configured number of invalid attempts', async () => {
    const phone = '+2250102030412';
    const challenge = await requestCustomerOtp(phone).expect(201);
    const wrongCode = challenge.body.testCode === '999999' ? '000000' : '999999';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(server)
        .post('/api/customer-auth/verify-otp')
        .set('origin', 'http://localhost:5173')
        .send({ phone, code: wrongCode })
        .expect(401);
    }
    const stored = await prisma.customerOtpChallenge.findFirstOrThrow({
      where: { purpose: 'LOGIN' },
    });
    expect(stored.attempts).toBe(5);
    expect(stored.consumedAt).toBeInstanceOf(Date);
    await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone, code: challenge.body.testCode })
      .expect(401);
  });

  it('refuses OTP login after an administrator suspends the customer account', async () => {
    const customer = await authenticateCustomer('+2250102030415');
    const adminToken = (await login()).accessToken;
    await request(server)
      .patch(`/api/admin/customers/${customer.customer.id}/status`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED', reason: 'Vérification requise.' })
      .expect(200);
    await prisma.customerOtpChallenge.updateMany({
      where: { purpose: 'LOGIN' },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });

    const challenge = await requestCustomerOtp('+2250102030415').expect(201);
    await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone: '+2250102030415', code: challenge.body.testCode })
      .expect(403);
    expect(await prisma.customerSession.count()).toBe(1);
  });

  it('recognizes an existing account and accepts a valid international number', async () => {
    const first = await authenticateCustomer('+225 05 06 07 08 09');
    const customerId = first.customer.id as string;
    await prisma.customerOtpChallenge.updateMany({
      where: { purpose: 'LOGIN' },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    const secondChallenge = await requestCustomerOtp('+2250506070809').expect(201);
    const second = await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone: '+2250506070809', code: secondChallenge.body.testCode })
      .expect(201);

    expect(second.body.customer.id).toBe(customerId);
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.customerSession.count()).toBe(2);

    const internationalChallenge = await requestCustomerOtp('+1 202 555 0123').expect(201);
    const international = await request(server)
      .post('/api/customer-auth/verify-otp')
      .set('origin', 'http://localhost:5173')
      .send({ phone: '+1 202 555 0123', code: internationalChallenge.body.testCode })
      .expect(201);
    expect(international.body.customer.phoneMasked).toContain('+1');
    expect(await prisma.customer.count()).toBe(2);
  });

  it('serves only the signed-in customer history and calculates owned access on the server', async () => {
    const owner = await authenticateCustomer('+2250102030407');
    const other = await authenticateCustomer('+2250102030408');
    const token = (await login()).accessToken;
    const plan = await createPlan(token);
    const { purchase, accessPass } = await createCustomerPurchase(owner.customer.id, plan.id);

    const purchases = await request(server)
      .get('/api/customer/me/purchases?page=1&pageSize=10')
      .set('cookie', owner.cookie)
      .expect(200);
    expect(purchases.body.items).toHaveLength(1);
    expect(purchases.body.items[0]).toMatchObject({
      id: purchase.id,
      plan: { name: 'Forfait test' },
      status: 'PAID',
    });

    const otherPurchases = await request(server)
      .get('/api/customer/me/purchases')
      .set('cookie', other.cookie)
      .expect(200);
    expect(otherPurchases.body.items).toEqual([]);

    const passes = await request(server)
      .get('/api/customer/me/access-passes')
      .set('cookie', owner.cookie)
      .expect(200);
    expect(passes.body.items[0]).toMatchObject({
      id: accessPass.id,
      purchaseId: purchase.id,
      initialSeconds: 120,
      remainingSeconds: 90,
      status: 'PAUSED',
    });
    const events = await request(server)
      .get('/api/customer/me/sessions')
      .set('cookie', owner.cookie)
      .expect(200);
    expect(events.body.items[0]).toMatchObject({
      type: 'DISCONNECTED',
      purchaseId: purchase.id,
      planName: 'Forfait test',
    });
    await request(server)
      .get(`/api/customer/me/purchases?customerId=${other.customer.id}`)
      .set('cookie', owner.cookie)
      .expect(400);
  });

  it('requires OTP to change phone, then revokes sessions and permits login at the verified number', async () => {
    const oldPhone = '+2250102030409';
    const newPhone = '+2250506070810';
    const session = await authenticateCustomer(oldPhone);
    const requestCode = await request(server)
      .post('/api/customer/me/phone/otp')
      .set('cookie', session.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ phone: newPhone })
      .expect(201);

    const changed = await request(server)
      .patch('/api/customer/me/phone')
      .set('cookie', session.cookie)
      .set('origin', 'http://localhost:5173')
      .send({ phone: newPhone, code: requestCode.body.testCode })
      .expect(200);
    expect(changed.body).toMatchObject({
      reauthenticationRequired: true,
      customer: { phoneMasked: '+225 ••••••10', phoneVerified: true },
    });
    expect(await prisma.customer.count({ where: { phone: newPhone } })).toBe(1);
    await request(server)
      .get('/api/customer/me')
      .set('cookie', session.cookie)
      .expect(401);

    const relogin = await authenticateCustomer(newPhone);
    expect(relogin.customer.id).toBe(session.customer.id);
  });

  it('revokes customer sessions on logout and when their fixed expiry is reached', async () => {
    const logoutSession = await authenticateCustomer('+2250102030413');
    const logoutResponse = await request(server)
      .post('/api/customer-auth/logout')
      .set('cookie', logoutSession.cookie)
      .set('origin', 'http://localhost:5173')
      .expect(201);
    expect(logoutResponse.headers['set-cookie'][0]).toContain('Expires=Thu, 01 Jan 1970');
    expect(logoutResponse.headers['set-cookie'][0]).not.toContain('Max-Age=1209600');
    await request(server)
      .get('/api/customer/me')
      .set('cookie', logoutSession.cookie)
      .expect(401);
    expect(await prisma.customerSession.count({ where: { revokedAt: { not: null } } })).toBe(1);

    const expiredSession = await authenticateCustomer('+2250102030414');
    const stored = await prisma.customerSession.findFirstOrThrow({
      where: { customerId: expiredSession.customer.id },
    });
    await prisma.customerSession.update({
      where: { id: stored.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await request(server)
      .get('/api/customer/me')
      .set('cookie', expiredSession.cookie)
      .expect(401);
    expect((await prisma.customerSession.findUniqueOrThrow({ where: { id: stored.id } })).revokedAt)
      .toBeInstanceOf(Date);
  });

  it('restricts admin customer actions, masks phone data and audits status changes and notes', async () => {
    const customer = await authenticateCustomer('+2250708091012');
    const adminToken = (await login()).accessToken;
    const supportToken = (await login('support@example.test')).accessToken;
    await request(server)
      .get('/api/admin/customers')
      .set('authorization', `Bearer ${supportToken}`)
      .expect(403);

    const listed = await request(server)
      .get('/api/admin/customers')
      .query({ q: '+2250708091012', status: 'ACTIVE' })
      .set('authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0]).toMatchObject({
      id: customer.customer.id,
      phoneMasked: '+225 ••••••12',
      status: 'ACTIVE',
    });
    expect(listed.body.items[0]).not.toHaveProperty('phone');

    const detail = await request(server)
      .get(`/api/admin/customers/${customer.customer.id}`)
      .set('authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detail.body.customer).not.toHaveProperty('phone');

    await request(server)
      .patch(`/api/admin/customers/${customer.customer.id}/status`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED', reason: 'Vérification requise.' })
      .expect(200);
    await request(server)
      .get('/api/customer/me')
      .set('cookie', customer.cookie)
      .expect(401);

    await request(server)
      .post(`/api/admin/customers/${customer.customer.id}/notes`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({ content: 'Client contacté par le support.' })
      .expect(201);
    await request(server)
      .patch(`/api/admin/customers/${customer.customer.id}/status`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE', reason: 'Contrôle terminé.' })
      .expect(200);

    const audit = await prisma.auditLog.findMany({
      where: { resource: 'Customer', resourceId: customer.customer.id },
    });
    expect(audit.map((entry) => entry.action)).toEqual(expect.arrayContaining([
      'CUSTOMER_SUSPENDED',
      'CUSTOMER_REACTIVATED',
      'CUSTOMER_NOTE_ADDED',
    ]));
  });

  it('disables the test OTP provider outside simulation mode and on production configuration', async () => {
    const originalMode = process.env.SIMULATION_MODE;
    const originalEnvironment = process.env.NODE_ENV;
    try {
      process.env.SIMULATION_MODE = 'false';
      await requestCustomerOtp('+2250102030410').expect(403);
      process.env.SIMULATION_MODE = 'true';
      process.env.NODE_ENV = 'production';
      await requestCustomerOtp('+2250102030411').expect(403);
    } finally {
      process.env.SIMULATION_MODE = originalMode;
      process.env.NODE_ENV = originalEnvironment;
    }
  });

  it('serves minimal public portal configuration and restricts administrative configuration', async () => {
    const publicConfig = await request(server).get('/api/portal/config').expect(200);
    expect(publicConfig.body).toEqual({
      networkName: 'Réseau test',
      networkId: 'network-test',
      publicPortalUrl: 'https://wifi.example.test/portal',
      simulationMode: true,
      networkAvailability: 'UNKNOWN',
    });
    expect(publicConfig.body).not.toHaveProperty('ssid');
    expect(publicConfig.body).not.toHaveProperty('wifiPassword');

    await request(server).get('/api/portal/admin-config').expect(401);
    const supportToken = (await login('support@example.test')).accessToken;
    await request(server)
      .get('/api/portal/admin-config')
      .set('authorization', `Bearer ${supportToken}`)
      .expect(403);

    const adminToken = (await login()).accessToken;
    const adminConfig = await request(server)
      .get('/api/portal/admin-config')
      .set('authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminConfig.body).toMatchObject({
      networkName: 'Réseau test',
      ssid: 'Test SSID',
      publicPortalUrl: 'https://wifi.example.test/portal',
      walledGardenHosts: ['assets.example.test', 'wifi.example.test'],
      returnOrigins: ['https://return.example.test', 'http://localhost:5173'],
      simulationMode: true,
    });
    expect(adminConfig.body).not.toHaveProperty('wifiPassword');
    expect(adminConfig.body).not.toHaveProperty('routerPassword');
  });

  it('accepts only validated allowlisted redirect URLs and never trusts Hotspot fields', async () => {
    const context = await request(server)
      .post('/api/portal/context')
      .send({
        networkId: 'network-test',
        routerId: 'router-test',
        clientIp: '192.0.2.10',
        sessionId: 'demo-session',
        deviceId: 'AA:BB:CC:DD:EE:FF',
        returnUrl: 'https://return.example.test/continue?state=demo',
      })
      .expect(201);
    expect(context.body).toEqual({
      simulationMode: true,
      trusted: false,
      networkName: 'Réseau test',
      networkId: 'network-test',
      networkIdMatchesConfiguration: true,
      routerId: 'router-test',
      routerIdMatchesConfiguration: true,
      clientIp: '192.0.2.10',
      sessionId: 'demo-session',
      deviceIdentifierReceived: true,
      returnUrlValidated: 'https://return.example.test/continue?state=demo',
    });
    expect(context.body).not.toHaveProperty('deviceId');
    expect(context.body).not.toHaveProperty('password');
    expect(await prisma.auditLog.count()).toBe(0);

    for (const returnUrl of [
      'javascript:alert(1)',
      'https://attacker.example.test/phishing',
      'https://return.example.test/continue?token=secret-value',
      'https://return.example.test/continue?phone=22501020304',
      'https://return.example.test/continue?session_id=private-session',
    ]) {
      const rejected = await request(server)
        .post('/api/portal/context')
        .send({ returnUrl })
        .expect(400);
      expect(rejected.body.path).toBe('/api/portal/context');
      expect(rejected.body.path).not.toContain('token');
    }

    await request(server)
      .post('/api/portal/context')
      .send({ networkId: 'valid-id', password: 'should-not-be-accepted' })
      .expect(400);
  });

  it('rejects local or IP-literal hosts in public portal and return-origin configuration', async () => {
    const originalPublicUrl = process.env.PORTAL_PUBLIC_URL;
    const originalReturnOrigins = process.env.PORTAL_ALLOWED_RETURN_ORIGINS;
    const adminToken = (await login()).accessToken;
    try {
      process.env.PORTAL_PUBLIC_URL = 'https://127.0.0.1/portal';
      await request(server).get('/api/portal/config').expect(500);

      process.env.PORTAL_PUBLIC_URL = 'https://wifi.example.test/portal';
      process.env.PORTAL_ALLOWED_RETURN_ORIGINS = 'https://localhost';
      await request(server)
        .get('/api/portal/admin-config')
        .set('authorization', `Bearer ${adminToken}`)
        .expect(500);
    } finally {
      process.env.PORTAL_PUBLIC_URL = originalPublicUrl;
      process.env.PORTAL_ALLOWED_RETURN_ORIGINS = originalReturnOrigins;
    }
  });

  it('refuses to accept Hotspot context outside simulation mode', async () => {
    const originalMode = process.env.SIMULATION_MODE;
    process.env.SIMULATION_MODE = 'false';
    try {
      await request(server).post('/api/portal/context').send({}).expect(403);
    } finally {
      if (originalMode === undefined) delete process.env.SIMULATION_MODE;
      else process.env.SIMULATION_MODE = originalMode;
    }

    const originalNodeEnvironment = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await request(server).post('/api/portal/context').send({}).expect(403);
    } finally {
      if (originalNodeEnvironment === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnvironment;
    }
  });

  it('creates admins only with super-admin authorization and rejects duplicate email', async () => {
    const token = (await login()).accessToken;
    const created = await request(server)
      .post('/api/auth/admins')
      .set('authorization', `Bearer ${token}`)
      .send({
        name: 'Operator',
        email: 'operator@example.test',
        password: 'another-secure-password',
        role: AdminRole.ADMIN,
      });
    expect(created.status).toBe(201);
    expect(created.body).not.toHaveProperty('passwordHash');

    const duplicate = await request(server)
      .post('/api/auth/admins')
      .set('authorization', `Bearer ${token}`)
      .send({
        name: 'Operator',
        email: 'operator@example.test',
        password: 'another-secure-password',
        role: AdminRole.ADMIN,
      });
    expect(duplicate.status).toBe(409);
  });

  it('rotates refresh tokens and revokes authenticated requests on logout', async () => {
    const loggedIn = await request(server)
      .post('/api/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    const oldAccessToken = loggedIn.body.accessToken as string;
    const oldCookie = String(loggedIn.headers['set-cookie'][0]).split(';', 1)[0];
    expect(oldCookie).toContain('wifi_refresh=');
    expect(oldCookie).not.toContain('password');

    const rotated = await request(server)
      .post('/api/auth/refresh')
      .set('origin', 'http://localhost:5173')
      .set('cookie', oldCookie);
    expect(rotated.status).toBe(201);
    const newAccessToken = rotated.body.accessToken as string;
    const newCookie = String(rotated.headers['set-cookie'][0]).split(';', 1)[0];
    expect(newCookie).not.toBe(oldCookie);
    expect(
      (
        await request(server)
          .get('/api/auth/me')
          .set('authorization', `Bearer ${oldAccessToken}`)
      ).status,
    ).toBe(401);
    expect(
      (
        await request(server)
          .get('/api/auth/me')
          .set('authorization', `Bearer ${newAccessToken}`)
      ).status,
    ).toBe(200);

    const loggedOut = await request(server)
      .post('/api/auth/logout')
      .set('origin', 'http://localhost:5173')
      .set('cookie', newCookie);
    expect(loggedOut.status).toBe(201);
    expect(
      (
        await request(server)
          .get('/api/auth/me')
          .set('authorization', `Bearer ${newAccessToken}`)
      ).status,
    ).toBe(401);
  });

  it('rejects invalid plan and session event payloads', async () => {
    const token = (await login()).accessToken;
    const invalidPlan = await request(server)
      .post('/api/plans')
      .set('authorization', `Bearer ${token}`)
      .send({ name: 'Too short', price: -1, durationSeconds: 30 });
    expect(invalidPlan.status).toBe(400);

    const plan = await createPlan(token);
    const pass = await request(server)
      .post('/api/simulation/purchases')
      .send({
        planId: plan.id,
        customerIdentifier: `validation-${randomUUID()}`,
      });
    expect(pass.status).toBe(201);
    const invalidEvent = await request(server)
      .post(`/api/simulation/access/${pass.body.accessPassId}/connect`)
      .send({ eventId: 'not-an-uuid', deviceToken: 'test-device-token-a-123456789' });
    expect(invalidEvent.status).toBe(400);
  });

  it('refuses simulation endpoints when simulation is disabled or environment is production', async () => {
    const previousMode = process.env.SIMULATION_MODE;
    const previousEnvironment = process.env.NODE_ENV;
    try {
      process.env.SIMULATION_MODE = 'false';
      expect(
        (
          await request(server).get(
            '/api/simulation/access/00000000-0000-4000-8000-000000000001',
          )
        ).status,
      ).toBe(403);

      process.env.SIMULATION_MODE = 'true';
      process.env.NODE_ENV = 'production';
      expect(
        (
          await request(server).get(
            '/api/simulation/access/00000000-0000-4000-8000-000000000001',
          )
        ).status,
      ).toBe(403);
    } finally {
      process.env.SIMULATION_MODE = previousMode;
      process.env.NODE_ENV = previousEnvironment;
    }
  });

  it('expires at the plan validity deadline and bills only active time before it', async () => {
    const token = (await login()).accessToken;
    const { accessPassId } = await createPass(token, 90, 600);
    const deviceToken = 'test-device-token-validity-12345';
    await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken })
      .expect(201);
    const session = await prisma.accessSession.findFirstOrThrow({
      where: { accessPassId, status: 'OPEN' },
    });
    const validityDeadline = new Date(Date.now() - 5_000);
    await prisma.$transaction([
      prisma.accessSession.update({
        where: { id: session.id },
        data: { connectedAt: new Date(validityDeadline.getTime() - 10_000) },
      }),
      prisma.accessPass.update({
        where: { id: accessPassId },
        data: { validUntil: validityDeadline },
      }),
    ]);

    const status = await request(server).get(`/api/simulation/access/${accessPassId}`);
    expect(status.body.status).toBe('EXPIRED');
    expect(status.body.remainingSeconds).toBe(80);
    expect(status.body.expiresAt).toBe(validityDeadline.toISOString());
    const closedSession = await prisma.accessSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    expect(closedSession.consumedSeconds).toBe(10);
    expect(closedSession.status).toBe('CLOSED');
  });

  it('audits authorized revocation, preserves remaining time, and blocks later use', async () => {
    const token = (await login()).accessToken;
    const { accessPassId } = await createPass(token, 60);
    const deviceToken = 'test-device-token-revoke-123456';
    await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken })
      .expect(201);
    const session = await prisma.accessSession.findFirstOrThrow({
      where: { accessPassId, status: 'OPEN' },
    });
    await prisma.accessSession.update({
      where: { id: session.id },
      data: { connectedAt: new Date(Date.now() - 10_000) },
    });

    const revoked = await request(server)
      .post(`/api/admin/access/${accessPassId}/revoke`)
      .set('authorization', `Bearer ${token}`)
      .send({ reason: 'Demande de support validée.' });
    expect(revoked.status).toBe(201);
    expect(revoked.body.status).toBe('REVOKED');
    expect(revoked.body.remainingSeconds).toBeGreaterThan(0);
    expect(revoked.body.networkAuthorization.internetAccess).toBe(false);
    expect(await prisma.auditLog.count({
      where: { action: 'ACCESS_PASS_REVOKED', resourceId: accessPassId },
    })).toBe(1);

    const supportToken = (await login('support@example.test')).accessToken;
    const denied = await request(server)
      .post(`/api/admin/access/${accessPassId}/revoke`)
      .set('authorization', `Bearer ${supportToken}`)
      .send({ reason: 'Not permitted.' });
    expect(denied.status).toBe(403);

    const reconnect = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken });
    expect(reconnect.status).toBe(409);
  });

  it('creates a simulated purchase, pauses and resumes server-calculated time idempotently', async () => {
    const token = (await login()).accessToken;
    const { purchaseId, accessPassId } = await createPass(token);
    expect(
      await prisma.accessPass.count({ where: { purchaseId } }),
    ).toBe(1);
    expect(
      await prisma.payment.count({
        where: { purchase: { id: purchaseId }, status: 'CONFIRMED' },
      }),
    ).toBe(1);

    const deviceToken = 'test-device-token-a-123456789';
    const connectEventId = randomUUID();
    const connected = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: connectEventId, deviceToken });
    expect(connected.status).toBe(201);
    expect(connected.body).toMatchObject({
      status: 'ACTIVE',
      initialSeconds: 120,
      remainingSeconds: 120,
      deviceBindingStatus: 'ACTIVE',
    });
    expect(connected.body.activatedAt).toEqual(expect.any(String));
    expect(connected.body.sessionStartedAt).toEqual(expect.any(String));
    expect(connected.body).not.toHaveProperty('deviceIdentifier');
    expect(connected.body.networkAuthorization).toEqual({
      mode: 'SIMULATION',
      internetAccess: false,
    });

    const duplicateConnect = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: connectEventId, deviceToken });
    expect(duplicateConnect.status).toBe(201);
    expect(await prisma.accessSession.count({ where: { accessPassId } })).toBe(1);

    const concurrentDevice = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken: 'test-device-token-b-123456789' });
    expect(concurrentDevice.status).toBe(409);

    const session = await prisma.accessSession.findFirstOrThrow({
      where: { accessPassId },
    });
    await prisma.accessSession.update({
      where: { id: session.id },
      data: { connectedAt: new Date(Date.now() - 15_000) },
    });
    const disconnectEventId = randomUUID();
    const disconnected = await request(server)
      .post(`/api/simulation/access/${accessPassId}/disconnect`)
      .send({ eventId: disconnectEventId, deviceToken });
    expect(disconnected.status).toBe(201);
    expect(disconnected.body.status).toBe('PAUSED');
    expect(disconnected.body.remainingSeconds).toBeGreaterThan(0);
    expect(disconnected.body.remainingSeconds).toBeLessThanOrEqual(105);
    const repeatedDisconnect = await request(server)
      .post(`/api/simulation/access/${accessPassId}/disconnect`)
      .send({ eventId: disconnectEventId, deviceToken });
    expect(repeatedDisconnect.status).toBe(201);
    expect(repeatedDisconnect.body.remainingSeconds).toBe(
      disconnected.body.remainingSeconds,
    );

    const remainingBeforeReconnect = disconnected.body.remainingSeconds as number;
    const resumed = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken });
    expect(resumed.body.status).toBe('ACTIVE');
    expect(resumed.body.remainingSeconds).toBe(remainingBeforeReconnect);

    const changedDevice = await request(server)
      .post(`/api/simulation/access/${accessPassId}/disconnect`)
      .send({ eventId: randomUUID(), deviceToken });
    expect(changedDevice.status).toBe(201);
    const deniedBinding = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({
        eventId: randomUUID(),
        deviceToken: 'test-device-token-b-123456789',
      });
    expect(deniedBinding.status).toBe(409);

    const eventCount = await prisma.sessionEvent.count({
      where: { accessPassId },
    });
    expect(eventCount).toBe(4);
  });

  it('expires at zero, never returns negative time, and persists state after API restart', async () => {
    const token = (await login()).accessToken;
    const { accessPassId } = await createPass(token, 60);
    const deviceToken = 'test-device-token-c-123456789';
    const connected = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken });
    expect(connected.body.status).toBe('ACTIVE');

    const session = await prisma.accessSession.findFirstOrThrow({
      where: { accessPassId, status: 'OPEN' },
    });
    await prisma.accessSession.update({
      where: { id: session.id },
      data: { connectedAt: new Date(Date.now() - 120_000) },
    });
    const expired = await request(server).get(`/api/simulation/access/${accessPassId}`);
    expect(expired.status).toBe(200);
    expect(expired.body).toMatchObject({
      status: 'EXPIRED',
      remainingSeconds: 0,
    });
    expect(await prisma.accessSession.count({
      where: { accessPassId, status: 'OPEN' },
    })).toBe(0);

    await app.close();
    app = await createApplication();
    await app.init();
    server = app.getHttpServer();
    const afterRestart = await request(server).get(`/api/simulation/access/${accessPassId}`);
    expect(afterRestart.status).toBe(200);
    expect(afterRestart.body).toMatchObject({
      status: 'EXPIRED',
      remainingSeconds: 0,
    });
    const reconnect = await request(server)
      .post(`/api/simulation/access/${accessPassId}/connect`)
      .send({ eventId: randomUUID(), deviceToken });
    expect(reconnect.status).toBe(409);
  });
});
