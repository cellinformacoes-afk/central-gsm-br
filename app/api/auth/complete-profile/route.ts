import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getAuthUser } from '@/lib/admin-auth';
import {
  getCountry, normalizePhone, normalizeDocByType, getDocType, defaultDocFor, docTypesFor, countryFromPhone,
} from '@/lib/utils/countries';

export const dynamic = 'force-dynamic';

/**
 * Completa o cadastro de clientes antigos (sem telefone, sem CPF/documento ou sem nome).
 * So preenche o que esta faltando: nunca troca um CPF/documento ja cadastrado.
 */
export async function POST(request: Request) {
  try {
    const user = await getAuthUser(request);
    if (!user) return NextResponse.json({ error: 'Sessão expirada. Faça login novamente.' }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const meta: any = user.user_metadata || {};

    const { data: profile, error: profErr } = await supabaseAdmin.from('profiles').select('*').eq('id', user.id).single();
    if (profErr || !profile) return NextResponse.json({ error: 'Perfil não encontrado.' }, { status: 404 });

    const hasForeignDoc = !!(profile.document_number || (meta.document_number && !meta.cpf));
    const missing = {
      name: String(profile.username || '').trim().length < 2,
      document: !profile.cpf && !hasForeignDoc,
      phone: !profile.phone && !meta.phone,
    };

    const profileUpdate: Record<string, any> = {};
    const extrasUpdate: Record<string, any> = {};
    const metaUpdate: Record<string, any> = {};

    // Nome
    if (missing.name) {
      const name = String(body.name || '').trim().replace(/\s+/g, ' ');
      if (name.length < 3) return NextResponse.json({ error: 'Digite seu nome completo.' }, { status: 400 });
      profileUpdate.username = name;
      metaUpdate.full_name = name;
    }

    // Telefone (define o pais)
    let countryCode = countryFromPhone(profile.phone || meta.phone, profile.country || meta.country);
    if (missing.phone) {
      const country = getCountry(String(body.country || 'BR').toUpperCase());
      const phone = normalizePhone(country, String(body.phone || ''), String(body.dial || ''));
      if (!phone) {
        return NextResponse.json({
          error: country.code === 'BR'
            ? 'Digite um telefone / WhatsApp válido com DDD. Ex: (11) 98765-4321'
            : country.code === 'XX'
              ? 'Informe o código do país e o número do telefone.'
              : `Telefone inválido para ${country.name}. Ex: +${country.dial} ${country.phonePlaceholder}`,
        }, { status: 400 });
      }
      countryCode = country.code;
      extrasUpdate.phone = phone;
      extrasUpdate.country = country.code;
      metaUpdate.phone = phone;
      metaUpdate.country = country.code;
    }

    // Documento (telefone do Brasil = CPF obrigatorio)
    if (missing.document) {
      const requested = String(body.docType || defaultDocFor(countryCode)).toUpperCase();
      const docTypeId = docTypesFor(countryCode).some((d) => d.id === requested) ? requested : defaultDocFor(countryCode);
      const docType = getDocType(docTypeId);
      const doc = normalizeDocByType(docType.id, String(body.document || ''), countryCode);
      if (!doc) {
        return NextResponse.json({
          error: docType.id === 'CPF'
            ? 'CPF inválido. Por favor, insira um CPF válido.'
            : `${docType.label} inválido. Formato esperado: ${docType.hint}.`,
        }, { status: 400 });
      }

      // Bloqueado?
      const { data: blocked } = await supabaseAdmin.from('cpf_blacklist').select('cpf').eq('cpf', doc).maybeSingle();
      if (blocked) return NextResponse.json({ error: 'Este documento está bloqueado por questões de segurança.' }, { status: 403 });

      if (docType.id === 'CPF') {
        const { data: owner } = await supabaseAdmin.from('profiles').select('id').eq('cpf', doc).neq('id', user.id).limit(1);
        if (owner && owner.length > 0) {
          return NextResponse.json({ error: 'Este CPF já está cadastrado em outra conta. Use o seu próprio CPF ou fale com o suporte.' }, { status: 400 });
        }
        profileUpdate.cpf = doc;
        metaUpdate.cpf = doc;
      } else {
        const { data: owner, error: ownErr } = await supabaseAdmin
          .from('profiles').select('id').eq('document_type', docType.label).eq('document_number', doc).neq('id', user.id).limit(1);
        if (!ownErr && owner && owner.length > 0) {
          return NextResponse.json({ error: `Este ${docType.label} já está cadastrado em outra conta.` }, { status: 400 });
        }
      }
      extrasUpdate.document_type = docType.label;
      extrasUpdate.document_number = doc;
      metaUpdate.document_type = docType.label;
      metaUpdate.document_number = doc;
      if (!extrasUpdate.country) { extrasUpdate.country = countryCode; metaUpdate.country = countryCode; }
    }

    if (!Object.keys(profileUpdate).length && !Object.keys(extrasUpdate).length) {
      return NextResponse.json({ ok: true, message: 'Cadastro já está completo.' });
    }

    // Salva no perfil (com as colunas novas; se ainda nao existirem, salva so o basico)
    let { error: upErr } = await supabaseAdmin.from('profiles').update({ ...profileUpdate, ...extrasUpdate }).eq('id', user.id);
    if (upErr && (upErr.code === 'PGRST204' || upErr.code === '42703' || /phone|country|document_/i.test(upErr.message || ''))) {
      upErr = Object.keys(profileUpdate).length
        ? (await supabaseAdmin.from('profiles').update(profileUpdate).eq('id', user.id)).error
        : null;
    }
    if (upErr) {
      console.error('complete-profile update error:', upErr);
      if (upErr.code === 'P0001' || upErr.code === '23505' || /cpf/i.test(upErr.message || '')) {
        return NextResponse.json({ error: upErr.message || 'Este CPF já está cadastrado em outra conta.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Não foi possível salvar. Tente novamente.' }, { status: 500 });
    }

    // Guarda tambem nos dados do login (garante telefone/documento mesmo sem as colunas novas)
    await supabaseAdmin.auth.admin.updateUserById(user.id, { user_metadata: { ...meta, ...metaUpdate } }).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('complete-profile error:', err);
    return NextResponse.json({ error: 'Erro interno no servidor' }, { status: 500 });
  }
}
