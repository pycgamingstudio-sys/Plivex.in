import { createContext, useCallback, useContext, useState } from "react";

const BrandedDialogContext = createContext(null);

export function BrandedDialogProvider({ children }) {
  const [request, setRequest] = useState(null);
  const [value, setValue] = useState("");

  const ask = useCallback((type, message, options = {}) => new Promise(resolve => {
    setValue(options.defaultValue || "");
    setRequest({ type, message, title: options.title || (type === "prompt" ? "Enter a value" : "Please confirm"), confirmLabel: options.confirmLabel || (type === "prompt" ? "Save" : "Confirm"), placeholder: options.placeholder || "", destructive: Boolean(options.destructive), required: options.required !== false, resolve });
  }), []);

  const confirm = useCallback((message, options) => ask("confirm", message, options), [ask]);
  const prompt = useCallback((message, options) => ask("prompt", message, options), [ask]);

  const settle = useCallback(result => {
    const current = request;
    setRequest(null);
    if (current?.resolve) current.resolve(result);
  }, [request]);

  return (
    <BrandedDialogContext.Provider value={{ confirm, prompt }}>
      {children}
      {request && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={event => { if (event.target === event.currentTarget) settle(request.type === "prompt" ? null : false); }}>
          <form role="dialog" aria-modal="true" aria-labelledby="plivex-dialog-title" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl" onSubmit={event => { event.preventDefault(); if (request.type === "prompt") { if (request.required && !value.trim()) return; settle(value); } else settle(true); }}>
            <h2 id="plivex-dialog-title" className="text-base font-bold text-slate-900">{request.title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">{request.message}</p>
            {request.type === "prompt" && <input autoFocus value={value} onChange={event => setValue(event.target.value)} placeholder={request.placeholder} className="mt-4 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700" onClick={() => settle(request.type === "prompt" ? null : false)}>Cancel</button>
              <button type="submit" className={"min-h-10 rounded-lg px-3 text-sm font-semibold text-white "+(request.destructive ? "bg-rose-600 hover:bg-rose-700" : "bg-[#1749D8] hover:bg-[#123BB0]")}>{request.confirmLabel}</button>
            </div>
          </form>
        </div>
      )}
    </BrandedDialogContext.Provider>
  );
}

export function useBrandedDialog() {
  const context = useContext(BrandedDialogContext);
  if (!context) throw new Error("useBrandedDialog must be used inside BrandedDialogProvider");
  return context;
}
