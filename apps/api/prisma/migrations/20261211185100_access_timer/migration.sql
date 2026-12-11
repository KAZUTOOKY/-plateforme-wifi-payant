ALTER TABLE "AccessSession"
  ADD COLUMN "routerId" TEXT,
  ADD COLUMN "radiusSessionId" TEXT,
  ADD COLUMN "lastAccountingAt" TIMESTAMP(3),
  ADD COLUMN "lastReportedSessionSeconds" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reconciliationRequired" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "reconciliationReason" TEXT;

CREATE INDEX "AccessSession_routerId_radiusSessionId_idx"
  ON "AccessSession"("routerId", "radiusSessionId");

CREATE UNIQUE INDEX "AccessSession_routerId_radiusSessionId_key"
  ON "AccessSession"("routerId", "radiusSessionId")
  WHERE "routerId" IS NOT NULL AND "radiusSessionId" IS NOT NULL;

CREATE TYPE "AccessTimeMovementType" AS ENUM (
  'SESSION_CONSUMPTION',
  'ADMIN_ADJUSTMENT',
  'EXPIRATION',
  'REFUND_ADJUSTMENT'
);

CREATE TABLE "AccessTimeLedger" (
  "id" UUID NOT NULL,
  "accessPassId" UUID NOT NULL,
  "sessionId" UUID,
  "eventId" TEXT NOT NULL,
  "movementType" "AccessTimeMovementType" NOT NULL,
  "secondsConsumed" INTEGER NOT NULL DEFAULT 0,
  "remainingBeforeSeconds" INTEGER NOT NULL,
  "remainingAfterSeconds" INTEGER NOT NULL,
  "eventTimestamp" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessTimeLedger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccessTimeLedger_eventId_key" UNIQUE ("eventId"),
  CONSTRAINT "AccessTimeLedger_accessPassId_fkey"
    FOREIGN KEY ("accessPassId") REFERENCES "AccessPass"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AccessTimeLedger_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "AccessSession"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "AccessTimeLedger_accessPassId_createdAt_idx"
  ON "AccessTimeLedger"("accessPassId", "createdAt");
CREATE INDEX "AccessTimeLedger_sessionId_createdAt_idx"
  ON "AccessTimeLedger"("sessionId", "createdAt");
