import {escapeHtml as h, counts, highlight, uploadMessage, visibleFindings, readReviewed, evidenceSummary} from './demo-model.js?v=2';
const $=s=>document.querySelector(s),app=$('#app');
const icons={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',file:'M14 2H5v20h14V7z M14 2v6h5 M8 12h8 M8 16h6',arrow:'M5 12h14 M14 7l5 5-5 5',upload:'M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5',check:'M5 12l4 4L19 6',search:'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',shield:'M12 2l8 4v6c0 6-8 10-8 10S4 18 4 12V6z M8 12l3 3 5-6',clock:'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',info:'M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',download:'M12 3v13 M7 11l5 5 5-5 M4 17v4h16v-4',chevron:'M9 5l7 7-7 7'};
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.file}"/></svg>`;
const storageKey = 'zhinuo-demo.reviewed.v1';
const mobileScreen = matchMedia('(max-width: 720px)');
const stages = [
  ['读取脱敏合同', '载入保存的原文与页码'],
  ['整理字段与条款', '展示字段抽取与 17 类条款分类流程'],
  ['关联审查依据', '读取风险对应的原文证据'],
  ['整理审核结果', '区分重大、一般、待复核与建议'],
  ['打开审阅工作台', '查看风险并定位原文'],
];
const categories = [
  ['major', '重大风险', '重大'], ['general', '一般风险', '一般'],
  ['review', '待复核', '待复核'], ['advice', '建议', '建议'],
];

let catalog = [];
let data = null;
let view = 'home';
let selected = null;
let activeEvidence = null;
let relatedLayout = null;
let filter = 'all';
let query = '';
let pendingOnly = false;
let reviewed = new Set();
let page = 1;
let mobilePane = 'findings';
let pendingLayout = null;
let progress = 0;
let timer;
let loadId = 0;
let savedReviews = {};

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) savedReviews = saved;
} catch {
  // Private browsing and disabled storage still allow an in-page review.
}

function toast(message) {
  const status = $('#toast');
  status.textContent = message;
  status.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { status.hidden = true; }, 3600);
}

function shell(content) {
  app.className = 'app-' + view;
  app.innerHTML = `
    <aside class="sidebar">
      <button class="brand" data-action="home" aria-label="知诺首页">
        <span class="brand-mark">知</span><span class="brand-name">知诺<small>合同审核</small></span>
      </button>
      <nav aria-label="主导航">
        <button class="nav-item active" data-action="home" aria-label="合同审核" title="合同审核">${icon('grid')}<span>合同审核</span></button>
        <button class="nav-item" data-action="samples" aria-label="演示样本" title="演示样本">${icon('file')}<span>演示样本</span></button>
      </nav>
      <button class="nav-item rail-help" data-action="about" aria-label="查看演示说明" title="演示说明">${icon('info')}<span>演示说明</span></button>
    </aside>
    <div class="workspace">
      <header class="topbar">
        <div class="breadcrumb">知诺 <span>/</span> ${view === 'results' ? '合同审阅' : '合同工作台'}</div>
        <button class="mode-badge" data-action="about">脱敏演示 ${icon('info')}</button>
      </header>
      <main id="main" tabindex="-1">${content}</main>
    </div>
    <dialog id="about-dialog">
      <div class="dialog-head"><h2>关于此演示</h2><button class="icon-button" data-action="close-dialog" aria-label="关闭">×</button></div>
      <p>审阅工作台使用两份脱敏合同和已有审核结果。流程播放用于展示审核步骤，原文按脱敏文本排版并保留页码。</p>
      <p>「标记已审阅」记录你看过这条发现，进度按样本保存在当前浏览器。待复核是原审核结果中的判断状态。</p>
      ${data ? `<p class="version-note">结果来源 · ${h(data.version)}</p>` : ''}
      <button class="primary" data-action="close-dialog">我知道了</button>
    </dialog>`;
}

function sampleUrl(id) {
  const url = new URL(location.href);
  url.hash = '';
  if (id) url.searchParams.set('sample', id);
  else url.searchParams.delete('sample');
  return url.pathname + url.search;
}

