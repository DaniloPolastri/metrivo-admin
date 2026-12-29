import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { Secret, TOTP } from 'otpauth'
import QRCode from 'qrcode'
import { Erro, exigir, hash, registrar, token, transacao, um } from './db.mjs'
import { conferirSenha, hashSenha } from './senhas.mts'

const formatoEmail = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/
const erroLogin = 'Confira o e-mail, a senha e o código. Use um código que ainda não foi usado.'
const erroConfirmacao = 'Confira a senha atual e use o próximo código do autenticador.'

function cifra(config) {
  exigir(/^[a-f0-9]{64}$/i.test(config.ADMIN_ENCRYPTION_KEY ?? ''), 'Configure ADMIN_ENCRYPTION_KEY.')
  const chave = Buffer.from(config.ADMIN_ENCRYPTION_KEY, 'hex')
  return {
    proteger(segredo) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', chave, iv)
      const dados = Buffer.concat([cipher.update(segredo, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), dados]).toString('base64url')
    },
    ler(valor) {
      const dados = Buffer.from(valor, 'base64url')
      const decipher = createDecipheriv('aes-256-gcm', chave, dados.subarray(0, 12))
      decipher.setAuthTag(dados.subarray(12, 28))
      return Buffer.concat([decipher.update(dados.subarray(28)), decipher.final()]).toString('utf8')
    },
  }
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

function contador(segredo, codigo) {
  if (typeof codigo !== 'string' || !/^\d{6}$/.test(codigo)) return null
  const totp = new TOTP({ secret: segredo })
  const timestamp = Date.now()
  const delta = totp.validate({ token: codigo, window: 1, timestamp })
  return delta === null ? null : totp.counter({ timestamp }) + delta
}

async function consumir(tx, fator, codigo, mensagem, status) {
  exigir(codigo !== null, mensagem, status)
  const usado = await um(
    tx,
    `insert into admin.autenticador as a values($1,$2) on conflict(identidade)
    do update set contador=excluded.contador where a.contador<excluded.contador returning contador`,
    [fator, codigo],
  )
  exigir(usado, mensagem, status)
}

export async function inicializarConta(db, config) {
  const { proteger, ler } = cifra(config)
  let conta = await um(db, 'select totp_cifrado from admin.conta where unica')
  if (!conta) {
    const email = config.ADMIN_EMAIL?.trim().toLowerCase()
    const senha = config.ADMIN_PASSWORD_HASH ?? ''
    const segredo = config.ADMIN_TOTP_SECRET ?? ''
    exigir(
      email &&
        email.length <= 254 &&
        formatoEmail.test(email) &&
        /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(senha) &&
        /^[A-Z2-7]{32,}$/.test(segredo),
      'Configure as credenciais para iniciar a primeira conta administrativa.',
    )
    const identidade = hash([email, senha, segredo].join('|'))
    await db.query(
      `insert into admin.conta(email,senha_hash,totp_cifrado,identidade,fator)
      values($1,$2,$3,$4,$4) on conflict (unica) do nothing`,
      [email, senha, proteger(segredo), identidade],
    )
    conta = await um(db, 'select totp_cifrado from admin.conta where unica')
  }
  ler(conta.totp_cifrado)
}

