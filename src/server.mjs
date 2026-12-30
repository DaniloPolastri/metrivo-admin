import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { Pool } from 'pg'
import { Erro, exigir } from './db.mjs'
import { inicializarConta, seguranca } from './seguranca.mjs'
import { ativar, alterar, painel } from './fornecedores.mjs'

const arquivos = new Map([
  ['/', ['index.html', 'text/html']],
  ['/ativar', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/tema.js', ['tema.js', 'text/javascript']],
  ['/tema.css', ['tema.css', 'text/css']],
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

export function servidor(db, config) {
  const url = origem(config.ADMIN_URL)
  const hub = origem(config.HUB_URL)
  const acesso = seguranca(db, config)
  const seguro = url.startsWith('https:')
  const nome = (seguro ? '__Host-' : '') + 'metrivo-admin'
  const cookie = (valor) =>
    nome +
    '=' +
    valor +
    '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    (valor ? 1800 : 0) +
    (seguro ? '; Secure' : '')

  async function atender(req, res, json) {
    const path = req.url
    if (req.method === 'GET' && path === '/health') {
      exigir(
        (await db.query('select 1 from admin.conta where unica')).rowCount,
        'Conta administrativa indisponível.',
        503,
      )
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
    else
      exigir(req.method === 'GET' && ['/api/painel', '/api/seguranca'].includes(path), 'Rota inválida.', 404)
    const d = post ? await ler(req) : null
    if (path === '/api/entrar') {
      res.setHeader('Set-Cookie', cookie(await acesso.entrar(d)))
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
    const sessao = exigir(await acesso.sessao(valor), 'Entre novamente.', 401)
    if (path === '/api/sair') {
      res.setHeader('Set-Cookie', cookie(''))
      await db.query('delete from admin.sessao where hash=$1', [sessao.hash])
      return json({})
    }
    if (path === '/api/painel' && !post)
      return json({ ...(await painel(db, sessao.email)), segundos: sessao.segundos })
    if (path === '/api/seguranca') {
      if (!post) return json({ eventos: await acesso.historico() })
      const resultado = await acesso.atualizar(valor, d)
      if (resultado.encerrada) res.setHeader('Set-Cookie', cookie(''))
      return json(resultado)
    }
    if (path === '/api/fornecedores') {
      const { codigo } = await alterar(db, sessao.email, d)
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
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; img-src 'self' data:",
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
  await inicializarConta(db, process.env)
  servidor(db, process.env).listen(
    Number(process.env.PORT || 3060),
    process.env.ADMIN_URL.startsWith('https:') ? '0.0.0.0' : '127.0.0.1',
  )
}
