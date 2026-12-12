import {useId,useState} from 'react';
import {normalizeNovaChartData,formatNovaChartLabel,formatNovaChartValue} from './chart-utils.mjs';
import type {Block,NovaAdapter} from './types';
function Chart({b}:{b:Extract<Block,{type:'chart'}>}) {
  const gradientId = useId().replace(/:/g, '');
  const data = normalizeNovaChartData(b.labels, b.values);
  const extraSeries = (b.series || []).map((series) => ({ ...series, values: normalizeNovaChartData(b.labels, series.values).values }));
  const maxValue = Math.max(data.max, ...extraSeries.map((series) => Math.max(...series.values, 0)));
  const W = 720, H = 300, left = 64, right = 22, top = 24, bottom = 66;
  const plotW = W - left - right, plotH = H - top - bottom;
  const scaleMax = maxValue > 0 ? maxValue * 1.16 : 1;
  const step = plotW / Math.max(data.values.length, 1);
  const x = (i:number) => left + step * i + step / 2;
  const y = (v:number) => top + plotH - (v / scaleMax) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const accessibleSummary = extraSeries.length ? extraSeries.map((series) => series.name + ': ' + series.values.map((value:number, i:number) => data.labels[i] + ' ' + formatNovaChartValue(value)).join(', ')).join('; ') : data.values.map((value:number, i:number) => data.labels[i] + ': ' + formatNovaChartValue(value)).join('; ');
  return <figure className="nv-card nv-chart-card">
    <figcaption><b>{b.title}</b><span>{data.values.length} data points</span></figcaption>
    {data.values.length ? <svg className="nv-chart-svg" viewBox={'0 0 ' + W + ' ' + H} role="img" aria-label={b.title + '. ' + accessibleSummary}>
      <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--nv-chart-start)"/><stop offset="100%" stopColor="var(--nv-chart-end)"/></linearGradient></defs>
      {ticks.map((fraction, i) => {
        const value = scaleMax * fraction;
        const yy = y(value);
        return <g key={i}>
          <line className="nv-chart-grid" x1={left} x2={W-right} y1={yy} y2={yy}/>
          <text className="nv-chart-axis" x={left-12} y={yy+4} textAnchor="end">{formatNovaChartValue(value)}</text>
        </g>;
      })}
      {b.kind === 'bar' ? data.values.map((value:number, i:number) => {
        const barWidth = Math.min(58, step * 0.58);
        const yy = y(value);
        const height = Math.max(0, top + plotH - yy);
        return <g key={i}>
          <rect x={x(i)-barWidth/2} y={yy} width={barWidth} height={height} rx="7" fill={'url(#' + gradientId + ')'} />
          {data.values.length <= 8 && <text className="nv-chart-value" x={x(i)} y={Math.max(top+12,yy-9)} textAnchor="middle">{formatNovaChartValue(value)}</text>}
          <title>{data.labels[i]}: {formatNovaChartValue(value)}</title>
        </g>;
      }) : !extraSeries.length ? <>
        <polyline className="nv-chart-line" points={data.values.map((value:number,i:number)=>x(i)+','+y(value)).join(' ')}/>
        {data.values.map((value:number,i:number)=><g key={i}>
          <circle className="nv-chart-point" cx={x(i)} cy={y(value)} r="5"/>
          {data.values.length <= 8 && <text className="nv-chart-value" x={x(i)} y={Math.max(top+12,y(value)-12)} textAnchor="middle">{formatNovaChartValue(value)}</text>}
          <title>{data.labels[i]}: {formatNovaChartValue(value)}</title>
        </g>)}
      </> : <></>}
      {extraSeries.map((series, seriesIndex) => <g key={series.name}>
        <polyline className="nv-chart-line" points={series.values.map((value:number,i:number)=>x(i)+','+y(value)).join(' ')} style={{stroke:series.color || (seriesIndex ? 'var(--nv-chart-start)' : 'var(--nv-ok)')}} />
        {series.values.map((value:number,i:number)=><circle key={i} className="nv-chart-point" cx={x(i)} cy={y(value)} r="5" style={{stroke:series.color || (seriesIndex ? 'var(--nv-chart-start)' : 'var(--nv-ok)')}}><title>{series.name} · {data.labels[i]}: {formatNovaChartValue(value)}</title></circle>)}
      </g>)}
      {data.labels.map((label:string,i:number)=><text className="nv-chart-axis nv-chart-x-label" key={i} x={x(i)} y={H-28} textAnchor="middle">{formatNovaChartLabel(label)}</text>)}
    </svg> : <p className="nv-chart-empty">No trend data is available yet.</p>}
    {b.kind === 'line' && extraSeries.length > 0 && <div className="nv-chart-legend">{extraSeries.map((series,i)=><span key={series.name}><i style={{background:series.color || (i ? 'var(--nv-ok)' : 'var(--nv-chart-start)')}}/>{series.name}</span>)}</div>}
  </figure>;
}
export function Blocks({blocks,adapter,onResult,onOpen,onAsk,onConfirmed}:{blocks:Block[];adapter:NovaAdapter;onResult:(b:Block)=>void;onAsk?:(p:string)=>void;onOpen?:(b:Extract<Block,{type:'artifact'}>)=>void;onConfirmed?:(id:string)=>void}){const [busy,setBusy]=useState<string|null>(null);const [confirmed,setConfirmed]=useState<Record<string,boolean>>({});return <>{blocks.map((b,i)=>{if(b.type==='briefing')return <section className="nv-brief" key={i}><small className="nv-cap">Today's briefing</small><h3>{b.headline}</h3>{b.points.map(p=><button key={p.text} className={p.severity||''} onClick={()=>onAsk?.(p.prompt)}><i/><span>{p.text}</span><em>→</em></button>)}</section>;if(b.type==='kpis')return <div className="nv-kpis" key={i}>{b.items.map(k=>{const body=<><small>{k.label}</small><b>{k.value}</b>{k.delta&&<em className={k.tone}>{k.delta}</em>}</>;return k.prompt?<button className="nv-card nv-kpi" key={k.label} onClick={()=>onAsk?.(k.prompt!)}>{body}</button>:<div className="nv-card" key={k.label}>{body}</div>;})}</div>;if(b.type==='insights')return <div className="nv-insights" key={i}><small className="nv-cap">Nova noticed</small>{b.items.map(x=><button key={x.title} className={'nv-card nv-ins '+(x.severity||'')} onClick={()=>x.prompt&&onAsk?.(x.prompt)}><b>{x.title}</b><span>{x.summary}</span>{x.prompt&&<em>Ask Nova →</em>}</button>)}</div>;if(b.type==='actions')return <div className="nv-follow" key={i}>{b.items.map(x=><button key={x.label} onClick={()=>onAsk?.(x.prompt)}>{x.label}</button>)}</div>;if(b.type==='chart')return <Chart key={i} b={b}/>;if(b.type==='table')return <div className="nv-card nv-scroll" key={i}>{b.title&&<p><b>{b.title}</b></p>}<table><thead><tr>{b.columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{b.rows.map((r,a)=><tr key={a}>{r.map((c,k)=><td key={k}>{c}</td>)}</tr>)}</tbody></table></div>;if(b.type==='artifact')return <button key={i} className="nv-card nv-art" onClick={()=>onOpen?.(b)}><b>{b.title}</b><small>{b.kind} · tap to open</small></button>;if(b.type==='status')return <div key={i} className={'nv-status '+(b.ok?'ok':'bad')} role="status">{b.ok?'Done: ':'Failed: '}{b.text}</div>;return <div className="nv-card nv-confirm" key={i}><b>{b.title}</b>{b.sensitive&&<small>Sensitive action. Needs your approval.</small>}<dl>{b.summary.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><div className="nv-row"><button className="nv-btn" disabled={busy===b.id||Boolean(b.confirmed||confirmed[b.id])} onClick={async()=>{setBusy(b.id);try{const r=await adapter.confirm(b.id,true);if(r.ok){setConfirmed(current=>({...current,[b.id]:true}));onConfirmed?.(b.id);}onResult({type:'status',ok:r.ok,text:r.text});}catch(e){onResult({type:'status',ok:false,text:String((e as Error).message||e)});}setBusy(null);}}>{b.confirmed||confirmed[b.id]?'Confirmed':'Confirm'}</button>{!(b.confirmed||confirmed[b.id])&&<button className="nv-btn ghost" disabled={busy===b.id} onClick={()=>adapter.confirm(b.id,false).then(r=>onResult({type:'status',ok:true,text:r.text}))}>Cancel</button>}</div></div>;})}</>;}
