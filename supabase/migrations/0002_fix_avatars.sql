-- Nexus : correctif stockage des images (avatars, bannieres, icones de serveur)
-- Idempotent : peut etre rejoue sans risque. A coller dans Supabase > SQL Editor > Run.
--
-- Garantit que :
--   * le bucket public "avatars" existe, limite a 5 Mo et aux types png/jpeg/webp/gif ;
--   * chaque utilisateur peut lire / ecrire / remplacer / supprimer uniquement les
--     fichiers de son propre dossier  `<auth.uid()>/...`  (avatar.*, banner.*, server-<id>.*) ;
--   * profiles.pronouns est borne (la colonne n'avait aucune contrainte de taille).

-- 1) Bucket (cree s'il manque, remis a la bonne config sinon)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars', 'avatars', true, 5242880,
  array['image/png','image/jpeg','image/webp','image/gif']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/png','image/jpeg','image/webp','image/gif'];

-- 2) Policies storage.objects (recreees proprement)
drop policy if exists avatars_read   on storage.objects;
drop policy if exists avatars_write  on storage.objects;
drop policy if exists avatars_update on storage.objects;
drop policy if exists avatars_delete on storage.objects;

-- SELECT : necessaire pour que upload(..., { upsert: true }) retrouve le fichier existant.
-- (les URLs publiques du bucket fonctionnent sans policy ; pas de listing global)
create policy avatars_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 3) Colonnes de profil : borne la taille des pronoms (idempotent)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_pronouns_len' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_pronouns_len check (pronouns is null or char_length(pronouns) <= 40) not valid;
  end if;
end $$;

-- 4) Droits de mise a jour du profil (rappel de 0001, au cas ou ils auraient ete perdus)
revoke update on public.profiles from authenticated;
grant update (username, discriminator, avatar_url, banner_url, bio, pronouns, status, custom_status)
  on public.profiles to authenticated;
