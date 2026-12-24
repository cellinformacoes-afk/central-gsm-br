import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const { access_token } = await request.json();
    if (!access_token) {
      return NextResponse.json({ session: null, profile: null });
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL || '',
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser(access_token);
    
    if (authError || !user) {
      return NextResponse.json({ session: null, profile: null });
    }

    // Bloqueio manual de golpistas (contestação indevida)
    const blockedUsers = [
      'cfef9d31-0685-44b6-95f1-9cbfe60ac558', // Bernardo
      '10ea5e2c-4828-4cc7-8f4e-02600c265bf2', // Wylliam / Mateus
      '082770a6-5b58-42f9-9072-ba74496acfc6', // Carlos Boccia
      '60a17e43-8d31-4c7d-ac32-d688059813c2', // Marcos Antonio
      '8120284e-60b7-422f-a536-2164dab63476', // Manoel Jose dos Santos Filho (manoellmoralrl@gmail.com) - MED indevido 12/10/2026
    ];
    
    if (blockedUsers.includes(user.id)) {
      return NextResponse.json({ session: null, profile: null, error: 'Sua conta foi bloqueada por violação dos termos (Contestação Indevida).' }, { status: 403 });
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (profile?.role === 'banned') {
      return NextResponse.json({ session: null, profile: null, error: 'Sua conta foi bloqueada por violação dos termos (Contestação Indevida).' }, { status: 403 });
    }

    // Cadastro incompleto? (clientes antigos sem telefone / sem CPF / sem nome)
    const meta: any = user.user_metadata || {};
    const hasForeignDoc = !!(profile?.document_number || (meta.document_number && !meta.cpf));
    const missing = {
      name: !String(profile?.username || '').trim() || String(profile?.username || '').trim().length < 2,
      email: !user.email,
      document: !profile?.cpf && !hasForeignDoc,
      phone: !profile?.phone && !meta.phone,
    };

    return NextResponse.json({
      session: { user: { id: user.id, email: user.email } },
      profile: profile ? { ...profile, phone: profile.phone || meta.phone || null, missing } : null,
    });
  } catch (err: any) {
    return NextResponse.json({ session: null, profile: null });
  }
}
