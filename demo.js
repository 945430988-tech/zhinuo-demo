import {
  escapeHtml as h, counts, highlight, uploadMessage, visibleFindings, findingLabel,
  readReviewed, readDecisions, reviewOutcomes, needsReviewNote, maxNoteLength, reviewError,
  nextUndecided, buildReviewSummary,
  evaluationMetrics, resolveCaseEvidence,
  translate, isIllustrative, resolveFieldEvidence, readFieldEdits, checkEditedFields, fieldReviewSnapshot,
} from './demo-model.js?v=17';
const $=s=>document.querySelector(s),app=$('#app');
const isEnglish = new URLSearchParams(location.search).get('lang') === 'en';
let english;

function t(message, values = {}) {
  return translate(english?.messages, message, values);
}

function localizedCopy(value) {
  if (!english) return value;
  if (typeof value === 'string') return t(value);
  if (Array.isArray(value)) return value.map(localizedCopy);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, localizedCopy(item)]));
  }
  return value;
}

function localizedSample(sample) {
  if (!english) return sample;
  return {
    ...sample,
    name: t(sample.name),
    version: t(sample.version),
    findings: sample.findings.map(finding => ({
      ...finding,
      ...english.findings[sample.id]?.[finding.id],
      category: t(finding.category),
      ...(finding.absence ? { absence: { ...finding.absence, basis: t(finding.absence.basis) } } : {}),
    })),
  };
}

function sourceLanguage() {
  return data.sourceLanguage === 'en' ? 'en' : 'zh-CN';
}

