import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const parametros = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const parametrosLegados = { N: 16384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 };
const formato = /^(scrypt:)?([a-f0-9]{32}):([a-f0-9]{128})$/;
const salPadrao = randomBytes(16).toString('hex');
const chavePadrao = randomBytes(64);

function derivar(senha: string, sal: string, legada: boolean) {
  return new Promise<Buffer>((resolve, rejeitar) => {
    scrypt(senha.normalize('NFKC'), sal, 64, legada ? parametrosLegados : parametros, (erro, chave) => {
      if (erro) rejeitar(erro);
      else resolve(chave);
    });
  });
}

export async function hashSenha(senha: string) {
  const sal = randomBytes(16).toString('hex');
  const chave = await derivar(senha, sal, false);
  return `scrypt:${sal}:${chave.toString('hex')}`;
}

export async function conferirSenha(senha: string, hash?: string) {
  const partes = hash?.match(formato);
  const legada = !!partes && !partes[1];
  const chave = await derivar(senha, partes?.[2] ?? salPadrao, legada);
  const esperada = partes ? Buffer.from(partes[3], 'hex') : chavePadrao;
  return { valida: timingSafeEqual(chave, esperada) && !!partes, legada };
}
