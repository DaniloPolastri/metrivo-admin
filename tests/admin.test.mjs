import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { TOTP, Secret } from 'otpauth'
import { Client } from 'pg'
import { servidor } from '../src/server.mjs'
import { hashSenha, conferirSenha } from '../src/senhas.mts'

test('Admin, fornecedores e isolamento de perfis', async (t) => {
  const url = process.env.TEST_DATABASE_URL
  assert.ok(
    url && url !== process.env.DATABASE_URL && /test/.test(new URL(url).pathname),
    'Use TEST_DATABASE_URL com uma base de teste migrada.',
  )
  const db = new Client({ connectionString: url })
  await db.connect()
  await db.query('begin')
  // Cada operação da API usa um savepoint dentro da transação de teste.
  const pool = {
    query: db.query.bind(db),
    connect: async () => ({
      query: (q, p) =>
        db.query(
          { begin: 'savepoint chamada', rollback: 'rollback to chamada', commit: 'release chamada' }[q] || q,
          p,
        ),
      release: () => {},
    }),
  }
  const senha = randomUUID(),
    email = 'admin@example.test'
  const totp = new TOTP({ secret: new Secret({ size: 20 }) })
  const origin = 'https://admin.example.test'
  const server = servidor(pool, {
    ADMIN_URL: origin,
    HUB_URL: 'https://hub.example.test',
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD_HASH: await hashSenha(senha),
    ADMIN_TOTP_SECRET: totp.secret.base32,
  })
  t.after(async () => {
    server.close()
    await db.query('rollback')
    await db.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  let cookie = ''
  const api = async (path, d, status = 200, site = origin) => {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      headers: { cookie, origin: site, 'content-type': 'application/json' },
      method: d ? 'POST' : 'GET',
      body: d ? JSON.stringify(d) : undefined,
    })
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
    const body = await res.json()
    assert.equal(res.status, status, path + ': ' + (body.erro || res.status))
    return body
  }
  const mudar = (d, status) => api('fornecedores', d, status)
  const lista = async () => (await api('painel')).fornecedores
  await api('painel', null, 401)
  await mudar({ acao: 'criar' }, 401)
  const login = { email, senha, codigo: totp.generate() }
  await api('entrar', { ...login, senha: 'outra' }, 401)
  await api('entrar', login)
  assert.match(cookie, /^__Host-metrivo-admin=/)
  await api('entrar', login, 401)
  await api('fornecedores', {}, 403, 'https://outro.example.test')
  const dados = {
    acao: 'criar',
    nome: 'Loja teste',
    email: randomUUID() + '@example.test',
    prep: true,
    drop: false,
  }
  await mudar({ ...dados, prep: false }, 400)
  const { link } = await mudar(dados)
  await mudar(dados, 409)
  const f = (await lista()).find((x) => x.email === dados.email)
  assert.equal(f.status, 'Pendente')
  assert.ok(f.prep && !f.drop)
  const {
    rows: [v],
  } = await db.query(
    `insert into "drop".perfil(nome,email,papel,estado,fornecedor_id)
    values('Vendedor',$1,'vendedor','pendente',$2) returning id`,
    [randomUUID() + '@example.test', f.id],
  )
  assert.ok(!(await lista()).some((x) => x.id === v.id))
  for (const acao of ['editar', 'excluir', 'bloquear', 'desbloquear', 'convite'])
    await mudar({ id: v.id, acao }, 404)
  const ativacao = { codigo: link.split('#')[1], senha: randomUUID() }
  await api('ativar', ativacao)
  await api('ativar', ativacao, 400)
  const {
    rows: [cred],
  } = await db.query(
    `select c.* from "drop".credencial_acesso c
    join "drop".perfil p on p.usuario_id=c.id where p.id=$1`,
    [f.id],
  )
  assert.ok((await conferirSenha(ativacao.senha, cred.senha_hash)).valida)
  const id = f.id
  await mudar({ ...dados, acao: 'editar', id, drop: true })
  const sessao = randomUUID()
  await db.query(`insert into "drop".sessao_acesso values($1,$2,now()+interval '1 hour')`, [sessao, cred.id])
  await db.query(`insert into prep.sessao(hash,hub,expira) values('teste',$1,now()+interval '1 hour')`, [
    sessao,
  ])
  await mudar({ acao: 'bloquear', id })
  assert.equal((await db.query('select 1 from prep.sessao where hub=$1', [sessao])).rowCount, 0)
  assert.equal((await lista()).find((x) => x.id === id).status, 'Bloqueado')
  await mudar({ acao: 'convite', id }, 400)
  await mudar({ acao: 'desbloquear', id })
  const antigo = await mudar({ acao: 'convite', id })
  await mudar({ acao: 'convite', id })
  await api('ativar', { ...ativacao, codigo: antigo.link.split('#')[1] }, 400)
  await mudar({ acao: 'excluir', id }, 400)
  await mudar({ acao: 'excluir', id, confirmacao: dados.email })
  assert.ok(!(await lista()).some((x) => x.id === id))
  await mudar({ acao: 'desbloquear', id }, 404)
  assert.equal(
    (await db.query('select estado from "drop".perfil where id=$1', [v.id])).rows[0].estado,
    'pendente',
  )
  await mudar({ ...dados, drop: true, prep: false })
  await api('sair', {})
  await api('painel', null, 401)
})
