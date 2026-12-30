const app = document.querySelector('#app')
const modal = document.querySelector('dialog')
const aviso = document.querySelector('#aviso')
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const caminhos = {
  empresas: 'M3 21h18M5 21V3h10v18M15 9h5v12M9 7h2M9 11h2M9 15h2',
  historico: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
  sair: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  data: 'M3 6h18v15H3zM7 3v5m10-5v5M3 11h18',
  mais: 'M12 5v14M5 12h14',
  fechar: 'M6 6l12 12M18 6 6 18',
  busca: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  seta: 'M9 6l6 6-6 6',
  copiar: 'M9 9h12v12H9zM15 6V3H3v12h3',
  senha: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
}
const icon = (nome) => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${caminhos[nome]}"/></svg>`
const marca = '<div class="marca"><img width="36" height="28" src="/m.svg" alt="">Metrivo</div>'
const erro = '<p class="erro" role="alert"></p>'
const campoEmail = (email = '') =>
  `<label>E-mail<input name="email" type="email" autocomplete="username" required maxlength="254" value="${esc(email)}" placeholder="nome@empresa.com.br"></label>`
const datas = (d, opts) => new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', ...opts })
let dados, timer, expira
let filtros = { busca: '', produto: '', status: '' }

async function api(rota, body) {
  const res = await fetch(
    '/api/' + rota,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
  const obj = await res.json()
  if (res.status === 401 && rota !== 'entrar') login()
  if (!res.ok) throw Error(obj.erro)
  return obj
}
function mensagem(msg) {
  aviso.textContent = msg
  clearTimeout(timer)
  timer = setTimeout(() => (aviso.textContent = ''), 3500)
}
function enviar(form, fn) {
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (form.ariaBusy === 'true') return
    form.ariaBusy = 'true'
    form.querySelector('.erro').textContent = ''
    try {
      await fn(Object.fromEntries(new FormData(form)))
    } catch (e) {
      form.querySelector('.erro').textContent = e.message
    } finally {
      form.ariaBusy = 'false'
    }
  }
}
function login(codigo, email = '', avisoLogin = '') {
  clearTimeout(expira)
  dados = null
  modal.close()
  modal.replaceChildren()
  app.className = 'entrada'
  app.innerHTML = `<main class="login"><metrivo-tema></metrivo-tema>${marca}
    <h1>${codigo ? 'Defina sua senha' : 'Metrivo Admin'}</h1>
    <p>${codigo ? 'Use de 12 a 128 caracteres para acessar o Hub.' : esc(avisoLogin || 'Acesso exclusivo da administração')}</p>
    <form>${codigo ? '' : campoEmail(email)}
      <label>${codigo ? 'Nova senha' : 'Senha'}<input name="senha" type="password" required minlength="12" maxlength="128" autocomplete="${codigo ? 'new' : 'current'}-password"></label>
      ${
        codigo
          ? '<label>Confirme a senha<input type="password" name="confirmar" autocomplete="new-password" required></label>'
          : '<label>Código do autenticador<input name="codigo" autocomplete="one-time-code" placeholder="6 dígitos" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>'
      }
      ${erro}<button class="primary">${codigo ? 'Salvar senha' : 'Entrar no Admin'}</button>
    </form></main>`
  enviar(app.querySelector('form'), async (d) => {
    if (codigo) {
      if (d.senha !== d.confirmar) throw Error('As senhas precisam ser iguais.')
      const { hub } = await api('ativar', { codigo, senha: d.senha })
      app.querySelector('main').innerHTML =
        '<metrivo-tema></metrivo-tema>' + marca +
        `<h1>Senha definida</h1><p>Entre com seu e-mail e a nova senha.</p><a class="primary" href="${esc(hub)}">Entrar no Hub</a>`
    } else {
      await api('entrar', d)
      await atualizar()
    }
  })
}

async function atualizar() {
  const resultado = await api('painel')
  dados = resultado
  clearTimeout(expira)
  expira = setTimeout(
    () => {
      login()
      mensagem('Sessão encerrada.')
    },
    Math.max(0, dados.segundos * 1000),
  )
  pagina()
}
const opcoes = (lista, atual) =>
  lista.map((s) => `<option ${s === atual ? 'selected' : ''}>${s}</option>`).join('')
