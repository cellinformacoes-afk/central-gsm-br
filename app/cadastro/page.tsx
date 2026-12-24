"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { COUNTRIES, getCountry, normalizePhone, normalizeDocByType, getDocType, defaultDocFor, docTypesFor } from "@/lib/utils/countries";

export default function Cadastro() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [countryCode, setCountryCode] = useState("BR");
  const [cpf, setCpf] = useState(""); // documento (CPF no Brasil, DNI/NIF/RUT... nos outros)
  const [phone, setPhone] = useState("");
  const [customDial, setCustomDial] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [docTypeId, setDocTypeId] = useState("CPF");
  const country = getCountry(countryCode);
  const isBR = country.code === "BR";
  const docType = getDocType(docTypeId);
  const isCPF = docType.id === "CPF";

  const handleCountryChange = (code: string) => {
    setCountryCode(code);
    setDocTypeId(defaultDocFor(code));
    setCpf("");
    setPhone("");
    setError(null);
  };

  // Telefone: máscara brasileira (00) 00000-0000; nos outros países só números e espaços
  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isBR) {
      setPhone(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 20));
      return;
    }
    let d = e.target.value.replace(/\D/g, "");
    if (d.length > 11) d = d.slice(0, 11);
    let v = d;
    if (d.length > 10) v = d.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3");
    else if (d.length > 6) v = d.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3");
    else if (d.length > 2) v = d.replace(/(\d{2})(\d{0,5})/, "($1) $2");
    else if (d.length > 0) v = d.replace(/(\d{0,2})/, "($1");
    setPhone(v);
  };

  // Documento: máscara de CPF no Brasil (000.000.000-00); nos outros países letras/números
  const handleCpfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isCPF) {
      setCpf(e.target.value.toUpperCase().replace(/[^A-Z0-9Ñ.\-\s]/g, "").slice(0, 24));
      return;
    }
    let value = e.target.value.replace(/\D/g, ""); // Remove não-números
    if (value.length > 11) value = value.slice(0, 11);
    
    if (value.length > 9) {
      value = value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    } else if (value.length > 6) {
      value = value.replace(/(\d{3})(\d{3})(\d{1,3})/, "$1.$2.$3");
    } else if (value.length > 3) {
      value = value.replace(/(\d{3})(\d{1,3})/, "$1.$2");
    }
    setCpf(value);
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptedTerms) {
      setError("Você precisa aceitar os Termos de Uso e Responsabilidade para continuar.");
      return;
    }
    
    if (name.trim().length < 3) {
      setError("Digite seu nome completo.");
      return;
    }

    const doc = normalizeDocByType(docType.id, cpf, country.code);
    if (!doc) {
      setError(isCPF
        ? "Por favor, insira um CPF válido da Receita Federal."
        : `${docType.label} inválido. Formato esperado: ${docType.hint}.`);
      return;
    }

    const fullPhone = normalizePhone(country, phone, customDial);
    if (!fullPhone) {
      setError(isBR
        ? "Digite um telefone / WhatsApp válido com DDD. Ex: (11) 98765-4321"
        : country.code === "XX"
          ? "Informe o código do país (ex: +49) e o número do telefone."
          : `Telefone inválido para ${country.name}. Ex: +${country.dial} ${country.phonePlaceholder}`);
      return;
    }

    setLoading(true);
    setError(null);

    let userIp = "unknown";
    try {
      const ipRes = await fetch("https://api.ipify.org?format=json");
      const ipData = await ipRes.json();
      if (ipData && ipData.ip) userIp = ipData.ip;
    } catch {}

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          name,
          country: country.code,
          docType: docType.id,
          document: doc,
          phone,
          dial: customDial,
          ip: userIp,
        }),
      });

      const data = await res.json();

      if (!res.ok || data.error) {
        setError(data.error || "Erro ao criar conta");
      } else {
        alert("Cadastro realizado! Faça login para acessar.");
        router.push("/login");
      }
    } catch (err: any) {
      setError(err.message || "Erro de conexão");
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen w-full flex bg-[#09090b] text-white">
      {/* Brand Side (Visible on Desktop) */}
      <div className="hidden lg:flex w-1/2 bg-[#0f172a] relative items-center justify-center p-12 overflow-hidden border-r border-[#334155]">
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#00D2AD]/10 blur-[120px] rounded-full -translate-y-1/2"></div>
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-blue-500/5 blur-[120px] rounded-full translate-y-1/2"></div>
        
        <div className="z-10 text-center">
            <h2 className="text-4xl font-black mb-6 tracking-tighter italic uppercase">JACKSON & ISRAEL <span className="text-[#00D2AD]">GSM</span></h2>
            <p className="text-gray-400 max-w-md mx-auto text-lg leading-relaxed font-medium">A plataforma líder em aluguel de ferramentas digitais para reparo de celulares.</p>
        </div>
      </div>

      {/* Form Side */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-6 sm:p-12 relative bg-[#09090b]">
        <div className="w-full max-w-md space-y-8">
          <div className="text-center lg:text-left">
             <div className="lg:hidden mb-6 flex justify-center">
                <span className="text-2xl font-black italic">JACKSON & ISRAEL <span className="text-[#00D2AD]">GSM</span></span>
             </div>
            <h1 className="text-3xl font-black tracking-tight uppercase italic underline decoration-[#00D2AD] decoration-4 underline-offset-8">Crie sua conta</h1>
            <p className="text-gray-400 mt-6 font-medium">Preencha os dados abaixo para começar a utilizar nossos serviços.</p>
          </div>

          <form onSubmit={handleSignUp} className="space-y-6">
            {error && (
              <div className="p-4 bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl font-bold flex items-center gap-2">
                <span className="text-lg">⚠️</span> {error}
              </div>
            )}
            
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

            <div className="space-y-2">
              <label className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">E-mail <span className="text-red-400">*</span></label>
              <input 
                type="email" 
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com" 
                className="w-full bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-5 text-white placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-medium"
              />
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">País <span className="text-red-400">*</span></label>
              <select
                value={countryCode}
                onChange={(e) => handleCountryChange(e.target.value)}
                className="w-full bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-5 text-white focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-medium cursor-pointer"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code} className="bg-[#1e293b]">
                    {c.flag} {c.name}{c.dial ? ` (+${c.dial})` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">Tipo de documento <span className="text-red-400">*</span></label>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de documento">
                {docTypesFor(country.code).map((d) => {
                  const selected = d.id === docType.id;
                  return (
                    <label
                      key={d.id}
                      className={`flex items-center gap-2 cursor-pointer select-none rounded-full border px-3.5 py-2 text-xs font-bold transition-all ${
                        selected
                          ? "border-[#00D2AD] bg-[#00D2AD]/10 text-white"
                          : "border-[#334155] bg-[#1e293b] text-gray-400 hover:text-white hover:border-gray-500"
                      }`}
                    >
                      <input
                        type="radio"
                        name="docType"
                        value={d.id}
                        checked={selected}
                        onChange={() => { setDocTypeId(d.id); setCpf(""); setError(null); }}
                        className="sr-only"
                      />
                      <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? "border-[#00D2AD]" : "border-gray-500"}`}>
                        {selected && <span className="w-2 h-2 rounded-full bg-[#00D2AD]" />}
                      </span>
                      {d.label}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">{docType.label} <span className="text-red-400">*</span></label>
              <input 
                type="text" 
                required
                value={cpf}
                onChange={handleCpfChange}
                placeholder={docType.placeholder} 
                inputMode={isCPF ? "numeric" : "text"}
                autoCapitalize="characters"
                className="w-full bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-5 text-white placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-medium"
              />
              <p className="text-[11px] text-gray-500 ml-1">{docType.hint}</p>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">Telefone / WhatsApp <span className="text-red-400">*</span></label>
              <div className="flex gap-2">
                {country.code === "XX" ? (
                  <input
                    type="tel"
                    required
                    value={customDial}
                    onChange={(e) => setCustomDial("+" + e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="+00"
                    inputMode="tel"
                    aria-label="Código do país"
                    className="w-24 shrink-0 bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-3 text-white text-center placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-bold"
                  />
                ) : (
                  <span className="shrink-0 flex items-center gap-1.5 bg-[#0f172a] border border-[#334155] rounded-xl px-3 text-white font-bold text-sm select-none">
                    <span>{country.flag}</span>+{country.dial}
                  </span>
                )}
                <input 
                  type="tel" 
                  required
                  value={phone}
                  onChange={handlePhoneChange}
                  placeholder={country.phonePlaceholder} 
                  inputMode="tel"
                  autoComplete="tel-national"
                  className="w-full min-w-0 bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-5 text-white placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-medium"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">Senha <span className="text-red-400">*</span></label>
              <input 
                type="password" 
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••" 
                className="w-full bg-[#1e293b] border border-[#334155] rounded-xl py-3.5 px-5 text-white placeholder-gray-600 focus:outline-none focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD] transition-all font-medium"
              />
            </div>

            <div className="flex items-start gap-3 bg-[#1e293b]/40 border border-[#334155]/60 p-4 rounded-xl">
              <input 
                id="accept-terms-checkbox"
                type="checkbox" 
                required
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="w-5 h-5 rounded border border-[#334155] text-[#00D2AD] focus:ring-[#00D2AD] focus:ring-offset-0 bg-[#0f172a] mt-0.5 cursor-pointer transition-all"
              />
              <label htmlFor="accept-terms-checkbox" className="text-xs text-gray-300 font-medium leading-relaxed select-none cursor-pointer">
                Li e concordo com os{" "}
                <Link href="/termos" target="_blank" className="text-[#00D2AD] font-bold hover:underline">
                  Termos de Uso
                </Link>{" "}
                e a{" "}
                <Link href="/politica-de-privacidade" target="_blank" className="text-[#00D2AD] font-bold hover:underline">
                  Política de Privacidade
                </Link>.
              </label>
            </div>

            <button 
              disabled={loading || !acceptedTerms}
              className={`w-full font-black py-5 rounded-xl transition-all uppercase tracking-[0.1em] text-sm flex justify-center items-center ${
                acceptedTerms 
                  ? 'bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] shadow-[0_4px_20px_rgba(0,210,173,0.4)] hover:shadow-[0_4px_30px_rgba(0,210,173,0.6)]' 
                  : 'bg-[#1e293b] text-gray-500 border border-[#334155] cursor-not-allowed opacity-50'
              }`}
            >
              {loading ? (
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-[#0f172a]/30 border-t-[#0f172a] rounded-full animate-spin"></div>
                  <span>Processando...</span>
                </div>
              ) : "Criar Conta Agora"}
            </button>
          </form>

          <p className="text-center text-gray-400 mt-8 font-medium">
            Já tem uma conta? <Link href="/login" className="text-[#00D2AD] font-black hover:text-white transition-colors ml-1">ENTRAR AQUI</Link>
          </p>
        </div>
      </div>
    </div>
  )
}
