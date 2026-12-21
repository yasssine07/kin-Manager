ALTER TABLE "Patient"
ADD COLUMN "photoStorageKey" TEXT,
ADD COLUMN "photoMimeType" TEXT;

CREATE TABLE "PatientProgress" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "therapistId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "beforeStorageKey" TEXT,
    "beforeFileName" TEXT,
    "beforeMimeType" TEXT,
    "afterStorageKey" TEXT,
    "afterFileName" TEXT,
    "afterMimeType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PatientProgress_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PatientProgress_patientId_createdAt_idx" ON "PatientProgress"("patientId", "createdAt");
CREATE INDEX "PatientProgress_therapistId_createdAt_idx" ON "PatientProgress"("therapistId", "createdAt");
ALTER TABLE "PatientProgress" ADD CONSTRAINT "PatientProgress_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PatientProgress" ADD CONSTRAINT "PatientProgress_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "Therapist"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
