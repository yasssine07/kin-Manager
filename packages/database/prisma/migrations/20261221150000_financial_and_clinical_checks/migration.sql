ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_total_positive" CHECK ("total" > 0);

ALTER TABLE "Expense"
  ADD CONSTRAINT "Expense_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "InsuranceClaim"
  ADD CONSTRAINT "InsuranceClaim_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "InsuranceClaim_reimbursed_range" CHECK ("reimbursed" >= 0 AND "reimbursed" <= "amount");

ALTER TABLE "PhysiotherapyAssessment"
  ADD CONSTRAINT "PhysiotherapyAssessment_pain_level_range" CHECK ("painLevel" IS NULL OR "painLevel" BETWEEN 0 AND 10);

ALTER TABLE "TreatmentPlan"
  ADD CONSTRAINT "TreatmentPlan_prescribed_sessions_positive" CHECK ("prescribedSessions" > 0);

ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_time_order" CHECK ("endAt" > "startAt"),
  ADD CONSTRAINT "Appointment_duration_range" CHECK ("durationMinutes" BETWEEN 1 AND 240);
