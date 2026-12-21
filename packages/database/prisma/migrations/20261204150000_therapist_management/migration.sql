-- AlterTable
ALTER TABLE "Therapist" ADD COLUMN     "employeeId" TEXT;

UPDATE "Therapist"
SET "employeeId" = 'PHY-LEGACY-' || upper(substr(md5("id"), 1, 10));

ALTER TABLE "Therapist" ALTER COLUMN "employeeId" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Therapist_employeeId_key" ON "Therapist"("employeeId");