function pagina() {
  if (!dados) return
  const historico = location.hash === '#historico'
  const configuracoes = location.hash === '#configuracoes'
  const ativo = (cond) => (cond ? 'aria-current="page"' : '')
  app.className = 'painel'
  app.innerHTML = `<aside>${marca}
    <nav><a href="#fornecedores" ${ativo(!historico && !configuracoes)}>${icon('empresas')}Fornecedores</a>
    <a href="#historico" ${ativo(historico)}>${icon('historico')}Histórico</a>
    <a href="#configuracoes" ${ativo(configuracoes)}>${icon('senha')}Configurações</a></nav>
    <div class="conta"><span class="avatar">${esc(dados.email[0].toUpperCase())}</span><div>Administrador<small>${esc(dados.email)}</small></div>
    <metrivo-tema></metrivo-tema>
    <button data-acao="sair" aria-label="Sair" title="Sair">${icon('sair')}</button></div>
    </aside><header>Metrivo Admin<span>${icon('data')}${datas(Date.now(), { dateStyle: 'long' })}</span><metrivo-tema></metrivo-tema></header>
    <main>${
      configuracoes
        ? segurancaHtml()
        : historico
          ? historicoHtml()
          : `<div class="linha"><h1>Fornecedores</h1>
      <button class="primary" data-acao="criar">${icon('mais')}Novo fornecedor</button></div>
      <div class="filtros"><label class="busca">${icon('busca')}<input aria-label="Buscar" name="busca" type="search" placeholder="Buscar por nome ou e-mail" value="${esc(filtros.busca)}"></label>
      <select aria-label="Produto" name="produto"><option value="">Todos os produtos</option>${opcoes(['Drop', 'Prep'], filtros.produto)}</select>
      <select aria-label="Status" name="status"><option value="">Todos os status</option>${opcoes(['Ativo', 'Pendente', 'Convite vencido', 'Bloqueado'], filtros.status)}</select></div>
      <div id="lista"></div>`
    }</main>`
  if (configuracoes) carregarAcessos(app.querySelector('#acessos'))
  else if (!historico) {
    app.querySelector('.filtros').oninput = ({ target: t }) => {
      filtros[t.name] = t.value
      lista()
    }
    lista()
  }
}

function segurancaHtml() {
  const opcoes = [
    ['senha', 'Senha', 'Altere a senha da sua conta administrativa.', 'Alterar senha'],
    ['email', 'E-mail de acesso', dados.email, 'Alterar e-mail'],
    ['iniciar-totp', 'Autenticador', 'Use um código de seis dígitos em cada login.', 'Trocar autenticador'],
    ['revogar', 'Sessões', 'Saia do Admin em todos os dispositivos.', 'Encerrar todas as sessões'],
  ]
  return `<h1>Configurações</h1>
    <section class="seguranca" aria-labelledby="seguranca-titulo">
      <h2 id="seguranca-titulo">Segurança</h2>
      <div class="tabela">${opcoes
        .map(
          ([acao, titulo, detalhe, rotulo]) => `
        <div class="seguranca-linha">
          <div><strong>${titulo}</strong><small>${esc(detalhe)}</small></div>
          <button type="button" data-seguranca="${acao}">${rotulo}${icon('seta')}</button>
        </div>`,
        )
        .join('')}</div>
    </section>
    <section class="seguranca" aria-labelledby="acessos-titulo">
      <h2 id="acessos-titulo">Histórico de acessos</h2>
      <p>Últimos 50 eventos de segurança em horário de Brasília.</p>
      <div class="tabela" id="acessos" aria-live="polite"><p>Carregando…</p></div>
    </section>`
}

async function carregarAcessos(destino) {
  try {
    const { eventos } = await api('seguranca')
    destino.innerHTML =
      eventos
        .map(
          ({ em, acao, autor }) => `
      <div class="evento"><span>${datas(em, { dateStyle: 'short', timeStyle: 'short' })}</span>
        <strong>${esc(acao)}</strong><span>${esc(autor)}</span></div>`,
        )
        .join('') || '<p>Nenhum evento registrado.</p>'
  } catch (e) {
    destino.textContent = e.message
  }
}

const campoCodigo = (rotulo) =>
  `<label>${rotulo}<input name="codigo" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>`

function concluirSeguranca(email, acao) {
  const mensagens = {
    senha: 'Senha alterada. Entre com a nova senha.',
    email: 'E-mail alterado. Entre com o novo e-mail.',
    'confirmar-totp': 'Autenticador atualizado. Use o próximo código do novo autenticador.',
    revogar: 'Todas as sessões administrativas foram encerradas.',
  }
  login(undefined, email, mensagens[acao])
}

