import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireAdmin } from '@/lib/admin-auth';
import { searchCustomers } from '@/lib/customer-search';
import { isValidCPF } from '@/lib/utils/countries';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Consulta e edição de clientes (somente admin).
 *  GET   /api/admin/clientes?q=<email | nome | cpf | telefone> -> lista de clientes encontrados
 *  GET   /api/admin/clientes?id=<uuid>                         -> dados completos + depositos + pedidos (com login/senha)
 *  PATCH /api/admin/clientes                                   -> altera nome, email, cpf/documento ou telefone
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

    const results = await searchCustomers(q, 30);
    return NextResponse.json({ results });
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

  const [txRes, ordRes, rentRes] = await Promise.all([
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
    supabaseAdmin
      .from('rentals')
      .select('order_id, credentials, expires_at')
      .eq('user_id', id)
      .limit(2000),
  ]);

  if (txRes.error) throw txRes.error;
  if (ordRes.error) throw ordRes.error;

  // Mapeia credenciais entregues (login/email/username + senha) por order_id
  const rentalsByOrder = new Map<string, { credentials: any; expires_at: string | null }>();
  if (!rentRes.error && rentRes.data) {
    for (const r of rentRes.data as any[]) {
      if (r.order_id && r.credentials) {
        rentalsByOrder.set(r.order_id, { credentials: r.credentials, expires_at: r.expires_at || null });
      }
    }
  }

  const deposits = txRes.data || [];
  const orders = (ordRes.data || []).map((o: any) => {
    const rental = rentalsByOrder.get(o.id);
    return {
      id: o.id,
      title: o.service_title || o.services?.title || 'Serviço removido',
      status: o.status,
      total_price: Number(o.total_price) || 0,
      input_data: o.input_data,
      created_at: o.created_at,
      credentials: rental?.credentials || null,
      rental_expires_at: rental?.expires_at || null,
    };
  });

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

/**
 * Edita dados basicos do cliente (somente admin): nome, email, CPF e telefone.
 */
export async function PATCH(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  try {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '').trim();
    if (!id) return NextResponse.json({ error: 'ID do cliente é obrigatório.' }, { status: 400 });

    const { data: profile, error: profErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (profErr) throw profErr;
    if (!profile) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });

    let existingMeta: any = {};
    try {
      const { data } = await supabaseAdmin.auth.admin.getUserById(id);
      existingMeta = data?.user?.user_metadata || {};
    } catch {}

    const profileUpdate: Record<string, any> = {};
    const extrasUpdate: Record<string, any> = {};
    const authUpdate: Record<string, any> = {};
    const metaUpdate: Record<string, any> = { ...existingMeta };

    // Nome
    if (body.name !== undefined) {
      const name = String(body.name || '').trim().replace(/\s+/g, ' ');
      if (name.length < 2) return NextResponse.json({ error: 'Nome muito curto.' }, { status: 400 });
      profileUpdate.username = name;
      metaUpdate.full_name = name;
    }

    // E-mail
    if (body.email !== undefined) {
      const email = String(body.email || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: 'E-mail inválido.' }, { status: 400 });
      }
      if (email !== String(profile.email || '').toLowerCase()) {
        const { data: dupEmail } = await supabaseAdmin
          .from('profiles')
          .select('id')
          .ilike('email', email)
          .neq('id', id)
          .limit(1);
        if (dupEmail && dupEmail.length > 0) {
          return NextResponse.json({ error: 'Este e-mail já está em uso por outra conta.' }, { status: 400 });
        }
        profileUpdate.email = email;
        authUpdate.email = email;
        authUpdate.email_confirm = true;
      }
    }

    // CPF
    if (body.cpf !== undefined) {
      const rawCpf = String(body.cpf || '').trim();
      if (!rawCpf) {
        profileUpdate.cpf = null;
        delete metaUpdate.cpf;
      } else {
        const cleanCpf = rawCpf.replace(/\D/g, '');
        if (!isValidCPF(cleanCpf)) {
          return NextResponse.json({ error: 'CPF inválido. Confira os números.' }, { status: 400 });
        }
        const { data: dupCpf } = await supabaseAdmin
          .from('profiles')
          .select('id')
          .eq('cpf', cleanCpf)
          .neq('id', id)
          .limit(1);
        if (dupCpf && dupCpf.length > 0) {
          return NextResponse.json({ error: 'Este CPF já está cadastrado em outra conta.' }, { status: 400 });
        }
        profileUpdate.cpf = cleanCpf;
        metaUpdate.cpf = cleanCpf;
        extrasUpdate.document_type = 'CPF';
        extrasUpdate.document_number = cleanCpf;
        metaUpdate.document_type = 'CPF';
        metaUpdate.document_number = cleanCpf;
      }
    }

    // Telefone
    if (body.phone !== undefined) {
      const rawPhone = String(body.phone || '').trim();
      if (!rawPhone) {
        extrasUpdate.phone = null;
        delete metaUpdate.phone;
      } else {
        const digits = rawPhone.replace(/\D/g, '');
        if (digits.length < 8 || digits.length > 15) {
          return NextResponse.json({ error: 'Telefone inválido.' }, { status: 400 });
        }
        let normalized = rawPhone.startsWith('+') ? `+${digits}` : digits.length <= 11 ? `+55${digits}` : `+${digits}`;
        extrasUpdate.phone = normalized;
        metaUpdate.phone = normalized;
      }
    }

    if (!Object.keys(profileUpdate).length && !Object.keys(extrasUpdate).length && !Object.keys(authUpdate).length) {
      return NextResponse.json({ error: 'Nenhuma alteração informada.' }, { status: 400 });
    }

    // 1. Atualiza Auth (email / user_metadata)
    const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(id, {
      ...authUpdate,
      user_metadata: metaUpdate,
    });
    if (authErr) {
      console.error('admin/clientes PATCH auth error:', authErr);
      const msg = /already|exists|registered/i.test(authErr.message)
        ? 'Este e-mail já está em uso por outra conta.'
        : authErr.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    // 2. Atualiza profiles (com fallback se as colunas extras ainda nao existirem)
    let { error: upErr } = await supabaseAdmin
      .from('profiles')
      .update({ ...profileUpdate, ...extrasUpdate })
      .eq('id', id);

    if (upErr && (upErr.code === 'PGRST204' || upErr.code === '42703' || /phone|country|document_/i.test(upErr.message || ''))) {
      upErr = Object.keys(profileUpdate).length
        ? (await supabaseAdmin.from('profiles').update(profileUpdate).eq('id', id)).error
        : null;
    }

    if (upErr) {
      console.error('admin/clientes PATCH profile error:', upErr);
      return NextResponse.json({ error: upErr.message || 'Erro ao salvar alterações.' }, { status: 500 });
    }

    return await getDetails(id);
  } catch (err: any) {
    console.error('admin/clientes PATCH error:', err);
    return NextResponse.json({ error: err?.message || 'Erro ao atualizar cliente' }, { status: 500 });
  }
}
