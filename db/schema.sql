-- Refill schema. Postgres 15+ (Supabase) and PGlite. Idempotent: safe to run on every start.
create extension if not exists btree_gist;

create table if not exists clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null,
  tz text not null default 'Asia/Kolkata',
  offer_ttl_sec int not null default 600 check (offer_ttl_sec between 30 and 86400),
  wave_size int not null default 3 check (wave_size between 1 and 10),
  max_waves int not null default 3 check (max_waves between 1 and 10),
  quiet_from time,                 -- no outreach between quiet_from and quiet_to (clinic time); null = off
  quiet_to time,
  chaos_llm_fail_rate real not null default 0 check (chaos_llm_fail_rate between 0 and 1),
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists procedures (
  code text primary key,
  name text not null,
  minutes int not null check (minutes > 0),
  price_inr int not null check (price_inr >= 0)
);

create table if not exists dentists (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  name text not null
);

create table if not exists patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  name text not null,
  phone text not null,
  lang text not null default 'en',
  travel_min int not null default 45 check (travel_min >= 0),   -- notice needed to reach the clinic
  visits int not null default 0,
  no_shows int not null default 0,
  playable boolean not null default false,  -- demo: the visitor can type as this patient
  unique (clinic_id, phone)
);

-- languages the reply templates exist in (kept as a named constraint so it can be widened in place)
alter table patients drop constraint if exists patients_lang_check;
alter table patients drop constraint if exists patients_lang_ok;
alter table patients add constraint patients_lang_ok check (lang in ('en', 'kn', 'hi', 'es', 'fr', 'de'));

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  dentist_id uuid not null references dentists on delete cascade,
  patient_id uuid not null references patients on delete cascade,
  procedure_code text not null references procedures,
  during tstzrange not null check (not isempty(during)),
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'completed', 'no_show')),
  source text not null default 'direct' check (source in ('direct', 'refill')),
  opening_id uuid,
  created_at timestamptz not null default now(),
  -- The database itself refuses a double booking, whatever the application code does.
  constraint no_dentist_overlap exclude using gist (dentist_id with =, during with &&) where (status = 'booked'),
  constraint no_patient_overlap exclude using gist (patient_id with =, during with &&) where (status = 'booked')
);
create index if not exists appointments_clinic_idx on appointments (clinic_id, status);

create table if not exists waitlist (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  patient_id uuid not null references patients on delete cascade,
  procedure_code text not null references procedures,
  dentist_id uuid references dentists on delete set null,      -- null = any dentist
  windows jsonb not null default '[]',                         -- [{"days":[1..7],"from":"HH:MM","to":"HH:MM"}], ISO weekdays
  notes text not null default '',
  urgency int not null default 1 check (urgency between 1 and 3),
  current_appointment_id uuid references appointments on delete set null, -- a later booking they want to move up
  status text not null default 'active' check (status in ('active', 'booked', 'removed')),
  created_at timestamptz not null default now()
);
create index if not exists waitlist_clinic_idx on waitlist (clinic_id, status);

create table if not exists openings (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  dentist_id uuid not null references dentists on delete cascade,
  during tstzrange not null,
  reason text not null check (reason in ('cancelled', 'no_show', 'moved_up', 'manual')),
  source_appointment_id uuid references appointments on delete set null,
  status text not null default 'open' check (status in ('open', 'offering', 'filled', 'unfilled', 'escalated', 'closed')),
  wave int not null default 0,
  next_wave_at timestamptz,
  filled_appointment_id uuid references appointments on delete set null,
  value_inr int not null default 0,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists openings_clinic_idx on openings (clinic_id, status);
alter table openings add column if not exists next_wave_at timestamptz;  -- added after first deploy

create table if not exists offers (
  id uuid primary key default gen_random_uuid(),
  opening_id uuid not null references openings on delete cascade,
  waitlist_id uuid not null references waitlist on delete cascade,
  patient_id uuid not null references patients on delete cascade,
  procedure_code text not null references procedures,
  during tstzrange not null,
  wave int not null,
  rank int not null,
  score real not null,
  reasons jsonb not null default '[]',
  status text not null default 'sent' check (status in ('sent', 'accepted', 'declined', 'expired', 'lost', 'withdrawn')),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  unique (opening_id, patient_id)
);
create index if not exists offers_patient_idx on offers (patient_id, status);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  patient_id uuid not null references patients on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  body text not null,
  template text,
  channel text not null default 'sim',
  provider_id text not null,                                   -- channel message id: deduplicates webhook retries
  delivered boolean not null default false,
  created_at timestamptz not null default now(),
  unique (clinic_id, direction, provider_id)
);
create index if not exists messages_patient_idx on messages (patient_id, created_at);

