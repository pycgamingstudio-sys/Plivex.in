import {voiceChoices} from "@/lib/assistant-speech.mjs";
import PlanLogo from "@/components/PlanLogo";
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Copy,Volume2,RefreshCw,MoreHorizontal,Pencil,Share2,TextSelect,ThumbsUp,ThumbsDown} from 'lucide-react';
import {AgentRunsView} from './AgentRunsView';
import type {Block,Chat,Msg,NovaAdapter,Project,Settings} from './types';
import {TasksView,SearchView,ActivityView,SetupCard} from './Phase2Views';
import {MemoryView,ProjectsView,ScheduleView,SettingsView,ArtifactModal} from './panels';
import {Rich} from './markdown';
import {Blocks} from './blocks';
import NovaHome from './NovaHome';
import './nova.css';
import { useToast } from "@/components/ui/use-toast";
const uid=()=>crypto.randomUUID();
const BrandMark = () => <PlanLogo className="nv-logo" defaultSrc="/favicon.svg" />;
type Props={adapter:NovaAdapter;onInvoiceDesk:()=>void;onBack:()=>void;onWhatsApp?:()=>void;userName?:string;workspaceChip?:string};
export default function NovaWorkspace({adapter,onInvoiceDesk,onBack,onWhatsApp,userName,workspaceChip}:Props){
  const { toast } = useToast();
  const [chats,setChats]=useState<Chat[]>([]);const [cur,setCur]=useState<Chat>(()=>({id:uid(),title:'New chat',updatedAt:Date.now(),messages:[]}));
  const [q,setQ]=useState('');const [remoteResults,setRemoteResults]=useState<Array<{conversation_id:string;message_id:string;title:string;snippet:string}>>([]);const [text,setText]=useState('');const [files,setFiles]=useState<File[]>([]);
  const [busy,setBusy]=useState(false);const [menu,setMenu]=useState(false);const [panel,setPanel]=useState(false);const [feedbackByMessage,setFeedbackByMessage]=useState<Record<string,string>>({});const [feedbackPromptId,setFeedbackPromptId]=useState("");const [feedbackReasonByMessage,setFeedbackReasonByMessage]=useState<Record<string,"incorrect"|"incomplete"|"unclear"|"not_relevant"|"other">>({});
  const [overview,setOverview]=useState<Block[]|null>(null);const [ovErr,setOvErr]=useState('');const [taskN,setTaskN]=useState(0);
  const [view,setView]=useState<'chat'|'agents'|'tasks'|'search'|'activity'|'memory'|'projects'|'schedule'|'settings'>('chat');const [art,setArt]=useState<Extract<Block,{type:'artifact'}>|null>(null);
  const [editing,setEditing]=useState<{id:string;text:string}|null>(null);const [projects,setProjects]=useState<Project[]>([]);const [proj,setProj]=useState('');
  const [settings,setSettings]=useState<Settings>(()=>{try{return JSON.parse(localStorage.getItem('nova.settings')||'')}catch{return {voiceLang:'hi-IN',autoSpeak:false}}});
  const saveSettings=(n:Settings)=>{setSettings(n);try{localStorage.setItem('nova.settings',JSON.stringify(n));}catch{}};
  const [listening,setListening]=useState(false);const [messageMenu,setMessageMenu]=useState<{id:string;x:number;y:number}|null>(null);const holdTimer=useRef<ReturnType<typeof setTimeout>|null>(null);const abort=useRef<AbortController|null>(null);const end=useRef<HTMLDivElement>(null);
  useEffect(()=>{let active=true;adapter.tasks?.().then(t=>{if(active)setTaskN(t.length);}).catch(()=>{});return()=>{active=false;};},[adapter]);
  const askFrom=(p:string)=>{setView('chat');setMenu(false);send(p);};
  const loadOv=useCallback(()=>{setOvErr('');adapter.overview().then(setOverview).catch(e=>setOvErr(String(e?.message||e)));},[adapter]);
  useEffect(()=>{adapter.listChats().then(setChats).catch(()=>{});adapter.listProjects?.().then(setProjects).catch(()=>{});loadOv();},[adapter,loadOv]);
  useEffect(()=>{end.current?.scrollIntoView({behavior:'smooth'});},[cur.messages]);
  useEffect(()=>{if(!q.trim()||!adapter.searchMessages){setRemoteResults([]);return;}let active=true;adapter.searchMessages(q.trim()).then(rows=>{if(active)setRemoteResults(rows);}).catch(()=>{if(active)setRemoteResults([]);});return()=>{active=false;};},[q,adapter]);
  const shown=useMemo(()=>{const s=q.trim().toLowerCase();const base=proj?chats.filter(c=>c.projectId===proj):chats;return s?base.filter(c=>c.title.toLowerCase().includes(s)||c.messages.some(m=>m.text.toLowerCase().includes(s))):base;},[chats,q,proj]);
  const patch=(id:string,f:(m:Msg)=>Msg)=>setCur(c=>({...c,messages:c.messages.map(m=>m.id===id?f(m):m)}));
  const persist=(c:Chat)=>{adapter.saveChat(c).then(()=>adapter.listChats().then(setChats)).catch(()=>{});};
  const markBlockConfirmed=(blockId:string)=>{
    let changed=false;
    const messages=cur.messages.map(message=>{
      const blocks=message.blocks?.map(block=>block.type==='confirm'&&block.id===blockId&&!block.confirmed?(changed=true,{...block,confirmed:true}):block);
      return blocks?{...message,blocks}:message;
    });
    if(changed){const updated={...cur,messages};setCur(updated);persist(updated);}
    setOverview(current=>current?.map(block=>block.type==='confirm'&&block.id===blockId?{...block,confirmed:true}:block)??null);
  };
  useEffect(()=>()=>{abort.current?.abort();},[adapter]);
  async function run(base:Chat,fs:File[],onSaved?:()=>void){
    if(abort.current)return;
    const ac=new AbortController();
    abort.current=ac;
    setBusy(true);
    try{
      try{await adapter.saveChat(base);}
      catch{
        if(!ac.signal.aborted)toast({title:"Could not save the conversation",description:"Check your connection and workspace access, then retry. Nova did not process the request.",variant:"destructive"});
        return;
      }
      if(ac.signal.aborted)return;
      onSaved?.();
      const nid=uid();
      const pending:Msg={id:nid,role:'nova',text:'',pending:true};
      setCur(c=>c.id===base.id?{...base,messages:[...base.messages,pending]}:c);
      let acc='',error:string|undefined;
      const blocks:Block[]=[];
      try{
        for await(const ev of adapter.stream(base.id,base.messages,fs,ac.signal,base.projectId)){
          if(ac.signal.aborted)break;
          if(ev.type==='text')acc+=ev.delta;else if(ev.type==='replace')acc=ev.text;else blocks.push(ev.block);
          patch(nid,m=>({...m,text:acc,blocks:[...blocks]}));
        }
      }catch(e){error=String((e as Error)?.message||'Could not reach Nova.');}
      if(ac.signal.aborted)error='Stopped.';
      const answer={...pending,text:acc,blocks,pending:false,error};
      patch(nid,()=>answer);
      if(!error&&settings.autoSpeak&&acc)speak(acc);
      try{
        await adapter.saveChat({...base,messages:[...base.messages,answer]});
        adapter.listChats().then(setChats).catch(()=>{});
      }catch{
        toast({title:"Reply history could not be saved",description:"Check your connection before leaving the chat.",variant:"destructive"});
      }
    }finally{
      abort.current=null;
      setBusy(false);
    }
  }
  function tooLong(value:string){
    if(value.length<=1200)return false;
    toast({title:"Message is too long",description:"Shorten it to 1,200 characters. Your text is still here and nothing was sent.",variant:"destructive"});
    return true;
  }
  function send(t=text){
    const v=t.trim();if(mic.current||heard.length||(!v&&!files.length)||busy)return;
    if(tooLong(v))return;
    const um:Msg={id:uid(),role:'user',text:v,files:files.map(f=>f.name)};
    const next:Chat={...cur,title:cur.messages.length?cur.title:(v||files[0]?.name||'New chat').slice(0,40),updatedAt:Date.now(),messages:[...cur.messages,um]};
    run(next,files,()=>{setText(current=>current===text?'':current);setFiles(current=>current===files?[]:current);});
  }
  function regen(id:string){const i=cur.messages.findIndex(m=>m.id===id);if(i<1||busy)return;run({...cur,messages:cur.messages.slice(0,i)},[]);}
  function saveEdit(){if(!editing||busy)return;const i=cur.messages.findIndex(m=>m.id===editing.id);const t=editing.text.trim();if(i<0||!t||tooLong(t))return;run({...cur,messages:[...cur.messages.slice(0,i),{...cur.messages[i],text:t}]},[],()=>setEditing(null));}
  const mic=useRef<any>(null);
  const [heard,setHeard]=useState<string[]>([]);
  useEffect(()=>{
    setHeard([]);
    setListening(false);
    return ()=>{const old=mic.current;mic.current=null;old?.abort?.();};
  },[cur.id,proj,view,adapter]);
  function voice(){
    if(mic.current){mic.current.stop();return;}
    const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
    const failed=()=>toast({title:"Voice input unavailable",description:"Please check microphone access or type your message.",variant:"destructive"});
    if(!SR){failed();return;}
    const r=new SR();
    mic.current=r;
    r.lang=settings.voiceLang;
    r.interimResults=false;
    r.maxAlternatives=3;
    setListening(true);
    r.onend=()=>{if(mic.current===r){mic.current=null;setListening(false);}};
    r.onerror=()=>{if(mic.current===r){r.onend();failed();}};
    r.onresult=(e:any)=>{
      if(mic.current!==r)return;
      const choices=voiceChoices(e.results);
      if(choices.length===1)setText(t=>(t+' '+choices[0]).trim());
      else if(choices.length)setHeard(choices);
    };
    try{r.start();}catch{r.onerror();}
  }
  const speak=(s:string)=>{if(!('speechSynthesis' in window))return;const u=new SpeechSynthesisUtterance(s.replace(/[#*\`|]/g,''));speechSynthesis.cancel();speechSynthesis.speak(u);};
  async function sendFeedback(messageId:string, feedback:"positive"|"negative", reasonCode?:"incorrect"|"incomplete"|"unclear"|"not_relevant"|"other"){
    if(!adapter.submitFeedback)return;
    if(feedback==="negative"&&!reasonCode){setFeedbackPromptId(messageId);return;}
    try{
      await adapter.submitFeedback({conversationId:cur.id,messageId,feedback,reasonCode});
      setFeedbackByMessage(current=>({...current,[messageId]:feedback}));
      setFeedbackPromptId("");
    }catch(e){toast({title:"Feedback could not be saved",description:String((e as Error).message||"Please try again."),variant:"destructive"});}
  }
  const addResult=(b:Block)=>setCur(c=>{const n={...c,messages:[...c.messages,{id:uid(),role:'nova' as const,text:'',blocks:[b]}]};persist(n);if(b.type==='status'&&b.ok)loadOv();return n;});
  const newChat=()=>{setCur({id:uid(),title:'New chat',updatedAt:Date.now(),messages:[],projectId:proj||undefined});setView('chat');setMenu(false);};
  return <div className="nv" data-menu={menu} data-panel={panel} style={{'--nv-top':'0px','--nv-bottom':'calc(88px + env(safe-area-inset-bottom, 0px))'} as React.CSSProperties}>
    <header className="nv-head">
      <button className="nv-ic nv-menu-btn" onClick={()=>{setMenu(true);setPanel(false);}} aria-label="Open workspace navigation">☰</button>
      <BrandMark/><div className="nv-title"><b>Plivex Nova</b><small>Business intelligence &amp; operations</small></div>
      <button className="nv-btn ghost nv-ov-btn" onClick={()=>{setPanel(true);setMenu(false);}}>Overview</button>
      {onWhatsApp&&<button className="nv-btn ghost" onClick={onWhatsApp}>Nova on WhatsApp</button>}
      <button className="nv-btn" onClick={onInvoiceDesk}>Open dashboard</button>
    </header>
    {adapter.isDemo&&<div className="nv-demo">Demo data. Not connected to Plivex yet.</div>}
    <div className="nv-scrim" onClick={()=>{setMenu(false);setPanel(false);}}/>
    <aside className="nv-side"><button className="nv-link" style={{textAlign:'left'}} onClick={onBack}>‹ Back to workspace</button><button className="nv-btn nv-new-chat" onClick={newChat}>＋ New conversation</button>
      <nav className="nv-nav" aria-label="Business manager navigation">{(['chat','agents','tasks','search','activity','memory','projects','schedule','settings'] as const).map(v=><button key={v} className={view===v?'on':''} onClick={()=>{setView(v);setMenu(false);}}>{({chat:'Conversations',agents:'Specialist agents',tasks:'Action queue'+(taskN?` (${taskN})`:''),search:'Find records',activity:'Activity log',memory:'Business context',projects:'Projects',schedule:'Scheduled reports',settings:'Preferences'})[v]}</button>)}</nav>
      {proj&&<button className="nv-link" style={{textAlign:'left'}} onClick={()=>setProj('')}>Project: {projects.find(p=>p.id===proj)?.name||'selected'} · show all</button>}
      <input className="nv-in" aria-label="Search conversations" placeholder="Search conversations" value={q} onChange={e=>setQ(e.target.value)}/>
      {q.trim()&&remoteResults.length>0&&<div className="nv-search-results">{remoteResults.map(result=><button key={result.message_id} className="nv-card nv-art" onClick={async()=>{const chat=await adapter.getChat?.(result.conversation_id);if(chat){setCur(chat);setProj(chat.projectId||"");setView("chat");setMenu(false);}}}><b>{result.title}</b><small>{result.snippet}</small></button>)}</div>}
      <ul>{shown.map(c=><li key={c.id}><button className={c.id===cur.id?'on':''} onClick={()=>{setCur(c);setMenu(false);}}>{c.title}</button></li>)}{!shown.length&&<li className="nv-empty">{q?'No conversations match.':'No conversations yet.'}</li>}</ul></aside>
    <main className="nv-main">{view==='agents'?<AgentRunsView adapter={adapter}/>:view==='tasks'?<TasksView adapter={adapter} onAsk={askFrom}/>:view==='search'?<SearchView adapter={adapter} onAsk={askFrom}/>:view==='activity'?<ActivityView adapter={adapter}/>:view==='memory'?<MemoryView adapter={adapter}/>:view==='projects'?<ProjectsView adapter={adapter} onPick={id=>{setProj(id);setView('chat');setMenu(true);}}/>:view==='schedule'?<ScheduleView adapter={adapter}/>:view==='settings'?<SettingsView s={settings} set={saveSettings}/>:<>
      <div className="nv-scrollarea">{!cur.messages.length?<NovaHome overview={overview} err={ovErr} onRetry={loadOv} userName={userName} chip={workspaceChip} adapter={adapter} extra={<SetupCard adapter={adapter} onAsk={p=>send(p)}/>} onAsk={p=>send(p)} onResult={addResult} onOpen={setArt} onConfirmed={markBlockConfirmed}/>
        :cur.messages.map(m=><div key={m.id} className={`nv-msg ${m.role}`}>
          {m.files?.map(f=><span className="nv-file" key={f}>📎 {f}</span>)}
          {m.role==='user'?(editing?.id===m.id?<><textarea className="nv-in" rows={3} value={editing.text} onChange={e=>setEditing({id:m.id,text:e.target.value})}/><div className="nv-row"><button className="nv-btn ghost" onClick={()=>setEditing(null)}>Cancel</button><button className="nv-btn" onClick={saveEdit}>Save and resend</button></div></>:<p className="nv-user-text" data-message-content={m.id} onContextMenu={e=>{e.preventDefault();setMessageMenu({id:m.id,x:Math.min(e.clientX,window.innerWidth-230),y:Math.min(e.clientY,window.innerHeight-230)});}} onPointerDown={e=>{if(e.pointerType==='touch'){holdTimer.current=setTimeout(()=>setMessageMenu({id:m.id,x:Math.min(e.clientX,window.innerWidth-230),y:Math.min(e.clientY,window.innerHeight-230)}),520);}}} onPointerUp={()=>{if(holdTimer.current)clearTimeout(holdTimer.current);}} onPointerLeave={()=>{if(holdTimer.current)clearTimeout(holdTimer.current);}} onPointerMove={()=>{if(holdTimer.current)clearTimeout(holdTimer.current);}}>{m.text}</p>):<>{m.text&&<Rich text={m.text}/>}{m.pending&&!m.text&&<span className="nv-dots" aria-label="Preparing your business answer"><i/><i/><i/></span>}
            {m.blocks&&<Blocks blocks={m.blocks} adapter={adapter} onResult={addResult} onOpen={setArt} onAsk={p=>send(p)} onConfirmed={markBlockConfirmed}/>}
            {m.error&&<div className="nv-status bad" role="alert">{m.error} <button className="nv-link" onClick={()=>regen(m.id)}>Retry</button></div>}
            {!m.pending&&!m.error&&m.text&&<div className="nv-message-actions" aria-label="Response actions"><button title="Copy response" aria-label="Copy response" onClick={()=>navigator.clipboard?.writeText(m.text)}><Copy size={18}/></button><button title="Listen" aria-label="Listen" onClick={()=>speak(m.text)}><Volume2 size={19}/></button>{!busy&&<button title="Regenerate" aria-label="Regenerate" onClick={()=>regen(m.id)}><RefreshCw size={18}/></button>}<button title="More options" aria-label="More options" onClick={e=>setMessageMenu({id:m.id,x:Math.min(e.currentTarget.getBoundingClientRect().right,window.innerWidth-230),y:Math.min(e.currentTarget.getBoundingClientRect().bottom,window.innerHeight-230)})}><MoreHorizontal size={19}/></button></div>}{!m.pending&&!m.error&&m.text&&adapter.submitFeedback&&<div className="nv-message-actions" aria-label="Rate this response"><button title="Helpful" aria-label="Helpful" aria-pressed={feedbackByMessage[m.id]==="positive"} onClick={()=>sendFeedback(m.id,"positive")}><ThumbsUp size={17}/></button><button title="Not helpful" aria-label="Not helpful" aria-pressed={feedbackByMessage[m.id]==="negative"} onClick={()=>setFeedbackPromptId(m.id)}><ThumbsDown size={17}/></button>{feedbackByMessage[m.id]&&<small className="nv-muted">Feedback saved</small>}{feedbackPromptId===m.id&&!feedbackByMessage[m.id]&&<><select aria-label="Why was this response not helpful?" value={feedbackReasonByMessage[m.id]||"incomplete"} onChange={e=>setFeedbackReasonByMessage(current=>({...current,[m.id]:e.target.value as "incorrect"|"incomplete"|"unclear"|"not_relevant"|"other"}))}><option value="incorrect">Incorrect</option><option value="incomplete">Incomplete</option><option value="unclear">Unclear</option><option value="not_relevant">Not relevant</option><option value="other">Other</option></select><button title="Send feedback" onClick={()=>sendFeedback(m.id,"negative",feedbackReasonByMessage[m.id]||"incomplete")}>Send</button></>}</div>}</>}
        </div>)}<div ref={end}/></div>
      <div className="nv-comp">
        {files.length>0&&<div className="nv-row">{files.map((f,i)=><span className="nv-file" key={i}>{f.name} <button className="nv-link" onClick={()=>setFiles(files.filter((_,k)=>k!==i))} aria-label="Remove">×</button></span>)}</div>}
        {heard.length>0&&<div role="group" aria-label="Voice transcript options" style={{display:"grid",gap:6,padding:10}}>
          <strong>{settings.voiceLang?.startsWith("hi")?"Aapne kya kaha?":"Which did you mean?"}</strong>
          {heard.map(line=><button key={line} className="nv-link" style={{whiteSpace:"normal",overflowWrap:"anywhere",minHeight:42,textAlign:"left"}} onClick={()=>{setText(t=>(t+" "+line).trim());setHeard([]);}}>{line}</button>)}
          <button className="nv-link" onClick={()=>setHeard([])}>Cancel</button>
        </div>}
        <div className="nv-box">
          <label className="nv-ic" aria-label="Attach a file">＋<input hidden type="file" accept="image/jpeg,image/png,image/webp,application/pdf,audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/m4a,audio/ogg,audio/webm,audio/flac,audio/aac,.mp3,.wav,.m4a,.ogg,.webm,.flac,.aac" onChange={e=>setFiles([...files,...Array.from(e.target.files||[])])}/></label>
          <textarea rows={1} value={text} placeholder="Ask about sales, collections, expenses or stock…" onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!/Android|iPhone/i.test(navigator.userAgent)){e.preventDefault();send();}}}/>
          <button className={`nv-ic ${listening?'live':''}`} onClick={voice} disabled={busy||!!heard.length} aria-label={listening?"Stop voice input":"Voice input"}>🎤</button>
          {busy?<button className="nv-btn" aria-label="Stop response" onClick={()=>abort.current?.abort()}>■</button>:<button className="nv-btn" aria-label="Send message" onClick={()=>send()} disabled={listening||!!heard.length||(!text.trim()&&!files.length)}>↑</button>}
        </div></div>
    </>}</main>
    <section className="nv-panel" aria-label="Live business overview"><h3>Live business overview</h3>
      {ovErr?<div className="nv-status bad">Could not load overview. <button className="nv-link" onClick={loadOv}>Retry</button></div>:!overview?<p className="nv-empty">Connecting to workspace data…</p>:overview.length?<Blocks blocks={overview} adapter={adapter} onResult={addResult} onAsk={p=>{setPanel(false);send(p);}} onConfirmed={markBlockConfirmed}/>:<p className="nv-empty">Overview will appear when connected data is available.</p>}</section>
    {messageMenu&&<><button className="nv-context-dismiss" aria-label="Close message menu" onClick={()=>setMessageMenu(null)}/><div className="nv-context-menu" style={{left:messageMenu.x,top:messageMenu.y}} role="menu"><div className="nv-context-time">Message options</div><button role="menuitem" onClick={()=>{const el=document.querySelector(`[data-message-content="${messageMenu.id}"]`);if(el)navigator.clipboard?.writeText(el.textContent||'');setMessageMenu(null);}}><Copy size={18}/>Copy</button><button role="menuitem" onClick={()=>{const el=document.querySelector(`[data-message-content="${messageMenu.id}"]`);if(el){const range=document.createRange();range.selectNodeContents(el);const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range);}setMessageMenu(null);}}><TextSelect size={18}/>Select text</button>{cur.messages.find(m=>m.id===messageMenu.id)?.role==='user'&&<button role="menuitem" onClick={()=>{const m=cur.messages.find(x=>x.id===messageMenu.id);if(m)setEditing({id:m.id,text:m.text});setMessageMenu(null);}}><Pencil size={18}/>Edit message</button>}<button role="menuitem" onClick={()=>{const m=cur.messages.find(x=>x.id===messageMenu.id);if(m){if(navigator.share)navigator.share({text:m.text}).catch(()=>{});else navigator.clipboard?.writeText(m.text);}setMessageMenu(null);}}><Share2 size={18}/>Share prompt</button></div></>}
    {art&&<ArtifactModal a={art} onClose={()=>setArt(null)}/>}
  </div>;
}