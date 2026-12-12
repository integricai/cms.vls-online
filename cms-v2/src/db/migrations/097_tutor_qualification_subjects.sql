-- The qualification a tutor teaches (ACCA, CIMA or CMA) and the exam papers they cover.
ALTER TABLE tutors ADD COLUMN IF NOT EXISTS qualification TEXT;
ALTER TABLE tutors ADD COLUMN IF NOT EXISTS subjects TEXT[] NOT NULL DEFAULT ARRAY[]::text[];
