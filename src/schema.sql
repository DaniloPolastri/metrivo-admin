select drop_habilitado, excluido_em from "drop".perfil limit 0;
select ativo from prep.fornecedor limit 0;
create schema if not exists admin;
revoke all on schema admin from public;

create table if not exists admin.sessao (
  hash text primary key,
  identidade text not null,
  vence timestamptz not null
);
-- Uma única conta administrativa, sem vínculo com os perfis do fornecedor.
create table if not exists admin.conta (
  unica boolean primary key default true check (unica),
  email text not null,
  senha_hash text not null,
  totp_cifrado text not null,
  identidade text not null,
  fator text not null
);
create table if not exists admin.troca_totp (
  sessao text primary key references admin.sessao(hash) on delete cascade,
  desafio text not null,
  totp_cifrado text not null,
  vence timestamptz not null
);
create table if not exists admin.limite (
  chave text primary key,
  tentativas integer not null,
  vence timestamptz not null
);
create table if not exists admin.autenticador (
  identidade text primary key,
  contador bigint not null
);
create table if not exists admin.convite (
  fornecedor uuid primary key references "drop".perfil,
  hash text unique not null,
  vence timestamptz not null
);
create table if not exists admin.evento (
  id bigint generated always as identity primary key,
  fornecedor uuid references "drop".perfil,
  autor text not null,
  acao text not null,
  em timestamptz not null default clock_timestamp()
);
create index if not exists evento_acesso on admin.evento(id desc) where fornecedor is null;
create index if not exists evento_fornecedor on admin.evento(fornecedor,id desc);

-- A aplicação não recebe perfis de vendedores, nem os hashes das senhas.
create or replace view admin.fornecedor with (security_barrier=true) as
select id, nome, email, estado, usuario_id, papel, fornecedor_adicional, drop_habilitado, excluido_em
from "drop".perfil where papel='fornecedor' with local check option;

create or replace function admin.criar(f uuid, nome_novo text, email_novo text, habilitado boolean)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare usuario text := gen_random_uuid()::text;
begin
  insert into "drop".credencial_acesso(id,senha_hash) values(usuario,'!');
  insert into "drop".perfil(id,nome,email,papel,estado,usuario_id,fornecedor_adicional,drop_habilitado)
    values(f,nome_novo,email_novo,'fornecedor','ativo',usuario,true,habilitado);
end $$;
revoke all on function admin.criar(uuid,text,text,boolean) from public;

create or replace function admin.senha(f uuid, valor text) returns void
language plpgsql security definer set search_path = pg_catalog as $$
begin
  update "drop".credencial_acesso c set senha_hash=valor
    from "drop".perfil p where p.id=f and p.papel='fornecedor' and p.usuario_id=c.id;
  if not found then raise exception 'Fornecedor inexistente'; end if;
end $$;
revoke all on function admin.senha(uuid,text) from public;

create or replace function admin.revogar(f uuid) returns void
language sql security definer set search_path = pg_catalog as $$
  delete from "drop".sessao_acesso s using "drop".perfil p
    where p.id=f and p.papel='fornecedor' and p.usuario_id=s.usuario_id;
$$;
revoke all on function admin.revogar(uuid) from public;
