-- Reconcile a skipped or incomplete application of 20261224000000_add_user_profile_photo.
-- Keep this repair additive and safe when either nullable column already exists.
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "photoStorageKey" TEXT,
  ADD COLUMN IF NOT EXISTS "photoMimeType" TEXT;
