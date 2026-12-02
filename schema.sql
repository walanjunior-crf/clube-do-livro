-- Clube do livro: banco e regras da votação no Supabase.
-- Rode este arquivo inteiro no SQL Editor do seu projeto (uma vez).
-- As tabelas ficam fechadas (RLS sem políticas). A página só conversa com as
-- funções abaixo, e os votos só saem do banco quando todos tiverem votado.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.clube_config (
  id int primary key default 1 check (id = 1),
  admin_hash text not null,
  round int not null default 1,
  block_own boolean not null default false
);

create table if not exists public.clube_members (
  id text primary key,
  pos int not null,
  name text not null,
  book text not null default '',
  pin_hash text,
  fails int not null default 0,
  failed_at timestamptz
);

create table if not exists public.clube_votes (
  member_id text primary key references public.clube_members(id) on delete cascade,
  picks text[] not null,
  updated_at timestamptz not null default now()
);

alter table public.clube_config enable row level security;
alter table public.clube_members enable row level security;
alter table public.clube_votes enable row level security;
revoke all on public.clube_config, public.clube_members, public.clube_votes from anon, authenticated;

-- Estado público: quem participa, quem já votou e, só no fim, as cédulas
create or replace function public.clube_state()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  c public.clube_config;
  total int;
  nv int;
  done boolean;
begin
  select * into c from public.clube_config where id = 1;
  if not found then
    return jsonb_build_object('configured', false, 'round', 1, 'blockOwn', false, 'members', '[]'::jsonb,
      'voted', '[]'::jsonb, 'hasPin', '[]'::jsonb, 'done', false, 'ballots', null);
  end if;
  select count(*) into total from public.clube_members;
  select count(*) into nv from public.clube_votes;
  done := total > 0 and nv = total;
  return jsonb_build_object(
    'configured', true,
    'round', c.round,
    'blockOwn', c.block_own,
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'book', book) order by pos) from public.clube_members), '[]'::jsonb),
    'voted', coalesce((select jsonb_agg(member_id) from public.clube_votes), '[]'::jsonb),
    'hasPin', coalesce((select jsonb_agg(id) from public.clube_members where pin_hash is not null), '[]'::jsonb),
    'done', done,
    'ballots', case when done then (select jsonb_object_agg(member_id, to_jsonb(picks)) from public.clube_votes) end
  );
end $$;

-- Grava a lista de participantes (usada no cadastro e pelo organizador)
create or replace function public.clube_save_members(p_members jsonb)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  r record;
  nm text;
  bk text;
  mid text;
  ids text[] := '{}';
  n_people int;
  n_books int;
begin
  if jsonb_typeof(p_members) is distinct from 'array' then return 'Lista de participantes inválida'; end if;
  select count(*) filter (where btrim(coalesce(value->>'name', '')) <> ''),
         count(*) filter (where btrim(coalesce(value->>'name', '')) <> '' and btrim(coalesce(value->>'book', '')) <> '')
    into n_people, n_books
    from jsonb_array_elements(p_members);
  if n_people < 2 then return 'Cadastre pelo menos duas pessoas'; end if;
  if n_people > 30 then return 'No máximo 30 pessoas'; end if;
  if n_books < 3 then return 'Cadastre pelo menos três livros'; end if;

  for r in select value, ordinality from jsonb_array_elements(p_members) with ordinality loop
    nm := left(regexp_replace(btrim(coalesce(r.value->>'name', '')), '\s+', ' ', 'g'), 40);
    continue when nm = '';
    bk := left(regexp_replace(btrim(coalesce(r.value->>'book', '')), '\s+', ' ', 'g'), 120);
    mid := r.value->>'id';
    if mid is null or mid = any(ids) or not exists (select 1 from public.clube_members where id = mid) then
      mid := substr(md5(gen_random_uuid()::text), 1, 8);
    end if;
    ids := ids || mid;
    insert into public.clube_members (id, pos, name, book) values (mid, r.ordinality, nm, bk)
      on conflict (id) do update set pos = excluded.pos, name = excluded.name, book = excluded.book;
  end loop;
  delete from public.clube_members where not (id = any(ids));
  return null;
end $$;

