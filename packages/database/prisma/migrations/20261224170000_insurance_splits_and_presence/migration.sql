CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT');

ALTER TABLE "Patient"
ADD COLUMN "insuranceCoveragePercent" DECIMAL(5,2);

ALTER TABLE "Invoice"
ADD COLUMN "coveragePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN "insuranceShare" DECIMAL(15,3) NOT NULL DEFAULT 0,
ADD COLUMN "patientShare" DECIMAL(15,3) NOT NULL DEFAULT 0;

-- Preserve historical totals and classify any recorded insurer payments as the insurer share.
UPDATE "Invoice" i
SET "insuranceShare" = split.insurance_share,
    "patientShare" = GREATEST(i.total - split.insurance_share, 0),
    "coveragePercent" = CASE WHEN i.total > 0 THEN ROUND(split.insurance_share * 100 / i.total, 2) ELSE 0 END
FROM (
  SELECT i2.id, LEAST(i2.total, COALESCE(SUM(p.amount) FILTER (WHERE p.method = 'INSURANCE'), 0))::DECIMAL(15,3) AS insurance_share
  FROM "Invoice" i2 LEFT JOIN "Payment" p ON p."invoiceId" = i2.id
  GROUP BY i2.id
) split
WHERE split.id = i.id;

CREATE TABLE "Attendance" (
  "id" TEXT NOT NULL,
  "patientId" TEXT NOT NULL,
  "appointmentId" TEXT,
  "therapistId" TEXT,
  "createdById" TEXT,
  "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
  "arrivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Attendance_appointmentId_key" ON "Attendance"("appointmentId");
CREATE INDEX "Attendance_patientId_arrivedAt_idx" ON "Attendance"("patientId", "arrivedAt");
CREATE INDEX "Attendance_therapistId_arrivedAt_idx" ON "Attendance"("therapistId", "arrivedAt");
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "Therapist"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AttendanceAssignment" (
  "id" TEXT NOT NULL,
  "attendanceId" TEXT NOT NULL,
  "fromTherapistId" TEXT,
  "toTherapistId" TEXT,
  "changedById" TEXT,
  "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendanceAssignment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AttendanceAssignment_attendanceId_changedAt_idx" ON "AttendanceAssignment"("attendanceId", "changedAt");
ALTER TABLE "AttendanceAssignment" ADD CONSTRAINT "AttendanceAssignment_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "Attendance"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AttendanceAssignment" ADD CONSTRAINT "AttendanceAssignment_fromTherapistId_fkey" FOREIGN KEY ("fromTherapistId") REFERENCES "Therapist"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AttendanceAssignment" ADD CONSTRAINT "AttendanceAssignment_toTherapistId_fkey" FOREIGN KEY ("toTherapistId") REFERENCES "Therapist"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AttendanceAssignment" ADD CONSTRAINT "AttendanceAssignment_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Backfill arrivals already recorded on appointments; never alter the scheduled therapist.
INSERT INTO "Attendance" ("id", "patientId", "appointmentId", "therapistId", "status", "arrivedAt")
SELECT 'legacy_attendance_' || a."id", a."patientId", a."id", a."therapistId", 'PRESENT', a."checkedInAt"
FROM "Appointment" a WHERE a."checkedInAt" IS NOT NULL;

INSERT INTO "AttendanceAssignment" ("id", "attendanceId", "fromTherapistId", "toTherapistId", "changedAt")
SELECT 'legacy_assignment_' || at."id", at."id", NULL, at."therapistId", at."arrivedAt"
FROM "Attendance" at WHERE at."appointmentId" IS NOT NULL AND at."therapistId" IS NOT NULL;
