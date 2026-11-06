-- 0327: the live post_draft_media table was created from an earlier 0326 draft and lacks upload_id (the R2 multipart
-- upload id the composer resumes with). `create table if not exists` skipped the column, so add it explicitly.
alter table public.post_draft_media add column if not exists upload_id text;
notify pgrst, 'reload schema';
