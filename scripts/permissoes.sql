-- Executar como proprietário após as migrações. Associar o login exclusivo do serviço ao grupo.
begin;
do $$
begin
  if not exists (select 1 from pg_roles where rolname='metrivo_admin_runtime') then
    create role metrivo_admin_runtime nologin;
  end if;
end $$;
grant usage on schema admin,prep to metrivo_admin_runtime;
grant select,insert,update,delete on admin.sessao,admin.convite,admin.limite to metrivo_admin_runtime;
grant select,insert,update on admin.conta to metrivo_admin_runtime;
grant select,insert,update,delete on admin.troca_totp to metrivo_admin_runtime;
grant select,insert,update on admin.autenticador to metrivo_admin_runtime;
grant select,insert on admin.evento to metrivo_admin_runtime;
grant select,update(nome,email,estado,drop_habilitado,excluido_em) on admin.fornecedor to metrivo_admin_runtime;
grant execute on function admin.criar(uuid,text,text,boolean),admin.senha(uuid,text),admin.revogar(uuid)
  to metrivo_admin_runtime;
grant select(id,ativo),insert(id),update(ativo) on prep.fornecedor to metrivo_admin_runtime;
grant insert(fornecedor,nome,precos) on prep.modelo to metrivo_admin_runtime;
commit;
