import {
  escapeHtml as h, counts, highlight, uploadMessage, visibleFindings, findingLabel,
  readReviewed, readDecisions, reviewOutcomes, needsReviewNote, maxNoteLength, reviewError,
  nextUndecided, buildReviewSummary,
  evaluationMetrics, resolveCaseEvidence,
} from './demo-model.js?v=8';
const $=s=>document.querySelector(s),app=$('#app');
const icons={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',file:'M14 2H5v20h14V7z M14 2v6h5 M8 12h8 M8 16h6',arrow:'M5 12h14 M14 7l5 5-5 5',upload:'M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5',check:'M5 12l4 4L19 6',search:'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',shield:'M12 2l8 4v6c0 6-8 10-8 10S4 18 4 12V6z M8 12l3 3 5-6',clock:'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',info:'M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',download:'M12 3v13 M7 11l5 5 5-5 M4 17v4h16v-4',chevron:'M9 5l7 7-7 7'};
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.file}"/></svg>`;
const legacyStorageKey = 'zhinuo-demo.reviewed.v1';
const storageKey = 'zhinuo-demo.decisions.v1';
const caseAnchors = new Map([
  ['case', 'bs007-case'], ['missed', 'bs005-case'], ['dedup', 'bs010-case'], ['payment', 'bs005-payment-case'],
]);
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
let caseEvidence = null;
let relatedLayout = null;
let filter = 'all';
let query = '';
let outcomeFilter = 'all';
let decisions = new Map();
let previouslyViewed = new Set();
let drafts = new Map();
let page = 1;
let mobilePane = 'findings';
let pendingLayout = null;
let progress = 0;
let timer;
let loadId = 0;
const sampleDrafts = new Map();
const sessionDecisions = new Map();
let evaluationRequest;

function loadEvaluation() {
  evaluationRequest ??= fetch('./demo-data/evaluation.json?v=8').then(response => {
    if (!response.ok) throw new Error('评测摘要无法读取');
    return response.json();
  }).catch(error => {
    evaluationRequest = undefined;
    throw error;
  });
  return evaluationRequest;
}

function readStorage(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // The current session can still run when local storage is unavailable.
  }
  return {};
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
        <div class="breadcrumb">知诺 <span>/</span> ${view === 'results' ? '合同审阅' : view === 'evaluation' ? '评测与改进' : '合同工作台'}</div>
        <button class="mode-badge" data-action="about">脱敏演示 ${icon('info')}</button>
      </header>
      <main id="main" tabindex="-1">${content}</main>
    </div>
    <dialog id="about-dialog">
      <div class="dialog-head"><h2>关于此演示</h2><button class="icon-button" data-action="close-dialog" aria-label="关闭">×</button></div>
      <p>审阅工作台使用两份脱敏合同和已有审核结果。流程播放用于展示审核步骤，原文按脱敏文本排版并保留页码。</p>
      <p>处理结论和备注按样本保存在当前浏览器，导出摘要时一并记录。风险等级和原文证据来自历史结果。</p>
      ${data ? `<p class="version-note">结果来源 · ${h(data.version)}</p>` : ''}
      <button class="primary" data-action="close-dialog">我知道了</button>
    </dialog>`;
}

function sampleUrl(id, layoutId) {
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.delete('view');
  url.searchParams.delete('evidence');
  if (id) url.searchParams.set('sample', id);
  else url.searchParams.delete('sample');
  if (layoutId) url.searchParams.set('evidence', layoutId);
  return url.pathname + url.search;
}

function evaluationUrl(section) {
  const url = new URL(sampleUrl(null), location.href);
  url.searchParams.set('view', 'evaluation');
  if (caseAnchors.has(section)) url.hash = caseAnchors.get(section);
  return url.pathname + url.search + url.hash;
}

function setRoute(url) {
  if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url);
}

function caseLink(text, section = 'case') {
  return `<a class="text-button" href="${h(evaluationUrl(section))}" data-evaluation="${h(section)}">${h(text)} ${icon('arrow')}</a>`;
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
  if (updateUrl) setRoute(sampleUrl(null));
  view = 'home';
  data = null;
  document.title = '知诺 · 合同审核工作台';
  shell(`<div class="home-content">
    <section class="welcome home-welcome">
      <div><h1>智能合同审核工作台</h1>
        <p class="subtitle">选择一份脱敏合同，查看买方风险、原文证据和处理建议。</p></div>
      <a class="secondary evaluation-entry" href="${h(evaluationUrl())}" data-evaluation="overview">评测与改进 ${icon('arrow')}</a>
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

