"use client";
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import AdminNav from '@/components/admin/AdminNav';
import { fetchAuthSession, getStoredAccessToken } from '@/lib/auth';

const brl = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const fmtCpf = (c?: string | null) => {
  const d = (c || '').replace(/\D/g, '');
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : '—';
};
const fmtPhone = (p?: string | null): string => {
  const raw = p || '';
  if (raw.startsWith('+55')) return fmtPhone(raw.slice(3));
  if (raw.startsWith('+')) return raw;
  const d = raw.replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return raw || 'sem telefone';
};

async function getToken() {
  await fetchAuthSession();
  let token = getStoredAccessToken();
  if (!token) token = (await supabase.auth.getSession()).data.session?.access_token || null;
  return token;
}

export default function ConciliacaoPage() {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<any>(null);
  const [searchError, setSearchError] = useState('');
  const [amount, setAmount] = useState('');
  const [isTest, setIsTest] = useState(false);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    (async () => {
      const { session, profile } = await fetchAuthSession();
      if (!session) return router.push('/login');
      if (profile?.role !== 'admin') router.push('/');
    })();
  }, [router]);

  async function handleSearch(e?: React.FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    if (q.length < 3) { setSearchError('Digite o e-mail, CPF, telefone ou nome do cliente.'); return; }
    setSearching(true); setSearchError(''); setResults(null); setSelected(null);
    try {
      const token = await getToken();
      const res = await fetch(`/api/admin/clientes?q=${encodeURIComponent(q)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro na busca');
      setResults(data.results);
      if (data.results.length === 1) setSelected(data.results[0]);
      if (data.results.length === 0) setSearchError('Nenhum cliente encontrado.');
    } catch (err: any) {
      setSearchError(err.message);
    }
    setSearching(false);
  }

  async function handleCredit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) { alert('Busque e selecione o cliente primeiro.'); return; }
    if (!amount) { alert('Por favor, preencha o valor.'); return; }

    if (!confirm(`Deseja adicionar R$ ${amount} na conta de ${selected.username || ''} (${selected.email})?`)) return;

    setLoading(true);
    try {
      const token = await getToken();
      const response = await fetch('/api/admin/credit-manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token || ''}` },
        body: JSON.stringify({ userId: selected.id, amount: parseFloat(amount), isTest }),
      });
      const result = await response.json();

      if (result.success) {
        alert(result.message);
        setAmount('');
        setIsTest(false);
        setSelected({ ...selected, balance: Number(selected.balance || 0) + parseFloat(amount) });
      } else {
        alert('Erro: ' + (result.error || 'Falha ao creditar'));
      }
    } catch (err: any) {
      alert('Erro técnico: ' + err.message);
    }
    setLoading(false);
  }

  return (
    <div className="max-w-6xl mx-auto py-10 px-4">
      <AdminNav />

      <div className="mb-10">
        <h1 className="text-4xl font-black text-white uppercase italic tracking-tighter">
          ADICIONAR SALDO <span className="text-[#00D2AD]">MANUAL</span>
        </h1>
        <p className="text-gray-500 text-xs font-bold uppercase tracking-widest mt-2">
          Adicione saldo diretamente na conta de um cliente de forma rápida.
        </p>
      </div>

      <div className="max-w-xl bg-[#0f172a]/50 p-8 rounded-3xl border border-white/5 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-[#00D2AD]/5 blur-[100px] rounded-full pointer-events-none" />

        {/* 1. Buscar cliente */}
        <form onSubmit={handleSearch} className="relative z-10 mb-6">
          <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest ml-1 mb-2 block">
            Cliente (e-mail, CPF ou telefone)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="flex-1 min-w-0 bg-black/40 border border-white/5 rounded-xl px-4 py-3 text-white focus:border-[#00D2AD]/50 outline-none transition-all placeholder:text-gray-700 font-bold"
              placeholder="cliente@email.com, CPF ou (11) 98765-4321"
            />
            <button
              type="submit"
              disabled={searching}
              className="shrink-0 px-5 rounded-xl bg-[#1e293b] border border-[#00D2AD]/30 text-[#00D2AD] font-black text-xs uppercase tracking-widest hover:bg-[#00D2AD]/10 disabled:opacity-50 transition-all"
            >
              {searching ? '...' : '🔎 Buscar'}
            </button>
          </div>
          {searchError && <p className="text-red-400 text-xs font-bold mt-2 ml-1">⚠️ {searchError}</p>}

          {/* Varios clientes encontrados: escolher */}
          {results && results.length > 1 && !selected && (
            <div className="mt-3 border border-white/5 rounded-xl overflow-hidden divide-y divide-white/5 max-h-72 overflow-y-auto">
              {results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelected(r)}
                  className="w-full text-left px-4 py-3 bg-black/20 hover:bg-[#00D2AD]/5 transition-colors"
                >
                  <p className="text-white text-sm font-black uppercase italic truncate">{r.username || '—'}</p>
                  <p className="text-gray-400 text-xs truncate">{r.email} · {fmtCpf(r.cpf)} · {fmtPhone(r.phone)}</p>
                </button>
              ))}
            </div>
          )}
        </form>

        {/* Cliente selecionado */}
        {selected && (
          <div className="relative z-10 mb-6 bg-[#00D2AD]/5 border border-[#00D2AD]/30 rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[9px] text-[#00D2AD] font-black uppercase tracking-widest">Cliente selecionado</p>
                <p className="text-white font-black uppercase italic truncate">{selected.username || '—'}</p>
                <p className="text-gray-300 text-xs break-all">{selected.email}</p>
                <p className="text-gray-500 text-xs mt-0.5">CPF {fmtCpf(selected.cpf)} · {fmtPhone(selected.phone)}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[9px] text-gray-500 font-black uppercase tracking-widest">Saldo</p>
                <p className="text-[#00D2AD] font-black">{brl(Number(selected.balance))}</p>
                {results && results.length > 1 && (
                  <button type="button" onClick={() => setSelected(null)} className="text-[9px] text-gray-400 hover:text-white font-black uppercase tracking-widest mt-1">
                    trocar
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. Valor e creditar */}
        <form onSubmit={handleCredit} className="relative z-10 flex flex-col gap-6">
          <div>
            <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest ml-1 mb-2 block">
              Valor a Adicionar (R$)
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-black">R$</span>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-black/40 border border-white/5 rounded-xl pl-12 pr-4 py-3 text-white focus:border-[#00D2AD]/50 outline-none transition-all placeholder:text-gray-700 font-black text-lg"
                placeholder="0.00"
              />
            </div>
          </div>

          <label className="flex items-center gap-3 p-4 bg-[#1e293b]/50 border border-white/5 rounded-xl cursor-pointer hover:bg-[#1e293b] transition-all">
            <input
              type="checkbox"
              checked={isTest}
              onChange={(e) => setIsTest(e.target.checked)}
              className="w-5 h-5 accent-[#00D2AD] rounded bg-black/40 border-white/10"
            />
            <div>
              <span className="block text-sm font-black text-white uppercase tracking-tighter">
                Isso é um Teste ou Cortesia
              </span>
              <span className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mt-0.5">
                Marque para NÃO contar nas vendas de hoje.
              </span>
            </div>
          </label>

          <button
            type="submit"
            disabled={loading || !selected}
            className={`w-full py-4 rounded-xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${
              loading || !selected
                ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                : 'bg-[#00D2AD] text-[#0f172a] hover:bg-[#00BDA0] shadow-[0_10px_20px_rgba(0,210,173,0.2)] hover:-translate-y-1'
            }`}
          >
            {loading ? 'PROCESSANDO...' : selected ? 'CREDITAR SALDO AGORA' : 'BUSQUE O CLIENTE PRIMEIRO'}
            {!loading && selected && <span className="text-lg">💰</span>}
          </button>
        </form>
      </div>

      <div className="mt-10 p-6 bg-blue-500/5 border border-blue-500/10 rounded-3xl max-w-xl">
        <p className="text-blue-400 text-[10px] font-black uppercase tracking-widest mb-2 flex items-center gap-2">
          <span>💡</span> Como usar esta tela
        </p>
        <p className="text-gray-400 text-xs leading-relaxed font-medium">
          Busque o cliente pelo <strong>e-mail, CPF ou telefone</strong>, confira se é a pessoa certa e coloque o valor. Se o cliente fez um PIX e o Asaas falhou em avisar o sistema, deixe a caixinha <strong>desmarcada</strong> para que conte no seu &quot;Entradas Hoje&quot;. Se for apenas um teste, marque a caixinha!
        </p>
      </div>
    </div>
  );
}
