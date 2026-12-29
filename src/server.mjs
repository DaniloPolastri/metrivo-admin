import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { Pool } from 'pg'
import { TOTP } from 'otpauth'
import { conferirSenha } from './senhas.mts'
import { Erro, exigir, hash, registrar, token, um } from './db.mjs'
import { ativar, alterar, painel } from './fornecedores.mjs'

const arquivos = new Map([
  ['/', ['index.html', 'text/html']],
  ['/ativar', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/m.svg', ['m.svg', 'image/svg+xml']],
  ['/rota-hub.svg', ['rota-hub.svg', 'image/svg+xml']],
  ['/geist.woff2', ['geist.woff2', 'font/woff2']],
])

function origem(valor) {
  const u = new URL(valor)
  exigir(
    u.origin === valor &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))),
    'Origem inválida.',
  )
  return valor
}

async function ler(req) {
  exigir(req.headers['content-type'] === 'application/json', 'Formato inválido.', 415)
  const partes = []
  let n = 0
  for await (const b of req) {
    exigir((n += b.length) <= 4096, 'Formulário muito grande.', 413)
    partes.push(b)
  }
  let d
  try {
    d = JSON.parse(Buffer.concat(partes).toString())
  } catch {}
  exigir(d && typeof d === 'object' && !Array.isArray(d))
  return d
}

async function limitar(db, chave) {
  const r = await um(
    db,
    `insert into admin.limite as l values($1,1,now()+interval '10 minutes')
    on conflict(chave) do update set tentativas=case when l.vence<=now() then 1 else least(l.tentativas+1,11) end,
    vence=case when l.vence<=now() then excluded.vence else l.vence end returning tentativas`,
    [chave],
  )
  exigir(r.tentativas <= 10, 'Muitas tentativas. Tente novamente em 10 minutos.', 429)
}

export function servidor(db, config) {
  const url = origem(config.ADMIN_URL)
  const hub = origem(config.HUB_URL)
  const email = config.ADMIN_EMAIL?.trim().toLowerCase()
  const senha = config.ADMIN_PASSWORD_HASH
  const segredo = config.ADMIN_TOTP_SECRET
  exigir(
    email?.includes('@') &&
      /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(senha) &&
      /^[A-Z2-7]{32,}$/.test(segredo),
    'Configure as credenciais do administrador.',
  )
  const totp = new TOTP({ secret: segredo })
  const identidade = hash([email, senha, segredo].join('|'))
  const seguro = url.startsWith('https:')
  const nome = (seguro ? '__Host-' : '') + 'metrivo-admin'
  const cookie = (valor) =>
    nome +
    '=' +
    valor +
    '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    (valor ? 1800 : 0) +
    (seguro ? '; Secure' : '')

  async function entrar(d, res) {
    const erro = 'Confira o e-mail, a senha e o código.'
    exigir(
      typeof d.email === 'string' &&
        d.email.trim().toLowerCase() === email &&
        typeof d.senha === 'string' &&
        d.senha.length <= 128 &&
        typeof d.codigo === 'string' &&
        /^\d{6}$/.test(d.codigo),
      erro,
      401,
    )
    await limitar(db, identidade)
    const momento = Date.now()
    const delta = totp.validate({ token: d.codigo, window: 1, timestamp: momento })
    const valida = (await conferirSenha(d.senha, senha)).valida
    const aceito =
      valida &&
      delta !== null &&
      (await um(
        db,
        `
      insert into admin.autenticador as a values($1,$2) on conflict(identidade)
      do update set contador=excluded.contador where a.contador<excluded.contador returning contador`,
        [identidade, totp.counter({ timestamp: momento }) + delta],
      ))
    if (!aceito) {
      await registrar(db, 'Sistema', 'Falha de autenticação')
      throw new Erro(erro, 401)
    }
    const valor = token()
    await db.query('delete from admin.limite where chave=$1', [identidade])
    await db.query('delete from admin.sessao where vence<=now() or identidade<>$1', [identidade])
    await registrar(db, email, 'Entrada no Admin')
    await db.query("insert into admin.sessao values($1,$2,now()+interval '30 minutes')", [
      hash(valor),
      identidade,
    ])
    res.setHeader('Set-Cookie', cookie(valor))
  }

  async function atender(req, res, json) {
    const path = req.url
    if (req.method === 'GET' && path === '/health') {
      await db.query('select 1 from admin.sessao limit 0')
      return json({})
    }
    if (req.method === 'GET' && arquivos.has(path)) {
      const [file, tipo] = arquivos.get(path)
      const bytes = await readFile(new URL('../public/' + file, import.meta.url))
      res.setHeader('Content-Type', tipo + '; charset=utf-8')
      return res.end(bytes)
    }
    const post = req.method === 'POST'
    if (post) exigir(req.headers.origin === url, 'Origem inválida.', 403)
    else exigir(req.method === 'GET' && path === '/api/painel', 'Rota inválida.', 404)
    const d = post ? await ler(req) : null
    if (path === '/api/entrar') {
      await entrar(d, res)
      return json({})
    }
    if (path === '/api/ativar') {
      await ativar(db, d)
      return json({ hub })
    }
    const valor = (req.headers.cookie || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(nome + '='))
      ?.slice(nome.length + 1)
    const sessao = exigir(
      valor &&
        (await um(
          db,
          'select extract(epoch from vence-now())::int as segundos from admin.sessao where hash=$1 and identidade=$2 and vence>now()',
          [hash(valor), identidade],
        )),
      'Entre novamente.',
      401,
    )
    if (path === '/api/sair') {
      res.setHeader('Set-Cookie', cookie(''))
      await db.query('delete from admin.sessao where hash=$1', [hash(valor)])
      return json({})
    }
    if (path === '/api/painel' && !post)
      return json({ ...(await painel(db, email)), segundos: sessao.segundos })
    if (path === '/api/fornecedores') {
      const { codigo } = await alterar(db, email, d)
      return json(codigo ? { link: url + '/ativar#' + codigo } : {})
    }
    throw new Erro('Rota inválida.', 404)
  }

  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
    )
    if (seguro) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    const json = (obj, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(obj))
    }
    atender(req, res, json).catch((e) => {
      if (e instanceof Erro) return json({ erro: e.message }, e.status)
      if (e.code === '23505') return json({ erro: 'Cadastro já existente. Confira o e-mail.' }, 409)
      console.error('Falha no Admin', e.code ?? e.name)
      json({ erro: 'Serviço indisponível. Tente novamente.' }, 503)
    })
  })
}

if (import.meta.main) {
  const connectionString = exigir(process.env.DATABASE_URL, 'Configure DATABASE_URL.')
  const db = new Pool({ connectionString, max: 8, connectionTimeoutMillis: 5000, statement_timeout: 10000 })
  db.on('error', (e) => console.error('Postgres', e.code))
  servidor(db, process.env).listen(
    Number(process.env.PORT || 3060),
    process.env.ADMIN_URL.startsWith('https:') ? '0.0.0.0' : '127.0.0.1',
  )
}