export function seguranca(db, config) {
  const { proteger, ler } = cifra(config)
  const validarSenha = async (senha, conta) =>
    typeof senha === 'string' &&
    senha.length >= 12 &&
    senha.length <= 128 &&
    (await conferirSenha(senha, conta.senha_hash)).valida
  const limiteLogin = 'admin:login'
  const limiteAlteracao = 'admin:seguranca'

  async function sessao(valor, tx = db) {
    if (!valor || !/^[a-f0-9]{64}$/.test(valor)) return null
    return um(
      tx,
      `select c.email,c.identidade,s.hash,extract(epoch from s.vence-now())::int as segundos
      from admin.sessao s join admin.conta c on c.identidade=s.identidade
      where s.hash=$1 and s.vence>now()`,
      [hash(valor)],
    )
  }

  async function entrar(d) {
    const conta = await um(db, 'select * from admin.conta where unica')
    exigir(typeof d.email === 'string' && d.email.trim().toLowerCase() === conta.email, erroLogin, 401)
    await limitar(db, limiteLogin)
    try {
      const codigo = contador(ler(conta.totp_cifrado), d.codigo)
      exigir((await validarSenha(d.senha, conta)) && codigo !== null, erroLogin, 401)
      return await transacao(db, async (tx) => {
        const atual = await um(tx, 'select identidade from admin.conta where unica for update')
        exigir(atual.identidade === conta.identidade, erroLogin, 401)
        await consumir(tx, conta.fator, codigo, erroLogin, 401)
        await tx.query('delete from admin.limite where chave=$1', [limiteLogin])
        await tx.query('delete from admin.sessao where vence<=now() or identidade<>$1', [conta.identidade])
        const valor = token()
        await registrar(tx, conta.email, 'Entrada no Admin')
        await tx.query("insert into admin.sessao values($1,$2,now()+interval '30 minutes')", [
          hash(valor),
          conta.identidade,
        ])
        return valor
      })
    } catch (e) {
      if (e instanceof Erro && e.status === 401) await registrar(db, 'Sistema', 'Falha de autenticação')
      throw e
    }
  }

  async function atualizar(valor, d) {
    const { acao } = d
    exigir(['senha', 'email', 'iniciar-totp', 'confirmar-totp', 'revogar'].includes(acao))
    if (acao === 'senha')
      exigir(
        typeof d.novaSenha === 'string' && d.novaSenha.length >= 16 && d.novaSenha.length <= 128,
        'Use de 16 a 128 caracteres.',
      )
    if (acao === 'email')
      exigir(
        typeof d.email === 'string' && d.email.trim().length <= 254 && formatoEmail.test(d.email.trim()),
        'Confira o novo e-mail.',
      )
    await limitar(db, limiteAlteracao)
    const conta = await um(db, 'select * from admin.conta where unica')
    const confirmacao = acao === 'confirmar-totp'
    let codigo = null,
      novaSenha = null,
      preparacao = null
    if (!confirmacao) {
      codigo = contador(ler(conta.totp_cifrado), d.codigo)
      exigir((await validarSenha(d.senha, conta)) && codigo !== null, erroConfirmacao)
      if (acao === 'senha') {
        exigir(
          d.novaSenha.normalize('NFKC') !== d.senha.normalize('NFKC'),
          'Escolha uma senha diferente da atual.',
        )
        novaSenha = await hashSenha(d.novaSenha)
      }
      if (acao === 'email')
        exigir(d.email.trim().toLowerCase() !== conta.email, 'Informe um e-mail diferente do atual.')
      if (acao === 'iniciar-totp') {
        const segredo = new Secret({ size: 20 })
        const uri = new TOTP({ issuer: 'Metrivo Admin', label: conta.email, secret: segredo }).toString()
        preparacao = { segredo: segredo.base32, qr: await QRCode.toDataURL(uri, { width: 224, margin: 2 }) }
      }
    }
    return transacao(db, async (tx) => {
      const atual = await um(tx, 'select * from admin.conta where unica for update')
      const acesso = await sessao(valor, tx)
      exigir(acesso && conta.identidade === atual.identidade, 'Entre novamente.', 401)
      if (!confirmacao) await consumir(tx, atual.fator, codigo, erroConfirmacao, 400)
      if (preparacao) {
        const desafio = token()
        await tx.query(
          `insert into admin.troca_totp values($1,$2,$3,now()+interval '5 minutes')
          on conflict(sessao) do update set desafio=excluded.desafio,totp_cifrado=excluded.totp_cifrado,vence=excluded.vence`,
          [acesso.hash, hash(desafio), proteger(preparacao.segredo)],
        )
        await tx.query('delete from admin.limite where chave=$1', [limiteAlteracao])
        return { ...preparacao, desafio }
      }

      let fator = atual.fator
      let totp = atual.totp_cifrado
      if (confirmacao) {
        exigir(typeof d.desafio === 'string' && /^[a-f0-9]{64}$/.test(d.desafio))
        const troca = await um(
          tx,
          `select totp_cifrado from admin.troca_totp
          where sessao=$1 and desafio=$2 and vence>clock_timestamp()`,
          [acesso.hash, hash(d.desafio)],
        )
        exigir(troca, 'A configuração expirou. Inicie novamente.')
        totp = troca.totp_cifrado
        fator = token()
        await consumir(
          tx,
          fator,
          contador(ler(totp), d.codigo),
          'Confira o código do novo autenticador.',
          400,
        )
      }
      const email = acao === 'email' ? d.email.trim().toLowerCase() : atual.email
      const evento = {
        senha: 'Senha administrativa alterada',
        email: 'E-mail administrativo alterado',
        'confirmar-totp': 'Autenticador substituído',
        revogar: 'Todas as sessões encerradas',
      }[acao]
      await tx.query(
        'update admin.conta set email=$1,senha_hash=$2,totp_cifrado=$3,identidade=$4,fator=$5 where unica',
        [email, novaSenha ?? atual.senha_hash, totp, token(), fator],
      )
      await registrar(tx, atual.email, evento)
      await tx.query('delete from admin.sessao')
      await tx.query('delete from admin.limite where chave=$1', [limiteAlteracao])
      return { encerrada: true, email }
    })
  }

  async function historico() {
    const resultado = await db.query(`select autor,acao,em from admin.evento
      where fornecedor is null order by id desc limit 50`)
    return resultado.rows
  }

  return { sessao, entrar, atualizar, historico }
}
