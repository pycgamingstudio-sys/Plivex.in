export default function SetupConsent({hi, consent, setConsent, marketing, setMarketing}) {
  return <fieldset className="min-w-0">
    <legend className="sr-only">{hi?"सहमति":"Consent"}</legend>
            <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{hi?"बनाने के बाद देश और मुद्रा तय रहेंगे।":"Country and base currency are fixed at creation."}</p>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 shrink-0 accent-[#1749D8]" required checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>{hi?"मैं सहमत हूँ":"I agree to the"} <a target="_blank" rel="noreferrer" href="/terms-of-service" className="underline">{hi?"शर्तें":"Terms"}</a> &amp; <a target="_blank" rel="noreferrer" href="/privacy-policy" className="underline">{hi?"गोपनीयता नीति":"Privacy Policy"}</a></span></label>
            <label className="mb-4 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 shrink-0 accent-[#1749D8]" checked={marketing} onChange={e=>setMarketing(e.target.checked)}/>{hi?"ऑफर की ईमेल पाएँ (वैकल्पिक)":"Email me offers (optional)"}</label>
  </fieldset>
}
