import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { isAdminUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/*
 * SEGURANÇA (corrigido em 12/12/2026):
 * Este proxy usa a service_role (ignora RLS). Antes, QUALQUER usuário logado podia
 * chamar QUALQUER RPC (ex.: process_wallet_transaction, approve_plan_purchase_request)
 * e ler QUALQUER tabela. Agora:
 *  - Admin: acesso completo.
 *  - Usuário comum: só RPCs da allowlist (com p_user_id forçado = ele mesmo) e
 *    só tabelas públicas ou as próprias linhas.
 *  - Anônimo: só tabelas públicas de leitura.
 */

// RPCs que um usuário comum logado pode chamar
const USER_RPCS: Record<string, { forceUserId?: boolean }> = {
  purchase_service_v2: { forceUserId: true },
  create_plan_purchase_request: {},
  is_valid_cpf: {},
};

// Tabelas públicas (somente leitura) — qualquer pessoa
const PUBLIC_READ_TABLES = ['services', 'categories', 'tutorials', 'site_notice', 'extra_downloads'];

// Tabelas que o usuário comum pode ler, restritas às próprias linhas (coluna dona)
const OWN_ROW_TABLES: Record<string, string> = {
  profiles: 'id',
  orders: 'user_id',
  transactions: 'user_id',
  rentals: 'user_id',
  plan_purchase_requests: 'user_id',
};

// (valores dos planos validados no bloco create_plan_purchase_request abaixo)

const SAFE_IDENT = /^[a-z_][a-z0-9_]*$/;

// Relações que usuários comuns podem incluir no select (ex.: services -> categories(name, slug))
const ALLOWED_EMBEDS = ['categories', 'services'];

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    let authenticatedUser: any = null;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
      if (!authError && user) {
        authenticatedUser = user;
      }
    }

    const body = await request.json();
    const { table, select = '*', filters = [], order, limit, single, rpc, rpcParams } = body;

    const isAdmin = authenticatedUser ? await isAdminUser(authenticatedUser.id) : false;

    // ========== RPC ==========
    if (rpc) {
      if (typeof rpc !== 'string' || !SAFE_IDENT.test(rpc)) {
        return NextResponse.json({ error: 'RPC inválida' }, { status: 400 });
      }
      if (!authenticatedUser) {
        return NextResponse.json({ error: 'Não autorizado: faça login para continuar.' }, { status: 401 });
      }

      let params: Record<string, any> = { ...(rpcParams || {}) };

      if (!isAdmin) {
        const rule = USER_RPCS[rpc];
        if (!rule) {
          return NextResponse.json({ error: 'Operação não permitida.' }, { status: 403 });
        }
        if (rule.forceUserId || 'p_user_id' in params) {
          if (params.p_user_id && params.p_user_id !== authenticatedUser.id) {
            return NextResponse.json({ error: 'Operação inválida: ID de usuário incorreto.' }, { status: 403 });
          }
          params.p_user_id = authenticatedUser.id;
        }
        if (rpc === 'purchase_service_v2') {
          const q = Number(params.p_quantity ?? 1);
          if (!Number.isInteger(q) || q < 1 || q > 50) {
            return NextResponse.json({ error: 'Quantidade inválida.' }, { status: 400 });
          }
        }
      }

      // create_plan_purchase_request usa auth.uid() no banco, que fica NULL com a service role.
      // Por isso a solicitação é criada aqui, usando o usuário autenticado verificado acima.
      if (rpc === 'create_plan_purchase_request') {
        const planName = params?.p_plan_name;
        const cost = Number(params?.p_cost);
        if (!['basico', 'premium'].includes(planName) || ![129.99, 199.99, 70].includes(cost)) {
          return NextResponse.json({ error: 'Plano ou valor inválido.' }, { status: 400 });
        }

        const { data: prof, error: profErr } = await supabaseAdmin
          .from('profiles')
          .select('email, balance')
          .eq('id', authenticatedUser.id)
          .single();
        if (profErr) throw profErr;

        if (Number(prof?.balance || 0) < cost) {
          return NextResponse.json({ data: { success: false, error: 'Saldo insuficiente para solicitar este plano. Adicione saldo e tente novamente.' } });
        }

        const { data: pend } = await supabaseAdmin
          .from('plan_purchase_requests')
          .select('id')
          .eq('user_id', authenticatedUser.id)
          .eq('status', 'pending')
          .limit(1);
        if (pend && pend.length > 0) {
          return NextResponse.json({ data: { success: false, error: 'Você já possui uma solicitação pendente. Aguarde a aprovação.' } });
        }

        const { error: insErr } = await supabaseAdmin.from('plan_purchase_requests').insert({
          user_id: authenticatedUser.id,
          user_email: prof?.email || authenticatedUser.email,
          plan_name: planName,
          cost,
          status: 'pending',
        });
        if (insErr) throw insErr;
        return NextResponse.json({ data: { success: true } });
      }

      const { data, error } = await supabaseAdmin.rpc(rpc, params);
      if (error) throw error;
      return NextResponse.json({ data });
    }

    // ========== TABELAS (somente leitura) ==========
    if (!table || typeof table !== 'string' || !SAFE_IDENT.test(table)) {
      return NextResponse.json({ error: 'Table name required' }, { status: 400 });
    }

    const isPublic = PUBLIC_READ_TABLES.includes(table);
    const ownerCol = OWN_ROW_TABLES[table];

    if (!isAdmin && !isPublic) {
      if (!authenticatedUser) {
        return NextResponse.json({ error: 'Não autorizado para acessar esta tabela.' }, { status: 401 });
      }
      if (!ownerCol) {
        // Tabela restrita a admins: retorna vazio para não quebrar a interface
        return NextResponse.json({ data: single ? null : [] });
      }
    }

    let selectStr = typeof select === 'string' ? select : '*';
    if (!isAdmin) {
      // Impede "embed" de outras tabelas (ex.: services -> service_accounts(*)) para vazar dados
      const embeds: string[] = [];
      const re = /([a-zA-Z_][a-zA-Z0-9_!]*)\s*\(/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(selectStr)) !== null) embeds.push(m[1].split('!')[0]);
      // Embeds extras permitidos por tabela base (só em tabelas já filtradas pelo dono).
      // Ex.: orders -> rentals(*) mostra login/senha do aluguel do PRÓPRIO cliente em "Meus Pedidos".
      const extraEmbeds: string[] = table === 'orders' && authenticatedUser ? ['rentals'] : [];
      if (embeds.some(e => !ALLOWED_EMBEDS.includes(e) && !extraEmbeds.includes(e))) {
        return NextResponse.json({ error: 'Consulta não permitida.' }, { status: 403 });
      }
    }

    let query: any = supabaseAdmin.from(table).select(selectStr);

    // Usuário comum: força filtro pelas próprias linhas
    if (!isAdmin && !isPublic && ownerCol) {
      query = query.eq(ownerCol, authenticatedUser.id);
    }

    for (const f of Array.isArray(filters) ? filters : []) {
      if (!f || typeof f.column !== 'string') continue;
      if (f.op === 'eq') query = query.eq(f.column, f.value);
      else if (f.op === 'neq') query = query.neq(f.column, f.value);
      else if (f.op === 'in') query = query.in(f.column, f.value);
      else if (f.op === 'lte') query = query.lte(f.column, f.value);
      else if (f.op === 'gte') query = query.gte(f.column, f.value);
      else if (f.op === 'like') query = query.like(f.column, f.value);
      else if (f.op === 'ilike') query = query.ilike(f.column, f.value);
      else if (f.op === 'is') query = query.is(f.column, f.value);
    }

    if (order && typeof order.column === 'string') {
      query = query.order(order.column, { ascending: order.ascending ?? false });
    }

    if (limit) {
      query = query.limit(Math.min(Number(limit) || 100, 1000));
    }

    if (single) {
      const { data, error } = await query.single();
      if (error) throw error;
      return NextResponse.json({ data });
    }

    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ data: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
