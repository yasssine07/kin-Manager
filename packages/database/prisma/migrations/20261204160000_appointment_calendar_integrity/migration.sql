-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "durationMinutes" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "treatmentType" TEXT NOT NULL DEFAULT 'Seance';

UPDATE "Appointment"
SET "durationMinutes" = round(extract(epoch FROM ("endAt" - "startAt")) / 60)::integer,
    "treatmentType" = coalesce(nullif("reason", ''), 'Seance');

ALTER TABLE "Appointment"
ADD CONSTRAINT "Appointment_patient_no_overlap"
EXCLUDE USING gist (
  "patientId" WITH =,
  tstzrange("startAt", "endAt", '[)') WITH &&
)
WHERE ("status" <> 'CANCELLED');