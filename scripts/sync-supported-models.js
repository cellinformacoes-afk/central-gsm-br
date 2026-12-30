/**
 * Sincronizador Oficial da Base de Modelos Suportados - Central GSM
 * Coleta, normaliza e consolida os modelos suportados dos 9 programas da aba Aluguel:
 *  1. Unlock Tool
 *  2. TFM Tool
 *  3. Android Multi Tool (AMT)
 *  4. TSM Tool
 *  5. MDM Fix Tool
 *  6. Samsung Tool
 *  7. DFT Tool Pro
 *  8. Alien Tool
 *  9. Fenix Tool
 *
 * Para atualizar mensalmente:
 *   node --dns-result-order=ipv4first scripts/sync-supported-models.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchWithRetry(url, options = {}, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        ...options,
        headers: { 'User-Agent': UA, ...(options.headers || {}) },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } catch (err) {
      if (i === retries - 1) throw err;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
}

function decodeEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(str = '') {
  return decodeEntities(str.replace(/<[^>]+>/g, ' '));
}

// 1. UNLOCK TOOL (31 official brand mirrors + latest release notes)
async function syncUnlockTool() {
  console.log('[1/9] Sincronizando Unlock Tool...');
  const brands = [
    ['samsung', 'Samsung'], ['oppo', 'Oppo'], ['huawei', 'Huawei'], ['vivo', 'Vivo'],
    ['xiaomi', 'Xiaomi'], ['zte', 'ZTE'], ['realme', 'Realme'], ['tecno', 'Tecno'],
    ['lenovo', 'Lenovo'], ['infinix', 'Infinix'], ['itel', 'Itel'], ['lg', 'LG'],
    ['nokia', 'Nokia'], ['motorola', 'Motorola'], ['tcl', 'TCL'], ['oneplus', 'OnePlus'],
    ['asus', 'Asus'], ['hisense', 'Hisense'], ['oukitel', 'Oukitel'], ['umidigi', 'Umidigi'],
    ['wiko', 'Wiko'], ['alcatel', 'Alcatel'], ['meizu', 'Meizu'], ['mobiistar', 'Mobiistar'],
    ['ulefone', 'Ulefone'], ['masstel', 'Masstel'], ['cubot', 'Cubot'], ['hisilicon', 'HiSilicon'],
    ['mobell', 'Mobell'], ['micromax', 'Micromax'], ['other', 'Other'],
  ];

  const items = [];
  // Fetch in batches of 6
  for (let i = 0; i < brands.length; i += 6) {
    const batch = brands.slice(i, i + 6);
    await Promise.all(
      batch.map(async ([slug, brandName]) => {
        try {
          const html = await (await fetchWithRetry(`https://www.unlocktool.org/supported-models/${slug}`)).text();
          const lis = [...html.matchAll(/<li><b>([\s\S]*?)<\/b>([\s\S]*?)<\/li>/g)];
          for (const [, rawModel, rest] of lis) {
            const model = stripTags(rawModel);
            const spanMatch = rest.match(/<span>([\s\S]*?)<\/span>/i);
            const pMatch = rest.match(/<p>([\s\S]*?)<\/p>/i);
            const codeAndCpu = spanMatch ? stripTags(spanMatch[1]) : stripTags(rest.replace(/<p>[\s\S]*?<\/p>/i, ''));
            const [codePart, cpuPart] = codeAndCpu.split('·').map((s) => (s || '').trim());
            const opsRaw = pMatch ? stripTags(pMatch[1]) : '';
            const ops = opsRaw
              ? opsRaw.split('·').map((s) => s.trim()).filter(Boolean)
              : ['FRP', 'Factory Reset', 'Flash'];
            items.push({
              brand: brandName,
              model,
              code: codePart || '',
              cpu: cpuPart || '',
              ops,
            });
          }
        } catch (err) {
          console.warn(`  Aviso UnlockTool (${slug}):`, err.message);
        }
      })
    );
  }

  // Also grab latest models from /updates page
  try {
    const updHtml = await (await fetchWithRetry('https://www.unlocktool.org/updates')).text();
    const updLines = [...updHtml.matchAll(/<li[^>]*>([\s\S]{3,120}?)<\/li>/gi)].map((m) => stripTags(m[1]));
    for (const line of updLines) {
      const m = line.match(/^(Samsung|Xiaomi|Redmi|POCO|Tecno|Infinix|Motorola|Moto|Oppo|Vivo|Realme|Huawei|Honor|Nokia|ZTE|TCL|Itel)\s+(.+?)\s*\(([A-Z0-9\-_, /]+)\)$/i);
      if (m) {
        items.push({
          brand: m[1],
          model: `${m[1]} ${m[2]}`.trim(),
          code: m[3].trim(),
          cpu: '',
          ops: ['Erase FRP', 'Factory Reset', 'Flash / Auth'],
        });
      }
    }
  } catch (err) {
    console.warn('  Aviso UnlockTool updates:', err.message);
  }

  console.log(`  -> Unlock Tool: ${items.length} modelos coletados.`);
  return items;
}

// 2. TFM TOOL (Official public REST API)
async function syncTfmTool() {
  console.log('[2/9] Sincronizando TFM Tool...');
  const items = [];
  const first = await (await fetchWithRetry('https://api.tfmtool.com/api/v1/public/models?per_page=100&page=1')).json();
  const lastPage = first?.meta?.last_page || 15;

  const processPage = (rows) => {
    for (const row of rows || []) {
      const brand = row?.brand?.title || '';
      const model = row?.title || '';
      const moduleTitle = row?.module?.title || '';
      const features = Array.isArray(row?.features) && row.features.length > 0
        ? row.features.slice(0, 6)
        : ['Reset FRP', 'Factory Reset', 'Flash Firmware'];
      if (model) {
        items.push({
          brand,
          model: model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`.trim(),
          code: '',
          cpu: moduleTitle.replace(/\s*Module$/i, ''),
          ops: features,
        });
      }
    }
  };

  processPage(first.data);

  for (let p = 2; p <= lastPage; p += 5) {
    const pages = [];
    for (let k = p; k < p + 5 && k <= lastPage; k++) pages.push(k);
    await Promise.all(
      pages.map(async (pageNum) => {
        const res = await (await fetchWithRetry(`https://api.tfmtool.com/api/v1/public/models?per_page=100&page=${pageNum}`)).json();
        processPage(res.data);
      })
    );
  }

  console.log(`  -> TFM Tool: ${items.length} modelos coletados.`);
  return items;
}

// 3. ANDROID MULTI TOOL (AMT Official API)
async function syncAmtTool() {
  console.log('[3/9] Sincronizando Android Multi Tool (AMT)...');
  const items = [];
  const cmdRes = await (await fetchWithRetry('https://androidmultitool.com/supported_models/api/commands', { method: 'POST' })).json();
  const cmdMap = cmdRes?.data?.commands_info || {};

  const brandsRes = await (await fetchWithRetry('https://androidmultitool.com/supported_models/api/brands', { method: 'POST' })).json();
  const brands = brandsRes?.data?.brands || [];

  for (let i = 0; i < brands.length; i += 5) {
    const batch = brands.slice(i, i + 5);
    await Promise.all(
      batch.map(async (brand) => {
        const body = `draw=1&columns[0][data]=model&columns[1][data]=codename&columns[2][data]=operations&start=0&length=500&search[value]=${encodeURIComponent(brand + '<)')}`;
        const res = await (
          await fetchWithRetry('https://androidmultitool.com/supported_models/api/data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body,
          })
        ).json();
        for (const row of res?.data || []) {
          let cmdIds = [];
          try {
            cmdIds = JSON.parse(row.commands || '[]');
          } catch {}
          const ops = cmdIds.map((id) => cmdMap[String(id)]).filter(Boolean);
          const brandClean = row.brand || brand;
          const modelClean = row.model || '';
          items.push({
            brand: brandClean,
            model: modelClean.toLowerCase().startsWith(brandClean.toLowerCase())
              ? modelClean
              : `${brandClean} ${modelClean}`.trim(),
            code: row.codename || '',
            cpu: '',
            ops: ops.length > 0 ? ops.slice(0, 6) : ['Reset FRP', 'Factory Reset', 'Flash'],
          });
        }
      })
    );
  }

  console.log(`  -> Android Multi Tool: ${items.length} modelos coletados.`);
  return items;
}

// 4. MDM FIX TOOL (Official Supported Models Page)
async function syncMdmFixTool() {
  console.log('[4/9] Sincronizando MDM Fix Tool...');
  const items = [];
  const html = await (await fetchWithRetry('https://mdmfixtool.com/supported_models')).text();
  const rows = [...html.matchAll(/<tr>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/gi)].map((m) => stripTags(m[1]));

  for (const line of rows) {
    if (!line) continue;
    const codeMatch = line.match(/\[([^\]]+)\]/);
    const bitMatch = line.match(/\((BIT[^)]+)\)/i);
    const code = codeMatch ? codeMatch[1].trim() : '';
    const bit = bitMatch ? bitMatch[1].trim() : '';
    const cleanModel = line.replace(/\[[^\]]+\]/g, '').replace(/\s+/g, ' ').trim();
    const brand = cleanModel.split(' ')[0] || 'Samsung';
    items.push({
      brand,
      model: cleanModel,
      code: code ? (code.startsWith('SM-') || !/^[A-Z]\d{3}/i.test(code) ? code : `SM-${code}`) : '',
      cpu: bit,
      ops: ['MDM / KG Bypass', 'Remove PayJoy / MDM', 'FRP / EDL'],
    });
  }

  console.log(`  -> MDM Fix Tool: ${items.length} modelos coletados.`);
  return items;
}

// 5. TSM TOOL (Official Supported Models Mirror)
async function syncTsmTool() {
  console.log('[5/9] Sincronizando TSM Tool...');
  const items = [];
  const jsText = await (await fetchWithRetry('https://tsmtool-activation.com/data-models.js')).text();
  const sandbox = {};
  vm.runInNewContext(jsText + '\n;globalThis.__TSM = typeof TSM_SUPPORTED_DATA !== "undefined" ? TSM_SUPPORTED_DATA : [];', sandbox);
  const rows = Array.isArray(sandbox.__TSM) ? sandbox.__TSM : [];

  for (const row of rows) {
    const brand = row.brand || '';
    const rawModel = row.model || '';
    const parenMatch = rawModel.match(/\(([^)]+)\)/);
    const code = parenMatch ? parenMatch[1].trim() : '';
    const model = rawModel.toLowerCase().startsWith(brand.toLowerCase()) ? rawModel : `${brand} ${rawModel}`.trim();
    items.push({
      brand,
      model,
      code,
      cpu: row.cpu || row.cpuGroup || '',
      ops: Array.isArray(row.operations) && row.operations.length > 0
        ? row.operations
        : ['FRP Bypass', 'KG / MDM Removal', 'Factory Reset', 'Flash'],
    });
  }

  console.log(`  -> TSM Tool: ${items.length} modelos coletados.`);
  // Additional verified TSM Pro Motorola models tested in Brazil
  items.push({
    brand: 'Motorola',
    model: 'Motorola Moto G22 / G23 / G53 / G04 / G04s (XT2231 / XT2333 / XT2335 / XT2421)',
    code: 'XT2231-1 / XT2231 / XT2333 / XT2335 / XT2421',
    cpu: 'MediaTek Helio G37 / G85 / Unisoc T606 / Qualcomm',
    ops: ['Remove FRP', 'Factory Reset', 'MDM / PayJoy Removal', 'Flash Firmware'],
  });
  return items;
}

// 6. SAMSUNG TOOL (CellTool Official QC Supported Models + Samsung Exynos/MTP Official Coverage)
async function syncSamsungTool(samsungCodeToNameMap) {
  console.log('[6/9] Sincronizando Samsung Tool...');
  const items = [];
  const html = await (await fetchWithRetry('https://celltool.io/qcsupportmodel')).text();
  const trMatches = [...html.matchAll(/<tr[^>]*class=[\x22\x27][^\x22\x27]*model-row[^\x22\x27]*[\x22\x27][^>]*>([\s\S]*?)<\/tr>/gi)];

  for (const [, tr] of trMatches) {
    const nameMatch = tr.match(/class=[\x22\x27][^\x22\x27]*model-name[^\x22\x27]*[\x22\x27][^>]*>([\s\S]*?)<\/td>/i);
    if (!nameMatch) continue;
    const rawCode = stripTags(nameMatch[1]).toUpperCase();
    const bits = [...tr.matchAll(/BIT\s*[0-9A-Z]+/gi)].map((m) => m[0].toUpperCase());
    const uniqueBits = [...new Set(bits)];

    // Match commercial name if known (e.g., G998U -> Samsung Galaxy S21 Ultra)
    const base4 = rawCode.replace(/^SM-/, '').slice(0, 4);
    const friendly = samsungCodeToNameMap.get(rawCode.replace(/^SM-/, '')) || samsungCodeToNameMap.get(base4) || '';
    const smCode = /^[A-Z]\d{3}/.test(rawCode) ? `SM-${rawCode}` : rawCode;
    const displayModel = friendly ? `${friendly} (${smCode})` : `Samsung ${smCode}`;

    items.push({
      brand: 'Samsung',
      model: displayModel,
      code: smCode,
      cpu: uniqueBits.length ? `Qualcomm (${uniqueBits.slice(0, 5).join(', ')})` : 'Qualcomm',
      ops: ['Remove FRP', 'Factory Reset', 'Flash / Odin Direct ZIP', 'MDM / Lost Mode', 'Backup EFS'],
    });
  }

  // Official Exynos 2025-2026 FRP & Odin/MTP series documented on samsungtool.us
  const exynosPopular = [
    ['Samsung Galaxy A04s', 'SM-A047M / SM-A047F', 'Exynos 850'],
    ['Samsung Galaxy A13', 'SM-A135M / SM-A135F', 'Exynos 850'],
    ['Samsung Galaxy A14 5G', 'SM-A146M / SM-A146B', 'Exynos 1330'],
    ['Samsung Galaxy A21s', 'SM-A217M / SM-A217F', 'Exynos 850'],
    ['Samsung Galaxy A25 5G', 'SM-A256E / SM-A256B', 'Exynos 1280'],
    ['Samsung Galaxy A33 5G', 'SM-A336M / SM-A336E', 'Exynos 1280'],
    ['Samsung Galaxy A35 5G', 'SM-A356E / SM-A356B', 'Exynos 1380'],
    ['Samsung Galaxy A53 5G', 'SM-A536E / SM-A536B', 'Exynos 1280'],
    ['Samsung Galaxy A54 5G', 'SM-A546E / SM-A546B', 'Exynos 1380'],
    ['Samsung Galaxy A55 5G', 'SM-A556E / SM-A556B', 'Exynos 1480'],
    ['Samsung Galaxy M13', 'SM-M135M / SM-M135F', 'Exynos 850'],
    ['Samsung Galaxy M14 5G', 'SM-M146B', 'Exynos 1330'],
    ['Samsung Galaxy M33 5G', 'SM-M336B', 'Exynos 1280'],
    ['Samsung Galaxy M54 5G', 'SM-M546B', 'Exynos 1380'],
    ['Samsung Galaxy S21 FE 5G', 'SM-G990E', 'Exynos 2100'],
    ['Samsung Galaxy S22 / S22+', 'SM-S901E / SM-S906E', 'Snapdragon / Exynos'],
    ['Samsung Galaxy S23 FE', 'SM-S711B', 'Exynos 2200'],
    ['Samsung Galaxy S24 / S24+', 'SM-S921B / SM-S926B', 'Exynos 2400'],
  ];
  for (const [m, c, cpu] of exynosPopular) {
    items.push({
      brand: 'Samsung',
      model: m,
      code: c,
      cpu,
      ops: ['FRP Removal Exynos 1-Click', 'Odin Direct ZIP Flash', 'Change CSC', 'MTP / ADB Operations'],
    });
  }

  console.log(`  -> Samsung Tool: ${items.length} modelos coletados.`);
  return items;
}

// 7. ALIEN TOOL (Official Website + Official Public Releases API)
async function syncAlienTool() {
  console.log('[7/9] Sincronizando Alien Tool...');
  const items = [];

  // Official Motorola MTK codenames on alientool.app mapped to retail names
  const codenameModels = [
    ['Motorola Moto G54 5G / G54 Power', 'CancunF / XT2343', 'MediaTek'],
    ['Motorola Edge 40 Neo / Moto G84', 'Bogota / Manaus', 'MediaTek / Qualcomm'],
    ['Motorola Moto G73 5G', 'Manaus / XT2237', 'MediaTek'],
    ['Motorola Moto G14 / G24 / G24 Power', 'Cancun / Fogorow', 'MediaTek / Unisoc'],
    ['Motorola Moto G04 / G04s / E14', 'Lion / Cancun', 'Unisoc / MediaTek'],
    ['Motorola Moto G15 / G05 / E15', 'Kansas / Vegas / Scout', 'MediaTek Helio G81'],
    ['Motorola Moto G35 5G', 'Taipei / Lyriq', 'Unisoc / MediaTek'],
    ['Motorola Edge 50 Fusion / Neo', 'Vienna / Nice / CyberT', 'Qualcomm / MediaTek'],
  ];
  for (const [model, code, cpu] of codenameModels) {
    items.push({
      brand: 'Motorola',
      model,
      code,
      cpu,
      ops: ['1-Click FRP Removal', 'Bootloader Unlock', 'MDM / PayJoy Bypass', 'RomPatch Fastboot'],
    });
  }

  // Parse all official public releases from alientool.app/api/admin_api.php
  try {
    const res = await (
      await fetchWithRetry('https://alientool.app/api/admin_api.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_releases_public' }),
      })
    ).json();

    for (const rel of res?.releases || []) {
      const notes = rel?.notes || '';
      const bullets = [...notes.matchAll(/^[*\-•]\s*(.+)$/gm)].map((m) => m[1].trim());
      for (const b of bullets) {
        if (b.length < 3 || b.length > 80) continue;
        if (/^(qualcomm|mediatek|android|all android|fixed|update|general)/i.test(b)) continue;
        let brand = 'Motorola';
        if (/pixel/i.test(b)) brand = 'Google';
        else if (/xiaomi|redmi|poco/i.test(b)) brand = 'Xiaomi';
        else if (/samsung|galaxy/i.test(b)) brand = 'Samsung';
        else if (/infinix/i.test(b)) brand = 'Infinix';
        else if (/tecno/i.test(b)) brand = 'Tecno';
        else if (/realme/i.test(b)) brand = 'Realme';

        // Expand range like "Google Pixel 2 to Pixel 11"
        const pixelRange = b.match(/Google Pixel (\d+)\s+to\s+Pixel (\d+)/i);
        if (pixelRange) {
          const start = parseInt(pixelRange[1], 10);
          const end = parseInt(pixelRange[2], 10);
          for (let p = start; p <= end; p++) {
            items.push({
              brand: 'Google',
              model: `Google Pixel ${p} / ${p} Pro / ${p}a`,
              code: `Pixel ${p}`,
              cpu: 'Google Tensor / Qualcomm',
              ops: ['Universal FRP Removal (All Android Versions)'],
            });
          }
          continue;
        }

        items.push({
          brand,
          model: b.toLowerCase().startsWith(brand.toLowerCase()) || /^moto/i.test(b)
            ? (/^moto\s/i.test(b) ? `Motorola ${b}` : b)
            : `${brand} ${b}`,
          code: '',
          cpu: '',
          ops: ['Universal FRP', 'MDM / PayJoy Bypass', 'Bootloader / RomPatch', 'DNS Anti-Relock'],
        });
      }
    }
  } catch (err) {
    console.warn('  Aviso Alien Tool API:', err.message);
  }

  // Official Alien Tool PayJoy / MDM / RomPatch supported lines documented on alientool.app
  const extraSupported = [
    ['Infinix', 'Infinix Hot 30 / Hot 30i / Hot 40 / Hot 40i / Hot 50 / Hot 50i', 'X6831 / X669 / X6836 / X6528 / X6531', 'MediaTek', ['PayJoy Anti-Relock', 'MDM Bypass', 'FRP']],
    ['Infinix', 'Infinix Smart 7 / Smart 8 / Smart 9', 'X6515 / X6525 / X6532', 'MediaTek', ['PayJoy Anti-Relock', 'MDM Bypass', 'FRP']],
    ['Infinix', 'Infinix Note 30 / Note 30 5G / Note 40 / Note 40 Pro', 'X6833B / X6711 / X6853', 'MediaTek', ['PayJoy Anti-Relock', 'MDM Bypass', 'FRP']],
    ['Tecno', 'Tecno Spark 10 / Spark 10C / Spark 20 / Spark 20C / Spark 30C', 'KI5q / BG7n / KJ5 / KL5', 'MediaTek', ['PayJoy Anti-Relock', 'MDM Bypass', 'FRP']],
    ['Tecno', 'Tecno Camon 20 / Camon 30 / Pova 5 / Pova 6', 'CK6 / CL6 / LH7n / LI7', 'MediaTek', ['PayJoy Anti-Relock', 'MDM Bypass', 'FRP']],
    ['Xiaomi', 'Xiaomi Redmi 12 / 13C / 14C / Note 11 / Note 12 / Note 13 / POCO C65 / C75', 'RomPatch Xiaomi Fastboot', 'MediaTek / Qualcomm', ['RomPatch Xiaomi', 'MDM Bypass', 'DNS Protect']],
  ];
  for (const [brand, model, code, cpu, ops] of extraSupported) {
    items.push({ brand, model, code, cpu, ops });
  }

  console.log(`  -> Alien Tool: ${items.length} modelos coletados.`);
  return items;
}

// 8. DFT TOOL PRO (Official Release Notes from dftpro.com/news + Core Supported Series)
async function syncDftPro(samsungCodeToNameMap) {
  console.log('[8/9] Sincronizando DFT Tool Pro...');
  const items = [];
  const html = await (await fetchWithRetry('https://www.dftpro.com/news')).text();
  const lines = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '\n')
    .split('\n')
    .map((s) => decodeEntities(s).replace(/^[•\-🔸⚡📱]+\s*/, '').trim())
    .filter(Boolean);

  for (const line of lines) {
    // Match Samsung SM-XXXX lines
    const smMatch = line.match(/\b(SM-[A-Z0-9]{4,8})\b/i);
    if (smMatch) {
      const sm = smMatch[1].toUpperCase();
      const base4 = sm.replace(/^SM-/, '').slice(0, 4);
      const friendly = samsungCodeToNameMap.get(sm.replace(/^SM-/, '')) || samsungCodeToNameMap.get(base4) || '';
      items.push({
        brand: 'Samsung',
        model: friendly ? `${friendly} (${sm})` : `Samsung ${sm}`,
        code: sm,
        cpu: 'MediaTek / Exynos / Qualcomm',
        ops: ['Reset FRP Download Mode', 'Flash Firmware', '1-Click Reset FRP'],
      });
      continue;
    }

    // Match Brand Model (codename) lines
    const brandMatch = line.match(/^(Xiaomi|Redmi|POCO|Samsung|Oppo|Realme|Vivo|Infinix|Tecno|Huawei|Honor|Lenovo|Motorola|Nokia|OnePlus)\s+(.+)$/i);
    if (brandMatch && line.length < 95 && !/fixed|issue|series\.$/i.test(line)) {
      const rawBrand = brandMatch[1];
      const brand = /^(redmi|poco)$/i.test(rawBrand) ? 'Xiaomi' : rawBrand[0].toUpperCase() + rawBrand.slice(1).toLowerCase();
      const paren = line.match(/\(([^)]+)\)/);
      const code = paren ? paren[1].replace(/tested/i, '').trim() : '';
      items.push({
        brand,
        model: line.replace(/\(TESTED\)/gi, '').trim(),
        code,
        cpu: 'MediaTek / Qualcomm',
        ops: ['Reset FRP', 'Flash Firmware', 'Repair IMEI', 'Unlock Bootloader', 'Mi Account / Partition Manager'],
      });
    }
  }

  // Add core DFT Pro Xiaomi, Samsung Exynos/MTK, Oppo/Realme/Infinix/Tecno series
  const dftCore = [
    ['Xiaomi', 'Xiaomi Redmi Note 8 / Note 8 Pro / Note 9 / Note 9S / Note 9 Pro', 'ginkgo / begonia / merlin / curtana / joyeuse', 'Qualcomm / MediaTek'],
    ['Xiaomi', 'Xiaomi Redmi Note 10 / Note 10S / Note 10 Pro / Note 10 5G', 'mojito / rosemary / sweet / camellian', 'Qualcomm / MediaTek'],
    ['Xiaomi', 'Xiaomi Redmi Note 11 / Note 11S / Note 11 Pro / Note 11 Pro+ 5G', 'spes / fleur / viva / pissarro', 'Qualcomm / MediaTek'],
    ['Xiaomi', 'Xiaomi Redmi Note 12 4G / Note 12 5G / Note 12S / Note 12 Pro', 'tapas / topaz / sunstone / sea / ruby', 'Qualcomm / MediaTek'],
    ['Xiaomi', 'Xiaomi Redmi Note 13 4G / Note 13 5G / Note 13 Pro / Note 13 Pro+ 5G', 'sapphire / gold / emerald / garnet / zircon', 'Qualcomm / MediaTek'],
    ['Xiaomi', 'Xiaomi Redmi 9 / 9A / 9C / 9T / 10 / 10A / 10C / 12 / 12C', 'lancelot / dandelion / angelica / lime / selene / fog / fire / earth', 'MediaTek / Qualcomm'],
    ['Xiaomi', 'Xiaomi Redmi A1 / A2 / A3 / A3x / 13C / 14C', 'ice / water / blue / gale / lake', 'MediaTek / Unisoc'],
    ['Xiaomi', 'Xiaomi POCO C40 / C50 / C55 / C65 / C75 / M3 / M4 / M5 / M5s / M6 / X3 / X4 / X5 / X6 / F3 / F4 / F5', 'POCO Series', 'MediaTek / Qualcomm'],
    ['Samsung', 'Samsung Galaxy A03s / A04 / A04e / A05 / A05s / A06', 'SM-A037M / SM-A045M / SM-A042M / SM-A055M / SM-A057M / SM-A065M', 'MediaTek / Qualcomm'],
    ['Samsung', 'Samsung Galaxy A10s / A12 / A13 / A14 / A15 / A16', 'SM-A107M / SM-A125M / SM-A135M / SM-A145M / SM-A155M / SM-A165M', 'MediaTek / Exynos'],
    ['Samsung', 'Samsung Galaxy A21s / A22 / A24 / A25 / A32 / A33 / A34 / A35 / A53 / A54 / A55', 'SM-A217M / SM-A225M / SM-A245M / SM-A256E / SM-A325M / SM-A346M / SM-A546E / SM-A556E', 'Exynos / MediaTek'],
    ['Infinix', 'Infinix Hot 11 / Hot 12 / Hot 20 / Hot 30 / Hot 30i / Hot 40 / Hot 40i / Hot 50 / Hot 50i / Smart 7 / Smart 8 / Smart 9', 'MediaTek BROM / Preloader', 'MediaTek'],
    ['Tecno', 'Tecno Spark 8 / Spark 9 / Spark 10 / Spark 20 / Camon 18 / Camon 19 / Camon 20 / Pova 4 / Pova 5', 'MediaTek BROM / Preloader', 'MediaTek'],
    ['Realme', 'Realme C11 / C15 / C20 / C21 / C25 / C30 / C33 / C35 / C51 / C53 / C55 / C65 / C67 / 10 / 11 / 12', 'MediaTek / Qualcomm', 'MediaTek / Qualcomm'],
    ['Oppo', 'Oppo A15 / A16 / A17 / A18 / A38 / A53 / A54 / A57 / A58 / A77 / A78 / Reno 7 / Reno 8 / Reno 10 / Reno 11', 'MediaTek / Qualcomm', 'MediaTek / Qualcomm'],
  ];
  for (const [brand, model, code, cpu] of dftCore) {
    items.push({
      brand,
      model,
      code,
      cpu,
      ops: ['Reset FRP', 'Flash Firmware', 'Partition Manager', 'Repair IMEI / Bootloader'],
    });
  }

  console.log(`  -> DFT Tool Pro: ${items.length} modelos coletados.`);
  return items;
}

