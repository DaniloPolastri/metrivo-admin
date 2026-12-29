import { Secret } from 'otpauth'
import { hashSenha } from '../src/senhas.mts'
import { randomBytes } from 'node:crypto'

if (!process.stdout.isTTY) throw Error('Use um terminal privado interativo.')
const senha = randomBytes(24).toString('base64url')
const secret = new Secret({ size: 20 })
console.log(
  'Guarde a senha no seu gerenciador e adicione a chave TOTP ao autenticador (SHA1, 6 dígitos, 30 s).',
)
console.log('Senha gerada', senha)
console.log('Configure estes segredos apenas na instalação inicial do Admin')
console.log('ADMIN_ENCRYPTION_KEY=' + randomBytes(32).toString('hex'))
console.log('ADMIN_PASSWORD_HASH=' + (await hashSenha(senha)))
console.log('ADMIN_TOTP_SECRET=' + secret.base32)
