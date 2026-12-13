(() => {
  'use strict';
  const KEYS = { products:'lumina_products', movements:'lumina_movements', clients:'lumina_clients', operators:'lumina_operators', settings:'lumina_settings', requests:'lumina_requests', audit:'lumina_audit', counts:'lumina_counts', metadata:'lumina_metadata' };
  const DATA_VERSION = 4;
  const defaults = { products:[], movements:[], clients:[], operators:[], settings:{operator:''}, requests:[], audit:[], counts:[], metadata:{version:DATA_VERSION} };
  let currentView='dashboard', selectedProductId='', selectedMovementProductId='', pendingOperations=[];
  const $=(s,r=document)=>r.querySelector(s);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uid=()=>`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`,stamp=()=>new Date().toISOString(),today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`},num=v=>Number.isFinite(Number(v))?Number(v):0,fmt=n=>num(n).toLocaleString('pt-BR');
  const localDate=v=>{const d=new Date(v);return Number.isNaN(+d)?'':`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
  const dt=v=>{if(!v)return '—';const d=new Date(v.length===10?`${v}T12:00:00`:v);return Number.isNaN(+d)?'—':d.toLocaleDateString('pt-BR')},dtt=v=>{const d=new Date(v);return Number.isNaN(+d)?'—':d.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})},cap=s=>String(s||'').charAt(0).toUpperCase()+String(s||'').slice(1);
  const copy=x=>JSON.parse(JSON.stringify(x));
  const Store={
    read(k){try{const raw=localStorage.getItem(KEYS[k]);if(raw===null)return copy(defaults[k]);const parsed=JSON.parse(raw);if(k==='settings'&&parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return {...defaults.settings,...parsed};if(k==='metadata'&&parsed&&typeof parsed==='object')return {...defaults.metadata,...parsed};if(Array.isArray(parsed))return parsed;console.warn(`Estrutura local inválida em ${KEYS[k]}; os dados existentes foram mantidos.`);return copy(defaults[k]);}catch(e){console.warn(`Não foi possível ler ${KEYS[k]}; o valor original foi preservado.`,e);return copy(defaults[k]);}},
    write(k,value){try{localStorage.setItem(KEYS[k],JSON.stringify(value));return true;}catch(e){console.error(`Falha ao salvar ${KEYS[k]}`,e);alert('Não foi possível salvar os dados. O armazenamento pode estar indisponível ou cheio. Exporte um backup e libere espaço.');return false;}},
    update(k,fn){const next=fn(db[k]);if(next===undefined)return false;db[k]=next;return this.write(k,next);},
    remove(k){try{localStorage.removeItem(KEYS[k]);db[k]=copy(defaults[k]);return true;}catch(e){console.error(`Falha ao remover ${KEYS[k]}`,e);return false;}}
  };
  function load(k){return Store.read(k);}
  const db=Object.fromEntries(Object.keys(KEYS).map(k=>[k,load(k)]));
  function save(k){return Store.write(k,db[k]);}
  if(num(db.metadata.version)<DATA_VERSION){db.products=db.products.map(p=>({...p,category:p.category||'',weight:p.weight||'',unit:p.unit||'un.',minStock:Number.isFinite(Number(p.minStock))?Number(p.minStock):0,batches:(p.batches||[]).map(b=>({...b,id:b.id||uid()}))}));db.metadata={...db.metadata,version:DATA_VERSION};save('products');save('metadata');}
  else db.products=db.products.map(p=>({...p,category:p.category||'',weight:p.weight||'',unit:p.unit||'un.',minStock:Number.isFinite(Number(p.minStock))?Number(p.minStock):0,batches:(p.batches||[]).map(b=>({...b,id:b.id||uid()}))}));
  function actorMeta(){return {};}
  function auditEntry(action,detail,at=stamp()){return {id:uid(),action:String(action||'Registro atualizado'),detail:String(detail||''),at,...actorMeta()};}
  function saveMany(keys){
    const unique=[...new Set(keys)], memoryBefore=Object.fromEntries(unique.map(k=>[k,copy(db[k])])),storageBefore=Object.fromEntries(unique.map(k=>[k,localStorage.getItem(KEYS[k])]));
    let localOk=true;for(const k of unique)if(!save(k))localOk=false;
    if(!localOk){
      for(const restore of unique){db[restore]=memoryBefore[restore];const prior=storageBefore[restore];try{if(prior===null)localStorage.removeItem(KEYS[restore]);else localStorage.setItem(KEYS[restore],prior);}catch(_){}}
      return false;
    }
    return true;
  }
  function restoreFromStorage(keys){for(const k of keys){try{const raw=localStorage.getItem(KEYS[k]);db[k]=raw===null?copy(defaults[k]):JSON.parse(raw);}catch(_){db[k]=copy(defaults[k]);}}}
  function persist(key,action,detail=''){
    db.audit.unshift(auditEntry(action,detail));
    db.audit=db.audit.slice(0,1000);
    if(!saveMany([key,'audit'])){restoreFromStorage([key,'audit']);return false;}
    return true;
  }
  const total=p=>(p.batches||[]).reduce((s,b)=>s+num(b.qty),0),clientName=id=>db.clients.find(c=>c.id===id)?.name||'—',productName=id=>db.products.find(p=>p.id===id)?.description||'Produto removido';
  function allocateByFefo(batches,quantity,excludeExpired=false){
    const candidates=(batches||[]).filter(b=>num(b.qty)>0&&(!excludeExpired||!b.expiry||b.expiry>=today())).sort((a,b)=>{const ea=a.expiry||'9999-12-31',eb=b.expiry||'9999-12-31';return ea.localeCompare(eb)||String(a.lot||'').localeCompare(String(b.lot||''));});
    if(candidates.reduce((sum,b)=>sum+num(b.qty),0)<quantity)return null;
    let remaining=quantity;const allocation=[];
    for(const batch of candidates){if(!remaining)break;const take=Math.min(num(batch.qty),remaining);if(take>0){allocation.push({batch,qty:take});remaining-=take;}}
    return remaining?null:allocation;
  }
  function expClass(date){if(!date)return '';const days=(new Date(`${date}T23:59:59`)-new Date())/86400000;return days<0?'red':days<=90?'amber':''}
  const escList=(arr)=>arr.map(x=>`<option value="${esc(x.id)}">${esc(x.name||x.description)}</option>`).join('');
  function head(title,desc,buttons=''){return `<div class="page-heading"><div><h1>${title}</h1><p>${desc}</p></div><div class="heading-actions">${buttons}</div></div>`}
  function empty(text,actionHtml=''){return `<div class="empty-state"><span class="empty-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><p>${esc(text)}</p>${actionHtml}</div>`}
  function ensureEanCameraButtons(root=document){
    const fields=[...root.querySelectorAll('input')].filter(input=>{
      // Conferência e Auditoria possuem um botão próprio no layout. Nunca
      // injete um segundo botão nessas áreas, mesmo que o id seja alterado.
      if(['scanInput','conferenceEan','auditSearch'].includes(input.id)||input.dataset.noEanCamera==='1')return false;
      if(input.closest('.conference-panel, .audit-search-panel, [data-camera-single="true"]'))return false;
      const identity=`${input.name||''} ${input.id||''} ${input.placeholder||''} ${input.closest('.field')?.querySelector('label')?.textContent||''}`.toLowerCase();
      return /ean|gtin/.test(identity);
    });
    fields.forEach(input=>{
      if(input.closest('.ean-entry')?.querySelector('.ean-scan-btn'))return;
      if(!input.id)input.id=`eanField-${uid()}`;
      const wrapper=document.createElement('div');wrapper.className='ean-entry';
      input.parentNode.insertBefore(wrapper,input);wrapper.appendChild(input);
      const button=document.createElement('button');button.type='button';button.className='btn btn-secondary btn-small ean-scan-btn';button.dataset.scanField=input.id;button.textContent='Ativar câmera';button.setAttribute('aria-label','Ler EAN com a câmera');wrapper.appendChild(button);
    });
  }
  function normalizeSingleCameraButtons(root=document){
    const conf=root.querySelector('.conference-panel');
    if(conf){
      conf.querySelectorAll('.ean-scan-btn').forEach(button=>button.remove());
      const buttons=[...conf.querySelectorAll('button')].filter(button=>button.matches('.conference-camera,[data-action="conference-camera"]'));
      buttons.slice(1).forEach(button=>button.remove());
    }
    const audit=root.querySelector('.audit-search-panel');
    if(audit){
      const buttons=[...audit.querySelectorAll('button')].filter(button=>button.matches('.ean-scan-btn,[data-scan-field="auditSearch"]'));
      buttons.slice(1).forEach(button=>button.remove());
      if(!buttons.length){const input=audit.querySelector('#auditSearch');if(input){const button=document.createElement('button');button.type='button';button.className='btn btn-secondary ean-scan-btn';button.dataset.scanField='auditSearch';button.textContent='Ativar câmera';input.insertAdjacentElement('afterend',button);}}
    }
  }
  function render(){
    const names={dashboard:'Dashboard',inventory:'Estoque',stockDetail:'Detalhes do produto',movements:'Movimentação',movementDetail:'Detalhes do endereço',count:'Conferência',audit:'Auditoria por EAN',clients:'Clientes',operators:'Operadores',requests:'Solicitações',stats:'Estatísticas',backup:'Backup e dados'};
    $('#pageTitle').textContent=names[currentView]||'Dashboard';
    document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.view===(currentView==='stockDetail'?'inventory':currentView==='movementDetail'?'movements':currentView)));
    const pages={dashboard,inventory:stockPage,stockDetail:productDetailPage,movements:movementsPage,movementDetail:movementDetailPage,count:countPage,audit:auditPage,clients:()=>people('clients'),operators:()=>people('operators'),requests:requestsPage,stats:statsPage,backup:backupPage};
    $('#app').innerHTML=(pages[currentView]||dashboard)();
    ensureEanCameraButtons($('#app'));
    normalizeSingleCameraButtons($('#app'));
    $('#sidebar').classList.remove('open');
  }
  function dashboard(){
    const units=db.products.reduce((sum,p)=>sum+total(p),0),batches=db.products.flatMap(p=>p.batches||[]),near=batches.filter(b=>b.expiry&&new Date(`${b.expiry}T23:59:59`)>new Date()&&new Date(`${b.expiry}T23:59:59`)<=new Date(Date.now()+30*86400000)),old=batches.filter(b=>b.expiry&&new Date(`${b.expiry}T23:59:59`)<new Date()),damaged=db.movements.filter(m=>m.type==='avaria').reduce((n,m)=>n+num(m.qty),0),incoming=db.movements.filter(m=>m.type==='entrada').reduce((n,m)=>n+num(m.qty),0),outgoing=db.movements.filter(m=>m.type==='saída').reduce((n,m)=>n+num(m.qty),0);
    const expiredQty=old.reduce((n,b)=>n+num(b.qty),0),nearQty=near.reduce((n,b)=>n+num(b.qty),0);
    const cards=[['Produtos cadastrados',db.products.length,''],['Clientes cadastrados',db.clients.length,''],['Produtos avariados',damaged,damaged>0?'is-danger':'is-ok'],['Produtos vencidos',expiredQty,expiredQty>0?'is-danger':'is-ok'],['Vencimento em até 30 dias',nearQty,nearQty>0?'is-warning':'is-ok']];
    return `${head('Dashboard','Visão geral da operação do seu estoque.')}<section class="hero-metric"><div class="hero-metric-label">Unidades em estoque</div><div class="hero-metric-value">${fmt(units)}</div><div class="hero-metric-sub">${fmt(db.products.length)} produtos · ${fmt(db.clients.length)} clientes</div></section><div class="metric-grid metric-grid-secondary">${cards.map(c=>`<article class="metric-card ${c[2]}"><div class="metric-top">${c[0]}</div><div class="metric-value">${fmt(c[1])}</div></article>`).join('')}</div>
    <div class="two-col"><section class="panel"><div class="panel-head"><h2>Últimas 5 operações</h2></div><div class="table-scroll"><table><thead><tr><th>Produto</th><th>Tipo</th><th>Qtd.</th><th>Data/hora</th></tr></thead><tbody>${db.movements.slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,5).map(m=>`<tr><td>${esc(productName(m.productId))}</td><td>${esc(cap(m.type))}</td><td>${fmt(m.qty)}</td><td>${dtt(m.at)}</td></tr>`).join('')||`<tr><td colspan="4">${empty('Sem operações registradas.','<button class="btn btn-primary" data-action="open-scan">Bipar primeiro item</button>')}</td></tr>`}</tbody></table></div></section>
    <section class="panel"><div class="panel-head"><h2>Produtos por cliente</h2></div><div class="table-scroll"><table><thead><tr><th>Cliente</th><th>Caixas master</th><th>Produtos unitários (un.)</th></tr></thead><tbody>${db.clients.map(c=>{const ps=db.products.filter(p=>p.clientId===c.id);return `<tr><td>${esc(c.name)}</td><td>${fmt(ps.reduce((n,p)=>n+masterBoxes(p),0))}</td><td>${fmt(ps.reduce((n,p)=>n+total(p),0))}</td></tr>`;}).join('')||`<tr><td colspan="3">${empty('Nenhum cliente cadastrado.','<button class="btn btn-primary" data-action="new-person" data-kind="clients">Novo cliente</button>')}</td></tr>`}</tbody></table></div></section></div>
    <section class="panel" style="margin-top:18px"><div class="panel-head"><h2>Produtos bipados por operador</h2><div class="filter-row"><select class="control" id="operatorPeriod"><option value="1">1 dia</option><option value="7">1 semana</option><option value="30" selected>1 mês</option><option value="90">3 meses</option><option value="180">6 meses</option><option value="365">1 ano</option></select><select class="control" id="operatorSort"><option value="qtyDesc">Quantidade decrescente</option><option value="qtyAsc">Quantidade crescente</option><option value="name">Nome</option></select></div></div><div id="operatorStatsTable">${operatorStatsHtml(30,'qtyDesc')}</div></section>
    <section class="panel" style="margin-top:18px"><div class="panel-head"><h2>Indicadores de estoque</h2></div>${bars({'Avariados':damaged,'Vencidos':old.reduce((n,b)=>n+num(b.qty),0),'Próximos da validade (30 dias)':near.reduce((n,b)=>n+num(b.qty),0),'Entradas':incoming,'Saídas':outgoing})}</section>`;
  }
  function operatorStatsHtml(days,sort){const cutoff=Date.now()-Number(days)*86400000,stats={};db.movements.filter(m=>new Date(m.at).getTime()>=cutoff).forEach(m=>{const name=m.operator||'Sem operador';stats[name]=(stats[name]||0)+num(m.qty);});let rows=Object.entries(stats);rows.sort((a,b)=>sort==='name'?a[0].localeCompare(b[0],'pt-BR'):sort==='qtyAsc'?a[1]-b[1]:b[1]-a[1]);return `<div class="table-scroll"><table><thead><tr><th>Operador</th><th>Quantidade bipada</th></tr></thead><tbody>${rows.map(([n,q])=>`<tr><td>${esc(n)}</td><td>${fmt(q)}</td></tr>`).join('')||'<tr><td colspan="2">Sem operações no período.</td></tr>'}</tbody></table></div>`;}
  function inventory(){return stockPage();}
  function masterBoxes(p){const perBox=num(p.masterQty);return perBox>0?Math.floor(total(p)/perBox):0;}
  function masterRemainder(p){const perBox=num(p.masterQty);return perBox>0?total(p)%perBox:0;}
  function stockRows(list){return list.length?list.map(p=>`<tr class="clickable-row" data-action="open-product-detail" data-id="${esc(p.id)}" tabindex="0" role="button"><td>${esc(p.sku||'—')}</td><td class="primary-cell">${esc(p.description||'Sem descrição')}</td><td>${esc(clientName(p.clientId))}</td><td class="numeric-cell">${fmt(total(p))} un.</td><td class="numeric-cell">${p.masterEan&&num(p.masterQty)>0?`${fmt(masterBoxes(p))} cx`:'—'}</td></tr>`).join(''):`<tr><td colspan="5">${empty('Nenhum produto cadastrado ainda.','<button class="btn btn-primary" data-action="open-scan">Bipar primeiro item</button>')}</td></tr>`;}
  function stockHistoryRows(list){return list.map(m=>{const incoming=m.type==='entrada'||(m.type==='ajuste'&&num(m.delta)>0),outgoing=m.type==='saída'||(m.type==='ajuste'&&num(m.delta)<0),location=m.fromLocation&&m.toLocation?`${m.fromLocation} → ${m.toLocation}`:m.location||m.toLocation||m.fromLocation||db.products.find(p=>p.id===m.productId)?.batches?.find(b=>b.id===m.batchId)?.location||'—';return `<tr><td>${dtt(m.at)}</td><td class="primary-cell">${esc(productName(m.productId))}</td><td>${esc(m.sku||'—')}</td><td>${esc(db.products.find(p=>p.id===m.productId)?.ean||'—')}</td><td><span class="movement-direction ${incoming?'in':outgoing?'out':''}">${incoming?'↑':outgoing?'↓':'⇄'} ${esc(cap(m.type||'movimento'))}</span></td><td>${fmt(m.qty||0)}</td><td>${esc(location)}</td><td>${esc(m.operator||'—')}</td></tr>`;}).join('');}
  function stockPage(){
    const latest=db.movements.slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,20);
    return `${head('Estoque','Produtos cadastrados, saldos e endereços.')}
      <section class="table-panel"><div class="table-tools"><div class="search-wrap"><span class="search-icon">⌕</span><input id="invSearch" placeholder="Pesquisar por EAN, SKU, lote ou cliente"></div><div class="filter-row"><select class="control" id="clientFilter"><option value="">Todos os clientes</option>${db.clients.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><select class="control" id="stockKindFilter"><option value="">Unitários e caixa master</option><option value="unit">Unitário</option><option value="master">Caixa master</option></select><select class="control" id="stockSort"><option value="modified">Modificação mais recente</option><option value="oldest">Mais antigo primeiro</option><option value="alpha">Ordem alfabética</option><option value="units">Mais unidades</option><option value="unitsAsc">Menos unidades</option><option value="boxes">Mais caixas master</option><option value="boxesAsc">Menos caixas master</option></select><button class="btn btn-secondary btn-small" data-action="export-inventory">↓ CSV</button></div></div>
      <div class="table-scroll"><table><thead><tr><th>SKU</th><th>Descrição</th><th>Cliente</th><th>Quantidade unitária</th><th>Caixas master</th></tr></thead><tbody id="inventoryRows">${stockRows(sortStock(db.products))}</tbody></table></div></section>
    `;}
  function sortStock(list){const q=($('#invSearch')?.value||'').trim().toLowerCase(),client=$('#clientFilter')?.value||'',kind=$('#stockKindFilter')?.value||'',sort=$('#stockSort')?.value||'modified';let out=list.filter(p=>(!client||p.clientId===client)&&(!kind||(kind==='master'?!!p.masterEan:!p.masterEan))&&(!q||[p.ean,p.masterEan,p.sku,p.description,clientName(p.clientId),...(p.batches||[]).map(b=>b.lot)].join(' ').toLowerCase().includes(q)));return out.sort((a,b)=>{if(sort==='alpha')return String(a.description).localeCompare(String(b.description),'pt-BR');if(sort==='oldest')return new Date(a.updatedAt||a.createdAt||0)-new Date(b.updatedAt||b.createdAt||0);if(sort==='units')return total(b)-total(a);if(sort==='unitsAsc')return total(a)-total(b);if(sort==='boxes')return masterBoxes(b)-masterBoxes(a);if(sort==='boxesAsc')return masterBoxes(a)-masterBoxes(b);return new Date(b.updatedAt||b.createdAt||0)-new Date(a.updatedAt||a.createdAt||0);});}
  function movementsPage(){return `${head('Movimentação','Pesquise por EAN, SKU, descrição, lote ou cliente e consulte todos os endereços.')}
    <section class="table-panel"><div class="table-tools"><div class="search-wrap"><span class="search-icon">⌕</span><input id="moveSearch" placeholder="EAN, SKU, descrição, lote ou cliente"></div></div><div class="table-scroll"><table><thead><tr><th>SKU</th><th>Descrição</th><th>Endereços</th></tr></thead><tbody id="movementRows">${movementProductRows(db.products)}</tbody></table></div></section>`;}
  function movementProductRows(list){return list.length?list.map(p=>{const addresses=[...new Set([...(p.batches||[]).map(b=>b.location),p.location].filter(Boolean))];return `<tr class="clickable-row" data-action="open-movement-detail" data-id="${esc(p.id)}" tabindex="0" role="button"><td>${esc(p.sku||'—')}</td><td class="primary-cell">${esc(p.description||'—')}<div class="secondary">${esc(clientName(p.clientId))} · EAN ${esc(p.ean||'—')}</div></td><td>${addresses.length?addresses.map(a=>`<span class="tag">${esc(a)}</span>`).join(' '):'—'}</td></tr>`;}).join(''):`<tr><td colspan="3">${empty('Nenhum produto encontrado.')}</td></tr>`;}
  function movementDetailPage(){
    const p=db.products.find(x=>x.id===selectedMovementProductId);
    if(!p){currentView='movements';return movementsPage();}
    const img=p.image?`<img class="product-detail-image" src="${p.image}" alt="Imagem de ${esc(p.description)}">`:`<div class="product-image-placeholder">▧<span>Imagem do produto</span></div>`;
    const rows=(p.batches||[]).map(b=>`<div class="movement-address-row" data-batch-id="${esc(b.id)}"><div class="movement-address-lot"><strong>${esc(b.lot||'Sem lote')}</strong><small>Validade: ${dt(b.expiry)}</small></div><div class="movement-address-field"><span class="field-label">Endereço</span>${addressPicker('location',b.location||p.location||'',true,legacyAddresses())}</div><label>Quantidade<input name="qty" type="number" min="0" step="1" value="${fmt(b.qty)}" required></label></div>`).join('');
    return `${head('Detalhes do endereço',p.description||'Produto',`<button class="btn btn-secondary" data-action="cancel-movement-detail">Cancelar</button><button class="btn btn-primary" data-action="save-movement-detail">Salvar alterações</button>`)}
      <section class="panel movement-detail-card"><div class="movement-detail-product">${img}<div><h2>${esc(p.description||'Sem descrição')}</h2><p>SKU: ${esc(p.sku||'—')} · EAN: ${esc(p.ean||'—')}</p><strong>Saldo total: ${fmt(total(p))} unidades</strong></div></div>
      <form id="movementAddressForm" data-id="${esc(p.id)}"><h3>Quantidade por endereço</h3><p class="field-hint">Altere o endereço pelos seletores de Rua, Lado, Posição e Andar e ajuste a quantidade. Cada alteração será registrada no histórico.</p>${rows||'<p class="empty-state">Este produto ainda não possui lotes ou endereços registrados.</p>'}</form></section>`;
  }
  function saveMovementDetail(){
    const form=$('#movementAddressForm');if(!form)return;
    const p=db.products.find(x=>x.id===form.dataset.id);if(!p)return;
    const before=copy(p),movementBefore=copy(db.movements),now=stamp(),changes=[];
    for(const row of form.querySelectorAll('.movement-address-row')){
      const batch=p.batches.find(b=>b.id===row.dataset.batchId);if(!batch)continue;
      const location=readAddress(row,'location'),qtyRaw=row.querySelector('[name="qty"]').value,qty=Number(qtyRaw);
      if(!Number.isInteger(qty)||qty<0){alert('Cada quantidade deve ser um número inteiro igual ou maior que zero.');return;}
      const oldQty=num(batch.qty),oldLocation=String(batch.location||p.location||'').trim().toUpperCase();
      if(!location){alert('Complete os quatro campos do endereço ou mantenha o endereço antigo selecionado.');return;}
      if(!validAddress(location)&&location!==oldLocation){alert('Endereços novos devem usar Rua, Lado, Posição e Andar. Endereços antigos só podem ser mantidos, não criados.');return;}
      if(qty!==oldQty||location!==oldLocation)changes.push({batch,oldQty,oldLocation,qty,location});
    }
    changes.forEach(c=>{
      c.batch.qty=c.qty;c.batch.location=c.location;
      const delta=c.qty-c.oldQty;
      if(delta!==0)db.movements.unshift({id:uid(),productId:p.id,sku:p.sku,type:'ajuste',qty:Math.abs(delta),delta,lot:c.batch.lot||'',batchId:c.batch.id,operator:db.settings.operator||'',note:`Ajuste de saldo no endereço ${c.location}`,fromLocation:c.oldLocation,toLocation:c.location,at:now});
      else if(c.location!==c.oldLocation)db.movements.unshift({id:uid(),productId:p.id,sku:p.sku,type:'transferência',qty:c.oldQty,delta:0,lot:c.batch.lot||'',batchId:c.batch.id,operator:db.settings.operator||'',note:'Endereço atualizado',fromLocation:c.oldLocation,toLocation:c.location,at:now});
    });
    p.location=p.batches.find(b=>b.location)?.location||p.location;p.updatedAt=now;
    db.audit.unshift(auditEntry('Endereços e saldos atualizados',p.description,now));db.audit=db.audit.slice(0,1000);
    if(!saveMany(['products','movements','audit'])){const idx=db.products.findIndex(x=>x.id===p.id);if(idx>=0)db.products[idx]=before;db.movements=movementBefore;restoreFromStorage(['products','movements','audit']);return;}
    currentView='movements';selectedMovementProductId='';render();
  }
  function productDetailPage(){
    const p=db.products.find(x=>x.id===selectedProductId);if(!p){currentView='inventory';return stockPage();}
    const img=p.image?`<img class="product-detail-image" id="productImagePreview" src="${p.image}" alt="Imagem de ${esc(p.description)}">`:`<div class="product-image-placeholder" id="productImagePreview">▧<span>Imagem do produto</span></div>`;
    const addressTotals={};(p.batches||[]).forEach(b=>{const a=b.location||p.location||'Sem endereço';addressTotals[a]=(addressTotals[a]||0)+num(b.qty);});
    const addressRows=Object.entries(addressTotals).sort((a,b)=>a[0].localeCompare(b[0],'pt-BR')).map(([a,q])=>`<tr><td>${esc(a)}</td><td class="numeric-cell">${fmt(q)} un.</td></tr>`).join('');
    return `${head('Detalhes do produto',p.description||'Produto sem descrição',`<button class="btn btn-secondary" data-action="cancel-product-detail">Cancelar</button><button class="btn btn-primary" data-action="save-product-detail">Salvar alterações</button>`)}
      <form id="productDetailForm" data-id="${esc(p.id)}"><input type="hidden" name="image" value="${esc(p.image||'')}"><div class="product-detail-layout"><section class="panel product-image-panel">${img}<label class="btn btn-secondary image-upload-label">Adicionar / trocar imagem<input type="file" id="productImageFile" accept="image/*" hidden></label><p class="field-hint">Imagem armazenada neste dispositivo.</p></section><section class="panel"><div class="form-grid">
        <div class="field"><label>EAN unitário *</label><div class="ean-entry"><input name="ean" required maxlength="14" inputmode="numeric" value="${esc(p.ean||'')}"><button type="button" class="btn btn-secondary btn-small ean-scan-btn" data-scan-field="ean">Ativar câmera</button></div></div>
        <div class="field"><label>SKU</label><input name="sku" maxlength="60" value="${esc(p.sku||'')}"></div>
        <div class="field full"><label>Descrição</label><input name="description" maxlength="120" value="${esc(p.description||'')}"></div>
        <div class="field"><label>Cliente</label><select name="clientId"><option value="">Selecione um cliente</option>${db.clients.map(c=>`<option value="${esc(c.id)}" ${c.id===p.clientId?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Endereço padrão</label><input value="${esc(p.location||'—')}" disabled><span class="field-hint">O endereço é controlado pelos registros de entrada e saída.</span></div>
        <div class="field"><label>EAN da caixa master</label><div class="ean-entry"><input name="masterEan" maxlength="14" inputmode="numeric" value="${esc(p.masterEan||'')}"><button type="button" class="btn btn-secondary btn-small ean-scan-btn" data-scan-field="masterEan">Ativar câmera</button></div></div>
        <div class="field"><label>Unidades por caixa master</label><input name="masterQty" type="number" min="0" step="1" value="${fmt(p.masterQty||0)}"></div>
        <div class="field"><label>Peso / conteúdo</label><input name="weight" maxlength="80" value="${esc(p.weight||'')}"></div>
        <div class="field"><label>Unidades em estoque</label><input value="${fmt(total(p))}" disabled></div>
        <div class="field full"><label>Observações</label><textarea name="notes" maxlength="500">${esc(p.notes||'')}</textarea></div>
      </div><div class="detail-stock-summary"><div><span>Saldo em unidades</span><strong>${fmt(total(p))}</strong></div><div><span>Caixas master completas</span><strong>${p.masterEan&&num(p.masterQty)>0?fmt(masterBoxes(p)):'—'}</strong></div><div><span>Unidades por caixa</span><strong>${p.masterEan&&num(p.masterQty)>0?fmt(p.masterQty):'—'}</strong></div><div><span>Unidades fora de caixa</span><strong>${p.masterEan&&num(p.masterQty)>0?fmt(masterRemainder(p)):'—'}</strong></div></div></section></div></form><section class="table-panel" style="margin-top:18px"><div class="panel-head"><h2>Saldo por endereço</h2></div><div class="table-scroll"><table><thead><tr><th>Endereço</th><th>Quantidade disponível</th></tr></thead><tbody>${addressRows||'<tr><td colspan="2">Nenhum saldo distribuído por endereço.</td></tr>'}</tbody></table></div></section>`;
  }
  function people(kind){
    const client=kind==='clients',list=db[kind],label=client?'cliente':'operador';
    const selector=client?`<section class="panel client-picker-panel"><div class="field"><label for="clientQuickSelect">Clientes cadastrados</label><select id="clientQuickSelect"><option value="">${list.length?'Selecione um cliente':'Nenhum cliente cadastrado'}</option>${list.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></div><p class="field-hint">A lista é compartilhada com os cadastros de produtos e demais áreas do Lumina.</p></section>`:'';
    return `${head(client?'Clientes':'Operadores',client?'Consulte e mantenha um cadastro único de clientes.':'Identifique quem realiza as movimentações. Os nomes não são contas de acesso.',`<button class="btn btn-primary" data-action="new-person" data-kind="${kind}">＋ Novo ${label}</button>`)}${selector}<section class="table-panel"><div class="table-scroll"><table><thead><tr><th>Nome</th><th>${client?'E-mail / contato':'Movimentações registradas'}</th><th>Ações</th></tr></thead><tbody>${list.length?list.map(x=>`<tr><td class="primary-cell">${esc(x.name)}</td><td>${client?esc(x.contact||'—'):db.movements.filter(m=>m.operator===x.name).length}</td><td><div class="row-actions"><button class="text-button" data-action="edit-person" data-kind="${kind}" data-id="${esc(x.id)}">Editar</button><button class="text-button danger" data-action="delete-person" data-kind="${kind}" data-id="${esc(x.id)}">Excluir</button></div></td></tr>`).join(''):`<tr><td colspan="3">${empty(`Nenhum ${label} cadastrado.`,`<button class="btn btn-primary" data-action="new-person" data-kind="${kind}">Novo ${label}</button>`)}</td></tr>`}</tbody></table></div></section>`;
  }
  function countPage(){return `${head('Conferência','Bipe ou digite um EAN para registrar uma entrada ou saída.')}
    <section class="panel conference-panel"><div class="field"><label for="conferenceEan">EAN</label><input id="conferenceEan" inputmode="numeric" maxlength="14" pattern="[0-9]{8,14}" placeholder="Digite ou bipe somente o EAN" autocomplete="off"></div><button class="btn btn-primary conference-camera" data-action="conference-camera">▣ Ativar câmera</button><div class="field" style="margin-top:18px"><label for="conferenceType">Operação</label><select id="conferenceType" class="control"><option value="entrada">Entrada</option><option value="saída">Saída</option></select></div><div id="conferenceProductHint" class="field-hint">Após a leitura, o Lumina identifica o produto e solicita os dados necessários.</div></section>
    <section class="table-panel" style="margin-top:18px"><div class="panel-head" style="padding:16px 18px 0;gap:12px;flex-wrap:wrap"><h2>Histórico recente</h2><span class="muted">Últimas 20 operações</span><select class="control" id="historyClientFilter"><option value="">Todos os clientes</option>${db.clients.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div><div class="table-scroll"><table><thead><tr><th>Data e hora</th><th>Descrição</th><th>SKU</th><th>EAN</th><th>Movimento</th><th>Quantidade</th><th>Endereço</th><th>Operador</th></tr></thead><tbody id="stockHistoryRows">${(()=>{const latest=db.movements.slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,20);return latest.length?stockHistoryRows(latest):`<tr><td colspan="8">${empty('Nenhuma movimentação registrada.','<button class="btn btn-primary" data-action="open-scan">Bipar um item</button>')}</td></tr>`;})()}</tbody></table></div></section>`;}
  function addPendingOperation(){const input=$('#conferenceEan');if(input)handleConferenceEan(input.value);}
  function cancelPendingOperation(index){pendingOperations.splice(index,1);render();}
  function confirmPendingOperations(){
    if(!pendingOperations.length)return;
    const simulated=new Map();
    for(const op of pendingOperations){const product=db.products.find(p=>p.id===op.productId);if(!product){alert('Um produto da lista pendente não está mais cadastrado. Revise as operações.');return;}const available=simulated.has(op.productId)?simulated.get(op.productId):total(product);if(op.type==='entrada')simulated.set(op.productId,available+op.qty);else{if(available<op.qty){alert(`Saldo insuficiente para a saída de ${product.description}. Disponível no momento da operação: ${fmt(available)} unidades.`);return;}simulated.set(op.productId,available-op.qty);}}
    const now=stamp(),records=[];
    for(const op of pendingOperations){const product=db.products.find(p=>p.id===op.productId);if(!product)continue;
      if(op.type==='entrada'){const batch={id:uid(),lot:'',qty:op.qty,expiry:'',location:product.location||''};product.batches=product.batches||[];product.batches.push(batch);records.push({id:uid(),productId:product.id,sku:product.sku,type:'entrada',qty:op.qty,delta:op.qty,batchId:batch.id,operator:db.settings.operator||'',note:'Entrada confirmada na Conferência',at:now});}
      else{const allocation=allocateByFefo(product.batches,op.qty);if(!allocation){alert(`Não foi possível separar o saldo de ${product.description}.`);return;}for(const part of allocation){part.batch.qty-=part.qty;records.push({id:uid(),productId:product.id,sku:product.sku,type:'saída',qty:part.qty,delta:-part.qty,lot:part.batch.lot||'',batchId:part.batch.id,operator:db.settings.operator||'',note:'Saída confirmada na Conferência',at:now});}}
    }
    db.movements.unshift(...records);db.audit.unshift(auditEntry('Conferência confirmada',`${records.length} lançamentos de entrada/saída`,now));db.audit=db.audit.slice(0,1000);
    if(!saveMany(['products','movements','audit'])){restoreFromStorage(['products','movements','audit']);return;}
    pendingOperations=[];render();
  }
  function auditPage(){return `${head('Auditoria por EAN','Consulte saldo, lotes, validade e informações da caixa master.')}<section class="panel audit-search-panel" data-camera-single="true"><div class="table-tools" style="padding:0 0 16px;border:0"><div class="search-wrap"><span class="search-icon">⌕</span><input id="auditSearch" data-no-ean-camera="1" inputmode="numeric" placeholder="Digite ou leia o EAN do produto ou da caixa" /><button type="button" class="btn btn-secondary ean-scan-btn" data-scan-field="auditSearch">Ativar câmera</button><button class="btn btn-primary" data-action="audit-search">Consultar</button></div></div><div id="auditResult">${empty('Informe um EAN para consultar o produto.')}</div></section><section class="table-panel" style="margin-top:18px"><div class="panel-head" style="padding:16px 18px 0"><h2>Histórico de auditoria</h2><span class="muted">${db.audit.length} registros</span></div><div class="table-scroll"><table><thead><tr><th>Data e hora</th><th>Ação</th><th>Detalhes</th></tr></thead><tbody>${db.audit.length?db.audit.slice(0,100).map(a=>`<tr><td>${dtt(a.at)}</td><td>${esc(a.action)}</td><td>${esc(a.detail||'—')}</td></tr>`).join(''):`<tr><td colspan="3">${empty('Nenhum evento registrado.')}</td></tr>`}</tbody></table></div></section>`;}
  function requestsPage(){return `${head('Solicitações','Controle operacional local de ajustes e conferências.',`<button class="btn btn-primary" data-action="new-request">＋ Nova solicitação</button>`)}<div class="notice warning"><b>Importante:</b> este fluxo é apenas um controle operacional local. Sem contas ou sincronização, os status não representam uma aprovação segura entre usuários.</div><section class="table-panel"><div class="table-scroll"><table><thead><tr><th>Data</th><th>Tipo</th><th>Produto</th><th>Solicitante</th><th>Detalhes</th><th>Status</th><th>Ações</th></tr></thead><tbody>${db.requests.length?db.requests.map(r=>`<tr><td>${dtt(r.at)}</td><td>${cap(r.type)}</td><td>${esc(productName(r.productId))}</td><td>${esc(r.operator||'—')}</td><td>${esc(r.note||'—')}</td><td><span class="tag ${r.status==='Aprovada'?'green':r.status==='Rejeitada'?'red':'amber'}">${esc(r.status)}</span></td><td>${r.status==='Pendente'?`<button class="text-button" data-action="request-status" data-status="Aprovada" data-id="${esc(r.id)}">Aprovar</button><button class="text-button danger" data-action="request-status" data-status="Rejeitada" data-id="${esc(r.id)}">Rejeitar</button>`:'—'}</td></tr>`).join(''):`<tr><td colspan="7">${empty('Nenhuma solicitação registrada.','<button class="btn btn-primary" data-action="new-request">Nova solicitação</button>')}</td></tr>`}</tbody></table></div></section>`;}
  function statsPage(){const incoming=db.movements.filter(m=>m.type==='entrada').reduce((s,m)=>s+m.qty,0),outgoing=db.movements.filter(m=>m.type==='saída').reduce((s,m)=>s+m.qty,0),adjust=db.movements.filter(m=>m.type==='transferência').length,clients={},locations={},ops={};db.products.forEach(p=>{clients[clientName(p.clientId)]=(clients[clientName(p.clientId)]||0)+total(p);(p.batches||[]).forEach(b=>{const x=b.location||p.location||'Sem localização';locations[x]=(locations[x]||0)+num(b.qty)})});db.movements.forEach(m=>ops[m.operator||'Sem operador']=(ops[m.operator||'Sem operador']||0)+1);return `${head('Estatísticas','Resumo de movimentações e distribuição do estoque.',`<label class="muted">Período <select id="statsPeriod" class="control"><option value="all">Todo o histórico</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option></select></label>`)}<div class="metric-grid"><article class="metric-card"><div class="metric-top">Unidades recebidas<span class="metric-icon icon-green">↓</span></div><div class="metric-value" id="statsIn">${fmt(incoming)}</div></article><article class="metric-card"><div class="metric-top">Unidades expedidas<span class="metric-icon icon-red">↑</span></div><div class="metric-value" id="statsOut">${fmt(outgoing)}</div></article><article class="metric-card"><div class="metric-top">Transferências registradas<span class="metric-icon icon-orange">⇄</span></div><div class="metric-value" id="statsAdjust">${adjust}</div></article><article class="metric-card"><div class="metric-top">Produtos cadastrados<span class="metric-icon icon-purple">◇</span></div><div class="metric-value">${db.products.length}</div></article></div><div class="two-col"><section class="panel"><div class="panel-head"><h2>Estoque por cliente (un.)</h2></div>${bars(clients)}</section><section class="panel"><div class="panel-head"><h2>Estoque por localização</h2></div>${bars(locations)}</section><section class="panel"><div class="panel-head"><h2>Movimentações por operador</h2></div>${bars(ops)}</section><section class="panel"><div class="panel-head"><h2>Validade dos lotes</h2></div><p>Próximos 3 meses <b>${db.products.flatMap(p=>p.batches).filter(b=>expClass(b.expiry)==='amber').length}</b></p><p>Vencidos <b>${db.products.flatMap(p=>p.batches).filter(b=>expClass(b.expiry)==='red').length}</b></p></section></div>`;}
  function updateStats(){const period=$('#statsPeriod')?.value||'all',cutoff=period==='all'?null:Date.now()-Number(period)*86400000;const list=db.movements.filter(m=>!cutoff||new Date(m.at).getTime()>=cutoff);const incoming=list.filter(m=>m.type==='entrada').reduce((sum,m)=>sum+num(m.qty),0),outgoing=list.filter(m=>m.type==='saída').reduce((sum,m)=>sum+num(m.qty),0),adjust=list.filter(m=>m.type==='transferência').length;$('#statsIn').textContent=fmt(incoming);$('#statsOut').textContent=fmt(outgoing);$('#statsAdjust').textContent=fmt(adjust);}
  function bars(data){const entries=Object.entries(data).sort((a,b)=>b[1]-a[1]).slice(0,8),max=Math.max(1,...entries.map(e=>e[1]));return entries.length?`<div class="stat-bars">${entries.map(([name,n])=>`<div class="bar-row"><span title="${esc(name)}">${esc(name.length>19?name.slice(0,18)+'…':name)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(2,n/max*100)}%"></div></div><b>${fmt(n)}</b></div>`).join('')}</div>`:empty('Sem dados para exibir.');}
  function backupPage(){let usage='Indisponível';try{usage=`${(Object.keys(localStorage).reduce((s,k)=>s+k.length+localStorage.getItem(k).length,0)/1024).toFixed(1)} KB estimados`;}catch(_){}return `${head('Backup e dados','Exporte uma cópia completa ou restaure seus dados neste navegador.')}<div class="two-col"><section class="panel"><div class="panel-head"><h2>Exportar e restaurar</h2></div><p class="muted">O backup inclui produtos, lotes, clientes, operadores, movimentações, solicitações, configurações, auditoria e conferências.</p><div class="footer-actions"><button class="btn btn-primary" data-action="backup-export">↓ Exportar backup JSON</button><button class="btn btn-secondary" data-action="backup-restore">↑ Restaurar backup JSON</button></div><hr style="border:0;border-top:1px solid var(--line);margin:20px 0"><h3 style="font:700 13px Manrope">Exportação CSV</h3><div class="footer-actions"><button class="btn btn-secondary" data-action="export-inventory">Inventário CSV</button><button class="btn btn-secondary" data-action="export-movements">Histórico CSV</button></div></section><section class="panel"><div class="panel-head"><h2>Armazenamento local</h2></div><div class="metric-value" style="font-size:20px">${usage}</div><p class="muted">Os dados são armazenados neste navegador e permanecem disponíveis neste dispositivo.</p><div class="notice warning">Este navegador é o único local de armazenamento. Exporte backups periódicos para transferir ou proteger seus dados.</div></section><section class="danger-zone" style="grid-column:1/-1"><h3>Zona de risco</h3><p>Apagar todos os dados remove permanentemente os registros Lumina deste navegador. A ação não pode ser desfeita sem backup.</p><button class="btn btn-danger" data-action="clear-data">Apagar todos os dados</button></section></div>`;}
  function modal(title,body,buttons='',wide=false){$('#modalRoot').innerHTML=`<div class="modal-backdrop" data-action="backdrop-close"><section class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><h2>${esc(title)}</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="Fechar">×</button></div><div class="modal-body">${body}</div>${buttons?`<div class="modal-foot">${buttons}</div>`:''}</section></div>`;ensureEanCameraButtons($('#modalRoot'));const focus=$('#modalRoot input');if(focus)focus.focus();}
  function closeModal(){$('#modalRoot').innerHTML='';}
  function openProduct(id='',options={}){
    const p=db.products.find(x=>x.id===id);
    const body=`<form id="productForm" data-id="${esc(p?.id||'')}" data-from-count="${options.fromCount?'1':'0'}">
      <div class="form-grid">
        <div class="field full"><label>EAN *</label><div class="ean-entry"><input name="ean" inputmode="numeric" maxlength="14" required value="${esc(options.ean||p?.ean||'')}" autocomplete="off"><button type="button" class="btn btn-secondary btn-small ean-scan-btn" data-scan-field="ean">Ativar câmera</button></div><span class="field-hint" id="eanLookupStatus">Ao informar o EAN, o Lumina consulta os dados públicos disponíveis automaticamente.</span></div>
        <div class="field"><label>SKU</label><input name="sku" maxlength="60" value="${esc(p?.sku||'')}"></div>
        <div class="field"><label>Descrição do produto</label><input name="description" maxlength="120" value="${esc(p?.description||'')}"></div>
        <div class="field"><label>Peso / conteúdo</label><input name="weight" maxlength="80" placeholder="Ex.: 500 g" value="${esc(p?.weight||'')}"></div>
        <div class="field"><label>EAN da caixa master</label><div class="ean-entry"><input name="masterEan" maxlength="14" inputmode="numeric" value="${esc(p?.masterEan||'')}"><button type="button" class="btn btn-secondary btn-small ean-scan-btn" data-scan-field="masterEan">Ativar câmera</button></div></div>
        <div class="field"><label>Unidades por caixa master</label><input name="masterQty" type="number" min="0" step="1" value="${fmt(p?.masterQty||0)}"></div>
        <div class="field"><label>Cliente</label><div class="client-select-row"><select name="clientId"><option value="">Selecione um cliente</option>${db.clients.map(c=>`<option value="${esc(c.id)}" ${c.id===p?.clientId?'selected':''}>${esc(c.name)}</option>`).join('')}</select><button type="button" class="btn btn-secondary btn-small" data-action="quick-new-client">Novo cliente</button></div></div>
        <div class="field full"><label>Endereço padrão</label>${addressPicker('location',p?.location||'',!!(p?.location&&!validAddress(p.location)),legacyAddresses())}<span class="field-hint">Novo padrão: R01-A-01-0 (Rua, lado, posição e andar).</span></div>
        <div class="field"><label>Quantidade a acrescentar</label><input name="addQty" type="number" min="0" step="1" value="${options.addQty??(options.fromCount?'1':'')}" placeholder="0"></div>
        <div class="field"><label>Lote</label><input name="lot" maxlength="80" value=""></div>
        <div class="field"><label>Data de validade</label><input name="expiry" type="date"></div>
      </div></form>`;
    modal(p?'Editar produto':'Cadastro de produto',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-product">Salvar produto</button>`);
    if(options.ean)lookupProductMetadata(options.ean);
  }
  function saveProductDetail(){
    const form=$('#productDetailForm');if(!form||!form.reportValidity())return;
    const data=new FormData(form),p=db.products.find(x=>x.id===form.dataset.id);if(!p)return;
    const ean=String(data.get('ean')||'').trim(),masterEan=String(data.get('masterEan')||'').trim(),masterQty=num(data.get('masterQty')),location=p.location||'';
    if(!/^\d{8,14}$/.test(ean)){alert('Informe um EAN unitário válido com 8 a 14 dígitos.');return;}
    if(ean!==p.ean&&!uniqueEan(ean,p.id)){alert('Este EAN já está cadastrado em outro produto.');return;}
    if(masterEan&&!/^\d{8,14}$/.test(masterEan)){alert('O EAN da caixa master deve ter de 8 a 14 dígitos.');return;}
    if(masterEan===ean){alert('O EAN da caixa master deve ser diferente do EAN unitário.');return;}
    if(masterEan&&masterEan!==p.masterEan&&!uniqueEan(masterEan,p.id)){alert('Este EAN master já está cadastrado em outro produto.');return;}
    if(!Number.isInteger(masterQty)||masterQty<0){alert('Unidades por caixa master deve ser um inteiro igual ou maior que zero.');return;}
    if(masterEan&&!masterQty){alert('Informe quantas unidades existem em cada caixa master.');return;}
    // O endereço nesta ficha é somente leitura; endereços legados existentes são preservados.
    const clientId=String(data.get('clientId')||'');if(clientId&&!db.clients.some(c=>c.id===clientId)){alert('Selecione um cliente válido.');return;}
    Object.assign(p,{updatedAt:stamp(),ean,sku:String(data.get('sku')||'').trim(),description:String(data.get('description')||'').trim(),clientId,location,masterEan,masterQty,weight:String(data.get('weight')||'').trim(),notes:String(data.get('notes')||'').trim(),image:String(data.get('image')||'')});
    if(!persist('products','Produto atualizado',`${p.description} · EAN ${p.ean}`))return;
    currentView='inventory';selectedProductId='';render();
  }
  // Endereço estruturado: R01-A-01-0 = Rua 01, lado A, posição 01, andar 0.
  function parseAddress(value){const m=/^R(0[1-9]|1[0-6])-([AB])-(0[1-9]|[1-3][0-9]|40)-([0-4])$/.exec(String(value||'').trim().toUpperCase());return m?{street:Number(m[1]),side:m[2],position:Number(m[3]),floor:Number(m[4])}:null;}
  function validAddress(value){return !!parseAddress(value);}
  function buildAddress(street,side,position,floor){if(!street||!side||!position||floor===''||floor===null||floor===undefined)return '';const value=`R${String(street).padStart(2,'0')}-${side}-${String(position).padStart(2,'0')}-${floor}`;return validAddress(value)?value:'';}
  function legacyAddresses(){return [...new Set(db.products.flatMap(p=>[p.location,...(p.batches||[]).map(b=>b.location)].filter(v=>v&&!validAddress(v)).map(v=>String(v).trim().toUpperCase())))].sort();}
  function addressPicker(prefix,current='',allowLegacy=false,legacyValues=[]){
    const parsed=parseAddress(current),legacyList=[...new Set([...(legacyValues||[]),...(current&&!parsed?[current]:[])].filter(Boolean).map(v=>String(v).trim().toUpperCase()))];
    const opts=(start,end,selected,label)=>`<option value="">${label}</option>${Array.from({length:end-start+1},(_,i)=>start+i).map(n=>`<option value="${n}" ${n===selected?'selected':''}>${String(n).padStart(2,'0')}</option>`).join('')}`;
    return `<div class="address-picker" data-address-picker="${esc(prefix)}">
      <label>Rua<select name="${esc(prefix)}Street"><option value="">Selecione</option>${Array.from({length:16},(_,i)=>i+1).map(n=>`<option value="${n}" ${n===parsed?.street?'selected':''}>Rua ${String(n).padStart(2,'0')}</option>`).join('')}</select></label>
      <label>Lado<select name="${esc(prefix)}Side"><option value="">Selecione</option><option value="A" ${parsed?.side==='A'?'selected':''}>A</option><option value="B" ${parsed?.side==='B'?'selected':''}>B</option></select></label>
      <label>Posição<select name="${esc(prefix)}Position">${opts(1,40,parsed?.position,'Selecione')}</select></label>
      <label>Andar<select name="${esc(prefix)}Floor"><option value="">Selecione</option>${Array.from({length:5},(_,i)=>`<option value="${i}" ${i===parsed?.floor?'selected':''}>${i}</option>`).join('')}</select></label>
      ${allowLegacy&&legacyList.length?`<label class="address-legacy">Endereço antigo<select name="${esc(prefix)}Legacy"><option value="" ${parsed?'selected':''}>Usar novo endereço</option>${legacyList.map(v=>`<option value="${esc(v)}" ${v===String(current||'').toUpperCase()&&!parsed?'selected':''}>${esc(v)} · legado</option>`).join('')}</select></label>`:''}
      <span class="field-hint address-preview" data-address-preview="${esc(prefix)}">${parsed?`Endereço selecionado: ${esc(current)}`:'Selecione rua, lado, posição e andar.'}</span>
    </div>`;
  }
  function addressSelectionStarted(root,prefix){return ['Street','Side','Position','Floor'].some(part=>root.querySelector(`[name="${prefix}${part}"]`)?.value);}
  function readAddress(root,prefix){
    const get=s=>root.querySelector(`[name="${prefix}${s}"]`)?.value??'';
    const street=get('Street'),side=get('Side'),position=get('Position'),floor=get('Floor');
    const any=[street,side,position,floor].some(v=>v!=='');
    if(street&&side&&position&&floor!=='')return buildAddress(street,side,position,floor);
    if(any)return '';
    return String(get('Legacy')||'').trim().toUpperCase();
  }
  function updateAddressPreview(root){const boxes=[...(root.matches?.('[data-address-picker]')?[root]:[]),...root.querySelectorAll('[data-address-picker]')];boxes.forEach(box=>{const prefix=box.dataset.addressPicker,preview=box.querySelector('[data-address-preview]'),address=readAddress(box,prefix);if(preview)preview.textContent=address?`Endereço selecionado: ${address}`:'Selecione rua, lado, posição e andar.';});}
  function openTransfer(productId=''){
    if(!db.products.length){alert('Cadastre um produto antes de transferir estoque.');return;}
    const selected=db.products.find(p=>p.id===productId);
    const body=`<form id="movementForm"><div class="form-grid">
      <div class="field full"><label>Produto *</label><select name="productId" required><option value="">Selecione um produto</option>${db.products.map(p=>`<option value="${esc(p.id)}" ${p.id===productId?'selected':''}>${esc(p.description)} · ${esc(p.sku||'sem SKU')} · ${fmt(total(p))} un.</option>`).join('')}</select></div>
      <div class="field full"><span class="field-label">Endereço de origem *</span>${addressPicker('fromLocation',selected?.batches?.find(b=>num(b.qty)>0)?.location||selected?.location||'',true,[...new Set((selected?.batches||[]).filter(b=>num(b.qty)>0).map(b=>String(b.location||selected.location||'').toUpperCase()).filter(v=>v&&!validAddress(v)))])}<span class="field-hint" id="transferAvailable">Selecione o endereço de origem para consultar o saldo disponível.</span></div>
      <div class="field full"><span class="field-label">Endereço de destino *</span>${addressPicker('toLocation','',false,[])}</div>
      <div class="field"><label>Quantidade *</label><input name="qty" type="number" min="1" step="1" required></div>
      <div class="field"><label>Operador</label><select name="operator"><option value="">Não identificado</option>${db.operators.map(o=>`<option ${o.name===db.settings.operator?'selected':''}>${esc(o.name)}</option>`).join('')}</select></div>
      <div class="field full"><label>Observações</label><textarea name="note" maxlength="250"></textarea></div>
    </div></form>`;
    modal('Transferir estoque entre endereços',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-movement">Confirmar transferência</button>`,true);
    if(selected){const select=$('#movementForm [name="fromLocationStreet"]')||$('#movementForm [name="fromLocationLegacy"]');select?.dispatchEvent(new Event('change',{bubbles:true}));}
  }
  function openPerson(kind,id=''){const client=kind==='clients',item=db[kind].find(x=>x.id===id),body=`<form id="personForm" data-kind="${kind}" data-id="${esc(id)}"><div class="field"><label>Nome *</label><input name="name" required maxlength="100" value="${esc(item?.name||'')}"></div>${client?`<div class="field" style="margin-top:13px"><label>E-mail ou contato</label><input name="contact" maxlength="120" value="${esc(item?.contact||'')}"></div>`:''}</form>`;modal(`${item?'Editar':'Novo'} ${client?'cliente':'operador'}`,body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-person">Salvar</button>`);}
  function handleConferenceEan(raw){const code=String(raw||'').trim().replace(/\s/g,'');if(!/^\d{8,14}$/.test(code)){alert('Informe um EAN válido de 8 a 14 dígitos.');return;}const found=findEan(code);if(!found){openUnknownEan(code);return;}openScanOperation(found.product,found.master,$('#conferenceType')?.value||'entrada',code);}
  function openScanOperation(product,isMaster,type,code=''){
    const qtyDefault=1,addrDefault=type==='saída'?(product.batches||[]).find(b=>num(b.qty)>0)?.location||product.location||'':(validAddress(product.location)?product.location:'');
    const oldLocations=[...new Set((product.batches||[]).filter(b=>num(b.qty)>0).map(b=>String(b.location||product.location||'').trim().toUpperCase()).filter(v=>v&&!validAddress(v)))];
    const body=`<form id="scanOperationForm" data-id="${esc(product.id)}" data-type="${esc(type)}" data-multiplier="${isMaster?num(product.masterQty):1}" data-code="${esc(code)}"><p><b>${esc(product.description)}</b><br><span class="muted">${isMaster?'Caixa master':'Produto unitário'} · EAN ${esc(isMaster?product.masterEan:product.ean)}</span></p><div class="form-grid"><div class="field"><label>Quantidade</label><input name="qty" type="number" min="1" step="1" value="${qtyDefault}" required></div><div class="field"><label>Lote</label><input name="lot" maxlength="80"></div><div class="field"><label>Validade</label><input name="expiry" type="date"></div><div class="field full"><span class="field-label">Endereço ${type==='entrada'?'de destino':'de retirada'} *</span>${addressPicker('location',addrDefault,type==='saída',oldLocations)}</div></div></form>`;
    modal(type==='entrada'?'Registrar entrada':'Registrar saída',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-scan-operation">Confirmar</button>`);
  }
  function saveScanOperation(){
    const f=$('#scanOperationForm');
    if(!f||!f.reportValidity())return;
    const d=new FormData(f),p=db.products.find(x=>x.id===f.dataset.id),qty=num(d.get('qty'));
    const type=f.dataset.type,lot=String(d.get('lot')||'').trim(),expiry=String(d.get('expiry')||''),location=readAddress(f,'location');
    if(!p||!Number.isInteger(qty)||qty<1){alert('Informe uma quantidade inteira maior que zero.');return;}
    if(!location||(type==='entrada'&&!validAddress(location))){alert('Selecione Rua, Lado, Posição e Andar para registrar novas unidades.');return;}
    if(expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry)){alert('Informe uma data de validade válida.');return;}
    const multiplier=num(f.dataset.multiplier)||1,units=qty*multiplier;
    if(!Number.isSafeInteger(units)||units<1){alert('A quantidade por caixa master não está configurada corretamente.');return;}
    p.batches=p.batches||[];
    const now=stamp(),operator=db.settings.operator||'',records=[];
    if(type==='entrada'){
      let batch=p.batches.find(b=>(b.lot||'')===lot&&(b.expiry||'')===expiry&&String(b.location||p.location||'').toUpperCase()===location);
      if(!batch){batch={id:uid(),lot,expiry,qty:0,location};p.batches.push(batch);}
      batch.qty=num(batch.qty)+units;
      records.push({id:uid(),productId:p.id,sku:p.sku,type:'entrada',qty:units,delta:units,lot:batch.lot||'',batchId:batch.id,location,operator,at:now,note:'Entrada por EAN'});
    }else if(type==='saída'){
      const candidates=p.batches.filter(b=>(!lot||(b.lot||'')===lot)&&(!expiry||(b.expiry||'')===expiry)&&String(b.location||p.location||'').toUpperCase()===location&&num(b.qty)>0)
        .sort((a,b)=>String(a.expiry||'9999-12-31').localeCompare(String(b.expiry||'9999-12-31'))||String(a.lot||'').localeCompare(String(b.lot||'')));
      const available=candidates.reduce((sum,b)=>sum+num(b.qty),0);
      if(available<units){alert(`Saldo insuficiente no endereço ${location}${lot?` para o lote ${lot}`:''}. Disponível: ${fmt(available)} unidades.`);return;}
      let remaining=units;
      for(const batch of candidates){
        if(!remaining)break;
        const take=Math.min(num(batch.qty),remaining);
        if(take<=0)continue;
        batch.qty=num(batch.qty)-take;remaining-=take;
        records.push({id:uid(),productId:p.id,sku:p.sku,type:'saída',qty:take,delta:-take,lot:batch.lot||'',batchId:batch.id,location,operator,at:now,note:'Saída por EAN · baixa FEFO'});
      }
      if(remaining){alert('Não foi possível separar todo o saldo. Nenhuma movimentação foi salva.');return;}
    }else{alert('Tipo de operação inválido.');return;}
    p.updatedAt=now;
    db.movements.unshift(...records);
    db.audit.unshift(auditEntry(type==='entrada'?'Entrada por EAN':'Saída por EAN',`${p.description} · ${units} un. · ${location}${type==='saída'?' · FEFO':''}`,now));
    db.audit=db.audit.slice(0,1000);
    if(!saveMany(['products','movements','audit'])){restoreFromStorage(['products','movements','audit']);return;}
    closeModal();const input=$('#conferenceEan');if(input){input.value='';input.focus();}render();
  }
  function openUnknownEan(code){const body=`<p>O EAN <b>${esc(code)}</b> ainda não está cadastrado. Ele identifica:</p><div class="form-grid"><button type="button" class="btn btn-secondary" data-action="register-unit" data-ean="${esc(code)}">Produto unitário</button><button type="button" class="btn btn-secondary" data-action="register-master" data-ean="${esc(code)}">Caixa master</button></div>`;modal('Cadastrar novo EAN',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button>`);}
  function openUnitRegistration(code){const body=`<form id="unitRegisterForm" data-ean="${esc(code)}"><div class="form-grid"><div class="field"><label>EAN unitário</label><input value="${esc(code)}" disabled></div><div class="field"><label>SKU</label><input name="sku"></div><div class="field full"><label>Descrição</label><input name="description"></div><div class="field"><label>EAN da caixa master</label><input name="masterEan" inputmode="numeric"></div><div class="field"><label>Quantidade na caixa master</label><input name="masterQty" type="number" min="1" step="1"></div><div class="field"><label>Cliente</label><select name="clientId"><option value="">Selecione</option>${db.clients.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div><div class="field"><label>Peso</label><input name="weight"></div></div></form>`;modal('Cadastro de produto unitário',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-unit-registration">Salvar cadastro</button>`,true);}
  function openMasterRegistration(code){const body=`<form id="masterRegisterForm" data-ean="${esc(code)}"><div class="form-grid"><div class="field"><label>EAN caixa master</label><input value="${esc(code)}" disabled></div><div class="field"><label>EAN unitário vinculado *</label><input name="unitEan" inputmode="numeric" required></div><div class="field"><label>Quantidade em cada caixa *</label><input name="masterQty" type="number" min="1" step="1" value="1" required></div></div></form>`;modal('Cadastro de caixa master',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-master-registration">Salvar vínculo</button>`);}
  function saveUnitRegistration(){const f=$('#unitRegisterForm');if(!f||!f.reportValidity())return;const d=new FormData(f),ean=f.dataset.ean,masterEan=String(d.get('masterEan')||'').trim(),masterQty=num(d.get('masterQty'));if(!uniqueEan(ean)|| (masterEan&&!uniqueEan(masterEan))){alert('EAN já cadastrado.');return;}if(masterEan&&!/^\d{8,14}$/.test(masterEan)){alert('EAN master inválido.');return;}if(masterEan&&(!Number.isInteger(masterQty)||masterQty<1)){alert('Informe quantidade válida por caixa master.');return;}const item={id:uid(),ean,sku:String(d.get('sku')||'').trim(),description:String(d.get('description')||'').trim()||`Produto ${ean}`,masterEan,masterQty,clientId:String(d.get('clientId')||''),weight:String(d.get('weight')||'').trim(),location:'',batches:[],createdAt:stamp(),updatedAt:stamp(),unit:'un.',minStock:0};db.products.unshift(item);if(!persist('products','Produto cadastrado',`${item.description} · ${ean}`))return;closeModal();alert('Produto cadastrado. Agora bipe novamente o EAN para registrar a entrada ou saída.');render();}
  function saveMasterRegistration(){const f=$('#masterRegisterForm');if(!f||!f.reportValidity())return;const d=new FormData(f),unitEan=String(d.get('unitEan')||'').trim(),qty=num(d.get('masterQty')),p=db.products.find(x=>x.ean===unitEan);if(!p){alert('EAN unitário não cadastrado. Cadastre primeiro o produto unitário.');return;}if(!/^\d{8,14}$/.test(unitEan)||!Number.isInteger(qty)||qty<1||!uniqueEan(f.dataset.ean,p.id)){alert('Confira os EANs e a quantidade por caixa.');return;}p.masterEan=f.dataset.ean;p.masterQty=qty;p.updatedAt=stamp();if(!persist('products','Caixa master vinculada',`${p.description} · ${p.masterEan}`))return;closeModal();alert('Caixa master vinculada. Agora bipe novamente o EAN para movimentar o estoque.');render();}
  function openScan(target=null){
    if($('#scannerOverlay'))closeScanner();
    scanTarget=target;
    const overlay=document.createElement('div');overlay.id='scannerOverlay';overlay.className='scanner-overlay';
    overlay.innerHTML=`<section class="scanner-dialog" role="dialog" aria-modal="true" aria-label="Leitura de código de barras"><div class="modal-head"><h2>Leitura de código de barras</h2><button type="button" class="modal-close" data-action="close-scan" aria-label="Fechar">×</button></div><div class="modal-body"><div class="field"><label>Digite ou bipe um EAN</label><div class="ean-entry"><input id="scanInput" inputmode="numeric" placeholder="EAN unitário ou caixa master" autocomplete="off"><button class="btn btn-primary" data-action="lookup-scan">Usar código</button></div><span class="field-hint">Decodificação EAN-13/EAN-8/UPC-A local e offline. A câmera exige HTTPS e permissão do navegador. Leitores USB/Bluetooth e digitação também são aceitos.</span></div><div class="video-wrap" id="videoWrap" hidden><video id="scanVideo" autoplay muted playsinline></video><div class="scan-reticle" aria-hidden="true"><span></span></div></div><div class="footer-actions" style="margin-top:12px"><button class="btn btn-secondary" data-action="camera-start">◎ Iniciar câmera</button><button class="btn btn-secondary" data-action="camera-stop">Parar câmera</button></div><div id="scanResult" aria-live="polite"><div class="notice">Aponte a câmera para um código EAN-13 ou EAN-8. A leitura é processada neste dispositivo, sem enviar imagens ou códigos para servidores.</div></div></div></section>`;
    document.body.appendChild(overlay);$('#scanInput').focus();
    // A chamada direta mantém o getUserMedia dentro do gesto do toque no botão Câmera.
    startCamera();
  }
  function closeScanner(){stopCamera();$('#scannerOverlay')?.remove();scanTarget=null;}
  function findEan(code){const value=String(code||'').trim();if(!value)return null;const candidates=[value,value.length===12?`0${value}`:'',value.length===13&&value[0]==='0'?value.slice(1):''].filter(Boolean);const p=db.products.find(x=>candidates.includes(x.ean)||candidates.includes(x.masterEan));return p?{product:p,master:p.masterEan===value&&p.masterEan!==p.ean}:null;}
  function lookup(code,target='#scanResult'){const found=findEan(code),el=$(target);if(!found){el.innerHTML=`<div class="notice warning">EAN <b>${esc(code)}</b> não cadastrado. Cadastre um produto ou verifique o código.</div>`;db.audit.unshift(auditEntry('Consulta EAN',`${String(code||'').trim()} · não encontrado`));db.audit=db.audit.slice(0,1000);save('audit');return null;}const {product:p,master}=found;db.audit.unshift(auditEntry('Consulta EAN',`${String(code||'').trim()} · ${p.description}`));db.audit=db.audit.slice(0,1000);save('audit');el.innerHTML=`<div class="scan-result"><div class="scan-result-code">${esc(code)}</div><h3>${esc(p.description)}</h3><div class="scan-result-address">${esc((p.batches||[]).find(b=>num(b.qty)>0)?.location||p.location||'Sem endereço')}</div><p>Cliente: <b>${esc(clientName(p.clientId))}</b> · SKU: <b>${esc(p.sku||'—')}</b></p><p>EAN unitário: ${esc(p.ean||'—')} ${master?`· Caixa master: ${esc(p.masterEan)} (${fmt(p.masterQty)} un.)`:''}</p><p>Saldo disponível: <b>${fmt(total(p))} unidades</b></p>${(p.batches||[]).map(b=>`<p>Lote ${esc(b.lot||'—')} · ${fmt(b.qty)} un. · Validade ${dt(b.expiry)} · ${esc(b.location||p.location||'—')}</p>`).join('')||'<p>Sem lotes cadastrados.</p>'}<button class="btn btn-primary" data-action="scan-movement" data-id="${esc(p.id)}" data-master="${master?'1':'0'}">Transferir entre endereços</button></div>`;return found;}
  let cameraStream=null,cameraTimer=null,scanTarget=null,cameraBusy=false,cameraLastCode="",cameraLastAt=0,countDraft=null;
  function scanTone(known=true){
    if(!$('#scanSound')?.checked)return;
    try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=new C(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.type='sine';osc.frequency.value=known?880:260;gain.gain.value=.08;osc.connect(gain);gain.connect(ctx.destination);osc.start();ctx.resume?.();osc.stop(ctx.currentTime+(known?.09:.22));osc.onended=()=>ctx.close();}catch(_){}
  }
  async function lookupProductMetadata(code){
    const form=$('#productForm');if(!form)return;
    const ean=String(code||'').trim(),status=$('#eanLookupStatus');
    if(!/^\d{8,14}$/.test(ean))return;
    const existing=findEan(ean);
    if(existing){const p=existing.product;for(const [field,value] of Object.entries({description:p.description,category:p.category,weight:p.weight,sku:p.sku,clientId:p.clientId})){const input=form.elements[field];if(input&&!input.value&&value)input.value=value;}if(status)status.textContent='Produto já cadastrado no Lumina. Dados locais carregados.';return;}
    if(status)status.textContent='Consultando base pública de produtos…';
    try{
      const response=await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(ean)}.json?fields=product_name,product_name_pt,quantity,categories,categories_tags`,{headers:{Accept:'application/json'}});
      if(!response.ok)throw new Error('Consulta indisponível');
      const payload=await response.json(),product=payload?.product;
      if(payload?.status!==1||!product){if(status)status.textContent='EAN não encontrado na base pública. Preencha os dados manualmente.';return;}
      const values={description:product.product_name_pt||product.product_name||'',weight:product.quantity||'',category:(product.categories||'').split(',')[0].trim()};
      for(const [field,value] of Object.entries(values)){const input=form.elements[field];if(input&&!input.value&&value)input.value=value;}
      if(status)status.textContent='Dados públicos encontrados. Confira e complete as informações antes de salvar.';
    }catch(_){if(status)status.textContent='Não foi possível consultar a base pública agora. Os campos continuam disponíveis para preenchimento manual.';}
  }
  function quickCreateClient(){
    const name=prompt('Nome do novo cliente:');if(!name||!name.trim())return;
    const clean=name.trim();if(db.clients.some(c=>c.name.toLowerCase()===clean.toLowerCase())){alert('Esse cliente já está cadastrado. Selecione-o na lista.');return;}
    const item={id:uid(),name:clean,contact:''};db.clients.unshift(item);
    if(!persist('clients','Cliente cadastrado',clean))return;
    const select=$('#productForm [name="clientId"]');if(select){select.innerHTML='<option value="">Selecione um cliente</option>'+db.clients.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');select.value=item.id;}
  }
  function addStockFromScan(product,quantity){
    const now=stamp(),batch={id:uid(),lot:'',qty:quantity,expiry:'',location:product.location||''};
    product.batches=product.batches||[];product.batches.push(batch);
    db.movements.unshift({id:uid(),productId:product.id,sku:product.sku,type:'entrada',qty:quantity,delta:quantity,lot:'',batchId:batch.id,operator:db.settings.operator||'',note:'Entrada automática por leitura EAN',at:now});
    db.audit.unshift(auditEntry('Entrada automática por EAN',`${product.description} · +${fmt(quantity)} unidades`,now));db.audit=db.audit.slice(0,1000);
    if(!saveMany(['products','movements','audit'])){restoreFromStorage(['products','movements','audit']);return false;}
    scanTone(true);const status=$('#productScanStatus');if(status){status.className='scan-inline-status success';status.textContent=`${product.description}: +${fmt(quantity)} unidades adicionadas.`;}updateInventory();return true;
  }
  function processProductScan(raw,fromCamera=false){
    const code=String(raw||'').trim().replace(/\s/g,'');
    if(!/^\d{8,14}$/.test(code)){if(!fromCamera)alert('Informe um EAN válido com 8 a 14 dígitos.');scanTone(false);return false;}
    const multiplier=num($('#scanMultiplier')?.value||1);
    if(!Number.isInteger(multiplier)||multiplier<1){alert('A quantidade por leitura deve ser um inteiro maior que zero.');return false;}
    const found=findEan(code);
    if(found){const quantity=multiplier*(found.master?num(found.product.masterQty):1);if(!Number.isInteger(quantity)||quantity<1){alert('A conversão da caixa master não está configurada como número inteiro positivo.');return false;}if(addStockFromScan(found.product,quantity)){const input=$('#prodScanInput');if(input){input.value='';input.focus();}const status=$('#scanResult');if(status)status.textContent=`${found.product.description}: +${fmt(quantity)} unidades.`;}return true;}
    scanTone(false);
    if(fromCamera)closeScanner();else if($('#scannerOverlay'))closeScanner();
    openProduct('',{ean:code,addQty:multiplier});return true;
  }
  function applyScannedCode(raw,fromCamera=false){
    const code=String(raw||'').trim();
    if(!/^\d{8,14}$/.test(code)){const out=$('#scanResult');if(out)out.innerHTML='<div class="notice warning">Código inválido. Informe um EAN/GTIN com 8 a 14 dígitos.</div>';return false;}
    if(scanTarget&&typeof scanTarget==='object'&&scanTarget.productsMode){
      const found=findEan(code);
      if(!found){scanTone(false);closeScanner();openProduct('',{ean:code,addQty:num($('#scanMultiplier')?.value||1)});return true;}
      const multiplier=num($('#scanMultiplier')?.value||1),quantity=multiplier*(found.master?num(found.product.masterQty):1);
      if(!Number.isInteger(multiplier)||multiplier<1||!Number.isInteger(quantity)||quantity<1){cameraMessage('Confira a quantidade por leitura e a conversão da caixa master.',true);return false;}
      if(addStockFromScan(found.product,quantity)){cameraMessage(`${found.product.description}: +${fmt(quantity)} unidades. Continue bipando.`,false,true);const scanInput=$('#scanInput');if(scanInput){scanInput.value='';scanInput.focus();}}
      return true;
    }
    if(scanTarget&&typeof scanTarget==='object'&&scanTarget.conferenceMode){closeScanner();handleConferenceEan(code);return true;}
    if(scanTarget&&typeof scanTarget==='object'&&scanTarget.countMode){
      const found=findEan(code),out=$('#scanResult');
      if(!found){
        countDraft=captureCountDraft();
        closeScanner();
        if(confirm(`O EAN ${code} não está cadastrado. Deseja cadastrar este produto agora e incluí-lo na conferência?`)){
          openProduct('',{fromCount:true,ean:code});
        }else{
          openCount(countDraft);
        }
        return true;
      }
      const input=$(`.count-qty[data-id="${CSS.escape(found.product.id)}"]`);
      if(!input){if(out)out.innerHTML='<div class="notice warning">Produto não está nesta conferência.</div>';return false;}
      const increment=found.master?num(found.product.masterQty):1;
      input.value=String(num(input.value)+increment);
      input.dispatchEvent(new Event('change',{bubbles:true}));
      input.closest('tr')?.scrollIntoView({block:'nearest'});
      if(out)out.innerHTML=`<div class="notice"><b>${esc(found.product.description||found.product.ean)}</b> · +${fmt(increment)} contado(s). Total físico: <b>${fmt(input.value)}</b>. Continue bipando.</div>`;
      const scanInput=$('#scanInput');if(scanInput){scanInput.value='';scanInput.focus();}
      if(fromCamera){const result=$('#scanResult');if(result)result.dataset.lastScan=code;}
      return true;
    }
    if(scanTarget&&scanTarget.nodeType===1){const target=scanTarget;target.value=code;target.dispatchEvent(new Event('input',{bubbles:true}));target.dispatchEvent(new Event('change',{bubbles:true}));if(target.id==='auditSearch')auditLookup(code);closeScanner();target.focus?.();return true;}
    if(scanTarget&&typeof scanTarget==='object'&&scanTarget.countProduct){const found=findEan(code);if(!found||found.product.id!==scanTarget.countProduct){alert('O EAN lido não corresponde ao produto selecionado.');return false;}const input=$(`.count-qty[data-id="${CSS.escape(found.product.id)}"]`);if(input)input.focus();closeScanner();return true;}
    lookup(code);const scanInput=$('#scanInput');if(scanInput){scanInput.value='';scanInput.focus();}return true;
  }
  function cameraMessage(message, warning=false, success=false){
    const out=$('#scanResult');
    if(out)out.innerHTML=`<div class="notice ${warning?'warning':success?'success':''}" role="status">${esc(message)}</div>`;
  }
  async function startCamera(){
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
      cameraMessage('O navegador bloqueou o acesso à câmera. Abra o Lumina por HTTPS (ou localhost), não por arquivo local ou endereço HTTP. Se estiver em um navegador interno de outro aplicativo, abra no Chrome ou Safari.',true);
      return;
    }
    if(!window.LuminaEANDecoder?.decode){
      cameraMessage('O módulo de leitura não foi carregado. Atualize os arquivos do Lumina e recarregue a página.',true);
      return;
    }
    if(cameraStream)return;
    const startButton=$('#scannerOverlay [data-action="camera-start"]');
    if(startButton){startButton.disabled=true;startButton.textContent='Abrindo câmera…';}
    cameraMessage('Solicitando permissão da câmera…');
    try{
      let stream;
      try{
        stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
      }catch(firstError){
        if(firstError.name==='NotAllowedError'||firstError.name==='PermissionDeniedError'||firstError.name==='SecurityError')throw firstError;
        stream=await navigator.mediaDevices.getUserMedia({audio:false,video:true});
      }
      cameraStream=stream;
      const video=$('#scanVideo'),wrap=$('#videoWrap');
      if(!video||!wrap)throw new Error('A área de visualização da câmera não foi encontrada.');
      wrap.hidden=false;video.setAttribute('playsinline','');video.setAttribute('webkit-playsinline','');video.playsInline=true;video.muted=true;video.autoplay=true;video.srcObject=stream;
      if(video.readyState<2){
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(new Error('A câmera abriu, mas não enviou imagem. Verifique se outro aplicativo está usando a câmera.')),10000);
          video.addEventListener('loadedmetadata',()=>{clearTimeout(timer);resolve();},{once:true});
          video.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Não foi possível carregar a imagem da câmera.'));},{once:true});
        });
      }
      await video.play();
      if(!video.videoWidth||!video.videoHeight)await new Promise(resolve=>video.addEventListener('loadeddata',resolve,{once:true}));
      let nativeDetector=null;
      if('BarcodeDetector' in window){
        try{
          const wanted=['ean_13','ean_8','upc_a','upc_e'];
          const supported=typeof BarcodeDetector.getSupportedFormats==='function'?await BarcodeDetector.getSupportedFormats():wanted;
          const formats=wanted.filter(x=>supported.includes(x));
          if(formats.length)nativeDetector=new BarcodeDetector({formats});
        }catch(error){console.warn('BarcodeDetector nativo indisponível; usando decodificador local.',error);}
      }
      cameraLastCode='';cameraLastAt=0;
      cameraMessage(nativeDetector?'Câmera ativa. Aponte para o código de barras.':'Câmera ativa. Aponte para um EAN-13 ou EAN-8, mantendo o código focado e na horizontal.');
      const scan=async()=>{
        if(!cameraStream||cameraBusy)return;
        cameraBusy=true;
        try{
          let code=null;
          if(video.readyState>=2){
            if(nativeDetector){const hits=await nativeDetector.detect(video);if(hits?.length)code=String(hits[0].rawValue||'').replace(/\D/g,'');}
            if(!code)code=window.LuminaEANDecoder.decode(video);
          }
          if(code&&/^\d{8,14}$/.test(code)){
            const now=Date.now();
            if(code!==cameraLastCode||now-cameraLastAt>1300){
              cameraLastCode=code;cameraLastAt=now;cameraBusy=false;
              if(scanTarget?.countMode||scanTarget?.productsMode){applyScannedCode(code,true);if(cameraStream)cameraTimer=setTimeout(scan,220);return;}
              stopCamera();applyScannedCode(code,true);return;
            }
            cameraLastAt=now;
          }else if(cameraLastCode&&Date.now()-cameraLastAt>1200){cameraLastCode='';}
        }catch(error){console.warn('Falha na leitura da câmera:',error);}
        cameraBusy=false;if(cameraStream)cameraTimer=setTimeout(scan,180);
      };
      scan();
      const track=stream.getVideoTracks()[0];
      if(track)track.addEventListener('ended',()=>{stopCamera();cameraMessage('A câmera foi desconectada. Inicie a leitura novamente.',true);},{once:true});
    }catch(e){
      stopCamera();let reason;
      if(e.name==='NotAllowedError'||e.name==='PermissionDeniedError')reason='Permissão negada. Nas configurações do navegador, permita o acesso à câmera para este site e tente novamente.';
      else if(e.name==='NotFoundError')reason='Nenhuma câmera foi encontrada neste dispositivo.';
      else if(e.name==='NotReadableError')reason='A câmera está ocupada por outro aplicativo. Feche outros apps que usam a câmera e tente novamente.';
      else if(e.name==='SecurityError')reason='O navegador bloqueou a câmera por segurança. Use HTTPS e confira as permissões do site.';
      else reason=e.message||'Não foi possível iniciar a câmera.';
      cameraMessage(reason,true);
    }finally{
      const button=$('#scannerOverlay [data-action="camera-start"]');
      if(button){button.disabled=false;button.textContent='◎ Iniciar câmera';}
    }
  }
  function stopCamera(){if(cameraTimer)clearTimeout(cameraTimer);cameraTimer=null;cameraBusy=false;if(cameraStream){cameraStream.getTracks().forEach(t=>{try{t.stop();}catch(_){}});cameraStream=null;}const v=$('#scanVideo');if(v){try{v.pause();}catch(_){}v.srcObject=null;}const w=$('#videoWrap');if(w)w.hidden=true;}
  function captureCountDraft(){
    const values={};
    document.querySelectorAll('.count-qty').forEach(input=>values[input.dataset.id]=num(input.value));
    return {operator:$('#countOperator')?.value||'',values};
  }
  function openCount(draft=null){
    const saved=draft||countDraft||{operator:db.settings.operator||'',values:{}};
    const rows=db.products.map(p=>{
      const value=saved.values?.[p.id]??total(p);
      const defaultLocation=(p.batches||[]).find(b=>num(b.qty)>0&&validAddress(b.location))?.location||(validAddress(p.location)?p.location:'');return `<tr><td class="primary-cell">${esc(p.description||'Produto sem descrição')}<div class="secondary">${esc(p.sku||'')} · ${esc(p.ean||'')}</div></td><td>${fmt(total(p))}</td><td><input class="count-qty" data-id="${esc(p.id)}" type="number" min="0" step="1" value="${fmt(value)}" style="width:105px"></td><td>${addressPicker(`countLocation_${p.id}`,defaultLocation,false,[])}</td></tr>`;
    }).join('');
    const body=`<div class="field" style="margin-bottom:15px"><label>Operador</label><select id="countOperator"><option value="">Não identificado</option>${db.operators.map(o=>`<option ${o.name===saved.operator?'selected':''}>${esc(o.name)}</option>`).join('')}</select></div>
      <div class="table-scroll"><table><thead><tr><th>Produto / EAN</th><th>Saldo registrado</th><th>Contagem física</th><th>Endereço para ajuste positivo</th></tr></thead><tbody>${rows||'<tr><td colspan="4">Nenhum produto cadastrado. Use Bipar sequência para cadastrar pelo EAN.</td></tr>'}</tbody></table></div>
      <div class="notice" style="margin-top:14px">Ao bipar um EAN não cadastrado, o Lumina oferecerá o cadastro rápido sem encerrar a conferência. O estoque será ajustado ao finalizar.</div>
      <button type="button" class="btn btn-secondary" data-action="count-continuous">▦ Bipar sequência</button>`;
    modal('Nova conferência',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-count">Salvar conferência e ajustes</button>`,true);
    countDraft=saved;
  }
  function viewCount(id){const c=db.counts.find(x=>x.id===id);if(!c)return;const body=`<p class="muted">${dtt(c.at)} · ${esc(c.operator||'Sem operador')}</p><div class="table-scroll"><table><thead><tr><th>Produto</th><th>Registrado</th><th>Contado</th><th>Diferença</th></tr></thead><tbody>${c.items.map(i=>`<tr><td>${esc(i.description)}</td><td>${fmt(i.recorded)}</td><td>${fmt(i.counted)}</td><td><span class="tag ${i.difference?'amber':'green'}">${i.difference>0?'+':''}${fmt(i.difference)}</span></td></tr>`).join('')}</tbody></table></div>`;modal('Detalhes da conferência',body,'<button class="btn btn-secondary" data-action="close-modal">Fechar</button>',true);}
  function openRequest(){if(!db.products.length){alert('Cadastre um produto primeiro.');return;}const body=`<form id="requestForm"><div class="form-grid"><div class="field"><label>Tipo *</label><select name="type"><option value="ajuste">Ajuste de estoque</option><option value="conferência">Conferência</option></select></div><div class="field"><label>Produto *</label><select name="productId" required><option value="">Selecione</option>${db.products.map(p=>`<option value="${esc(p.id)}">${esc(p.description)}</option>`).join('')}</select></div><div class="field"><label>Solicitante / operador</label><input name="operator" maxlength="100"></div><div class="field full"><label>Detalhes *</label><textarea name="note" required maxlength="500"></textarea></div></div></form>`;modal('Nova solicitação local',body,`<button class="btn btn-secondary" data-action="close-modal">Cancelar</button><button class="btn btn-primary" data-action="save-request">Criar solicitação</button>`);}
  function uniqueEan(ean,id){return !ean||!db.products.some(p=>p.id!==id&&(p.ean===ean||p.masterEan===ean));}
  function saveProduct(){
    const form=$('#productForm');if(!form.reportValidity())return;
    const data=new FormData(form),id=form.dataset.id,old=db.products.find(p=>p.id===id);
    const ean=String(data.get('ean')||'').trim().replace(/\s/g,'');
    const sku=String(data.get('sku')||'').trim(),description=String(data.get('description')||'').trim(),weight=String(data.get('weight')||'').trim(),masterEan=String(data.get('masterEan')||'').trim(),masterQty=num(data.get('masterQty')),clientId=String(data.get('clientId')||''),location=readAddress(form,'location')||(addressSelectionStarted(form,'location')?'':String(old?.location||'').trim().toUpperCase());
    const qty=num(data.get('addQty')),lot=String(data.get('lot')||'').trim(),expiry=String(data.get('expiry')||'');
    if(!/^\d{8,14}$/.test(ean)){alert('Informe um EAN válido com 8 a 14 dígitos.');return;}
    if(!uniqueEan(ean,id)){alert('Este EAN já está cadastrado em outro produto.');return;}
    if(masterEan&&!/^\d{8,14}$/.test(masterEan)){alert('O EAN da caixa master deve ter de 8 a 14 dígitos.');return;}
    if(masterEan===ean){alert('O EAN da caixa master deve ser diferente do EAN unitário.');return;}
    if(masterEan&&masterEan!==old?.masterEan&&!uniqueEan(masterEan,id)){alert('Este EAN master já está cadastrado em outro produto.');return;}
    if(!Number.isInteger(masterQty)||masterQty<0||(masterEan&&!masterQty)){alert('Informe uma quantidade inteira maior que zero para a caixa master.');return;}
    if(qty>0&&!validAddress(location)){alert('Para registrar novas unidades, selecione Rua, Lado, Posição e Andar no novo padrão.');return;}if(location&&!validAddress(location)&&location!==String(old?.location||'').trim().toUpperCase()){alert('Selecione um endereço válido nos quatro campos.');return;}
    if(clientId&&!db.clients.some(c=>c.id===clientId)){alert('Selecione um cliente cadastrado.');return;}
    if(!Number.isInteger(qty)||qty<0){alert('A quantidade deve ser um número inteiro igual ou maior que zero.');return;}
    const fromCount=form.dataset.fromCount==='1';
    if(old){
      old.ean=ean;old.sku=sku;old.description=description||old.description||'';old.weight=weight;old.masterEan=masterEan;old.masterQty=masterQty;old.clientId=clientId;old.location=location;
      if(qty>0||lot||expiry){
        const batch={id:uid(),lot,qty:fromCount?0:qty,expiry,location:location||old.location||''};old.batches.push(batch);
        if(!fromCount&&qty>0)db.movements.unshift({id:uid(),productId:old.id,sku:old.sku,type:'entrada',qty,delta:qty,lot,batchId:batch.id,operator:db.settings.operator||'',note:'Quantidade acrescentada pelo cadastro rápido',at:stamp()});
      }
    }else{
      const batch={id:uid(),lot,qty:fromCount?0:qty,expiry,location};
      const product={id:uid(),description,sku,ean,weight,unit:'un.',minStock:0,clientId,location,masterEan,masterQty,notes:'',batches:[batch]};
      db.products.unshift(product);
      if(fromCount){
        const draft=countDraft||{operator:db.settings.operator||'',values:{}};
        draft.values[product.id]=qty;
        countDraft=draft;
      }else if(qty>0){
        db.movements.unshift({id:uid(),productId:product.id,sku,type:'entrada',qty,delta:qty,lot,batchId:batch.id,operator:db.settings.operator||'',note:'Saldo inicial do cadastro rápido',at:stamp()});
      }
    }
    db.audit.unshift(auditEntry(old?'Produto atualizado':'Produto cadastrado',`${description||'Sem descrição'} · EAN ${ean}`));db.audit=db.audit.slice(0,1000);
    if(!saveMany(['products','movements','audit'])){restoreFromStorage(['products','movements','audit']);return;}
    closeModal();
    if(fromCount)openCount(countDraft);else {currentView='inventory';render();}
  }
  function saveTransfer(){
    const form=$('#movementForm');if(!form.reportValidity())return;
    const d=new FormData(form),p=db.products.find(x=>x.id===d.get('productId'));
    if(!p)return;
    const from=readAddress(form,'fromLocation'),to=readAddress(form,'toLocation'),qty=num(d.get('qty'));
    if(!from||!validAddress(to)){alert('Selecione a origem e um destino válido usando Rua, Lado, Posição e Andar.');return;}
    if(from===to){alert('O endereço de origem e o destino devem ser diferentes.');return;}
    if(!Number.isInteger(qty)||qty<1){alert('Informe uma quantidade inteira maior que zero.');return;}
    const source=(p.batches||[]).filter(b=>String(b.location||p.location||'').trim().toUpperCase()===from&&num(b.qty)>0).sort((a,b)=>String(a.expiry||'9999-12-31').localeCompare(String(b.expiry||'9999-12-31'))||String(a.lot||'').localeCompare(String(b.lot||'')));
    const available=source.reduce((sum,b)=>sum+num(b.qty),0);
    if(qty>available){alert(`Quantidade maior que o saldo na origem. Disponível em ${from}: ${fmt(available)} unidades.`);return;}
    let remaining=qty;const now=stamp(),operator=String(d.get('operator')||'').trim(),note=String(d.get('note')||'').trim(),records=[];
    for(const batch of source){
      if(!remaining)break;
      const take=Math.min(num(batch.qty),remaining);if(!take)continue;
      batch.qty-=take;
      let target=p.batches.find(b=>b!==batch&&String(b.location||p.location||'').toUpperCase()===to&&String(b.lot||'')===String(batch.lot||'')&&String(b.expiry||'')===String(batch.expiry||''));
      if(!target){target={id:uid(),lot:batch.lot||'',qty:0,expiry:batch.expiry||'',location:to};p.batches.push(target);}
      target.qty+=take;
      records.push({id:uid(),productId:p.id,sku:p.sku,type:'transferência',qty:take,delta:0,lot:batch.lot||'',batchId:target.id,fromLocation:from,toLocation:to,operator,note,at:now});
      remaining-=take;
    }
    if(remaining){alert('Não foi possível concluir a transferência integral. Nenhuma alteração foi salva.');return;}
    db.movements.unshift(...records);if(operator)db.settings.operator=operator;
    db.audit.unshift(auditEntry('Transferência entre endereços',`${p.description} · ${from} → ${to} · ${fmt(qty)} unidades`,now));db.audit=db.audit.slice(0,1000);
    if(!saveMany(['products','movements','settings','audit'])){restoreFromStorage(['products','movements','settings','audit']);return;}
    closeModal();render();
  }
  function saveCount(){
    const items=[...document.querySelectorAll('.count-qty')].map(input=>{const p=db.products.find(x=>x.id===input.dataset.id),counted=num(input.value),row=input.closest('tr');return p?{productId:p.id,description:p.description,recorded:total(p),counted,difference:counted-total(p),location:readAddress(row,`countLocation_${p.id}`)}:null;}).filter(Boolean);
    if(items.some(i=>!Number.isInteger(i.counted)||i.counted<0)){alert('As contagens devem ser inteiros não negativos.');return;}
    const keys=['products','movements','counts','audit','settings'],operator=$('#countOperator').value,now=stamp();
    for(const item of items){if(item.difference<0&&-item.difference>total(db.products.find(p=>p.id===item.productId))){alert(`Saldo insuficiente para ajustar ${item.description}.`);return;}if(item.difference>0&&!validAddress(item.location)){alert(`Selecione um endereço válido para o ajuste positivo de ${item.description}.`);return;}}
    const record={id:uid(),at:now,operator,items};
    for(const item of items){if(!item.difference)continue;const p=db.products.find(x=>x.id===item.productId),delta=item.difference;
      if(delta>0){const emptyBatch=p.batches.find(b=>num(b.qty)===0&&(b.lot||b.expiry)&&String(b.location||p.location||'').toUpperCase()===item.location);const batch=emptyBatch||{id:uid(),lot:'Ajuste de conferência',qty:0,expiry:'',location:item.location};if(!emptyBatch)p.batches.push(batch);batch.location=item.location;batch.qty+=delta;db.movements.unshift({id:uid(),productId:p.id,sku:p.sku,type:'ajuste',qty:delta,delta,lot:batch.lot||'',batchId:batch.id,operator,note:'Ajuste positivo pela conferência física',at:now});}
      else{const allocation=allocateByFefo(p.batches,-delta,false)||[];for(const part of allocation){const batch=part.batch,take=part.qty;batch.qty-=take;db.movements.unshift({id:uid(),productId:p.id,sku:p.sku,type:'ajuste',qty:take,delta:-take,lot:batch.lot||'',batchId:batch.id,operator,note:'Baixa pela conferência física (FEFO)',at:now});}}
    }
    db.counts.unshift(record);if(operator)db.settings.operator=operator;db.audit.unshift(auditEntry('Conferência salva',`${items.length} produtos conferidos · ${items.filter(i=>i.difference).length} divergências`,now));db.audit=db.audit.slice(0,1000);
    if(!saveMany(keys)){restoreFromStorage(keys);return;}countDraft=null;closeModal();render();
  }
  function updateInventory(){const body=$('#inventoryRows');if(body)body.innerHTML=stockRows(sortStock(db.products));updateStockHistory();}
  function updateStockHistory(){const client=$('#historyClientFilter')?.value||'',latest=db.movements.slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).filter(m=>!client||db.products.find(p=>p.id===m.productId)?.clientId===client).slice(0,20),body=$('#stockHistoryRows');if(body)body.innerHTML=latest.length?stockHistoryRows(latest):`<tr><td colspan="8">${empty('Nenhuma movimentação encontrada para este cliente.')}</td></tr>`;}
  function updateMovements(){const q=($('#moveSearch')?.value||'').toLowerCase();const list=db.products.filter(p=>[p.ean,p.masterEan,p.sku,p.description,clientName(p.clientId),...(p.batches||[]).map(b=>b.lot)].join(' ').toLowerCase().includes(q));const body=$('#movementRows');if(body)body.innerHTML=movementProductRows(list);}
  function download(name,text,type='text/plain;charset=utf-8'){const blob=new Blob([text],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function csvCell(v){return `"${String(v??'').replace(/"/g,'""')}"`;}
  function exportInventory(){const rows=[['Descrição','SKU','EAN unitário','Peso','Cliente','Lote','Validade','Localização','Quantidade','EAN master','Unidades por caixa']];db.products.forEach(p=>{if(p.batches.length)p.batches.forEach(b=>rows.push([p.description,p.sku,p.ean,p.weight,clientName(p.clientId),b.lot,b.expiry,b.location||p.location,b.qty,p.masterEan,p.masterQty]));else rows.push([p.description,p.sku,p.ean,p.weight,clientName(p.clientId),'','','',0,p.masterEan,p.masterQty]);});download('lumina-inventario.csv','\ufeff'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n'),'text/csv;charset=utf-8');}
  function exportMovements(){const rows=[['Data','Produto','SKU','EAN','Cliente','Tipo','Quantidade','Origem','Destino','Lote','Operador','Observações']];db.movements.forEach(m=>{const p=db.products.find(x=>x.id===m.productId);rows.push([dtt(m.at),p?.description||'Produto removido',m.sku,p?.ean,clientName(p?.clientId),m.type,m.qty,m.fromLocation||'',m.toLocation||'',m.lot,m.operator,m.note]);});download('lumina-movimentacoes.csv','\ufeff'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n'),'text/csv;charset=utf-8');}
  function exportBackup(){const data={app:'Lumina Smart Storage',version:1,exportedAt:stamp(),...copy(db)};download(`lumina-backup-${today()}.json`,JSON.stringify(data,null,2),'application/json');}
  function restoreBackup(file){const reader=new FileReader();reader.onload=()=>{try{const data=JSON.parse(reader.result),required=['products','movements','clients','operators','requests','audit','counts'];if(!data||required.some(k=>!Array.isArray(data[k]))||!data.settings||typeof data.settings!=='object')throw new Error('Estrutura de backup inválida.');if(!data.products.every(p=>p&&typeof p.description==='string'&&Array.isArray(p.batches)))throw new Error('Há produtos inválidos no arquivo.');if(!confirm('Restaurar este backup substituirá os dados Lumina atuais neste navegador. Continuar?'))return;const old=copy(db);for(const k of Object.keys(KEYS))db[k]=copy(data[k]??defaults[k]);let ok=true;for(const k of Object.keys(KEYS))if(!save(k))ok=false;if(!ok){for(const k of Object.keys(KEYS)){db[k]=old[k];try{localStorage.setItem(KEYS[k],JSON.stringify(old[k]));}catch(_){}}alert('A restauração falhou. Os dados anteriores foram recuperados quando possível.');}else{alert('Backup restaurado com sucesso.');render();}}catch(e){alert(`Não foi possível restaurar o backup: ${e.message}`);}finally{$('#restoreFile').value='';}};reader.onerror=()=>alert('Não foi possível ler o arquivo selecionado.');reader.readAsText(file);}

  function action(el,ev){const a=el.dataset.action,id=el.dataset.id,kind=el.dataset.kind;if(a==='close-modal'){closeModal();return;}if(a==='close-scan'){closeScanner();return;}if(a==='backdrop-close'&&el===ev?.target){closeModal();return;}if(a==='new-product'){return;}if(a==='edit-product'){openProduct(id);return;}if(a==='open-product-detail'){selectedProductId=id;currentView='stockDetail';render();return;}if(a==='open-movement-detail'){selectedMovementProductId=id;currentView='movementDetail';render();return;}if(a==='cancel-movement-detail'){selectedMovementProductId='';currentView='movements';render();return;}if(a==='save-movement-detail'){saveMovementDetail();return;}if(a==='cancel-product-detail'){selectedProductId='';currentView='inventory';render();return;}if(a==='save-product-detail'){saveProductDetail();return;}if(a==='add-operation'){addPendingOperation();return;}if(a==='cancel-operation'){cancelPendingOperation(Number(el.dataset.index));return;}if(a==='confirm-operations'){confirmPendingOperations();return;}if(a==='delete-product'){if(confirm('Excluir este produto? O histórico de movimentações será mantido.')){db.products=db.products.filter(p=>p.id!==id);persist('products','Produto excluído',id);render();}return;}if(a==='new-movement'){openTransfer(id||'');return;}if(a==='conference-camera'){openScan({conferenceMode:true});return;}if(a==='save-scan-operation'){saveScanOperation();return;}if(a==='register-unit'){openUnitRegistration(el.dataset.ean);return;}if(a==='register-master'){openMasterRegistration(el.dataset.ean);return;}if(a==='save-unit-registration'){saveUnitRegistration();return;}if(a==='save-master-registration'){saveMasterRegistration();return;}if(a==='open-scan'){openScan();return;}if(a==='products-camera'){openScan({productsMode:true});return;}if(a==='products-scan'){processProductScan($('#prodScanInput')?.value||'');return;}if(a==='ean-scan'){const target=el.dataset.scanField?($(`[name=\"${el.dataset.scanField}\"]`)||$('#'+el.dataset.scanField)):null;openScan(target);return;}if(a==='count-ean-scan'){openScan({countProduct:id});return;}if(a==='count-continuous'){if(!confirm('Para contar por bipagem, todos os campos físicos serão zerados. Deseja continuar?'))return;document.querySelectorAll('.count-qty').forEach(input=>input.value='0');countDraft=captureCountDraft();openScan({countMode:true});return;}if(a==='lookup-scan'){if(scanTarget)applyScannedCode($('#scanInput').value);else lookup($('#scanInput').value);return;}if(a==='camera-start'){startCamera();return;}if(a==='camera-stop'){stopCamera();return;}if(a==='scan-movement'){closeScanner();closeModal();openTransfer(id);return;}if(a==='new-person'){openPerson(kind);return;}if(a==='quick-new-client'){quickCreateClient();return;}if(a==='edit-person'){openPerson(kind,id);return;}if(a==='delete-person'){const item=db[kind].find(x=>x.id===id);if(kind==='clients'&&db.products.some(p=>p.clientId===id)){alert('Este cliente está vinculado a produtos. Edite os produtos para trocar o cliente antes de excluir.');return;}if(!confirm(`Excluir ${item?.name||'este registro'}?`))return;db[kind]=db[kind].filter(x=>x.id!==id);persist(kind,'Cadastro excluído',item?.name);render();return;}if(a==='save-product'){saveProduct();return;}if(a==='save-movement'){saveTransfer();return;}if(a==='save-person'){savePerson();return;}if(a==='add-batch'){const list=$('.batch-list'),line=document.createElement('div');line.className='batch-line';line.dataset.batchId=uid();line.innerHTML='<input class="batch-lot" placeholder="Lote"><input class="batch-qty" type="number" min="0" step="1" placeholder="Quantidade" value="0"><input class="batch-expiry" type="date" aria-label="Validade"><input class="batch-location" placeholder="Localização"><button type="button" class="remove-batch" data-action="remove-batch">×</button>';list.appendChild(line);return;}if(a==='remove-batch'){el.closest('.batch-line').remove();return;}if(a==='start-count'){openCount();return;}if(a==='save-count'){saveCount();return;}if(a==='view-count'){viewCount(id);return;}if(a==='new-request'){openRequest();return;}if(a==='save-request'){saveRequest();return;}if(a==='request-status'){const r=db.requests.find(x=>x.id===id);if(r){r.status=el.dataset.status;r.updatedAt=stamp();persist('requests','Status da solicitação atualizado',`${r.status} · ${r.id}`);render();}return;}if(a==='audit-search'){auditLookup();return;}if(a==='backup-export'){exportBackup();return;}if(a==='backup-restore'){$('#restoreFile').click();return;}if(a==='export-inventory'){exportInventory();return;}if(a==='export-movements'){exportMovements();return;}if(a==='clear-data'){if(confirm('Confirma apagar permanentemente TODOS os dados Lumina deste navegador? Faça backup antes se precisar manter os registros.')){Object.keys(KEYS).forEach(k=>Store.remove(k));db.metadata={version:DATA_VERSION};save('metadata');alert('Dados Lumina removidos deste navegador.');render();}return;}if(a==='clear-search'){const s=$('#invSearch');if(s)s.value='';const c=$('#clientFilter');if(c)c.value='';updateInventory();return;}}
  function savePerson(){const form=$('#personForm');if(!form.reportValidity())return;const d=new FormData(form),kind=form.dataset.kind,id=form.dataset.id,name=String(d.get('name')).trim(),list=db[kind];if(list.some(x=>x.id!==id&&x.name.toLowerCase()===name.toLowerCase())){alert('Já existe um cadastro com esse nome.');return;}const item={id:id||uid(),name,...(kind==='clients'?{contact:String(d.get('contact')).trim()}:{})};const index=list.findIndex(x=>x.id===id);if(index>=0)list[index]=item;else list.unshift(item);if(!persist(kind,'Cadastro salvo',name))return;closeModal();render();}
  function saveRequest(){const form=$('#requestForm');if(!form.reportValidity())return;const d=new FormData(form);db.requests.unshift({id:uid(),type:d.get('type'),productId:d.get('productId'),operator:String(d.get('operator')).trim(),note:String(d.get('note')).trim(),status:'Pendente',at:stamp()});if(!persist('requests','Solicitação criada',productName(d.get('productId'))))return;closeModal();render();}
  function auditLookup(code){const input=$('#auditSearch');const value=code||input?.value||'';const found=findEan(value),el=$('#auditResult');if(!found){el.innerHTML=`<div class="notice warning">EAN ${esc(value)} não encontrado.</div>`;db.audit.unshift(auditEntry('Auditoria EAN',`${String(value).trim()} · não encontrado`));db.audit=db.audit.slice(0,1000);save('audit');return;}const p=found.product;db.audit.unshift(auditEntry('Auditoria EAN',`${String(value).trim()} · ${p.description}`));db.audit=db.audit.slice(0,1000);save('audit');el.innerHTML=`<div class="panel" style="padding:0;border:0;box-shadow:none"><div class="panel-head"><h2>${esc(p.description)}</h2><span class="tag">${fmt(total(p))} un. disponíveis</span></div><div class="two-col"><p>SKU: <b>${esc(p.sku||'—')}</b></p><p>Cliente: <b>${esc(clientName(p.clientId))}</b></p><p>EAN unitário: <b>${esc(p.ean||'—')}</b></p><p>Localização padrão: <b>${esc(p.location||'—')}</b></p><p>Caixa master: <b>${esc(p.masterEan||'—')}</b> ${p.masterEan?`(${fmt(p.masterQty)} un.)`:''}</p></div><div class="table-scroll"><table><thead><tr><th>Lote</th><th>Quantidade</th><th>Validade</th><th>Localização</th></tr></thead><tbody>${(p.batches||[]).map(b=>`<tr><td>${esc(b.lot||'—')}</td><td>${fmt(b.qty)}</td><td><span class="tag ${expClass(b.expiry)}">${dt(b.expiry)}</span></td><td>${esc(b.location||p.location||'—')}</td></tr>`).join('')||'<tr><td colspan="4">Nenhum lote cadastrado.</td></tr>'}</tbody></table></div></div>`;}
  document.addEventListener('click',e=>{const view=e.target.closest('[data-view]');if(view){currentView=view.dataset.view;render();return;}const scanBtn=e.target.closest('.ean-scan-btn');if(scanBtn){const scanAction=scanBtn.dataset.countProduct?'count-ean-scan':'ean-scan';action({dataset:{...scanBtn.dataset,action:scanAction,id:scanBtn.dataset.countProduct||''}},e);return;}const trigger=e.target.closest('[data-action]');if(trigger)action(trigger,e);});
  document.addEventListener('input',e=>{if(e.target.id==='invSearch')updateInventory();if(e.target.id==='moveSearch')updateMovements();if(e.target.id==='prodScanInput'&&e.target.value.length>=8){/* scanner hardware may send Enter */}if(e.target.id==='moveSearch')updateMovements();if(e.target.id==='scanInput'&&e.target.value.length>5){/* leitor pode finalizar com Enter */}});
  document.addEventListener('change',e=>{if(['clientFilter','historyClientFilter','stockKindFilter','stockSort'].includes(e.target.id))updateInventoryOrMoves(e.target.id);
    if(e.target.name==='ean'&&e.target.closest('#productForm'))lookupProductMetadata(e.target.value);
    if(e.target.id==='productImageFile'&&e.target.files?.[0]){const file=e.target.files[0];if(!['image/jpeg','image/png','image/webp'].includes(file.type)){alert('Use uma imagem JPG, PNG ou WebP.');return;}if(file.size>8*1024*1024){alert('A imagem deve ter até 8 MB.');return;}const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const scale=Math.min(1,900/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);const dataUrl=canvas.toDataURL('image/jpeg',.82),hidden=$('#productDetailForm [name="image"]');if(hidden)hidden.value=dataUrl;const preview=$('#productImagePreview');if(preview)preview.outerHTML=`<img class="product-detail-image" id="productImagePreview" src="${dataUrl}" alt="Prévia do produto">`;};img.onerror=()=>alert('Não foi possível abrir essa imagem.');img.src=String(reader.result);};reader.readAsDataURL(file);}
    const picker=e.target.closest('[data-address-picker]');if(picker)updateAddressPreview(picker);
    if(e.target.name?.startsWith('fromLocation')&&e.target.closest('#movementForm')){const form=$('#movementForm'),p=db.products.find(x=>x.id===form?.querySelector('[name="productId"]')?.value),addr=readAddress(form,'fromLocation'),available=(p?.batches||[]).filter(b=>String(b.location||p.location||'').trim().toUpperCase()===addr).reduce((sum,b)=>sum+num(b.qty),0);const hint=$('#transferAvailable');if(hint)hint.textContent=`Saldo disponível em ${addr||'—'}: ${fmt(available)} unidades.`;const qty=$('#movementForm [name="qty"]');if(qty)qty.max=String(available);}
    if(e.target.name==='productId'&&e.target.closest('#movementForm')){const p=db.products.find(x=>x.id===e.target.value),picker=$('#movementForm [data-address-picker="fromLocation"]');if(picker)picker.outerHTML=addressPicker('fromLocation',(p?.batches||[]).find(b=>num(b.qty)>0)?.location||p?.location||'',true,[...new Set((p?.batches||[]).filter(b=>num(b.qty)>0).map(b=>String(b.location||p.location||'').toUpperCase()).filter(v=>v&&!validAddress(v))) ]);const hint=$('#transferAvailable');if(hint)hint.textContent='Selecione o endereço de origem para consultar o saldo.';}if(e.target.id==='clientQuickSelect'&&e.target.value){const row=[...document.querySelectorAll('.table-panel tbody tr')].find(tr=>tr.querySelector('[data-id]')?.dataset.id===e.target.value);row?.scrollIntoView({block:'center',behavior:'smooth'});}
    if(e.target.id==='statsPeriod')updateStats();if(['operatorPeriod','operatorSort'].includes(e.target.id)){const days=$('#operatorPeriod')?.value||30,sort=$('#operatorSort')?.value||'qtyDesc',box=$('#operatorStatsTable');if(box)box.innerHTML=operatorStatsHtml(days,sort);}if(e.target.id==='conferenceEan'&&e.target.value.length>=8){} });
  function updateInventoryOrMoves(id){if(['clientFilter','stockKindFilter','stockSort'].includes(id))updateInventory();else if(id==='historyClientFilter')updateStockHistory();else updateMovements();}
  document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr[data-action="open-movement-detail"]')){e.preventDefault();action(e.target,e);}if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr[data-action="open-product-detail"]')){e.preventDefault();action(e.target,e);}if(e.key==='Escape'){if($('#scannerOverlay'))closeScanner();else closeModal();}if(e.key==='Enter'&&e.target.id==='conferenceEan'){e.preventDefault();handleConferenceEan(e.target.value);}if(e.key==='Enter'&&e.target.id==='scanInput'){e.preventDefault();applyScannedCode(e.target.value);}if(e.key==='Enter'&&e.target.id==='auditSearch'){e.preventDefault();auditLookup();}
    if(e.key==='Enter'&&e.target.id==='prodScanInput'){e.preventDefault();processProductScan(e.target.value);}
    if(e.key==='Enter'&&e.target.name==='ean'&&e.target.closest('#productForm')){e.preventDefault();lookupProductMetadata(e.target.value);}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera();});
  window.addEventListener('pagehide',stopCamera);
  $('#restoreFile').addEventListener('change',e=>{if(e.target.files[0])restoreBackup(e.target.files[0]);});
  $('#menuToggle').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
  $('#sidebarCollapse')?.addEventListener('click',()=>$('#appShell').classList.toggle('sidebar-collapsed'));
  document.addEventListener('click',e=>{
    if(window.innerWidth<=760&&$('#sidebar')?.classList.contains('open')&&!e.target.closest('#sidebar')&&!e.target.closest('#menuToggle'))$('#sidebar').classList.remove('open');
    if(window.innerWidth>760&&!e.target.closest('#sidebar')&&!e.target.closest('#sidebarCollapse'))$('#appShell')?.classList.add('sidebar-collapsed');
  });
  function boot(){
    document.querySelectorAll('.nav-item').forEach(item=>item.title=item.textContent.trim());
    $('#appShell').classList.add('is-ready');
    const pill=$('#syncPill');if(pill){pill.innerHTML='<i></i> Armazenamento local';pill.title='Os dados ficam salvos neste navegador';pill.dataset.state='online';}
    const side=$('#sidebarSyncText');if(side)side.textContent='Dados locais';
    const detail=$('#sidebarSyncDetail');if(detail)detail.textContent='Salvos neste dispositivo';
    render();
  }
  boot();
})();

/* ===== Camada de aprimoramento (isolada do app) =====
   algorithmic-art: barras generativas com seed fixa 20261213 (reproduzível).
   gsap-animation + lottie-motion-design: personalidade Corporate, 200-400ms,
   entrada desacelera, sem overshoot; respeita prefers-reduced-motion. */
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Dark mode persistido
  const saved = localStorage.getItem('lumina_theme');
  if (saved) document.documentElement.dataset.theme = saved;
  else if (matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.dataset.theme = 'dark';
  document.getElementById('themeToggle')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('lumina_theme', next);
  });
  // Preloader rápido: sai assim que o app renderiza (teto de 600ms)
  const pre = document.getElementById('preloader');
  const hidePre = () => { pre?.classList.add('done'); setTimeout(() => pre?.remove(), 400); };
  requestAnimationFrame(() => setTimeout(hidePre, reduced ? 0 : 250));
  setTimeout(hidePre, 600);
  // Arte generativa: código de barras abstrato, seed registrada
  const art = document.getElementById('barcodeArt');
  if (art) {
    let seed = 20261213;
    const rand = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const draw = () => {
      art.width = 420; art.height = innerHeight;
      const ctx = art.getContext('2d'); seed = 20261213;
      let x = 0;
      while (x < 420) { const w = 2 + rand() * 14; if (rand() > .42) { ctx.fillStyle = rand() > .85 ? '#7065e8' : '#8fa3c4'; ctx.fillRect(x, 0, w, art.height); } x += w + 2 + rand() * 8; }
    };
    draw(); addEventListener('resize', draw);
  }
  // Entrada animada das telas (GSAP local, sem CDN)
  const app = document.getElementById('app');
  if (window.gsap && app && !reduced) {
    let timer;
    const animate = () => {
      const cards = app.querySelectorAll('.metric-card,.panel,.table-panel,.quick-action');
      if (cards.length) gsap.from(cards, { y: 18, autoAlpha: 0, duration: .38, ease: 'power2.out', stagger: .045, overwrite: 'auto', clearProps: 'transform,opacity,visibility' });
      const h = app.querySelector('.page-heading h1');
      if (h) gsap.from(h, { y: 14, autoAlpha: 0, duration: .42, ease: 'power3.out', overwrite: 'auto', clearProps: 'all' });
    };
    new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(animate, 30); }).observe(app, { childList: true });
    animate();
  }
  // Carrossel arrastável (ações rápidas)
  document.addEventListener('pointerdown', e => {
    const track = e.target.closest('.quick-actions'); if (!track) return;
    const startX = e.clientX, startScroll = track.scrollLeft; track.style.cursor = 'grabbing';
    const move = ev => { track.scrollLeft = startScroll - (ev.clientX - startX); };
    const up = () => { track.style.cursor = 'grab'; removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
})();

/* lumina-visual-v4 seed-20261213 */
/* Fluxo: atalhos de teclado, status offline e toast (ui-ux-pro-max/affectUI) */
(() => {
  'use strict';
  const toast = document.createElement('div'); toast.className = 'toast'; toast.setAttribute('role', 'status');
  document.body.appendChild(toast);
  let toastTimer;
  window.luminaToast = msg => { toast.textContent = msg; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2600); };
  const pill = document.getElementById('syncPill');
  const syncStatus = () => { if (pill) pill.innerHTML = `<i></i> ${navigator.onLine ? 'Armazenamento local' : 'Offline — dados locais seguros'}`; };
  addEventListener('online', syncStatus); addEventListener('offline', syncStatus); syncStatus();
  addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if (e.key === '/' && !typing) { const s = document.querySelector('.search-wrap input, input[type="search"]'); if (s) { e.preventDefault(); s.focus(); } }
    if (e.key.toLowerCase() === 'd' && e.altKey) document.getElementById('themeToggle')?.click();
  });
})();
