-- The private bucket for uploaded images. The portal used to create it on the first upload.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('event-media', 'event-media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