create table if not exists jobs (
  id bigserial primary key,
  clinic_id uuid references clinics on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  run_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts int not null default 0,
  max_attempts int not null default 5,
  locked_until timestamptz,
  last_error text,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists jobs_due_idx on jobs (status, run_at);

create table if not exists trace (
  id bigserial primary key,
  clinic_id uuid not null references clinics on delete cascade,
  opening_id uuid references openings on delete cascade,
  actor text not null,       -- triage, intake, matcher, outreach, negotiator, supervisor, receptionist, queue
  kind text not null,
  summary text not null,
  data jsonb not null default '{}',
  ms int,
  at timestamptz not null default now()
);
create index if not exists trace_clinic_idx on trace (clinic_id, id);

-- Making room: an urgent patient on a full day. The planner agent asks people to move; nothing moves until all agree.
alter table appointments add column if not exists note text not null default '';      -- what the front desk knows about this visit
alter table appointments add column if not exists moved_at timestamptz;              -- moved once already for someone else: not asked again
alter table appointments add column if not exists note_read jsonb;                  -- the note as facts, read once: {leave, because, limits}
alter table appointments add column if not exists told jsonb not null default '[]';    -- when this patient told us they can come; kept for next time
alter table appointments add column if not exists urgent boolean not null default false; -- room was made for this visit: never moved again
alter table clinics add column if not exists closed_on date[] not null default '{}'; -- holidays: nobody is moved to or seen on these days
alter table dentists add column if not exists does text[];                           -- treatments this dentist does; null = all

create table if not exists cases (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  patient_id uuid not null references patients on delete cascade,
  waitlist_id uuid references waitlist on delete set null,
  procedure_code text not null references procedures,
  dentist_id uuid references dentists on delete set null,
  latest timestamptz not null,
  words text not null default '',                  -- what the patient wrote
  status text not null default 'planning' check (status in ('planning', 'asking', 'approval', 'done', 'failed', 'cancelled')),
  plan jsonb,
  facts jsonb not null default '{"refused": [], "avoid": [], "limits": {}}',
  version int not null default 0,                  -- bumped by every event, so a plan made on old facts is thrown away
  rounds int not null default 0,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
-- the patient in pain has a say too: the time we asked them about, and whether they said yes to it
alter table cases add column if not exists consent text not null default 'none' check (consent in ('none', 'asked', 'yes'));
alter table cases add column if not exists consent_at timestamptz;
alter table cases add column if not exists consent_start timestamptz;
alter table cases add column if not exists consent_dentist uuid;
alter table cases add column if not exists last_resort jsonb;                         -- no way left but asking someone the notes protect: a person decides [{id, name, note}]
create index if not exists cases_clinic_idx on cases (clinic_id, status);
create unique index if not exists cases_one_per_patient on cases (patient_id) where (status in ('planning', 'asking', 'approval'));

create table if not exists asks (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases on delete cascade,
  appointment_id uuid not null references appointments on delete cascade,
  patient_id uuid not null references patients on delete cascade,
  dentist_id uuid not null references dentists on delete cascade,
  was tstzrange not null,                          -- the visit as it stood when we asked
  during tstzrange not null,                       -- where we asked them to move to
  status text not null default 'sent' check (status in ('sent', 'agreed', 'declined', 'conditional', 'expired', 'withdrawn', 'moved')),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz
);
alter table asks add column if not exists was_dentist_id uuid;
create unique index if not exists asks_one_live on asks (appointment_id) where (status in ('sent', 'agreed'));
create index if not exists asks_patient_idx on asks (patient_id, status);

-- Short times a clinic keeps free every day for patients in pain. Nobody else is booked or moved into them.
create table if not exists emergency_slots (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics on delete cascade,
  dentist_id uuid not null references dentists on delete cascade,
  at text not null check (at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),   -- clinic time
  minutes int not null default 30 check (minutes between 15 and 120),
  unique (dentist_id, at)
);

-- Shared circuit breaker for the model API: serverless instances share no memory, so the state lives here.
create table if not exists breakers (
  name text primary key,
  failures int not null default 0,
  open_until timestamptz
);

-- Recorded model outputs, keyed by model + prompt version + input hash, so evaluations reproduce without a key.
create table if not exists llm_cache (
  key text primary key,
  output jsonb not null,
  created_at timestamptz not null default now()
);

insert into procedures (code, name, minutes, price_inr) values
  ('consult', 'Consultation', 15, 400),
  ('cleaning', 'Cleaning and polishing', 30, 1200),
  ('extraction', 'Tooth extraction', 30, 1500),
  ('filling', 'Tooth-coloured filling', 45, 1800),
  ('crown_fit', 'Crown fitting', 45, 2500),
  ('rct', 'Root canal treatment', 60, 6500),
  ('emergency', 'Emergency visit', 30, 800)
on conflict (code) do nothing;
