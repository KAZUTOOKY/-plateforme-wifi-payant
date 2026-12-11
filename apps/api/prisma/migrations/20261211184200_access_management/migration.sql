ALTER TYPE "AccessPassStatus" ADD VALUE IF NOT EXISTS 'DEVICE_BINDING_PENDING';
ALTER TYPE "AccessPassStatus" ADD VALUE IF NOT EXISTS 'PENDING_PROVISIONING';
ALTER TYPE "AccessPassStatus" ADD VALUE IF NOT EXISTS 'PROVISIONING';
ALTER TYPE "AccessPassStatus" ADD VALUE IF NOT EXISTS 'AUTHORIZED';
ALTER TYPE "AccessPassStatus" ADD VALUE IF NOT EXISTS 'PROVISIONING_FAILED';

CREATE TYPE "AccessProvisioningJobStatus" AS ENUM (
  'PENDING',
  'PROCESSING',
  'SUCCEEDED',
  'RETRY',
  'FAILED',
  'DEAD_LETTER'
);

CREATE TYPE "AccessProvisioningOperation" AS ENUM (
  'PROVISION',
  'AUTHORIZE',
  'SUSPEND',
  'RESUME',
  'REVOKE',
  'GET_STATUS'
);

ALTER TABLE "AccessPass" ADD COLUMN "revokedAt" TIMESTAMP(3);

ALTER TABLE "DeviceBinding"
  ADD COLUMN "identityType" VARCHAR(50) NOT NULL DEFAULT 'NETWORK_TOKEN',
  ADD COLUMN "trustedDeviceIdentifier" TEXT,
  ADD COLUMN "lastSeenAt" TIMESTAMP(3),
  ADD COLUMN "revokedAt" TIMESTAMP(3);

CREATE TABLE "AccessProvisioningJob" (
  "id" UUID NOT NULL,
  "accessPassId" UUID NOT NULL,
  "operation" "AccessProvisioningOperation" NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" "AccessProvisioningJobStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 8,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastAttemptAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "lastErrorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccessProvisioningJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccessProvisioningJob_idempotencyKey_key" UNIQUE ("idempotencyKey"),
  CONSTRAINT "AccessProvisioningJob_accessPassId_fkey"
    FOREIGN KEY ("accessPassId") REFERENCES "AccessPass"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "AccessProvisioningJob_status_nextAttemptAt_idx"
  ON "AccessProvisioningJob"("status", "nextAttemptAt");
CREATE INDEX "AccessProvisioningJob_accessPassId_createdAt_idx"
  ON "AccessProvisioningJob"("accessPassId", "createdAt");

CREATE TABLE "AccessEvent" (
  "id" UUID NOT NULL,
  "accessPassId" UUID NOT NULL,
  "eventType" TEXT NOT NULL,
  "previousStatus" "AccessPassStatus",
  "newStatus" "AccessPassStatus",
  "source" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccessEvent_idempotencyKey_key" UNIQUE ("idempotencyKey"),
  CONSTRAINT "AccessEvent_accessPassId_fkey"
    FOREIGN KEY ("accessPassId") REFERENCES "AccessPass"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "AccessEvent_accessPassId_createdAt_idx"
  ON "AccessEvent"("accessPassId", "createdAt");
CREATE INDEX "AccessEvent_eventType_createdAt_idx"
  ON "AccessEvent"("eventType", "createdAt");
