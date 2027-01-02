-- 026_user_role.sql - Add role column for admin access control
-- Idempotent - safe to re-run.

-- Add role column with default 'user'
ALTER TABLE users
ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'
CHECK (role IN ('user', 'admin'));

-- Create index for admin lookups
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- Backfill: make the first registered user an admin (optional, for bootstrap)
-- UPDATE users SET role = 'admin' WHERE id = (SELECT id FROM users ORDER BY created_at LIMIT 1);