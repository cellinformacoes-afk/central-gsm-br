import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireAdmin } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

/**
 * Consulta de clientes (somente admin).
 *  GET /api/admin/clientes?q=<email | nome | cpf>  -> lista de clientes encontrados
 *  GET /api/admin/clientes?id=<uuid>              -> dados completos + depositos + pedidos
 */
export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const id = url.searchParams.get('id')?.trim();
  const q = url.searchParams.get('q')?.trim() || '';

  try {
    if (id) return await getDetails(id);

    if (q.length < 3) {
      return NextResponse.json({ error: 'Digite pelo menos 3 caracteres para buscar.' }, { status: 400 });
    }

    // Remove caracteres que quebram o filtro "or" do PostgREST
    const safe = q.replace(/[,()*%\\]/g, ' ').trim();
    const digits = q.replace(/\D/g, '');
    const docAlnum = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const filters: string[] = [`email.ilike.%${safe}%`, `username.ilike.%${safe}%`];
    if (digits.length >= 3 && digits.length <= 11) filters.push(`cpf.like.%${digits}%`);

    const run = (f: string[]) => supabaseAdmin
      .from('profiles')
      .select('id, username, email, cpf, balance, created_at')
      .or(f.join(','))
      .order('created_at', { ascending: true })
      .limit(30);

    // Tenta buscar tambem pelo documento de estrangeiro (coluna pode ainda nao existir)
    let { data, error } = docAlnum.length >= 4
      ? await run([...filters, `document_number.ilike.%${docAlnum}%`])
      : await run(filters);
    if (error && docAlnum.length >= 4) ({ data, error } = await run(filters));

    if (error) throw error;
    return NextResponse.json({ results: data || [] });
  } catch (err: any) {
    console.error('admin/clientes error:', err);
    return NextResponse.json({ error: err?.message || 'Erro ao consultar cliente' }, { status: 500 });
  }
}

async function getDetails(id: string) {
  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  if (!profile) return NextResponse.json({ error: 'Cliente não encontrado' }, { status: 404 });

  // Telefone/CPF tambem ficam salvos nos metadados do login (fallback)
  let meta: any = {};
  let lastSignIn: string | null = null;
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(id);
    meta = data?.user?.user_metadata || {};
    lastSignIn = data?.user?.last_sign_in_at || null;
  } catch {}

  const [txRes, ordRes] = await Promise.all([
    supabaseAdmin
      .from('transactions')
      .select('id, amount, type, description, status, created_at, external_id')
      .eq('user_id', id)
      .neq('type', 'purchase')
      .order('created_at', { ascending: false })
      .limit(2000),
    supabaseAdmin
      .from('orders')
      .select('id, service_title, status, total_price, input_data, created_at, services(title)')
      .eq('user_id', id)
      .order('created_at', { ascending: false })
      .limit(2000),
  ]);

  if (txRes.error) throw txRes.error;
  if (ordRes.error) throw ordRes.error;

  const deposits = txRes.data || [];
  const orders = (ordRes.data || []).map((o: any) => ({
    id: o.id,
    title: o.service_title || o.services?.title || 'Serviço removido',
    status: o.status,
    total_price: Number(o.total_price) || 0,
    input_data: o.input_data,
    created_at: o.created_at,
  }));

  const paidTypes = ['pix', 'deposit', 'credit_card'];
  const totalDeposited = deposits
    .filter((t: any) => paidTypes.includes(t.type) && t.status === 'success')
    .reduce((s: number, t: any) => s + (Number(t.amount) || 0), 0);
  const totalManual = deposits
    .filter((t: any) => t.type === 'manual_credit')
    .reduce((s: number, t: any) => s + (Number(t.amount) || 0), 0);
  const validOrders = orders.filter((o) => o.status !== 'Rejeitado');
  const totalSpent = validOrders.reduce((s, o) => s + o.total_price, 0);

  return NextResponse.json({
    profile: {
      id: profile.id,
      name: profile.username || meta.full_name || '',
      email: profile.email,
      cpf: profile.cpf || (meta.cpf ? String(meta.cpf).replace(/\D/g, '') : ''),
      phone: profile.phone || meta.phone || '',
      country: profile.country || meta.country || (profile.cpf || meta.cpf ? 'BR' : ''),
      document_type: profile.document_type || meta.document_type || '',
      document_number: profile.document_number || meta.document_number || '',
      balance: Number(profile.balance) || 0,
      plan: profile.plan,
      role: profile.role,
      created_at: profile.created_at,
      last_sign_in_at: lastSignIn,
    },
    summary: {
      totalDeposited,
      totalManual,
      totalSpent,
      ordersCount: validOrders.length,
      depositsCount: deposits.filter((t: any) => paidTypes.includes(t.type) && t.status === 'success').length,
      firstOrder: validOrders.length ? validOrders[validOrders.length - 1].created_at : null,
      lastOrder: validOrders.length ? validOrders[0].created_at : null,
    },
    deposits,
    orders,
  });
}
