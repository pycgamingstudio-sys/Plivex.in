import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useState } from "react";
import { ArrowRight, ChevronDown, Search, X, Menu } from "lucide-react";
import { products, regions } from "./catalog.mjs";
import { countries } from "./guides.mjs";

const links = {
  Products: products.map(([id,name]) => [name, "/explore/"+id+"/"]),
  Solutions: [["Who is Plivex for?","#who"],["Industries","/solutions/"],["Team roles","/solutions/#roles"],["Business size","/solutions/#size"]],
  Countries: countries.map(([name],i) => [name,"/"+regions[i]+"/"]),
  Resources: [["Nova AI articles","/blog/#nova"],["Plivex Academy","/academy/"],["Guides","/blog/"],["Calculators & templates","/tools/"],["Trust centre","/trust/"],["About Plivex","/about"],["Contact","/contact-us"]]
};

export function DiscoveryMenu() {
  const [panel, show] = useState("");
  const [mobile, toggle] = useState(false);
  function close() { show(""); toggle(false); }
  return <nav aria-label="Main navigation" onKeyDown={e => {if (e.key === "Escape") close();}}
    onBlur={e => {if (!e.currentTarget.contains(e.relatedTarget)) close();}}>
    <button aria-label="Menu" aria-expanded={mobile} className="p-2 lg:hidden" onClick={() => toggle(!mobile)}>{mobile ? <X/> : <Menu/>}</button>
    <div className={(mobile ? "grid" : "hidden")+" absolute inset-x-0 top-full max-h-[80dvh] overflow-auto border-b bg-white p-4 text-sm font-semibold shadow-xl lg:static lg:flex lg:items-center lg:gap-3 lg:max-h-none lg:overflow-visible lg:border-0 lg:p-0 lg:shadow-none"}>
      <div className="sm:hidden"><LanguageSwitcher /></div>
      <a href="#nova" onClick={close} className="py-3 text-blue-700">Nova AI</a>
      {Object.entries(links).map(([name,items]) => <div key={name}>
        <button className="flex items-center gap-1 py-3 hover:text-blue-700" aria-expanded={panel === name} onClick={() => show(panel === name ? "" : name)}>{name}<ChevronDown size={14}/></button>
        {panel === name && <div className="inset-x-0 top-full z-10 bg-white lg:absolute lg:border-y lg:shadow-xl">
          <div className="mx-auto grid max-w-5xl p-2 sm:grid-cols-3 lg:p-6">
            {items.map(([title,url]) => <a key={url} href={url} onClick={close} className="rounded-xl p-3 hover:bg-blue-50 hover:text-blue-700">{title}</a>)}
          </div>
        </div>}
      </div>)}
      <a href="#pricing" onClick={close} className="py-3">Pricing</a>
    </div>
  </nav>;
}

const steps = [
  ["Enquiry","Aster Studio needs 20 oak chairs.","Mira records the delivery date and asks the warehouse to check availability.","CRM","20 requested"],
  ["Quote","Agree on the order before dispatch.","At ₹1,800 per chair, the quote totals ₹36,000 before any taxes or delivery charges.","Quotation","₹36,000"],
  ["Stock","Four chairs are missing.","16 are available. The buyer orders four more and confirms receipt before dispatch.","Warehouse","16 + 4 = 20"],
  ["Invoice","The full order is delivered.","Mira checks the delivery note against all 20 chairs, then shares the invoice. This example excludes taxes and fees.","Invoice 1042","₹36,000"],
  ["Payment","A partial payment arrives.","Finance matches ₹12,000 to invoice 1042. The remaining balance is still open.","Receipt","₹12,000"],
  ["Nova","What needs my attention?","Six days after the due date, Mira checks the remaining balance and decides whether to send a reminder.","Outstanding","₹24,000"]
];

const tourHindi = [
  ["पूछताछ","Aster Studio को 20 कुर्सियाँ चाहिए।","मीरा डिलीवरी की तारीख लिखती हैं और गोदाम से स्टॉक की जानकारी लेती हैं।","ग्राहक की माँग","20 कुर्सियाँ"],
  ["कोटेशन","पहले कीमत तय करें।","एक कुर्सी की कीमत ₹1,800 है। टैक्स और डिलीवरी से पहले 20 कुर्सियों का कुल ₹36,000 है।","कोटेशन","₹36,000"],
  ["स्टॉक","चार कुर्सियाँ कम हैं।","16 कुर्सियाँ उपलब्ध हैं। बाकी चार मँगाकर उनकी रसीद जाँचने के बाद माल भेजा जाता है।","गोदाम","16 + 4 = 20"],
  ["बिल","पूरा ऑर्डर पहुँच गया।","मीरा 20 कुर्सियों का मिलान करके बिल साझा करती हैं। इस उदाहरण में टैक्स और शुल्क शामिल नहीं हैं।","बिल 1042","₹36,000"],
  ["भुगतान","कुछ भुगतान आ गया।","बिल 1042 में ₹12,000 जमा हुए। शेष रकम अभी मिलनी है।","रसीद","₹12,000"],
  ["Nova","आज क्या देखना है?","भुगतान की तारीख बीते छह दिन हुए। मीरा बाकी राशि जाँचती हैं और तय करती हैं कि याद दिलाना है या नहीं।","बकाया","₹24,000"]
];

