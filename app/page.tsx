"use client";
import { useState, useEffect } from 'react';
import { proxy } from '@/lib/supabase-proxy';
import { fetchAuthSession } from '@/lib/auth';
import { useRouter } from 'next/navigation';

export default function Home() {
  const [termsAccepted, setTermsAccepted] = useState(true);

  useEffect(() => {
    // Apenas rodar no lado do cliente
    const isAccepted = localStorage.getItem("centralgsm_terms_accepted");
    if (!isAccepted) {
      setTermsAccepted(false);
    }
  }, []);
  const [checkboxChecked, setCheckboxChecked] = useState(false);
  const [services, setServices] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<number | null>(null);
  
  // Purchase Modal State
  const [selectedService, setSelectedService] = useState<any>(null);
  const [purchaseLoading, setPurchaseLoading] = useState(false);
  const [imei, setImei] = useState('');
  const [creditQuantity, setCreditQuantity] = useState(12);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [notes, setNotes] = useState('');
  
  const router = useRouter();

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('aba') === 'busca') {
        router.replace('/buscar-modelo');
        return;
      }
    }
    fetchData();
  }, [router]);

  async function fetchData() {
    setLoading(true);
    setConnectionError(null);

    try {
      const [catData, servData] = await Promise.all([
        proxy.from('categories').select('*'),
        proxy.from('services').select('*, categories(name, slug)').eq('active', true),
      ]);

      setCategories(catData || []);
      const aluguel = (catData || []).find((c: any) => c.slug === 'aluguel-contas');
      if (aluguel) setActiveCategoryId(aluguel.id);

      setServices(servData || []);
    } catch (err: any) {
      console.error('Error fetching data via proxy, trying api/data:', err);
      try {
        const res = await fetch(`/api/data?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json.error) throw new Error(json.error);

        setCategories(json.categories || []);
        const aluguel = (json.categories || []).find((c: any) => c.slug === 'aluguel-contas');
        if (aluguel) setActiveCategoryId(aluguel.id);

        setServices(json.services || []);
      } catch (fallbackErr: any) {
        console.error('Error fetching fallback data:', fallbackErr);
        setConnectionError('Serviços temporariamente indisponíveis. Tente novamente em alguns instantes.');
      }
    }
    setLoading(false);
  }

  const isCreditService = (service: any) => service?.categories?.slug === 'creditos';

  // Regras especificas de alguns servicos de creditos (pedido minimo e campos pedidos).
  // Servicos que NAO estao nesta lista continuam com a regra padrao: minimo 12 + username.
  const CREDIT_RULES: Record<number, { min: number; email?: boolean; username?: boolean; notes?: boolean }> = {
    58: { min: 5, email: true },                  // ANDROID MULT TOOL
    57: { min: 5, email: true },                  // PHOENIX SERVICE TOOL
    55: { min: 5, username: true },               // MR AUTH
    56: { min: 5, email: true, username: true },  // TFM TOOL
    100: { min: 5, username: true },              // Xiaomi BD Auth Tool
    101: { min: 5, username: true },              // Fenix tool
    102: { min: 5, username: true, notes: true }, // MOTO M TOOL
  };
  const DEFAULT_CREDIT_RULE = { min: 12, email: false, username: true, notes: false };
  const getCreditRule = (service: any) => CREDIT_RULES[service?.id] || DEFAULT_CREDIT_RULE;
  const creditMin = getCreditRule(selectedService).min;

  const handlePurchase = async () => {
    if (!selectedService) return;

    if (selectedService.category_id === 4 && !imei.trim()) {
      alert(selectedService.input_type === 'SN'
        ? "Por favor, digite o Serial Number (SN) do aparelho."
        : "Por favor, digite o IMEI do aparelho.");
      return;
    }


    // (validação de licenças movida abaixo, junto com username)

    // Validação para créditos (cada serviço pede os campos definidos em CREDIT_RULES)
    if (isCreditService(selectedService)) {
      const rule = getCreditRule(selectedService);
      if (rule.email) {
        if (!email.trim()) {
          alert("Por favor, digite o e-mail da conta que receberá os créditos.");
          return;
        }
        const emailRegexCred = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegexCred.test(email.trim())) {
          alert("Por favor, insira um e-mail válido.");
          return;
        }
      }
      if (rule.username && !username.trim()) {
        alert("Por favor, digite o username da conta que receberá os créditos.");
        return;
      }
      if (rule.notes && !notes.trim()) {
        alert("Por favor, preencha o campo Enter Notes.");
        return;
      }
      if (!creditQuantity || creditQuantity < rule.min) {
        alert(`O pedido mínimo é de ${rule.min} créditos.`);
        return;
      }
      const destino = [rule.email ? email.trim() : '', rule.username ? username.trim() : ''].filter(Boolean).join(' / ');
      const confirmUser = window.confirm(`"${destino}" é o destino dos créditos?`);
      if (!confirmUser) {
        return;
      }
    }

    // Validação para licenças (email + username obrigatórios)
    if (selectedService.category_id === 3) {
      if (!email.trim()) {
        alert("Por favor, digite o e-mail da conta para ativação.");
        return;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        alert("Por favor, insira um e-mail válido.");
        return;
      }
      if ([85,87,88,95].includes(selectedService.id) && !username.trim()) {
        alert("Por favor, digite o username da conta Unlock Tool.");
        return;
      }
    }

    setPurchaseLoading(true);

    try {
      const { session } = await fetchAuthSession();
      if (!session) {
        router.push('/login');
        return;
      }

      // Call Unified RPC
      const qty = isCreditService(selectedService) ? creditQuantity : 1;
      const result = await proxy.rpc('purchase_service_v2', {
        p_user_id: session.user.id,
        p_service_id: selectedService.id,
        p_input_data: { imei: imei.trim(), email: email.trim(), username: username.trim(), ...(notes.trim() ? { notes: notes.trim() } : {}) },
        p_quantity: qty
      });

      if (result.status === 'error') {
        alert(result.message);
        if (result.message === 'Saldo insuficiente') router.push('/saldo');
        return;
      }

      if (result.type === 'rental' && result.credentials) {
        alert(`Aluguel realizado com sucesso! Suas credenciais:\n\n📧 ${result.credentials.email}\n🔑 ${result.credentials.password}\n\nVocê também pode vê-las na página 'Meus Pedidos'.`);
      } else if (result.type === 'rental_pending_stock') {
        alert("Pagamento aprovado! No momento estamos sem contas em estoque. O administrador enviará sua conta em breve.");
      } else {
        alert("Pedido realizado com sucesso!");
      }

      setSelectedService(null);
      setImei('');
      setEmail('');
      setUsername('');
      setNotes('');
      setCreditQuantity(12);
      router.push('/pedidos');
    } catch (error: any) {
      console.error(error);
      alert("Erro ao processar compra: " + (error.message || "Erro desconhecido"));
    } finally {
      setPurchaseLoading(false);
    }
  };

  const DESBLOQUEIO_SLUGS = ['desbloqueio-frp', 'desbloqueio-mdm', 'desbloqueio-iphone'];
  const homeCategories = categories.filter(c => !DESBLOQUEIO_SLUGS.includes(c.slug));
  const homeServices = services.filter(s => s.categories?.slug && !DESBLOQUEIO_SLUGS.includes(s.categories.slug));
  const displayedServices = activeCategoryId
    ? homeServices.filter(s => s.category_id === activeCategoryId)
    : homeServices;

  const getIcon = (slug: string) => {
    switch(slug) {
      case 'aluguel-contas': return 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z';
      case 'creditos': return 'M12 18V6 M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8';
      case 'licencas': return 'M7 11V7a5 5 0 0 1 10 0v4';
      case 'imei': return 'M12 18h.01';
      case 'arquivos': return 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z';
      case 'metodos': return 'M22 10v6M2 10v6';
      default: return 'M12 2v20 M2 12h20';
    }
  }

  return (
    <>
      {/* Selection/Purchase Modal */}
      {selectedService && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-[#0f172a]/90 backdrop-blur-md p-4 animate-in fade-in duration-300">
           <div className="bg-[#1e293b] max-w-md w-full rounded-3xl border border-[#00D2AD]/50 shadow-[0_0_50px_rgba(0,210,173,0.2)] overflow-hidden relative">
              <div className="p-8">
                 <div className="flex justify-between items-start mb-6">
                    <div>
                       <h2 className="text-2xl font-black text-white uppercase italic">{selectedService.title}</h2>
                       <p className="text-[#00D2AD] font-bold text-lg">
                          {selectedService.category_id === 9 ? 'GRÁTIS' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(isCreditService(selectedService) ? selectedService.price * creditQuantity : selectedService.price)}
                       </p>
                    </div>
                    <button onClick={() => { setSelectedService(null); setImei(''); setEmail(''); setUsername(''); setNotes(''); setCreditQuantity(12); }} className="text-gray-500 hover:text-white text-2xl font-bold">×</button>
                 </div>

                 <div className="space-y-6">
                    <p className="text-gray-400 text-sm leading-relaxed">{selectedService.description || "Compre agora este serviço com ativação rápida e suporte garantido."}</p>
                    
                    {/* Quantity Input for Credits */}
                    {isCreditService(selectedService) && (
                      <div className="animate-in slide-in-from-top-2 duration-300 space-y-4">
                        <div>
                          <label className="block text-xs font-black text-gray-500 uppercase tracking-widest mb-2">Quantidade de Créditos</label>
                          <p className="text-[10px] text-[#FFC107] font-bold mb-3">Pedido mínimo: {creditMin} créditos</p>
                          <input 
                            type="number" 
                            value={creditQuantity}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                setCreditQuantity('' as any);
                              } else {
                                const val = parseInt(raw);
                                if (!isNaN(val) && val >= 0) {
                                  setCreditQuantity(val);
                                }
                              }
                            }}
                            onBlur={() => {
                              if (creditQuantity < creditMin) setCreditQuantity(creditMin);
                            }}
                            min={creditMin}
                            step={1}
                            placeholder={`Mínimo ${creditMin} créditos`}
                            className="w-full bg-[#0f172a] border border-[#334155] rounded-xl py-4 px-4 text-white font-mono text-center tracking-[0.2em] focus:border-[#00D2AD] outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <p className="text-[10px] text-gray-500 mt-2 text-center">Total: <span className="text-[#00D2AD] font-black">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(selectedService.price * creditQuantity)}</span></p>
                        </div>
                        {getCreditRule(selectedService).email && (
                        <div>
                          <label className="block text-xs font-black text-gray-500 uppercase tracking-widest mb-2">E-mail da conta que receberá os créditos</label>
                          <input 
                             type="email" 
                             value={email}
                             onChange={(e) => setEmail(e.target.value)}
                             placeholder="EX: cliente@email.com"
                            className="w-full bg-[#0f172a] border border-[#334155] rounded-xl py-4 px-4 text-white text-center focus:border-[#00D2AD] outline-none"
                          />
                        </div>
                        )}
                        {getCreditRule(selectedService).username && (
                        <div>
                          <label className="block text-xs font-black text-gray-500 uppercase tracking-widest mb-2">Username da conta que receberá os créditos</label>
                          <input 
                             type="text" 
                             value={username}
                             onChange={(e) => setUsername(e.target.value)}
                             placeholder="EX: meuusername"
                            className="w-full bg-[#0f172a] border border-[#334155] rounded-xl py-4 px-4 text-white text-center focus:border-[#00D2AD] outline-none"
                          />
                        </div>
                        )}
                        {getCreditRule(selectedService).notes && (
                        <div>
                          <label className="block text-xs font-black text-gray-500 uppercase tracking-widest mb-2">Enter Notes</label>
                          <textarea 
                             value={notes}
                             onChange={(e) => setNotes(e.target.value)}
                             placeholder="Enter Notes"
                             rows={3}
                            className="w-full bg-[#0f172a] border border-[#334155] rounded-xl py-3 px-4 text-white focus:border-[#00D2AD] outline-none resize-none"
                          />
                        </div>
                        )}
                      </div>
                    )}

                    {/* Conditional Input for IMEI/SN (Only for IMEI/SN Category) */}
                    {selectedService.category_id === 4 && (
                      <div className="animate-in slide-in-from-top-2 duration-300">
                        <label className="block text-xs font-black text-gray-500 uppercase tracking-widest mb-2">
                          {selectedService.input_type === 'SN'
                            ? 'Digite o Serial Number (SN) do Aparelho'
                            : 'Digite o IMEI do Aparelho'}
                        </label>
                        <input 
                          type="text" 
                          value={imei}
                          onChange={(e) => setImei(e.target.value)}
                          placeholder={selectedService.input_type === 'SN' ? 'EX: F17ABC1234XY' : 'EX: 351234567890123'}
                          className="w-full bg-[#0f172a] border border-[#334155] rounded-xl py-4 px-4 text-white font-mono text-center tracking-[0.2em] focus:border-[#00D2AD] outline-none"
                        />
                      </div>
                    )}


                     {/* Inputs para Licencas / Ativacao - email obrigatorio; username so para Unlock Tool */}
                     {selectedService.category_id === 3 && (
                       <div className="animate-in slide-in-from-top-2 duration-300 space-y-4">
                         <div>
                           <label className="block text-xs font-black text-gray-500 uppercase tracking-widest mb-2">E-mail da conta para Ativação</label>
                           <input 
                             type="email" 
                             value={email}
                             onChange={(e) => setEmail(e.target.value)}
                             placeholder="EX: cliente@email.com"
                             className="w-full bg-[#0f172a] border border-[#334155] rounded-xl py-4 px-4 text-white text-center focus:border-[#00D2AD] outline-none"
                           />
                         </div>
                         {[85,87,88,95].includes(selectedService.id) && (
                          <div>
                            <label className="block text-xs font-black text-gray-500 uppercase tracking-widest mb-2">Username da conta (Unlock Tool)</label>
                            <input 
                              type="text" 
                              value={username}
                              onChange={(e) => setUsername(e.target.value)}
                              placeholder="EX: meuusername"
                              className="w-full bg-[#0f172a] border border-[#334155] rounded-xl py-4 px-4 text-white text-center focus:border-[#00D2AD] outline-none"
                            />
                          </div>
                         )}
                       </div>
                     )}

                    {selectedService.category_id !== 9 && (
                      <div className="bg-[#112328] p-4 rounded-xl border border-[#00D2AD]/10 text-xs text-gray-400 font-medium">
                         📌 O prazo médio de entrega para este serviço é de <span className="text-[#FFC107] font-black">{selectedService.time_estimate || '30 MINUTOS'}</span>.
                      </div>
                    )}

                    {selectedService.category_id === 9 ? (
                      <button 
                        onClick={() => {
                          if (selectedService.download_url) {
                            window.open(selectedService.download_url, '_blank');
                          } else {
                            alert("Link de download não disponível no momento.");
                          }
                        }}
                        className="w-full bg-[#3b82f6] hover:bg-[#2563eb] text-white py-5 rounded-2xl font-black text-lg uppercase tracking-tighter shadow-xl transition-all hover:-translate-y-1"
                      >
                        BAIXAR AGORA
                      </button>
                    ) : (
                      <button 
                        onClick={handlePurchase}
                        disabled={purchaseLoading}
                        className="w-full bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] py-5 rounded-2xl font-black text-lg uppercase tracking-tighter shadow-xl transition-all hover:-translate-y-1"
                      >
                        {purchaseLoading ? 'PROCESSANDO...' : 'CONFIRMAR COMPRA'}
                      </button>
                    )}
                 </div>
              </div>
           </div>
        </div>
      )}

      {/* Terms Modal ... (Unchanged) */}
      {!termsAccepted && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0f172a]/80 backdrop-blur-sm p-4">
          <div className="bg-[#1e293b] max-w-2xl w-full rounded-xl neon-modal overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 overflow-y-auto flex-1 custom-scrollbar space-y-4">
              <h2 className="text-xl font-bold text-center text-[#00D2AD] drop-shadow-[0_0_8px_rgba(0,210,173,0.5)] mb-6 uppercase">BEM-VINDO(A) AO CENTRAL GSM!</h2>
              <div className="bg-[#2a1b1e] border border-red-900/50 rounded-lg p-4 text-red-100 italic">
                <h3 className="text-red-400 font-bold mb-2 flex items-center gap-2 underline uppercase tracking-tighter"><span className="text-xl">⚖️</span> TIPICIDADE PENAL PASSÍVEL</h3>
                <ul className="list-disc pl-5 space-y-1 text-sm not-italic opacity-80">
                  <li><strong>Art. 154-A do Código Penal:</strong> Invasão de dispositivo informático</li>
                  <li><strong>Lei 12.737/2012:</strong> Crimes informáticos</li>
                </ul>
              </div>
              <div className="bg-[#112328] border border-[#00D2AD]/20 rounded-lg p-4 text-gray-300">
                <h3 className="text-[#00D2AD] font-bold mb-2 flex items-center gap-2 drop-shadow-[0_0_5px_rgba(0,210,173,0.5)] uppercase italic tracking-tighter"><span className="text-xl">🚨</span> RESPONSABILIDADE DO USUÁRIO</h3>
                <p className="text-sm leading-relaxed">O uso inadequado das ferramentas após a compra é de <strong className="text-white underline underline-offset-4 decoration-[#00D2AD]">TOTAL responsabilidade do usuário</strong>, podendo responder civil e criminalmente.</p>
              </div>
              <div className="border-2 border-dashed border-[#00D2AD]/40 bg-[#00D2AD]/5 rounded-2xl p-6 mt-6">
                <label className="flex items-center gap-4 cursor-pointer group">
                  <input type="checkbox" checked={checkboxChecked} onChange={(e) => setCheckboxChecked(e.target.checked)} className="w-6 h-6 rounded-lg border-2 border-gray-600 text-[#00D2AD] focus:ring-[#00D2AD] bg-[#0f172a] transition-all" />
                  <span className="text-sm text-gray-200 font-bold group-hover:text-white transition-colors">
                    Declaro que <strong className="text-[#00D2AD]">Li!</strong> e <strong className="text-[#00D2AD]">ESTOU DE ACORDO</strong> com os <a href="/termos" target="_blank" className="underline text-[#00D2AD]">Termos de Uso</a> e a <a href="/politica-de-privacidade" target="_blank" className="underline text-[#00D2AD]">Política de Privacidade</a>.
                  </span>
                </label>
              </div>
            </div>
            <div className="bg-[#151e2e] p-5 border-t border-[#334155] flex justify-between items-center gap-4">
              <button onClick={() => window.location.href = 'https://google.com'} className="bg-[#334155] hover:bg-[#475569] text-white px-8 py-3 rounded-xl font-bold transition-all uppercase text-xs">Sair</button>
              <button 
                onClick={() => {
                  if (checkboxChecked) {
                    setTermsAccepted(true);
                    localStorage.setItem("centralgsm_terms_accepted", "true");
                  }
                }} 
                disabled={!checkboxChecked} 
                className={`px-10 py-3 rounded-xl font-black transition-all uppercase text-xs shadow-lg ${checkboxChecked ? 'bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a]' : 'bg-gray-700 text-gray-500 cursor-not-allowed opacity-50'}`}
              >
                Aceito os Termos
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hero & Navigation Section */}
      <div className="mb-12 flex flex-col lg:flex-row lg:items-center justify-between gap-8 bg-[#1e293b]/50 p-8 rounded-[40px] border border-[#334155]/50 backdrop-blur-sm">
        <div className="shrink-0">
           <h1 className="text-4xl font-black tracking-tighter text-white mb-1 uppercase italic leading-none">SETORES DE <span className="text-[#00D2AD] drop-shadow-[0_0_10px_rgba(0,210,173,0.3)]">SERVIÇOS</span></h1>
           <p className="text-[10px] text-gray-500 font-black uppercase tracking-[0.3em] mt-2 flex items-center gap-2">
              <span className="w-4 h-px bg-[#00D2AD]"></span> Explore Nossas Soluções
           </p>
        </div>

        {/* Compact Category Navigation */}
        <div className="flex flex-wrap items-center gap-3">
          {homeCategories.map((cat) => (
            <button 
              key={cat.id}
              onClick={() => setActiveCategoryId(cat.id)}
              className={`flex items-center gap-3 px-5 py-3 rounded-2xl font-black uppercase text-[10px] tracking-widest transition-all border-2 group ${
                activeCategoryId === cat.id 
                ? 'bg-[#00D2AD] border-[#00D2AD] text-[#0f172a] shadow-[0_0_20px_rgba(0,210,173,0.3)]' 
                : 'bg-[#0f172a] border-[#334155] text-gray-400 hover:border-[#00D2AD]/50 hover:text-white'
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={activeCategoryId === cat.id ? 'text-[#0f172a]' : 'text-[#00D2AD] group-hover:scale-110 transition-transform'}>
                <path d={getIcon(cat.slug)} />
                {cat.slug === 'imei' && <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />}
                {cat.slug === 'licencas' && <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />}
                {cat.slug === 'creditos' && <circle cx="12" cy="12" r="10" />}
                {cat.slug === 'metodos' && <path d="M22 7L12 2 2 7l10 5 10-5z M12 22l-10-5v-6l10 5 10-5v6z" />}
              </svg>
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {/* Services List Header */}
      <div className="mb-8 flex items-center justify-between border-b border-[#334155]/50 pb-6 ml-2">
        <div className="flex items-center gap-4">
           <div className="w-1.5 h-8 bg-[#00D2AD] rounded-full shadow-[0_0_10px_#00D2AD]"></div>
           <h2 className="text-2xl font-black text-white uppercase italic tracking-tight">
              {activeCategoryId ? homeCategories.find(c => c.id === activeCategoryId)?.name : 'Programas Disponíveis'}
           </h2>
        </div>
        <div className="text-[10px] font-black text-gray-500 uppercase tracking-widest">
          {displayedServices.length} {displayedServices.length === 1 ? 'Resultado' : 'Resultados'}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {loading ? (
          [...Array(6)].map((_, i) => (
            <div key={i} className="bg-[#1e293b] rounded-3xl p-6 border border-[#334155] h-32 animate-pulse shadow-2xl"></div>
          ))
        ) : connectionError ? (
          <div className="col-span-full p-16 text-center bg-[#1e293b]/30 rounded-[40px] border-4 border-dashed border-red-500/30 flex flex-col items-center gap-6">
             <div className="w-24 h-24 rounded-full bg-red-500/10 flex items-center justify-center text-4xl text-red-400 shadow-inner">
               <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
             </div>
             <p className="text-red-400 font-black uppercase tracking-widest text-sm">{connectionError}</p>
             <button 
               onClick={() => fetchData()} 
               className="bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] px-8 py-3 rounded-2xl font-black uppercase text-sm transition-all hover:-translate-y-1 shadow-lg"
             >
               Tentar Novamente
             </button>
          </div>
        ) : displayedServices.length > 0 ? (
          displayedServices.map((service) => {
            return (
            <div 
              key={service.id} 
              onClick={() => {
                setEmail('');
                setUsername('');
                setNotes('');
                if (isCreditService(service)) setCreditQuantity(getCreditRule(service).min);
                setSelectedService(service);
              }}
              className={`bg-[#1e293b] rounded-3xl p-6 shadow-2xl border border-[#334155] flex items-center transition-all relative overflow-hidden hover:shadow-[0_0_40px_rgba(0,210,173,0.1)] hover:-translate-y-2 hover:border-[#00D2AD]/40 cursor-pointer group`}
            >
              <div className="absolute top-0 right-0 w-40 h-40 bg-[#00D2AD]/5 blur-[70px] rounded-full -translate-y-1/2 translate-x-1/2"></div>


              
              <div className={`w-24 h-24 shrink-0 rounded-2xl flex items-center justify-center mr-6 overflow-hidden ${service.icon_color || 'bg-[#0f172a]'} text-white text-5xl font-black shadow-2xl border-2 border-white/5 relative z-10 group-hover:scale-110 transition-transform`}>
                {service.logo_url ? (
                  <img 
                    src={service.logo_url} 
                    alt="" 
                    className="w-full h-full object-contain p-2" 
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                      (e.target as HTMLImageElement).parentElement!.innerHTML = service.letter || 'S';
                    }}
                  />
                ) : (
                  service.letter || 'S'
                )}
              </div>

              <div className="flex-1 min-w-0 relative z-10">
                 <h3 className="text-[18px] font-black text-gray-100 mb-4 leading-none group-hover:text-[#00D2AD] transition-colors uppercase italic tracking-tighter">{service.title}</h3>
                 
                 <div className="flex items-center gap-4">
                    <span className="text-[#00D2AD] font-black text-2xl drop-shadow-[0_0_5px_rgba(0,210,173,0.3)]">
                      {service.category_id === 9 ? 'GRÁTIS' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(service.price)}
                    </span>
                    {service.category_id !== 9 && service.time_estimate && (
                      <div className="flex items-center gap-2 bg-[#FFC107]/10 px-3 py-1.5 rounded-lg border border-[#FFC107]/30">
                        <span className="w-2 h-2 rounded-full bg-[#FFC107] animate-pulse"></span>
                        <span className="text-[#FFC107] text-[10px] font-black uppercase tracking-widest">{service.time_estimate}</span>
                      </div>
                    )}
                 </div>
              </div>
            </div>
          )})
        ) : (
          <div className="col-span-full p-28 text-center bg-[#1e293b]/30 rounded-[40px] border-4 border-dashed border-[#334155] flex flex-col items-center gap-6">
             <div className="w-24 h-24 rounded-full bg-[#1e293b] flex items-center justify-center text-4xl text-gray-700 shadow-inner">📦</div>
             <p className="text-gray-500 font-black uppercase tracking-[0.4em] text-xs">Estoque Vazio para esta categoria</p>
          </div>
        )}
      </div>

      <div className="mt-20 p-12 bg-gradient-to-r from-[#1e293b] to-[#0f172a] rounded-[50px] border border-[#00D2AD]/20 flex flex-col lg:flex-row items-center justify-between gap-10 shadow-3xl">
         <div className="max-w-xl text-center lg:text-left">
            <h2 className="text-4xl font-black text-white uppercase italic leading-tight mb-4 tracking-tighter">AJUDA COM <span className="text-[#00D2AD]">ACESSOS</span> E LOGINS?</h2>
            <p className="text-gray-400 font-medium">Nosso suporte é exclusivo para resolver pendências de contas, saldos e problemas de login. <strong>Não oferecemos suporte de como desbloquear os aparelhos.</strong></p>
         </div>
         <div className="flex flex-col sm:flex-row gap-4">
            <a href="https://wa.me/5511966959666?text=Vim%20pelo%20site%20Centralgsm" className="whitespace-nowrap bg-[#25D366] hover:bg-[#1fb356] text-white px-8 py-5 rounded-[30px] font-black uppercase text-base shadow-[0_15px_35px_rgba(37,211,102,0.3)] hover:-translate-y-2 transition-all flex items-center justify-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
              Falar com Consultor
            </a>
            <a href="https://chat.whatsapp.com/DVDEXGVJXyHIGaZECYR63m" target="_blank" rel="noopener noreferrer" className="whitespace-nowrap bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] px-8 py-5 rounded-[30px] font-black uppercase text-base shadow-[0_15px_35px_rgba(0,210,173,0.3)] hover:-translate-y-2 transition-all flex items-center justify-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
              Entrar no Grupo VIP
            </a>
         </div>
      </div>
    </>
  )
}
