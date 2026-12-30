(() => {
  const chave = 'metrivo-theme'
  const raiz = document.documentElement
  const seletor = 'metrivo-tema'

  function atualizarBarra() {
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.content = raiz.dataset.theme === 'dark' ? '#1c1c1e' : '#ffffff'
  }

  function aplicar(valor) {
    raiz.dataset.theme = valor === 'dark' ? 'dark' : 'light'
    atualizarBarra()
    document.querySelectorAll(seletor).forEach(controle => controle.atualizar())
  }

  let preferencia
  try { preferencia = localStorage.getItem(chave) } catch { /* A preferência vale nesta página. */ }
  const modelo = document.createElement('template')
  modelo.innerHTML = `
    <link rel="stylesheet" href="/tema.css">
    <button class="tema-alternar" type="button" aria-label="Modo escuro" title="Modo escuro">
      <svg class="lua" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z"/>
      </svg>
      <svg class="sol" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
        <circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42m-11.3 11.3-1.42 1.42"/>
      </svg>
    </button>`

  customElements.define(seletor, class extends HTMLElement {
    constructor() {
      super()
      const sombra = this.attachShadow({ mode: 'open' })
      sombra.append(modelo.content.cloneNode(true))
      this.botao = sombra.querySelector('button')
      this.botao.addEventListener('click', () => {
        const valor = raiz.dataset.theme === 'dark' ? 'light' : 'dark'
        aplicar(valor)
        try { localStorage.setItem(chave, valor) } catch { /* A preferência vale nesta página. */ }
      })
    }

    connectedCallback() { this.atualizar() }

    atualizar() {
      this.botao.setAttribute('aria-pressed', String(raiz.dataset.theme === 'dark'))
    }
  })

  aplicar(preferencia)
  document.addEventListener('DOMContentLoaded', atualizarBarra, { once: true })

  window.addEventListener('storage', evento => {
    if (evento.storageArea === localStorage && (evento.key === chave || evento.key === null)) {
      aplicar(evento.newValue)
    }
  })
})()