function languageUrl() {
  const url = new URL(location.href);
  if (isEnglish) url.searchParams.delete('lang');
  else url.searchParams.set('lang', 'en');
  return url.pathname + url.search + url.hash;
}
const icons={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',file:'M14 2H5v20h14V7z M14 2v6h5 M8 12h8 M8 16h6',arrow:'M5 12h14 M14 7l5 5-5 5',upload:'M12 16V3 M7 8l5-5 5 5 M4 15v5h16v-5',check:'M5 12l4 4L19 6',search:'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',shield:'M12 2l8 4v6c0 6-8 10-8 10S4 18 4 12V6z M8 12l3 3 5-6',clock:'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',info:'M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',download:'M12 3v13 M7 11l5 5 5-5 M4 17v4h16v-4',chevron:'M9 5l7 7-7 7'};
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.file}"/></svg>`;
const legacyStorageKey = 'zhinuo-demo.reviewed.v1';
const storageKey = 'zhinuo-demo.decisions.v1';
const fieldStorageKey = 'zhinuo-demo.field-edits.v1';
const fieldReviewStorageKey = 'zhinuo-demo.field-confirmations.v1';
const caseAnchors = new Map([
  ['case', 'bs007-case'], ['missed', 'bs005-case'], ['dedup', 'bs010-case'], ['payment', 'bs005-payment-case'],
]);
const mobileScreen = matchMedia('(max-width: 720px)');
const stages = [
  ['读取脱敏合同', '载入保存的原文与页码'],
  ['载入提取字段', '读取合同主体、金额等已保存字段'],
  ['关联字段原文', '准备字段的页码和原文定位'],
  ['等待人工确认', '专员核对原文后进入风险审阅'],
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
let reviewStep = 'fields';
let activeField = null;
let fieldEdits = new Map();
let fieldConfirmation = null;
let historicalReview = false;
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
  evaluationRequest ??= fetch('./demo-data/evaluation.json?v=10').then(response => {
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
      <button class="brand" data-action="home" aria-label="${t("知诺首页")}">
        <span class="brand-mark">知</span><span class="brand-name">${t("知诺")}<small>${t("合同审核")}</small></span>
      </button>
      <nav aria-label="${t("主导航")}">
        <button class="nav-item active" data-action="home" aria-label="${t("合同审核")}" title="${t("合同审核")}">${icon('grid')}<span>${t("合同审核")}</span></button>
        <button class="nav-item" data-action="samples" aria-label="${t("演示样本")}" title="${t("演示样本")}">${icon('file')}<span>${t("演示样本")}</span></button>
      </nav>
      <button class="nav-item rail-help" data-action="about" aria-label="${t("查看演示说明")}" title="${t("演示说明")}">${icon('info')}<span>${t("演示说明")}</span></button>
    </aside>
    <div class="workspace">
      <header class="topbar">
        <div class="breadcrumb">${t("知诺")} <span>/</span> ${view === 'results' ? t("合同审阅") : view === 'evaluation' ? t("评测与改进") : t("合同工作台")}</div>
        <div class="topbar-actions">
          <button class="mode-badge" data-action="about">${t("脱敏演示")} ${icon('info')}</button>
          <a class="language-switch" href="${h(languageUrl())}" lang="${isEnglish ? 'zh-CN' : 'en'}" hreflang="${isEnglish ? 'zh-CN' : 'en'}">${isEnglish ? '中文' : 'English'}</a>
        </div>
      </header>
      <main id="main" tabindex="-1">${content}</main>
    </div>
    <dialog id="about-dialog">
      <div class="dialog-head"><h2>${t("关于此演示")}</h2><button class="icon-button" data-action="close-dialog" aria-label="${t("关闭")}">×</button></div>
      <p>${t("两份中文脱敏合同使用已保存的审核结果。英文样本是虚构合同，带预置发现，用于展示原文定位和人工审阅。评测数据来自中文样本。")}</p>
      <p>${t("处理结论和备注按样本保存在当前浏览器，导出摘要时一并记录。")}</p>
      ${data ? `<p class="version-note">${t('结果来源')} · ${h(data.version)}</p>` : ''}
      <button class="primary" data-action="close-dialog">${t("我知道了")}</button>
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
  const example = isIllustrative(sample);
  return `<article class="sample-card">
    <div class="sample-icon">${icon('file')}</div>
    <div class="sample-info">
      <h3>${h(t(sample.name))}</h3><p>${h(t(sample.subtitle))}</p>
      <p class="sample-facts">${t('{pages} 页 · {major} 项重大 · {general} 项一般', { pages: sample.pages, ...sample.counts })}</p>
      ${example ? `<p class="sample-provenance">${t('英文样本 · 预置发现')}</p>` : ''}
    </div>
    <div class="sample-actions">
      <a class="primary small" href="${h(sampleUrl(sample.id))}" data-open="${h(sample.id)}">${t('打开审阅')} ${icon('arrow')}</a>
      ${example ? '' : `<button class="text-button" data-start="${h(sample.id)}">${t("播放审核流程")}</button>`}
    </div>
  </article>`;
}

function home({ updateUrl = true, focus = false } = {}) {
  clearInterval(timer);
  loadId++;
  if (updateUrl) setRoute(sampleUrl(null));
  view = 'home';
  data = null;
  document.title = t("知诺 · 合同审核工作台");
  const savedSamples = catalog.filter(sample => !isIllustrative(sample));
  const visibleSamples = isEnglish ? [...catalog.filter(isIllustrative), ...savedSamples] : savedSamples;
  shell(`<div class="home-content">
    <section class="welcome home-welcome">
      <div><h1>${t("智能合同审核工作台")}</h1>
        <p class="subtitle">${t("选择一份脱敏合同，查看买方风险、原文证据和处理建议。")}</p></div>
      <a class="secondary evaluation-entry" href="${h(evaluationUrl())}" data-evaluation="overview">${t("评测与改进")} ${icon('arrow')}</a>
    </section>
    <section id="samples" class="sample-panel" aria-labelledby="sample-heading">
      <div class="section-heading"><h2 id="sample-heading">${t("演示合同")}</h2><span class="perspective-choice">${t("买方视角（甲方）")}</span></div>
      <div class="sample-list">${visibleSamples.map(sampleCard).join('')}</div>
      <p id="sample-status" class="sample-load-status" role="status"></p>
    </section>
    <details class="local-preview">
      <summary>${t("体验文件选择入口")}</summary>
      <p>${t("新合同仅可在本地选择。请使用上方样本体验完整审核流程。")}</p>
      <label class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="${t("选择本地合同文件")}">
        <input type="file" id="file-input" accept=".pdf,.doc,.docx" hidden>
        <span class="upload-icon">${icon('upload')}</span>
        <strong>${t("拖拽文件至此，或")}<span class="upload-link">${t("选择文件")}</span></strong>
        <span>${t("PDF、Word · 最大 20 MB")}</span>
      </label>
      <div id="upload-status" class="upload-status" aria-live="polite"></div>
    </details>
  </div>`);
  bindUpload();
  if (focus) $('#main').focus();
}

const percent = value => `${(100 * value).toFixed(2)}%`;

function metricComparison(samples) {
  const phases = [['first', t("首次盲测")], ['replay', t("离线回放")]];
  return `<div class="evaluation-metrics">${phases.map(([phase, title]) => {
    const { tp, fp, fn, precision, recall, f1 } = evaluationMetrics(samples, phase);
    return `<div class="metric-card ${phase}">
      <h4>${title}</h4>
      <dl>
        <div><dt>${t("精确率")}</dt><dd>${percent(precision)}</dd></div>
        <div><dt>${t("召回率")}</dt><dd>${percent(recall)}</dd></div>
        <div><dt>F1</dt><dd>${percent(f1)}</dd></div>
      </dl>
      <p>${t('命中 {tp} · 误报 {fp} · 漏报 {fn}', { tp, fp, fn })}</p>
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
    ['stage', t("错在哪一步")],
    ['verification', t("怎么确认根因")],
    ['fix', t("后来怎么修")],
    ['remaining', t("验证与人工裁定")],
  ];
  return `<section class="evaluation-section" aria-labelledby="badcase-overview">
    <h2 id="badcase-overview">${t("Badcase 归因总览")}</h2>
    <p class="evaluation-context">${t("先回原页核对，再沿着解析、字段、审查输入和输出查找问题。展开任一类查看证据、修复和验证状态。")}</p>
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
    <nav class="evaluation-case-links" aria-label="${t("评测案例")}">
      ${caseLink(t("查看 BS007 误报案例"))}
      ${caseLink(t("查看 BS005 漏报案例"), 'missed')}
      ${caseLink(t("查看 BS010 重复计数案例"), 'dedup')}
      ${caseLink(t("查看 BS005 字段抽取案例"), 'payment')}
    </nav>
  </section>`;
}

function missedCaseContent({ title, summary, references, steps, evaluation }) {
  return `<section class="evaluation-section" aria-labelledby="bs005-case">
    <p class="evaluation-context">${t("漏报案例 · BS005 · 买方视角")}</p>
    <h2 id="bs005-case" tabindex="-1">${h(title)}</h2>
    <p class="evaluation-note">${h(summary)}</p>
    <h3>${t("引用关系（脱敏摘要）")}</h3>
    <div class="case-comparison">
      ${references.map(item => `<div class="case-result">
        <strong>${h(item.title)}</strong><span>${h(item.summary)}</span>
      </div>`).join('')}
    </div>
    <ol class="missed-steps">
      ${steps.map(step => `<li><h3>${h(step.title)}</h3><p>${h(step.detail)}</p></li>`).join('')}
    </ol>
    <div class="case-result missed-evaluation">
      <strong>${t("历史重跑 · 引用证据已补齐，独立风险仍未命中")}</strong>
      <span>${h(evaluation)}</span>
    </div>
  </section>`;
}

function caseRuleList(rules) {
  return `<ul class="case-rule-list" aria-label="${t("规则来源")}">
    ${rules.map(rule => `<li><code>${h(rule)}</code></li>`).join('')}
  </ul>`;
}

function dedupCaseContent({ title, summary, sources, match, merge, merged, validation }) {
  return `<section class="evaluation-section" aria-labelledby="bs010-case">
    <p class="evaluation-context">${t("重复计数案例 · BS010 · 买方视角")}</p>
    <h2 id="bs010-case" tabindex="-1">${h(title)}</h2>
    <p class="evaluation-note">${h(summary)}</p>
    <h3>${t("合并前的两路发现（脱敏摘要）")}</h3>
    <div class="case-comparison">
      ${sources.map(item => `<div class="case-result">
        <strong>${h(item.label)}</strong><span>${h(item.evidence)}</span>${caseRuleList(item.rules)}
      </div>`).join('')}
    </div>
    <div class="case-analysis">
      <div><h3>${t("怎么确认重复")}</h3><p>${h(match)}</p></div>
      <div><h3>${t("怎么合并并保留来源")}</h3><p>${h(merge)}</p></div>
    </div>
    <h3>${t("合并后保留的两项风险")}</h3>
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
    <p class="evaluation-context">${t("字段抽取案例 · BS005 · 买方视角")}</p>
    <h2 id="bs005-payment-case" tabindex="-1">${h(title)}</h2>
    <div class="case-result">
      <strong>${t("方案选择依据（脱敏摘要）")}</strong><span>${h(evidence)}</span>
    </div>
    <div class="case-analysis">
      <div><h3>${t("旧版为什么混进去了")}</h3><p>${h(cause)}</p></div>
      <div><h3>${t("怎么根据原文判断生效方案")}</h3><p>${h(resolution)}</p></div>
    </div>
    <h3>${t("真实重跑保留的付款节点")}</h3>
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
      <button class="text-button" data-action="home">${t("← 返回合同工作台")}</button>
      <h1>${t("评测与改进")}</h1>
    </div>
    ${attributionOverview(attribution)}
    <section class="evaluation-section" aria-labelledby="bs007-case">
      <p class="evaluation-context">${t('误报案例 · BS007 · 线路设备采购协议 · 买方视角')} · <code>${h(caseStudy.rule)}</code></p>
      <h2 id="bs007-case" tabindex="-1">${h(caseStudy.title)}</h2>
      <div class="case-comparison">
        <div class="case-result first"><span>${t("修复前 · 首次盲测")}</span><strong>${t('重大风险')} · ${h(caseStudy.firstOutput)}</strong></div>
        <div class="case-result replay"><span>${t("修复后 · 离线回放")}</span><strong>${h(caseStudy.replayOutput)}</strong></div>
      </div>
      <h3>${t(isEnglish ? '证据摘要' : '原文证据')}</h3>
      <div class="case-sources">
        ${caseStudy.evidence.map(item => `<a class="case-source" href="${h(sampleUrl(caseStudy.sampleId, item.layout))}"
          data-open="${h(caseStudy.sampleId)}" data-case-layout="${h(item.layout)}">
          <span class="case-source-label">${h(item.label)} <span>${t("定位原文")} ${icon('arrow')}</span></span>
          <q>${h(item.quote)}</q>
        </a>`).join('')}
      </div>
      <div class="case-analysis">
        <div><h3>${t("误报原因")}</h3><p>${h(caseStudy.cause)}</p></div>
        <div><h3>${t("通用修复")}</h3><p>${h(caseStudy.fix)}</p></div>
      </div>
      <h3>${t("BS007 回归结果")}</h3>
      <p class="evaluation-note">${t('{scored} 条参考风险纳入计分，{deferred} 条暂缓。修复后的回放复用了首次模型响应，保留 {tp} 条正确命中，仍有 {fn} 条漏报。', {
        scored: sample.first.tp + sample.first.fn, deferred: sample.deferred, ...sample.replay,
      })}</p>
      ${metricComparison([sample])}
      <p class="evaluation-note">${t("首次盲测版本")} <code>${h(caseStudy.firstVersion)}</code>${t("，离线回放使用后续修复逻辑与同一份冻结参考标注。")}</p>
    </section>
    ${missedCaseContent(missedCase)}
    ${dedupCaseContent(dedupCase)}
    ${paymentCaseContent(paymentCase)}
    <section class="evaluation-section" aria-labelledby="benchmark-title">
      <h2 id="benchmark-title">${t("脱敏评测集摘要")}</h2>
      <p class="evaluation-context">${t('{count} 份买卖合同 · 买方视角 · {scored} 条参考风险纳入计分 · {deferred} 条暂缓计分', {
        count: samples.length, scored, deferred,
      })}</p>
      ${metricComparison(samples)}
      <details class="evaluation-breakdown">
        <summary>${t("查看各样本成绩")}</summary>
        <div class="table-wrap"><table>
          <thead><tr><th>${t("脱敏样本")}</th><th>${t("纳入 / 暂缓")}</th><th>${t("首次盲测 F1")}</th><th>${t("离线回放 F1")}</th></tr></thead>
          <tbody>${benchmarkRows(samples)}</tbody>
        </table></div>
      </details>
      <p class="evaluation-note">${t("首次盲测保留每份合同在当时版本下的首次结果。离线回放复用这些首次响应验证修复。两组分别合计命中、误报和漏报后计算指标。")}</p>
      <p class="evaluation-note">${t("参考标注在首次运行前由用户确认冻结，属于候选参考。暂缓项排除在分母外，转人工复核的结果不算命中。此处展示历史成绩，最新版的泛化表现需要以新的盲测衡量。")}</p>
    </section>
  </div>`;
}

async function showEvaluation(section, updateUrl = true) {
  clearInterval(timer);
  const token = ++loadId;
  if (updateUrl) setRoute(evaluationUrl(section));
  view = 'evaluation';
  data = null;
  document.title = t("评测与改进 · 知诺");
  shell(`<div class="evaluation-content"><p role="status">${t("正在载入评测摘要…")}</p></div>`);
  try {
    const report = await loadEvaluation();
    if (token !== loadId) return;
    shell(evaluationContent(localizedCopy(report)));
    if (caseAnchors.has(section)) document.getElementById(caseAnchors.get(section)).focus();
    else {
      window.scrollTo(0, 0);
      $('#main').focus({ preventScroll: true });
    }
  } catch {
    if (token !== loadId) return;
    shell(`<div class="evaluation-content"><h1>${t("评测摘要暂时无法载入")}</h1>
      <a class="secondary" href="${h(evaluationUrl(section))}" data-evaluation="${section}">${t("重新载入")}</a>
      <button class="text-button" data-action="home">${t("返回合同工作台")}</button></div>`);
  }
}

function bindUpload() {
  const zone = $('#dropzone');
  const input = $('#file-input');
  const status = $('#upload-status');
  const handleFile = file => {
    if (!file) return;
    status.innerHTML = `<strong>${h(file.name)}</strong><p>${h(t(uploadMessage(file)))}</p>
      <button class="text-button" data-action="clear-file">${t("清除选择")}</button>`;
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
  if (status) status.textContent = t("正在载入演示合同…");
  let loaded;
  let evidence;
  try {
    const [response, report] = await Promise.all([
      fetch(`./demo-data/${id}.json?v=11`),
      layoutId ? loadEvaluation().catch(() => null) : null,
    ]);
    if (!response.ok) throw new Error('样本无法读取');
    loaded = await response.json();
    evidence = report ? resolveCaseEvidence(report.caseStudy, loaded, layoutId) : null;
  } catch {
    if (token === loadId) {
      if (status) status.textContent = t("载入失败。请检查网络，再点击样本重试。");
      else toast(t("演示合同暂时无法载入"));
    }
    return;
  }
  if (token !== loadId) return;
  if (updateUrl) setRoute(sampleUrl(id, evidence?.layout));

  data = localizedSample(loaded);
  caseEvidence = evidence;
  historicalReview = Boolean(caseEvidence);
  reviewStep = caseEvidence || !data.fields?.length ? 'risks' : 'fields';
  activeField = null;
  fieldEdits = readFieldEdits(readStorage(fieldStorageKey)[id], data.fields ?? []);
  const confirmation = readStorage(fieldReviewStorageKey)[id];
  fieldConfirmation = typeof confirmation === 'string' ? confirmation : null;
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
  page = caseEvidence?.page ?? (reviewStep === 'risks' ? first?.evidence[0]?.page : null) ?? 1;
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
  if (layoutId && !caseEvidence) toast(t("案例证据暂时无法定位，已打开合同。"));
}

function renderProgress() {
  document.title = t("审核流程演示 · 知诺");
  shell(`<section class="progress-page panel">
    <span class="progress-emblem">${icon('shield')}</span>
    <h1>${t("审核流程演示")}</h1>
    <p class="subtitle">${h(data.name)} · ${t('{pages} 页 · 买方视角', data)}</p>
    <div class="progress-track">
      <progress max="${stages.length}" value="1" aria-label="${t("演示流程进度")}"></progress>
      <span id="stage-count" role="status"></span>
    </div>
    <ol class="stages"></ol>
    <p class="progress-disclaimer">${t("此处演示字段准备流程。")}</p>
    <button class="secondary" data-action="skip">${t("直接核对字段")} ${icon('arrow')}</button>
  </section>`);
  updateProgress();
}

function updateProgress() {
  $('progress').value = progress + 1;
  $('#stage-count').textContent = t('步骤 {n} / {total}', { n: progress + 1, total: stages.length });
  $('.stages').innerHTML = stages.map(([title, description], index) => {
    const done = index < progress;
    const current = index === progress;
    return `<li class="${done ? 'done' : current ? 'current' : ''}"${current ? ' aria-current="step"' : ''}>
      <span class="stage-icon">${done ? icon('check') : index + 1}</span>
      <div><strong>${t(title)}</strong><p>${t(description)}</p></div>
      <small>${done ? t("已展示") : current ? t("展示中") : t("待展示")}</small>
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
  document.title = data.name + ' · ' + t('知诺');
  const stats = counts(data.findings);
  const example = isIllustrative(data);
  const hasFields = Boolean(data.fields?.length);
  const filters = [['all', t("全部"), stats.all], ...categories.map(([key, , short]) => [key, short, stats[key]])];
  shell(`<div class="result-heading">
    <div class="contract-heading">
      <button class="icon-button back-link" data-action="home" aria-label="${t("返回样本列表")}" title="${t("返回样本列表")}">←</button>
      <div><h1>${h(data.name)}</h1><p>${t(example ? '{pages} 页 · 买方视角 · 英文样本' : '{pages} 页 · 买方视角 · 脱敏样本', data)}</p></div>
    </div>
    <div class="result-actions">
      ${data.id === 'bs007' ? caseLink(t("查看修复前后")) : ''}
      <button class="secondary" data-action="export" aria-label="${t("导出演示摘要")}" title="${t("导出演示摘要")}">${icon('download')}<span>${t("导出摘要")}</span></button>
    </div>
  </div>
  ${example ? `<div class="example-disclosure">${t('虚构英文合同 · 预置审阅发现。评测成绩来自中文样本。')}</div>` : ''}
  ${hasFields ? `<nav class="review-steps" aria-label="${t('审阅步骤')}">
    <button data-step="fields" aria-controls="fields-pane">${t('核对合同信息')}</button>
    <button data-step="risks" aria-controls="findings-pane">${t('审阅风险')}</button>
  </nav>` : ''}
  <div class="mobile-switch" role="group" aria-label="${t("审阅面板")}">
    <button data-pane="findings" aria-controls="findings-pane">${t("审核发现")}</button>
    <button data-pane="document" aria-controls="document-pane">${t("合同原文")}</button>
  </div>
  <section class="review-workspace">
    <section class="document-pane" id="document-pane" aria-label="${t("合同原文")}">
      <div class="document-toolbar">
        <h2>${t("合同原文")}</h2><span class="document-type">${t(sourceLanguage() === 'en' ? "英文原文" : "脱敏文本")}</span>
        <div class="page-controls">
          <button class="icon-button" data-action="prev" aria-label="${t("上一页")}">‹</button>
          <label><select id="page-select" aria-label="${t("选择合同页码")}">${Array.from({ length: data.pages }, (_, index) => `<option>${index + 1}</option>`).join('')}</select> / ${data.pages}</label>
          <button class="icon-button" data-action="next" aria-label="${t("下一页")}">›</button>
        </div>
      </div>
      <div id="case-evidence-bar" class="case-evidence-bar"${caseEvidence ? '' : ' hidden'}>
        <span>${t('案例证据')} · ${h(t(caseEvidence?.label ?? ''))}</span>${caseLink(t("返回修复案例"))}
      </div>
      <div class="document-scroll" id="document-scroll"></div>
      <div class="document-footer">${icon('link')} ${t('点击段落旁数字查看关联发现')}</div>
    </section>
    ${hasFields ? renderFieldPanel() : ''}
    <section class="findings-pane" id="findings-pane" aria-label="${t("审核发现")}">
      <div class="pane-heading"><h2 id="findings-heading" tabindex="-1">${t("审核发现")} <span class="count-bubble">${stats.all}</span></h2><span id="confirmation-count" role="status"></span></div>
      <div class="summary-strip">${categories.map(([key, title]) => `
        <button class="summary-cell ${key}" data-filter="${key}"><strong>${stats[key]}</strong><span><i class="severity-dot"></i>${t(title)}</span></button>`).join('')}</div>
      <div id="findings-controls">
        <div class="filter-tabs" role="group" aria-label="${t("筛选审核发现")}">${filters.map(([key, title, count]) => `<button data-filter="${key}">${t(title)}<span>${count}</span></button>`).join('')}</div>
        <label class="search-box">${icon('search')}<input id="risk-search" type="search" placeholder="${t("搜索风险、规则编号或备注")}" aria-label="${t("搜索审核发现")}"></label>
        <div class="filter-status">
          <label>${t('人工结论')}
            <select id="outcome-filter" aria-label="${t("按处理结论筛选")}">
              <option value="all">${t("全部结论")}</option><option value="undecided">${t("待判定")}</option>
              ${Object.entries(reviewOutcomes).map(([value, { label }]) => `<option value="${value}">${t(label)}</option>`).join('')}
            </select>
          </label>
          <span id="visible-count" role="status"></span>
        </div>
      </div>
      <div id="related-note" class="related-note" hidden>
        <span id="related-description"></span><button class="text-button" data-action="exit-related">${t("返回原列表")}</button>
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
  updateReviewStep();
  showPane(mobilePane, false);
  renderFindings();
  renderDocument({ focusLayout: currentSource()?.layout });
  $('#main').focus({ preventScroll: true });
}

function initialFieldValue(field) {
  return (isEnglish ? field.valueEn ?? field.value : field.value) ?? '';
}

function renderFieldPanel() {
  const description = isIllustrative(data) ? '预置字段来自虚构英文样本。' : '字段根据保存结果及脱敏原文整理。';
  return `<section class="findings-pane fields-pane" id="fields-pane" aria-labelledby="fields-heading">
    <div class="pane-heading">
      <h2 id="fields-heading" tabindex="-1">${t('合同信息')}</h2>
      <span id="field-edit-status" role="status"></span>
    </div>
    <p class="field-intro">${t(description)} ${t('逐项对照合同原文，有误就修改，核对完成后统一确认。')}</p>
    <dl class="field-list">${data.fields.map(field => {
      const evidence = resolveFieldEvidence(data, field.id);
      const label = t(field.label);
      const inputId = 'field-value-' + field.id;
      const value = fieldEdits.get(field.id) ?? initialFieldValue(field);
      return `<div class="extracted-field">
        <dt><label for="${h(inputId)}">${h(label)}</label></dt>
        <dd><textarea id="${h(inputId)}" class="field-value" data-field-value="${h(field.id)}"
          rows="${value.length > 32 ? 2 : 1}" placeholder="${h(t('输入合同信息'))}"
          ${field.note ? `aria-describedby="${h(inputId)}-note"` : ''}>
${h(value)}</textarea>
          ${field.note ? `<span class="field-note" id="${h(inputId)}-note">${h(t(field.note))}</span>` : ''}</dd>
        <dd class="field-actions">
          ${evidence ? `<button class="text-button field-source" data-field-source="${h(field.id)}" aria-pressed="false"
            aria-label="${h(t('定位 {label} 原文 · 第 {page} 页', { label, page: evidence.page }))}">${icon('link')} ${t('第 {page} 页', evidence)}</button>` : ''}
          <button class="text-button field-restore" data-field-restore="${h(field.id)}"
            aria-label="${h(t('恢复 {label} 的初始值', { label }))}"${fieldEdits.has(field.id) ? '' : ' hidden'}>${t('恢复初始值')}</button>
        </dd>
      </div>`;
    }).join('')}</dl>
    <div class="fields-footer">
      <p id="field-confirmation-status" role="status"></p>
      <button class="primary" data-action="confirm-fields">${t('确认字段并查看风险')} ${icon('arrow')}</button>
    </div>
  </section>`;
}

function saveFieldValue(input) {
  const id = input.dataset.fieldValue;
  const field = data.fields.find(item => item.id === id);
  const store = readStorage(fieldStorageKey);
  const latest = readFieldEdits(store[data.id], data.fields);
  if (input.value === initialFieldValue(field)) latest.delete(id);
  else latest.set(id, input.value);
  fieldEdits = latest;
  input.closest('.extracted-field').querySelector('[data-field-restore]').hidden = !latest.has(id);
  updateReviewStep();
  const status = $('#field-edit-status');
  try {
    store[data.id] = Object.fromEntries(latest);
    localStorage.setItem(fieldStorageKey, JSON.stringify(store));
    status.textContent = t('已保存到浏览器');
  } catch {
    status.textContent = t('字段修改未能保存');
  }
}

function fieldsAreConfirmed() {
  return fieldConfirmation === fieldReviewSnapshot(data.fields ?? [], fieldEdits);
}

function canViewRisks() {
  return historicalReview || !data.fields?.length || fieldsAreConfirmed();
}

function confirmFields() {
  fieldConfirmation = fieldReviewSnapshot(data.fields, fieldEdits);
  try {
    const confirmations = readStorage(fieldReviewStorageKey);
    confirmations[data.id] = fieldConfirmation;
    localStorage.setItem(fieldReviewStorageKey, JSON.stringify(confirmations));
  } catch {
    toast(t('字段确认只在本次页面有效。'));
  }
  goToReviewStep('risks');
}

function currentSource() {
  if (caseEvidence) return caseEvidence;
  return reviewStep === 'fields' ? resolveFieldEvidence(data, activeField) : selectedFinding()?.evidence[activeEvidence];
}

function updateReviewStep() {
  const fieldsPane = $('#fields-pane');
  const showingFields = reviewStep === 'fields';
  if (fieldsPane) fieldsPane.hidden = !showingFields;
  $('#findings-pane').hidden = showingFields;
  const mobile = $('.mobile-switch [data-pane="findings"]');
  mobile.textContent = t(showingFields ? '合同信息' : '审核发现');
  mobile.setAttribute('aria-controls', showingFields ? 'fields-pane' : 'findings-pane');
  const status = $('#field-confirmation-status');
  if (status) status.textContent = t(fieldsAreConfirmed() ? '已人工确认' : '待人工核对');
  $('.document-footer').hidden = showingFields;
  const ready = canViewRisks();
  $('[data-action="export"]').hidden = !ready;
  document.querySelectorAll('.review-steps [data-step]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.step === reviewStep));
    button.disabled = button.dataset.step === 'risks' && !ready;
  });
}

function goToReviewStep(step) {
  if (step === 'risks' && !canViewRisks()) return;
  if (step === 'fields') historicalReview = false;
  clearCaseEvidence();
  reviewStep = step;
  updateReviewStep();
  showPane('findings', false);
  const evidence = currentSource();
  page = evidence?.page ?? 1;
  if (step === 'risks') renderFindings();
  renderDocument({ focusLayout: evidence?.layout, resetScroll: true });
  $(step === 'fields' ? '#fields-heading' : '#findings-heading').focus({ preventScroll: true });
}

function openFieldSource(id) {
  const evidence = resolveFieldEvidence(data, id);
  if (!evidence) return;
  activeField = id;
  reviewStep = 'fields';
  historicalReview = false;
  clearCaseEvidence();
  updateReviewStep();
  page = evidence.page;
  showPane('document');
  document.querySelectorAll('[data-field-source]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.fieldSource === id));
  });
  renderDocument({ focusLayout: evidence.layout });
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
  if (drafts.has(id)) return t("有未保存修改");
  if (sessionDecisions.get(data.id)?.has(id)) return t("本次访问暂存");
  return decisions.has(id) ? t("已保存") : '';
}

function reviewNoteHint(outcome) {
  return t(reviewOutcomes[outcome]?.noteHint ?? '请核验原文及审查依据后作出处理结论。');
}

function reviewForm(id) {
  const saved = decisions.get(id);
  const draft = drafts.get(id);
  const { outcome, note } = draft ?? saved ?? { outcome: '', note: '' };
  return `<form class="review-form" data-review-id="${h(id)}" novalidate>
    <div class="review-field"><label for="review-outcome">${t("处理结论")}</label>
      <select id="review-outcome" name="outcome" required>
        <option value="">${t("选择结论")}</option>
        ${Object.entries(reviewOutcomes).map(([value, { label }]) => `<option value="${value}"${value === outcome ? ' selected' : ''}>${t(label)}</option>`).join('')}
      </select>
    </div>
    <div class="review-field"><label for="review-note">${t("审阅备注")}</label>
      <textarea id="review-note" name="note" rows="3" maxlength="${maxNoteLength}" placeholder="${t("记录原因、修改要求或待补材料")}"
        aria-describedby="review-note-hint"${needsReviewNote(outcome) ? ' required' : ''}>
${h(note)}</textarea>
    </div>
    <p id="review-note-hint" class="review-hint" aria-live="polite">${reviewNoteHint(outcome)}</p>
    <p class="review-error" role="alert" hidden></p>
    <div class="review-actions">
      <span class="review-state">${reviewState(id)}</span>
      <button class="primary" type="submit">${t("保存并下一条")} ${icon('arrow')}</button>
    </div>
  </form>`;
}

function evidenceCaption(pageNumber, active) {
  return t('第 {page} 页 · {label}', { page: pageNumber, label: t(active ? '当前证据' : '定位原文') });
}

function findingDetail(finding) {
  const quotes = finding.evidence.map((evidence, index) => `<button class="evidence-quote"
      data-evidence="${index}" aria-pressed="${index === activeEvidence}">
    <span>${icon('link')}<b class="evidence-caption">${evidenceCaption(evidence.page, index === activeEvidence)}</b></span>
    <q${evidence.quote ? ` lang="${sourceLanguage()}"` : ''}>${h(evidence.quote || t("参见关联原文块"))}</q>
  </button>`).join('');
  const absence = finding.absence;
  const proof = absence
    ? `<strong>${t("历史缺失依据")}</strong><p>${h(absence.basis)}</p>
      <small>${t('覆盖状态')}: ${h(absence.coverage === 'FULL_TEXT_NO_CANDIDATE' ? t("已检索完成解析的材料，未找到候选依据") : absence.coverage)}<br>${t('历史检索了 {count} 个原文块。范围取决于当时提交的合同及附件。', { count: absence.searched })}</small>`
    : `<strong>${t("暂无可定位的直接引文")}</strong><p>${t("可浏览样本全文，结合合同内容判断。")}</p>`;
  return `<div class="finding-detail">
    <p>${h(finding.analysis)}</p>
    ${quotes ? `<div class="detail-label">${t("原文证据")} <span>${t('{count} 处', { count: finding.evidence.length })}</span></div>${quotes}` :
      `<div class="missing-proof">${proof}<button class="text-button" data-action="browse">${t("浏览合同全文")}</button></div>`}
    ${finding.suggestion ? `<div class="suggestion"><strong>${t("处理建议")}</strong><p>${h(finding.suggestion)}</p></div>` : ''}
    ${isIllustrative(data) && !finding.rules.length ? '' : `<details class="rule-disclosure"><summary>${t("审查规则")} <span>${t('{count} 项来源', { count: finding.rules.length })}</span></summary>
      <div class="rule-list">${finding.rules.map(rule => `<code>${h(rule)}</code>`).join('') || `<span>${t("历史审核说明")}</span>`}</div>
    </details>`}
    ${reviewForm(finding.id)}
  </div>`;
}

function renderLocalRecheck() {
  const checks = checkEditedFields(data, fieldEdits);
  if (!checks.length) return '';
  const verdicts = { match: '与原文摘录一致', difference: '与原文摘录有差异，待复核', review: '需结合原文重新审查' };
  return `<section class="field-recheck" aria-labelledby="field-recheck-heading">
    <h3 id="field-recheck-heading">${t('本轮字段复核')}</h3>
    <p>${t('已按修改值核对可直接比较的字段。语义风险需要重新审核合同。')}</p>
    <ul>${checks.map(({ field, value, evidence, status }) => `<li>
      <strong>${h(t(field.label))}</strong><span>${h(value || t('已清空'))}</span>
      <small>${t(verdicts[status])}</small>
      ${evidence ? `<button class="text-button" data-field-source="${h(field.id)}"
        aria-label="${h(t('定位 {label} 原文 · 第 {page} 页', { label: t(field.label), page: evidence.page }))}">${t('第 {page} 页', evidence)}</button>` : ''}
    </li>`).join('')}</ul>
    <p class="historical-risk-label">${t('下方为样本原有风险结果')}</p>
  </section>`;
}

function renderFindings(visible = filteredFindings()) {
  $('#finding-list').innerHTML = visible.length ? visible.map(finding => {
    const expanded = finding.id === selected;
    const decision = decisions.get(finding.id);
    const outcome = decision ? t(reviewOutcomes[decision.outcome].label) : previouslyViewed.has(finding.id) ? t("已查看 · 待判定") : '';
    return `<article class="finding-card ${tone(finding)} ${expanded ? 'selected' : ''}" id="finding-${h(finding.id)}">
      <button class="finding-title" data-select="${h(finding.id)}" aria-expanded="${expanded}">
        <div><div class="finding-tags"><span class="severity-label ${tone(finding)}">${h(t(findingLabel(finding)))}</span>
          <span>${h(finding.category)}</span>${outcome ? `<span class="outcome-tag">${h(outcome)}</span>` : ''}</div>
          <h3>${h(finding.title)}</h3></div>${icon('chevron')}
      </button>
      ${expanded ? findingDetail(finding) : ''}
    </article>`;
  }).join('') : `<div class="empty-state">
    <h3>${outcomeFilter === 'undecided' && decisions.size === data.findings.length ? t("全部发现已给出结论") : t("没有匹配的审核发现")}</h3>
    <button class="secondary" data-action="clear-filters">${t("查看全部")}</button>
  </div>`;
  $('#finding-list').insertAdjacentHTML('afterbegin', renderLocalRecheck());
  $('#confirmation-count').textContent = t('已判定 {n} / {total}', { n: decisions.size, total: data.findings.length });
  $('#visible-count').textContent = t('显示 {count} 项', { count: visible.length });
  $('#findings-controls').hidden = Boolean(relatedLayout);
  $('#related-note').hidden = !relatedLayout;
  if (relatedLayout) $('#related-description').textContent = t('当前段落关联 {count} 项', { count: visible.length });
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
  const source = currentSource();
  const finding = reviewStep === 'risks' ? selectedFinding() : null;
  const pane = $('#document-scroll');
  const scroll = pane.scrollTop;
  $('#page-select').value = page;
  $('[data-action="prev"]').disabled = page <= 1;
  $('[data-action="next"]').disabled = page >= data.pages;
  const rows = data.layouts.filter(layout => layout.page === page);
  pane.innerHTML = `<div class="paper"><header class="paper-header">
    <span>${t(isIllustrative(data) ? "合同原文 / 虚构样本" : "合同原文 / 脱敏副本")}</span><span>${String(page).padStart(2, '0')}</span></header>
    ${rows.map(layout => {
      const count = reviewStep === 'risks' ?
        data.findings.filter(item => item.evidence.some(evidence => evidence.layout === layout.id)).length : 0;
      const active = source?.layout === layout.id;
      const quotes = finding?.evidence.filter(evidence => evidence.layout === layout.id && evidence.exact)
        .map(evidence => evidence.quote) ?? [];
      if (active && (caseEvidence || reviewStep === 'fields')) quotes.push(source.quote);
      const content = layout.text.trim().startsWith('|') ? renderTable(layout.text, quotes) :
        `<p class="${layout.type === 'heading' || /^第.{1,5}条/.test(layout.text) ? 'clause-heading' : ''}">${highlight(layout.text, quotes)}</p>`;
      return `<div class="text-block ${active ? 'linked' : ''}" id="layout-${h(layout.id)}">
        ${count ? `<button class="block-indicator" data-layout="${h(layout.id)}" aria-label="${t('查看此段关联的 {count} 项审核发现', { count })}">${count}</button>` : ''}
        <div lang="${sourceLanguage()}">${content}</div>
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
    button.querySelector('.evidence-caption').textContent = evidenceCaption(quotes[buttonIndex].page, active);
  });
  renderDocument({ focusLayout: evidence.layout });
}

