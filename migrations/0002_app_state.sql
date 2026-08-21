-- Shared, cross-device application state for the Aurex demo (sign-in is OFF).
--
-- Singleton keyed rows drive every device from one source of truth so that
-- admin control-panel edits are visible in every browser and on every device:
--   'site'   -> CMS content (brand, copy, images, T20/F20/K20 notices)
--   'wallet' -> client balances, profile, activity, chosen scenario, addresses
--   'login'  -> the 3-minute access window (start time + locked scenario)
--
-- Rows are intentionally unowned (no user_id): the app has no accounts, so the
-- single shared document is world-readable and world-writable through the
-- public server functions. This is acceptable for the demo's one-admin /
-- one-client model; move to per-user rows behind auth before storing anything
-- that must stay private.
create table if not exists app_state (
  id         text primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
