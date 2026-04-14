-- Idatgram Supabase bootstrap
-- Ejecuta este archivo en Supabase SQL Editor.

-- 1) Extensions
create extension if not exists pgcrypto;

-- 2) Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  email text unique not null,
  display_name text,
  bio text default '',
  profile_image_url text default '',
  followers_count int default 0,
  following_count int default 0,
  posts_count int default 0,
  is_verified boolean default false,
  is_private boolean default false,
  website text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 3) Posts
create table if not exists public.posts (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  caption text,
  image_url text not null,
  likes_count int default 0,
  comments_count int default 0,
  location text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 4) Likes / Saved / Follows
create table if not exists public.post_likes (
  post_id text not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);

create table if not exists public.saved_posts (
  post_id text not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);

create table if not exists public.user_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (follower_id, following_id),
  constraint no_self_follow check (follower_id <> following_id)
);

-- 5) Useful indexes
create index if not exists idx_posts_user_id on public.posts(user_id);
create index if not exists idx_posts_created_at on public.posts(created_at desc);
create index if not exists idx_post_likes_user_id on public.post_likes(user_id);
create index if not exists idx_saved_posts_user_id on public.saved_posts(user_id);
create index if not exists idx_user_follows_follower on public.user_follows(follower_id);
create index if not exists idx_user_follows_following on public.user_follows(following_id);

-- 6) Keep updated_at fresh
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists trg_posts_updated_at on public.posts;
create trigger trg_posts_updated_at
before update on public.posts
for each row execute function public.set_updated_at();

-- 7) Optional: auto create profile row on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, username, email, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    new.email,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- 8) RLS
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.saved_posts enable row level security;
alter table public.user_follows enable row level security;

-- Profiles
create policy "profiles_read_all" on public.profiles
for select using (true);

create policy "profiles_insert_own" on public.profiles
for insert with check (auth.uid() = id);

create policy "profiles_update_own" on public.profiles
for update using (auth.uid() = id);

-- Posts
create policy "posts_read_all" on public.posts
for select using (true);

create policy "posts_insert_own" on public.posts
for insert with check (auth.uid() = user_id);

create policy "posts_update_own" on public.posts
for update using (auth.uid() = user_id);

create policy "posts_delete_own" on public.posts
for delete using (auth.uid() = user_id);

-- Likes
create policy "post_likes_read_all" on public.post_likes
for select using (true);

create policy "post_likes_write_own" on public.post_likes
for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Saved
create policy "saved_posts_read_own" on public.saved_posts
for select using (auth.uid() = user_id);

create policy "saved_posts_write_own" on public.saved_posts
for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Follows
create policy "user_follows_read_all" on public.user_follows
for select using (true);

create policy "user_follows_write_own" on public.user_follows
for all using (auth.uid() = follower_id) with check (auth.uid() = follower_id);

-- 9) Storage bucket + policies
insert into storage.buckets (id, name, public)
values ('posts', 'posts', true)
on conflict (id) do update set public = true;

create policy "storage_posts_read_all" on storage.objects
for select using (bucket_id = 'posts');

create policy "storage_posts_insert_own_folder" on storage.objects
for insert with check (
  bucket_id = 'posts'
  and auth.uid()::text = split_part(name, '/', 1)
);

create policy "storage_posts_update_own_folder" on storage.objects
for update using (
  bucket_id = 'posts'
  and auth.uid()::text = split_part(name, '/', 1)
);

create policy "storage_posts_delete_own_folder" on storage.objects
for delete using (
  bucket_id = 'posts'
  and auth.uid()::text = split_part(name, '/', 1)
);