const percent = value => `${(100 * value).toFixed(2)}%`;

function metricComparison(samples) {
  const phases = [['first', '首次盲测'], ['replay', '离线回放']];
  return `<div class="evaluation-metrics">${phases.map(([phase, title]) => {
    const { tp, fp, fn, precision, recall, f1 } = evaluationMetrics(samples, phase);
    return `<div class="metric-card ${phase}">
      <h4>${title}</h4>
      <dl>
        <div><dt>精确率</dt><dd>${percent(precision)}</dd></div>
        <div><dt>召回率</dt><dd>${percent(recall)}</dd></div>
        <div><dt>F1</dt><dd>${percent(f1)}</dd></div>
      </dl>
      <p>命中 ${tp} · 误报 ${fp} · 漏报 ${fn}</p>
    </div>`;
  }).join('')}</div>`;
}

function benchmarkRows(samples) {
  return samples.map(item => `<tr>
    <th scope="row">${h(item.label)}</th>
    <td>${item.first.tp + item.first.fn} / ${item.deferred}</td>
    <td>${percent(evaluationMetrics([item], 'first').f1)}</td>
    <td>${percent(evaluationMetrics([item], 'replay').f1)}</td>
  </tr>`).join('');
}

function attributionOverview(items) {
  const fields = [
    ['stage', '错在哪一步'],
    ['verification', '怎么确认根因'],
    ['fix', '后来怎么修'],
    ['remaining', '验证与人工裁定'],
  ];
  return `<section class="evaluation-section" aria-labelledby="badcase-overview">
    <h2 id="badcase-overview">Badcase 归因总览</h2>
    <p class="evaluation-context">先回原页核对，再沿着解析、字段、审查输入和输出查找问题。展开任一类查看证据、修复和验证状态。</p>
    <div class="attribution-list">
      ${items.map(item => `<details class="attribution-item">
        <summary>
          <span class="attribution-title">${h(item.title)}</span>
          <span class="attribution-status">${h(item.status)}</span>
          <span class="attribution-finding">${h(item.finding)}</span>
          ${icon('chevron')}
        </summary>
        <dl>${fields.map(([key, title]) => `<div><dt>${title}</dt><dd>${h(item[key])}</dd></div>`).join('')}</dl>
      </details>`).join('')}
    </div>
    <nav class="evaluation-case-links" aria-label="评测案例">
      ${caseLink('查看 BS007 误报案例')}
      ${caseLink('查看 BS005 漏报案例', 'missed')}
      ${caseLink('查看 BS010 重复计数案例', 'dedup')}
      ${caseLink('查看 BS005 字段抽取案例', 'payment')}
    </nav>
  </section>`;
}

function missedCaseContent({ title, summary, references, steps, evaluation }) {
  return `<section class="evaluation-section" aria-labelledby="bs005-case">
    <p class="evaluation-context">漏报案例 · BS005 · 买方视角</p>
    <h2 id="bs005-case" tabindex="-1">${h(title)}</h2>
    <p class="evaluation-note">${h(summary)}</p>
    <h3>引用关系（脱敏摘要）</h3>
    <div class="case-comparison">
      ${references.map(item => `<div class="case-result">
        <strong>${h(item.title)}</strong><span>${h(item.summary)}</span>
      </div>`).join('')}
    </div>
    <ol class="missed-steps">
      ${steps.map(step => `<li><h3>${h(step.title)}</h3><p>${h(step.detail)}</p></li>`).join('')}
    </ol>
    <div class="case-result missed-evaluation">
      <strong>历史重跑 · 引用证据已补齐，独立风险仍未命中</strong>
      <span>${h(evaluation)}</span>
    </div>
  </section>`;
}

function caseRuleList(rules) {
  return `<ul class="case-rule-list" aria-label="规则来源">
    ${rules.map(rule => `<li><code>${h(rule)}</code></li>`).join('')}
  </ul>`;
}