function setSampleUrl(id) {
  const url = sampleUrl(id);
  if (url !== location.pathname + location.search) history.pushState(null, '', url);
}

function sampleCard(sample) {
  const riskCount = sample.counts.major + sample.counts.general;
  return `<article class="sample-card">
    <div class="sample-icon">${icon('file')}</div>
    <div class="sample-info">
      <h3>${h(sample.name)}</h3><p>${h(sample.subtitle)}</p>
      <p class="sample-facts">${sample.pages} 页 · ${sample.counts.major} 项重大 · ${sample.counts.general} 项一般</p>
    </div>
    <div class="sample-actions">
      <a class="primary small" href="${h(sampleUrl(sample.id))}" data-open="${h(sample.id)}">查看 ${riskCount} 项风险 ${icon('arrow')}</a>
      <button class="text-button" data-start="${h(sample.id)}">播放审核流程</button>
    </div>
  </article>`;
}

function home({ updateUrl = true, focus = false } = {}) {
  clearInterval(timer);
  loadId++;
  if (updateUrl) setSampleUrl(null);
  view = 'home';
  data = null;
  document.title = '知诺 · 合同审核工作台';
  shell(`<div class="home-content">
    <section class="welcome">
      <h1>智能合同审核工作台</h1>
      <p class="subtitle">选择一份脱敏合同，查看买方风险、原文证据和处理建议。</p>
    </section>
    <section id="samples" class="sample-panel" aria-labelledby="sample-heading">
      <div class="section-heading"><h2 id="sample-heading">演示合同</h2><span class="perspective-choice">买方视角（甲方）</span></div>
      <div class="sample-list">${catalog.map(sampleCard).join('')}</div>
      <p id="sample-status" class="sample-load-status" role="status"></p>
    </section>
    <details class="local-preview">
      <summary>体验文件选择入口</summary>
      <p>新合同仅可在本地选择。请使用上方样本体验完整审核流程。</p>
      <label class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="选择本地合同文件">
        <input type="file" id="file-input" accept=".pdf,.doc,.docx" hidden>
        <span class="upload-icon">${icon('upload')}</span>
        <strong>拖拽文件至此，或<span class="upload-link">选择文件</span></strong>
        <span>PDF、Word · 最大 20 MB</span>
      </label>
      <div id="upload-status" class="upload-status" aria-live="polite"></div>
    </details>
  </div>`);
  bindUpload();
  if (focus) $('#main').focus();
}

function bindUpload() {
  const zone = $('#dropzone');
  const input = $('#file-input');
  const status = $('#upload-status');
  const handleFile = file => {
    if (!file) return;
    status.innerHTML = `<strong>${h(file.name)}</strong><p>${h(uploadMessage(file))}</p>
      <button class="text-button" data-action="clear-file">清除选择</button>`;
  };
  input.onchange = () => handleFile(input.files[0]);
  zone.onkeydown = event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    input.click();
  };
  zone.ondragover = event => { event.preventDefault(); zone.classList.add('dragging'); };
  zone.ondragleave = () => zone.classList.remove('dragging');
  zone.ondrop = event => {
    event.preventDefault();
    zone.classList.remove('dragging');
    input.value = '';
    handleFile(event.dataTransfer.files[0]);
  };
}

