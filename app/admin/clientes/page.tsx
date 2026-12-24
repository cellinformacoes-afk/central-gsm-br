"use client";
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminNav from '@/components/admin/AdminNav';
import { supabase } from '@/lib/supabase';
import { fetchAuthSession, getStoredAccessToken } from '@/lib/auth';
import { getCountry } from '@/lib/utils/countries';

const brl = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const dt = (s?: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const fmtCpf = (c?: string) => {
  const d = (c || '').replace(/\D/g, '');
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d || '—';
};
const fmtPhone = (p?: string) => {
  const raw = p || '';
  if (raw.startsWith('+55')) return fmtPhone(raw.slice(3));
  if (raw.startsWith('+')) return raw; // internacional: mostra como +DDI numero
  const d = raw.replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return raw;
};
// Link do WhatsApp: numero internacional (+DDI) ou brasileiro sem DDI
const waLink = (p: string) => {
  const d = p.replace(/\D/g, '');
  return `https://wa.me/${p.startsWith('+') ? d : `55${d}`}`;
};

async function getToken() {
  await fetchAuthSession(); // renova o token se precisar
  let token = getStoredAccessToken();
  if (!token) {
    const { data: { session } } = await supabase.auth.getSession();
    token = session?.access_token || null;
  }
  return token;
}

async function adminGet(url: string) {
  const token = await getToken();
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erro na consulta');
  return data;
}

async function adminPatch(url: string, body: any) {
  const token = await getToken();
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erro ao salvar alterações');
  return data;
}

const TX_LABEL: Record<string, string> = {
  pix: 'Depósito Pix',
  deposit: 'Depósito',
  credit_card: 'Cartão de Crédito',
  manual_credit: 'Crédito Manual',
  refund: 'Estorno / Devolução',
};

function TxStatus({ status }: { status: string }) {
  const s = (status || '').toLowerCase();
  const map: Record<string, [string, string]> = {
    success: ['Pago', 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/30'],
    manual: ['Manual', 'bg-[#3B82F6]/15 text-[#60A5FA] border-[#3B82F6]/30'],
    pending: ['Pendente', 'bg-[#FFC107]/15 text-[#FFC107] border-[#FFC107]/30'],
    failed: ['Falhou', 'bg-red-500/15 text-red-400 border-red-500/30'],
    cancelled: ['Cancelado', 'bg-red-500/15 text-red-400 border-red-500/30'],
    reversed: ['Estornado', 'bg-red-500/15 text-red-400 border-red-500/30'],
    duplicate: ['Duplicado', 'bg-gray-500/15 text-gray-400 border-gray-500/30'],
  };
  const [label, cls] = map[s] || [status, 'bg-gray-500/15 text-gray-300 border-gray-500/30'];
  return <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${cls}`}>{label}</span>;
}

function OrderStatus({ status }: { status: string }) {
  const cls =
    status === 'Concluído' ? 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/30' :
    status === 'Rejeitado' ? 'bg-red-500/15 text-red-400 border-red-500/30' :
    'bg-[#FFC107]/15 text-[#FFC107] border-[#FFC107]/30';
  return <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${cls}`}>{status}</span>;
}

function CopyText({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  if (!text) return null;
  return (
    <button
      onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); } catch {} }}
      className="ml-2 text-[9px] font-black uppercase tracking-widest text-gray-500 hover:text-[#00D2AD] transition-colors"
      title="Copiar"
    >
      {ok ? '✓ copiado' : 'copiar'}
    </button>
  );
}

