-- TND is represented to three decimal places. PostgreSQL widens the scale
-- without changing the numeric value of existing financial records.
ALTER TABLE "Payment" ALTER COLUMN "amount" TYPE DECIMAL(15, 3);
ALTER TABLE "Invoice" ALTER COLUMN "total" TYPE DECIMAL(15, 3);
ALTER TABLE "Expense" ALTER COLUMN "amount" TYPE DECIMAL(15, 3);
ALTER TABLE "InsuranceClaim" ALTER COLUMN "amount" TYPE DECIMAL(15, 3);
ALTER TABLE "InsuranceClaim" ALTER COLUMN "reimbursed" TYPE DECIMAL(15, 3);
