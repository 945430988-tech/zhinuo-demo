export const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function counts(findings){return {all:findings.length,major:findings.filter(f=>f.level==='重大风险').length,
  general:findings.filter(f=>f.level==='一般风险').length,review:findings.filter(f=>f.kind==='review').length,advice:findings.filter(f=>f.kind==='advice').length};}
export function matches(f,filter,q=''){
  return (filter==='all'||filter==='major'&&f.level==='重大风险'||filter==='general'&&f.level==='一般风险'||filter===f.kind)
    &&[f.title,f.analysis,f.category,...f.rules].join(' ').toLowerCase().includes(q.trim().toLowerCase());
}
export function highlight(text,quotes){
  const ranges=[];
  for(const q of quotes.filter(Boolean)){let at=0;while((at=text.indexOf(q,at))!==-1){ranges.push([at,at+q.length]);at+=q.length;}}
  ranges.sort((a,b)=>a[0]-b[0]);const merged=[];
  for(const r of ranges){const last=merged.at(-1);if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);else merged.push([...r]);}
  let out='',end=0;for(const [a,b]of merged){out+=escapeHtml(text.slice(end,a))+'<mark>'+escapeHtml(text.slice(a,b))+'</mark>';end=b;}
  return out+escapeHtml(text.slice(end));
}
export function uploadMessage(file){
  if(!file)return '';
  if(!/\.(pdf|docx?)$/i.test(file.name))return '请选择 PDF、DOC 或 DOCX 文件。';
  if(file.size>20*1024*1024)return '文件超过 20 MB，请选择较小的文件。';
  return '文件已在本地选择，未上传或解析。演示版不审核新文件，请选择下方已有样本体验。';
}

export const reviewOutcomes = Object.freeze({
  accepted: {
    label: '接受现状',
    option: '接受现状 · 已核实，按当前版本继续',
    noteHint: '可以记录接受现状的原因。',
  },
  revise: {
    label: '要求修改',
    option: '要求修改 · 已核实，需要改合同',
    noteHint: '可以写明要改的条款和期望改法。',
  },
  evidence: {
    label: '待补证',
    option: '待补证 · 资料不足，暂缓判断',
    noteHint: '请写明还需补充哪项原文或附件。',
  },
  inapplicable: {
    label: '核实后排除',
    option: '核实后排除 · 误报或规则不适用',
    noteHint: '请写明排除依据，例如合同已约定，或该规则的触发条件不成立。',
  },
});

export const maxNoteLength = 1000;

export function needsReviewNote(outcome) {
  return outcome === 'evidence' || outcome === 'inapplicable';
}

export function reviewError({ outcome, note }) {
  if (!Object.hasOwn(reviewOutcomes, outcome)) return '请选择处理结论。';
  if (typeof note !== 'string' || note.length > maxNoteLength) return `备注最多 ${maxNoteLength} 字。`;
  if (needsReviewNote(outcome) && !note.trim()) return '请填写原因，便于后续核对。';
  return '';
}

export function readDecisions(values, findings) {
  const decisions = new Map();
  if (!values || typeof values !== 'object' || Array.isArray(values)) return decisions;
  for (const { id } of findings) {
    const record = values[id];
    if (Object.hasOwn(values, id) && record && !reviewError(record)) {
      decisions.set(id, { outcome: record.outcome, note: record.note });
    }
  }
  return decisions;
}

export function visibleFindings(findings, { filter, query, outcomeFilter, decisions, relatedLayout }) {
  if (relatedLayout) {
    return findings.filter(finding => finding.evidence.some(evidence => evidence.layout === relatedLayout));
  }
  const keyword = query.trim().toLowerCase();
  return findings.filter(finding => {
    const decision = decisions.get(finding.id);
    const outcome = decision?.outcome ?? 'undecided';
    return (outcomeFilter === 'all' || outcomeFilter === outcome)
      && matches(finding, filter)
      && (matches(finding, 'all', query) || decision?.note.toLowerCase().includes(keyword));
  });
}

export function nextUndecided(findings, id, decisions) {
  const position = findings.findIndex(finding => finding.id === id);
  const order = [...findings.slice(position + 1), ...findings.slice(0, position + 1)];
  return order.find(finding => !decisions.has(finding.id));
}

export function translate(messages, message, values = {}) {
  const template = messages && Object.hasOwn(messages, message) ? messages[message] : message;
  return template.replace(/\{(\w+)\}/g,
    (token, key) => Object.hasOwn(values, key) ? String(values[key]) : token);
}

const defaultCopy = (message, values) => translate(null, message, values);

export function decisionSummary(decision, wasViewed, copy = defaultCopy) {
  if (!decision) return [copy(wasViewed ? '处理结论：待判定（曾标为已审阅）' : '处理结论：待判定')];
  const lines = [copy('处理结论：{value}', { value: copy(reviewOutcomes[decision.outcome].label) })];
  if (decision.note) lines.push(copy('审阅备注：{value}', { value: decision.note }));
  return lines;
}

export function readReviewed(values, findings) {
  if (!Array.isArray(values)) return new Set();
  const validIds = new Set(findings.map(finding => finding.id));
  return new Set(values.filter(id => validIds.has(id)));
}