function modalSeguranca(acao) {
  const titulos = {
    senha: 'Alterar senha',
    email: 'Alterar e-mail',
    'iniciar-totp': 'Trocar autenticador',
    revogar: 'Encerrar todas as sessões',
  }
  let campos = ''
  if (acao === 'senha')
    campos = `
    <label>Nova senha<input name="novaSenha" type="password" autocomplete="new-password" required minlength="16" maxlength="128"></label>
    <label>Confirme a nova senha<input name="confirmar" type="password" autocomplete="new-password" required minlength="16" maxlength="128"></label>`
  if (acao === 'email')
    campos =
      '<label>Novo e-mail<input name="email" type="email" autocomplete="off" required maxlength="254"></label>'
  const aviso =
    acao === 'iniciar-totp'
      ? 'O autenticador atual funciona até você confirmar o novo.'
      : 'Ao confirmar, você precisará entrar de novo em todos os dispositivos.'
  abrir(
    titulos[acao],
    `<p>${aviso}</p>
    <label>Senha atual<input name="senha" type="password" autocomplete="current-password" minlength="12" maxlength="128" required></label>
    ${campos}${campoCodigo('Código do autenticador atual')}
    <button class="primary">${acao === 'iniciar-totp' ? 'Gerar QR Code' : 'Confirmar'}</button>`,
    async (d) => {
      if (acao === 'senha' && d.novaSenha !== d.confirmar) throw Error('As senhas precisam ser iguais.')
      const resultado = await api('seguranca', {
        acao,
        senha: d.senha,
        codigo: d.codigo,
        novaSenha: d.novaSenha,
        email: d.email,
      })
      if (acao === 'iniciar-totp') configurarTotp(resultado)
      else concluirSeguranca(resultado.email, acao)
    },
  )
}

function configurarTotp({ qr, segredo, desafio }) {
  abrir(
    'Configurar novo autenticador',
    `
    <p>No aplicativo, toque em + e escaneie o QR Code. Se preferir, insira a chave manualmente e escolha “Baseado em tempo”. A configuração vence em cinco minutos.</p>
    <img class="qr" src="${esc(qr)}" width="224" height="224" alt="QR Code para cadastrar o Metrivo Admin">
    <label>Chave de configuração<input readonly value="${esc(segredo)}"></label>
    ${campoCodigo('Código do novo autenticador')}
    <button class="primary">Ativar novo autenticador</button>`,
    async ({ codigo }) => {
      const { email } = await api('seguranca', { acao: 'confirmar-totp', desafio, codigo })
      concluirSeguranca(email, 'confirmar-totp')
    },
  )
}

function historicoHtml() {
  return `<h1>Histórico</h1><p>Últimos 200 registros em horário de Brasília</p>
    <div class="tabela">${
      dados.historico
        .map(
          (h) => `<div class="evento"><span>${datas(h.em, { dateStyle: 'short', timeStyle: 'short' })}</span>
      <div>${esc(h.acao)}<small>${esc(h.nome || 'Metrivo Admin')}${h.excluido ? ' · Excluído' : ''}</small></div>
      <span>${esc(h.autor)}</span></div>`,
        )
        .join('') || '<p>Nenhuma alteração registrada.</p>'
    }</div>`
}
function lista() {
  const itens = dados.fornecedores.filter(
    (f) =>
      (!filtros.produto || f[filtros.produto.toLowerCase()]) &&
      (!filtros.status || f.status === filtros.status) &&
      (f.nome + ' ' + f.email).toLowerCase().includes(filtros.busca.trim().toLowerCase()),
  )
  document.querySelector('#lista').innerHTML = itens.length
    ? `<div class="tabela">
    <div class="cab"><span>Fornecedor</span><span>Produtos</span><span>Status</span></div>
    ${itens
      .map(
        (
          f,
        ) => `<button class="item" data-id="${f.id}"><span>${esc(f.nome)}<small>${esc(f.email)}</small></span>
      <span>${[f.drop && 'Drop', f.prep && 'Prep'].filter(Boolean).join(' · ')}</span>
      <span class="badge ${f.status.split(' ')[0]}">${f.status}</span>${icon('seta')}</button>`,
      )
      .join('')}</div>
    <p class="total">${itens.length} ${itens.length === 1 ? 'fornecedor' : 'fornecedores'}</p>`
    : `<div class="vazio">${icon('empresas')}<h2>${dados.fornecedores.length ? 'Nenhum resultado' : 'Nenhum fornecedor cadastrado'}</h2>
    <p>${dados.fornecedores.length ? 'Altere a busca ou os filtros.' : 'Use “Novo fornecedor” para liberar o primeiro acesso.'}</p></div>`
}
function abrir(titulo, html, fn) {
  modal.innerHTML = `<div class="linha"><h2 id="titulo">${esc(titulo)}</h2>
    <button aria-label="Fechar" data-acao="fechar">${icon('fechar')}</button></div><form>${html}${erro}</form>`
  if (!modal.open) modal.showModal()
  if (fn) enviar(modal.querySelector('form'), fn)
}
modal.onclose = () => {
  if (!modal.open) modal.replaceChildren()
}

