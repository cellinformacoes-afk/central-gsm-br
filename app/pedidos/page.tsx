"use client";
import { useState, useEffect } from 'react';
import { proxy } from '@/lib/supabase-proxy';
import { fetchAuthSession } from '@/lib/auth';
import { useRouter } from 'next/navigation';

function CountdownTimer({ expiryDate }: { expiryDate: string }) {
  const [timeLeft, setTimeLeft] = useState<string>('');

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date().getTime();
      const distance = new Date(expiryDate).getTime() - now;

      if (distance < 0) {
        setTimeLeft('EXPIRADO');
        clearInterval(timer);
        return;
      }

      // Use total hours instead of modulo 24 so rentals > 24h display correctly
      const h = Math.floor(distance / (1000 * 60 * 60));
      const m = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
      const s = Math.floor((distance % (1000 * 60)) / 1000);

      setTimeLeft(`${h}h ${m}m ${s}s`);
    }, 1000);

    return () => clearInterval(timer);
  }, [expiryDate]);

  return (
    <span className={`text-[11px] font-black ${timeLeft === 'EXPIRADO' ? 'text-red-500' : 'text-[#FFC107] animate-pulse'}`}>
      {timeLeft}
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  };

  return (
    <button
      onClick={handleCopy}
      className="ml-2 p-1.5 rounded-lg bg-[#0f172a] hover:bg-[#00D2AD]/20 text-gray-400 hover:text-[#00D2AD] border border-[#334155]/50 hover:border-[#00D2AD]/30 transition-all duration-200 focus:outline-none flex items-center justify-center shrink-0"
      title="Copiar"
    >
      {copied ? (
        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#25D366" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </svg>
      )}
    </button>
  );
}

