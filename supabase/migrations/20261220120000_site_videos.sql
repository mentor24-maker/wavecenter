-- Videos uploaded for the website's Video module (WC-361). The same shape as
-- site-images (20261128140000_site_images.sql): the stored copies live in a
-- Supabase Storage bucket, never on the web host's disk, PUBLIC TO READ so a
-- visitor who is not signed in can play them. Only a role with the Manage
-- website permission (site.edit) may add one. .mp4 only, at most 50 MB: the
-- same values as core/siteVideos.ts's SITE_VIDEO_UPLOAD_TYPE and
-- SITE_VIDEO_UPLOAD_MAX_BYTES.
--
-- No update or delete rule: an uploaded video is never overwritten, and no
-- member may remove one.
--
-- Additive only. Safe to re-run.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-videos', 'site-videos', true, 52428800, array['video/mp4'])
on conflict (id) do update
  set public = true,
      file_size_limit = 52428800,
      allowed_mime_types = array['video/mp4'];

drop policy if exists "site-videos: a website manager adds one" on storage.objects;
create policy "site-videos: a website manager adds one" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-videos' and (select private.may('site.edit')));
