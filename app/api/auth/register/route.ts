import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { getCountry, normalizePhone, normalizeDocByType, getDocType, defaultDocFor, docTypesFor } from '@/lib/utils/countries';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    const name = String(body.name || '').trim().replace(/\s+/g, ' ');
    const country = getCountry(String(body.country || 'BR').toUpperCase());
    // Tipo de documento escolhido nas bolinhas. Brasileiro e sempre CPF.
    const requestedDoc = String(body.docType || defaultDocFor(country.code)).toUpperCase();
    const docTypeId = docTypesFor(country.code).some((d) => d.id === requestedDoc) ? requestedDoc : defaultDocFor(country.code);
    const docType = getDocType(docTypeId);
    const isCPF = docType.id === 'CPF';
    // "document" e o campo novo; "cpf" mantido por compatibilidade
    const docRaw = String(body.document || body.cpf || '');
    const phoneRaw = String(body.phone || '');
    const dialRaw = String(body.dial || '');

    if (!name) return NextResponse.json({ error: 'O nome é obrigatório.' }, { status: 400 });
    if (name.length < 3) return NextResponse.json({ error: 'Digite seu nome completo.' }, { status: 400 });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Digite um e-mail válido.' }, { status: 400 });
    }
    if (!docRaw) return NextResponse.json({ error: `O ${docType.label} é obrigatório.` }, { status: 400 });
    if (!phoneRaw) return NextResponse.json({ error: 'O telefone / WhatsApp é obrigatório.' }, { status: 400 });
    if (!password || password.length < 6) {
      return NextResponse.json({ error: 'A senha precisa ter pelo menos 6 caracteres.' }, { status: 400 });
    }

    const doc = normalizeDocByType(docType.id, docRaw, country.code);
    if (!doc) {
      return NextResponse.json({
        error: isCPF
          ? 'CPF inválido. Por favor, insira um CPF válido.'
          : `${docType.label} inválido. Formato esperado: ${docType.hint}.`,
      }, { status: 400 });
    }

    const phone = normalizePhone(country, phoneRaw, dialRaw);
    if (!phone) {
      return NextResponse.json({
        error: country.code === 'XX'
          ? 'Telefone inválido. Informe o código do país e o número.'
          : `Telefone inválido para ${country.name}. Ex: +${country.dial} ${country.phonePlaceholder}`,
      }, { status: 400 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // 0. Documento ou e-mail na lista de bloqueio?
    const { data: blacklistedDoc, error: blacklistError } = await supabaseAdmin
      .from('cpf_blacklist')
      .select('cpf, reason')
      .eq('cpf', doc)
      .maybeSingle();

    if (blacklistError && blacklistError.code !== 'PGRST116' && blacklistError.code !== '42P01') {
      console.error('Blacklist Check Error:', blacklistError);
    }
    if (blacklistedDoc) {
      const reason = blacklistedDoc.reason ? ` Motivo: ${blacklistedDoc.reason}` : '';
      return NextResponse.json({ error: `Este documento está bloqueado por questões de segurança.${reason}` }, { status: 403 });
    }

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

    // 0.2 Documento ja usado em outra conta? (checa ANTES de criar o login)
    if (isCPF) {
      const { data: cpfOwner } = await supabaseAdmin.from('profiles').select('id').eq('cpf', doc).limit(1);
      if (cpfOwner && cpfOwner.length > 0) {
        return NextResponse.json({ error: 'Este CPF já está cadastrado em outra conta. Faça login ou recupere sua senha.' }, { status: 400 });
      }
    } else {
      // Coluna document_number pode ainda nao existir; nesse caso ignora a checagem
      const { data: docOwner, error: docErr } = await supabaseAdmin
        .from('profiles').select('id').eq('document_type', docType.label).eq('document_number', doc).limit(1);
      if (!docErr && docOwner && docOwner.length > 0) {
        return NextResponse.json({ error: `Este ${docType.label} já está cadastrado em outra conta.` }, { status: 400 });
      }
    }

    // 1. Cria o login
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: name,
        phone,
        country: country.code,
        document_type: docType.label,
        document_number: doc,
        ...(isCPF ? { cpf: doc } : {}),
      },
    });

    if (authError) {
      console.error('Auth Error:', authError);
      const msg = /already|registered|exists/i.test(authError.message)
        ? 'Este e-mail já está cadastrado. Faça login ou recupere sua senha.'
        : authError.message;
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const userId = authData.user.id;

    // 2. Salva o perfil. Quem escolheu CPF salva no campo cpf; os outros documentos vao em document_number.
    const baseProfile: Record<string, any> = { id: userId, email, username: name, cpf: isCPF ? doc : null, role: 'user' };
    const extras = { phone, country: country.code, document_type: docType.label, document_number: doc };

    let { error: profileError } = await supabaseAdmin
      .from('profiles')
      .upsert({ ...baseProfile, ...extras }, { onConflict: 'id' });

    // Se as colunas novas ainda nao existem no banco, salva so o basico (o resto fica nos metadados do login)
    if (profileError && (profileError.code === 'PGRST204' || profileError.code === '42703' || /phone|country|document_/i.test(profileError.message || ''))) {
      ({ error: profileError } = await supabaseAdmin
        .from('profiles')
        .upsert(baseProfile, { onConflict: 'id' }));
    }

    if (profileError) {
      console.error('Profile Error:', profileError);
      // Nunca deixa uma conta criada pela metade: desfaz o login se o perfil nao foi salvo
      await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
      if (profileError.code === 'P0001' || profileError.code === '23505' || /cpf/i.test(profileError.message || '')) {
        return NextResponse.json({ error: profileError.message || 'Este documento já está cadastrado em outra conta.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Erro ao criar perfil. Tente novamente.' }, { status: 500 });
    }

    return NextResponse.json({ message: 'Conta criada com sucesso!' }, { status: 200 });
  } catch (error: any) {
    console.error('Registration API Error:', error);
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 });
  }
}