export default function AdminClientesPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [depFilter, setDepFilter] = useState<'pagos' | 'todos'>('pagos');

  // Estados de edicao do cliente
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editCpf, setEditCpf] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [editSuccess, setEditSuccess] = useState('');

  useEffect(() => {
    (async () => {
      const { session, profile } = await fetchAuthSession();
      if (!session) return router.push('/login');
      if (profile?.role !== 'admin') router.push('/');
    })();
  }, [router]);

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    if (q.length < 3) { setError('Digite pelo menos 3 caracteres (e-mail, nome, CPF ou telefone).'); return; }
    setSearching(true); setError(''); setDetail(null); setResults(null);
    try {
      const data = await adminGet(`/api/admin/clientes?q=${encodeURIComponent(q)}`);
      setResults(data.results);
      if (data.results.length === 1) openClient(data.results[0].id);
    } catch (err: any) {
      setError(err.message);
    }
    setSearching(false);
  }

  async function openClient(id: string) {
    setLoadingDetail(true); setError(''); setEditing(false); setEditError(''); setEditSuccess('');
    try {
      const data = await adminGet(`/api/admin/clientes?id=${encodeURIComponent(id)}`);
      setDetail(data);
      setDepFilter('pagos');
    } catch (err: any) {
      setError(err.message);
    }
    setLoadingDetail(false);
  }

  function startEdit() {
    if (!detail?.profile) return;
    const pr = detail.profile;
    setEditName(pr.name || '');
    setEditEmail(pr.email || '');
    setEditCpf(pr.cpf ? fmtCpf(pr.cpf) : '');
    setEditPhone(pr.phone || '');
    setEditError('');
    setEditSuccess('');
    setEditing(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail?.profile) return;
    setSavingEdit(true); setEditError(''); setEditSuccess('');
    try {
      const updated = await adminPatch('/api/admin/clientes', {
        id: detail.profile.id,
        name: editName,
        email: editEmail,
        cpf: editCpf,
        phone: editPhone,
      });
      setDetail(updated);
      setEditing(false);
      setEditSuccess('Dados do cliente atualizados com sucesso!');
      // Atualiza tambem a lista de resultados se ela estiver carregada
      setResults((prev) => prev ? prev.map((r) => r.id === updated.profile.id ? {
        ...r,
        username: updated.profile.name,
        email: updated.profile.email,
        cpf: updated.profile.cpf,
        phone: updated.profile.phone,
      } : r) : prev);
    } catch (err: any) {
      setEditError(err.message);
    }
    setSavingEdit(false);
  }

  const p = detail?.profile;
  const s = detail?.summary;
  const deposits: any[] = detail
    ? depFilter === 'pagos'
      ? detail.deposits.filter((t: any) => t.status === 'success' || t.status === 'manual')
      : detail.deposits
    : [];

  return (
    <div className="max-w-7xl mx-auto py-6">
      <AdminNav />

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
        <div>
          <h1 className="text-4xl font-black text-white uppercase italic tracking-tighter">
            CONSULTAR <span className="text-[#00D2AD]">CLIENTE</span>
          </h1>
          <p className="text-gray-500 text-xs font-bold uppercase tracking-widest mt-2">
            Busque por e-mail, nome, CPF ou telefone e veja todos os dados e o histórico completo
          </p>
        </div>
      </div>

      <form onSubmit={search} className="flex flex-col sm:flex-row gap-3 mb-8">
        <div className="relative flex-1">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="E-mail, nome, CPF ou telefone do cliente..."
            className="w-full bg-[#1e293b] border border-[#334155] rounded-2xl py-4 pl-12 pr-4 text-white text-sm font-medium focus:border-[#00D2AD] focus:ring-1 focus:ring-[#00D2AD]/30 outline-none transition-all"
            autoFocus
          />
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="absolute left-4 top-1/2 -translate-y-1/2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
        </div>
        <button
          disabled={searching}
          className="bg-[#00D2AD] hover:bg-[#00BDA0] disabled:opacity-60 text-[#0f172a] px-8 py-4 rounded-2xl font-black uppercase text-xs tracking-widest shadow-[0_10px_20px_rgba(0,210,173,0.2)] transition-all"
        >
          {searching ? 'Buscando...' : '🔎 Consultar'}
        </button>
      </form>

      {error && (
        <div className="mb-6 p-4 bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl font-bold">⚠️ {error}</div>
      )}

      {/* Lista de resultados (quando mais de um cliente bate com a busca) */}
      {results && results.length !== 1 && !detail && (
        <div className="bg-[#1e293b] rounded-3xl border border-[#334155] overflow-hidden mb-8">
          <div className="px-6 py-4 border-b border-[#334155] text-[10px] font-black uppercase tracking-[0.2em] text-gray-500">
            {results.length === 0 ? 'Nenhum cliente encontrado' : `${results.length} cliente(s) encontrado(s)${results.length === 30 ? ' — refine a busca para ver outros' : ''}`}
          </div>
          {results.map((r) => (
            <button
              key={r.id}
              onClick={() => openClient(r.id)}
              className="w-full text-left px-6 py-4 border-b border-[#334155]/40 last:border-0 hover:bg-[#00D2AD]/5 transition-colors flex flex-col md:flex-row md:items-center gap-1 md:gap-6"
            >
              <span className="text-white font-black text-sm uppercase italic md:w-64 truncate">{r.username || '—'}</span>
              <span className="text-gray-300 text-sm md:flex-1 truncate">{r.email}</span>
              <span className="text-gray-500 text-xs font-mono md:w-36">{fmtCpf(r.cpf)}</span>
              <span className="text-gray-500 text-xs font-mono md:w-40">{r.phone ? fmtPhone(r.phone) : 'sem telefone'}</span>
              <span className="text-[#00D2AD] font-black text-sm md:w-28 md:text-right">{brl(Number(r.balance))}</span>
            </button>
          ))}
        </div>
      )}

      {loadingDetail && (
        <div className="py-20 text-center text-gray-500 font-bold uppercase tracking-widest text-xs animate-pulse">Carregando dados do cliente...</div>
      )}

      {detail && !loadingDetail && (
        <>
          {results && results.length > 1 && (
            <button onClick={() => setDetail(null)} className="mb-4 text-xs font-black uppercase tracking-widest text-gray-400 hover:text-[#00D2AD]">
              ← Voltar para a lista ({results.length})
            </button>
          )}

          {/* Dados do cliente */}
          <div className="bg-gradient-to-br from-[#1e293b] to-[#0f172a] rounded-3xl border border-[#00D2AD]/20 p-6 md:p-8 mb-6 shadow-2xl">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-[#00D2AD] text-[#0f172a] font-black text-2xl flex items-center justify-center shrink-0">
                  {(p.name || p.email || '?').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 className="text-white font-black text-2xl uppercase italic tracking-tight truncate">{p.name || 'Sem nome'}</h2>
                  <p className="text-gray-500 text-[10px] font-bold uppercase tracking-widest mt-1">
                    Cliente desde {dt(p.created_at)} · Último login {dt(p.last_sign_in_at)}
                    {p.role === 'admin' && <span className="ml-2 text-[#FFC107]">· ADMIN</span>}
                    {p.plan && p.plan !== 'free' && <span className="ml-2 text-[#8B5CF6]">· Plano {p.plan}</span>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {!editing && (
                  <button
                    onClick={startEdit}
                    className="bg-[#1e293b] hover:bg-[#00D2AD]/15 border border-[#334155] hover:border-[#00D2AD]/50 text-white hover:text-[#00D2AD] px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all"
                  >
                    ✏️ Editar dados
                  </button>
                )}
                <div className="bg-[#00D2AD]/10 border border-[#00D2AD]/30 rounded-2xl px-6 py-4 text-right shrink-0">
                  <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">Saldo na conta</p>
                  <p className="text-[#00D2AD] font-black text-3xl tracking-tighter">{brl(p.balance)}</p>
                </div>
              </div>
            </div>

            {editSuccess && (
              <div className="mt-4 p-3 bg-[#25D366]/10 border border-[#25D366]/30 text-[#25D366] text-xs rounded-xl font-bold">
                ✅ {editSuccess}
              </div>
            )}

            {editing && (
              <form onSubmit={saveEdit} className="mt-6 bg-[#0f172a] border border-[#00D2AD]/30 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] text-[#00D2AD] font-black uppercase tracking-widest">✏️ Editar dados da conta</p>
                  <button type="button" onClick={() => setEditing(false)} className="text-[10px] text-gray-400 hover:text-white font-black uppercase tracking-widest">
                    Cancelar
                  </button>
                </div>

                {editError && (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl font-bold">⚠️ {editError}</div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[9px] text-gray-500 font-black uppercase tracking-widest ml-1 mb-1 block">Nome completo</label>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full bg-[#1e293b] border border-[#334155] rounded-xl px-4 py-2.5 text-white text-sm font-medium focus:border-[#00D2AD] outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-gray-500 font-black uppercase tracking-widest ml-1 mb-1 block">E-mail</label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full bg-[#1e293b] border border-[#334155] rounded-xl px-4 py-2.5 text-white text-sm font-mono focus:border-[#00D2AD] outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-gray-500 font-black uppercase tracking-widest ml-1 mb-1 block">CPF (deixe vazio para limpar)</label>
                    <input
                      type="text"
                      value={editCpf}
                      onChange={(e) => setEditCpf(e.target.value)}
                      placeholder="000.000.000-00"
                      className="w-full bg-[#1e293b] border border-[#334155] rounded-xl px-4 py-2.5 text-white text-sm font-mono focus:border-[#00D2AD] outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-gray-500 font-black uppercase tracking-widest ml-1 mb-1 block">Telefone / WhatsApp (ex: +5511987654321)</label>
                    <input
                      type="text"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="+5511987654321"
                      className="w-full bg-[#1e293b] border border-[#334155] rounded-xl px-4 py-2.5 text-white text-sm font-mono focus:border-[#00D2AD] outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-5 py-2.5 rounded-xl bg-[#1e293b] border border-[#334155] text-gray-300 hover:text-white text-[10px] font-black uppercase tracking-widest"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-6 py-2.5 rounded-xl bg-[#00D2AD] hover:bg-[#00BDA0] disabled:opacity-60 text-[#0f172a] text-[10px] font-black uppercase tracking-widest"
                  >
                    {savingEdit ? 'Salvando...' : '💾 Salvar alterações'}
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-6">
              <div className="bg-[#0f172a] border border-[#334155] rounded-xl px-4 py-3">
                <p className="text-[9px] text-gray-500 font-black uppercase tracking-widest">E-mail</p>
                <p className="text-white text-sm font-mono break-all">{p.email}<CopyText text={p.email} /></p>
              </div>
              <div className="bg-[#0f172a] border border-[#334155] rounded-xl px-4 py-3">
                {p.country && p.country !== 'BR' && p.document_number ? (
                  <>
                    <p className="text-[9px] text-gray-500 font-black uppercase tracking-widest">
                      {p.document_type || 'Documento'} · {getCountry(p.country).flag} {getCountry(p.country).name}
                    </p>
                    <p className="text-white text-sm font-mono">{p.document_number}<CopyText text={p.document_number} /></p>
                  </>
                ) : (
                  <>
                    <p className="text-[9px] text-gray-500 font-black uppercase tracking-widest">CPF</p>
                    <p className={`text-sm font-mono ${p.cpf ? 'text-white' : 'text-red-400'}`}>{p.cpf ? fmtCpf(p.cpf) : 'Não informado'}<CopyText text={p.cpf} /></p>
                  </>
                )}
              </div>
              <div className="bg-[#0f172a] border border-[#334155] rounded-xl px-4 py-3">
                <p className="text-[9px] text-gray-500 font-black uppercase tracking-widest">Telefone / WhatsApp</p>
                {p.phone ? (
                  <p className="text-white text-sm font-mono">
                    <a href={waLink(p.phone)} target="_blank" rel="noopener noreferrer" className="hover:text-[#25D366]">
                      {fmtPhone(p.phone)}
                    </a>
                    <CopyText text={p.phone} />
                  </p>
                ) : (
                  <p className="text-red-400 text-sm font-mono">Não informado</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
              {[
                ['Total depositado', brl(s.totalDeposited), `${s.depositsCount} depósito(s) pago(s)`],
                ['Total em pedidos', brl(s.totalSpent), `${s.ordersCount} pedido(s)`],
                ['Crédito manual', brl(s.totalManual), 'cortesias / ajustes'],
                ['Última compra', s.lastOrder ? new Date(s.lastOrder).toLocaleDateString('pt-BR') : '—', s.firstOrder ? `1ª compra ${new Date(s.firstOrder).toLocaleDateString('pt-BR')}` : 'nenhuma compra'],
              ].map(([label, value, sub]) => (
                <div key={label} className="bg-[#0f172a]/60 border border-[#334155]/60 rounded-xl px-4 py-3">
                  <p className="text-[9px] text-gray-500 font-black uppercase tracking-widest">{label}</p>
                  <p className="text-white font-black text-lg tracking-tight">{value}</p>
                  <p className="text-gray-500 text-[10px] font-bold">{sub}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Historicos lado a lado */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Depositos */}
            <div className="bg-[#1e293b] rounded-3xl border border-[#334155] overflow-hidden flex flex-col">
              <div className="px-6 py-4 border-b border-[#334155] flex items-center justify-between gap-3">
                <h3 className="text-white font-black uppercase italic tracking-tight">💰 Histórico de Depósitos</h3>
                <div className="flex bg-[#0f172a] rounded-lg p-1 border border-[#334155]">
                  {(['pagos', 'todos'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setDepFilter(f)}
                      className={`px-3 py-1 rounded-md text-[9px] font-black uppercase tracking-widest transition-all ${depFilter === f ? 'bg-[#00D2AD] text-[#0f172a]' : 'text-gray-400 hover:text-white'}`}
                    >
                      {f === 'pagos' ? 'Pagos' : `Todos (${detail.deposits.length})`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="max-h-[640px] overflow-y-auto divide-y divide-[#334155]/40">
                {deposits.length === 0 ? (
                  <p className="px-6 py-12 text-center text-gray-500 text-xs font-bold uppercase tracking-widest">Nenhum depósito</p>
                ) : deposits.map((t: any) => (
                  <div key={t.id} className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02]">
                    <div className="min-w-0">
                      <p className="text-white text-sm font-bold truncate">{TX_LABEL[t.type] || t.type}</p>
                      <p className="text-gray-500 text-[10px] font-medium truncate">{dt(t.created_at)}{t.description ? ` · ${t.description}` : ''}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className={`font-black text-sm ${Number(t.amount) >= 0 ? 'text-[#25D366]' : 'text-red-400'}`}>
                        {Number(t.amount) >= 0 ? '+' : ''}{brl(Number(t.amount))}
                      </span>
                      <TxStatus status={t.status} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Pedidos */}
            <div className="bg-[#1e293b] rounded-3xl border border-[#334155] overflow-hidden flex flex-col">
              <div className="px-6 py-4 border-b border-[#334155] flex items-center justify-between">
                <h3 className="text-white font-black uppercase italic tracking-tight">🛒 Histórico de Pedidos</h3>
                <span className="text-[10px] text-gray-500 font-black uppercase tracking-widest">{detail.orders.length} no total</span>
              </div>
              <div className="max-h-[640px] overflow-y-auto divide-y divide-[#334155]/40">
                {detail.orders.length === 0 ? (
                  <p className="px-6 py-12 text-center text-gray-500 text-xs font-bold uppercase tracking-widest">Nenhum pedido</p>
                ) : detail.orders.map((o: any) => {
                  const info = o.input_data || {};
                  const extra = [info.imei && `IMEI ${info.imei}`, info.email && info.email, info.whatsapp && `WA ${info.whatsapp}`, info.quantity > 1 && `${info.quantity}x`].filter(Boolean).join(' · ');
                  const cred = o.credentials || null;
                  const credLogin = cred ? (cred.email || cred.username || cred.login || '') : '';
                  const credPass = cred ? (cred.password || cred.senha || cred.pass || '') : '';
                  return (
                    <div key={o.id} className="px-6 py-3.5 hover:bg-white/[0.02]">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-white text-sm font-bold uppercase italic truncate">{o.title}</p>
                          <p className="text-gray-500 text-[10px] font-medium truncate">
                            {dt(o.created_at)} · #{o.id.slice(0, 8)}{extra ? ` · ${extra}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="text-white font-black text-sm">{brl(o.total_price)}</span>
                          <OrderStatus status={o.status} />
                        </div>
                      </div>
                      {(credLogin || credPass) && (
                        <div className="mt-2 bg-[#0f172a] border border-[#00D2AD]/20 rounded-xl px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono">
                          {credLogin && (
                            <span className="text-gray-300 break-all">
                              <span className="text-[#00D2AD] font-black text-[9px] uppercase tracking-wider mr-1">Login:</span>
                              {credLogin}
                              <CopyText text={credLogin} />
                            </span>
                          )}
                          {credPass && (
                            <span className="text-gray-300 break-all">
                              <span className="text-[#00D2AD] font-black text-[9px] uppercase tracking-wider mr-1">Senha:</span>
                              {credPass}
                              <CopyText text={credPass} />
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
