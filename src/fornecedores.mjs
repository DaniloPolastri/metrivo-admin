import { randomUUID } from 'node:crypto'
import { hashSenha } from './senhas.mts'
import { exigir, hash, registrar, token, transacao, um } from './db.mjs'

export async function painel(db, email) {
  const fornecedores = await db.query(`
    select p.id,p.nome,p.email,p.drop_habilitado as drop,coalesce(f.ativo,false) as prep,
      case when p.estado='suspenso' then 'Bloqueado'
        when c.vence<=now() then 'Convite vencido' when c.vence is not null then 'Pendente'
        else 'Ativo' end as status
    from admin.fornecedor p left join prep.fornecedor f on f.id=p.id
    left join admin.convite c on c.fornecedor=p.id
    where p.excluido_em is null order by lower(p.nome),p.id`)
  const historico = await db.query(`
    select e.em,e.acao,e.autor,p.nome,p.excluido_em is not null as excluido
    from admin.evento e left join admin.fornecedor p on e.fornecedor=p.id
    order by e.id desc limit 200`)
  return { email, fornecedores: fornecedores.rows, historico: historico.rows }
}

async function produtos(tx, id, prep) {
  if (!prep) {
    await tx.query('update prep.fornecedor set ativo=false where id=$1', [id])
    return
  }
  await tx.query(
    `insert into prep.fornecedor(id) values($1)
    on conflict(id) do update set ativo=true`,
    [id],
  )
  await tx.query(
    `insert into prep.modelo(fornecedor,nome,precos) values($1,'Padrão','{}')
    on conflict do nothing`,
    [id],
  )
}

async function convidar(tx, id) {
  const codigo = token()
  await tx.query("select admin.senha($1,'!')", [id])
  await tx.query(
    `insert into admin.convite(fornecedor,hash,vence)
    values($1,$2,now()+interval '24 hours')
    on conflict(fornecedor) do update set hash=excluded.hash,vence=excluded.vence`,
    [id, hash(codigo)],
  )
  return { codigo }
}

export async function alterar(db, autor, d) {
  return transacao(db, async (tx) => {
    const { acao, drop, prep } = d
    const criar = acao === 'criar'
    const id = criar ? randomUUID() : d.id
    exigir(typeof id === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
    const atual = criar
      ? null
      : exigir(
          await um(tx, 'select * from admin.fornecedor where id=$1 and excluido_em is null for update', [id]),
          'Fornecedor indisponível.',
          404,
        )
    let evento,
      convite = false
    if (criar || acao === 'editar') {
      exigir(typeof d.nome === 'string' && typeof d.email === 'string')
      const nome = d.nome.trim()
      const email = d.email.trim().toLowerCase()
      exigir(
        nome.length > 0 &&
          nome.length <= 120 &&
          email.length <= 254 &&
          /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email),
        'Confira o nome e o e-mail.',
      )
      exigir(
        typeof drop === 'boolean' && typeof prep === 'boolean' && (drop || prep),
        'Escolha pelo menos um produto.',
      )
      if (criar) {
        await tx.query('select admin.criar($1,$2,$3,$4)', [id, nome, email, drop])
        convite = true
      } else {
        convite = atual.email !== email
        exigir(!convite || atual.estado === 'ativo', 'Desbloqueie a conta antes de trocar o e-mail.')
        await tx.query('update admin.fornecedor set nome=$2,email=$3,drop_habilitado=$4 where id=$1', [
          id,
          nome,
          email,
          drop,
        ])
      }
      await produtos(tx, id, prep)
      evento =
        (criar ? 'Cadastro' : convite ? 'Troca de e-mail e novo convite' : 'Edição') +
        ' · ' +
        [drop && 'Drop', prep && 'Prep'].filter(Boolean).join(' + ')
    } else if (acao === 'convite') {
      exigir(atual.estado === 'ativo', 'Desbloqueie a conta primeiro.')
      convite = true
      evento = 'Novo link de senha'
    } else if (acao === 'excluir') {
      exigir(d.confirmacao === atual.email, 'Digite o e-mail atual para confirmar.')
      await tx.query(
        `update admin.fornecedor set estado='suspenso',drop_habilitado=false,
        email=id::text || '@excluido.invalid',excluido_em=now() where id=$1`,
        [id],
      )
      await produtos(tx, id, false)
      await tx.query("select admin.senha($1,'!')", [id])
      await tx.query('delete from admin.convite where fornecedor=$1', [id])
      evento = 'Exclusão'
    } else {
      const bloquear = acao === 'bloquear'
      exigir(
        (bloquear && atual.estado === 'ativo') || (acao === 'desbloquear' && atual.estado === 'suspenso'),
        'Ação indisponível. Atualize a página.',
      )
      await tx.query('update admin.fornecedor set estado=$2 where id=$1', [
        id,
        bloquear ? 'suspenso' : 'ativo',
      ])
      if (bloquear) await tx.query('update admin.convite set vence=now() where fornecedor=$1', [id])
      else convite = !!(await um(tx, 'select 1 from admin.convite where fornecedor=$1', [id]))
      evento = bloquear ? 'Bloqueio' : 'Desbloqueio'
    }
    if (!criar) await tx.query('select admin.revogar($1)', [id])
    await registrar(tx, autor, evento, id)
    return convite ? convidar(tx, id) : {}
  })
}

export async function ativar(db, { codigo, senha }) {
  const aviso = 'Link inválido ou vencido. Solicite outro ao administrador.'
  exigir(typeof codigo === 'string' && /^[a-f0-9]{64}$/.test(codigo), aviso)
  exigir(
    typeof senha === 'string' && senha.length >= 12 && senha.length <= 128,
    'Use de 12 a 128 caracteres.',
  )
  const chave = hash(codigo)
  const { fornecedor } = exigir(
    await um(db, 'select fornecedor from admin.convite where hash=$1 and vence>now()', [chave]),
    aviso,
  )
  const credencial = await hashSenha(senha)
  await transacao(db, async (tx) => {
    exigir(
      await um(
        tx,
        `select id from admin.fornecedor where id=$1 and estado='ativo'
      and excluido_em is null for update`,
        [fornecedor],
      ),
      aviso,
    )
    exigir(
      await um(
        tx,
        `delete from admin.convite where hash=$1 and fornecedor=$2
      and vence>clock_timestamp() returning fornecedor`,
        [chave, fornecedor],
      ),
      aviso,
    )
    await tx.query('select admin.senha($1,$2)', [fornecedor, credencial])
    await tx.query('select admin.revogar($1)', [fornecedor])
    await registrar(tx, 'Fornecedor', 'Senha definida', fornecedor)
  })
}
