CREATE TYPE "PaymentProvider_new" AS ENUM ('SIMULATED', 'CINETPAY');
ALTER TABLE "Payment"
  ALTER COLUMN "provider" DROP DEFAULT,
  ALTER COLUMN "provider" TYPE "PaymentProvider_new"
  USING "provider"::text::"PaymentProvider_new";
ALTER TYPE "PaymentProvider" RENAME TO "PaymentProvider_old";
ALTER TYPE "PaymentProvider_new" RENAME TO "PaymentProvider";
DROP TYPE "PaymentProvider_old";
ALTER TABLE "Payment" ALTER COLUMN "provider" SET DEFAULT 'SIMULATED';

CREATE TYPE "PaymentMethod" AS ENUM ('ORANGE_MONEY', 'MTN_MOBILE_MONEY', 'WAVE');
ALTER TABLE "Payment" ADD COLUMN "paymentMethod" "PaymentMethod";
UPDATE "Payment" SET "paymentMethod" = 'ORANGE_MONEY';
ALTER TABLE "Payment" ALTER COLUMN "paymentMethod" SET NOT NULL;

ALTER TABLE "Payment"
  ADD COLUMN "merchantTransactionReference" TEXT,
  ADD COLUMN "providerTransactionId" TEXT,
  ADD COLUMN "notifyTokenHash" TEXT,
  ADD COLUMN "checkoutUrl" TEXT,
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "expiresAt" TIMESTAMP(3),
  ADD COLUMN "updatedAt" TIMESTAMP(3);

UPDATE "Payment"
SET
  "merchantTransactionReference" = "externalReference",
  "idempotencyKey" = 'LEGACY-' || "id",
  "updatedAt" = "createdAt";

ALTER TABLE "Payment"
  ALTER COLUMN "merchantTransactionReference" SET NOT NULL,
  ALTER COLUMN "idempotencyKey" SET NOT NULL,
  ALTER COLUMN "updatedAt" SET NOT NULL;

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_merchantTransactionReference_key" UNIQUE ("merchantTransactionReference"),
  ADD CONSTRAINT "Payment_idempotencyKey_key" UNIQUE ("idempotencyKey");
CREATE INDEX "Payment_provider_status_createdAt_idx" ON "Payment"("provider", "status", "createdAt");
CREATE INDEX "Payment_providerTransactionId_idx" ON "Payment"("providerTransactionId");

ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'INITIALIZED';
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'UNKNOWN';

CREATE TABLE "PaymentEvent" (
  "id" UUID NOT NULL,
  "paymentId" UUID NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "providerEventId" TEXT,
  "providerStatus" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "signatureVerified" BOOLEAN NOT NULL DEFAULT false,
  "payloadHash" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "processingStatus" TEXT NOT NULL,
  CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaymentEvent_provider_providerEventId_key"
  ON "PaymentEvent"("provider", "providerEventId");
CREATE INDEX "PaymentEvent_paymentId_receivedAt_idx"
  ON "PaymentEvent"("paymentId", "receivedAt");
ALTER TABLE "PaymentEvent"
  ADD CONSTRAINT "PaymentEvent_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Purchase" ADD COLUMN "paidAt" TIMESTAMP(3);
