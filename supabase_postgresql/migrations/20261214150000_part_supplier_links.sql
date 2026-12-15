-- Saved supplier pages for a part. Separate from identification so a later
-- lookup does not erase a link a technician pasted or selected.
-- Existing parts RLS policies cover this column.

alter table public.parts
  add column if not exists supplier_links jsonb not null default '[]'::jsonb;
