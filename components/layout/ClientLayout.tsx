"use client";
import { Inter } from 'next/font/google';
import Link from 'next/link';
import { useState, useEffect, useCallback } from 'react';
import { proxy } from '@/lib/supabase-proxy';
import { fetchAuthSession, getStoredAccessToken } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import Footer from '@/components/layout/Footer';
import ChristmasTheme, { ChristmasLights, ChristmasBanner } from '@/components/ChristmasTheme';
import NewYear2027 from '@/components/NewYear2027';
import CompleteProfileModal from '@/components/CompleteProfileModal';

export default function ClientLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [pendingResets, setPendingResets] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeIcon, setNoticeIcon] = useState('⚠️');
  const router = useRouter();

  const loadSession = useCallback(async () => {
    const { session: s, profile: p } = await fetchAuthSession();
    setSession(s);
    setProfile(p);
    if (p?.role === 'admin') fetchPendingResets();
  }, []);

  useEffect(() => {
    loadSession();
    const interval = setInterval(loadSession, 60000);
    const onVisible = () => { if (!document.hidden) loadSession(); };
    document.addEventListener('visibilitychange', onVisible);
    const onFocus = () => loadSession();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadSession]);

  async function fetchPendingResets() {
    try {
      const data = await proxy.from('service_accounts').select('*').eq('status', 'pending_reset');
      setPendingResets(Array.isArray(data) ? data.length : 0);
    } catch (err) {
      console.error('Error fetching pending resets:', err);
    }
  }

  useEffect(() => {
    async function fetchNotice() {
      try {
        const data = await proxy
          .from('site_notice')
          .select('message, enabled')
          .eq('id', 1)
          .single();
        if (data && data.enabled && data.message) {
          let msg = data.message;
          let ic = '⚠️';
          const match = msg.match(/^(⚠️|ℹ️|🚀|📢|✅|🔥)\|/);
          if (match) {
            ic = match[1];
            msg = msg.substring(match[0].length);
          }
          setNoticeIcon(ic);
          setNotice(msg);
        }
      } catch (err) {
        console.error('Error fetching site notice:', err);
      }
    }
    fetchNotice();
  }, []);

  useEffect(() => {
    if (!session?.user?.id) return;
    let stopped = false;
    const checkPendingPix = async () => {
      try {
        const token = getStoredAccessToken();
        if (!token || stopped) return;
        const grace = new Date(Date.now() - 2 * 60 * 1000).toISOString();
        const data = await proxy
          .from('transactions')
          .select('external_id')
          .eq('user_id', session.user.id)
          .eq('status', 'pending')
          .eq('type', 'pix')
          .lte('created_at', grace)
          .limit(1);
        if (!data || data.length === 0) return;
        await fetch('/api/pix/check-pending', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
        });
      } catch (e) {}
    };
    checkPendingPix();
    const interval = setInterval(checkPendingPix, 60000);
    return () => { stopped = true; clearInterval(interval); };
  }, [session?.user?.id]);

  const handleLogout = async () => {
    try {
      const key = Object.keys(localStorage).find(k => k.endsWith('-auth-token'));
      if (key) localStorage.removeItem(key);
    } catch {}
    setSession(null);
    setProfile(null);
    setIsMenuOpen(false);
    router.push('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0f172a]">
      {/* Sticky Navbar */}
      <header className="sticky top-0 z-50 w-full bg-[#1e293b]/90 backdrop-blur-md border-b border-[#334155] shadow-lg">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          {session && (
            <button
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="md:hidden p-2 text-gray-400 hover:text-white"
            >
              {isMenuOpen ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
              )}
            </button>
          )}

          <Link href="/" className={`flex flex-col justify-center flex-1 md:flex-none ${session ? 'ml-2' : ''} md:ml-0`}>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 md:w-10 md:h-10 bg-[#00D2AD]/20 rounded-md border-2 border-[#00D2AD] flex items-center justify-center relative overflow-hidden shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="relative z-10 w-4 h-4 md:w-5 md:h-5"><rect width="14" height="20" x="5" y="2" rx="2" ry="2" /><path d="M12 18h.01" /></svg>
              </div>
              <div className="flex flex-col overflow-hidden">
                <div className="flex items-baseline overflow-hidden">
                  <span className="text-white font-black text-sm md:text-xl italic tracking-tight uppercase truncate">JACKSON & ISRAEL</span>
                  <span className="text-[#00D2AD] font-black text-sm md:text-xl italic ml-1 drop-shadow-[0_0_5px_rgba(0,210,173,0.5)]">GSM</span>
                </div>
                <span className="text-[#00D2AD] text-[8px] md:text-[10px] font-bold tracking-[0.1em] md:tracking-[0.2em] mt-0.5 truncate uppercase">ALUGUEL DE BOX DIGITAL</span>
              </div>
            </div>
          </Link>

          {session && (
            <nav className="hidden md:flex items-center gap-6">
              <Link href="/" className="text-sm font-medium text-white hover:text-[#00D2AD] transition-colors">Início</Link>
              <Link href={profile?.role === 'admin' || (profile?.plan && profile?.plan !== 'free') ? '/planos/dashboard/frp' : '/planos'} className="text-sm font-medium text-gray-300 hover:text-[#00D2AD] transition-colors">Planos</Link>
              <Link href="/pedidos" className="text-sm font-medium text-gray-300 hover:text-[#00D2AD] transition-colors">Meus Pedidos</Link>
              <Link href="/saldo" className="text-sm font-medium text-gray-300 hover:text-[#00D2AD] transition-colors">Adicionar Saldo</Link>
              <Link href="/extrato" className="text-sm font-medium text-gray-300 hover:text-[#00D2AD] transition-colors">Ver extrato</Link>
              <Link href="/buscar-modelo" className="text-sm font-medium text-gray-300 hover:text-[#00D2AD] transition-colors flex items-center gap-1.5">
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                Buscar Modelo
              </Link>
              {profile?.role === 'admin' && (
                <Link href="/admin/estoque" className="flex items-center gap-2 text-xs md:text-sm font-black text-[#FFC107] hover:text-white transition-all border border-[#FFC107]/50 hover:border-[#FFC107] px-4 py-1.5 rounded-full uppercase ml-2 bg-[#FFC107]/10">
                  ADMIN
                  {pendingResets > 0 && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[10px] text-white animate-bounce">
                      {pendingResets}
                    </span>
                  )}
                </Link>
              )}
            </nav>
          )}

          <div className="flex items-center gap-2 md:gap-4">
            {session ? (
              <>
                <div className="flex items-center gap-1.5 md:gap-2 bg-[#00D2AD]/10 border border-[#00D2AD]/20 px-2 md:px-3 py-1 md:py-1.5 rounded-lg text-[10px] md:text-sm font-bold">
                  <span className="hidden xs:inline text-gray-400">Saldo:</span>
                  <span className="text-[#00D2AD]">
                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(profile?.balance || 0)}
                  </span>
                </div>
                <button
                  onClick={handleLogout}
                  className="hidden md:block text-gray-400 hover:text-white text-sm font-medium transition-colors"
                >
                  Sair
                </button>
                <Link href="/perfil" className="w-8 h-8 rounded-full bg-[#00D2AD] flex items-center justify-center text-[#0f172a] font-black text-xs shrink-0 shadow-[0_0_10px_rgba(0,210,173,0.3)]">
                  {profile?.username?.charAt(0).toUpperCase() || 'U'}
                </Link>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/buscar-modelo"
                  className="inline-flex items-center gap-1.5 border border-[#00D2AD]/40 hover:border-[#00D2AD] text-[#00D2AD] px-3 py-1.5 md:py-2 rounded-md font-bold text-xs md:text-sm transition-all uppercase"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                  Buscar Modelo
                </Link>
                <Link href="/login" className="bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] px-3 md:px-5 py-1.5 md:py-2 rounded-md font-bold text-xs md:text-sm shadow-[0_0_15px_rgba(0,210,173,0.3)] transition-all uppercase">
                  Entrar
                </Link>
              </div>
            )}
          </div>
        </div>

        {isMenuOpen && (
          <div className="md:hidden bg-[#1e293b] border-t border-[#334155] p-4 absolute w-full left-0 top-full z-[70] shadow-2xl animate-in slide-in-from-top duration-200">
            <nav className="flex flex-col gap-4">
              <Link href="/" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-white flex items-center gap-3 p-2 rounded-lg hover:bg-[#0f172a]">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>
                Início
              </Link>
              <Link href={profile?.role === 'admin' || (profile?.plan && profile?.plan !== 'free') ? '/planos/dashboard/frp' : '/planos'} onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-gray-300 flex items-center gap-3 p-2 rounded-lg hover:bg-[#0f172a]">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="14" x="2" y="5" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>
                Planos
              </Link>
              <Link href="/pedidos" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-gray-300 flex items-center gap-3 p-2 rounded-lg hover:bg-[#0f172a]">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><line x1="3" y1="6" x2="21" y2="6" /><path d="M16 10a4 4 0 0 1-8 0" /></svg>
                Meus Pedidos
              </Link>
              <Link href="/saldo" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-gray-300 flex items-center gap-3 p-2 rounded-lg hover:bg-[#0f172a]">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                Adicionar Saldo
              </Link>
              <Link href="/extrato" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-gray-300 flex items-center gap-3 p-2 rounded-lg hover:bg-[#0f172a]">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                Ver extrato
              </Link>
              <Link href="/buscar-modelo" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-gray-300 flex items-center gap-3 p-2 rounded-lg hover:bg-[#0f172a]">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                Buscar Modelo
              </Link>
              {profile?.role === 'admin' && (
                <div className="flex flex-col gap-2">
                  <span className="text-[10px] font-black text-gray-500 uppercase ml-2 tracking-widest">Painel Admin</span>
                  <Link href="/admin/estoque" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-white flex items-center gap-3 p-3 rounded-xl hover:bg-[#0f172a] border border-white/5">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m7.5 4.27 9 5.15" /><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" /></svg>
                    Estoque
                  </Link>
                  <Link href="/admin/servicos" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-white flex items-center gap-3 p-3 rounded-xl hover:bg-[#0f172a] border border-white/5">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                    Serviços
                  </Link>
                  <Link href="/admin/planos" onClick={() => setIsMenuOpen(false)} className="text-base font-bold text-white flex items-center gap-3 p-3 rounded-xl hover:bg-[#0f172a] border border-white/5">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="14" x="2" y="5" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>
                    Solicitações Planos
                  </Link>
                  <Link href="/admin/expirados" onClick={() => setIsMenuOpen(false)} className="text-base font-black text-[#FFC107] flex items-center justify-between p-3 rounded-xl hover:bg-[#0f172a] border border-[#FFC107]/20 bg-[#FFC107]/5">
                    <div className="flex items-center gap-3">
                      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                      Reset Manual
                    </div>
                    {pendingResets > 0 && (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-[11px] text-white">
                        {pendingResets}
                      </span>
                    )}
                  </Link>
                </div>
              )}
              <div className="h-px bg-[#334155] my-2" />
              <button
                onClick={handleLogout}
                className="text-base font-bold text-red-400 flex items-center gap-3 p-2 rounded-lg hover:bg-[#0f172a]"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
                Sair da Conta
              </button>
            </nav>
          </div>
        )}
        <ChristmasBanner />
        <ChristmasLights />
      </header>

      <ChristmasTheme />
      <NewYear2027 />

      {/* Cadastro incompleto (sem telefone / CPF / nome): trava o site ate completar — vale para todos, inclusive admin */}
      {session && profile &&
        (profile.missing?.name || profile.missing?.phone || profile.missing?.document) && (
          <CompleteProfileModal profile={profile} onDone={loadSession} onLogout={handleLogout} />
        )}

      {/* WhatsApp Floats (Grupo VIP + Suporte) */}
      <div className="fixed right-4 bottom-8 z-40 flex flex-col items-end gap-3">
        {/* Grupo VIP */}
        <a
          href="https://chat.whatsapp.com/DVDEXGVJXyHIGaZECYR63m"
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-center gap-3 bg-[#25D366] hover:bg-[#1fb356] pl-4 pr-5 py-3 rounded-full shadow-[0_10px_30px_rgba(37,211,102,0.45)] hover:scale-105 active:scale-95 transition-all"
          title="Entrar no Grupo VIP"
        >
          <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0 group-hover:rotate-12 transition-transform">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
          </span>
          <span className="flex flex-col leading-none text-left">
            <span className="text-white font-black text-sm uppercase tracking-tight">Grupo VIP</span>
            <span className="text-white/80 text-[9px] font-bold uppercase tracking-wider mt-0.5">Entrar agora</span>
          </span>
        </a>

        {/* Suporte */}
        <a
          href="https://wa.me/5511966959666?text=Vim%20pelo%20site%20Centralgsm"
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-center gap-3 bg-[#25D366] hover:bg-[#1fb356] pl-4 pr-5 py-3 rounded-full shadow-[0_10px_30px_rgba(37,211,102,0.45)] hover:scale-105 active:scale-95 transition-all"
          title="Falar com o Suporte"
        >
          <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0 group-hover:rotate-12 transition-transform">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
          </span>
          <span className="flex flex-col leading-none text-left">
            <span className="text-white font-black text-sm uppercase tracking-tight">Suporte</span>
            <span className="text-white/80 text-[9px] font-bold uppercase tracking-wider mt-0.5">Falar agora</span>
          </span>
        </a>

        {/* Balão de Aviso da Equipe */}
        {notice && (
          <div className={`relative max-w-[260px] rounded-2xl border bg-[#0f172a]/95 backdrop-blur shadow-[0_10px_30px_rgba(0,0,0,0.5)] animate-in slide-in-from-bottom-2 duration-300 ${
            noticeIcon === 'ℹ️' ? 'border-[#3B82F6]/40' :
            noticeIcon === '🚀' ? 'border-[#8B5CF6]/40' :
            noticeIcon === '✅' ? 'border-[#10B981]/40' :
            noticeIcon === '🔥' ? 'border-[#EF4444]/40' :
            'border-[#FFC107]/40'
          }`}>
            <button
              onClick={() => setNotice(null)}
              className={`absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[#1e293b] border border-[#334155] text-gray-400 hover:text-white flex items-center justify-center text-sm font-bold shadow transition-colors ${
                noticeIcon === 'ℹ️' ? 'hover:border-[#3B82F6]/50' :
                noticeIcon === '🚀' ? 'hover:border-[#8B5CF6]/50' :
                noticeIcon === '✅' ? 'hover:border-[#10B981]/50' :
                noticeIcon === '🔥' ? 'hover:border-[#EF4444]/50' :
                'hover:border-[#FFC107]/50'
              }`}
              aria-label="Fechar aviso"
              title="Fechar aviso"
            >
              ×
            </button>
            <div className="flex items-start gap-3 p-4 pt-3 pr-7">
              <span className={`text-lg leading-none mt-0.5 shrink-0 ${
                noticeIcon === 'ℹ️' ? 'text-[#3B82F6]' :
                noticeIcon === '🚀' ? 'text-[#8B5CF6]' :
                noticeIcon === '✅' ? 'text-[#10B981]' :
                noticeIcon === '🔥' ? 'text-[#EF4444]' :
                'text-[#FFC107]'
              }`}>{noticeIcon}</span>
              <p className="text-white text-sm leading-relaxed">{notice}</p>
            </div>
          </div>
        )}
      </div>

      <main className="flex-1 w-full max-w-7xl mx-auto p-4 md:p-8 mt-4 relative z-10">
        {children}
      </main>

      <Footer />
    </div>
  );
}
