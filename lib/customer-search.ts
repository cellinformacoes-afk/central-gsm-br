import { supabaseAdmin } from '@/lib/supabase-admin';

export interface CustomerRow {
  id: string;
  username: string | null;
  email: string | null;
  cpf: string | null;
  balance: number | null;
  created_at: string;
  phone?: string | null;
}

const SELECT = 'id, username, email, cpf, balance, created_at';

// Cache curto dos telefones salvos nos dados de login (enquanto a coluna profiles.phone nao existir)
let phoneCache: { at: number; map: Map<string, string> } | null = null;

/** Mapa userId -> telefone (+DDI...) lido dos metadados do login. Cache de 2 minutos. */
async function loadPhonesFromAuth(): Promise<Map<string, string>> {
  if (phoneCache && Date.now() - phoneCache.at < 120_000) return phoneCache.map;
  const map = new Map<string, string>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    for (const u of data.users) {
      const p = (u.user_metadata as any)?.phone;
      if (p) map.set(u.id, String(p));
    }
    if (data.users.length < 1000) break;
  }
  phoneCache = { at: Date.now(), map };
  return map;
}

/** Ids dos clientes cujo telefone termina/contem os digitos buscados. */
async function findIdsByPhone(digits: string): Promise<string[]> {
  const ids = new Set<string>();
  // 1) Coluna profiles.phone (quando existir)
  const { data, error } = await supabaseAdmin.from('profiles').select('id').ilike('phone', `%${digits}%`).limit(50);
  if (!error && data) data.forEach((r: any) => ids.add(r.id));
  // 2) Dados do login (onde o telefone fica salvo hoje)
  const phones = await loadPhonesFromAuth();
  phones.forEach((phone, id) => {
    const pd = phone.replace(/\D/g, '');
    if (pd.includes(digits)) ids.add(id);
  });
  return Array.from(ids).slice(0, 50);
}

/**
 * Busca clientes por e-mail, nome, CPF ou telefone.
 * - com "@": e-mail
 * - so numeros (8+ digitos): CPF e telefone
 * - texto: nome ou e-mail
 */
export async function searchCustomers(query: string, limit = 30): Promise<CustomerRow[]> {
  const q = query.trim();
  const safe = q.replace(/[,()*%\\]/g, ' ').trim();
  const digits = q.replace(/\D/g, '');
  const onlyNumbers = /^[\d\s().+\-]+$/.test(q);
  const results = new Map<string, CustomerRow>();

  if (onlyNumbers && digits.length >= 3) {
    // CPF
    if (digits.length <= 11) {
      const { data } = await supabaseAdmin.from('profiles').select(SELECT).like('cpf', `%${digits}%`).limit(limit);
      (data || []).forEach((r: any) => results.set(r.id, r));
    }
    // Telefone (com 8+ digitos para nao trazer resultado demais)
    if (digits.length >= 8) {
      // Telefone brasileiro digitado com 55 na frente: busca tambem sem o 55
      const variants = new Set([digits]);
      if (digits.startsWith('55') && digits.length >= 12) variants.add(digits.slice(2));
      for (const v of Array.from(variants)) {
        const ids = await findIdsByPhone(v);
        if (ids.length) {
          const { data } = await supabaseAdmin.from('profiles').select(SELECT).in('id', ids);
          (data || []).forEach((r: any) => results.set(r.id, r));
        }
      }
    }
  } else {
    const filters = [`email.ilike.%${safe}%`, `username.ilike.%${safe}%`];
    const docAlnum = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const run = (f: string[]) => supabaseAdmin.from('profiles').select(SELECT).or(f.join(',')).order('created_at', { ascending: true }).limit(limit);
    let { data, error } = docAlnum.length >= 4 && /\d/.test(docAlnum)
      ? await run([...filters, `document_number.ilike.%${docAlnum}%`])
      : await run(filters);
    if (error) ({ data, error } = await run(filters));
    if (error) throw error;
    (data || []).forEach((r: any) => results.set(r.id, r));
  }

  const rows = Array.from(results.values())
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .slice(0, limit);

  // Junta o telefone de cada resultado (para mostrar na lista)
  if (rows.length) {
    let phones: Map<string, string> | null = null;
    try { phones = await loadPhonesFromAuth(); } catch {}
    rows.forEach((r) => { r.phone = (r as any).phone || phones?.get(r.id) || null; });
  }
  return rows;
}