async function loadSample(id, play, updateUrl = true) {
  if (!catalog.some(sample => sample.id === id)) return;
  const token = ++loadId;
  const status = $('#sample-status');
  if (status) status.textContent = '正在载入演示合同…';
  let loaded;
  try {
    const response = await fetch(`./demo-data/${id}.json`);
    if (!response.ok) throw new Error('样本无法读取');
    loaded = await response.json();
  } catch {
    if (token === loadId) {
      if (status) status.textContent = '载入失败。请检查网络，再点击样本重试。';
      else toast('演示合同暂时无法载入');
    }
    return;
  }
  if (token !== loadId) return;
  if (updateUrl) setSampleUrl(id);

  data = loaded;
  reviewed = readReviewed(savedReviews[id], data.findings);
  filter = 'all';
  query = '';
  pendingOnly = false;
  relatedLayout = null;
  mobilePane = 'findings';
  pendingLayout = null;
  const first = data.findings.find(finding => finding.kind === 'risk' && finding.evidence.length) ?? data.findings[0];
  selected = first?.id ?? null;
  activeEvidence = first?.evidence.length ? 0 : null;
  page = first?.evidence[0]?.page ?? 1;
  if (play) {
    view = 'progress';
    progress = 0;
    renderProgress();
    $('#main').focus();
    timer = setInterval(() => {
      progress++;
      if (progress === stages.length) showResults();
      else updateProgress();
    }, 850);
  } else showResults();
}

function renderProgress() {
  document.title = '审核流程演示 · 知诺';
  shell(`<section class="progress-page panel">
    <span class="progress-emblem">${icon('shield')}</span>
    <h1>审核流程演示</h1>
    <p class="subtitle">${h(data.name)} · ${data.pages} 页 · 买方视角</p>
    <div class="progress-track">
      <progress max="${stages.length}" value="1" aria-label="演示流程进度"></progress>
      <span id="stage-count" role="status"></span>
    </div>
    <ol class="stages"></ol>
    <p class="progress-disclaimer">播放审核步骤并读取已有结果。</p>
    <button class="secondary" data-action="skip">直接查看结果 ${icon('arrow')}</button>
  </section>`);
  updateProgress();
}

function updateProgress() {
  $('progress').value = progress + 1;
  $('#stage-count').textContent = `步骤 ${progress + 1} / ${stages.length}`;
  $('.stages').innerHTML = stages.map(([title, description], index) => {
    const done = index < progress;
    const current = index === progress;
    return `<li class="${done ? 'done' : current ? 'current' : ''}"${current ? ' aria-current="step"' : ''}>
      <span class="stage-icon">${done ? icon('check') : index + 1}</span>
      <div><strong>${title}</strong><p>${description}</p></div>
      <small>${done ? '已展示' : current ? '展示中' : '待展示'}</small>
    </li>`;
  }).join('');
}

function label(finding) {
  if (finding.kind === 'review') return '待人工复核';
  if (finding.kind === 'advice') return '建议与说明';
  return finding.level;
}

function tone(finding) {
  if (finding.kind !== 'risk') return finding.kind;
  return finding.level === '重大风险' ? 'major' : 'general';
}

