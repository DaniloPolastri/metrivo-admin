import { createHash, randomBytes } from 'node:crypto'

export const hash = (valor) => createHash('sha256').update(valor).digest('hex')
export const token = () => randomBytes(32).toString('hex')
export const um = async (db, sql, args) => (await db.query(sql, args)).rows[0]
export class Erro extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function exigir(valor, mensagem = 'Confira os dados informados.', status) {
  if (!valor) throw new Erro(mensagem, status)
  return valor
}
export async function transacao(db, executar) {
  const tx = await db.connect()
  try {
    await tx.query('begin')
    const resultado = await executar(tx)
    await tx.query('commit')
    return resultado
  } catch (e) {
    await tx.query('rollback')
    throw e
  } finally {
    tx.release()
  }
}
export function registrar(db, autor, acao, fornecedor = null) {
  return db.query('insert into admin.evento(autor,acao,fornecedor) values($1,$2,$3)', [
    autor,
    acao,
    fornecedor,
  ])
}