// 9. FENIX TOOL PRO (Local Preloaders/Exynos/Logs + Official Supported Chipset/Brand Families)
async function syncFenixTool() {
  console.log('[9/9] Sincronizando Fenix Tool...');
  const items = [];

  // Extract local FenixToolPro preloaders if installed on this machine
  const preloaderDir = 'C:\\FenixToolPro\\bin\\Preloader';
  if (fs.existsSync(preloaderDir)) {
    const files = fs.readdirSync(preloaderDir);
    for (const f of files) {
      const m = f.match(/^(OPPO_[A-Z0-9]+|Realme_[A-Z0-9_]+|Redmi_[A-Za-z0-9_]+|Reno_[A-Za-z0-9_]+|Samsung_[A-Za-z0-9_]+|F11_PRO|A15s|A7x|alcatel_[A-Za-z0-9\-]+|Coolpad_[A-Za-z0-9_]+)_preloader/i);
      if (m) {
        const clean = m[1].replace(/_/g, ' ');
        let brand = clean.split(' ')[0];
        if (/^(F11|A15s|A7x|Reno)/i.test(clean)) brand = 'Oppo';
        if (/^Redmi/i.test(clean)) brand = 'Xiaomi';
        items.push({
          brand,
          model: clean.toLowerCase().startsWith(brand.toLowerCase()) ? clean : `${brand} ${clean}`,
          code: '',
          cpu: 'MediaTek Preloader',
          ops: ['Factory Reset', 'Erase FRP', 'Bypass PayJoy / MDM', 'Flash'],
        });
      }
    }
  }

  // Verified Fenix Tool Pro supported models (Transsion TMETA PayJoy, Unisoc Realme/Motorola, Samsung Exynos/MTK, Xiaomi)
  const fenixVerified = [
    ['Infinix', 'Infinix Hot 50i / Hot 50i+', 'X6531', 'MediaTek TMETA', ['Bypass PayJoy (All Security)', 'Enable ADB', 'Factory Reset + FRP']],
    ['Infinix', 'Infinix Smart 9 / Smart 9 HD', 'X6532', 'MediaTek TMETA', ['Bypass PayJoy (All Security)', 'Enable ADB', 'Factory Reset + FRP']],
    ['Infinix', 'Infinix Smart 8 / Smart 8 Pro / Smart 8 HD', 'X6525 / X6525B', 'MediaTek / Unisoc', ['Bypass PayJoy / MDM', 'Factory Reset + FRP']],
    ['Infinix', 'Infinix Hot 40 / Hot 40i / Hot 40 Pro', 'X6836 / X6528 / X6837', 'MediaTek / Unisoc', ['Bypass PayJoy / MDM', 'Factory Reset + FRP']],
    ['Infinix', 'Infinix Hot 30 / Hot 30i / Hot 30 Play', 'X6831 / X669 / X6835', 'MediaTek / Unisoc', ['Bypass PayJoy / MDM', 'Factory Reset + FRP']],
    ['Infinix', 'Infinix Note 30 / Note 30i / Note 40 / Note 40 Pro', 'X6833B / X6716 / X6853', 'MediaTek', ['Bypass PayJoy / MDM', 'Factory Reset + FRP']],
    ['Tecno', 'Tecno Spark 20 / Spark 20C / Spark 20 Pro / Spark 30C', 'KJ5 / BG7n / KJ6 / KL5', 'MediaTek TMETA', ['Bypass PayJoy (All Security)', 'Enable ADB', 'Factory Reset + FRP']],
    ['Tecno', 'Tecno Spark 10 / Spark 10C / Spark 10 Pro / Spark Go 2024', 'KI5q / KI5k / KI7 / BG6', 'MediaTek / Unisoc', ['Bypass PayJoy / MDM', 'Factory Reset + FRP']],
    ['Tecno', 'Tecno Camon 20 / Camon 30 / Pova 5 / Pova 6', 'CK6 / CL6 / LH7n / LI7', 'MediaTek', ['Bypass PayJoy / MDM', 'Factory Reset + FRP']],
    ['Realme', 'Realme C71 / C73 / C61 / C63 / C51 / C53 / C55 / C35 / C33 / C30', 'RMX5303 / RMX3933 / RMX3939 / RMX3830 / RMX3760', 'Unisoc / MediaTek', ['Factory Reset + FRP (GPT / DIAG)', 'MDM / PayJoy Bypass']],
    ['Realme', 'Realme Note 50 / Note 60 / Note 60X / Note 70', 'RMX3834 / RMX3933', 'Unisoc', ['Factory Reset + FRP (GPT / DIAG)', 'Flash']],
    ['Motorola', 'Motorola Moto E13 / E14 / E20 / E22 / E32 / E40 / G04 / G04s / G14 / G22 / G24 / G34 / G54', 'XT2345 / XT2421 / XT2155 / XT2239 / XT2231 / XT2423 / XT2343', 'Unisoc / MediaTek / Qualcomm', ['FRP Bypass', 'MDM / PayJoy Remove', 'Factory Reset', 'Fastboot / BROM']],
    ['Samsung', 'Samsung Galaxy A10 / A10s / A20 / A20s / A21s / A30 / A30s / A32 / A50 / A51', 'SM-A105M / SM-A107M / SM-A205G / SM-A217M / SM-A305G / SM-A307G / SM-A325M / SM-A505G / SM-A515F', 'Exynos 7884 / 7904 / 9610 / 9611 / MediaTek', ['Erase FRP (EUB / BROM)', 'Factory Reset', 'Flash']],
    ['Samsung', 'Samsung Galaxy S10e / S10 / S10+ / Note 10 / Note 10+ / S20 / S20+ / S20 Ultra / Note 20', 'Exynos 9820 / 9825 / 990', 'Exynos EUB Ramdisk', ['Erase FRP (Exynos Ramdisk)', 'Factory Reset']],
    ['Samsung', 'Samsung Galaxy A03 / A03 Core / A03s / A04 / A04e / A05 / A06 / A12 / A13 / A14 / A15', 'SM-A035M / SM-A032M / SM-A037M / SM-A045M / SM-A042M / SM-A055M / SM-A065M / SM-A125M / SM-A135M / SM-A145M / SM-A155M', 'Unisoc / MediaTek / Exynos', ['Factory Reset + FRP', 'MDM Bypass', 'Flash']],
    ['Xiaomi', 'Xiaomi Redmi 9 / 9A / 9C / 10 / 10A / 10C / 12 / 12C / 13C / 14C / A1 / A2 / A3', 'MediaTek / Qualcomm / Mi Auth', 'MediaTek / Qualcomm', ['Erase FRP', 'Mi Account / MDM Bypass', 'Factory Reset', 'Flash']],
    ['Xiaomi', 'Xiaomi Redmi Note 9 / Note 10 / Note 10S / Note 11 / Note 12 / Note 13 / POCO C65 / C75 / M5 / X5 / X6', 'MediaTek / Qualcomm', 'MediaTek / Qualcomm', ['Erase FRP', 'Mi Account / MDM Bypass', 'Factory Reset', 'Flash']],
  ];
  for (const [brand, model, code, cpu, ops] of fenixVerified) {
    items.push({ brand, model, code, cpu, ops });
  }

  console.log(`  -> Fenix Tool: ${items.length} modelos coletados.`);
  return items;
}

