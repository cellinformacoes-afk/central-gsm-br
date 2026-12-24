"use client";
import { useState } from "react";
import { COUNTRIES, getCountry, getDocType, docTypesFor } from "@/lib/utils/countries";

const inputCls =
  "w-full bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-5 text-white placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-medium";
const labelCls = "text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1";

/** Máscara do telefone: (00) 00000-0000 no Brasil; nos outros países só números/espaços. */
export function maskPhone(countryCode: string, value: string) {
  if (countryCode !== "BR") return value.replace(/[^\d\s-]/g, "").slice(0, 20);
  let d = value.replace(/\D/g, "");
  if (d.length > 11) d = d.slice(0, 11);
  if (d.length > 10) return d.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3");
  if (d.length > 6) return d.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3");
  if (d.length > 2) return d.replace(/(\d{2})(\d{0,5})/, "($1) $2");
  if (d.length > 0) return d.replace(/(\d{0,2})/, "($1");
  return d;
}

/** Máscara do documento: CPF 000.000.000-00; outros documentos letras/números. */
export function maskDocument(docTypeId: string, value: string) {
  if (docTypeId !== "CPF") return value.toUpperCase().replace(/[^A-Z0-9Ñ.\-\s]/g, "").slice(0, 24);
  let v = value.replace(/\D/g, "").slice(0, 11);
  if (v.length > 9) v = v.replace(/(\d{3})(\d{3})(\d{3})(\d{1,2})/, "$1.$2.$3-$4");
  else if (v.length > 6) v = v.replace(/(\d{3})(\d{3})(\d{1,3})/, "$1.$2.$3");
  else if (v.length > 3) v = v.replace(/(\d{3})(\d{1,3})/, "$1.$2");
  return v;
}

/** Telefone / WhatsApp com botão de país (bandeira + DDI) que abre a lista de países. */
export function PhoneField({
  countryCode, onCountryChange, phone, onPhoneChange, customDial, onCustomDialChange,
}: {
  countryCode: string;
  onCountryChange: (code: string) => void;
  phone: string;
  onPhoneChange: (v: string) => void;
  customDial: string;
  onCustomDialChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const country = getCountry(countryCode);

  return (
    <div className="space-y-2">
      <label className={labelCls}>Telefone / WhatsApp <span className="text-red-400">*</span></label>
      <div className="relative flex gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`shrink-0 flex items-center gap-1.5 bg-[#0f172a] border rounded-xl px-3 text-white font-bold text-sm transition-all ${open ? "border-[#00D2AD]" : "border-[#334155] hover:border-gray-500"}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          title="Escolher o país"
        >
          <span className="text-base leading-none">{country.flag}</span>
          {country.code === "XX" ? (customDial || "+?") : `+${country.dial}`}
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
        </button>
        {country.code === "XX" && (
          <input
            type="tel"
            required
            value={customDial}
            onChange={(e) => onCustomDialChange("+" + e.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="+00"
            inputMode="tel"
            aria-label="Código do país"
            className="w-20 shrink-0 bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-2 text-white text-center placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-bold"
          />
        )}
        <input
          type="tel"
          required
          value={phone}
          onChange={(e) => onPhoneChange(maskPhone(country.code, e.target.value))}
          placeholder={country.phonePlaceholder}
          inputMode="tel"
          autoComplete="tel-national"
          className={`${inputCls} min-w-0`}
        />

        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden />
            <div className="absolute left-0 top-full mt-2 z-50 w-full max-w-[320px] bg-[#0f172a] border border-[#334155] rounded-2xl shadow-2xl overflow-hidden" role="listbox">
              <div className="p-2 border-b border-[#334155]">
                <input
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar país ou código..."
                  className="w-full bg-[#1e293b] border border-[#334155] rounded-lg py-2 px-3 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-[#00D2AD]"
                />
              </div>
              <div className="max-h-64 overflow-y-auto py-1">
                {COUNTRIES.filter((c) => {
                  const q = search.trim().toLowerCase().replace("+", "");
                  if (!q) return true;
                  return c.name.toLowerCase().includes(q) || (!!c.dial && c.dial.startsWith(q));
                }).map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    role="option"
                    aria-selected={c.code === country.code}
                    onClick={() => { onCountryChange(c.code); setOpen(false); setSearch(""); }}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${c.code === country.code ? "bg-[#00D2AD]/10 text-[#00D2AD]" : "text-gray-200 hover:bg-white/5"}`}
                  >
                    <span className="text-lg leading-none">{c.flag}</span>
                    <span className="flex-1 font-medium">{c.name}</span>
                    <span className="font-bold text-gray-400">{c.dial ? `+${c.dial}` : "outro código"}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Tipo de documento (fechado: mostra só o escolhido; clica em "trocar" e abre as opções) + campo do número. */
export function DocumentField({
  countryCode, docTypeId, onDocTypeChange, value, onChange,
}: {
  countryCode: string;
  docTypeId: string;
  onDocTypeChange: (id: string) => void;
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const docType = getDocType(docTypeId);
  const options = docTypesFor(countryCode);
  const isCPF = docType.id === "CPF";

  return (
    <>
      <div className="space-y-2">
        <label className={labelCls}>Tipo de documento <span className="text-red-400">*</span></label>
        {!open ? (
          <button
            type="button"
            onClick={() => options.length > 1 && setOpen(true)}
            className={`flex items-center gap-2 rounded-full border border-[#00D2AD] bg-[#00D2AD]/10 text-white px-3.5 py-2 text-xs font-bold transition-all ${options.length > 1 ? "cursor-pointer hover:bg-[#00D2AD]/20" : "cursor-default"}`}
            title={options.length > 1 ? "Trocar o tipo de documento" : undefined}
          >
            <span className="w-4 h-4 rounded-full border-2 border-[#00D2AD] flex items-center justify-center shrink-0">
              <span className="w-2 h-2 rounded-full bg-[#00D2AD]" />
            </span>
            {docType.label}
            {options.length > 1 && <span className="ml-1 text-[10px] font-black uppercase tracking-widest text-[#00D2AD]">trocar ▾</span>}
          </button>
        ) : (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de documento">
            {options.map((d) => {
              const selected = d.id === docType.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => { if (!selected) onDocTypeChange(d.id); setOpen(false); }}
                  className={`flex items-center gap-2 select-none rounded-full border px-3.5 py-2 text-xs font-bold transition-all ${selected ? "border-[#00D2AD] bg-[#00D2AD]/10 text-white" : "border-[#334155] bg-[#1e293b] text-gray-400 hover:text-white hover:border-gray-500"}`}
                >
                  <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? "border-[#00D2AD]" : "border-gray-500"}`}>
                    {selected && <span className="w-2 h-2 rounded-full bg-[#00D2AD]" />}
                  </span>
                  {d.label}
                </button>
              );
            })}
          </div>
        )}
        {countryCode === "BR" && <p className="text-[11px] text-gray-500 ml-1">Telefone do Brasil (+55): o documento é o CPF.</p>}
      </div>

      <div className="space-y-2">
        <label className={labelCls}>{docType.label} <span className="text-red-400">*</span></label>
        <input
          type="text"
          required
          value={value}
          onChange={(e) => onChange(maskDocument(docType.id, e.target.value))}
          placeholder={docType.placeholder}
          inputMode={isCPF ? "numeric" : "text"}
          autoCapitalize="characters"
          className={inputCls}
        />
        <p className="text-[11px] text-gray-500 ml-1">{docType.hint}</p>
      </div>
    </>
  );
}
