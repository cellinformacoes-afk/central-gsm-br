-- =====================================================================
-- CORREÇÃO DE SEGURANÇA — Central GSM — 12/12/2026
-- Cole TUDO no Supabase > SQL Editor > Run.  Pode rodar mais de uma vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) PROFILES: cliente NÃO pode mais alterar o próprio saldo/plano/etc.
--    (Antes: qualquer cliente logado fazia UPDATE balance=999 direto.)
--    Funções do sistema (SECURITY DEFINER) e service_role continuam podendo.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.balance IS DISTINCT FROM OLD.balance
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.frp_credits IS DISTINCT FROM OLD.frp_credits
       OR NEW.cpf IS DISTINCT FROM OLD.cpf
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.asaas_customer_id IS DISTINCT FROM OLD.asaas_customer_id
       OR NEW.id IS DISTINCT FROM OLD.id
    THEN
      RAISE EXCEPTION 'Nao e permitido alterar este campo.' USING ERRCODE = '42501';
    END IF;

    -- Plano: o cliente só pode REBAIXAR para free (usado quando o plano expira)
    IF NEW.plan IS DISTINCT FROM OLD.plan AND NEW.plan <> 'free' THEN
      RAISE EXCEPTION 'Nao e permitido alterar o plano.' USING ERRCODE = '42501';
    END IF;
    IF NEW.plan_expiration_date IS DISTINCT FROM OLD.plan_expiration_date
       AND NEW.plan IS DISTINCT FROM 'free' THEN
      RAISE EXCEPTION 'Nao e permitido alterar a expiracao do plano.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_sensitive_columns();

-- Cliente também não pode inserir perfil com saldo/role
CREATE OR REPLACE FUNCTION public.protect_profile_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    NEW.balance := 0;
    NEW.role := 'user';
    NEW.plan := 'free';
    NEW.plan_expiration_date := NULL;
    NEW.frp_credits := 0;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_insert ON public.profiles;
CREATE TRIGGER trg_protect_profile_insert
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_insert();


-- ---------------------------------------------------------------------
-- 2) Funções internas: SOMENTE o servidor (service_role) pode executar.
--    (Antes: cliente chamava process_wallet_transaction e se dava saldo.)
-- ---------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'process_wallet_transaction', 'allocate_rental_account', 'purchase_service_v2',
        'handle_payment_success', 'handle_payment_fraud', 'process_automation_task',
        'mark_rental_notified', 'monitor_rental_expiration', 'monitor_rental_expiration_v3',
        'get_expired_rentals_v2', 'get_pending_whatsapp_alerts'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;


-- ---------------------------------------------------------------------
-- 3) Funções de ADMIN usadas pelo painel (aprovar plano, cancelar pedido):
--    renomeia a original para *_impl (bloqueada) e cria uma "porta"
--    com o mesmo nome que só deixa passar ADMIN ou o servidor.
--    O painel admin continua funcionando sem mudar nada.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  fn text;
  argname text;
  ret text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['approve_plan_purchase_request', 'cancel_order_v2'] LOOP
    argname := CASE fn WHEN 'approve_plan_purchase_request' THEN 'p_request_id' ELSE 'p_order_id' END;

    -- Renomeia a original só na primeira execução
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname = 'public' AND p.proname = fn || '_impl') THEN
      EXECUTE format('ALTER FUNCTION public.%I(uuid) RENAME TO %I', fn, fn || '_impl');
    END IF;

    SELECT pg_get_function_result(p.oid) INTO ret
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = fn || '_impl';

    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(uuid) FROM PUBLIC, anon, authenticated', fn || '_impl');
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(uuid) TO service_role', fn || '_impl');

    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION public.%1$I(%2$I uuid)
      RETURNS %3$s
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public
      AS $body$
      BEGIN
        IF NOT (
          coalesce(auth.role(), '') = 'service_role'
          OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
        ) THEN
          RAISE EXCEPTION 'Acesso negado: somente admin.' USING ERRCODE = '42501';
        END IF;
        RETURN public.%4$I(%2$I);
      END;
      $body$;
    $f$, fn, argname, ret, fn || '_impl');

    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(uuid) FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(uuid) TO authenticated, service_role', fn);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- Conferência (deve listar o que cada papel pode executar)
SELECT p.proname,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS cliente_logado_pode,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anonimo_pode
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f'
ORDER BY 1;
