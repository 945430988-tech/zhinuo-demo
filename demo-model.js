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