export function evidenceSummary(finding, copy = defaultCopy) {
  const lines = finding.evidence.map(evidence => copy('第 {page} 页：{value}', {
    page: evidence.page, value: evidence.quote || copy('参见关联原文块'),
  }));
  if (finding.absence) {
    const { basis, coverage, searched } = finding.absence;
    lines.push(copy('缺失依据：{value}', { value: basis }), copy('历史检索：{coverage}，{count} 个原文块', { coverage, count: searched }));
  }
  if (finding.rules.length) lines.push(copy('规则来源：{value}', { value: finding.rules.join(', ') }));
  return lines;
}

export function findingLabel(finding) {
  if (finding.kind === 'review') return '待人工复核';
  if (finding.kind === 'advice') return '建议与说明';
  return finding.level;
}

export function isIllustrative(sample) {
  return sample.mode === 'illustrative-demo';
}

export function resolveFieldEvidence(sample, id) {
  const evidence = sample.fields?.find(field => field.id === id)?.evidence;
  if (!evidence?.quote) return null;
  const layout = sample.layouts.find(row => row.id === evidence.layout);
  return layout?.page === evidence.page && layout.text.includes(evidence.quote) ? evidence : null;
}

export function readFieldEdits(values, fields) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return new Map();
  return new Map(fields
    .filter(({ id }) => Object.hasOwn(values, id) && typeof values[id] === 'string')
    .map(({ id }) => [id, values[id]]));
}

export function fieldReviewSnapshot(fields, edits) {
  return JSON.stringify(fields.map(field => [field.id, field.evidence, edits.has(field.id) ? edits.get(field.id) : field.value]));
}

function numericField(value, currency) {
  const text = value.trim().normalize('NFKC');
  const match = text.match(/^(CNY|RMB|USD|人民币|¥|\$)?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(%|元)?$/i);
  if (!match) return null;
  const [, prefix, digits, suffix] = match;
  const units = prefix?.toUpperCase() ?? suffix;
  if (currency === '%') {
    if (prefix || suffix === '元') return null;
  } else {
    const actualCurrency = ({ RMB: 'CNY', '人民币': 'CNY', '¥': 'CNY', '元': 'CNY', '$': 'USD' })[units] ?? units;
    if (suffix === '%' || (actualCurrency && actualCurrency !== currency) || (suffix === '元' && currency !== 'CNY')) return null;
  }
  const amount = Number(digits.replaceAll(',', ''));
  return Number.isFinite(amount) ? amount : null;
}

export function checkEditedFields(sample, edits) {
  const directText = new Set(['name', 'buyer', 'seller', 'order', 'number']);
  return (sample.fields ?? []).filter(field => edits.has(field.id)).map(field => {
    const value = edits.get(field.id);
    const evidence = resolveFieldEvidence(sample, field.id);
    const currency = field.id === 'tax' ? '%' : field.value?.match(/^(CNY|USD)\s/)?.[1];
    let status = 'review';
    if (evidence && currency) {
      const amount = numericField(value, currency);
      if (amount !== null) status = amount === numericField(field.value, currency) ? 'match' : 'difference';
    } else if (evidence && directText.has(field.id)) {
      const normalize = text => (text ?? '').normalize('NFKC').trim();
      const original = [field.value, field.valueEn ?? field.value].map(normalize);
      status = original.includes(normalize(value)) ? 'match' : 'difference';
    }
    return { field, value, evidence, status };
  });
}

export function buildReviewSummary(sample, decisions, previouslyViewed, copy = defaultCopy) {
  const stats = counts(sample.findings);
  const lines = [
    `${copy('知诺')} · ${sample.name} · ${copy('演示审阅摘要')}`,
    sample.version,
    copy(isIllustrative(sample) ? '买方视角 · 虚构英文合同 · 预置发现' : '买方视角 · 脱敏样本 · 历史结果'),
    copy('重大风险 {major} 项 · 一般风险 {general} 项 · 待复核 {review} 项 · 建议 {advice} 项', stats),
    copy('人工已判定 {n} / {total} 项', { n: decisions.size, total: stats.all }),
    '',
  ];
  for (const finding of sample.findings) {
    lines.push(`${finding.id} [${copy(findingLabel(finding))}] ${finding.title}`, finding.analysis, ...evidenceSummary(finding, copy));
    if (finding.suggestion) lines.push(copy('处理建议：{value}', { value: finding.suggestion }));
    lines.push(...decisionSummary(decisions.get(finding.id), previouslyViewed.has(finding.id), copy), '');
  }
  return lines.join('\n');
}

export function evaluationMetrics(samples, phase) {
  const stats = { tp: 0, fp: 0, fn: 0 };
  for (const sample of samples) {
    for (const key of Object.keys(stats)) stats[key] += sample[phase][key];
  }
  const { tp, fp, fn } = stats;
  return {
    ...stats,
    precision: tp / (tp + fp),
    recall: tp / (tp + fn),
    f1: 2 * tp / (2 * tp + fp + fn),
  };
}

export function resolveCaseEvidence(study, sample, layoutId) {
  if (sample.id !== study.sampleId) return null;
  const item = study.evidence.find(evidence => evidence.layout === layoutId);
  const layout = sample.layouts.find(row => row.id === layoutId);
  if (!item?.quote || !layout?.text.includes(item.quote)) return null;
  return { ...item, page: layout.page };
}