export default function PedidosPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const router = useRouter();

  useEffect(() => {
    fetchOrders();
  }, []);

  async function fetchOrders() {
    setLoading(true);
    const { session } = await fetchAuthSession();
    
    if (!session) {
      router.push('/login');
      return;
    }

    try {
      const data = await proxy
        .from('orders')
        .select('*, services(title, download_url), rentals(*)')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false });

      setOrders(data || []);
    } catch (error) {
      console.error('Error fetching orders:', error);
    }
    setLoading(false);
  }

  const filteredOrders = orders.filter(order => 
    order.services?.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    order.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
    order.input_data?.imei?.includes(searchTerm) ||
    order.input_data?.whatsapp?.includes(searchTerm) ||
    order.input_data?.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="max-w-6xl mx-auto py-10 px-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10">
        <div>
           <h1 className="text-4xl font-black text-white uppercase italic tracking-tighter">MEUS <span className="text-[#00D2AD]">PEDIDOS</span></h1>
           <p className="text-gray-500 text-xs font-bold uppercase tracking-widest mt-2 flex items-center gap-2">
              <span className="w-8 h-px bg-gray-800"></span> Gerencie suas ativações e compras
           </p>
        </div>

        <div className="relative w-full md:w-96 group">
          <input 
            type="text" 
            placeholder="Pesquisar por IMEI ou Serviço..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-[#1e293b] border border-[#334155] rounded-2xl py-4 pl-12 pr-4 text-white text-sm font-medium focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD]/30 outline-none transition-all shadow-xl"
          />
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="absolute left-4 top-1/2 -translate-y-1/2 group-focus-within:stroke-[#00D2AD] transition-colors"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        </div>
      </div>

      <div className="bg-[#1e293b] rounded-[32px] border border-[#334155] overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#0f172a]/50 text-gray-500 text-[10px] font-black uppercase tracking-[0.2em]">
                <th className="px-8 py-6">Pedido</th>
                <th className="px-6 py-6">Data</th>
                <th className="px-6 py-6">IMEI / Detalhes</th>
                <th className="px-6 py-6">Valor</th>
                <th className="px-6 py-6 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#334155]/30">
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={5} className="px-8 py-6 h-16 bg-[#1e293b]/50"></td>
                  </tr>
                ))
              ) : filteredOrders.length > 0 ? (
                filteredOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-[#00D2AD]/5 transition-colors group">
                    <td className="px-8 py-7">
                       <div className="flex flex-col">
                          <span className="text-white font-black text-sm uppercase italic group-hover:text-[#00D2AD] transition-colors">{order.service_title || order.services?.title || 'Serviço Removido'}</span>
                          <span className="text-gray-500 text-[10px] font-mono mt-1">ID: #{order.id.slice(0, 8)}</span>
                       </div>
                    </td>
                    <td className="px-6 py-7">
                       <span className="text-gray-400 text-xs font-bold">{new Date(order.created_at).toLocaleDateString('pt-BR')}</span>
                    </td>
                    <td className="px-6 py-7">
                       {order.input_data?.imei || order.input_data?.email || order.input_data?.whatsapp || order.input_data?.nome || order.input_data?.celular || order.input_data?.tipo ? (
                          <div className="flex flex-col gap-1.5 items-start">
                             {order.input_data?.nome && (
                                <div className="bg-[#0f172a] px-3 py-1.5 rounded-lg border border-[#334155] inline-block">
                                   <span className="text-gray-500 text-[9px] uppercase font-black mr-1">NOME:</span>
                                   <span className="text-gray-300 text-xs font-mono">{order.input_data.nome}</span>
                                </div>
                             )}
                             {order.input_data?.celular && (
                                <div className="bg-[#0f172a] px-3 py-1.5 rounded-lg border border-[#334155] inline-block">
                                   <span className="text-gray-500 text-[9px] uppercase font-black mr-1">CELULAR:</span>
                                   <span className="text-gray-300 text-xs font-mono">{order.input_data.celular}</span>
                                </div>
                             )}
                             {order.input_data?.tipo && (
                                <div className="bg-[#0f172a] px-3 py-1.5 rounded-lg border border-[#00D2AD]/30 inline-block">
                                   <span className="text-gray-500 text-[9px] uppercase font-black mr-1">TIPO:</span>
                                   <span className="text-[#00D2AD] text-xs font-mono">{order.input_data.tipo}</span>
                                </div>
                             )}
                             {order.input_data?.imei && (
                                <div className="bg-[#0f172a] px-3 py-1.5 rounded-lg border border-[#334155] inline-block">
                                   <span className="text-gray-500 text-[9px] uppercase font-black mr-1">IMEI:</span>
                                   <span className="text-gray-300 text-xs font-mono">{order.input_data.imei}</span>
                                </div>
                             )}
{order.input_data?.email && (
                                 <div className="bg-[#0f172a] px-3 py-1.5 rounded-lg border border-[#334155] inline-block">
                                    <span className="text-gray-500 text-[9px] uppercase font-black mr-1">E-MAIL:</span>
                                    <span className="text-gray-300 text-xs font-mono">{order.input_data.email}</span>
                                 </div>
                              )}
                              {order.input_data?.whatsapp && (
                                 <div className="bg-[#0f172a] px-3 py-1.5 rounded-lg border border-[#00D2AD]/30 inline-block">
                                    <span className="text-gray-500 text-[9px] uppercase font-black mr-1">WHATSAPP:</span>
                                    <span className="text-[#00D2AD] text-xs font-mono">{order.input_data.whatsapp}</span>
                                 </div>
                              )}
                          </div>
                       ) : (
                          <span className="text-gray-500 text-xs">N/A</span>
                       )}
                    </td>
                    <td className="px-6 py-7">
                       <span className="text-white font-black text-sm">R$ {order.total_price.toFixed(2)}</span>
                    </td>
                    <td className="px-6 py-7 text-center">
                       <div className="flex flex-col items-center gap-2">
                          <span className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest shadow-lg ${
                            order.status === 'Concluído' ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/30' :
                            order.status === 'Rejeitado' ? 'bg-red-500/20 text-red-500 border border-red-500/30' :
                            'bg-[#FFC107]/20 text-[#FFC107] border border-[#FFC107]/30 shadow-[0_0_10px_rgba(255,193,7,0.1)]'
                          }`}>
                            {order.status === 'Concluído' ? (
                              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg>
                            ) : order.status === 'Rejeitado' ? (
                              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/></svg>
                            ) : (
                              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="animate-pulse"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
                            )}
                            {order.status}
                          </span>
                                                 {/* Botão para ver credenciais se for aluguel */}
                          {order.rentals && order.rentals.length > 0 && (() => {
                            const rental = order.rentals[0];
                            const isExpired = new Date(rental.expires_at).getTime() <= Date.now();

                            return (
                              <div className={`mt-3 bg-[#0f172a] p-4 rounded-xl border ${isExpired ? 'border-red-500/30' : 'border-[#00D2AD]/30'} text-left min-w-[200px] animate-in zoom-in duration-300`}>
                                 <div className="flex items-center justify-between mb-2">
                                   <p className={`${isExpired ? 'text-red-400' : 'text-[#00D2AD]'} text-[10px] font-black uppercase tracking-tighter`}>
                                     {isExpired ? '⛔ Aluguel Expirado' : '🔑 Dados de Acesso'}
                                   </p>
                                   {isExpired && (
                                     <span className="text-[9px] font-bold uppercase bg-red-500/10 text-red-400 px-2 py-0.5 rounded border border-red-500/20">Finalizado</span>
                                   )}
                                 </div>

                                 {isExpired ? (
                                   <div className="p-3 bg-red-500/5 rounded-lg border border-red-500/10 text-center">
                                     <p className="text-gray-400 text-[11px] font-medium">O tempo deste aluguel encerrou.</p>
                                     <p className="text-[10px] text-gray-500 mt-1">A senha é renovada para o próximo usuário.</p>
                                   </div>
                                 ) : (
                                   <div className="space-y-2">
                                      <div className="flex items-center justify-between bg-[#1e293b]/50 px-3 py-1.5 rounded-lg border border-[#334155]/50 gap-2">
                                         <p className="text-white text-xs font-mono truncate select-all flex-1">
                                            <span className="text-[#00D2AD] font-bold text-[9px] uppercase mr-1.5">Email:</span>
                                            {rental.credentials?.email}
                                         </p>
                                         <CopyButton text={rental.credentials?.email || ''} />
                                      </div>
                                      <div className="flex items-center justify-between bg-[#1e293b]/50 px-3 py-1.5 rounded-lg border border-[#334155]/50 gap-2">
                                         <p className="text-white text-xs font-mono truncate select-all flex-1">
                                            <span className="text-[#00D2AD] font-bold text-[9px] uppercase mr-1.5">Senha:</span>
                                            {rental.credentials?.password}
                                         </p>
                                         <CopyButton text={rental.credentials?.password || ''} />
                                      </div>
                                   </div>
                                 )}

                                 <div className="mt-4 pt-4 border-t border-[#334155] flex items-center justify-between">
                                    <span className="text-gray-500 text-[9px] uppercase font-bold">{isExpired ? 'Status:' : 'Expira em:'}</span>
                                    <CountdownTimer expiryDate={rental.expires_at} />
                                 </div>
                              </div>
                            );
                          })()}

                          {/* Botão de Download para Arquivos e Métodos */}
                          {order.status === 'Concluído' && order.services?.download_url && (
                             <a 
                               href={order.services.download_url} 
                               target="_blank" 
                               rel="noopener noreferrer"
                               className="mt-3 w-full bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] py-3 px-4 rounded-xl font-black uppercase text-[10px] tracking-widest shadow-[0_10px_20px_rgba(0,210,173,0.2)] transition-all flex items-center justify-center gap-2"
                             >
                               <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                               BAIXAR ARQUIVO / ACESSAR
                             </a>
                           )}
                       </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-8 py-20 text-center">
                     <div className="flex flex-col items-center gap-4">
                        <div className="w-16 h-16 rounded-full bg-[#0f172a] flex items-center justify-center text-3xl">📝</div>
                        <p className="text-gray-500 font-bold uppercase tracking-widest text-xs">Você ainda não realizou nenhum pedido.</p>
                     </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-12 bg-[#112328] border border-[#00D2AD]/20 rounded-3xl p-8 flex flex-col md:flex-row items-center justify-between gap-6">
         <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#00D2AD]/10 flex items-center justify-center text-3xl text-[#00D2AD]">💡</div>
            <div>
               <h4 className="text-white font-black text-lg uppercase italic">Dica Importante</h4>
               <p className="text-gray-500 text-sm">O prazo médio de processamento é de 30 minutos em horário comercial.</p>
            </div>
         </div>
         <button onClick={() => window.location.reload()} className="bg-[#00D2AD] text-[#0f172a] px-8 py-4 rounded-2xl font-black uppercase text-xs tracking-widest shadow-xl hover:-translate-y-1 transition-all">Atualizar Histórico</button>
      </div>
    </div>
  );
}