function dedupCaseContent({ title, summary, sources, match, merge, merged, validation }) {
  return `<section class="evaluation-section" aria-labelledby="bs010-case">
    <p class="evaluation-context">重复计数案例 · BS010 · 买方视角</p>
    <h2 id="bs010-case" tabindex="-1">${h(title)}</h2>
    <p class="evaluation-note">${h(summary)}</p>
    <h3>合并前的两路发现（脱敏摘要）</h3>
    <div class="case-comparison">
      ${sources.map(item => `<div class="case-result">
        <strong>${h(item.label)}</strong><span>${h(item.evidence)}</span>${caseRuleList(item.rules)}
      </div>`).join('')}
    </div>
    <div class="case-analysis">
      <div><h3>怎么确认重复</h3><p>${h(match)}</p></div>
      <div><h3>怎么合并并保留来源</h3><p>${h(merge)}</p></div>
    </div>
    <h3>合并后保留的两项风险</h3>
    <div class="case-comparison">
      ${merged.map(item => `<div class="case-result replay">
        <strong>${h(item.label)}</strong><span>${h(item.evidence)}</span>${caseRuleList(item.rules)}
      </div>`).join('')}
    </div>
    <p class="evaluation-note case-verification">${h(validation)}</p>
  </section>`;
}

function paymentCaseContent({ title, evidence, cause, resolution, retained, validation }) {
  return `<section class="evaluation-section" aria-labelledby="bs005-payment-case">
    <p class="evaluation-context">字段抽取案例 · BS005 · 买方视角</p>
    <h2 id="bs005-payment-case" tabindex="-1">${h(title)}</h2>
    <div class="case-result">
      <strong>方案选择依据（脱敏摘要）</strong><span>${h(evidence)}</span>
    </div>
    <div class="case-analysis">
      <div><h3>旧版为什么混进去了</h3><p>${h(cause)}</p></div>
      <div><h3>怎么根据原文判断生效方案</h3><p>${h(resolution)}</p></div>
    </div>
    <h3>真实重跑保留的付款节点</h3>
    <div class="case-comparison">
      ${retained.map(node => `<div class="case-result replay">
        <strong>${h(node.label)}</strong><span>${h(node.condition)}</span>
      </div>`).join('')}
    </div>
    <p class="evaluation-note case-verification">${h(validation)}</p>
  </section>`;
}

function evaluationContent({ samples, attribution, caseStudy, missedCase, dedupCase, paymentCase }) {
  const sample = samples[caseStudy.referenceIndex];
  const scored = samples.reduce((total, item) => total + item.first.tp + item.first.fn, 0);
  const deferred = samples.reduce((total, item) => total + item.deferred, 0);
  return `<div class="evaluation-content">
    <div class="evaluation-heading">
      <button class="text-button" data-action="home">← 返回合同工作台</button>
      <h1>评测与改进</h1>
    </div>
    ${attributionOverview(attribution)}
    <section class="evaluation-section" aria-labelledby="bs007-case">
      <p class="evaluation-context">误报案例 · BS007 · 线路设备采购协议 · 买方视角 · <code>${h(caseStudy.rule)}</code></p>
      <h2 id="bs007-case" tabindex="-1">${h(caseStudy.title)}</h2>
      <div class="case-comparison">
        <div class="case-result first"><span>修复前 · 首次盲测</span><strong>重大风险 · ${h(caseStudy.firstOutput)}</strong></div>
        <div class="case-result replay"><span>修复后 · 离线回放</span><strong>${h(caseStudy.replayOutput)}</strong></div>
      </div>
      <h3>原文证据</h3>
      <div class="case-sources">
        ${caseStudy.evidence.map(item => `<a class="case-source" href="${h(sampleUrl(caseStudy.sampleId, item.layout))}"
          data-open="${h(caseStudy.sampleId)}" data-case-layout="${h(item.layout)}">
          <span class="case-source-label">${h(item.label)} <span>定位原文 ${icon('arrow')}</span></span>
          <q>${h(item.quote)}</q>
        </a>`).join('')}
      </div>
      <div class="case-analysis">
        <div><h3>误报原因</h3><p>${h(caseStudy.cause)}</p></div>
        <div><h3>通用修复</h3><p>${h(caseStudy.fix)}</p></div>
      </div>
      <h3>BS007 回归结果</h3>
      <p class="evaluation-note">${sample.first.tp + sample.first.fn} 条参考风险纳入计分，${sample.deferred} 条暂缓。修复后的回放复用了首次模型响应，保留 ${sample.replay.tp} 条正确命中，仍有 ${sample.replay.fn} 条漏报。</p>
      ${metricComparison([sample])}
      <p class="evaluation-note">首次盲测版本 <code>${h(caseStudy.firstVersion)}</code>，离线回放使用后续修复逻辑与同一份冻结参考标注。</p>
    </section>
    ${missedCaseContent(missedCase)}
    ${dedupCaseContent(dedupCase)}
    ${paymentCaseContent(paymentCase)}
    <section class="evaluation-section" aria-labelledby="benchmark-title">
      <h2 id="benchmark-title">脱敏评测集摘要</h2>
      <p class="evaluation-context">${samples.length} 份买卖合同 · 买方视角 · ${scored} 条参考风险纳入计分 · ${deferred} 条暂缓计分</p>
      ${metricComparison(samples)}
      <details class="evaluation-breakdown">
        <summary>查看各样本成绩</summary>
        <div class="table-wrap"><table>
          <thead><tr><th>脱敏样本</th><th>纳入 / 暂缓</th><th>首次盲测 F1</th><th>离线回放 F1</th></tr></thead>
          <tbody>${benchmarkRows(samples)}</tbody>
        </table></div>
      </details>
      <p class="evaluation-note">首次盲测保留每份合同在当时版本下的首次结果。离线回放复用这些首次响应验证修复。两组分别合计命中、误报和漏报后计算指标。</p>
      <p class="evaluation-note">参考标注在首次运行前由用户确认冻结，属于候选参考。暂缓项排除在分母外，转人工复核的结果不算命中。此处展示历史成绩，最新版的泛化表现需要以新的盲测衡量。</p>
    </section>
  </div>`;
}