async function salvar(d) {
  const { link } = await api('fornecedores', d)
  if (link) {
    abrir(
      'Link de acesso',
      `<p>Envie este link somente ao fornecedor. Ele permite definir a senha uma vez e vence em 24 horas.</p>
      <label>Link individual<input readonly value="${esc(link)}"></label>
      <button class="primary" type="button" data-acao="copiar">${icon('copiar')}Copiar link</button>`,
    )
  } else {
    modal.close()
    mensagem(d.acao === 'excluir' ? 'Conta excluída.' : 'Alterações salvas.')
  }
  filtros = { busca: '', produto: '', status: '' }
  try {
    await atualizar()
  } catch {
    mensagem('Atualize a lista para conferir a alteração.')
  }
}

function editar(f) {
  const bloqueado = f?.status === 'Bloqueado'
  const botao = (acao, texto) =>
    `<button type="button" data-acao="${acao}" data-alvo="${f.id}">${texto}</button>`
  abrir(
    f ? 'Gerenciar fornecedor' : 'Novo fornecedor',
    `
    <label>Nome do fornecedor<input name="nome" autocomplete="organization" required maxlength="120" value="${esc(f?.nome || '')}" autofocus></label>
    ${campoEmail(f?.email)}
    <fieldset><legend>Produtos contratados</legend>${['Drop', 'Prep'].map((p) => `<label><input type="checkbox" name="${p}" ${f?.[p.toLowerCase()] ? 'checked' : ''}>${p}</label>`).join('')}</fieldset>
    <p>${f ? 'Salvar encerra as sessões do fornecedor. Alterar o e-mail também exige uma nova senha.' : 'Após o cadastro, você recebe um link para o fornecedor definir a senha no primeiro acesso.'}</p>
    <button class="primary">${f ? 'Salvar alterações' : 'Criar fornecedor'}</button>
    ${f ? `<div class="acoes">${bloqueado ? botao('desbloquear', 'Desbloquear') : botao('convite', 'Novo link de senha') + botao('bloquear', 'Bloquear')}${botao('excluir', 'Excluir')}</div>` : ''}`,
    (d) =>
      salvar({
        acao: f ? 'editar' : 'criar',
        id: f?.id,
        nome: d.nome,
        email: d.email,
        drop: !!d.Drop,
        prep: !!d.Prep,
      }),
  )
}
function confirmar(acao, f) {
  const op = {
    excluir: [
      'Excluir conta',
      'O acesso será encerrado e o e-mail ficará livre. O histórico e os pedidos serão preservados. Não há restauração pelo painel.',
    ],
    bloquear: [
      'Bloquear acesso',
      'A operação ficará indisponível no Hub, Drop e Prep. Os cadastros serão preservados.',
    ],
    desbloquear: ['Desbloquear acesso', 'O fornecedor poderá acessar os produtos contratados novamente.'],
    convite: [
      'Gerar novo link',
      'A senha atual e os links anteriores deixarão de funcionar. As sessões serão encerradas.',
    ],
  }[acao]
  abrir(
    op[0],
    `<div><strong>${esc(f.nome)}</strong><small>${esc(f.email)}</small></div><p>${op[1]}</p>
    ${acao === 'excluir' ? '<label>Digite o e-mail para confirmar<input type="email" required autocomplete="off" name="confirmacao"></label>' : ''}
    <button class="primary ${acao === 'excluir' ? 'perigo' : ''}">${op[0]}</button>`,
    (d) => salvar({ acao, id: f.id, confirmacao: d.confirmacao }),
  )
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button')
  if (!b || !dados || b.closest('[aria-busy="true"]')) return
  const { acao, id, alvo } = b.dataset
  if (b.dataset.seguranca) modalSeguranca(b.dataset.seguranca)
  else if (id) editar(dados.fornecedores.find((f) => f.id === id))
  else if (alvo)
    confirmar(
      acao,
      dados.fornecedores.find((f) => f.id === alvo),
    )
  else if (acao === 'criar') editar()
  else if (acao === 'fechar') modal.close()
  else if (acao === 'copiar') {
    const input = modal.querySelector('input')
    input.select()
    try {
      await navigator.clipboard.writeText(input.value)
      b.textContent = 'Link copiado'
    } catch {
      b.textContent = 'Selecione e copie o link'
    }
  } else if (acao === 'sair') {
    try {
      await api('sair', {})
      login()
    } catch {
      mensagem('Falha ao sair. Tente novamente.')
    }
  }
})
window.addEventListener('hashchange', pagina)
if (location.pathname === '/ativar') {
  const codigo = location.hash.slice(1)
  history.replaceState(null, '', '/ativar')
  login(codigo || 'invalido')
} else {
  atualizar().catch((e) => {
    if (!app.children.length) {
      login()
      mensagem(e.message)
    }
  })
}
