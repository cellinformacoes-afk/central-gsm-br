import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { isValidCPF } from '@/lib/utils/cpf-validator';

/** Normaliza telefone BR: aceita com ou sem +55; retorna DDD + numero (10 ou 11 digitos) ou null. */
function normalizePhone(raw: string): string | null {
  let d = String(raw || '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  const ddd = Number(d.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  if (d.length === 11 && d[2] !== '9') return null; // celular precisa comecar com 9
  return d;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    const name = String(body.name || '').trim().replace(/\s+/g, ' ');
    const cpf = String(body.cpf || '');
    const phoneRaw = String(body.phone || '');

    if (!name) return NextResponse.json({ error: 'O nome é obrigatório.' }, { status: 400 });
    if (name.length < 3) return NextResponse.json({ error: 'Digite seu nome completo.' }, { status: 400 });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Digite um e-mail válido.' }, { status: 400 });
    }
    if (!cpf) return NextResponse.json({ error: 'O CPF é obrigatório.' }, { status: 400 });
    if (!phoneRaw) return NextResponse.json({ error: 'O telefone / WhatsApp é obrigatório.' }, { status: 400 });
    if (!password || password.length < 6) {
      return NextResponse.json({ error: 'A senha precisa ter pelo menos 6 caracteres.' }, { status: 400 });
    }

    const cleanCpf = cpf.replace(/\D/g, '');
    if (!isValidCPF(cleanCpf)) {
      return NextResponse.json({ error: 'CPF inválido. Por favor, insira um CPF válido.' }, { status: 400 });
    }

    const phone = normalizePhone(phoneRaw);
    if (!phone) {
      return NextResponse.json({ error: 'Telefone inválido. Use DDD + número, ex: (11) 98765-4321.' }, { status: 400 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // 0. Check if CPF or Email is blacklisted
    const { data: blacklistedCpf, error: blacklistError } = await supabaseAdmin
      .from('cpf_blacklist')
      .select('cpf, reason')
      .eq('cpf', cleanCpf)
      .maybeSingle();

    if (blacklistError) {
      if (blacklistError.code === '42P01') {
        console.warn('CPF Blacklist table not found, skipping check.');
      } else if (blacklistError.code !== 'PGRST116') {
        console.error('Blacklist Check Error:', blacklistError);
      }
    }

    if (blacklistedCpf) {
      const reason = blacklistedCpf.reason ? ` Motivo: ${blacklistedCpf.reason}` : '';
      return NextResponse.json({ error: `Este CPF está bloqueado por questões de segurança.${reason}` }, { status: 403 });
    }

    // 0.1 Check if Email is blacklisted
    const cleanEmail = email.toLowerCase();
    const { data: blacklistedEmail } = await supabaseAdmin
      .from('cpf_blacklist')
      .select('cpf, reason')
      .eq('cpf', cleanEmail)
      .maybeSingle();

    if (blacklistedEmail) {
      const reason = blacklistedEmail.reason ? ` Motivo: ${blacklistedEmail.reason}` : '';
      return NextResponse.json({ error: `Este e-mail está bloqueado por questões de segurança.${reason}` }, { status: 403 });
    }

    // 0.2 CPF ja usado em outra conta? (checa ANTES de criar o login)
    const { data: cpfOwner } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('cpf', cleanCpf)
      .limit(1);
    if (cpfOwner && cpfOwner.length > 0) {
      return NextResponse.json({ error: 'Este CPF já está cadastrado em outra conta. Faça login ou recupere sua senha.' }, { status: 400 });
    }

    // 1. Create the user in Auth
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true, // Auto-confirm for now as per current site behavior
      user_metadata: { full_name: name, cpf: cleanCpf, phone }
    });

    if (authError) {
      console.error('Auth Error:', authError);
      const msg = /already|registered|exists/i.test(authError.message)
        ? 'Este e-mail já está cadastrado. Faça login ou recupere sua senha.'
        : authError.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const userId = authData.user.id;

    // 2. Upsert the profile with CPF + telefone
    const baseProfile = { id: userId, email, username: name, cpf: cleanCpf, role: 'user' };
    let { error: profileError } = await supabaseAdmin
      .from('profiles')
      .upsert({ ...baseProfile, phone }, { onConflict: 'id' });

    // Se a coluna "phone" ainda nao existir no banco, salva sem ela (telefone fica nos metadados do login)
    if (profileError && (profileError.code === 'PGRST204' || profileError.code === '42703' || /phone/i.test(profileError.message || ''))) {
      ({ error: profileError } = await supabaseAdmin
        .from('profiles')
        .upsert(baseProfile, { onConflict: 'id' }));
    }

    if (profileError) {
      console.error('Profile Error:', profileError);
      // Nunca deixa uma conta criada sem CPF: desfaz o login se o perfil nao foi salvo
      await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
      if (profileError.code === 'P0001' || profileError.code === '23505' || /cpf/i.test(profileError.message || '')) {
        return NextResponse.json({ error: profileError.message || 'Este CPF já está cadastrado em outra conta.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Erro ao criar perfil. Tente novamente.' }, { status: 500 });
    }

    return NextResponse.json({ message: 'Conta criada com sucesso!' }, { status: 200 });
  } catch (error: any) {
    console.error('Registration API Error:', error);
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 });
  }
}
