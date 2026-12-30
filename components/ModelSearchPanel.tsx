"use client";

import { useState, useEffect, useRef, useMemo } from 'react';

interface ModelMatch {
  brand: string;
  model: string;
  code: string;
  cpu: string;
  ops: string[];
  isVariant?: boolean;
}

interface MatchedTool {
  key: string;
  name: string;
  officialUrl: string;
  serviceKeywords: string[];
  totalIndexed: number;
  totalMatches: number;
  matches: ModelMatch[];
}

interface UnmatchedTool {
  key: string;
  name: string;
  officialUrl: string;
  serviceKeywords: string[];
  totalIndexed: number;
}

interface SearchResponse {
  query: string;
  updatedAt: string | null;
  totalModels: number;
  tookMs: number;
  matchedTools: MatchedTool[];
  unmatchedTools: UnmatchedTool[];
}

interface ModelSearchPanelProps {
  rentalServices: any[];
  onSelectService: (service: any) => void;
}

const QUICK_EXAMPLES = [
  'Galaxy A14',
  'SM-A155M',
  'Redmi Note 12',
  'Moto G54',
  'Infinix Hot 50i',
  'Realme C71',
  'Galaxy S23',
  'POCO C65',
];

function normalizeTitle(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export default function ModelSearchPanel({
  rentalServices,
  onSelectService,
}: ModelSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [clientTookMs, setClientTookMs] = useState<number | null>(null);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    // Initial metadata load
    fetch('/api/buscar-modelo')
      .then((r) => r.json())
      .then((json) => setData((prev) => prev || json))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);

    const timer = setTimeout(async () => {
      const tStart = performance.now();
      try {
        const res = await fetch(`/api/buscar-modelo?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: SearchResponse = await res.json();
        setData(json);
        setClientTookMs(Math.round(performance.now() - tStart));
        setExpandedTools({});
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Erro na busca de modelos:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 140);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // Match a tool from the model index with the active rental services in the store
  const getMatchingRentalServices = useMemo(() => {
    return (keywords: string[]) => {
      const normKeywords = (keywords || []).map(normalizeTitle);
      return (rentalServices || [])
        .filter((srv) => {
          const title = normalizeTitle(srv.title || '');
          return normKeywords.some((kw) => kw && title.includes(kw));
        })
        .sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    };
  }, [rentalServices]);

  // Only consider tools that exist in the active Aluguel tab (fallback to showing all if rentalServices is still loading)
  const activeMatchedTools = useMemo(() => {
    if (!data?.matchedTools) return [];
    if (!rentalServices || rentalServices.length === 0) {
      return data.matchedTools.map((t) => ({ ...t, services: [] as any[] }));
    }
    return data.matchedTools
      .map((t) => ({
        ...t,
        services: getMatchingRentalServices(t.serviceKeywords),
      }))
      .filter((t) => t.services.length > 0);
  }, [data, rentalServices, getMatchingRentalServices]);

  const activeUnmatchedTools = useMemo(() => {
    if (!data?.unmatchedTools) return [];
    if (!rentalServices || rentalServices.length === 0) {
      return data.unmatchedTools.map((t) => ({ ...t, services: [] as any[] }));
    }
    return data.unmatchedTools
      .map((t) => ({
        ...t,
        services: getMatchingRentalServices(t.serviceKeywords),
      }))
      .filter((t) => t.services.length > 0);
  }, [data, rentalServices, getMatchingRentalServices]);

  const hasActiveQuery = query.trim().length >= 2 && data?.query?.trim().toLowerCase() === query.trim().toLowerCase();

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Search Hero Box */}
      <div className="bg-gradient-to-br from-[#1e293b] via-[#172133] to-[#0f172a] rounded-[36px] p-6 md:p-10 border border-[#00D2AD]/30 shadow-[0_0_50px_rgba(0,210,173,0.08)] relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-[#00D2AD]/10 blur-[90px] rounded-full pointer-events-none" />

        <div className="relative z-10 max-w-4xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
            <div>
              <div className="inline-flex items-center gap-2 bg-[#00D2AD]/10 border border-[#00D2AD]/30 px-3 py-1 rounded-full mb-3">
                <span className="w-2 h-2 rounded-full bg-[#00D2AD] animate-pulse" />
                <span className="text-[#00D2AD] text-[10px] font-black uppercase tracking-widest">
                  Consulta Oficial dos Programas de Aluguel
                </span>
              </div>
              <h2 className="text-2xl md:text-3xl font-black text-white uppercase italic tracking-tight">
                QUAL PROGRAMA FAZ ESSE <span className="text-[#00D2AD]">CELULAR?</span>
              </h2>
              <p className="text-gray-400 text-xs md:text-sm mt-1">
                Digite o nome ou código técnico do aparelho para verificar na hora quais ferramentas da aba Aluguel suportam o modelo.
              </p>
            </div>

            {data?.totalModels ? (
              <div className="shrink-0 bg-[#0f172a]/80 border border-[#334155] rounded-2xl px-4 py-3 text-left md:text-right">
                <div className="text-[#00D2AD] font-black text-lg leading-none">
                  {data.totalModels.toLocaleString('pt-BR')}+
                </div>
                <div className="text-[10px] text-gray-400 font-bold uppercase tracking-wider mt-1">
                  Modelos Sincronizados
                </div>
              </div>
            ) : null}
          </div>

          {/* Search Input */}
          <div className="relative group">
            <div className="absolute inset-y-0 left-0 pl-5 flex items-center pointer-events-none">
              {searching ? (
                <div className="w-5 h-5 border-2 border-[#00D2AD] border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#00D2AD"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              )}
            </div>

            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ex: Galaxy A14, SM-A145M, Redmi Note 12, Moto G54, Infinix Hot 50i..."
              className="w-full bg-[#0f172a] border-2 border-[#334155] focus:border-[#00D2AD] rounded-2xl py-4 md:py-5 pl-14 pr-28 text-white text-base md:text-lg font-bold placeholder:text-gray-500 placeholder:font-normal outline-none shadow-inner transition-all"
            />

            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="absolute inset-y-2 right-2 px-4 rounded-xl bg-[#1e293b] hover:bg-[#334155] text-gray-300 hover:text-white text-xs font-black uppercase tracking-wider transition-colors"
              >
                Limpar
              </button>
            )}
          </div>

          {/* Quick Suggested Searches */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest mr-1">
              Testar busca:
            </span>
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setQuery(ex)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  query.toLowerCase() === ex.toLowerCase()
                    ? 'bg-[#00D2AD] border-[#00D2AD] text-[#0f172a]'
                    : 'bg-[#0f172a]/70 border-[#334155] text-gray-300 hover:border-[#00D2AD]/50 hover:text-white'
                }`}
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty State (Before Typing) */}
      {query.trim().length < 2 && (
        <div className="bg-[#1e293b]/40 border border-[#334155] rounded-[32px] p-8 md:p-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div>
              <h3 className="text-lg font-black text-white uppercase italic">
                Programas da aba Aluguel verificados na busca
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                Ao digitar o modelo acima, verificamos simultaneamente a base oficial de todos estes programas:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(activeUnmatchedTools.length > 0 ? activeUnmatchedTools : data?.unmatchedTools || []).map((t: any) => {
              const firstSrv = t.services?.[0];
              return (
                <div
                  key={t.key}
                  className="bg-[#0f172a]/80 border border-[#334155]/80 rounded-2xl p-4 flex items-center gap-4"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#1e293b] border border-white/10 flex items-center justify-center overflow-hidden shrink-0 text-white font-black text-lg">
                    {firstSrv?.logo_url ? (
                      <img src={firstSrv.logo_url} alt={t.name} className="w-full h-full object-contain p-1.5" />
                    ) : (
                      t.name.charAt(0)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-white uppercase italic truncate">{t.name}</div>
                    <div className="text-[11px] text-[#00D2AD] font-bold">
                      {t.totalIndexed.toLocaleString('pt-BR')} registros na base
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Results State */}
      {query.trim().length >= 2 && hasActiveQuery && (
        <div className="space-y-8">
          {/* Result Verdict Banner */}
          {activeMatchedTools.length > 0 ? (
            <div className="bg-[#112a28] border-2 border-[#00D2AD]/50 rounded-3xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-[0_0_35px_rgba(0,210,173,0.12)]">
              <div className="flex items-start md:items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-[#00D2AD] text-[#0f172a] flex items-center justify-center font-black text-2xl shrink-0 shadow-lg">
                  ✓
                </div>
                <div>
                  <h3 className="text-lg md:text-xl font-black text-white uppercase italic">
                    SIM! <span className="text-[#00D2AD]">{activeMatchedTools.length}</span>{' '}
                    {activeMatchedTools.length === 1 ? 'PROGRAMA FAZ' : 'PROGRAMAS FAZEM'} &ldquo;{query.trim().toUpperCase()}&rdquo;
                  </h3>
                  <p className="text-xs md:text-sm text-gray-300 mt-0.5">
                    Confira abaixo em quais ferramentas o modelo consta, as funções listadas e clique para alugar na hora.
                  </p>
                </div>
              </div>
              {clientTookMs !== null && (
                <div className="shrink-0 self-start md:self-center bg-[#0f172a]/80 border border-[#00D2AD]/30 px-3.5 py-2 rounded-xl text-[11px] font-black text-[#00D2AD] uppercase tracking-wider">
                  ⚡ {(clientTookMs / 1000).toFixed(2)}s
                </div>
              )}
            </div>
          ) : (
            <div className="bg-[#2a1b1e] border-2 border-red-500/40 rounded-3xl p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-red-500/20 border border-red-500/40 text-red-400 flex items-center justify-center font-black text-2xl shrink-0">
                  ✕
                </div>
                <div>
                  <h3 className="text-lg md:text-xl font-black text-white uppercase italic">
                    NENHUM PROGRAMA ENCONTRADO PARA &ldquo;{query.trim().toUpperCase()}&rdquo;
                  </h3>
                  <p className="text-xs md:text-sm text-gray-300 mt-1">
                    Consultamos os programas ativos da aba Aluguel e esse modelo não apareceu com esse nome.{' '}
                    <strong className="text-[#FFC107]">Dica:</strong> tente buscar pelo código técnico (ex:{' '}
                    <code className="bg-[#0f172a] px-1.5 py-0.5 rounded text-[#00D2AD]">A145M</code>,{' '}
                    <code className="bg-[#0f172a] px-1.5 py-0.5 rounded text-[#00D2AD]">XT2231</code>) ou apenas pelo modelo principal (ex:{' '}
                    <code className="bg-[#0f172a] px-1.5 py-0.5 rounded text-[#00D2AD]">Note 12</code>,{' '}
                    <code className="bg-[#0f172a] px-1.5 py-0.5 rounded text-[#00D2AD]">G54</code>).
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Compatible Programs Cards */}
          {activeMatchedTools.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {activeMatchedTools.map((tool) => {
                const firstSrv = tool.services[0];
                const isExpanded = !!expandedTools[tool.key];
                const visibleMatches = isExpanded ? tool.matches : tool.matches.slice(0, 3);

                return (
                  <div
                    key={tool.key}
                    className="bg-[#1e293b] rounded-3xl border border-[#00D2AD]/40 shadow-2xl overflow-hidden flex flex-col justify-between hover:border-[#00D2AD] transition-all"
                  >
                    <div>
                      {/* Card Header */}
                      <div className="p-6 border-b border-[#334155]/70 flex items-center justify-between gap-4 bg-[#0f172a]/40">
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="w-16 h-16 rounded-2xl bg-[#0f172a] border border-white/10 flex items-center justify-center overflow-hidden shrink-0 text-white font-black text-2xl shadow-lg">
                            {firstSrv?.logo_url ? (
                              <img
                                src={firstSrv.logo_url}
                                alt={tool.name}
                                className="w-full h-full object-contain p-2"
                              />
                            ) : (
                              firstSrv?.letter || tool.name.charAt(0)
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="inline-flex items-center gap-1.5 bg-[#00D2AD]/15 border border-[#00D2AD]/40 text-[#00D2AD] text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full mb-1.5">
                              <span>✓</span> FAZ ESTE MODELO
                            </div>
                            <h4 className="text-xl font-black text-white uppercase italic tracking-tight truncate">
                              {tool.name}
                            </h4>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-xs font-black text-gray-400 uppercase block">
                            {tool.totalMatches} {tool.totalMatches === 1 ? 'modelo' : 'modelos'}
                          </span>
                          <a
                            href={tool.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] font-bold text-[#00D2AD] hover:underline uppercase tracking-wider"
                          >
                            Site Oficial ↗
                          </a>
                        </div>
                      </div>

                      {/* Matched Models List */}
                      <div className="p-6 space-y-3">
                        <div className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                          Modelos e Funções Encontradas:
                        </div>

                        {visibleMatches.map((m, idx) => (
                          <div
                            key={`${m.model}-${m.code}-${idx}`}
                            className="bg-[#0f172a]/80 border border-[#334155] rounded-2xl p-3.5 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="font-black text-sm text-white">
                                {m.model}
                                {m.code && !m.model.toLowerCase().includes(m.code.toLowerCase()) ? (
                                  <span className="ml-2 text-xs font-mono text-[#00D2AD]">[{m.code}]</span>
                                ) : null}
                              </div>
                              {m.cpu && (
                                <span className="text-[10px] font-bold bg-[#1e293b] text-gray-300 border border-[#334155] px-2 py-0.5 rounded-md">
                                  {m.cpu}
                                </span>
                              )}
                            </div>

                            {m.isVariant && (
                              <div className="text-[11px] text-[#FFC107] font-semibold">
                                ℹ️ Variante da mesma família listada na base oficial ({m.code || m.model})
                              </div>
                            )}

                            {m.ops && m.ops.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {m.ops.map((op) => (
                                  <span
                                    key={op}
                                    className="text-[10px] font-bold bg-[#00D2AD]/10 text-[#00D2AD] border border-[#00D2AD]/25 px-2 py-0.5 rounded-md"
                                  >
                                    {op}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}

                        {tool.matches.length > 3 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTools((prev) => ({ ...prev, [tool.key]: !prev[tool.key] }))
                            }
                            className="text-xs font-black text-[#00D2AD] hover:underline uppercase tracking-wider pt-1"
                          >
                            {isExpanded
                              ? '▲ Mostrar menos variantes'
                              : `▼ Ver mais ${tool.matches.length - 3} variante(s) encontrada(s)`}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Direct Rental Action Footer */}
                    <div className="p-5 bg-[#0f172a]/70 border-t border-[#334155]/70 space-y-2.5">
                      <div className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                        Opções de Aluguel Disponíveis Agora:
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {tool.services.map((srv: any) => (
                          <button
                            key={srv.id}
                            type="button"
                            onClick={() => onSelectService(srv)}
                            className="flex items-center justify-between gap-2 bg-[#00D2AD] hover:bg-[#00BDA0] text-[#0f172a] px-4 py-3 rounded-xl font-black text-xs uppercase tracking-tight shadow-lg hover:-translate-y-0.5 transition-all"
                          >
                            <span className="truncate">{srv.title}</span>
                            <span className="shrink-0 bg-[#0f172a]/15 px-2 py-0.5 rounded-md font-black">
                              {new Intl.NumberFormat('pt-BR', {
                                style: 'currency',
                                currency: 'BRL',
                              }).format(srv.price)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Unmatched Rental Programs Summary */}
          {activeUnmatchedTools.length > 0 && (
            <div className="bg-[#1e293b]/40 border border-[#334155] rounded-3xl p-6">
              <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-4">
                Outros programas da aba Aluguel consultados (modelo não listado na base oficial):
              </h4>
              <div className="flex flex-wrap gap-2.5">
                {activeUnmatchedTools.map((t) => (
                  <div
                    key={t.key}
                    className="inline-flex items-center gap-2 bg-[#0f172a]/80 border border-[#334155] px-3.5 py-2 rounded-xl text-xs text-gray-400 font-bold"
                  >
                    <span className="text-red-400 font-black">✕</span>
                    <span>{t.name}</span>
                    <span className="text-[10px] text-gray-500">• Não listado</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-center text-[11px] text-gray-500">
            * A compatibilidade pode variar conforme o patch de segurança (Android/BIT) instalado no aparelho. Sempre confira os detalhes da operação antes de alugar.
          </p>
        </div>
      )}
    </div>
  );
}