function openRelated(layout) {
  if (!canViewRisks()) return;
  clearCaseEvidence();
  reviewStep = 'risks';
  updateReviewStep();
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
    error.textContent = t(message);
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
  if (!persisted) toast(t("浏览器存储不可用，结论暂存在当前页面，请导出留存。"));
  else toast(next ? t("已保存，已打开下一条") : t("已保存。当前列表没有待判定项。"));
}

function exportSummary() {
  const summary = buildReviewSummary(data, decisions, previouslyViewed, t);
  const url = URL.createObjectURL(new Blob([summary], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${t('知诺')}-${data.name}-${t('审阅摘要')}.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(t("已生成审阅摘要"));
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
  if (action.step) return goToReviewStep(action.step);
  if (action.fieldSource) return openFieldSource(action.fieldSource);
  if (action.fieldRestore) {
    const input = document.getElementById('field-value-' + action.fieldRestore);
    input.value = initialFieldValue(data.fields.find(field => field.id === action.fieldRestore));
    saveFieldValue(input);
    return input.focus();
  }
  if (action.pane) {
    showPane(action.pane);
    if (action.pane === 'findings' && reviewStep === 'risks') revealFinding();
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
    case 'confirm-fields': return confirmFields();
    case 'export': return canViewRisks() ? exportSummary() : undefined;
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

app.addEventListener('change', event => {
  if (event.target.dataset.fieldValue) saveFieldValue(event.target);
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
  if (event.target.name === 'outcome') form.querySelector('#review-note-hint').textContent = reviewNoteHint(record.outcome);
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
  document.documentElement.lang = isEnglish ? 'en' : 'zh-CN';
  if (isEnglish) {
    const translation = await fetch('./demo-data/en.json?v=17');
    if (!translation.ok) throw new Error('English copy unavailable');
    english = await translation.json();
    $('.skip-link').textContent = t('跳至主要内容');
  }
  const response = await fetch('./demo-data/catalog.json?v=10');
  if (!response.ok) throw new Error('样本目录无法读取');
  catalog = await response.json();
  window.addEventListener('popstate', renderFromUrl);
  renderFromUrl();
} catch {
  if (isEnglish && !english) {
    app.innerHTML = `<main class="load-error"><h1>Could not load the English demo</h1>
      <a href="${h(languageUrl())}">打开中文版</a></main>`;
  } else {
  app.innerHTML = `<main class="load-error"><h1>${t("暂时无法载入演示样本")}</h1>
    <p>${t("请检查网络后重试。")}</p><button class="secondary" id="retry-load">${t("重新载入")}</button></main>`;
    $('#retry-load').onclick = () => location.reload();
  }
}