-- Primeiro acesso: cadastra o clube e devolve o código do organizador (uma vez só)
create or replace function public.clube_setup(p_members jsonb, p_block_own boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  code text := substr(encode(gen_random_bytes(8), 'hex'), 1, 8);
  err text;
begin
  perform pg_advisory_xact_lock(hashtext('clube_setup'));
  if exists (select 1 from public.clube_config) then
    return jsonb_build_object('error', 'O clube já foi configurado');
  end if;
  err := public.clube_save_members(p_members);
  if err is not null then raise exception '%', err; end if;
  insert into public.clube_config (id, admin_hash, block_own) values (1, crypt(code, gen_salt('bf')), coalesce(p_block_own, false));
  return jsonb_build_object('ok', true, 'adminCode', code, 'state', public.clube_state());
exception when raise_exception then
  return jsonb_build_object('error', sqlerrm);
end $$;

-- Voto (ou troca de voto) de uma pessoa, protegido pelo PIN dela
create or replace function public.clube_vote(p_member text, p_pin text, p_picks text[])
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  c public.clube_config;
  m public.clube_members;
  total int;
  nv int;
begin
  select * into c from public.clube_config where id = 1;
  if not found then return jsonb_build_object('error', 'O clube ainda não foi configurado'); end if;
  select * into m from public.clube_members where id = p_member for update;
  if not found then return jsonb_build_object('error', 'Escolha seu nome'); end if;

  select count(*) into total from public.clube_members;
  select count(*) into nv from public.clube_votes;
  if nv = total then return jsonb_build_object('error', 'A votação já terminou'); end if;

  if coalesce(p_pin, '') !~ '^\d{4,8}$' then
    return jsonb_build_object('error', 'O PIN precisa ter de 4 a 8 números');
  end if;
  if m.fails >= 5 and m.failed_at > now() - interval '10 minutes' then
    return jsonb_build_object('error', 'Muitas tentativas erradas. Espere 10 minutos ou peça ao organizador para liberar seu PIN');
  end if;
  if m.pin_hash is not null and m.pin_hash <> crypt(p_pin, m.pin_hash) then
    update public.clube_members
       set fails = case when failed_at > now() - interval '10 minutes' then fails + 1 else 1 end,
           failed_at = now()
     where id = m.id;
    return jsonb_build_object('error', 'PIN incorreto');
  end if;

  if coalesce(array_length(p_picks, 1), 0) <> 3 then
    return jsonb_build_object('error', 'Escolha os três livros');
  end if;
  if (select count(distinct x) from unnest(p_picks) x) <> 3 then
    return jsonb_build_object('error', 'Cada livro só pode aparecer uma vez');
  end if;
  if (select count(*) from public.clube_members where id = any(p_picks) and book <> '') <> 3 then
    return jsonb_build_object('error', 'Escolha os três livros');
  end if;
  if c.block_own and m.id = any(p_picks) then
    return jsonb_build_object('error', 'Não vale votar no próprio livro');
  end if;

  update public.clube_members
     set pin_hash = coalesce(pin_hash, crypt(p_pin, gen_salt('bf'))), fails = 0, failed_at = null
   where id = m.id;
  insert into public.clube_votes (member_id, picks) values (m.id, p_picks)
    on conflict (member_id) do update set picks = excluded.picks, updated_at = now();
  return jsonb_build_object('ok', true, 'state', public.clube_state());
end $$;

-- Ações do organizador: check, reset, unlock, members
create or replace function public.clube_admin(
  p_code text, p_action text, p_member text default null, p_members jsonb default null, p_block_own boolean default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  c public.clube_config;
  err text;
begin
  select * into c from public.clube_config where id = 1;
  if not found or c.admin_hash <> crypt(lower(btrim(coalesce(p_code, ''))), c.admin_hash) then
    return jsonb_build_object('error', 'Código do organizador incorreto');
  end if;

  if p_action = 'check' then
    null;
  elsif p_action = 'reset' then
    delete from public.clube_votes;
    update public.clube_members set fails = 0, failed_at = null;
    update public.clube_config set round = round + 1 where id = 1;
  elsif p_action = 'unlock' then
    update public.clube_members set pin_hash = null, fails = 0, failed_at = null where id = p_member;
    if not found then return jsonb_build_object('error', 'Pessoa não encontrada'); end if;
  elsif p_action = 'members' then
    err := public.clube_save_members(p_members);
    if err is not null then return jsonb_build_object('error', err); end if;
    delete from public.clube_votes;
    update public.clube_members set fails = 0, failed_at = null;
    update public.clube_config set round = round + 1, block_own = coalesce(p_block_own, block_own) where id = 1;
  else
    return jsonb_build_object('error', 'Ação desconhecida');
  end if;
  return jsonb_build_object('ok', true, 'state', public.clube_state());
end $$;

revoke execute on function public.clube_state(), public.clube_save_members(jsonb),
  public.clube_setup(jsonb, boolean), public.clube_vote(text, text, text[]),
  public.clube_admin(text, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.clube_state(), public.clube_setup(jsonb, boolean),
  public.clube_vote(text, text, text[]), public.clube_admin(text, text, text, jsonb, boolean) to anon, authenticated;
