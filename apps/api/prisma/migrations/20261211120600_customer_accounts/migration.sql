ALTER TYPE "CustomerStatus" RENAME VALUE 'DISABLED' TO 'SUSPENDED';
ALTER TYPE "CustomerStatus" ADD VALUE 'PENDING_VERIFICATION';
ALTER TYPE "CustomerStatus" ADD VALUE 'DELETED';

CREATE TYPE "CustomerOtpPurpose" AS ENUM ('LOGIN', 'PHONE_CHANGE');

ALTER TABLE "Customer"
  ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "lastLoginAt" TIMESTAMP(3),
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "Customer" ALTER COLUMN "updatedAt" DROP DEFAULT;

CREATE TABLE "CustomerSession" (
  "id" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "customerId" UUID NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerOtpChallenge" (
  "id" UUID NOT NULL,
  "phoneHash" TEXT NOT NULL,
  "customerId" UUID,
  "purpose" "CustomerOtpPurpose" NOT NULL,
  "codeHash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerOtpChallenge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerNote" (
  "id" UUID NOT NULL,
  "customerId" UUID NOT NULL,
  "authorAdminId" UUID,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerSession_tokenHash_key" ON "CustomerSession"("tokenHash");
CREATE INDEX "CustomerSession_customerId_expiresAt_idx" ON "CustomerSession"("customerId", "expiresAt");
CREATE INDEX "CustomerOtpChallenge_phoneHash_purpose_createdAt_idx" ON "CustomerOtpChallenge"("phoneHash", "purpose", "createdAt");
CREATE INDEX "CustomerOtpChallenge_customerId_purpose_createdAt_idx" ON "CustomerOtpChallenge"("customerId", "purpose", "createdAt");
CREATE INDEX "CustomerNote_customerId_createdAt_idx" ON "CustomerNote"("customerId", "createdAt");

ALTER TABLE "CustomerSession"
  ADD CONSTRAINT "CustomerSession_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerOtpChallenge"
  ADD CONSTRAINT "CustomerOtpChallenge_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerNote"
  ADD CONSTRAINT "CustomerNote_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerNote"
  ADD CONSTRAINT "CustomerNote_authorAdminId_fkey"
  FOREIGN KEY ("authorAdminId") REFERENCES "AdminUser"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
