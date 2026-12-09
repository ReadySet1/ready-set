-- CaterCow order fields (partner contract v0.5). Additive only: four nullable
-- columns with no default, so Postgres adds them without rewriting the table
-- and existing orders stay valid. Safe to re-run (IF NOT EXISTS).
--
-- pickupTime, pickup instructions and the drop-off unit reuse existing columns
-- (pickupDateTime, pickupNotes, addresses.street2); the manifest PDF copy is a
-- file_uploads row with category 'partner-manifest'.

-- AlterTable
ALTER TABLE "catering_requests" ADD COLUMN IF NOT EXISTS "driver_check_in_code" TEXT,
ADD COLUMN IF NOT EXISTS "driver_check_in_phone" TEXT,
ADD COLUMN IF NOT EXISTS "partner_items" JSONB,
ADD COLUMN IF NOT EXISTS "manifest_url" TEXT;