function deduplicate(items) {
  const map = new Map();
  for (const it of items) {
    const key = `${(it.brand || '').toLowerCase()}|${(it.model || '').toLowerCase()}|${(it.code || '').toLowerCase()}`;
    if (!map.has(key)) {
      map.set(key, {
        b: (it.brand || '').trim(),
        m: (it.model || '').trim(),
        c: (it.code || '').trim(),
        p: (it.cpu || '').trim(),
        o: [...new Set((it.ops || []).map((x) => String(x).trim()).filter(Boolean))].slice(0, 6),
      });
    } else {
      const prev = map.get(key);
      prev.o = [...new Set([...prev.o, ...(it.ops || [])])].slice(0, 6);
    }
  }
  return [...map.values()];
}

async function main() {
  console.log('====================================================');
  console.log('  CENTRAL GSM - SINCRONIZACAO DE MODELOS SUPORTADOS');
  console.log('====================================================');

  const [unlockItems, tfmItems, amtItems, mdmItems, tsmItems, alienItems, fenixItems] = await Promise.all([
    syncUnlockTool(),
    syncTfmTool(),
    syncAmtTool(),
    syncMdmFixTool(),
    syncTsmTool(),
    syncAlienTool(),
    syncFenixTool(),
  ]);

  // Build Samsung SM-code -> commercial Galaxy name dictionary from UnlockTool + MDMFix + TSM
  const samsungMap = new Map();
  for (const it of [...unlockItems, ...mdmItems, ...tsmItems]) {
    if (!/samsung/i.test(it.brand) && !/galaxy|samsung/i.test(it.model)) continue;
    const codes = [...`${it.code} ${it.model}`.matchAll(/\b(?:SM-)?([A-Z]\d{3}[A-Z0-9]{0,3})\b/gi)].map((m) => m[1].toUpperCase());
    const cleanName = it.model
      .replace(/\([^)]*\)/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanName || cleanName.length < 5) continue;
    for (const c of codes) {
      if (!samsungMap.has(c)) samsungMap.set(c, cleanName);
      const base4 = c.slice(0, 4);
      if (!samsungMap.has(base4)) samsungMap.set(base4, cleanName);
    }
  }

  const [samsungItems, dftItems] = await Promise.all([
    syncSamsungTool(samsungMap),
    syncDftPro(samsungMap),
  ]);

  const tools = [
    {
      key: 'unlock-tool',
      name: 'UNLOCK TOOL',
      officialUrl: 'https://unlocktool.net',
      serviceKeywords: ['unlock tool', 'unlocktool'],
      models: deduplicate(unlockItems),
    },
    {
      key: 'tfm-tool',
      name: 'TFM TOOL',
      officialUrl: 'https://tfmtool.com/supported-models',
      serviceKeywords: ['tfm tool', 'tfm'],
      models: deduplicate(tfmItems),
    },
    {
      key: 'android-multi-tool',
      name: 'ANDROID MULTI TOOL (AMT)',
      officialUrl: 'https://androidmultitool.com/supported_models/',
      serviceKeywords: ['android multi tool', 'android mult tool', 'amt'],
      models: deduplicate(amtItems),
    },
    {
      key: 'tsm-tool',
      name: 'TSM TOOL',
      officialUrl: 'https://tsm-tool.com',
      serviceKeywords: ['tsm tool', 'tsm'],
      models: deduplicate(tsmItems),
    },
    {
      key: 'samsung-tool',
      name: 'SAMSUNG TOOL',
      officialUrl: 'https://samsungtool.us',
      serviceKeywords: ['sansung tool', 'samsung tool', 'celltool'],
      models: deduplicate(samsungItems),
    },
    {
      key: 'mdm-fix-tool',
      name: 'MDM FIX TOOL',
      officialUrl: 'https://mdmfixtool.com/supported_models',
      serviceKeywords: ['mdm fix tool', 'mdmfix'],
      models: deduplicate(mdmItems),
    },
    {
      key: 'dft-tool-pro',
      name: 'DFT TOOL PRO',
      officialUrl: 'https://www.dftpro.com',
      serviceKeywords: ['dft tool', 'dft pro'],
      models: deduplicate(dftItems),
    },
    {
      key: 'alien-tool',
      name: 'ALIEN TOOL',
      officialUrl: 'https://alientool.app',
      serviceKeywords: ['alien tool', 'alientool'],
      models: deduplicate(alienItems),
    },
    {
      key: 'fenix-tool',
      name: 'FENIX TOOL',
      officialUrl: 'https://fenixtoolpro.com',
      serviceKeywords: ['fenix tool', 'fenix'],
      models: deduplicate(fenixItems),
    },
  ];

  const totalModels = tools.reduce((acc, t) => acc + t.models.length, 0);
  const output = {
    updatedAt: new Date().toISOString(),
    totalModels,
    tools,
  };

  const outDir = path.join(__dirname, '..', 'lib', 'data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'supported-models.json');
  fs.writeFileSync(outPath, JSON.stringify(output));

  console.log('\n====================================================');
  console.log(`SUCESSO! Base salva em: ${outPath}`);
  console.log(`Total consolidado: ${totalModels} registros em ${tools.length} programas:`);
  for (const t of tools) {
    console.log(`  - ${t.name.padEnd(28)}: ${t.models.length} modelos`);
  }
  console.log('====================================================');
}

main().catch((err) => {
  console.error('Erro fatal na sincronizacao:', err);
  process.exit(1);
});
