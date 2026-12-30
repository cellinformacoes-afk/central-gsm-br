"use client";

import { useState, useEffect } from 'react';
import { proxy } from '@/lib/supabase-proxy';
import { fetchAuthSession } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import ModelSearchPanel from '@/components/ModelSearchPanel';

export default function BuscarModeloPage() {
  const [rentalServices, setRentalServices] = useState<any[]>([]);
  const [selectedService, setSelectedService] = useState<any>(null);
  const [purchaseLoading, setPurchaseLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    async function loadRentalServices() {
      try {
        const servData = await proxy
          .from('services')
          .select('*, categories(name, slug)')
          .eq('active', true);
        const list = (servData || []).filter(
          (s: any) => s.categories?.slug === 'aluguel-contas' || s.category_id === 1
        );
        setRentalServices(list);
      } catch {
        try {
          const res = await fetch(`/api/data?t=${Date.now()}`, { cache: 'no-store' });
          if (!res.ok) return;
          const json = await res.json();
          const list = (json.services || []).filter(
            (s: any) => s.categories?.slug === 'aluguel-contas' || s.category_id === 1
          );
          setRentalServices(list);
        } catch {}
      }
    }
    loadRentalServices();
  }, []);

  const handlePurchase = async () => {
    if (!selectedService) return;
    setPurchaseLoading(true);

    try {
      const { session } = await fetchAuthSession();
      if (!session) {
        router.push('/login');
        return;
      }

      const result = await proxy.rpc('purchase_service_v2', {
        p_user_id: session.user.id,
        p_service_id: selectedService.id,
        p_input_data: { imei: '', email: '', username: '' },
        p_quantity: 1,
      });

      if (result.status === 'error') {
        alert(result.message);
        if (result.message === 'Saldo insuficiente') router.push('/saldo');
        return;
      }

      if (result.type === 'rental' && result.credentials) {
        alert(
          `Aluguel realizado com sucesso! Suas credenciais:\n\n📧 ${result.credentials.email}\n🔑 ${result.credentials.password}\n\nVocê também pode vê-las na página 'Meus Pedidos'.`
        );
      } else if (result.type === 'rental_pending_stock') {
        alert(
          'Pagamento aprovado! No momento estamos sem contas em estoque. O administrador enviará sua conta em breve.'
        );
      } else {
        alert('Pedido realizado com sucesso!');
      }

      setSelectedService(null);
      router.push('/pedidos');
    } catch (error: any) {
      console.error(error);
      alert('Erro ao processar compra: ' + (error.message || 'Erro desconhecido'));
    } finally {
      setPurchaseLoading(false);
    }
  };

  return (
    <>
      {selectedService && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-[#0f172a]/90 backdrop-blur-md p-4 animate-in fade-in duration-300">
          <div className="bg-[#1e293b] max-w-md w-full rounded-3xl border border-[#00D2AD]/50 shadow-[0_0_50px_rgba(0,210,173,0.2)] overflow-hidden relative">
            <div className="p-8">
              <div className="flex justify-between items-start mb-6">
                <div>
                  <h2 className="text-2xl font-black text-white uppercase italic">
                    {selectedService.title}
                  </h2>
                  <p className="text-[#00D2AD] font-bold text-lg">
                    {new Intl.NumberFormat('pt-BR', {
                      style: 'currency',
                      currency: 'BRL',
                    }).format(selectedService.price)}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedService(null)}
                  className="text-gray-500 hover:text-white text-2xl font-bold"
                >
                  ×
                </button>
              </div>

              <div className="space-y-6">
                <p className="text-gray-400 text-sm leading-relaxed">
                  {selectedService.description ||
                    'Compre agora este serviço com ativação rápida e suporte garantido.'}
                </p>

                <div className="bg-[#112328] p-4 rounded-xl border border-[#00D2AD]/10 text-xs text-gray-400 font-medium">
                  📌 O prazo médio de entrega para este serviço é de{' '}
                  <span className="text-[#FFC107] font-black">
                    {selectedService.time_estimate || 'IMEDIATO'}
                  </span>
                  .
                </div>

                <button
                  onClick={handlePurchase}
                  disabled={purchaseLoading}
                  className="w-full bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] py-5 rounded-2xl font-black text-lg uppercase tracking-tighter shadow-xl transition-all hover:-translate-y-1"
                >
                  {purchaseLoading ? 'PROCESSANDO...' : 'CONFIRMAR COMPRA'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ModelSearchPanel
        rentalServices={rentalServices}
        onSelectService={(srv) => setSelectedService(srv)}
      />
    </>
  );
}
