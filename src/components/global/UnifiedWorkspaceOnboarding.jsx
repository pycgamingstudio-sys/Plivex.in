import { checkpoint, milestone, restore, validGstin } from "@/lib/setupProgress";
import { getLang } from "@/lib/i18n";
import { useEffect, useRef, useMemo, useState } from "react";
import { backend as db, supabase, setRuntimeEdition } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { COUNTRY_REGISTRY, getCountryByCode, getCountryFlag } from "@/global/countries/country-registry.js";
import { WORKSPACE_INDUSTRY_TEMPLATES } from "@/lib/workspace-industry-templates.js";
import { getSuggestedWorkspaceFeatures } from "@/lib/workspaceFeatures";
import { Check, ChevronLeft, ChevronRight, Globe2, MapPin, Search, Sparkles, Store, UserRound, Building2, ShieldCheck } from "lucide-react";

const DRAFT_KEY = "plivex:workspace-onboarding:draft";
function readDraft(key) { try { return JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { return {}; } }
const STEPS = ["Country & region", "Your business", "A local welcome", "Your work", "Review"];

export default function UnifiedWorkspaceOnboarding() {
  const { user } = useAuth();
  const draftKey = `${DRAFT_KEY}:${user?.id || "unknown"}`;
  const initial = useMemo(() => {
    const draft = readDraft(draftKey);
    try {
      const pending = JSON.parse(window.localStorage.getItem("plivex.signup.region") || "null");
      const pendingCountry = COUNTRY_REGISTRY.find((entry) => entry.code === String(pending?.countryCode || "").trim().toUpperCase());
      if (pendingCountry) return { ...draft, countryCode: pendingCountry.code, localeCode: pending.localeCode || pendingCountry.locales?.[0] || "" };
    } catch { /* Ignore malformed signup context and retain the saved draft. */ }
    return draft;
  }, [draftKey]);
  const [step, setStep] = useState(() => Math.min(4, Math.max(0, Number(initial.step) || 0)));
  const [businessName, setBusinessName] = useState(() => initial.businessName || "");
  const [countryCode, setCountryCode] = useState(() => initial.countryCode || "");
  const [localeCode, setLocaleCode] = useState(() => initial.localeCode || "");
  const [phone, setPhone] = useState(() => initial.phone || "");
  const [taxType, setTaxType] = useState(() => initial.taxType || "");
  const [taxNumber, setTaxNumber] = useState(() => initial.taxNumber || "");
  const [workTypes, setWorkTypes] = useState(() => Array.isArray(initial.workTypes) ? initial.workTypes : []);
  const [industryId, setIndustryId] = useState(() => initial.industryId || "");
  const industry = workTypes[0] === "business" ? WORKSPACE_INDUSTRY_TEMPLATES.find(entry => entry.id === industryId) : null;
  const [countrySearch, setCountrySearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [consent,setConsent] = useState(false);
  const [marketing,setMarketing] = useState(false);
  const [supply,setSupply] = useState("both");
  const [sync,setSync] = useState("");
  const [online,setOnline] = useState(navigator.onLine);
  const lock = useRef(false);
  const changed = useRef(false);
  const hi = getLang() === "hi";
  const scope = "new:" + (user?.workspace_id || "primary");
  const snapshot = {step,businessName,countryCode,localeCode,phone,taxType,taxNumber,workTypes,industryId,marketing,supply};
  useEffect(()=>{
    let active=true;
    const update=()=>setOnline(navigator.onLine);
    window.addEventListener("online",update);
    window.addEventListener("offline",update);
    if(user?.id) restore(user.id,scope).then(s=>{
      if(!active || changed.current || s.created || !s.countryCode) return;
      setStep(Number.isInteger(s.step) ? Math.min(4,Math.max(0,s.step)) : 0);
      setCountryCode(s.countryCode); setLocaleCode(s.localeCode||""); setBusinessName(s.businessName||"");
      setPhone(s.phone||""); setIndustryId(s.industryId||""); setWorkTypes(Array.isArray(s.workTypes)?s.workTypes:[]);
      setTaxType(s.taxType||""); setTaxNumber(s.taxNumber||""); setSupply(s.supply||"both"); setMarketing(s.marketing===true);
    }).catch(()=>{if(active) setSync("Progress is local until sync is available.")});
    return ()=>{active=false;window.removeEventListener("online",update);window.removeEventListener("offline",update)};
  },[scope,user?.id]);
  useEffect(()=>{if(user?.id) milestone(scope,step,"viewed")},[scope,step,user?.id]);
  const country = useMemo(() => getCountryByCode(countryCode), [countryCode]);
  const locales = country?.locales || [];
  const phoneCode = country?.phoneCode || "";
  const filteredCountries = useMemo(() => COUNTRY_REGISTRY.filter((item) =>
    `${item.name} ${item.code} ${item.currencyCode}`.toLowerCase().includes(countrySearch.trim().toLowerCase())
  ), [countrySearch]);

  useEffect(() => {
    try { sessionStorage.setItem(draftKey, JSON.stringify({ step, businessName, countryCode, localeCode, phone, taxType, taxNumber, workTypes, industryId })); }
    catch { /* Setup remains usable when browser storage is unavailable. */ }
  }, [draftKey, step, businessName, countryCode, localeCode, phone, taxType, taxNumber, workTypes, industryId]);

  // One primary workspace profile: Freelancer OR Business. Optional modules remain configurable later.
  const chooseWorkType = (type) => {
    const next = [type];
    setWorkTypes(next);
  };

  const next = () => {
    if(step===2 && countryCode==="IN" && (taxType==="GST" || taxNumber.trim()) && !validGstin(taxNumber)) return setError(hi ? "GSTIN का प्रारूप जाँचें" : "Check the 15-character GSTIN format.");
    setError("");
    if (step === 0 && !country) return setError("Choose the country where your business is based.");
    if (step === 1 && !businessName.trim()) return setError("Please enter your business or professional workspace name.");
    if (step === 3 && workTypes.length === 0) return setError("Choose Freelancer or Business to personalize your workspace.");
    milestone(scope, step, "completed");
    if(step===2 && !taxNumber.trim()) milestone(scope,"registration","skipped");
    checkpoint(user.id,scope,{...snapshot,step:step+1}).then(()=>setSync(""),e=>setSync(e.message));
    setStep((value) => Math.min(4, value + 1));
  };

  const createWorkspace = async () => {
    if(lock.current || !online || !consent) return;
    if(countryCode==="IN" && taxNumber.trim() && !validGstin(taxNumber)) return setError("Check GSTIN before continuing.");
    if (!businessName.trim() || !country || !locales.includes(localeCode || locales[0]) || workTypes.length === 0) {
      setError("Please complete the required details before creating your workspace."); return;
    }
    lock.current=true;
    setLoading(true); setError("");
    try {
      await checkpoint(user.id,scope,{...snapshot,consent}).catch(e=>setSync(e.message));
      const selectedLocale = localeCode || locales[0];
      const { data: current } = await supabase.auth.getUser();
      if (!current?.user) throw new Error("Your sign-in session expired. Please sign in again.");
      // One canonical workspace provisioning endpoint receives the explicit choices.
      // No country, work type, feature selection or phone value is inferred from auth metadata.
      const result = await db.functions.invoke("ensureOwnerRole", {
        countryCode: country.code,
        localeCode: selectedLocale,
        businessName: businessName.trim(),
        businessType: workTypes[0],
        optionalFeatures: industry?.optionalFeatures ?? getSuggestedWorkspaceFeatures(workTypes),
        phone: phone.trim() || null,
      });
      if (!result?.data?.ok) throw new Error(result?.data?.error || "Your workspace could not be created.");
      setRuntimeEdition("india");
      // Phase 4 hook: provisioning will own the trial after the explicit billing gate.
      milestone(scope,4,"completed");
      await checkpoint(user.id,scope,{created:true,consent,marketing,supply,industryId}).catch(e=>setSync(e.message));

      if (taxType.trim() || taxNumber.trim()) {
        try {
          const taxResult = await db.functions.invoke("workspaceRecords", {
            table: "business_profile", action: "upsert",
            values: {
              tax_registration_type: taxType.trim() || null,
              tax_registration_number: taxNumber.trim() || null,
              tax_registration_status: taxNumber.trim() ? "pending" : "unregistered",
            },
          });
          if (taxResult?.error || !taxResult?.data?.record) throw taxResult?.error || new Error("Tax profile save was not confirmed.");
        } catch {
          setError("Your workspace is ready, but the optional tax details were not saved. You can add them later in Business Profile.");
          setLoading(false);
          return;
        }
      }
      try { window.localStorage.removeItem("plivex.signup.region"); sessionStorage.removeItem(draftKey); } catch { /* best effort */ }
      window.location.reload();
    } catch (submitError) {
      setError(submitError?.message || "Workspace setup could not be completed. Your account remains safe; please retry.");
      setLoading(false);
    } finally { lock.current=false; }
  };

  return (
    <main onChangeCapture={()=>{changed.current=true}} onClickCapture={()=>{changed.current=true}} className="plivex-onboarding flex h-[100dvh] min-h-0 w-full items-start justify-center overflow-y-auto overscroll-y-contain bg-[#F8F7FC] px-3 py-3 text-slate-900 sm:h-[100dvh] sm:min-h-0 sm:overflow-hidden sm:py-10 sm:grid sm:place-items-center sm:px-5">
      <section className="plivex-onboarding-card mx-auto flex h-auto min-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-visible rounded-[26px] border border-[#E8E7EF] bg-white shadow-[0_24px_80px_rgba(36,20,74,0.10)] sm:overflow-hidden sm:h-[min(780px,calc(100dvh-5rem))] sm:min-h-0">
        <header className="shrink-0 border-b border-slate-100 bg-gradient-to-r from-white via-[#F5F8FF] to-blue-50/50 px-5 py-5 sm:px-8">
          <div className="flex items-center justify-between gap-3">
            <span className="text-lg font-black tracking-tight text-blue-700">Plivex</span>
            <span className="text-xs font-semibold text-slate-500">Workspace setup · {step + 1} of 5</span>
          </div>
          {!online && <p role="alert">Offline · Reconnect to create your workspace</p>}
          {sync && <p role="status" className="text-xs">{sync}</p>}
          <div className="mt-4 flex gap-1.5" aria-label="Setup progress">
            {STEPS.map((label, index) => <div key={label} className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${index <= step ? "bg-blue-600" : "bg-slate-100"}`} />)}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400"><span>{STEPS[step]}</span><span>{[20, 30, 55, 80, 100][step]}% complete</span></div>
        </header>

        <div key={step} className="min-h-0 flex-none overflow-visible px-5 py-6 sm:min-h-0 sm:flex-1 sm:overflow-y-auto sm:overscroll-y-contain sm:px-8 sm:py-8 animate-in fade-in slide-in-from-bottom-2 duration-300">
          {step === 0 && <>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><Globe2 className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Choose your country.</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">Choose where your business or independent work is based. Plivex will configure your one Workspace for that country.</p>
            {user?.workspace_id && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><strong>Existing Workspace review:</strong> Previous country setting: {getCountryByCode(user?.country_code)?.name || user?.country_code || "not recorded"}. Please select your country again and choose Freelancer or Business. Your account and saved records are being preserved; historical invoice and expense currencies will not be converted. If records have conflicting or unknown currency, Plivex will not relabel them.</div>}
            <div className="mt-5 rounded-2xl border border-blue-100 bg-blue-50/70 p-4 text-sm leading-6 text-blue-950">
              <div className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" /><div><p className="font-semibold">A quick note before you choose</p><p className="mt-1 text-blue-900/80">Your country sets your workspace's base currency, regional formats and country-specific settings. Changing it after workspace creation requires a controlled reset or migration and may affect existing records. Please review your selection before continuing.</p></div></div>
            </div>
            <label className="mt-6 flex h-12 items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
              <Search className="h-4 w-4 text-slate-400" /><input value={countrySearch} onChange={(event) => setCountrySearch(event.target.value)} placeholder="Search countries or currency" className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none" aria-label="Search countries" />
            </label>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filteredCountries.map((entry) => {
                const selected = countryCode === entry.code;
                return <button type="button" key={entry.code} onClick={() => { if(countryCode!==entry.code){setTaxType("");setTaxNumber("")} setCountryCode(entry.code); setLocaleCode(entry.locales[0]); }} aria-pressed={selected} className={`group flex min-h-[68px] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md ${selected ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100 shadow-sm" : "border-slate-200 bg-white"}`}>
                  <span className="text-2xl" aria-hidden="true">{getCountryFlag(entry.code)}</span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-900">{entry.name}</span><span className="mt-0.5 block text-xs text-slate-500">{entry.currencyCode} · {entry.phoneCode}</span></span>{selected && <Check className="h-5 w-5 text-blue-700" />}
                </button>;
              })}
            </div>
            {filteredCountries.length === 0 && <p className="mt-4 text-sm text-slate-500">No matching country found. Try another search.</p>}
            <p className="mt-4 text-xs leading-5 text-slate-400">Your country selection does not verify tax residency or guarantee local tax compliance.</p>
          </>}

          {step === 1 && <>
            <label className="mb-3 block font-semibold">{hi?"आप क्या बेचते हैं?":"What do you sell?"}
              <select className="block min-h-11 w-full rounded-xl border bg-white p-2" value={supply} onChange={e=>setSupply(e.target.value)}>
                <option value="both">{hi?"दोनों":"Goods and services"}</option><option value="goods">{hi?"सामान":"Goods"}</option><option value="services">{hi?"सेवाएँ":"Services"}</option>
              </select>
            </label>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><Store className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Let's set up your workspace.</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">Give your workspace a name. You can add your legal and billing details later.</p>
            <label className="mt-7 block text-sm font-semibold">Business or professional name <span className="text-rose-600">*</span>
              <input autoFocus required maxLength={160} value={businessName} onChange={(event) => setBusinessName(event.target.value)} placeholder="e.g. Sharma Traders" className="mt-2 h-13 w-full rounded-xl border border-slate-200 px-4 text-base outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100" />
            </label>
          </>}

          {step === 2 && country && <>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><MapPin className="h-6 w-6" /></div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">{getCountryFlag(country.code)} {country.name}</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Your {country.name} workspace is taking shape.</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">We've selected the regional defaults for your workspace. You can review them before setup is complete.</p>
            <div className="mt-5 rounded-2xl bg-blue-50 p-4 text-blue-900">
              <p className="text-xs font-medium text-blue-800">Workspace base currency</p><p className="mt-1 text-2xl font-bold">{country.currencyCode}</p><p className="mt-1 text-xs text-blue-800">Regional format: {localeCode || locales[0]}</p>
            </div>
            <label className="mt-6 block text-sm font-semibold">Mobile number <span className="font-normal text-slate-400">(optional)</span>
              <span className="mt-2 flex h-12 overflow-hidden rounded-xl border border-slate-200 focus-within:border-blue-500"><span className="flex items-center border-r border-slate-200 bg-slate-50 px-3 text-sm text-slate-500">{phoneCode}</span><input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Your mobile number" className="min-w-0 flex-1 px-3 text-base outline-none" /></span>
            </label>
            <p className="mt-2 text-xs text-slate-400">You can skip this and add a number later in your account settings.</p>
            {locales.length > 1 && <label className="mt-5 block text-sm font-semibold">Regional number and date format<select value={localeCode || locales[0]} onChange={(event) => setLocaleCode(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">{locales.map((locale) => <option key={locale} value={locale}>{locale}</option>)}</select></label>}
            <div className="mt-5 grid gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold">Tax registration type <span className="font-normal text-slate-400">(optional)</span>{countryCode==="IN" ? <select aria-label="GST status" className="mt-2 block min-h-11 w-full rounded-xl border bg-white" value={taxType} onChange={e=>{setTaxType(e.target.value);if(!e.target.value) setTaxNumber("")}}><option value="">Later / Unregistered</option><option value="GST">Registered · verify later</option></select> : <input value={taxType} onChange={(event) => setTaxType(event.target.value)} maxLength={32} placeholder="GST / VAT / Sales Tax" className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" />}</label><label className="block text-sm font-semibold">Tax registration number <span className="font-normal text-slate-400">(optional)</span><input value={taxNumber} onChange={(event) => { if(countryCode==="IN") setTaxType(event.target.value?"GST":"");setTaxNumber(countryCode==="IN"?event.target.value.toUpperCase():event.target.value)}} maxLength={80} placeholder={countryCode==="IN"?"GSTIN · format only, verify later":"VAT / GST number"} className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label></div>
          </>}

          {step === 3 && <>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><Sparkles className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">What's your work based on?</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">Choose one primary profile. Plivex will arrange your Workspace cards automatically; you can add more tools later through More Features.</p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => chooseWorkType("freelancer")} aria-pressed={workTypes.includes("freelancer")} className={`rounded-2xl border p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${workTypes.includes("freelancer") ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100" : "border-slate-200 hover:border-blue-200"}`}><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><UserRound className="h-5 w-5" /></span><span className="mt-4 block text-base font-bold">Freelancer</span><span className="mt-1 block text-xs leading-5 text-slate-500">For independent professionals and service providers managing clients, quotations, expenses and follow-ups.</span>{workTypes.includes("freelancer") && <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-700"><Check className="h-4 w-4" />Selected</span>}</button>
              <button type="button" onClick={() => chooseWorkType("business")} aria-pressed={workTypes.includes("business")} className={`rounded-2xl border p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${workTypes.includes("business") ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100" : "border-slate-200 hover:border-blue-200"}`}><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><Building2 className="h-5 w-5" /></span><span className="mt-4 block text-base font-bold">Business</span><span className="mt-1 block text-xs leading-5 text-slate-500">For shops and growing teams that manage sales, purchases, stock, warehouses and operations.</span>{workTypes.includes("business") && <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-700"><Check className="h-4 w-4" />Selected</span>}</button>
            </div>
            {workTypes[0] === "business" && <label className="mt-5 block text-sm font-semibold">Industry template
              <select className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={industryId} onChange={(event) => setIndustryId(event.target.value)}>
                <option value="">General business · Other</option>
                {WORKSPACE_INDUSTRY_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}
              </select>
              {industry && <span className="mt-2 block text-xs font-normal text-slate-500">{industry.description}</span>}
            </label>}
            <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">Freelancer keeps the dashboard focused on client work, invoices and everyday tools. Stock Inventory, Team Members and other modules remain available in More Features. General business enables all standard modules. Choose an industry template to start with the tools for your workflow.</p>
          </>}

          {step === 4 && <>
            <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{hi?"बनाने के बाद देश और मुद्रा तय रहेंगे।":"Country and base currency are fixed at creation."}</p>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>{hi?"मैं सहमत हूँ":"I agree to the"} <a target="_blank" rel="noreferrer" href="/terms-of-service" className="underline">Terms</a> &amp; <a target="_blank" rel="noreferrer" href="/privacy-policy" className="underline">Privacy Policy</a></span></label>
            <label className="mb-4 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={marketing} onChange={e=>setMarketing(e.target.checked)}/>{hi?"ऑफर की ईमेल पाएँ (वैकल्पिक)":"Email me offers (optional)"}</label>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><Check className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your workspace is ready to be created.</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">Review your details. Plivex will configure your dashboard and regional settings after you confirm.</p>
            <dl className="mt-6 divide-y divide-slate-100 rounded-2xl border border-slate-200 px-4">
              {[
                ["Workspace", businessName], ["Country", country ? `${getCountryFlag(country.code)} ${country.name}` : "Not selected"],
                ["Base currency", country?.currencyCode || "—"], ["Work type", workTypes.map((type) => type === "freelancer" ? "Freelancer" : "Business").join(" + ")],
                ...(industry ? [["Industry template", industry.name]] : []),
                ["Mobile", phone.trim() || "Skipped"],
                ["Tax registration", taxType || taxNumber ? [taxType, taxNumber].filter(Boolean).join(" · ") : "Not provided"],
              ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-3 text-sm"><dt className="text-slate-500">{label}</dt><dd className="max-w-[62%] break-words text-right font-semibold text-slate-900">{value}</dd></div>)}
            </dl>
          </>}
          {error && <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8">
          <button type="button" onClick={() => { setError(""); setStep((value) => Math.max(0, value - 1)); }} disabled={step === 0 || loading} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4" />Back</button>
          {step === 2 && <button type="button" onClick={() => { setPhone(""); setError(""); }} disabled={loading} className="min-h-11 rounded-xl px-3 text-xs font-semibold text-slate-500 transition hover:bg-slate-50">Skip mobile number</button>}
          {step < 4 ? <button type="button" onClick={next} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-6 text-sm font-bold text-white shadow-md shadow-blue-200 transition hover:-translate-y-0.5 hover:bg-blue-800 disabled:opacity-60">Continue<ChevronRight className="h-4 w-4" /></button> : <button type="button" onClick={createWorkspace} disabled={loading || !country || !workTypes.length || !consent || !online} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-6 text-sm font-bold text-white shadow-md shadow-blue-200 transition hover:-translate-y-0.5 hover:bg-blue-800 disabled:opacity-60">{loading ? "Creating workspace…" : "Create my workspace"}<Sparkles className="h-4 w-4" /></button>}
        </footer>
      </section>
    </main>
  );
}
