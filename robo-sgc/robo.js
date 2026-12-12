// Robô SGC – roda dentro da aba em que você já entrou no SGC.
// Não lê nem guarda senha nem cookies.
//
// Duas tarefas:
//  1. "Mapear esta tela": baixa só a ESTRUTURA da tela (campos, botões,
//     colunas e links), com os exemplos mascarados — serve pra programar
//     as próximas tarefas.
//  2. "Trazer desbravadores": lê a lista de membros do SGC (nome, unidade,
//     matrícula, classe) e guarda no armazenamento local da extensão, só
//     até o Cedros Digital importar. Quem grava no banco é o próprio app,
//     com o login de quem está usando (ver ponte.js e Unidades → "Importar
//     do SGC" no index.html) — a extensão não tem chave do banco.
(function(){
  if(window.top !== window.self || document.getElementById('robo-sgc-btn')) return;

  const APP_URL = 'https://cedros-digital.adrodrigues-ahi.workers.dev/';
  const CHAVE = 'roboSgcMembros';
  const CHAVE_ESP = 'roboSgcEspecialidades';

  const btn = document.createElement('button');
  btn.id = 'robo-sgc-btn'; btn.type = 'button'; btn.title = 'Robô SGC'; btn.textContent = '🤖';
  const painel = document.createElement('div');
  painel.id = 'robo-sgc-painel';
  painel.innerHTML =
    '<h3>Robô SGC</h3>' +
    // Mensagens no topo: com muitos botões o painel rola, e embaixo ela sumia.
    '<div id="robo-sgc-status"></div>' +
    '<p class="robo-sgc-sub">Desbravadores por unidade</p>' +
    '<p>Abra a lista de membros do SGC e toque em "Trazer desbravadores". Se a lista vier separada por unidade, repita em cada uma: o robô vai juntando.</p>' +
    '<button type="button" data-acao="trazer">⬇️ Trazer desbravadores desta tela</button>' +
    '<p class="robo-sgc-sub">Especialidades</p>' +
    '<p>Na tela de especialidades de um membro, traz as dele. Numa lista de membros, passa por todos.</p>' +
    '<button type="button" data-acao="trazer-esp">🏅 Trazer especialidades</button>' +
    '<p class="robo-sgc-sub">Enviar</p>' +
    '<button type="button" data-acao="enviar">📤 Registrar no Cedros Digital</button>' +
    '<button type="button" data-acao="limpar" class="robo-sgc-sec">🗑️ Limpar o que já foi lido</button>' +
    '<p class="robo-sgc-sub">Outras tarefas</p>' +
    '<button type="button" data-acao="mapear" class="robo-sgc-sec">📋 Mapear esta tela</button>' +
    '<button type="button" disabled>✅ Lançar requisitos de classe (em breve)</button>' +
    '<button type="button" disabled>🏅 Lançar especialidades no SGC (em breve)</button>' +
    '<button type="button" disabled>🗓️ Atualizar o planejamento (em breve)</button>';
  document.body.append(btn, painel);
  btn.addEventListener('click', () => { painel.classList.toggle('aberto'); if(painel.classList.contains('aberto')) mostrarResumo(); });
  const status = t => { document.getElementById('robo-sgc-status').textContent = t; };

  const limpo = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  // Troca letras e números por x/9: mostra o formato do dado sem o dado.
  const mascarar = t => limpo(t).replace(/\d/g, '9').replace(/[A-Za-zÀ-ÿ]/g, 'x');
  const norm = t => limpo(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const espera = ms => new Promise(r => setTimeout(r, ms));

  // ------------------------------------------------------------------
  // Armazenamento local da extensão (só até o app importar)
  // ------------------------------------------------------------------
  const ler = (chave = CHAVE) => new Promise(r => chrome.storage.local.get(chave, o => r(o[chave] || null)));
  const gravar = (v, chave = CHAVE) => new Promise(r => chrome.storage.local.set({ [chave]: v }, r));
  const apagar = () => new Promise(r => chrome.storage.local.remove([CHAVE, CHAVE_ESP], r));

  async function mostrarResumo(){
    const d = await ler();
    const e = await ler(CHAVE_ESP);
    const partes = [];
    if(d && d.membros.length){
      const porUnidade = {};
      d.membros.forEach(m => { const u = m.unidade || '(sem unidade)'; porUnidade[u] = (porUnidade[u] || 0) + 1; });
      partes.push('Membros: ' + d.membros.length + ' lidos (' + Object.keys(porUnidade).sort().map(u => u + ' ' + porUnidade[u]).join(', ') + ').');
    }
    if(e && e.membros.length){
      const total = e.membros.reduce((s, m) => s + m.especialidades.length, 0);
      partes.push('Especialidades: ' + total + ' de ' + e.membros.length + ' membro(s).');
    }
    status(partes.length ? partes.join(' ') : 'Nada lido ainda.');
  }

  // ------------------------------------------------------------------
  // Trazer desbravadores: acha a tabela de membros e as colunas pelo título
  // ------------------------------------------------------------------
  const COLUNAS = {
    nome:      [/^nome( completo)?$/, /\bnome\b/, /membro/, /desbravador/],
    unidade:   [/unidade/],
    matricula: [/matr[ií]cula/, /^c[oó]d(igo)?\b/, /^n[º°o]?\.?$/, /^id$/],
    classe:    [/classe/],
    cargo:     [/cargo|fun[cç][aã]o/],
    situacao:  [/situa[cç][aã]o|status|ativo/]
  };

  // Acha, pra cada campo do dicionário, a primeira coluna cujo título bate
  // com algum dos padrões (em ordem — o primeiro padrão que achar uma coluna
  // ainda livre vence), sem repetir coluna entre campos. Usado tanto pra
  // tabela de membros (COLUNAS) quanto pra de especialidades (COLUNAS_ESP).
  function acharColunas(titulos, dict){
    const idx = {};
    Object.keys(dict).forEach(campo => {
      for(const re of dict[campo]){
        const i = titulos.findIndex((t, j) => re.test(t) && !Object.values(idx).includes(j));
        if(i !== -1){ idx[campo] = i; break; }
      }
    });
    return idx;
  }

  function colunasDe(tabela){
    let ths = Array.from(tabela.querySelectorAll('thead th'));
    if(!ths.length){ const tr = tabela.querySelector('tr'); ths = tr ? Array.from(tr.cells) : []; }
    const titulos = ths.map(th => norm(th.textContent));
    return { idx: acharColunas(titulos, COLUNAS), titulos };
  }

  function acharTabela(){
    const tabelas = Array.from(document.querySelectorAll('table')).filter(t => !t.closest('#robo-sgc-painel'));
    let melhor = null;
    tabelas.forEach(t => {
      const c = colunasDe(t);
      if(c.idx.nome === undefined) return;
      const linhas = t.querySelectorAll('tbody tr').length;
      if(!melhor || linhas > melhor.linhas) melhor = { tabela: t, colunas: c, linhas };
    });
    return melhor;
  }

  function lerLinhas(tabela, idx){
    const linhas = Array.from(tabela.querySelectorAll('tbody tr')).filter(tr => tr.cells.length > 1);
    return linhas.map(tr => {
      const cel = i => (i === undefined || !tr.cells[i]) ? '' : limpo(tr.cells[i].textContent);
      const m = { nome: cel(idx.nome), unidade: cel(idx.unidade), matricula: cel(idx.matricula).replace(/[^\dA-Za-z-]/g, ''), classe: cel(idx.classe), cargo: cel(idx.cargo), situacao: cel(idx.situacao) };
      // Matrícula às vezes só existe no link da linha (ex.: .../membro/123).
      if(!m.matricula){
        const a = tr.querySelector('a[href*="membro"], a[href*="pessoa"], a[href*="Membro"]');
        const n = a && (a.getAttribute('href') || '').match(/(\d{3,})/);
        if(n) m.matricula = n[1];
      }
      return m;
    }).filter(m => m.nome && !/nenhum registro|no data|sem registros/i.test(m.nome));
  }

  // Botão "próxima página" das listas paginadas (DataTables e parecidos).
  function botaoProxima(){
    const cands = Array.from(document.querySelectorAll('a, button, li')).filter(el => !el.closest('#robo-sgc-painel'));
    return cands.find(el => {
      const t = norm(el.textContent);
      const cls = (el.className || '').toString();
      const ehProx = /\bnext\b/.test(cls) || t === 'proximo' || t === 'proxima' || t === 'next' || t === '»' || t === '›';
      const desab = /disabled/.test(cls) || el.hasAttribute('disabled') || (el.parentElement && /disabled/.test(el.parentElement.className || ''));
      return ehProx && !desab && el.offsetParent !== null;
    }) || null;
  }

  // Se a tabela tem o seletor "Mostrar N registros", escolhe o maior/"Todos".
  async function mostrarTodos(){
    const sel = Array.from(document.querySelectorAll('select')).find(s => /length|registros|por pagina/i.test((s.name || '') + ' ' + (s.closest('label') ? s.closest('label').textContent : '')));
    if(!sel) return;
    const opcoes = Array.from(sel.options);
    const maior = opcoes.find(o => Number(o.value) === -1) ||
      opcoes.reduce((a, o) => Number(o.value) > Number(a.value) ? o : a, opcoes[0]);
    if(maior && sel.value !== maior.value){
      sel.value = maior.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await espera(1200);
    }
  }

  async function trazer(){
    status('Lendo a lista...');
    await mostrarTodos();
    let achado = acharTabela();
    if(!achado){ status('Não achei nesta tela uma tabela com a coluna "Nome". Abra a lista de membros do SGC e tente de novo (ou use "Mapear esta tela" e mande o arquivo).'); return; }
    const { idx } = achado.colunas;

    // Lista sem coluna Unidade: normalmente é a lista filtrada de uma unidade.
    let unidadeFixa = '';
    if(idx.unidade === undefined){
      const sel = Array.from(document.querySelectorAll('select')).find(s => /unidade/i.test((s.name || '') + ' ' + (s.id || '') + ' ' + (s.closest('label, .form-group, div') ? s.closest('label, .form-group, div').textContent.slice(0, 60) : '')));
      const sugestao = sel && sel.selectedIndex > 0 ? limpo(sel.options[sel.selectedIndex].textContent) : '';
      unidadeFixa = limpo(prompt('Esta lista não mostra a unidade de cada um. De qual unidade são estes membros? (deixe em branco se forem de várias)', sugestao) || '');
    }

    const vistos = new Set();
    const lidos = [];
    const juntar = arr => arr.forEach(m => {
      if(unidadeFixa && !m.unidade) m.unidade = unidadeFixa;
      const k = m.matricula || norm(m.nome);
      if(vistos.has(k)) return;
      vistos.add(k); lidos.push(m);
    });
    juntar(lerLinhas(achado.tabela, idx));

    // Percorre as páginas seguintes, se houver.
    for(let pag = 2; pag <= 60; pag++){
      const prox = botaoProxima();
      if(!prox) break;
      const antes = achado.tabela.querySelector('tbody') ? achado.tabela.querySelector('tbody').textContent : '';
      (prox.tagName === 'LI' ? (prox.querySelector('a, button') || prox) : prox).click();
      let mudou = false;
      for(let t = 0; t < 25; t++){
        await espera(200);
        const nova = acharTabela();
        if(nova && nova.tabela.querySelector('tbody') && nova.tabela.querySelector('tbody').textContent !== antes){ achado = nova; mudou = true; break; }
      }
      if(!mudou) break;
      status('Lendo a página ' + pag + '...');
      juntar(lerLinhas(achado.tabela, idx));
    }

    if(!lidos.length){ status('A tabela está vazia nesta tela.'); return; }

    const atual = (await ler()) || { membros: [] };
    const porChave = new Map(atual.membros.map(m => [m.matricula || norm(m.nome), m]));
    lidos.forEach(m => porChave.set(m.matricula || norm(m.nome), m));
    await gravar({ lidoEm: new Date().toISOString(), membros: Array.from(porChave.values()) });

    const semUnidade = lidos.filter(m => !m.unidade).length;
    await mostrarResumo();
    const st = document.getElementById('robo-sgc-status');
    st.textContent = lidos.length + ' lidos nesta tela' + (semUnidade ? ' (' + semUnidade + ' sem unidade)' : '') + '. ' + st.textContent +
      '. Quando terminar, toque em "Registrar no Cedros Digital".';
  }

  async function enviar(){
    const d = await ler();
    const e = await ler(CHAVE_ESP);
    const temMembros = !!(d && d.membros.length), temEsp = !!(e && e.membros.length);
    if(!temMembros && !temEsp){ status('Nada lido ainda. Primeiro toque em "Trazer desbravadores" ou "Trazer especialidades".'); return; }
    // Membros primeiro: as especialidades precisam achar a pessoa no app.
    window.open(APP_URL + (temMembros ? '#importar-sgc' : '#importar-sgc-esp'), '_blank');
    status('Abri o Cedros Digital. Entre com sua conta de administrador; a tela de importação vai mostrar as diferenças antes de gravar.' +
      (temMembros && temEsp ? ' Depois dos membros, as especialidades ficam em Especialidades → Conquistadas → "Importar do SGC".' : ''));
  }

  // ------------------------------------------------------------------
  // Trazer especialidades. A tela do SGC é por membro:
  //   /cms/visualiza_membro_esp.php?cod_usuario=N  → título "Especialidades - NOME"
  //   tabela #example: Id | Especialidade | Área | Instrutor | Cadastro | Conclusão | Clube | ...
  // Numa lista de membros, o robô abre (só leitura, em segundo plano) a
  // tela de especialidades de cada cod_usuario que achar nos links.
  // ------------------------------------------------------------------
  const PAGINA_ESP = 'visualiza_membro_esp.php';

  // Mesma ideia do COLUNAS (desbravadores), mas pras colunas da tela de
  // especialidades — o título da coluna varia entre clubes/versões do SGC
  // (ex.: "Especialidade" vs "Nome da Especialidade" vs "Título"), por isso
  // vários padrões por campo, do mais específico pro mais genérico.
  const COLUNAS_ESP = {
    especialidade: [/^especialidade$/, /^t[ií]tulo$/, /^nome( da especialidade)?$/, /especialidade/],
    id:            [/^id$/, /^c[oó]d(igo)?$/],
    area:          [/^[aá]rea$/, /[aá]rea/, /categoria/],
    instrutor:     [/instrutor/],
    cadastro:      [/cadastro/, /lan[cç]amento/],
    conclusao:     [/conclus/],
    clube:         [/^clube$/]
  };

  function lerEspecialidadesDe(doc){
    const tabelas = Array.from(doc.querySelectorAll('table')).filter(t => !t.closest('#robo-sgc-painel'));
    let melhor = null;
    tabelas.forEach(t => {
      const { titulos } = colunasDe(t);
      const idx = acharColunas(titulos, COLUNAS_ESP);
      if(idx.especialidade === undefined) return;
      const linhas = Array.from(t.querySelectorAll('tbody tr')).filter(tr => tr.cells.length > idx.especialidade);
      if(!melhor || linhas.length > melhor.linhas.length) melhor = { idx, linhas };
    });
    if(!melhor) return null;
    const { idx, linhas } = melhor;
    const cel = (tr, i) => (i === undefined || !tr.cells[i]) ? '' : limpo(tr.cells[i].textContent);
    return linhas.map(tr => ({
      id: cel(tr, idx.id), especialidade: cel(tr, idx.especialidade), area: cel(tr, idx.area), instrutor: cel(tr, idx.instrutor),
      cadastro: cel(tr, idx.cadastro), conclusao: cel(tr, idx.conclusao), clube: cel(tr, idx.clube)
    })).filter(x => x.especialidade && !/nenhum registro|no data|sem registros/i.test(x.especialidade));
  }

  function nomeDoMembro(doc){
    // Não usa o <title>: lá vem "Especialidades - Secretaria". Aceita vários
    // formatos de separador (traço, travessão, dois-pontos ou só espaço) e
    // mais alguns lugares comuns onde o título da tela costuma ficar.
    const h = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, legend, .box-title, .content-header, .panel-title, .page-header, .titulo'))
      .map(x => limpo(x.textContent)).find(t => /^especialidades?\b[\s:–-]+\S/i.test(t) && !/^especialidades?\b[\s:–-]+secretaria$/i.test(t));
    return h ? h.replace(/^especialidades?\s*[-–:]*\s*/i, '').trim() : '';
  }

  async function guardarEsp(lidos){
    const atual = (await ler(CHAVE_ESP)) || { membros: [] };
    const porCod = new Map(atual.membros.map(m => [m.codUsuario || norm(m.nome), m]));
    lidos.forEach(m => porCod.set(m.codUsuario || norm(m.nome), m));
    await gravar({ lidoEm: new Date().toISOString(), membros: Array.from(porCod.values()) }, CHAVE_ESP);
  }

  async function lerPaginaEsp(cod){
    const url = new URL(PAGINA_ESP, location.href);
    url.searchParams.set('cod_usuario', cod);
    url.searchParams.set('dt1', ''); url.searchParams.set('dt2', '');
    const r = await fetch(url.href, { credentials: 'include' });
    if(!r.ok) throw new Error('SGC respondeu ' + r.status);
    // O SGC é antigo e pode vir em ISO-8859-1: decodifica pelo charset da resposta.
    const buf = await r.arrayBuffer();
    const cs = ((r.headers.get('content-type') || '').match(/charset=([\w-]+)/i) || [])[1];
    let html = new TextDecoder(cs || 'utf-8').decode(buf);
    if(!cs){ const meta = html.match(/<meta[^>]+charset=["']?([\w-]+)/i); if(meta && !/utf-?8/i.test(meta[1])) html = new TextDecoder(meta[1]).decode(buf); }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return { nome: nomeDoMembro(doc), especialidades: lerEspecialidadesDe(doc) || [] };
  }

  async function trazerEsp(){
    // 1) Tela de especialidades de um membro.
    if(location.pathname.indexOf(PAGINA_ESP) !== -1){
      status('Lendo as especialidades desta tela...');
      const cod = new URLSearchParams(location.search).get('cod_usuario') || '';
      const nome = nomeDoMembro(document);
      // Lê do servidor (pega todas as linhas, mesmo com a tabela paginada);
      // se não vier nada, lê o que está na tela.
      let esp = [];
      try{ if(cod) esp = (await lerPaginaEsp(cod)).especialidades; } catch(e){ /* usa a tela */ }
      if(!esp.length){ await mostrarTodos(); esp = lerEspecialidadesDe(document) || []; }
      if(!nome){ status('Não achei o nome do membro no título ("Especialidades - NOME").'); return; }
      await guardarEsp([{ codUsuario: cod, nome, especialidades: esp }]);
      await mostrarResumo();
      const st = document.getElementById('robo-sgc-status');
      st.textContent = nome + ': ' + esp.length + ' especialidade(s). ' + st.textContent;
      return;
    }

    // 2) Lista de membros: acha os cod_usuario nos links da página. Também
    // lê a tabela de membros (mesmo leitor de "Trazer desbravadores") pra
    // ter um nome de reserva — a tela de especialidades de cada um pode não
    // ter um título que bata com o padrão esperado, e sem isso o membro
    // inteiro era descartado mesmo tendo as especialidades certinhas.
    const achadoLista = acharTabela();
    const nomePorCod = new Map();
    if(achadoLista && achadoLista.colunas.idx.nome !== undefined){
      Array.from(achadoLista.tabela.querySelectorAll('tbody tr')).forEach(tr => {
        const a = tr.querySelector('a[href*="cod_usuario="]');
        const celNome = tr.cells[achadoLista.colunas.idx.nome];
        if(!a || !celNome) return;
        try{
          const cod = new URL(a.getAttribute('href'), location.href).searchParams.get('cod_usuario');
          if(cod) nomePorCod.set(cod, limpo(celNome.textContent));
        } catch(e){ /* link estranho */ }
      });
    }
    const vistos = new Map();
    Array.from(document.querySelectorAll('a[href*="cod_usuario="]')).forEach(a => {
      try{
        const u = new URL(a.getAttribute('href'), location.href);
        const cod = u.searchParams.get('cod_usuario');
        if(cod && !vistos.has(cod)) vistos.set(cod, nomePorCod.get(cod) || '');
      } catch(e){ /* link estranho */ }
    });
    if(!vistos.size){
      status('Abra a tela de especialidades de um membro (Especialidades - NOME) ou a lista de membros do SGC, e toque de novo. Se não funcionar, use "Mapear esta tela" e me mande o arquivo.');
      return;
    }
    if(!confirm('Achei ' + vistos.size + ' membro(s) nesta tela. Ler as especialidades de todos? (só leitura, pode levar uns minutos)')) return;
    const lidos = [], falhas = [];
    let n = 0;
    for(const [cod, nomeDaLista] of vistos){
      n++;
      status('Lendo ' + n + ' de ' + vistos.size + '...');
      try{
        const r = await lerPaginaEsp(cod);
        const nome = r.nome || nomeDaLista;
        if(nome) lidos.push({ codUsuario: cod, nome, especialidades: r.especialidades });
        else falhas.push(cod);
      } catch(e){ falhas.push(cod); }
      await espera(350); // sem pressa, pra não sobrecarregar o SGC
    }
    await guardarEsp(lidos);
    await mostrarResumo();
    const st = document.getElementById('robo-sgc-status');
    st.textContent = 'Li ' + lidos.length + ' membro(s)' + (falhas.length ? ', ' + falhas.length + ' sem resposta' : '') + '. ' + st.textContent;
  }

  // ------------------------------------------------------------------
  // Mapear esta tela (só estrutura, com exemplos mascarados)
  // ------------------------------------------------------------------
  function rotuloDe(el){
    if(el.id){
      const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if(l) return limpo(l.textContent);
    }
    const pai = el.closest('label, .form-group, td, div');
    const l = pai && pai.querySelector('label');
    return limpo((l && l.textContent) || el.getAttribute('placeholder') || el.getAttribute('aria-label') || '');
  }

  function seletor(el){
    if(el.id) return '#' + el.id;
    if(el.name) return el.tagName.toLowerCase() + '[name="' + el.name + '"]';
    const classes = Array.from(el.classList).slice(0, 3).join('.');
    return el.tagName.toLowerCase() + (classes ? '.' + classes : '');
  }

  function campo(el){
    const tipo = (el.getAttribute('type') || el.tagName).toLowerCase();
    const c = { seletor: seletor(el), tag: el.tagName.toLowerCase(), tipo, nome: el.name || null, rotulo: rotuloDe(el) };
    // Senha e campos escondidos (tokens) nunca têm o valor copiado.
    if(el.tagName === 'SELECT'){
      c.opcoes = Array.from(el.options).slice(0, 60).map(o => ({ valor: o.value, texto: limpo(o.textContent) }));
    }
    if(tipo === 'checkbox' || tipo === 'radio') c.valor = el.value;
    return c;
  }

  function mapear(){
    const mapa = {
      geradoEm: new Date().toISOString(),
      endereco: location.origin + location.pathname,
      parametros: Array.from(new URLSearchParams(location.search).keys()),
      titulo: limpo(document.title),
      cabecalhos: Array.from(document.querySelectorAll('h1, h2, h3, h4, .box-title, .content-header')).filter(h => !h.closest('#robo-sgc-painel')).map(h => limpo(h.textContent)).filter(Boolean).slice(0, 30),
      menu: Array.from(document.querySelectorAll('aside a, nav a, .sidebar-menu a')).map(a => ({ texto: limpo(a.textContent), link: (a.getAttribute('href') || '').replace(/[?#].*$/, '') })).filter(a => a.texto).slice(0, 150),
      formularios: Array.from(document.forms).map(f => ({
        seletor: seletor(f), acao: (f.getAttribute('action') || '').replace(/[?#].*$/, ''), metodo: (f.getAttribute('method') || 'get').toLowerCase(),
        campos: Array.from(f.elements).filter(e => e.tagName !== 'FIELDSET' && e.tagName !== 'BUTTON').map(campo).slice(0, 200)
      })),
      camposForaDeFormulario: Array.from(document.querySelectorAll('input, select, textarea')).filter(e => !e.form && !e.closest('#robo-sgc-painel')).map(campo).slice(0, 200),
      botoes: Array.from(document.querySelectorAll('button, input[type=submit], input[type=button], a.btn')).filter(b => !b.closest('#robo-sgc-painel') && b.id !== 'robo-sgc-btn')
        .map(b => ({ seletor: seletor(b), texto: limpo(b.textContent || b.value), onclick: b.getAttribute('onclick') ? limpo(b.getAttribute('onclick')).replace(/\d+/g, '9') : null })).slice(0, 120),
      tabelas: Array.from(document.querySelectorAll('table')).map(t => {
        const linhas = t.querySelectorAll('tbody tr');
        const exemplo = linhas[0] ? Array.from(linhas[0].cells).map(td => ({
          formato: mascarar(td.textContent),
          temLink: !!td.querySelector('a'), temCheckbox: !!td.querySelector('input[type=checkbox]'), temBotao: !!td.querySelector('button, a.btn'),
          link: td.querySelector('a') ? (td.querySelector('a').getAttribute('href') || '').replace(/[?#].*$/, '').replace(/\d+/g, '9') : null
        })) : [];
        return { seletor: seletor(t), colunas: Array.from(t.querySelectorAll('thead th, tr:first-child th')).map(th => limpo(th.textContent)), linhas: linhas.length, exemploMascarado: exemplo };
      }),
      scriptsDaPagina: Array.from(document.scripts).map(s => s.src).filter(Boolean).map(s => s.replace(/[?#].*$/, ''))
    };
    const nome = 'mapa-sgc-' + (location.pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'inicio') + '.json';
    const blob = new Blob([JSON.stringify(mapa, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    status('Mapa salvo em Downloads: ' + nome);
  }

  painel.addEventListener('click', async e => {
    const b = e.target.closest('button[data-acao]');
    if(!b) return;
    const acao = b.dataset.acao;
    try{
      if(acao === 'mapear') mapear();
      else if(acao === 'trazer') await trazer();
      else if(acao === 'trazer-esp') await trazerEsp();
      else if(acao === 'enviar') await enviar();
      else if(acao === 'limpar'){ if(confirm('Apagar os membros e especialidades lidos do SGC (só da extensão; nada muda no SGC nem no app)?')){ await apagar(); status('Lista apagada.'); } }
    } catch(err){
      status('Deu erro: ' + (err && err.message ? err.message : err));
    }
  });
})();