function showResults() {
  clearInterval(timer);
  view = 'results';
  document.title = data.name + ' · 知诺';
  const stats = counts(data.findings);
  const filters = [['all', '全部', stats.all], ...categories.map(([key, , short]) => [key, short, stats[key]])];
  shell(`<div class="result-heading">
    <div class="contract-heading">
      <button class="icon-button back-link" data-action="home" aria-label="返回样本列表" title="返回样本列表">←</button>
      <div><h1>${h(data.name)}</h1><p>${data.pages} 页 · 买方视角 · 脱敏样本</p></div>
    </div>
    <button class="secondary" data-action="export" aria-label="导出演示摘要" title="导出演示摘要">${icon('download')}<span>导出摘要</span></button>
  </div>
  <div class="mobile-switch" role="group" aria-label="审阅面板">
    <button data-pane="findings" aria-controls="findings-pane">审核发现</button>
    <button data-pane="document" aria-controls="document-pane">合同原文</button>
  </div>
  <section class="review-workspace">
    <section class="document-pane" id="document-pane" aria-label="合同原文">
      <div class="document-toolbar">
        <h2>合同原文</h2><span class="document-type">脱敏文本</span>
        <div class="page-controls">
          <button class="icon-button" data-action="prev" aria-label="上一页">‹</button>
          <label><select id="page-select" aria-label="选择合同页码">${Array.from({ length: data.pages }, (_, index) => `<option>${index + 1}</option>`).join('')}</select> / ${data.pages}</label>
          <button class="icon-button" data-action="next" aria-label="下一页">›</button>
        </div>
      </div>
      <div class="document-scroll" id="document-scroll"></div>
      <div class="document-footer">${icon('link')} 点击段落旁数字查看关联发现</div>
    </section>
    <section class="findings-pane" id="findings-pane" aria-label="审核发现">
      <div class="pane-heading"><h2>审核发现 <span class="count-bubble">${stats.all}</span></h2><span id="confirmation-count" role="status"></span></div>
      <div class="summary-strip">${categories.map(([key, title]) => `
        <button class="summary-cell ${key}" data-filter="${key}"><strong>${stats[key]}</strong><span><i class="severity-dot"></i>${title}</span></button>`).join('')}</div>
      <div id="findings-controls">
        <div class="filter-tabs" role="group" aria-label="筛选审核发现">${filters.map(([key, title, count]) => `<button data-filter="${key}">${title}<span>${count}</span></button>`).join('')}</div>
        <label class="search-box">${icon('search')}<input id="risk-search" type="search" placeholder="搜索风险或规则编号" aria-label="搜索审核发现"></label>
        <div class="filter-status">
          <label><input id="pending-only" type="checkbox"> 仅看未审阅</label>
          <span id="visible-count" role="status"></span>
        </div>
      </div>
      <div id="related-note" class="related-note" hidden>
        <span id="related-description"></span><button class="text-button" data-action="exit-related">返回原列表</button>
      </div>
      <div class="finding-list" id="finding-list"></div>
    </section>
  </section>`);
  $('#page-select').onchange = event => {
    page = Number(event.target.value);
    renderDocument({ resetScroll: true });
  };
  $('#risk-search').oninput = event => {
    query = event.target.value;
    refreshFindings();
  };
  $('#pending-only').onchange = event => {
    pendingOnly = event.target.checked;
    refreshFindings();
  };
  showPane(mobilePane, false);
  renderFindings();
  renderDocument({ focusLayout: selectedFinding()?.evidence[activeEvidence]?.layout });
  $('#main').focus({ preventScroll: true });
}

function showPane(pane, focus = true) {
  mobilePane = pane;
  $('.review-workspace').dataset.pane = pane;
  document.querySelectorAll('.mobile-switch button').forEach(button => {
    button.setAttribute('aria-pressed', button.dataset.pane === pane);
  });
  if (focus && mobileScreen.matches) {
    const tab = document.querySelector(`.mobile-switch [data-pane="${pane}"]`);
    tab.focus({ preventScroll: true });
    tab.scrollIntoView({ block: 'nearest' });
  }
  if (pane === 'document' && pendingLayout) {
    scrollToLayout(pendingLayout);
    pendingLayout = null;
  }
}

function selectedFinding() {
  return data.findings.find(finding => finding.id === selected);
}

function filteredFindings() {
  return visibleFindings(data.findings, { filter, query, pendingOnly, reviewed, relatedLayout });
}

function findingDetail(finding) {
  const quotes = finding.evidence.map((evidence, index) => `<button class="evidence-quote"
      data-evidence="${index}" aria-pressed="${index === activeEvidence}">
    <span>${icon('link')}<b class="evidence-caption">第 ${evidence.page} 页 · ${index === activeEvidence ? '当前证据' : '定位原文'}</b></span>
    <q>${h(evidence.quote || '参见关联原文块')}</q>
  </button>`).join('');
  const absence = finding.absence;
  const proof = absence
    ? `<strong>历史缺失依据</strong><p>${h(absence.basis)}</p>
      <small>覆盖状态：${h(absence.coverage === 'FULL_TEXT_NO_CANDIDATE' ? '已检索完成解析的材料，未找到候选依据' : absence.coverage)}<br>历史检索了 ${absence.searched} 个原文块。范围取决于当时提交的合同及附件。</small>`
    : '<strong>暂无可定位的直接引文</strong><p>可浏览样本全文，结合合同内容判断。</p>';
  return `<div class="finding-detail">
    <p>${h(finding.analysis)}</p>
    ${quotes ? `<div class="detail-label">原文证据 <span>${finding.evidence.length} 处</span></div>${quotes}` :
      `<div class="missing-proof">${proof}<button class="text-button" data-action="browse">浏览合同全文</button></div>`}
    ${finding.suggestion ? `<div class="suggestion"><strong>处理建议</strong><p>${h(finding.suggestion)}</p></div>` : ''}
    <details class="rule-disclosure"><summary>审查规则 <span>${finding.rules.length} 项来源</span></summary>
      <div class="rule-list">${finding.rules.map(rule => `<code>${h(rule)}</code>`).join('') || '<span>历史审核说明</span>'}</div>
    </details>
    <button class="confirm-button" data-confirm="${h(finding.id)}" aria-pressed="${reviewed.has(finding.id)}">
      ${icon('check')}${reviewed.has(finding.id) ? '撤销已审阅' : '标记已审阅'}
    </button>
  </div>`;
}

