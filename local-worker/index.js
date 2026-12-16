/**
 * =========================================================
 *  CENTRAL GSM — WORKER LOCAL (PC) — 100% AUTOMATICO
 *  Suporta: UnlockTool, TSM, Android Multi, TFM
 *  Chrome abre sozinho via CDP — Cloudflare bypassa!
 * =========================================================
 */

const path   = require('path');
const http   = require('http');
const fs     = require('fs');
const { spawn } = require('child_process');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require('playwright');
require('dotenv').config({ path: path.join(__dirname, '.env') });

// ── Config ────────────────────────────────────────────────
const INTERVALO_MS   = 30 * 60 * 1000; // 30 minutos
const MAX_TENTATIVAS = 4;
const CDP_URL        = 'http://localhost:9222';
const CHROME_PROFILE = path.join(__dirname, 'chrome-real-profile');

const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  (process.env.LOCALAPPDATA || '') + '\\Google\\Chrome\\Application\\chrome.exe',
];

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('ERRO: Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

function log(nivel, msg) {
  const hora = new Date().toLocaleTimeString('pt-BR');
  console.log(`[${hora}] [${nivel}] ${msg}`);
}

// ── Configuracoes de cada ferramenta ─────────────────────

const FERRAMENTAS = {
  unlock: {
    nome: 'UnlockTool',
    keywords: ['unlock'],
    loginUrl: 'https://unlocktool.net/post-in/',
    passwordChangeUrl: 'https://unlocktool.net/password-change/',
    userSel: 'input[name="username"], input[type="text"]',
    passSel: 'input[type="password"]',
    submitSel: 'button[type="submit"], input[type="submit"]',
    temCloudflare: true,
  },
  tsm: {
    nome: 'TSM Tool',
    keywords: ['tsm'],
    loginUrl: 'https://tsm-tool.com/login',
    logoutUrl: 'https://tsm-tool.com/?act=Logout',
    passwordChangeUrl: 'https://tsm-tool.com/?act=UserUpdate',
    userSel: 'input[placeholder*="Username" i], input[placeholder*="Email" i], input[name="email"], input[name="username"]',
    passSel: 'input[type="password"]',
    submitSel: 'input.btn-primary, button[type="submit"], input[type="submit"]',
    temCloudflare: true,
  },
  androidmulti: {
    nome: 'Android Multi Tool',
    keywords: ['android multi', 'android_multi'],
    loginUrl: 'https://androidmultitool.com/controller/login',
    passwordChangeUrl: 'https://androidmultitool.com/controller/account/',
    logoutUrl: 'https://androidmultitool.com/controller/login?action=logout',
    userSel: 'input#email, input[name="email"], input[placeholder*="Email" i]',
    passSel: 'input#password, input[type="password"]',
    submitSel: 'button.btn-primary, button[type="submit"]',
    temCloudflare: true,
  },
  tfm: {
    nome: 'TFM Tool',
    keywords: ['tfm'],
    loginUrl: 'https://beta.tfmtool.com/auth/login',
    logoutUrl: 'https://beta.tfmtool.com/auth/logout',
    passwordChangeUrl: 'https://beta.tfmtool.com/dashboard/profile',
    userSel: 'input#email, input[name="email"], input[name="username"], input[type="email"], input[placeholder*="email" i], input[placeholder*="user" i], input[type="text"]',
    passSel: 'input#password, input[type="password"], input[name="password"]',
    submitSel: 'button[type="submit"], input[type="submit"], button:has-text("Login"), button:has-text("Sign in"), button.btn',
    temCloudflare: false,
  },
};

// ── Detectar ferramenta pelo service_title ────────────────

function detectarFerramenta(serviceTitle) {
  const t = (serviceTitle || '').toLowerCase();
  for (const [key, cfg] of Object.entries(FERRAMENTAS)) {
    if (cfg.keywords.some(k => t.includes(k))) return key;
  }
  return null;
}

// ── Supabase helpers ──────────────────────────────────────

async function buscarTarefa() {
  const agora = new Date().toISOString();
  const { data, error } = await supabase
    .from('automation_tasks')
    .select('*')
    .eq('type', 'password_reset')
    .or('status.eq.pending,status.eq.running')
    .or(`next_retry_at.is.null,next_retry_at.lte.${agora}`)
    .not('account_id', 'is', null)   // ignora tarefas sem conta vinculada
    .order('created_at', { ascending: true })
    .limit(1000); // limite alto: tarefas de ferramentas nao suportadas (Samsung, DFT...) nao podem travar a fila

  if (error) { log('ERRO', `Supabase: ${error.message}`); return null; }
  if (!data || data.length === 0) return null;

  // Pega primeira tarefa com ferramenta reconhecida
  return data.find(t => detectarFerramenta(t.service_title) !== null) || null;
}

async function marcarRodando(id) {
  await supabase.from('automation_tasks')
    .update({ status: 'running', updated_at: new Date().toISOString() })
    .eq('id', id);
}

async function marcarSucesso(id) {
  await supabase.from('automation_tasks')
    .update({ status: 'done', updated_at: new Date().toISOString() })
    .eq('id', id);
}

async function marcarFalha(task, motivo, intervencao) {
  const tentativas = (task.attempts || 0) + 1;
  const status = intervencao ? 'needs_intervention'
    : tentativas >= MAX_TENTATIVAS ? 'failed' : 'pending';
  const retry = status === 'pending'
    ? new Date(Date.now() + 5 * 60 * 1000).toISOString()
    : null;
  await supabase.from('automation_tasks')
    .update({ status, attempts: tentativas, error_message: motivo, next_retry_at: retry, updated_at: new Date().toISOString() })
    .eq('id', task.id);
}

async function atualizarConta(accountId, novaSenha, email) {
  // Buscar a conta atual para preservar outros campos em credentials se houver
  const { data: contaAtual } = await supabase.from('service_accounts').select('credentials').eq('id', accountId).single();
  const credsAtualizadas = {
    ...(contaAtual?.credentials || {}),
    email: email,
    password: novaSenha
  };

  const { error } = await supabase.from('service_accounts')
    .update({
      status: 'available',
      credentials: credsAtualizadas,
      last_renewed_at: new Date().toISOString()
    })
    .eq('id', accountId);
  if (error) log('ERRO', `Falha ao atualizar conta: ${error.message}`);
  else {
    log('INFO', `✅ Conta atualizada no banco: ${email}`);
    log('INFO', `🔑 NOVA SENHA SALVA: [${novaSenha}] ← guarde se precisar corrigir manualmente`);
  }
}

// ── Chrome: auto-abrir se necessario ─────────────────────

function verificarChromeAberto() {
  return new Promise((resolve) => {
    http.get(`${CDP_URL}/json/version`, (res) => {
      resolve(res.statusCode === 200);
    }).on('error', () => resolve(false));
  });
}

async function abrirChromeSeNecessario() {
  const jaAberto = await verificarChromeAberto();
  if (jaAberto) { log('INFO', 'Chrome ja aberto!'); return true; }

  const chromePath = CHROME_PATHS.find(p => fs.existsSync(p));
  if (!chromePath) { log('ERRO', 'Google Chrome nao encontrado!'); return false; }

  log('INFO', 'Abrindo Chrome automaticamente...');
  spawn(chromePath, [
    '--remote-debugging-port=9222',
    `--user-data-dir=${CHROME_PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,900',
    '--start-minimized',
  ], { detached: true, stdio: 'ignore' }).unref();

  for (let i = 0; i < 15; i++) {
    await new Promise(r => setTimeout(r, 2000));
    if (await verificarChromeAberto()) {
      log('INFO', `Chrome pronto em ${(i + 1) * 2}s!`);
      await new Promise(r => setTimeout(r, 5000));
      return true;
    }
  }
  log('ERRO', 'Chrome demorou demais!');
  return false;
}

// ── Helpers ───────────────────────────────────────────────

function gerarSenha() {
  // Sem caracteres especiais (!@#) - alguns sites recusam e causam falha na troca
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let s = '';
  for (let i = 0; i < 14; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

// Tenta encontrar URL de troca de senha navegando no site logado
async function encontrarUrlTrocaSenha(page, baseUrl) {
  const keywords = ['password', 'senha', 'profile', 'perfil', 'account', 'conta', 'settings', 'setting', 'configurac', 'usuario', 'user'];
  const links = await page.$$eval('a', els =>
    els.map(a => ({ href: a.href, text: (a.innerText || '').toLowerCase() }))
  );
  for (const link of links) {
    if (keywords.some(k => link.href.toLowerCase().includes(k) || link.text.includes(k))) {
      if (link.href && link.href.startsWith('http')) return link.href;
    }
  }
  // Tentar URLs comuns
  const comuns = ['/user/setting', '/user/settings', '/password-change', '/change-password', '/profile', '/account', '/settings', '/user/profile', '/user/password'];
  for (const u of comuns) {
    const url = baseUrl.replace(/\/$/, '') + u;
    try {
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 10000 });
      if (resp && resp.ok()) return url;
    } catch {}
  }
  return null;
}

// Preenche e submete formulario de troca de senha
async function trocarSenhaNaPagina(page, senhaAntiga, senhaNova) {
  await page.waitForTimeout(3000);

  // Tenta abrir modais de troca de senha (ex: TFM Beta)
  await page.evaluate(() => {
    const els = [...document.querySelectorAll('*')];
    const btnModal = els.find(b => {
      // Ignora elementos que tem filhos textuais soltos, foca nos mais internos
      if (b.children.length > 0 && b.tagName !== 'BUTTON' && b.tagName !== 'A') return false; 
      const txt = (b.textContent || '').trim().toLowerCase();
      return txt === 'alterar a senha' || txt === 'change password' || txt === 'alterar senha';
    });
    if (btnModal) btnModal.click();
  });
  await page.waitForTimeout(1500);

  // Metodo 1: input[type="password"]
  let campos = [];
  for (let i = 0; i < 10; i++) {
    campos = await page.$$('input[type="password"]');
    if (campos.length >= 3) break;
    await page.waitForTimeout(500);
  }

  // Metodo 2: placeholder com senha/password
  if (campos.length < 3) {
    const altCampos = await page.$$('input[placeholder*="password" i], input[placeholder*="senha" i]');
    if (altCampos.length >= 3) campos = altCampos;
  }

  // Metodo 3: name ou id com senha/password
  if (!campos.length) {
    const todosInputs = await page.$$('input:not([type="hidden"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([disabled])');
    for (const inp of todosInputs) {
      const attrs = await inp.evaluate(el => ({
        placeholder: (el.placeholder || '').toLowerCase(),
        name: (el.name || '').toLowerCase(),
        id: (el.id || '').toLowerCase(),
        type: el.type || 'text'
      })).catch(() => ({}));
      if (['password','senha','pass','pwd'].some(k =>
        attrs.placeholder?.includes(k) || attrs.name?.includes(k) || attrs.id?.includes(k))) {
        campos = [inp];
        log('ROBO', `Campo senha encontrado por atributo: name=${attrs.name} id=${attrs.id}`);
        break;
      }
    }
  }

  if (!campos.length) {
    log('ROBO', 'Nenhum campo de senha encontrado na pagina!');
    return false;
  }

  // Triple-click + fill garante que o campo e limpo antes de preencher (evita senhas incorretas)
  async function preencherCampo(campo, valor) {
    await campo.click({ clickCount: 3 });
    await page.waitForTimeout(150);
    await campo.fill('');
    await page.waitForTimeout(100);
    await campo.fill(valor);
    // Verificar se o valor foi preenchido corretamente
    const valorAtual = await campo.inputValue().catch(() => '');
    if (valorAtual !== valor) {
      log('ROBO', `AVISO: campo nao preencheu corretamente! Tentando de novo...`);
      await campo.click({ clickCount: 3 });
      await campo.fill(valor);
    }
  }

  if (campos.length === 1) {
    await preencherCampo(campos[0], senhaNova);
    log('ROBO', 'Campo unico de senha preenchido');
  } else if (campos.length >= 3) {
    await preencherCampo(campos[0], senhaAntiga); // Senha atual
    await preencherCampo(campos[1], senhaNova);   // Nova senha
    await preencherCampo(campos[2], senhaNova);   // Confirmar
    log('ROBO', `Senhas preenchidas: antiga=${senhaAntiga.length}chars, nova=${senhaNova.length}chars`);
  } else {
    await preencherCampo(campos[0], senhaNova);   // Nova senha
    await preencherCampo(campos[1], senhaNova);   // Confirmar
  }

  const urlAntes = page.url();
  await page.waitForTimeout(500);

  // Tratar dialogs (ex: alert('Senha alterada com sucesso!'))
  let dialogMsg = '';
  const onDialog = async d => {
    try {
      dialogMsg = (d.message() || '').toLowerCase();
      log('ROBO', `[Alerta Popup] "${dialogMsg}"`);
      await d.accept().catch(() => {});
    } catch {}
  };
  page.on('dialog', onDialog);

  // Clicar botao - estrategias em ordem de prioridade
  let clicou = false;

  // PRIORIDADE 0: Playwright getByText - clique fisico real (funciona em Vue/Nuxt modals)
  if (!clicou) {
    for (const texto of ['Atualizar senha', 'Update password', 'Atualizar Senha', 'Update Password']) {
      try {
        const btn = page.getByText(texto, { exact: true });
        if (await btn.count() > 0) {
          await btn.first().click({ force: true });
          clicou = true;
          log('ROBO', `Botao clicado por getByText exato: "${texto}"`);
          break;
        }
      } catch {}
    }
  }
  // 0: page.evaluate - clica no botao DEPOIS dos campos de senha (evita clicar no botao errado)
  if (!clicou) {
    try {
      const clicked = await page.evaluate(() => {
        // Achar o ULTIMO campo de senha na pagina
        const passFields = [...document.querySelectorAll('input[type="password"], input[placeholder*="password" i], input[placeholder*="senha" i]')];
        const lastPassField = passFields[passFields.length - 1] || null;

        const allBtns = [...document.querySelectorAll('button, input[type="submit"], a.btn, [role="button"]')];

        let btn = null;
        if (lastPassField) {
          // Pegar o primeiro botao de submit/save que aparece APOS o ultimo campo de senha no DOM
          btn = allBtns.find(b => {
            const isAfter = lastPassField.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
            const txt = (b.textContent || b.value || '').toLowerCase().trim();
            const isSaveBtn = b.type === 'submit' || txt.includes('update') || txt.includes('salvar') || txt.includes('save') || txt.includes('confirm') || txt.includes('change') || txt.includes('atualizar');
            return isAfter && isSaveBtn;
          });
        }
        // Fallback: botao com texto de salvar/update
        if (!btn) {
          btn = allBtns.find(el => {
            const txt = (el.textContent || el.value || '').toLowerCase().trim();
            return txt.includes('update') || txt.includes('salvar') || txt.includes('save') || txt.includes('atualizar') || txt.includes('confirmar') || txt === 'atualizar senha' || txt === 'update password';
          });
        }
        if (btn) {
          btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
          btn.click();
          return (btn.textContent || btn.value || 'btn').trim().substring(0, 40);
        }
        return null;
      });
      if (clicked) { clicou = true; log('ROBO', `Botao clicado via JS: "${clicked}"`); }
    } catch {}
  }

  // 1: Locator com texto (button, a, role=button)
  if (!clicou) {
    try {
      const btnLocator = page.locator('button, input[type="submit"], a, [role="button"]').filter({
        hasText: /salvar|save|update|atualizar|confirmar|update profile|atualizar perfil|atualizar senha|update password/i
      });
      if (await btnLocator.count() > 0) {
        await btnLocator.first().click();
        clicou = true;
        log('ROBO', 'Botao clicado por texto/locator!');
      }
    } catch {}
  }

  // 2: getByRole button
  if (!clicou) {
    try {
      const btn = page.getByRole('button', { name: /update|salvar|save|atualizar|atualizar senha|update password/i });
      if (await btn.count() > 0) { await btn.first().click(); clicou = true; log('ROBO', 'Botao clicado por getByRole!'); }
    } catch {}
  }

  // 3: text selector direto do Playwright
  if (!clicou) {
    for (const txt of ['Atualizar senha', 'Update password', 'Update Profile', 'Atualizar perfil', 'Salvar alterações', 'Save', 'Update']) {
      const el = await page.$(`text=${txt}`).catch(() => null);
      if (el) { await el.click(); clicou = true; log('ROBO', `Botao clicado por text="${txt}"!`); break; }
    }
  }

  // 4: CSS seletores
  if (!clicou) {
    const btn = await page.$('button[type="submit"], input[type="submit"], .btn-primary, .btn-success, button.btn');
    if (btn) { await btn.click(); clicou = true; log('ROBO', 'Botao clicado por CSS'); }
  }

  if (!clicou) {
    await page.keyboard.press('Enter');
    log('ROBO', 'Pressionando Enter como fallback');
  }

  // Monitora ativamente por até 6 segundos a cada 500ms
  let temSucesso = false;
  let temErro = false;

  for (let step = 0; step < 12; step++) {
    await page.waitForTimeout(500);

    // 1. Checar se apareceu popup dialog
    if (dialogMsg) {
      if (['incorret', 'invalid', 'wrong', 'erro', 'mismatch'].some(e => dialogMsg.includes(e))) {
        temErro = true;
        log('ROBO', `Erro via popup dialog: "${dialogMsg}"`);
        break;
      }
      if (['success', 'sucesso', 'alterad', 'changed', 'updated', 'atualizad', 'ok', 'salv'].some(s => dialogMsg.includes(s))) {
        temSucesso = true;
        log('ROBO', `Sucesso confirmado via popup dialog: "${dialogMsg}"`);
        break;
      }
    }

    // 2. Checar texto visivel
    const textoVisivel = await page.evaluate(() => (document.body?.innerText || '').toLowerCase()).catch(() => '');

    // Verifica ERROS visiveis para o usuario
    temErro = ['senha incorreta', 'senha atual incorreta', 'current password incorrect',
      'invalid password', 'wrong password', 'incorrect password', 'password mismatch',
      'senhas nao coincidem', 'passwords do not match', 'current password is not correct'].some(e => textoVisivel.includes(e));
    if (temErro) {
      log('ROBO', 'Formulario retornou ERRO visivel de senha');
      break;
    }

    // Verifica SUCESSO por palavras-chave
    const palavrasSucesso = ['success', 'sucesso', 'alterada', 'changed', 'updated', 'atualizada',
      'salvo', 'saved', 'password updated', 'senha alterada', 'profile updated',
      'perfil atualizado', 'password changed', 'senha atualizada', 'user updated',
      'successfully', 'sucesso!', 'salvo com sucesso', 'details updated', 'password has been changed'];
    if (palavrasSucesso.some(s => textoVisivel.includes(s))) {
      temSucesso = true;
      log('ROBO', 'Sucesso confirmado por texto visivel na pagina!');
      break;
    }

    // 3. Verificar alertas CSS (Bootstrap, Tailwind, SweetAlert)
    const temAlerta = await page.evaluate(() => {
      const selectors = ['.alert-success', '.toast-success', '.swal2-success', '[role="alert"].success', '.text-success', '.bg-success'];
      return selectors.some(s => !!document.querySelector(s));
    }).catch(() => false);

    if (temAlerta) {
      temSucesso = true;
      log('ROBO', 'Sucesso confirmado por elemento de alerta/toast!');
      break;
    }

    // 4. Se a URL mudou (redirect apos submit), provavelmente deu certo
    const urlAtual = page.url();
    const baseAntes = urlAntes.split('#')[0].split('?')[0];
    const baseDepois = urlAtual.split('#')[0].split('?')[0];
    if (baseDepois !== baseAntes && !baseDepois.includes('login') && !baseDepois.includes('challenge')) {
      temSucesso = true;
      log('ROBO', `URL mudou (${baseAntes} → ${baseDepois}) - redirect confirma sucesso!`);
      break;
    }
  }

  page.off('dialog', onDialog);

  if (temErro) return false;
  if (temSucesso) return true;

  // Se o modal fechou (nao ha mais campos de senha na tela) e nao tem erro = sucesso!
  if (clicou) {
    const camposRestantes = await page.$$('input[type="password"]').catch(() => []);
    if (camposRestantes.length === 0) {
      log('ROBO', 'Modal fechou apos clique (sem campos de senha visiveis) - assumindo sucesso!');
      return true;
    }
  }

  // Sem sucesso confirmado
  if (!clicou) log('ROBO', 'Nenhum botao foi clicado!');
  else log('ROBO', 'Botao clicado mas sem confirmacao visual explícita');
  return false;
}

// ── Logout helper ─────────────────────────────────────────

async function fazerLogout(page, config) {
  try {
    // 1: logoutUrl direto (mais rapido)
    if (config.logoutUrl) {
      await page.goto(config.logoutUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
      await page.waitForTimeout(1500);
      log('ROBO', `[${config.nome}] Logout via URL!`);
      return true;
    }
    // 2: Clicar no link Logout/Sair na pagina
    const logoutEl = await page.$('a:has-text("Logout"), a:has-text("logout"), a:has-text("Sair"), a:has-text("Sign out")').catch(() => null);
    if (logoutEl) {
      await logoutEl.click();
      await page.waitForTimeout(1500);
      log('ROBO', `[${config.nome}] Logout via click!`);
      return true;
    }
    // 3: page.evaluate - encontrar link logout no DOM
    const clicked = await page.evaluate(() => {
      const links = [...document.querySelectorAll('a')];
      const btn = links.find(l => /logout|sair|sign.?out/i.test(l.textContent || l.href || ''));
      if (btn) { btn.click(); return true; }
      return false;
    });
    if (clicked) { await page.waitForTimeout(1500); log('ROBO', `[${config.nome}] Logout via JS!`); return true; }
    return false;
  } catch {
    return false;
  }
}

// ── Teste de Login (Validacao Real) ───────────────────────

async function testarLogin(page, config, username, senha) {
  try {
    log('ROBO', `[${config.nome}] Testando se a nova senha funciona via login...`);
    await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(3000);

    const userField = await page.$(config.userSel).catch(() => null);
    const passField = await page.$(config.passSel).catch(() => null);
    if (!userField || !passField) return false;

    await userField.click({ clickCount: 3 });
    await userField.fill('');
    await userField.fill(username);
    await page.waitForTimeout(400);

    await passField.click({ clickCount: 3 });
    await passField.fill('');
    await passField.fill(senha);
    await page.waitForTimeout(600);

    const submitBtn = await page.$(config.submitSel).catch(() => null);
    if (submitBtn) await submitBtn.click();
    else await page.keyboard.press('Enter');

    await page.waitForTimeout(5000);

    const urlAtual = page.url().toLowerCase();
    if (!urlAtual.includes('login') && !urlAtual.includes('signin') && !urlAtual.includes('challenge')) {
      return true;
    }
    const texto = await page.evaluate(() => (document.body?.innerText || '').toLowerCase()).catch(() => '');
    const temErro = ['invalid', 'incorret', 'errad', 'wrong', 'incorreta'].some(e => texto.includes(e));
    return !temErro && !urlAtual.includes('login');
  } catch {
    return false;
  }
}

// ── Processador GENERICO (TSM, AMT, TFM, DFT) ────────────

async function processarFerramenta(task, config) {
  let { email: username, old_password: senhaAntiga } = task.payload || {};
  if (!username || !senhaAntiga) {
    return { ok: false, motivo: 'Dados incompletos no payload', intervencao: true };
  }
  
  username = username.trim();
  senhaAntiga = senhaAntiga.trim();

  // Cell Tool tem captcha de imagem - nao da pra automatizar
  if (config.temCaptchaImagem) {
    return {
      ok: false,
      motivo: `${config.nome} tem captcha de imagem - troque a senha manualmente e clique RESET MANUAL`,
      intervencao: true
    };
  }

  const senhaNova = task.payload?.new_password || gerarSenha();
  log('ROBO', `[${config.nome}] Processando: ${username}`);
  log('INFO', `[${config.nome}] Senha nova: ${senhaNova}  ← GUARDE SE FALHAR`);

  const chromeOk = await abrirChromeSeNecessario();
  if (!chromeOk) return { ok: false, motivo: 'Chrome nao abriu', intervencao: true };

  let page = null;
  let browser = null;
  try {
    browser = await chromium.connectOverCDP(CDP_URL);
    const context = browser.contexts()[0];
    page = await context.newPage();
    page.setDefaultTimeout(60000);

    log('ROBO', `[${config.nome}] Limpando cookies e sessao anterior...`);
    await context.clearCookies();
    // Limpar localStorage e sessionStorage (sites SPA como TFM usam isso para sessao)
    try {
      const origin = new URL(config.loginUrl).origin;
      await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.evaluate(() => {
        try { localStorage.clear(); } catch {}
        try { sessionStorage.clear(); } catch {}
      });
      log('ROBO', `[${config.nome}] localStorage e sessionStorage limpos!`);
    } catch {}

    // LOGIN — aguarda pagina carregar; captura redirecionamentos rapidos (ex: TSM na 1a tentativa)
    log('ROBO', `[${config.nome}] Abrindo ${config.loginUrl}...`);
    try {
      await page.goto(config.loginUrl, { waitUntil: 'load', timeout: 60000 });
    } catch (navErr) {
      if (navErr.message.includes('context') || navErr.message.includes('navigation') || navErr.message.includes('destroyed')) {
        log('ROBO', `[${config.nome}] Redirecionamento detectado - aguardando estabilizar...`);
        await page.waitForTimeout(4000); // aguarda redirect concluir
      } else {
        throw navErr; // erro inesperado - propaga normalmente
      }
    }
    // Pausa extra para sites SPA (ex: TSM Tool) terminarem de renderizar
    await page.waitForTimeout(config.temCloudflare ? 2000 : 4000);

    // Verificar se ja esta logado (redirecionou para fora do login)
    const urlDepoisDeIr = page.url();
    let jaLogado = !urlDepoisDeIr.toLowerCase().includes('login') &&
                   !urlDepoisDeIr.toLowerCase().includes('signin') &&
                   !urlDepoisDeIr.toLowerCase().includes('cloudflare') &&
                   !urlDepoisDeIr.toLowerCase().includes('challenge');

    // Se nao redirecionou, procura por um botao de "Logout" na pagina para confirmar
    if (!jaLogado) {
      const temLogout = await page.evaluate(() => {
        const els = [...document.querySelectorAll('a, button, span, div')];
        return els.some(el => {
          const txt = (el.textContent || '').toLowerCase().trim();
          const href = (el.href || '').toLowerCase();
          return txt === 'logout' || txt === 'sign out' || txt === 'sair' || href.includes('logout');
        });
      }).catch(() => false); // pagina pode estar redirecionando
      if (temLogout) jaLogado = true;
    }

    if (jaLogado) {
      log('ROBO', `[${config.nome}] Ja estava logado - fazendo logout...`);

      // Tenta navegar diretamente para a URL de logout
      const logoutUrl = config.logoutUrl || (new URL(config.loginUrl).origin + '/auth/logout');
      try {
        await page.goto(logoutUrl, { waitUntil: 'load', timeout: 15000 });
        await page.waitForTimeout(2000);
        log('ROBO', `[${config.nome}] Apos logout URL: ${page.url()}`);
      } catch {}

      // Se ainda nao foi pra pagina de login, tenta clicar no avatar e depois Sair
      if (!page.url().toLowerCase().includes('login')) {
        log('ROBO', `[${config.nome}] URL de logout nao redirecionou - tentando clicar em Sair...`);
        await page.evaluate(() => {
          const headerBtns = [...document.querySelectorAll('header button, nav button, header [role="button"]')];
          const lastBtn = headerBtns[headerBtns.length - 1];
          if (lastBtn) lastBtn.click();
        }).catch(() => {});
        await page.waitForTimeout(1500);
        await page.evaluate(() => {
          const els = [...document.querySelectorAll('*')];
          const sair = els.find(el => {
            if (el.children.length > 0) return false;
            const txt = (el.textContent || '').trim().toLowerCase();
            return txt === 'sair' || txt === 'logout' || txt === 'sign out' || txt === 'log out';
          });
          if (sair) (sair.closest('a') || sair.closest('button') || sair).click();
        }).catch(() => {});
        await page.waitForTimeout(2000);
      }

      log('ROBO', `[${config.nome}] Logout concluido! URL: ${page.url()}`);
    }
    // Vai para o formulario de login (sempre, apos logout ou se nao estava logado)
    if (!page.url().toLowerCase().includes('login')) {
      await page.goto(config.loginUrl, { waitUntil: 'load', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(config.temCloudflare ? 2000 : 5000);
    }
    // Aguarda formulario aparecer (Cloudflare Turnstile pode demorar)
    {
      let formularioOk = false;
      for (let i = 0; i < 15 && !formularioOk; i++) {
        await page.waitForTimeout(4000);
        const campo = await page.$(config.userSel).catch(() => null);
        if (campo) { formularioOk = true; break; }

        // Verificar se Cloudflare ja passou e redirecionou
        const urlAtual = page.url();
        if (!urlAtual.toLowerCase().includes('login') && !urlAtual.toLowerCase().includes('challenge')) {
          formularioOk = true; break;
        }

        // Movimento de mouse humano
        try {
          await page.mouse.move(200 + Math.random() * 400, 200 + Math.random() * 300);
          await page.waitForTimeout(300);
          await page.mouse.move(300 + Math.random() * 300, 150 + Math.random() * 200);
        } catch {}

        // Metodo 1: frameLocator (melhor para Turnstile cross-origin)
        let cfClicado = false;
        try {
          const turnstileFrame = page.frameLocator('iframe[src*="challenges.cloudflare.com"], iframe[src*="cloudflare.com/cdn-cgi"]');
          const cb = turnstileFrame.locator('input[type="checkbox"], [role="checkbox"], body');
          await cb.first().click({ timeout: 3000 });
          cfClicado = true;
          log('ROBO', `[${config.nome}] Turnstile clicado via frameLocator! (${i + 1})`);
          await page.waitForTimeout(6000);
        } catch {}

        // Metodo 2: iterar frames manualmente
        if (!cfClicado) {
          for (const frame of page.frames()) {
            try {
              const src = frame.url();
              if (src.includes('challenges.cloudflare.com') || src.includes('cloudflare.com/cdn-cgi') || src.includes('turnstile')) {
                await frame.click('input[type="checkbox"], body', { timeout: 3000 }).catch(() => {});
                cfClicado = true;
                log('ROBO', `[${config.nome}] Turnstile iframe clicado! (${i + 1})`);
                await page.waitForTimeout(6000);
                break;
              }
              const cb = await frame.$('input[type="checkbox"], [role="checkbox"]');
              if (cb) { await cb.click(); cfClicado = true; break; }
            } catch {}
          }
        }

        // Metodo 3: elemento .cf-turnstile na pagina principal
        if (!cfClicado) {
          try {
            const cfEl = await page.$('.cf-turnstile, [data-sitekey], iframe[src*="cloudflare"]');
            if (cfEl) { await cfEl.click(); cfClicado = true; log('ROBO', `[${config.nome}] .cf-turnstile clicado!`); }
            else {
              const cbMain = await page.$('input[type="checkbox"], [role="checkbox"]');
              if (cbMain) { await cbMain.click(); log('ROBO', `[${config.nome}] Checkbox principal clicado!`); }
            }
          } catch {}
        }

        // A cada 5 tentativas sem sucesso, recarregar a pagina
        if (i > 0 && i % 5 === 0) {
          log('ROBO', `[${config.nome}] Recarregando pagina apos ${i + 1} tentativas...`);
          await page.goto(config.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
          await page.waitForTimeout(3000);
        }

        log('ROBO', `[${config.nome}] Aguardando Cloudflare... (${i + 1}/15)`);
      }

      if (!formularioOk) {
        return { ok: false, motivo: `Formulario de login nao apareceu - ${config.nome}`, intervencao: false };
      }

      const urlAntesPreencher = page.url().toLowerCase();
      if (urlAntesPreencher.includes('login') || urlAntesPreencher.includes('challenge')) {
        // Preenche login - triple-click antes de preencher (evita mistura com valor anterior)
        const userField = await page.$(config.userSel);
        if (!userField) return { ok: false, motivo: `Campo usuario nao encontrado - ${config.nome}`, intervencao: true };
        await userField.click({ clickCount: 3 });
        await page.waitForTimeout(150);
        await userField.fill('');
        await userField.fill(username);

        // Pausa entre email e senha (como humano faria)
        await page.waitForTimeout(800);

        const passField = await page.$(config.passSel);
        if (!passField) return { ok: false, motivo: `Campo senha nao encontrado - ${config.nome}`, intervencao: true };
        await passField.click({ clickCount: 3 });
        await page.waitForTimeout(150);
        await passField.fill('');
        await passField.fill(senhaAntiga);

        await page.waitForTimeout(1000);
        const submitBtn = await page.$(config.submitSel);
        if (submitBtn) await submitBtn.click();
        else await page.keyboard.press('Enter');

        log('ROBO', `[${config.nome}] Login enviado...`);
        await page.waitForTimeout(5000);
      } else {
        log('ROBO', `[${config.nome}] Conta logada automaticamente, pulando envio do form...`);
      }

      // Verifica se logou usando texto visivel (nao HTML completo)
      const urlFinal = page.url();
      if (urlFinal.includes('login') || urlFinal.includes('signin')) {
        const textoLogin = await page.evaluate(() => (document.body?.innerText || '').toLowerCase()).catch(() => '');
        const errosLogin = ['invalid', 'incorret', 'errad', 'credenciais', 'wrong password', 'senha incorreta', 'usuario nao encontrado', 'user not found'];
        if (errosLogin.some(e => textoLogin.includes(e))) {
          return { ok: false, motivo: `Senha antiga incorreta - ${config.nome}`, intervencao: true };
        }
      }
    }

    // TROCA DE SENHA
    const baseUrl = new URL(config.loginUrl).origin;
    let urlSenha = config.passwordChangeUrl;

    if (!urlSenha) {
      log('ROBO', `[${config.nome}] Buscando pagina de troca de senha...`);
      urlSenha = await encontrarUrlTrocaSenha(page, baseUrl);
    }

    if (!urlSenha) {
      return { ok: false, motivo: `Pagina de troca de senha nao encontrada - ${config.nome}`, intervencao: true };
    }

    log('ROBO', `[${config.nome}] Trocando senha em: ${urlSenha}`);
    await page.goto(urlSenha, { waitUntil: 'domcontentloaded', timeout: 30000 });

    let sucesso = await trocarSenhaNaPagina(page, senhaAntiga, senhaNova);
    if (!sucesso) {
      log('ROBO', `[${config.nome}] Confirmacao visual incerta. Deslogando e testando login com nova senha...`);
      await fazerLogout(page, config);
      const logouComNova = await testarLogin(page, config, username, senhaNova);
      if (logouComNova) {
        log('ROBO', `[${config.nome}] ✅ Confirmado via login real! A senha nova funciona perfeitamente!`);
        sucesso = true;
      }
    }

    if (!sucesso) {
      log('ERRO', `[${config.nome}] Troca de senha falhou ou nao confirmada - verificar manualmente!`);
      return { ok: false, motivo: `Troca nao confirmada - ${config.nome}. Verifique manualmente`, intervencao: true };
    }
    log('ROBO', `[${config.nome}] ✅ SUCESSO! ${username} → ${senhaNova}`);
    return { ok: true, senhaNova };

  } catch (err) {
    log('ERRO', `[${config.nome}] ${err.message}`);
    return { ok: false, motivo: err.message, intervencao: false };
  } finally {
    if (page) await page.close().catch(() => {});
    // browser CDP e descartado pelo GC automaticamente
  }
}

// ── UnlockTool (especifico - tem Turnstile no formulario) ─
//
// IMPORTANTE (correcao do falso positivo):
//  - A nova senha e salva no payload da tarefa ANTES de clicar em "Alterar".
//    Assim, se a pagina fechar/der erro depois do clique, a proxima tentativa
//    sabe qual senha pode ter sido aplicada e testa ela.
//  - O SUCESSO so e confirmado fazendo LOGIN REAL com a senha nova.
//    Nunca mais "assume" que trocou so porque nao viu mensagem de erro.

const UNLOCK_LOGIN_URL  = 'https://unlocktool.net/post-in/';
const UNLOCK_CHANGE_URL = 'https://unlocktool.net/password-change/';
const UNLOCK_LOGOUT_URL = 'https://unlocktool.net/accounts/logout/';

// Le o texto visivel da pagina sem quebrar se ela estiver navegando/fechando
async function lerTextoSeguro(page) {
  for (let i = 0; i < 5; i++) {
    try {
      if (page.isClosed()) return '';
      await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
      return await page.evaluate(() => (document.body?.innerText || '').toLowerCase());
    } catch {
      await new Promise(r => setTimeout(r, 1500)); // "Execution context was destroyed" -> tenta de novo
    }
  }
  return '';
}

// Espera (sem interagir) o token do Turnstile ser preenchido, se o widget existir no form
async function aguardarTokenTurnstile(page, maxMs = 30000) {
  const temWidget = await page.$('input[name="cf-turnstile-response"], .cf-turnstile').catch(() => null);
  if (!temWidget) return true;
  const fim = Date.now() + maxMs;
  while (Date.now() < fim) {
    const ok = await page.evaluate(() => {
      const i = document.querySelector('input[name="cf-turnstile-response"]');
      return !!(i && i.value && i.value.length > 10);
    }).catch(() => false);
    if (ok) return true;
    await page.waitForTimeout(1000);
  }
  log('AVISO', '[UnlockTool] Token do Turnstile nao foi preenchido a tempo');
  return false;
}

// Coleta mensagens de erro visiveis (Django errorlist, alerts, etc.)
async function errosVisiveisUnlock(page) {
  return await page.evaluate(() => {
    const sels = ['.errorlist', '.alert-danger', '.alert-error', '.invalid-feedback', '.text-danger', '.error', '.errornote', '.messages .error'];
    const msgs = [];
    for (const s of sels) {
      document.querySelectorAll(s).forEach(el => {
        const vis = !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        const t = (el.innerText || '').trim();
        if (vis && t.length > 3) msgs.push(t);
      });
    }
    return [...new Set(msgs)].join(' | ').slice(0, 300);
  }).catch(() => '');
}

// Abre o login (com cookies limpos) e espera o Cloudflare liberar o formulario
async function abrirLoginUnlock(page, context) {
  await context.clearCookies();
  await page.waitForTimeout(1000);
  await page.goto(UNLOCK_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});

  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(4000);
    const temForm = await page.$('input[name="username"], input[type="text"], form input').catch(() => null);
    if (temForm) return true;

    // Movimento de mouse humano
    try {
      await page.mouse.move(200 + Math.random() * 400, 200 + Math.random() * 300);
      await page.waitForTimeout(300);
    } catch {}

    // Tentar clicar no iframe Turnstile do Cloudflare
    let cfClicado = false;
    for (const frame of page.frames()) {
      try {
        const src = frame.url();
        if (src.includes('challenges.cloudflare.com') || src.includes('cloudflare.com/cdn-cgi')) {
          await frame.click('body', { timeout: 3000 }).catch(() => {});
          cfClicado = true;
          log('ROBO', `[UnlockTool] Turnstile iframe clicado! (${i + 1})`);
          await page.waitForTimeout(6000);
          break;
        }
        const cb = await frame.$('input[type="checkbox"], [role="checkbox"]');
        if (cb) { await cb.click(); cfClicado = true; break; }
      } catch {}
    }
    if (!cfClicado) {
      try {
        const cbMain = await page.$('input[type="checkbox"], [role="checkbox"]');
        if (cbMain) { await cbMain.click(); }
      } catch {}
    }

    // A cada 4 tentativas sem sucesso, recarregar
    if (i > 0 && i % 4 === 0) {
      log('ROBO', `[UnlockTool] Recarregando pagina apos ${i + 1} tentativas...`);
      await page.goto(UNLOCK_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(3000);
    }
    log('ROBO', `[UnlockTool] Aguardando Cloudflare... (${i + 1}/12)`);
  }
  return false;
}

// Faz login e diz claramente o resultado:
//  'ok'      -> entrou (saiu da pagina post-in)
//  'wrong'   -> site recusou usuario/senha
//  'blocked' -> formulario nao apareceu (Cloudflare)
//  'unknown' -> ficou na pagina de login sem mensagem clara
async function loginUnlock(page, context, username, senha) {
  const formOk = await abrirLoginUnlock(page, context);
  if (!formOk) return 'blocked';

  const campoUser = await page.$('input[name="username"]') || await page.$('input[type="text"]');
  const campoSenha = await page.$('input[type="password"]');
  if (!campoUser || !campoSenha) return 'unknown';
  await campoUser.fill(username);
  await campoSenha.fill(senha);

  await page.waitForTimeout(1500);
  await aguardarTokenTurnstile(page);

  const btnLogin = await page.$('button[type="submit"]') || await page.$('input[type="submit"]');
  if (btnLogin) await btnLogin.click().catch(() => {});
  else await page.keyboard.press('Enter').catch(() => {});

  // Espera ate 20s sair da pagina de login
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(1000);
    if (page.isClosed()) return 'unknown';
    if (!page.url().includes('post-in')) {
      // Prova real de sessao: a tela de troca de senha so abre se estiver logado
      // (se nao estiver, o site redireciona de volta para /post-in/)
      await page.goto(UNLOCK_CHANGE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(2500);
      if (page.isClosed() || page.url().includes('post-in')) {
        log('AVISO', '[UnlockTool] Saiu do login mas a sessao NAO existe (redirecionou para /post-in/)');
        return 'unknown';
      }
      const qtdSenha = (await page.$$('input[type="password"]').catch(() => [])).length;
      if (qtdSenha < 3) {
        log('AVISO', `[UnlockTool] Sessao nao confirmada: tela de troca com ${qtdSenha} campo(s) de senha`);
        return 'unknown';
      }
      return 'ok';
    }
  }

  const texto = await lerTextoSeguro(page);
  const erros = await errosVisiveisUnlock(page);
  if (erros || ['invalid', 'incorret', 'errad', 'wrong', 'not correct', 'nao corresp'].some(e => texto.includes(e))) {
    return 'wrong';
  }
  return 'unknown';
}

// Salva a senha candidata no payload da tarefa (antes de submeter a troca)
async function salvarSenhaPendente(task, senhaNova) {
  task.payload = { ...(task.payload || {}), new_password: senhaNova };
  const { error } = await supabase.from('automation_tasks')
    .update({ payload: task.payload, updated_at: new Date().toISOString() })
    .eq('id', task.id);
  if (error) log('AVISO', `[UnlockTool] Nao consegui salvar senha pendente na tarefa: ${error.message}`);
}

async function processarUnlockTool(task) {
  let { email: username, old_password: senhaAntiga, new_password: senhaPendente } = task.payload || {};
  if (!username || !senhaAntiga) {
    return { ok: false, motivo: 'Dados incompletos no payload', intervencao: true };
  }

  username = username.trim();
  senhaAntiga = senhaAntiga.trim();
  if (senhaPendente) senhaPendente = senhaPendente.trim();

  log('ROBO', `[UnlockTool] Processando: ${username}`);

  const chromeOk = await abrirChromeSeNecessario();
  if (!chromeOk) return { ok: false, motivo: 'Chrome nao abriu', intervencao: true };

  let page = null;
  let senhaNova = null;
  let submeteu = false;
  try {
    const browser = await chromium.connectOverCDP(CDP_URL);
    log('ROBO', '[UnlockTool] Conectado ao Chrome!');
    const context = browser.contexts()[0];
    page = await context.newPage();
    page.setDefaultTimeout(60000);

    // ── 1) LOGIN com a senha antiga ──────────────────────
    log('ROBO', '[UnlockTool] Login com a senha antiga...');
    let login = await loginUnlock(page, context, username, senhaAntiga);
    if (login === 'blocked') return { ok: false, motivo: 'Formulario UnlockTool nao apareceu (Cloudflare)', intervencao: false };

    if (login !== 'ok') {
      // Talvez uma tentativa anterior JA trocou a senha e "fechou/deu erro" depois do clique
      if (senhaPendente && senhaPendente !== senhaAntiga) {
        log('ROBO', '[UnlockTool] Senha antiga nao entrou. Testando a senha pendente da tentativa anterior...');
        const loginPend = await loginUnlock(page, context, username, senhaPendente);
        if (loginPend === 'ok') {
          log('OK', `[UnlockTool] A troca anterior TINHA funcionado! Senha valida: ${senhaPendente}`);
          await page.goto(UNLOCK_LOGOUT_URL, { timeout: 15000 }).catch(() => {});
          return { ok: true, senhaNova: senhaPendente };
        }
      }
      if (login === 'wrong') return { ok: false, motivo: 'Senha antiga incorreta (login recusado)', intervencao: true };
      return { ok: false, motivo: 'Login nao confirmado na UnlockTool (continuou na tela de login)', intervencao: false };
    }
    log('ROBO', '[UnlockTool] Login OK!');

    // ── 2) TROCA DE SENHA ────────────────────────────────
    await page.goto(UNLOCK_CHANGE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (page.url().includes('post-in')) {
      return { ok: false, motivo: 'Sessao caiu ao abrir a tela de troca de senha', intervencao: false };
    }

    let camposTroca = [];
    for (let c = 0; c < 6; c++) {
      await page.waitForTimeout(2000);
      camposTroca = await page.$$('input[type="password"]');
      if (camposTroca.length >= 3) break;
    }
    if (camposTroca.length < 3) {
      return { ok: false, motivo: `Esperava 3 campos de senha na troca, encontrei ${camposTroca.length}`, intervencao: true };
    }

    // Reaproveita a senha pendente (se houver) para nao gerar varias senhas diferentes
    senhaNova = (senhaPendente && senhaPendente !== senhaAntiga) ? senhaPendente : gerarSenha();
    await salvarSenhaPendente(task, senhaNova);
    log('ROBO', `[UnlockTool] Senha nova candidata (salva na tarefa): ${senhaNova}`);

    async function preencherCampoUnlock(campo, valor) {
      await campo.click({ clickCount: 3 });
      await page.waitForTimeout(150);
      await campo.fill('');
      await page.waitForTimeout(100);
      await campo.fill(valor);
    }
    await preencherCampoUnlock(camposTroca[0], senhaAntiga);
    await preencherCampoUnlock(camposTroca[1], senhaNova);
    await preencherCampoUnlock(camposTroca[2], senhaNova);

    // Confere se os valores ficaram certos nos campos (autofill do Chrome pode sobrescrever)
    const valores = await Promise.all(camposTroca.slice(0, 3).map(c => c.inputValue().catch(() => '')));
    if (valores[0] !== senhaAntiga || valores[1] !== senhaNova || valores[2] !== senhaNova) {
      return { ok: false, motivo: 'Campos de troca nao ficaram com os valores corretos (autofill?)', intervencao: false };
    }

    await aguardarTokenTurnstile(page);

    // Clica no botao DO FORMULARIO de troca (nao em qualquer submit da pagina)
    const btnSalvar = await camposTroca[2].evaluateHandle(el => {
      const form = el.closest('form');
      if (!form) return null;
      return form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
    }).then(h => h.asElement()).catch(() => null);

    const urlAntes = page.url();
    submeteu = true;
    if (btnSalvar) await btnSalvar.click().catch(() => {});
    else await camposTroca[2].press('Enter').catch(() => {});
    log('ROBO', '[UnlockTool] Botao de alterar clicado, aguardando resposta do site...');

    await page.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(4000);

    // Se o site mostrou erro explicito, ja sabemos que NAO trocou
    if (!page.isClosed()) {
      const erros = await errosVisiveisUnlock(page);
      const texto = await lerTextoSeguro(page);
      const errosTexto = ['incorrect', 'wrong password', 'senha incorreta', 'invalid', 'do not match', "didn't match",
        'nao coincidem', 'too common', 'too short', 'too similar', 'entirely numeric', 'captcha'];
      if (erros || (page.url() === urlAntes && errosTexto.some(e => texto.includes(e)))) {
        log('ERRO', `[UnlockTool] Site recusou a troca: ${erros || 'mensagem de erro na pagina'}`);
        return { ok: false, motivo: `UnlockTool recusou a troca: ${erros || 'erro na pagina'}`, intervencao: false };
      }
    }

    // ── 3) VERIFICACAO REAL: login com a senha nova ──────
    log('ROBO', '[UnlockTool] Verificando a troca: fazendo login com a senha NOVA...');
    if (page.isClosed()) page = await context.newPage();
    const loginNova = await loginUnlock(page, context, username, senhaNova);
    if (loginNova === 'ok') {
      await page.goto(UNLOCK_LOGOUT_URL, { timeout: 15000 }).catch(() => {});
      log('ROBO', `[UnlockTool] SUCESSO CONFIRMADO! ${username} → ${senhaNova}`);
      return { ok: true, senhaNova };
    }

    // Senha nova nao entrou: confere se a antiga ainda vale (= nao trocou)
    log('AVISO', `[UnlockTool] Senha nova NAO entrou (${loginNova}). Testando se a antiga ainda vale...`);
    const loginAntiga = await loginUnlock(page, context, username, senhaAntiga);
    if (loginAntiga === 'ok') {
      await page.goto(UNLOCK_LOGOUT_URL, { timeout: 15000 }).catch(() => {});
      return { ok: false, motivo: 'Site nao aplicou a troca (senha antiga continua valendo)', intervencao: false };
    }
    if (loginNova === 'blocked' || loginAntiga === 'blocked') {
      return { ok: false, motivo: `Nao foi possivel verificar (Cloudflare). Senha pode ser: ${senhaNova}`, intervencao: false };
    }
    return { ok: false, motivo: `Estado incerto: nem a antiga nem a nova (${senhaNova}) entraram. Verificar manualmente.`, intervencao: true };

  } catch (err) {
    log('ERRO', `[UnlockTool] ${err.message}`);
    // Se ja tinha clicado em alterar, a senha nova esta salva na tarefa e sera testada na proxima tentativa
    const extra = submeteu && senhaNova ? ` (troca pode ter sido aplicada; senha pendente salva: ${senhaNova})` : '';
    return { ok: false, motivo: err.message + extra, intervencao: false };
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

// ── Dispatcher: roteia tarefa para funcao correta ─────────

async function processarTarefa(task) {
  const toolKey = detectarFerramenta(task.service_title);
  if (!toolKey) {
    return { ok: false, motivo: `Ferramenta desconhecida: "${task.service_title}"`, intervencao: true };
  }

  let resultado;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    if (toolKey === 'unlock') resultado = await processarUnlockTool(task);
    else resultado = await processarFerramenta(task, FERRAMENTAS[toolKey]);
    
    // Se deu certo ou se for um erro que exija intervencao manual (ex: senha antiga errada), para de tentar
    if (resultado.ok || resultado.intervencao) {
      break;
    }
    
    if (tentativa === 1) {
      log('ROBO', `[${FERRAMENTAS[toolKey]?.nome || 'UnlockTool'}] Falha transiente (ex: Cloudflare). Fechando e tentando de novo...`);
      await new Promise(r => setTimeout(r, 5000));
    }
  }
  
  return resultado;
}

// ── Sincroniza: cria tarefas para novas contas pending_reset ─

async function sincronizarTarefas() {
  try {
    // Buscar contas pending_reset
    const { data: pendentes } = await supabase
      .from('service_accounts')
      .select('id, service_id, credentials, status')
      .eq('status', 'pending_reset');

    if (!pendentes?.length) return;

    // Buscar tarefas ja existentes (pending ou running) do tipo password_reset
    const { data: tarefasExist } = await supabase
      .from('automation_tasks')
      .select('account_id')
      .eq('type', 'password_reset')
      .in('status', ['pending', 'running']);

    const contasComTarefa = new Set((tarefasExist || []).map(t => t.account_id));

    // Buscar mapa de service_id -> title
    const { data: servicos } = await supabase.from('services').select('id, title');
    const mapaServico = {};
    (servicos || []).forEach(s => { mapaServico[s.id] = s.title; });

    let criadas = 0;
    for (const conta of pendentes) {
      if (contasComTarefa.has(conta.id)) continue;
      const email = conta.credentials?.email;
      const senha = conta.credentials?.password;
      const titulo = mapaServico[conta.service_id];
      if (!email || !senha || !titulo) continue;

      // Pular ferramentas nao suportadas (ex: DFT removido)
      if (!detectarFerramenta(titulo)) {
        log('INFO', `[${titulo}] Ferramenta nao suportada pelo robo - pulando`);
        continue;
      }

      // ⚠️ SEGURANÇA MÁXIMA: Verificar se a conta possui um aluguel ativo com cliente
      const agoraSinc = new Date().toISOString();
      const { data: alugueisAtivos } = await supabase
        .from('rentals')
        .select('id, expires_at')
        .eq('credentials->>email', email)
        .eq('is_active', true)
        .gt('expires_at', agoraSinc)
        .limit(1);

      if (alugueisAtivos && alugueisAtivos.length > 0) {
        log('AVISO', `⛔ CONTA ALUGADA! ${email} está em uso por cliente até ${alugueisAtivos[0].expires_at}. Restaurando status para 'rented' e pulando.`);
        await supabase.from('service_accounts').update({ status: 'rented' }).eq('id', conta.id);
        continue;
      }

      await supabase.from('automation_tasks').insert({
        type: 'password_reset',
        account_id: conta.id,
        service_title: titulo,
        status: 'pending',
        attempts: 0,
        payload: { email, old_password: senha, target_site: titulo }
      });
      criadas++;
      log('INFO', `Nova tarefa criada automaticamente: ${titulo} | ${email}`);
    }

    if (criadas > 0) log('INFO', `${criadas} tarefa(s) nova(s) criada(s) automaticamente.`);
  } catch (e) {
    log('ERRO', `Erro ao sincronizar tarefas: ${e.message}`);
  }
}

// ── Loop principal ────────────────────────────────────────

async function ciclo() {
  await sincronizarTarefas(); // Cria tarefas para novas contas pending_reset
  log('INFO', 'Verificando tarefas...');
  let processados = 0;

  while (true) {
    const task = await buscarTarefa();

    if (!task) {
      if (processados === 0) log('INFO', 'Nenhuma tarefa pendente.');
      else log('INFO', `${processados} tarefa(s) processada(s) neste ciclo.`);
      break;
    }

    const toolKey = detectarFerramenta(task.service_title);
    log('INFO', `Tarefa [${processados + 1}]: ${task.service_title} | ${task.payload?.email || '?'} | ${FERRAMENTAS[toolKey]?.nome || '?'}`);

    // Verificar e buscar conta
    const { data: conta } = await supabase
      .from('service_accounts').select('*').eq('id', task.account_id).single();

    if (!conta) {
      log('AVISO', `Conta ${task.account_id} nao encontrada - pulando`);
      await supabase.from('automation_tasks')
        .update({ status: 'failed', error_message: 'Conta nao encontrada', updated_at: new Date().toISOString() })
        .eq('id', task.id);
      continue;
    }

    if (conta.status === 'rented') {
      log('AVISO', 'Conta alugada - pulando');
      await supabase.from('automation_tasks')
        .update({ status: 'skipped', error_message: 'Conta alugada', updated_at: new Date().toISOString() })
        .eq('id', task.id);
      continue;
    }

    // ⚠️ SEGURANÇA MÁXIMA: Verificar se a conta possui um aluguel ativo com cliente
    const agoraCiclo = new Date().toISOString();
    const emailConta = task.payload?.email || conta.credentials?.email;
    const { data: alugueisAtivosCiclo } = await supabase
      .from('rentals')
      .select('id, expires_at')
      .eq('credentials->>email', emailConta)
      .eq('is_active', true)
      .gt('expires_at', agoraCiclo)
      .limit(1);

    if (alugueisAtivosCiclo && alugueisAtivosCiclo.length > 0) {
      log('AVISO', `⛔ CONTA COM ALUGUEL ATIVO ATÉ ${alugueisAtivosCiclo[0].expires_at}! Pulando reset para não derrubar cliente!`);
      await supabase.from('service_accounts').update({ status: 'rented' }).eq('id', task.account_id);
      await supabase.from('automation_tasks').update({ 
        status: 'skipped', 
        error_message: `Aluguel ativo até ${alugueisAtivosCiclo[0].expires_at}`,
        updated_at: new Date().toISOString()
      }).eq('id', task.id);
      continue;
    }

    if (conta.status !== 'pending_reset') {
      log('AVISO', `Status "${conta.status}" - nao precisa reset`);
      await supabase.from('automation_tasks')
        .update({ status: 'skipped', updated_at: new Date().toISOString() })
        .eq('id', task.id);
      continue;
    }

    // Completar payload com credenciais da conta se necessario
    if (!task.payload) task.payload = {};
    if (!task.payload.email && conta.credentials?.email) {
      task.payload.email = conta.credentials.email;
      log('INFO', `Email buscado da conta: ${task.payload.email}`);
    }
    if (!task.payload.old_password && conta.credentials?.password) {
      task.payload.old_password = conta.credentials.password;
      log('INFO', 'Senha antiga buscada da conta');
    }

    if (!task.payload.email || !task.payload.old_password) {
      log('ERRO', 'Sem credenciais na tarefa nem na conta - pulando');
      await marcarFalha(task, 'Credenciais nao encontradas', true);
      continue;
    }

    await marcarRodando(task.id);
    const resultado = await processarTarefa(task);

    if (resultado.ok) {
      await marcarSucesso(task.id);
      await atualizarConta(task.account_id, resultado.senhaNova, task.payload.email);
      log('OK', `✅ CONCLUIDO [${processados + 1}]: ${task.payload.email} → ${resultado.senhaNova}`);
    } else {
      await marcarFalha(task, resultado.motivo, resultado.intervencao);
      log('ERRO', `Falhou: ${resultado.motivo}`);
    }

    processados++;
    await new Promise(r => setTimeout(r, 5000));
  }
}

async function main() {
  log('INFO', '================================================');
  log('INFO', '  CENTRAL GSM - Worker Local (Multi-Tool)      ');
  log('INFO', '  UnlockTool | TSM | AMT | TFM                ');
  log('INFO', '  VERSAO: unlock-verificacao-v2 (16/12)       ');
  log('INFO', '================================================');
  log('INFO', `Verificando a cada ${INTERVALO_MS / 60000} minutos`);
  log('INFO', 'Chrome abre automaticamente quando necessario.');

  await ciclo().catch(e => log('ERRO', e.message));
  setInterval(() => ciclo().catch(e => log('ERRO', e.message)), INTERVALO_MS);
}

main().catch(err => { log('ERRO', `Fatal: ${err.message}`); process.exit(1); });
