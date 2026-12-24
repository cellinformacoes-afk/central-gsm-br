import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import crypto from 'crypto';
import { requireAdmin } from '@/lib/admin-auth';

export async function POST(request: Request) {
  try {
    // SEGURANÇA: somente admin logado pode creditar saldo
    const auth = await requireAdmin(request);
    if (auth.error) return auth.error;

    const { email, userId, amount, isTest } = await request.json();

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 5000) {
      return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });
    }

    if ((!email && !userId) || !amount) {
      return NextResponse.json({ error: 'Cliente e valor são obrigatórios' }, { status: 400 });
    }

    let profile: { id: string; balance: number } | null = null;
    let profileError: any = null;

    // Cliente escolhido na busca (por e-mail, CPF ou telefone): vem pelo id
    if (userId) {
      const r = await supabaseAdmin.from('profiles').select('id, balance').eq('id', String(userId)).single();
      profile = r.data as any;
      profileError = r.error;
      if (profileError || !profile) {
        return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
      }
    } else {
      // Busca case-insensitive para aceitar emails em maiúsculas ou minúsculas
      const r = await supabaseAdmin
        .from('profiles')
        .select('id, balance')
        .ilike('email', String(email).trim())
        .single();
      profile = r.data as any;
      profileError = r.error;
    }

    // Fallback: busca via auth.users caso profiles não tenha campo email ou email esteja diferente
    if (!userId && (profileError || !profile)) {
      const { data: { users }, error: authErr } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
      if (!authErr) {
        const authUser = users.find(u => u.email?.toLowerCase() === email.trim().toLowerCase());
        if (authUser) {
          const { data: profileById } = await supabaseAdmin
            .from('profiles')
            .select('id, balance')
            .eq('id', authUser.id)
            .single();
          if (profileById) {
            profile = profileById;
            profileError = null;
          }
        }
      }
    }

    if (profileError || !profile) {
      return NextResponse.json({ error: 'Usuário não encontrado com este e-mail.' }, { status: 404 });
    }

    const transactionId = 'MANUAL_' + crypto.randomUUID();

    if (isTest) {
      // Just update balance and add a manual transaction (doesn't count in daily revenue)
      const newBalance = (profile.balance || 0) + parseFloat(amount);
      await supabaseAdmin.from('profiles').update({ balance: newBalance }).eq('id', profile.id);
      
      await supabaseAdmin.from('transactions').insert({
        user_id: profile.id,
        amount: parseFloat(amount),
        type: 'manual_credit',
        status: 'manual',
        description: 'Crédito manual (Cortesia/Teste)',
        external_id: transactionId
      });
      
      return NextResponse.json({ success: true, message: `R$ ${amount} adicionados como teste/cortesia (Não somou nas vendas).` });
    } else {
      // Use RPC to count as real payment
      const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc('handle_payment_success', {
        p_user_id: profile.id,
        p_amount: parseFloat(amount),
        p_payment_id: transactionId
      });

      if (rpcError) throw rpcError;

      // Update description
      await supabaseAdmin
        .from('transactions')
        .update({ description: 'Crédito recuperado manualmente' })
        .eq('external_id', transactionId);

      return NextResponse.json({ success: true, message: `R$ ${amount} creditados com sucesso (Somado nas vendas de hoje).` });
    }
  } catch (error: any) {
    console.error('Erro no crédito manual:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
