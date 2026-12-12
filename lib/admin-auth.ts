import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase-admin';

/**
 * Valida o token Bearer da requisição e retorna o usuário autenticado.
 */
export async function getAuthUser(request: Request): Promise<User | null> {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.substring(7).trim();
  if (!token) return null;
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;
  return user;
}

export async function isAdminUser(userId: string): Promise<boolean> {
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .single();
  return profile?.role === 'admin';
}

/**
 * Exige que a requisição venha de um ADMIN logado.
 * Uso: const auth = await requireAdmin(request); if (auth.error) return auth.error;
 */
export async function requireAdmin(
  request: Request
): Promise<{ user: User; error: null } | { user: null; error: NextResponse }> {
  const user = await getAuthUser(request);
  if (!user) {
    return { user: null, error: NextResponse.json({ error: 'Não autorizado' }, { status: 401 }) };
  }
  if (!(await isAdminUser(user.id))) {
    return { user: null, error: NextResponse.json({ error: 'Acesso negado: somente admins' }, { status: 403 }) };
  }
  return { user, error: null };
}

/**
 * Para rotas internas (cron/automação): aceita CRON_SECRET via header
 * "Authorization: Bearer <CRON_SECRET>" ou um admin logado.
 */
export async function requireCronOrAdmin(
  request: Request
): Promise<{ error: NextResponse | null }> {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization') || '';
  if (secret && authHeader === `Bearer ${secret}`) return { error: null };
  const auth = await requireAdmin(request);
  return { error: auth.error };
}