function renderFindings(visible = filteredFindings()) {
  $('#finding-list').innerHTML = visible.length ? visible.map(finding => {
    const expanded = finding.id === selected;
    return `<article class="finding-card ${tone(finding)} ${expanded ? 'selected' : ''}" id="finding-${h(finding.id)}">
      <button class="finding-title" data-select="${h(finding.id)}" aria-expanded="${expanded}">
        <div><div class="finding-tags"><span class="severity-label ${tone(finding)}">${h(label(finding))}</span>
          <span>${h(finding.category)}</span>${reviewed.has(finding.id) ? '<span class="confirmed">已审阅</span>' : ''}</div>
          <h3>${h(finding.title)}</h3></div>${icon('chevron')}
      </button>
      ${expanded ? findingDetail(finding) : ''}
    </article>`;
  }).join('') : `<div class="empty-state">
    <h3>${pendingOnly && reviewed.size === data.findings.length ? '已审阅全部发现' : '没有匹配的审核发现'}</h3>
    <button class="secondary" data-action="clear-filters">查看全部</button>
  </div>`;
  $('#confirmation-count').textContent = `已审阅 ${reviewed.size} / ${data.findings.length}`;
  $('#visible-count').textContent = `显示 ${visible.length} 项`;
  $('#findings-controls').hidden = Boolean(relatedLayout);
  $('#related-note').hidden = !relatedLayout;
  if (relatedLayout) $('#related-description').textContent = `当前段落关联 ${visible.length} 项`;
  document.querySelectorAll('[data-filter]').forEach(button => {
    button.setAttribute('aria-pressed', String(!relatedLayout && button.dataset.filter === filter));
    button.disabled = Boolean(relatedLayout);
  });
}

function renderTable(text, quotes) {
  const lines = text.split('\n').filter(line =>
    line.trim().startsWith('|') && !/^\s*\|[\s:|-]+\|\s*$/.test(line));
  return `<div class="table-wrap"><table>${lines.map((line, index) => {
    const tag = index ? 'td' : 'th';
    const cells = line.trim().slice(1, -1).split('|');
    return `<tr>${cells.map(cell => {
      const value = cell.trim();
      const matching = quotes.map(quote => quote.includes(value) && value.length > 1 ? value : quote);
      return `<${tag}>${highlight(value, matching)}</${tag}>`;
    }).join('')}</tr>`;
  }).join('')}</table></div>`;
}

