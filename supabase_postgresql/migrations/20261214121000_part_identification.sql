-- Assisted part identification (additive).
-- part_number may be null when a part is saved before a catalog number is known.
-- Multiple null part numbers are allowed by the existing unique constraint.
-- Observed markings stay distinct from part numbers, replacement numbers, and appliance models.

alter table public.parts
  alter column part_number drop not null;

alter table public.parts
  add column if not exists observed_marking text,
  add column if not exists replacement_part_number text,
  add column if not exists source_appliance_id uuid,
  add column if not exists source_model_number text,
  add column if not exists photo_url text,
  add column if not exists identification jsonb;

alter table public.parts drop constraint if exists parts_source_appliance_id_fkey;
alter table public.parts
  add constraint parts_source_appliance_id_fkey
  foreign key (source_appliance_id) references public.appliances (id) on delete set null;

create index if not exists parts_source_appliance_id_idx
  on public.parts (source_appliance_id);

create index if not exists parts_observed_marking_lower_idx
  on public.parts (lower(observed_marking));

create index if not exists parts_replacement_part_number_lower_idx
  on public.parts (lower(replacement_part_number));
