"use client";
import { useState } from "react";
import { getCountry, normalizePhone, normalizeDocByType, getDocType, defaultDocFor, countryFromPhone } from "@/lib/utils/countries";
import { PhoneField, DocumentField } from "@/components/forms/IdentityFields";
import { getStoredAccessToken } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

/**
 * Tela que trava o site ate o cliente completar o cadastro
 * (clientes antigos sem telefone, sem CPF/documento ou sem nome).
 */
export default function CompleteProfileModal({
  profile, onDone, onLogout,
}: {
  profile: any;
  onDone: () => Promise<void> | void;
  onLogout: () => void;
}) {
  const missing = profile?.missing || {};
  const savedCountry = countryFromPhone(profile?.phone, profile?.country);

  const [name, setName] = useState("");
  const [countryCode, setCountryCode] = useState(missing.phone ? "BR" : savedCountry);
  const [phone, setPhone] = useState("");
  const [customDial, setCustomDial] = useState("");
  const [docTypeId, setDocTypeId] = useState(defaultDocFor(missing.phone ? "BR" : savedCountry));
  const [doc, setDoc] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const country = getCountry(countryCode);
  const docType = getDocType(docTypeId);

  const handleCountryChange = (code: string) => {
    setCountryCode(code);
    const def = defaultDocFor(code);
    if (def !== docTypeId) { setDocTypeId(def); setDoc(""); }
    setPhone((p) => p.replace(/\D/g, ""));
    setError(null);
  };

  const items = [
    missing.name && "seu nome completo",
    missing.phone && "seu telefone / WhatsApp",
    missing.document && (country.code === "BR" ? "seu CPF" : "seu documento"),
  ].filter(Boolean) as string[];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (missing.name && name.trim().length < 3) return setError("Digite seu nome completo.");
    if (missing.phone && !normalizePhone(country, phone, customDial)) {
      return setError(country.code === "BR"
        ? "Digite um telefone / WhatsApp válido com DDD. Ex: (11) 98765-4321"
        : country.code === "XX"
          ? "Informe o código do país (ex: +49) e o número do telefone."
          : `Telefone inválido para ${country.name}. Ex: +${country.dial} ${country.phonePlaceholder}`);
    }
    if (missing.document && !normalizeDocByType(docType.id, doc, country.code)) {
      return setError(docType.id === "CPF"
        ? "Por favor, insira um CPF válido da Receita Federal."
        : `${docType.label} inválido. Formato esperado: ${docType.hint}.`);
    }

    setSaving(true);
    try {
      let token = getStoredAccessToken();
      if (!token) token = (await supabase.auth.getSession()).data.session?.access_token || null;
      const res = await fetch("/api/auth/complete-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ name, country: country.code, phone, dial: customDial, docType: docType.id, document: doc }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        setError(data.error || "Não foi possível salvar. Tente novamente.");
      } else {
        await onDone();
      }
    } catch (err: any) {
      setError(err?.message || "Erro de conexão");
    }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 z-[100] bg-[#020617]/90 backdrop-blur-sm flex items-start sm:items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md my-8 bg-[#09090b] border border-[#00D2AD]/30 rounded-3xl shadow-[0_20px_60px_rgba(0,0,0,0.6)] p-6 sm:p-8">
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#00D2AD]/15 border border-[#00D2AD]/30 flex items-center justify-center text-3xl mb-4">📋</div>
          <h2 className="text-2xl font-black text-white uppercase italic tracking-tight">Complete seu cadastro</h2>
          <p className="text-gray-400 text-sm mt-3 leading-relaxed">
            Olá{profile?.username ? `, ${String(profile.username).split(" ")[0]}` : ""}! Para continuar usando o site, informe{" "}
            <strong className="text-white">{items.join(" e ")}</strong>.
          </p>
        </div>

        <form onSubmit={save} className="space-y-5">
          {error && (
            <div className="p-3.5 bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl font-bold flex items-center gap-2">
              <span className="text-lg">⚠️</span> {error}
            </div>
          )}

          <div className="bg-[#1e293b]/40 border border-[#334155]/60 rounded-xl px-4 py-3">
            <p className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Conta</p>
            <p className="text-white text-sm font-mono break-all">{profile?.email}</p>
          </div>

          {missing.name && (
            <div className="space-y-2">
              <label className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">Nome Completo <span className="text-red-400">*</span></label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: João Silva"
                className="w-full bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-5 text-white placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-medium"
              />
            </div>
          )}

          {missing.phone && (
            <PhoneField
              countryCode={country.code}
              onCountryChange={handleCountryChange}
              phone={phone}
              onPhoneChange={setPhone}
              customDial={customDial}
              onCustomDialChange={setCustomDial}
            />
          )}

          {missing.document && (
            <DocumentField
              countryCode={country.code}
              docTypeId={docType.id}
              onDocTypeChange={(id) => { setDocTypeId(id); setDoc(""); setError(null); }}
              value={doc}
              onChange={setDoc}
            />
          )}

          <button
            disabled={saving}
            className="w-full font-black py-4 rounded-xl uppercase tracking-[0.1em] text-sm bg-[#00D2AD] hover:bg-[#00BDA0] disabled:opacity-60 text-[#0f172a] shadow-[0_4px_20px_rgba(0,210,173,0.4)] transition-all flex justify-center items-center gap-2"
          >
            {saving ? (
              <>
                <span className="w-4 h-4 border-2 border-[#0f172a]/30 border-t-[#0f172a] rounded-full animate-spin" />
                Salvando...
              </>
            ) : "Salvar e continuar"}
          </button>

          <button type="button" onClick={onLogout} className="w-full text-xs font-bold text-gray-500 hover:text-red-400 transition-colors">
            Sair da conta
          </button>
        </form>
      </div>
    </div>
  );
}
