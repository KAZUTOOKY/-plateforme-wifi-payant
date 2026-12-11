-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'SUPPORT');

-- CreateEnum
CREATE TYPE "AdminStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('SIMULATED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AccessPassStatus" AS ENUM ('READY', 'ACTIVE', 'PAUSED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "DeviceBindingStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "AccessSessionStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'ADMIN',
    "status" "AdminStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "adminId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" UUID NOT NULL,
    "identifier" TEXT NOT NULL,
    "phone" TEXT,
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'XOF',
    "durationSeconds" INTEGER NOT NULL,
    "validitySeconds" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'XOF',
    "durationSeconds" INTEGER NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "purchaseId" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL DEFAULT 'SIMULATED',
    "externalReference" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'XOF',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessPass" (
    "id" UUID NOT NULL,
    "purchaseId" UUID NOT NULL,
    "initialSeconds" INTEGER NOT NULL,
    "remainingSeconds" INTEGER NOT NULL,
    "status" "AccessPassStatus" NOT NULL DEFAULT 'READY',
    "activatedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessPass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceBinding" (
    "id" UUID NOT NULL,
    "accessPassId" UUID NOT NULL,
    "deviceIdentifier" TEXT NOT NULL,
    "status" "DeviceBindingStatus" NOT NULL DEFAULT 'ACTIVE',
    "boundAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "DeviceBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessSession" (
    "id" UUID NOT NULL,
    "accessPassId" UUID NOT NULL,
    "sessionId" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnectedAt" TIMESTAMP(3),
    "consumedSeconds" INTEGER NOT NULL DEFAULT 0,
    "status" "AccessSessionStatus" NOT NULL DEFAULT 'OPEN',

    CONSTRAINT "AccessSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionEvent" (
    "id" UUID NOT NULL,
    "accessPassId" UUID NOT NULL,
    "sessionId" UUID,
    "source" TEXT NOT NULL,
    "externalEventId" TEXT,
    "type" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" JSONB,

    CONSTRAINT "SessionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "adminId" UUID,
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "resourceId" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_adminId_expiresAt_idx" ON "RefreshToken"("adminId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_identifier_key" ON "Customer"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_phone_key" ON "Customer"("phone");

-- CreateIndex
CREATE INDEX "Plan_isActive_createdAt_idx" ON "Plan"("isActive", "createdAt");

-- CreateIndex
CREATE INDEX "Purchase_customerId_createdAt_idx" ON "Purchase"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Purchase_status_createdAt_idx" ON "Purchase"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_externalReference_key" ON "Payment"("externalReference");

-- CreateIndex
CREATE INDEX "Payment_purchaseId_status_idx" ON "Payment"("purchaseId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AccessPass_purchaseId_key" ON "AccessPass"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceBinding_accessPassId_key" ON "DeviceBinding"("accessPassId");

-- CreateIndex
CREATE INDEX "DeviceBinding_deviceIdentifier_status_idx" ON "DeviceBinding"("deviceIdentifier", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AccessSession_sessionId_key" ON "AccessSession"("sessionId");

-- CreateIndex
CREATE INDEX "AccessSession_accessPassId_status_idx" ON "AccessSession"("accessPassId", "status");

-- CreateIndex
CREATE INDEX "SessionEvent_accessPassId_receivedAt_idx" ON "SessionEvent"("accessPassId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SessionEvent_source_externalEventId_key" ON "SessionEvent"("source", "externalEventId");

-- CreateIndex
CREATE INDEX "AuditLog_resource_resourceId_createdAt_idx" ON "AuditLog"("resource", "resourceId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_adminId_createdAt_idx" ON "AuditLog"("adminId", "createdAt");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessPass" ADD CONSTRAINT "AccessPass_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceBinding" ADD CONSTRAINT "DeviceBinding_accessPassId_fkey" FOREIGN KEY ("accessPassId") REFERENCES "AccessPass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessSession" ADD CONSTRAINT "AccessSession_accessPassId_fkey" FOREIGN KEY ("accessPassId") REFERENCES "AccessPass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionEvent" ADD CONSTRAINT "SessionEvent_accessPassId_fkey" FOREIGN KEY ("accessPassId") REFERENCES "AccessPass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionEvent" ADD CONSTRAINT "SessionEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AccessSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Business invariants that Prisma's schema language cannot express.
ALTER TABLE "Plan"
  ADD CONSTRAINT "Plan_price_nonnegative_check" CHECK ("price" >= 0),
  ADD CONSTRAINT "Plan_duration_positive_check" CHECK ("durationSeconds" > 0),
  ADD CONSTRAINT "Plan_validity_positive_check" CHECK ("validitySeconds" IS NULL OR "validitySeconds" > 0);

ALTER TABLE "Purchase"
  ADD CONSTRAINT "Purchase_amount_nonnegative_check" CHECK ("amount" >= 0),
  ADD CONSTRAINT "Purchase_duration_positive_check" CHECK ("durationSeconds" > 0);

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_nonnegative_check" CHECK ("amount" >= 0);

ALTER TABLE "AccessPass"
  ADD CONSTRAINT "AccessPass_initial_positive_check" CHECK ("initialSeconds" > 0),
  ADD CONSTRAINT "AccessPass_remaining_range_check"
    CHECK ("remainingSeconds" >= 0 AND "remainingSeconds" <= "initialSeconds");

ALTER TABLE "DeviceBinding"
  ADD CONSTRAINT "DeviceBinding_identifier_hash_check"
    CHECK (length("deviceIdentifier") = 64);

ALTER TABLE "AccessSession"
  ADD CONSTRAINT "AccessSession_consumed_nonnegative_check" CHECK ("consumedSeconds" >= 0),
  ADD CONSTRAINT "AccessSession_closed_timestamp_check"
    CHECK (("status" = 'OPEN' AND "disconnectedAt" IS NULL)
      OR ("status" = 'CLOSED' AND "disconnectedAt" IS NOT NULL));

CREATE UNIQUE INDEX "AccessSession_one_open_per_accessPass_key"
  ON "AccessSession"("accessPassId")
  WHERE "status" = 'OPEN';

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
