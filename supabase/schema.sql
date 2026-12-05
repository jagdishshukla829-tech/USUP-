-- USUP AI Standalone PostgreSQL / Supabase Schema
-- Run this SQL in your Supabase SQL Editor when deploying standalone with PostgreSQL.

create table if not exists public.users (
  id text primary key,
  email text not null unique,
  name text not null,
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'admin', 'guest')),
  provider text not null default 'local',
  suspended boolean not null default false,
  preferences jsonb not null default '{"theme":"light","accent":"cobalt","responseStyle":"balanced","language":"auto"}'::jsonb,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  title text not null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversations_user_updated
  on public.conversations(user_id, updated_at desc);

create table if not exists public.messages (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  attachments jsonb,
  sources jsonb,
  search_queries jsonb,
  used_web_search boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created
  on public.messages(conversation_id, created_at asc);

create table if not exists public.studio_images (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  mode text not null check (mode in ('generate', 'edit')),
  prompt text not null,
  style text not null,
  aspect_ratio text not null default '1:1',
  model text not null,
  image_data_url text not null,
  source_image_data_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.usage_logs (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);