async function showEvaluation(section, updateUrl = true) {
  clearInterval(timer);
  const token = ++loadId;
  if (updateUrl) setRoute(evaluationUrl(section));
  view = 'evaluation';
  data = null;
  document.title = '评测与改进 · 知诺';
  shell('<div class="evaluation-content"><p role="status">正在载入评测摘要…</p></div>');
  try {
    const report = await loadEvaluation();
    if (token !== loadId) return;
    shell(evaluationContent(report));
    if (caseAnchors.has(section)) document.getElementById(caseAnchors.get(section)).focus();
    else {
      window.scrollTo(0, 0);
      $('#main').focus({ preventScroll: true });
    }
  } catch {
    if (token !== loadId) return;
    shell(`<div class="evaluation-content"><h1>评测摘要暂时无法载入</h1>
      <a class="secondary" href="${h(evaluationUrl(section))}" data-evaluation="${section}">重新载入</a>
      <button class="text-button" data-action="home">返回合同工作台</button></div>`);
  }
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

async function loadSample(id, play, updateUrl = true, layoutId = null) {
  if (!catalog.some(sample => sample.id === id)) return;
  const token = ++loadId;
  const status = $('#sample-status');
  if (status) status.textContent = '正在载入演示合同…';
  let loaded;
  let evidence;
  try {
    const [response, report] = await Promise.all([
      fetch(`./demo-data/${id}.json`),
      layoutId ? loadEvaluation().catch(() => null) : null,
    ]);
    if (!response.ok) throw new Error('样本无法读取');
    loaded = await response.json();
    evidence = report ? resolveCaseEvidence(report.caseStudy, loaded, layoutId) : null;
  } catch {
    if (token === loadId) {
      if (status) status.textContent = '载入失败。请检查网络，再点击样本重试。';
      else toast('演示合同暂时无法载入');
    }
    return;
  }
  if (token !== loadId) return;
  if (updateUrl) setRoute(sampleUrl(id, evidence?.layout));

  data = loaded;
  caseEvidence = evidence;
  decisions = readDecisions(readStorage(storageKey)[id], data.findings);
  for (const [findingId, record] of sessionDecisions.get(id) ?? []) decisions.set(findingId, record);
  previouslyViewed = readReviewed(readStorage(legacyStorageKey)[id], data.findings);
  if (!sampleDrafts.has(id)) sampleDrafts.set(id, new Map());
  drafts = sampleDrafts.get(id);
  filter = 'all';
  query = '';
  outcomeFilter = 'all';
  relatedLayout = null;
  mobilePane = caseEvidence ? 'document' : 'findings';
  pendingLayout = null;
  const first = data.findings.find(finding => !decisions.has(finding.id)) ?? data.findings[0];
  selected = caseEvidence ? null : first?.id ?? null;
  activeEvidence = !caseEvidence && first?.evidence.length ? 0 : null;
  page = caseEvidence?.page ?? first?.evidence[0]?.page ?? 1;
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
  if (layoutId && !caseEvidence) toast('案例证据暂时无法定位，已打开合同。');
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
    <div class="result-actions">
      ${data.id === 'bs007' ? caseLink('查看修复前后') : ''}
      <button class="secondary" data-action="export" aria-label="导出演示摘要" title="导出演示摘要">${icon('download')}<span>导出摘要</span></button>
    </div>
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
      <div id="case-evidence-bar" class="case-evidence-bar"${caseEvidence ? '' : ' hidden'}>
        <span>案例证据 · ${h(caseEvidence?.label)}</span>${caseLink('返回修复案例')}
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
        <label class="search-box">${icon('search')}<input id="risk-search" type="search" placeholder="搜索风险、规则编号或备注" aria-label="搜索审核发现"></label>
        <div class="filter-status">
          <label>人工结论
            <select id="outcome-filter" aria-label="按处理结论筛选">
              <option value="all">全部结论</option><option value="undecided">待判定</option>
              ${Object.entries(reviewOutcomes).map(([value, title]) => `<option value="${value}">${title}</option>`).join('')}
            </select>
          </label>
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
  $('#outcome-filter').onchange = event => {
    outcomeFilter = event.target.value;
    refreshFindings();
  };
  showPane(mobilePane, false);
  renderFindings();
  renderDocument({ focusLayout: caseEvidence?.layout ?? selectedFinding()?.evidence[activeEvidence]?.layout });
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
  return visibleFindings(data.findings, { filter, query, outcomeFilter, decisions, relatedLayout });
}

function reviewState(id) {
  if (drafts.has(id)) return '有未保存修改';
  if (sessionDecisions.get(data.id)?.has(id)) return '本次访问暂存';
  return decisions.has(id) ? '已保存' : '';
}

function reviewForm(id) {
  const saved = decisions.get(id);
  const draft = drafts.get(id);
  const { outcome, note } = draft ?? saved ?? { outcome: '', note: '' };
  return `<form class="review-form" data-review-id="${h(id)}" novalidate>
    <div class="review-field"><label for="review-outcome">处理结论</label>
      <select id="review-outcome" name="outcome" required>
        <option value="">选择结论</option>
        ${Object.entries(reviewOutcomes).map(([value, title]) => `<option value="${value}"${value === outcome ? ' selected' : ''}>${title}</option>`).join('')}
      </select>
    </div>
    <div class="review-field"><label for="review-note">审阅备注</label>
      <textarea id="review-note" name="note" rows="3" maxlength="${maxNoteLength}" placeholder="记录原因、修改要求或待补材料"
        aria-describedby="review-note-hint"${needsReviewNote(outcome) ? ' required' : ''}>${h(note)}</textarea>
    </div>
    <p id="review-note-hint" class="review-hint">「待补证」和「判定不适用」需填写原因。</p>
    <p class="review-error" role="alert" hidden></p>
    <div class="review-actions">
      <span class="review-state">${reviewState(id)}</span>
      <button class="primary" type="submit">保存并下一条 ${icon('arrow')}</button>
    </div>
  </form>`;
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
    ${reviewForm(finding.id)}
  </div>`;
}

function renderFindings(visible = filteredFindings()) {
  $('#finding-list').innerHTML = visible.length ? visible.map(finding => {
    const expanded = finding.id === selected;
    const decision = decisions.get(finding.id);
    const outcome = decision ? reviewOutcomes[decision.outcome] : previouslyViewed.has(finding.id) ? '已查看 · 待判定' : '';
    return `<article class="finding-card ${tone(finding)} ${expanded ? 'selected' : ''}" id="finding-${h(finding.id)}">
      <button class="finding-title" data-select="${h(finding.id)}" aria-expanded="${expanded}">
        <div><div class="finding-tags"><span class="severity-label ${tone(finding)}">${h(findingLabel(finding))}</span>
          <span>${h(finding.category)}</span>${outcome ? `<span class="outcome-tag">${h(outcome)}</span>` : ''}</div>
          <h3>${h(finding.title)}</h3></div>${icon('chevron')}
      </button>
      ${expanded ? findingDetail(finding) : ''}
    </article>`;
  }).join('') : `<div class="empty-state">
    <h3>${outcomeFilter === 'undecided' && decisions.size === data.findings.length ? '全部发现已给出结论' : '没有匹配的审核发现'}</h3>
    <button class="secondary" data-action="clear-filters">查看全部</button>
  </div>`;
  $('#confirmation-count').textContent = `已判定 ${decisions.size} / ${data.findings.length}`;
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
      const active = (caseEvidence?.layout ?? finding?.evidence[activeEvidence]?.layout) === layout.id;
      const quotes = finding?.evidence.filter(evidence => evidence.layout === layout.id && evidence.exact)
        .map(evidence => evidence.quote) ?? [];
      if (caseEvidence?.layout === layout.id) quotes.push(caseEvidence.quote);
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
  openFinding(id);
}

function openFinding(id) {
  clearCaseEvidence();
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
  clearCaseEvidence();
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

function clearCaseEvidence() {
  if (!caseEvidence) return;
  caseEvidence = null;
  $('#case-evidence-bar').hidden = true;
  history.replaceState(null, '', sampleUrl(data.id));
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

function formRecord(form) {
  return {
    outcome: form.elements.namedItem('outcome').value,
    note: form.elements.namedItem('note').value,
  };
}

function persistDecision(id, record) {
  decisions.set(id, record);
  const pending = sessionDecisions.get(data.id) ?? new Map();
  pending.set(id, record);
  try {
    const store = readStorage(storageKey);
    const latest = readDecisions(store[data.id], data.findings);
    for (const [findingId, value] of pending) latest.set(findingId, value);
    store[data.id] = Object.fromEntries(latest);
    localStorage.setItem(storageKey, JSON.stringify(store));
    decisions = latest;
    sessionDecisions.delete(data.id);
    return true;
  } catch {
    sessionDecisions.set(data.id, pending);
    return false;
  }
}

function saveReview(form) {
  const id = form.dataset.reviewId;
  const record = formRecord(form);
  record.note = record.note.trim();
  const message = reviewError(record);
  if (message) {
    const error = form.querySelector('.review-error');
    error.hidden = false;
    error.textContent = message;
    const field = Object.hasOwn(reviewOutcomes, record.outcome) ? 'note' : 'outcome';
    form.elements.namedItem(field).setAttribute('aria-invalid', 'true');
    form.elements.namedItem(field).focus();
    return;
  }
  const before = filteredFindings();
  const persisted = persistDecision(id, record);
  drafts.delete(id);
  // Keep the user's current scope, including an original-text reverse lookup.
  const visible = new Set(filteredFindings().map(finding => finding.id));
  const scope = before.filter(finding => finding.id === id || visible.has(finding.id));
  const next = nextUndecided(scope, id, decisions);
  if (next) openFinding(next.id);
  else {
    refreshFindings({ resetScroll: false });
    if (selected) focusSelected();
    else $('#outcome-filter').focus({ preventScroll: true });
  }
  if (!persisted) toast('浏览器存储不可用，结论暂存在当前页面，请导出留存。');
  else toast(next ? '已保存，已打开下一条' : '已保存。当前列表没有待判定项。');
}

function exportSummary() {
  const summary = buildReviewSummary(data, decisions, previouslyViewed);
  const url = URL.createObjectURL(new Blob([summary], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `知诺-${data.name}-审阅摘要.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('已生成审阅摘要');
}

app.addEventListener('click', event => {
  const target = event.target.closest('button, a[data-open], a[data-evaluation]');
  if (!target) return;
  const action = target.dataset;
  if (action.open || action.evaluation) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (action.evaluation) return showEvaluation(action.evaluation);
    return loadSample(action.open, false, true, action.caseLayout);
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
      outcomeFilter = 'all';
      $('#risk-search').value = '';
      $('#outcome-filter').value = 'all';
      refreshFindings();
      return $('#risk-search').focus();
    case 'browse':
      page = 1;
      showPane('document');
      return renderDocument({ resetScroll: true });
  }
});

app.addEventListener('input', event => {
  const form = event.target.closest('.review-form');
  if (!form) return;
  const record = formRecord(form);
  const id = form.dataset.reviewId;
  const saved = decisions.get(id);
  if (record.outcome === (saved?.outcome ?? '') && record.note === (saved?.note ?? '')) drafts.delete(id);
  else drafts.set(id, record);
  form.elements.namedItem('note').required = needsReviewNote(record.outcome);
  form.querySelectorAll('[aria-invalid]').forEach(field => field.removeAttribute('aria-invalid'));
  form.querySelector('.review-error').hidden = true;
  form.querySelector('.review-state').textContent = reviewState(id);
});

app.addEventListener('submit', event => {
  if (!event.target.matches('.review-form')) return;
  event.preventDefault();
  saveReview(event.target);
});

function renderFromUrl() {
  const params = new URLSearchParams(location.search);
  if (params.get('view') === 'evaluation') {
    const match = [...caseAnchors].find(([, id]) => location.hash === '#' + id);
    showEvaluation(match?.[0] ?? 'overview', false);
    return;
  }
  const id = params.get('sample');
  home({ updateUrl: false });
  if (id && catalog.some(sample => sample.id === id)) loadSample(id, false, false, params.get('evidence'));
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
