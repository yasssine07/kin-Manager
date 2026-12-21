-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "administrativeNotes" TEXT,
ADD COLUMN     "allergies" TEXT,
ADD COLUMN     "assignedReceptionistId" TEXT,
ADD COLUMN     "assignedTherapistId" TEXT,
ADD COLUMN     "chronicDiseases" TEXT,
ADD COLUMN     "cinPassport" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "coverageNotes" TEXT,
ADD COLUMN     "currentMedications" TEXT,
ADD COLUMN     "emergencyPhone" TEXT,
ADD COLUMN     "insuranceExpiration" TIMESTAMP(3),
ADD COLUMN     "insuranceMembershipNumber" TEXT,
ADD COLUMN     "insuranceProvider" TEXT,
ADD COLUMN     "insuranceType" TEXT,
ADD COLUMN     "medicalDiagnosis" TEXT,
ADD COLUMN     "patientCode" TEXT,
ADD COLUMN     "previousSurgeries" TEXT,
ADD COLUMN     "profession" TEXT,
ADD COLUMN     "reasonForConsultation" TEXT,
ADD COLUMN     "registrationConsent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reimbursementStatus" TEXT,
ADD COLUMN     "secondaryPhone" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE';

UPDATE "Patient"
SET "patientCode" = 'PAT-LEGACY-' || upper(substr(md5("id"), 1, 8)),
    "status" = CASE WHEN "active" THEN 'ACTIVE' ELSE 'INACTIVE' END;

ALTER TABLE "Patient" ALTER COLUMN "patientCode" SET NOT NULL;

-- CreateTable
CREATE TABLE "PhysiotherapyAssessment" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "therapistId" TEXT,
    "heightCm" DECIMAL(5,2),
    "weightKg" DECIMAL(5,2),
    "affectedBodyArea" TEXT,
    "painLevel" INTEGER,
    "mobilityAssessment" TEXT,
    "muscleStrength" TEXT,
    "functionalLimitations" TEXT,
    "initialAssessment" TEXT,
    "treatmentObjectives" TEXT,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhysiotherapyAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PhysiotherapyAssessment_patientId_assessedAt_idx" ON "PhysiotherapyAssessment"("patientId", "assessedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_patientCode_key" ON "Patient"("patientCode");

-- CreateIndex
CREATE INDEX "Patient_assignedTherapistId_status_createdAt_idx" ON "Patient"("assignedTherapistId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Patient_status_createdAt_idx" ON "Patient"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_assignedTherapistId_fkey" FOREIGN KEY ("assignedTherapistId") REFERENCES "Therapist"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_assignedReceptionistId_fkey" FOREIGN KEY ("assignedReceptionistId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhysiotherapyAssessment" ADD CONSTRAINT "PhysiotherapyAssessment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhysiotherapyAssessment" ADD CONSTRAINT "PhysiotherapyAssessment_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "Therapist"("id") ON DELETE SET NULL ON UPDATE CASCADE;

