import { NextRequest, NextResponse } from 'next/server';
import rawDb from '@/lib/data/supported-models.json';

interface RawModelItem {
  b: string; // brand
  m: string; // model
  c: string; // code
  p: string; // cpu / bit / module
  o: string[]; // supported operations
}

interface RawToolEntry {
  key: string;
  name: string;
  officialUrl: string;
  serviceKeywords: string[];
  models: RawModelItem[];
}

interface IndexedModel {
  raw: RawModelItem;
  normText: string;
  words: Set<string>;
  wordList: string[];
  exactCodes: Set<string>;
  baseCodes: Set<string>;
}

interface IndexedTool {
  key: string;
  name: string;
  officialUrl: string;
  serviceKeywords: string[];
  totalIndexed: number;
  items: IndexedModel[];
}

function normalizeStr(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function tokenize(s: string): string[] {
  return normalizeStr(s)
    .split(/[^a-z0-9+]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

const STOP_WORDS = new Set(['de', 'do', 'da', 'para', 'com', 'celular', 'cell', 'aparelho', 'modelo', 'ds', 'dsn']);

let cachedIndex: IndexedTool[] | null = null;

function getIndex(): IndexedTool[] {
  if (cachedIndex) return cachedIndex;

  const tools = ((rawDb as any).tools || []) as RawToolEntry[];
  cachedIndex = tools.map((tool) => {
    const items: IndexedModel[] = tool.models.map((item) => {
      const fullStr = `${item.b} ${item.m} ${item.c} ${item.p}`;
      const normText = normalizeStr(fullStr).replace(/[^a-z0-9+]+/g, ' ').trim();
      const rawWords = tokenize(fullStr);
      const words = new Set<string>(rawWords);
      const exactCodes = new Set<string>();
      const baseCodes = new Set<string>();

      const brandLower = normalizeStr(item.b);
      if (brandLower.includes('samsung') || normText.includes('galaxy')) {
        words.add('samsung');
        words.add('galaxy');
      }
      if (brandLower.includes('motorola') || rawWords.includes('moto')) {
        words.add('motorola');
        words.add('moto');
      }
      if (brandLower.includes('xiaomi') || rawWords.includes('redmi') || rawWords.includes('poco')) {
        words.add('xiaomi');
      }
      if (brandLower.includes('apple') || rawWords.includes('iphone') || rawWords.includes('ipad')) {
        words.add('apple');
      }

      // Extract technical model codes (SM-A145M, A145F, S918B, XT2231-1, RMX3834, X6531, etc.)
      const codeSource = normalizeStr(`${item.m} ${item.c}`);

      // Samsung SM-XXXX or standalone Samsung codes
      for (const m of Array.from(codeSource.matchAll(/\b(?:sm[- ]?)?([a-z]\d{3}[a-z0-9]{0,3})\b/g))) {
        const core = m[1]; // e.g., a145f, g990u2, s918b, x6531
        exactCodes.add(core);
        exactCodes.add(`sm${core}`);
        words.add(core);
        if (core.length >= 4) {
          baseCodes.add(core.slice(0, 4)); // e.g., a145, g990, s918
          baseCodes.add(`sm${core.slice(0, 4)}`);
        }
        // Samsung Galaxy A/M/F commercial shorthand from code (e.g., a145 -> a14, a546 -> a54, m146 -> m14)
        if (words.has('samsung') && /^[amf]\d{3}/.test(core)) {
          words.add(core.slice(0, 3));
        }
      }

      // Motorola XT codes (e.g., xt2231-1 -> xt22311, base xt2231)
      for (const m of Array.from(codeSource.matchAll(/\b(xt\d{4})(?:[- ]?(\d+))?\b/g))) {
        const baseXt = m[1];
        const fullXt = m[2] ? `${m[1]}${m[2]}` : m[1];
        exactCodes.add(fullXt);
        exactCodes.add(baseXt);
        baseCodes.add(baseXt);
        words.add(baseXt);
      }

      // Realme RMX / Oppo CPH codes
      for (const m of Array.from(codeSource.matchAll(/\b((?:rmx|cph)\d{4}[a-z0-9]*)\b/g))) {
        exactCodes.add(m[1]);
        baseCodes.add(m[1].slice(0, 7));
        words.add(m[1]);
      }

      return {
        raw: item,
        normText,
        words,
        wordList: Array.from(words),
        exactCodes,
        baseCodes,
      };
    });

    return {
      key: tool.key,
      name: tool.name,
      officialUrl: tool.officialUrl,
      serviceKeywords: tool.serviceKeywords,
      totalIndexed: items.length,
      items,
    };
  });

  return cachedIndex;
}

function parseQueryTokens(rawQuery: string): string[] {
  const rawTokens = tokenize(rawQuery).filter((t) => !STOP_WORDS.has(t));
  const merged: string[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const cur = rawTokens[i];
    const next = rawTokens[i + 1];
    // Merge "sm" + "a145m" -> "sma145m"
    if (cur === 'sm' && next && /^[a-z]\d{3}/i.test(next)) {
      merged.push(`sm${next}`);
      i++;
      continue;
    }
    // Merge "xt" + "2231" -> "xt2231"
    if (cur === 'xt' && next && /^\d{4}/.test(next)) {
      merged.push(`xt${next}`);
      i++;
      continue;
    }
    // Merge "xt2231" + "1" (from XT2231-1) -> "xt22311"
    if (/^xt\d{4}$/.test(cur) && next && /^\d{1,2}$/.test(next)) {
      merged.push(`${cur}${next}`);
      i++;
      continue;
    }
    merged.push(cur);
  }

  return merged;
}

function scoreItem(item: IndexedModel, qTokens: string[], normPhrase: string): { score: number; isVariant: boolean } | null {
  let score = 0;
  let isVariant = false;

  for (const qt of qTokens) {
    const qtNoSm = qt.startsWith('sm') && /^sm[a-z]\d{3}/.test(qt) ? qt.slice(2) : qt;

    // 1. Exact technical code match (e.g., SM-A145M == SM-A145M, XT2231 == XT2231)
    if (item.exactCodes.has(qt) || item.exactCodes.has(qtNoSm)) {
      score += 65;
      continue;
    }

    // 2. Exact word match (e.g., "a14", "g54", "12", "redmi", "pro")
    if (item.words.has(qt) || (qtNoSm !== qt && item.words.has(qtNoSm))) {
      score += 35;
      continue;
    }

    // 3. Base regional code family match (e.g., user typed A145M / SM-A145M, tool lists SM-A145F or A145U)
    if (qtNoSm.length >= 4 && /^[a-z]\d{3}[a-z0-9]{0,3}$/.test(qtNoSm)) {
      const base4 = qtNoSm.slice(0, 4);
      if (item.baseCodes.has(base4)) {
        score += 40;
        isVariant = true;
        continue;
      }
    }
    if (/^xt\d{4}\d+$/.test(qt) && item.baseCodes.has(qt.slice(0, 6))) {
      score += 45;
      isVariant = true;
      continue;
    }

    // 4. Safe prefix match (prevent "12" matching "120" or "a1" matching "a14")
    const endsWithDigit = /\d$/.test(qt);
    let prefixMatched = false;

    if (qt.length >= 2) {
      for (const w of item.wordList) {
        if (!w.startsWith(qt)) continue;
        const nextChar = w[qt.length];
        if (endsWithDigit && nextChar && /\d/.test(nextChar)) {
          // Do not allow digit-ending token to match a different multi-digit number
          continue;
        }
        if (!endsWithDigit && qt.length < 3) {
          continue;
        }
        prefixMatched = true;
        break;
      }
    }

    if (prefixMatched) {
      score += 20;
      continue;
    }

    // Token did not match at all -> item does not match query
    return null;
  }

  // Phrase bonus when exact phrase appears consecutively
  if (normPhrase.length >= 3 && item.normText.includes(normPhrase)) {
    score += 25;
  }

  // Prefer concise single-model rows slightly over very broad multi-slash rows when both match equally
  if (!item.raw.m.includes('/')) {
    score += 4;
  }

  return { score, isVariant };
}

export async function GET(req: NextRequest) {
  const t0 = performance.now();
  const q = (req.nextUrl.searchParams.get('q') || '').trim();
  const index = getIndex();
  const updatedAt = (rawDb as any).updatedAt || null;
  const totalModels = (rawDb as any).totalModels || 0;

  if (q.length < 2) {
    return NextResponse.json({
      query: q,
      updatedAt,
      totalModels,
      tookMs: Math.round(performance.now() - t0),
      matchedTools: [],
      unmatchedTools: index.map((t) => ({
        key: t.key,
        name: t.name,
        officialUrl: t.officialUrl,
        serviceKeywords: t.serviceKeywords,
        totalIndexed: t.totalIndexed,
      })),
    });
  }

  const qTokens = parseQueryTokens(q);
  const normPhrase = normalizeStr(q).replace(/[^a-z0-9+]+/g, ' ').trim();

  if (qTokens.length === 0) {
    return NextResponse.json({
      query: q,
      updatedAt,
      totalModels,
      tookMs: Math.round(performance.now() - t0),
      matchedTools: [],
      unmatchedTools: [],
    });
  }

  const matchedTools: any[] = [];
  const unmatchedTools: any[] = [];

  for (const tool of index) {
    const scored: { item: RawModelItem; score: number; isVariant: boolean }[] = [];

    for (const entry of tool.items) {
      const res = scoreItem(entry, qTokens, normPhrase);
      if (res) {
        scored.push({ item: entry.raw, score: res.score, isVariant: res.isVariant });
      }
    }

    if (scored.length > 0) {
      scored.sort((a, b) => b.score - a.score || a.item.m.length - b.item.m.length);
      matchedTools.push({
        key: tool.key,
        name: tool.name,
        officialUrl: tool.officialUrl,
        serviceKeywords: tool.serviceKeywords,
        totalIndexed: tool.totalIndexed,
        totalMatches: scored.length,
        topScore: scored[0].score,
        matches: scored.slice(0, 8).map((s) => ({
          brand: s.item.b,
          model: s.item.m,
          code: s.item.c,
          cpu: s.item.p,
          ops: s.item.o,
          isVariant: s.isVariant,
        })),
      });
    } else {
      unmatchedTools.push({
        key: tool.key,
        name: tool.name,
        officialUrl: tool.officialUrl,
        serviceKeywords: tool.serviceKeywords,
        totalIndexed: tool.totalIndexed,
      });
    }
  }

  matchedTools.sort((a, b) => b.topScore - a.topScore || b.totalMatches - a.totalMatches);

  return NextResponse.json({
    query: q,
    updatedAt,
    totalModels,
    tookMs: Math.max(1, Math.round(performance.now() - t0)),
    matchedTools,
    unmatchedTools,
  });
}
