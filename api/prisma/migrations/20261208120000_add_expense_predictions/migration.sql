-- CreateEnum
CREATE TYPE "ExpensePredictionLevel" AS ENUM ('CATEGORY', 'SUBCATEGORY');

-- CreateTable
CREATE TABLE "expense_predictions" (
    "id" SERIAL NOT NULL,
    "uuid" TEXT NOT NULL,
    "user_uuid" TEXT NOT NULL,
    "level" "ExpensePredictionLevel" NOT NULL,
    "category_uuid" TEXT NOT NULL,
    "subcategory_uuid" TEXT,
    "predicted_date" TIMESTAMP(3) NOT NULL,
    "window_start" TIMESTAMP(3) NOT NULL,
    "window_end" TIMESTAMP(3) NOT NULL,
    "predicted_amount" DECIMAL(65,30) NOT NULL,
    "amount_min" DECIMAL(65,30) NOT NULL,
    "amount_max" DECIMAL(65,30) NOT NULL,
    "confidence" DECIMAL(65,30) NOT NULL,
    "occurrences" INTEGER NOT NULL,
    "avg_interval_days" DECIMAL(65,30) NOT NULL,
    "last_occurrence_at" TIMESTAMP(3) NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_predictions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expense_predictions_uuid_key" ON "expense_predictions"("uuid");

-- CreateIndex
CREATE INDEX "expense_predictions_user_uuid_idx" ON "expense_predictions"("user_uuid");

-- CreateIndex
CREATE INDEX "expense_predictions_user_uuid_window_start_idx" ON "expense_predictions"("user_uuid", "window_start");

-- CreateIndex
CREATE INDEX "expense_predictions_category_uuid_idx" ON "expense_predictions"("category_uuid");

-- CreateIndex
CREATE INDEX "expense_predictions_subcategory_uuid_idx" ON "expense_predictions"("subcategory_uuid");

-- AddForeignKey
ALTER TABLE "expense_predictions" ADD CONSTRAINT "expense_predictions_user_uuid_fkey" FOREIGN KEY ("user_uuid") REFERENCES "users"("uuid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_predictions" ADD CONSTRAINT "expense_predictions_category_uuid_fkey" FOREIGN KEY ("category_uuid") REFERENCES "categories"("uuid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_predictions" ADD CONSTRAINT "expense_predictions_subcategory_uuid_fkey" FOREIGN KEY ("subcategory_uuid") REFERENCES "subcategories"("uuid") ON DELETE CASCADE ON UPDATE CASCADE;