function renderDocument({ focusLayout, resetScroll = false } = {}) {
  const finding = selectedFinding();
  const pane = $('#document-scroll');
  const scroll = pane.scrollTop;
  $('#page-select').value = page;
  $('[data-action="prev"]').disabled = page <= 1;
  $('[data-action="next"]').disabled = page >= data.pages;
  const rows = data.layouts.filter(layout => layout.page === page);
  pane.innerHTML = `<div class="paper"><header class="paper-header">
    <span>合同原文 / 脱敏副本</span><span>${String(page).padStart(2, '0')}</span></header>
    ${rows.map(layout => {
      const count = data.findings.filter(item => item.evidence.some(evidence => evidence.layout === layout.id)).length;
      const active = finding?.evidence[activeEvidence]?.layout === layout.id;
      const quotes = finding?.evidence.filter(evidence => evidence.layout === layout.id && evidence.exact)
        .map(evidence => evidence.quote) ?? [];
      const content = layout.text.trim().startsWith('|') ? renderTable(layout.text, quotes) :
        `<p class="${/^第.{1,5}条/.test(layout.text) ? 'clause-heading' : ''}">${highlight(layout.text, quotes)}</p>`;
      return `<div class="text-block ${active ? 'linked' : ''}" id="layout-${h(layout.id)}">
        ${count ? `<button class="block-indicator" data-layout="${h(layout.id)}" aria-label="查看此段关联的 ${count} 项审核发现">${count}</button>` : ''}
        ${content}
      </div>`;
    }).join('')}
    <footer class="paper-footer">${h(data.name)} · ${page} / ${data.pages}</footer></div>`;
  pane.scrollTop = resetScroll ? 0 : scroll;
  pendingLayout = null;
  if (focusLayout && pane.clientHeight) scrollToLayout(focusLayout);
  else if (focusLayout) pendingLayout = focusLayout;
}

function scrollToLayout(id) {
  const target = document.getElementById('layout-' + id);
  const pane = $('#document-scroll');
  if (target) pane.scrollTop += target.getBoundingClientRect().top - pane.getBoundingClientRect().top - 24;
}

function revealFinding() {
  const card = document.getElementById('finding-' + selected);
  const list = $('#finding-list');
  if (card) list.scrollTop += card.getBoundingClientRect().top - list.getBoundingClientRect().top;
}

function focusSelected() {
  document.getElementById('finding-' + selected)?.querySelector('button').focus({ preventScroll: true });
}

function selectFinding(id) {
  if (selected === id) {
    selected = null;
    activeEvidence = null;
    renderFindings();
    renderDocument();
    document.getElementById('finding-' + id)?.querySelector('button').focus({ preventScroll: true });
    return;
  }
  selected = id;
  const evidence = selectedFinding().evidence;
  const relatedIndex = relatedLayout ? evidence.findIndex(item => item.layout === relatedLayout) : -1;
  activeEvidence = evidence.length ? Math.max(0, relatedIndex) : null;
  renderFindings();
  revealFinding();
  focusSelected();
  if (evidence.length) page = evidence[activeEvidence].page;
  renderDocument({ focusLayout: evidence[activeEvidence]?.layout });
}

function openEvidence(index) {
  const quotes = selectedFinding().evidence;
  const evidence = quotes[index];
  activeEvidence = index;
  page = evidence.page;
  showPane('document');
  document.querySelectorAll('[data-evidence]').forEach(button => {
    const buttonIndex = Number(button.dataset.evidence);
    const active = buttonIndex === index;
    button.setAttribute('aria-pressed', String(active));
    button.querySelector('.evidence-caption').textContent = `第 ${quotes[buttonIndex].page} 页 · ${active ? '当前证据' : '定位原文'}`;
  });
  renderDocument({ focusLayout: evidence.layout });
}

function openRelated(layout) {
  relatedLayout = layout;
  const related = filteredFindings();
  const current = related.find(finding => finding.id === selected) ?? related[0];
  selected = current.id;
  activeEvidence = current.evidence.findIndex(evidence => evidence.layout === layout);
  renderFindings(related);
  showPane('findings', false);
  revealFinding();
  focusSelected();
  renderDocument();
}

function refreshFindings({ resetScroll = true } = {}) {
  const visible = filteredFindings();
  if (!visible.some(finding => finding.id === selected)) {
    selected = null;
    activeEvidence = null;
    renderDocument();
  }
  renderFindings(visible);
  if (resetScroll) $('#finding-list').scrollTop = 0;
}

