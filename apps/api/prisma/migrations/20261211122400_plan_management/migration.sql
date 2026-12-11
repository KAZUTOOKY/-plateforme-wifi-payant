CREATE TYPE "PlanStatus" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED');
CREATE TYPE "ValidityStartRule" AS ENUM ('PAYMENT_CONFIRMED', 'FIRST_CONNECTION');

ALTER TABLE "Plan"
  RENAME COLUMN "description" TO "shortDescription";

ALTER TABLE "Plan"
  ALTER COLUMN "shortDescription" TYPE VARCHAR(500),
  ALTER COLUMN "currency" TYPE VARCHAR(3);

ALTER TABLE "Plan"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "icon" VARCHAR(48),
  ADD COLUMN "validityStartRule" "ValidityStartRule" NOT NULL DEFAULT 'PAYMENT_CONFIRMED',
  ADD COLUMN "downloadSpeedLimitKbps" INTEGER,
  ADD COLUMN "uploadSpeedLimitKbps" INTEGER,
  ADD COLUMN "dataQuotaBytes" BIGINT,
  ADD COLUMN "conditions" TEXT,
  ADD COLUMN "status" "PlanStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "displayOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "archivedAt" TIMESTAMP(3);

UPDATE "Plan"
SET "status" = CASE
  WHEN "isActive" = TRUE AND "price" > 0 THEN 'ACTIVE'::"PlanStatus"
  WHEN "isActive" = TRUE THEN 'DRAFT'::"PlanStatus"
  ELSE 'INACTIVE'::"PlanStatus"
END;

ALTER TABLE "Plan"
  DROP COLUMN "isActive",
  ADD CONSTRAINT "Plan_durationSeconds_positive" CHECK ("durationSeconds" > 0),
  ADD CONSTRAINT "Plan_validitySeconds_positive" CHECK ("validitySeconds" IS NULL OR "validitySeconds" > 0),
  ADD CONSTRAINT "Plan_displayOrder_nonnegative" CHECK ("displayOrder" >= 0),
  ADD CONSTRAINT "Plan_downloadSpeedLimitKbps_positive" CHECK ("downloadSpeedLimitKbps" IS NULL OR "downloadSpeedLimitKbps" > 0),
  ADD CONSTRAINT "Plan_uploadSpeedLimitKbps_positive" CHECK ("uploadSpeedLimitKbps" IS NULL OR "uploadSpeedLimitKbps" > 0),
  ADD CONSTRAINT "Plan_dataQuotaBytes_positive" CHECK ("dataQuotaBytes" IS NULL OR "dataQuotaBytes" > 0);

DROP INDEX IF EXISTS "Plan_isActive_createdAt_idx";
CREATE INDEX "Plan_status_displayOrder_createdAt_idx" ON "Plan"("status", "displayOrder", "createdAt");

ALTER TABLE "Purchase"
  ADD COLUMN "planNameSnapshot" TEXT,
  ADD COLUMN "shortDescriptionSnapshot" TEXT,
  ADD COLUMN "descriptionSnapshot" TEXT,
  ADD COLUMN "validitySecondsSnapshot" INTEGER,
  ADD COLUMN "validityStartRule" "ValidityStartRule" NOT NULL DEFAULT 'PAYMENT_CONFIRMED',
  ADD COLUMN "conditionsSnapshot" TEXT;

UPDATE "Purchase" AS purchase
SET
  "planNameSnapshot" = plan."name",
  "shortDescriptionSnapshot" = plan."shortDescription",
  "descriptionSnapshot" = plan."description",
  "validitySecondsSnapshot" = plan."validitySeconds",
  "validityStartRule" = plan."validityStartRule",
  "conditionsSnapshot" = plan."conditions"
FROM "Plan" AS plan
WHERE purchase."planId" = plan."id";

ALTER TABLE "Purchase"
  ALTER COLUMN "planNameSnapshot" SET NOT NULL;
