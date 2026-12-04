import {Fragment,type ReactNode} from 'react';
const inline=(s:string):ReactNode[]=>s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p,i)=>
  p.startsWith('**')&&p.endsWith('**')&&p.length>4?<strong key={i}>{p.slice(2,-2)}</strong>:
  p.startsWith('`')&&p.endsWith('`')&&p.length>2?<code key={i}>{p.slice(1,-1)}</code>:<Fragment key={i}>{p.replace(/\*\*/g,'')}</Fragment>);
/** Small safe renderer: headings, bold, bullets, numbered lists, tables, code. Never shows raw ### or **. */
export function Rich({text}:{text:string}){
  const out:ReactNode[]=[];const L=text.split('\n');let i=0;
  while(i<L.length){const l=L[i];
    if(/^\`\`\`/.test(l)){const c:string[]=[];i++;while(i<L.length&&!/^\`\`\`/.test(L[i]))c.push(L[i++]);i++;out.push(<pre key={i}><code>{c.join('\n')}</code></pre>);continue;}
    const h=l.match(/^#{1,6}\s+(.*)/);if(h){out.push(<h4 key={i}>{inline(h[1])}</h4>);i++;continue;}
    if(/^\s*[-*•]\s+/.test(l)){const it:string[]=[];while(i<L.length&&/^\s*[-*•]\s+/.test(L[i]))it.push(L[i++].replace(/^\s*[-*•]\s+/,''));out.push(<ul key={i}>{it.map((x,k)=><li key={k}>{inline(x)}</li>)}</ul>);continue;}
    if(/^\s*\d+[.)]\s+/.test(l)){const it:string[]=[];while(i<L.length&&/^\s*\d+[.)]\s+/.test(L[i]))it.push(L[i++].replace(/^\s*\d+[.)]\s+/,''));out.push(<ol key={i}>{it.map((x,k)=><li key={k}>{inline(x)}</li>)}</ol>);continue;}
    if(l.includes('|')&&/^\s*\|?[\s:-]+\|/.test(L[i+1]||'')){const row=(s:string)=>s.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim());const hd=row(l);i+=2;const rs:string[][]=[];while(i<L.length&&L[i].includes('|'))rs.push(row(L[i++]));
      out.push(<div className="nv-scroll" key={i}><table><thead><tr>{hd.map((c,k)=><th key={k}>{inline(c)}</th>)}</tr></thead><tbody>{rs.map((r,a)=><tr key={a}>{r.map((c,b)=><td key={b}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);continue;}
    if(l.trim())out.push(<p key={i}>{inline(l)}</p>);i++;}
  return <div className="nv-md">{out}</div>;
}