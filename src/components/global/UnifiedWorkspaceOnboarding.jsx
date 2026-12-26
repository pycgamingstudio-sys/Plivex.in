import { restoreSupply } from "@/lib/setupGuide.mjs";
import SetupConsent from "./SetupConsent";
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
  const [supply,setSupply] = useState(()=>restoreSupply(initial.supply));
  const [sync,setSync] = useState("");
  const [online,setOnline] = useState(navigator.onLine);
  const lock = useRef(false);
  const changed = useRef(false);
  const hi = getLang() === "hi";
  const tr=(en,hindi)=>hi?hindi:en;
  const stepBody=useRef(null);
  const previousStep=useRef(step);
  useEffect(()=>{
    if(previousStep.current===step)return;
    previousStep.current=step;
    const panel=stepBody.current;
    if(!panel)return;
    panel.closest("main")?.scrollTo(0,0);
    if(!panel.contains(document.activeElement)){
      const heading=panel.querySelector("h1");
      if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}
    }
  },[step]);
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
      setTaxType(s.taxType||""); setTaxNumber(s.taxNumber||""); setSupply(restoreSupply(s.supply)); setMarketing(s.marketing===true);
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
    try { sessionStorage.setItem(draftKey, JSON.stringify({ step, businessName, countryCode, localeCode, phone, taxType, taxNumber, workTypes, industryId, supply })); }
    catch { /* Setup remains usable when browser storage is unavailable. */ }
  }, [draftKey, step, businessName, countryCode, localeCode, phone, taxType, taxNumber, workTypes, industryId, supply]);

  // One primary workspace profile: Freelancer OR Business. Optional modules remain configurable later.
  const chooseWorkType = (type) => {
    const next = [type];
    setWorkTypes(next);
  };

  const next = (skipPhone = false) => {
    if(step===2 && countryCode==="IN" && (taxType==="GST" || taxNumber.trim()) && !validGstin(taxNumber)) return setError(hi ? "GSTIN का प्रारूप जाँचें" : "Check the 15-character GSTIN format.");
    setError("");
    if (step === 0 && !country) return setError(tr("Choose the country where your business is based.","वह देश चुनें जहाँ आपका व्यवसाय है।"));
    if (step === 1 && !businessName.trim()) return setError(tr("Please enter your business or professional workspace name.","व्यवसाय या कार्यक्षेत्र का नाम भरें।"));
    if (step === 3 && workTypes.length === 0) return setError(tr("Choose Freelancer or Business to personalize your workspace.","फ्रीलांसर या व्यवसाय चुनें।"));
    milestone(scope, step, "completed");
    if(step===2 && !taxNumber.trim()) milestone(scope,"registration","skipped");
    if (skipPhone) setPhone("");
    checkpoint(user.id,scope,{...snapshot,phone:skipPhone ? "" : phone,step:step+1}).then(()=>setSync(""),e=>setSync(e.message));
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
      await checkpoint(user.id,scope,{...snapshot,consent});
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
    <main className="plivex-onboarding flex h-[100dvh] min-h-0 w-full items-start justify-center overflow-y-auto overscroll-y-contain bg-[#F7FAFF] px-3 py-3 text-slate-900 sm:h-[100dvh] sm:min-h-0 sm:overflow-hidden sm:py-10 sm:grid sm:place-items-center sm:px-5" lang={hi?"hi":"en"} onChangeCapture={()=>{changed.current=true}} onClickCapture={()=>{changed.current=true}}>
      <section className="plivex-onboarding-card mx-auto flex h-auto min-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-visible rounded-[26px] border border-[#E8E7EF] bg-white shadow-[0_24px_80px_rgba(36,20,74,0.10)] sm:overflow-hidden sm:h-[min(780px,calc(100dvh-5rem))] sm:min-h-0">
        <header className="shrink-0 border-b border-slate-100 bg-white px-5 py-5 sm:px-8">
          <div className="flex items-center justify-between gap-3">
            <span className="text-lg font-black tracking-tight text-blue-700">Plivex</span>
            <span className="text-xs font-semibold text-slate-500">{tr("Workspace setup","कार्यक्षेत्र सेटअप")} · {step + 1} / 5</span>
          </div>
          {!online && <p role="alert">{tr("Offline · Reconnect to create your workspace","ऑफ़लाइन हैं। कार्यक्षेत्र बनाने के लिए फिर कनेक्ट करें।")}</p>}
          {sync && <p role="status" className="text-xs">{sync}</p>}
          <div className="mt-4 flex gap-1.5" role="progressbar" aria-label={tr("Setup progress","सेटअप की प्रगति")} aria-valuemin={0} aria-valuemax={5} aria-valuenow={step+1}>
            {STEPS.map((label, index) => <div key={label} className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${index <= step ? "bg-blue-600" : "bg-slate-100"}`} />)}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600"><span>{hi?["देश और क्षेत्र","आपका व्यवसाय","क्षेत्रीय सेटिंग","काम का प्रकार","जाँचें"][step]:STEPS[step]}</span><span>{(step+1)*20}% {tr("complete","पूरा")}</span></div>
        </header>

        <div key={step} ref={stepBody} className="min-h-0 flex-none overflow-visible px-5 py-6 sm:min-h-0 sm:flex-1 sm:overflow-y-auto sm:overscroll-y-contain sm:px-8 sm:py-8 animate-in fade-in slide-in-from-bottom-2 duration-300">
          {step === 0 && <>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><Globe2 className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{tr("Choose your country.","अपना देश चुनें।")}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">{tr("Choose where your business or independent work is based. Plivex will configure your one Workspace for that country.","वह देश चुनें जहाँ से आप काम करते हैं। उसी के अनुसार कार्यक्षेत्र बनेगा।")}</p>
            {user?.workspace_id && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"><strong>Existing Workspace review:</strong> Previous country setting: {getCountryByCode(user?.country_code)?.name || user?.country_code || "not recorded"}. Please select your country again and choose Freelancer or Business. Your account and saved records are being preserved; historical invoice and expense currencies will not be converted. If records have conflicting or unknown currency, Plivex will not relabel them.</div>}
            <div className="mt-5 rounded-2xl border border-blue-100 bg-blue-50/70 p-4 text-sm leading-6 text-blue-950">
              <div className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" /><div><p className="font-semibold">{tr("A quick note before you choose","चुनने से पहले ध्यान दें")}</p><p className="mt-1 text-blue-900/80">{tr("Your country sets your workspace's base currency, regional formats and country-specific settings. Changing it after workspace creation requires a controlled reset or migration and may affect existing records. Please review your selection before continuing.","देश चुनते ही मुद्रा और क्षेत्रीय सेटिंग तय हो जाती हैं। बाद में इन्हें बदलने के लिए डेटा माइग्रेशन की ज़रूरत पड़ सकती है और पुराने रिकॉर्ड प्रभावित हो सकते हैं। आगे बढ़ने से पहले जाँच लें।")}</p></div></div>
            </div>
            <label className="mt-6 flex h-12 items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
              <Search className="h-4 w-4 text-slate-600" /><input value={countrySearch} onChange={(event) => setCountrySearch(event.target.value)} placeholder="Search countries or currency" className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none" aria-label="Search countries" />
            </label>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filteredCountries.map((entry) => {
                const selected = countryCode === entry.code;
                return <button type="button" key={entry.code} onClick={() => { if(countryCode!==entry.code){setTaxType("");setTaxNumber("")} setCountryCode(entry.code); setLocaleCode(entry.locales[0]); }} aria-pressed={selected} className={`group flex min-h-[68px] items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md ${selected ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100 shadow-sm" : "border-slate-200 bg-white"}`}>
                  <span className="text-2xl" aria-hidden="true">{getCountryFlag(entry.code)}</span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-900">{entry.name}</span><span className="mt-0.5 block text-xs text-slate-500">{entry.currencyCode} · {entry.phoneCode}</span></span>{selected && <Check className="h-5 w-5 text-blue-700" />}
                </button>;
              })}
            </div>
            {filteredCountries.length === 0 && <p className="mt-4 text-sm text-slate-500">{tr("No matching country found. Try another search.","देश नहीं मिला। दोबारा खोजें।")}</p>}
            <p className="mt-4 text-xs leading-5 text-slate-600">{tr("Your country selection does not verify tax residency or guarantee local tax compliance.","देश चुनने से टैक्स निवास या स्थानीय टैक्स नियमों के पालन की पुष्टि नहीं होती।")}</p>
          </>}

          {step === 1 && <>
            <label className="mb-3 block font-semibold">{hi?"आप क्या बेचते हैं?":"What do you sell?"}
              <select className="block min-h-11 w-full rounded-xl border bg-white p-2" value={supply} onChange={e=>setSupply(e.target.value)}>
                <option value="both">{hi?"दोनों":"Goods and services"}</option><option value="goods">{hi?"सामान":"Goods"}</option><option value="services">{hi?"सेवाएँ":"Services"}</option>
              </select>
            </label>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><Store className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{tr("Let's set up your workspace.","अपना कार्यक्षेत्र बनाएँ।")}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">{tr("Give your workspace a name. You can add your legal and billing details later.","नाम दर्ज करें। कानूनी और बिलिंग विवरण बाद में जोड़ सकते हैं।")}</p>
            <label className="mt-7 block text-sm font-semibold">{tr("Business or professional name","व्यवसाय या पेशे का नाम")} <span className="text-rose-600">*</span>
              <input autoFocus required maxLength={160} value={businessName} onChange={(event) => setBusinessName(event.target.value)} placeholder="e.g. Sharma Traders" className="mt-2 h-13 w-full rounded-xl border border-slate-200 px-4 text-base outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100" />
            </label>
          </>}

          {step === 2 && country && <>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><MapPin className="h-6 w-6" /></div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">{getCountryFlag(country.code)} {country.name}</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{hi?`${country.name} की सेटिंग जाँचें`:`Your ${country.name} workspace is taking shape.`}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">{tr("We've selected the regional defaults for your workspace. You can review them before setup is complete.","आगे बढ़ने से पहले क्षेत्रीय सेटिंग जाँचें।")}</p>
            <div className="mt-5 rounded-2xl bg-blue-50 p-4 text-blue-900">
              <p className="text-xs font-medium text-blue-800">{tr("Workspace base currency","कार्यक्षेत्र की मुद्रा")}</p><p className="mt-1 text-2xl font-bold">{country.currencyCode}</p><p className="mt-1 text-xs text-blue-800">{tr("Regional format","क्षेत्रीय प्रारूप")}: {localeCode || locales[0]}</p>
            </div>
            <label className="mt-6 block text-sm font-semibold">{tr("Mobile number","मोबाइल नंबर")} <span className="font-normal text-slate-600">{tr("(optional)","(वैकल्पिक)")}</span>
              <span className="mt-2 flex h-12 overflow-hidden rounded-xl border border-slate-200 focus-within:border-blue-500"><span className="flex items-center border-r border-slate-200 bg-slate-50 px-3 text-sm text-slate-500">{phoneCode}</span><input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder={tr("Your mobile number","आपका मोबाइल नंबर")} className="min-w-0 flex-1 px-3 text-base outline-none" /></span>
            </label>
            <p className="mt-2 text-xs text-slate-600">{tr("You can skip this and add a number later in your account settings.","नंबर बाद में अकाउंट सेटिंग में जोड़ सकते हैं।")}</p>
            {locales.length > 1 && <label className="mt-5 block text-sm font-semibold">{tr("Regional number and date format","संख्या और तारीख का प्रारूप")}<select value={localeCode || locales[0]} onChange={(event) => setLocaleCode(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">{locales.map((locale) => <option key={locale} value={locale}>{locale}</option>)}</select></label>}
            <div className="mt-5 grid gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold">{tr("Tax registration type","टैक्स पंजीकरण का प्रकार")} <span className="font-normal text-slate-600">{tr("(optional)","(वैकल्पिक)")}</span>{countryCode==="IN" ? <select aria-label={tr("GST status","जीएसटी स्थिति")} className="mt-2 block min-h-11 w-full rounded-xl border bg-white" value={taxType} onChange={e=>{setTaxType(e.target.value);if(!e.target.value) setTaxNumber("")}}><option value="">{tr("Later / Unregistered","बाद में / पंजीकृत नहीं")}</option><option value="GST">{tr("Registered · verify later","पंजीकृत · बाद में जाँचें")}</option></select> : <input value={taxType} onChange={(event) => setTaxType(event.target.value)} maxLength={32} placeholder="GST / VAT / Sales Tax" className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" />}</label><label className="block text-sm font-semibold">{tr("Tax registration number","टैक्स पंजीकरण संख्या")} <span className="font-normal text-slate-600">{tr("(optional)","(वैकल्पिक)")}</span><input value={taxNumber} onChange={(event) => { if(countryCode==="IN") setTaxType(event.target.value?"GST":"");setTaxNumber(countryCode==="IN"?event.target.value.toUpperCase():event.target.value)}} maxLength={80} placeholder={countryCode==="IN"?tr("GSTIN · format only, verify later","GSTIN · केवल प्रारूप, सत्यापन बाद में"):tr("VAT / GST number","VAT / GST नंबर")} className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm" /></label></div>
          </>}

          {step === 3 && <>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700"><Sparkles className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{tr("What's your work based on?","आप कैसे काम करते हैं?")}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">{tr("Choose one primary profile. Plivex will arrange your Workspace cards automatically; you can add more tools later through More Features.","मुख्य प्रोफ़ाइल चुनें। डैशबोर्ड उसी के अनुसार बनेगा। अतिरिक्त टूल बाद में जोड़ सकते हैं।")}</p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => chooseWorkType("freelancer")} aria-pressed={workTypes.includes("freelancer")} className={`rounded-2xl border p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${workTypes.includes("freelancer") ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100" : "border-slate-200 hover:border-blue-200"}`}><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><UserRound className="h-5 w-5" /></span><span className="mt-4 block text-base font-bold">{tr("Freelancer","फ्रीलांसर")}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{tr("For independent professionals and service providers managing clients, quotations, expenses and follow-ups.","स्वतंत्र रूप से ग्राहकों, कोटेशन और खर्चों का हिसाब रखने के लिए।")}</span>{workTypes.includes("freelancer") && <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-700"><Check className="h-4 w-4" />{tr("Selected","चुना गया")}</span>}</button>
              <button type="button" onClick={() => chooseWorkType("business")} aria-pressed={workTypes.includes("business")} className={`rounded-2xl border p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${workTypes.includes("business") ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100" : "border-slate-200 hover:border-blue-200"}`}><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><Building2 className="h-5 w-5" /></span><span className="mt-4 block text-base font-bold">{tr("Business","व्यवसाय")}</span><span className="mt-1 block text-xs leading-5 text-slate-500">{tr("For shops and growing teams that manage sales, purchases, stock, warehouses and operations.","दुकानों और टीमों के लिए जो बिक्री, खरीद, स्टॉक और गोदाम सँभालती हैं।")}</span>{workTypes.includes("business") && <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-700"><Check className="h-4 w-4" />{tr("Selected","चुना गया")}</span>}</button>
            </div>
            {workTypes[0] === "business" && <label className="mt-5 block text-sm font-semibold">{tr("Industry template","उद्योग टेम्पलेट")}
              <select className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" value={industryId} onChange={(event) => setIndustryId(event.target.value)}>
                <option value="">{tr("General business · Other","सामान्य व्यवसाय · अन्य")}</option>
                {WORKSPACE_INDUSTRY_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}
              </select>
              {industry && <span className="mt-2 block text-xs font-normal text-slate-500">{industry.description}</span>}
            </label>}
            <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">{tr("Freelancer keeps the dashboard focused on client work, invoices and everyday tools. Stock Inventory, Team Members and other modules remain available in More Features. General business enables all standard modules. Choose an industry template to start with the tools for your workflow.","फ्रीलांसर में ग्राहक और बिल के टूल पहले दिखते हैं। स्टॉक और टीम के टूल बाद में जोड़ सकते हैं। सामान्य व्यवसाय में सभी मानक टूल मिलते हैं। उद्योग का टेम्पलेट चुनकर संबंधित टूल से शुरुआत करें।")}</p>
          </>}

          {step === 4 && <>
            <SetupConsent hi={hi} consent={consent} setConsent={setConsent} marketing={marketing} setMarketing={setMarketing}/>
            <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><Check className="h-6 w-6" /></div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{tr("Your workspace is ready to be created.","आपका कार्यक्षेत्र बनने के लिए तैयार है।")}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">{tr("Review your details. Plivex will configure your dashboard and regional settings after you confirm.","जानकारी जाँचें। पुष्टि के बाद डैशबोर्ड और क्षेत्रीय सेटिंग लागू होंगी।")}</p>
            <dl className="mt-6 divide-y divide-slate-100 rounded-2xl border border-slate-200 px-4">
              {[
                [tr("Workspace","कार्यक्षेत्र"), businessName], [tr("Country","देश"), country ? `${getCountryFlag(country.code)} ${country.name}` : "Not selected"],
                [tr("Base currency","मुद्रा"), country?.currencyCode || "—"], [tr("Work type","काम का प्रकार"), workTypes.map((type) => type === "freelancer" ? "Freelancer" : "Business").join(" + ")],
                ...(industry ? [[tr("Industry template","उद्योग टेम्पलेट"), industry.name]] : []),
                [tr("Mobile","मोबाइल"), phone.trim() || tr("Skipped","बाद में")],
                [tr("Tax registration","टैक्स पंजीकरण"), taxType || taxNumber ? [taxType, taxNumber].filter(Boolean).join(" · ") : "Not provided"],
              ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-3 text-sm"><dt className="text-slate-500">{label}</dt><dd className="max-w-[62%] break-words text-right font-semibold text-slate-900">{value}</dd></div>)}
            </dl>
          </>}
          {error && <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8">
          <button type="button" onClick={() => { setError(""); setStep((value) => Math.max(0, value - 1)); }} disabled={step === 0 || loading} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4" />{tr("Back","पीछे")}</button>
          {step === 2 && <button type="button" onClick={() => next(true)} disabled={loading} className="min-h-11 rounded-xl px-3 text-xs font-semibold text-slate-500 transition hover:bg-slate-50">{tr("Skip mobile number","नंबर बाद में")}</button>}
          {step < 4 ? <button type="button" onClick={() => next()} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-6 text-sm font-bold text-white shadow-md shadow-blue-200 transition hover:-translate-y-0.5 hover:bg-blue-800 disabled:opacity-60">{tr("Continue","आगे बढ़ें")}<ChevronRight className="h-4 w-4" /></button> : <button type="button" onClick={createWorkspace} disabled={loading || !country || !workTypes.length || !consent || !online} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-6 text-sm font-bold text-white shadow-md shadow-blue-200 transition hover:-translate-y-0.5 hover:bg-blue-800 disabled:opacity-60">{loading ? tr("Creating workspace…","कार्यक्षेत्र बन रहा है…") : tr("Create my workspace","मेरा कार्यक्षेत्र बनाएँ")}<Sparkles className="h-4 w-4" /></button>}
        </footer>
      </section>
    </main>
  );
}