export function Journey({hindi = false}) {
  const stages = hindi ? tourHindi : steps;
  const [index, set] = useState(0);
  const [,heading,body,label,value] = stages[index];
  return <section id="tour" className="scroll-mt-24 rounded-[2rem] bg-[#edf5ff] p-5 sm:p-12">
    <p className="text-xs font-bold uppercase tracking-widest text-blue-700">{hindi ? "डेमो · उदाहरण के लिए काल्पनिक कारोबार" : "Interactive tour · Sample business"}</p>
    <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{hindi ? "एक ऑर्डर, पूछताछ से भुगतान तक।" : "One order, from enquiry to payment."}</h2>
    <div className="my-6 grid grid-cols-3 gap-1 sm:grid-cols-6">
      {stages.map(([name],i) => <button className="rounded-xl py-3 text-sm font-semibold hover:bg-white aria-pressed:bg-[#1749D8] aria-pressed:text-white" key={name} aria-pressed={index===i} onClick={() => set(i)}>{name}</button>)}
    </div>
    <div className="grid items-center gap-6 rounded-3xl bg-white p-6 shadow-sm sm:grid-cols-[2fr_1fr] sm:p-9" aria-live="polite">
      <div><h3 className="text-xl font-bold">{heading}</h3><p className="my-3 max-w-lg leading-7 text-slate-600">{body}</p>
        <button className="inline-flex items-center gap-2 py-2 font-semibold text-blue-700" onClick={() => set((index+1)%stages.length)}>{stages[index+1]?.[0] || (hindi ? "फिर से देखें" : "Restart tour")} <ArrowRight size={18}/></button></div>
      <div key={index} className="rounded-2xl bg-sky-50 p-6 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 duration-500">
        <svg viewBox="0 0 230 74" className="mb-4 w-full max-w-64" aria-hidden="true">
          {Array.from({length:20},(_,i) => {
            const accent = index===2 && i>=16;
            return <rect key={i} x={3+i%10*23} y={7+Math.floor(i/10)*31} rx="5" width="17" height="25"
              fill={accent ? "white" : i%10<6 ? "#1749D8" : "#528cf8"} stroke={accent ? "#1749D8" : "none"} strokeDasharray="3 2"
              className="motion-safe:animate-in motion-safe:zoom-in-50 duration-300" style={{animationDelay:(i*18)+"ms",animationFillMode:"both",transformOrigin:"center",transformBox:"fill-box"}}/>;
          })}
        </svg>
        <p className="mb-3 text-xs text-blue-800">{index===2 ? (hindi ? "16 उपलब्ध · 4 कम" : "16 available · 4 short") : (hindi ? "ऑर्डर · 20 कुर्सियाँ" : "Order · 20 chairs")}</p><p className="text-sm text-slate-600">{label}</p><strong className="mt-1 block text-3xl tracking-tight text-blue-700">{value}</strong>
        <div className="mt-5 flex gap-1" aria-hidden="true">{stages.map(([name],i) => <span key={name} className={"h-1.5 flex-1 rounded-full "+(i<=index?"bg-blue-600":"bg-blue-100")}/>)}</div>
      </div>
    </div>
  </section>;
}

export function Catalogue() {
  const [search, update] = useState("");
  const query = search.trim().toLowerCase();
  const results = products.filter(item => item.slice(1,5).join(" ").toLowerCase().includes(query));
  return <section className="py-10" id="catalogue">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Explore the whole workspace.</h2>
      <label className="flex w-full items-center gap-3 rounded-2xl border bg-white p-3 sm:w-80"><Search size={18}/><input type="search" aria-label="Find a feature" placeholder="Try payroll, GST or stock" className="min-w-0 flex-1 bg-transparent" value={search} onChange={e=>update(e.target.value)}/></label>
    </div>
    <p className="mb-4 text-sm text-slate-600" role="status">{results.length} {results.length===1 ? "area" : "areas"} · Availability varies by country and plan.</p>
    {!results.length && <button className="py-3 text-blue-700" onClick={()=>update("")}>Clear search and show all products</button>}
    <div className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
      {results.map(([id,name,title,,features]) => <a key={id} href={"/explore/"+id+"/"} className="group border-t border-blue-100 py-5">
        <h3 className="flex items-center justify-between font-bold group-hover:text-blue-700">{name}<ArrowRight className="text-blue-600 motion-safe:transition-transform group-hover:translate-x-1" size={17}/></h3>
        <p className="mt-2 text-sm leading-6 text-slate-600">{query ? features.split("|").filter(f=>f.toLowerCase().includes(query)).join(" · ") || title : title}</p>
      </a>)}
    </div>
  </section>;
}