function toggleReviewed(id) {
  if (reviewed.has(id)) reviewed.delete(id);
  else reviewed.add(id);
  savedReviews[data.id] = [...reviewed];
  try {
    localStorage.setItem(storageKey, JSON.stringify(savedReviews));
  } catch {
    toast('当前浏览器无法保存进度，审阅状态仅保留在本次访问中');
  }
  refreshFindings({ resetScroll: false });
  const card = document.getElementById('finding-' + id);
  const nextFocus = card?.querySelector('[data-confirm]') ?? $('#pending-only');
  nextFocus.focus({ preventScroll: true });
}

function exportSummary() {
  const stats = counts(data.findings);
  const lines = [
    `知诺 · ${data.name} · 演示审阅摘要`,
    data.version,
    '买方视角 · 脱敏样本 · 历史结果',
    `重大风险 ${stats.major} 项 · 一般风险 ${stats.general} 项 · 待复核 ${stats.review} 项 · 建议 ${stats.advice} 项`,
    `当前浏览器已审阅 ${reviewed.size} / ${stats.all} 项`,
    '',
  ];
  for (const finding of data.findings) {
    lines.push(`${finding.id} [${label(finding)}] ${finding.title}`, finding.analysis, ...evidenceSummary(finding));
    if (finding.suggestion) lines.push('处理建议：' + finding.suggestion);
    lines.push(reviewed.has(finding.id) ? '进度：已审阅' : '进度：未审阅', '');
  }
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `知诺-${data.name}-演示摘要.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('已导出演示摘要');
}

app.addEventListener('click', event => {
  const target = event.target.closest('button, a[data-open]');
  if (!target) return;
  const action = target.dataset;
  if (action.open) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    return loadSample(action.open, false);
  }
  if (action.start) return loadSample(action.start, true);
  if (action.pane) {
    showPane(action.pane);
    if (action.pane === 'findings') revealFinding();
    return;
  }
  if (action.filter) {
    filter = action.filter;
    refreshFindings();
    return;
  }
  if (action.select) return selectFinding(action.select);
  if (action.evidence !== undefined) return openEvidence(Number(action.evidence));
  if (action.layout) return openRelated(action.layout);
  if (action.confirm) return toggleReviewed(action.confirm);
  switch (action.action) {
    case 'home': return home({ focus: true });
    case 'samples':
      home();
      $('#samples').scrollIntoView({ block: 'start' });
      return;
    case 'about': return $('#about-dialog').showModal();
    case 'close-dialog': return $('#about-dialog').close();
    case 'skip': return showResults();
    case 'export': return exportSummary();
    case 'clear-file':
      $('#file-input').value = '';
      $('#upload-status').replaceChildren();
      return $('#dropzone').focus();
    case 'prev':
      page--;
      return renderDocument({ resetScroll: true });
    case 'next':
      page++;
      return renderDocument({ resetScroll: true });
    case 'exit-related':
      relatedLayout = null;
      refreshFindings();
      return $('#risk-search').focus();
    case 'clear-filters':
      filter = 'all';
      query = '';
      pendingOnly = false;
      $('#risk-search').value = '';
      $('#pending-only').checked = false;
      refreshFindings();
      return $('#risk-search').focus();
    case 'browse':
      page = 1;
      showPane('document');
      return renderDocument({ resetScroll: true });
  }
});

function renderFromUrl() {
  const id = new URLSearchParams(location.search).get('sample');
  home({ updateUrl: false });
  if (id && catalog.some(sample => sample.id === id)) loadSample(id, false, false);
}

document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => event.preventDefault());

try {
  const response = await fetch('./demo-data/catalog.json');
  if (!response.ok) throw new Error('样本目录无法读取');
  catalog = await response.json();
  window.addEventListener('popstate', renderFromUrl);
  renderFromUrl();
} catch {
  app.innerHTML = `<main class="load-error"><h1>暂时无法载入演示样本</h1>
    <p>请检查网络后重试。</p><button class="secondary" id="retry-load">重新载入</button></main>`;
  $('#retry-load').onclick = () => location.reload();
}
