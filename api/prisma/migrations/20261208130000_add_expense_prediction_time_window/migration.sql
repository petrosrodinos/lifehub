-- AlterTable
ALTER TABLE "expense_predictions" ADD COLUMN "time_start_minute" INTEGER,
ADD COLUMN "time_end_minute" INTEGER,
ADD COLUMN "time_confidence" DECIMAL(65,30);
