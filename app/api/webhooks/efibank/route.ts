import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { efibank } from '@/lib/efibank';

/*
 * SEGURANÇA (corrigido em 12/12/2026):
 * Antes este webhook confiava no corpo da requisição — qualquer pessoa podia enviar
 * {"pix":[{"txid":"<seu txid>","valor":"100"}]} e ganhar saldo sem pagar.
 * Também creditava "pelo valor" qualquer transação pendente.
 * Agora: o aviso serve só como gatilho. Cada txid é CONFIRMADO direto na API da Efí
 * (consultarCobranca) e só credita a transação pendente com aquele txid exato,
 * usando o valor salvo no nosso banco.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));

    await supabaseAdmin.from('webhook_logs').insert({
      payload: body,
      source: 'efibank_webhook',
      created_at: new Date().toISOString()
    });

    if (body && Array.isArray(body.pix)) {
      for (const p of body.pix) {
        try {
          const txid = typeof p?.txid === 'string' ? p.txid.trim() : '';
          if (!txid) continue; // sem txid não há como confirmar com segurança

          const { data: tx } = await supabaseAdmin
            .from('transactions')
            .select('*')
            .eq('external_id', txid)
            .maybeSingle();

          if (!tx || tx.status !== 'pending') continue;

          // Confirma na Efí se a cobrança realmente foi paga
          let cob: any = null;
          try {
            cob = await efibank.consultarCobranca(txid);
          } catch (e: any) {
            console.error('Efí webhook: falha ao confirmar cobrança', txid, e?.message);
            continue;
          }
          const paid = cob?.status === 'CONCLUIDA' || (Array.isArray(cob?.pix) && cob.pix.length > 0);
          if (!paid) {
            console.warn('Efí webhook: aviso de pagamento NÃO confirmado pela Efí (possível fraude):', txid);
            continue;
          }
          const valorEfi = parseFloat(String(cob?.valor?.original || '0'));
          if (valorEfi && Math.abs(valorEfi - Number(tx.amount)) > 0.05) {
            console.warn('Efí webhook: valor divergente', txid, valorEfi, tx.amount);
            continue;
          }

          // Marca como sucesso só se ainda estiver pendente (evita crédito duplo)
          const endToEndId = cob?.pix?.[0]?.endToEndId || p?.endToEndId || null;
          const { data: updated } = await supabaseAdmin
            .from('transactions')
            .update({ status: 'success', description: endToEndId })
            .eq('id', tx.id)
            .eq('status', 'pending')
            .select('id');
          if (!updated || updated.length === 0) continue;

          const { data: profile } = await supabaseAdmin
            .from('profiles')
            .select('balance')
            .eq('id', tx.user_id)
            .single();
          const newBalance = Number(profile?.balance || 0) + Number(tx.amount);
          await supabaseAdmin.from('profiles').update({ balance: newBalance }).eq('id', tx.user_id);

          console.log(`✅ PIX Efí confirmado e creditado: R$ ${tx.amount} para user ${tx.user_id}`);
        } catch (innerError) {
          console.error('Erro ao processar item do PIX:', innerError);
        }
      }
    }

    // A Efí exige HTTP 200 rápido
    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error('Erro no Webhook da Efí Bank:', error);
    return NextResponse.json({ error: 'erro' }, { status: 500 });
  }
}
