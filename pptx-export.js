/**
 * PowerPoint Export Module (pptx-export.js) — Executive Edition (v34)
 * สร้างไฟล์ PowerPoint (.pptx) ด้วย PptxGenJS แบบ Widescreen 16:9 ดีไซน์ระดับผู้บริหารทีมขาย
 * คงฟังก์ชันการทำงานเดิมทั้งหมด 100% พร้อมปรับปรุง v34:
 * - ปรับกราฟ "แผนผังพอร์ตโครงการ (Portfolio Quadrant)" ให้แกน X = จำนวนกลุ่มสินค้าที่ซื้อจริง (กลุ่มสินค้า) และขนาดฟอง (r) = มูลค่าโอกาส (Ropp)
 * - เลือกโครงการแบบ Multi-Select (1 โครงการ, หลายโครงการ หรือทั้งหมด)
 * - ตัดชื่อโครงการที่ยาวเกิน 20 ตัวอักษรเหลือ 20 ตัวอักษรในหัวข้อสไลด์เพื่อไม่ให้ล้นขอบ
 * - หน้าสรุปรวม Site Visit ทั้งหมดใน 1 หน้า (Executive One-Page Summary)
 * - ตัวเลือก AI (gemini-3.5-flash-lite) สรุปรวม Site Report รายโครงการให้เหลือ 1 หน้าสไลด์
 * - แสดงวันที่เข้าตรวจครบทุกวันจากรายงานย่อยทั้งหมดในโครงการ และเพิ่มแถบ Mini-KPI ยอดขายโครงการบนสไลด์ Site Report
 * - อัปเกรดกราฟรายเดือน (Off-screen Chart.js ความละเอียดสูง) เป็น Combo Chart (Bar + Line % Realized แกนขวา)
 * - สไลด์ตาราง Matrix คาดการณ์ยอดขาย, KPI Overview และรองรับสินค้าจาก MATERIALNAME (ช่อง O) ของไฟล์ Dealer
 */

let pptxAvailableProjectsList = []; // [{ key, id, name }]
let selectedPptxProjectKeys = new Set();

// ระบบสีมาตรฐานสำหรับสไลด์ผู้บริหาร (Executive Design System)
const PPTX_THEME = {
  navyDark: '0B1120',
  navy: '0F172A',
  slate800: '1E293B',
  slate600: '475569',
  slate500: '64748B',
  slate400: '94A3B8',
  borderLight: 'E2E8F0',
  borderMed: 'CBD5E1',
  canvasBg: 'F8FAFC',
  white: 'FFFFFF',
  indigo: '4338CA',
  indigoLight: 'EEF2FF',
  blue: '2563EB',
  blueLight: 'EFF6FF',
  sky: '0284C7',
  skyLight: 'F0F9FF',
  emerald: '059669',
  emeraldLight: 'ECFDF5',
  teal: '0F766E',
  amber: 'D97706',
  amberLight: 'FFFBEB',
  rose: 'E11D48',
  roseLight: 'FFF1F2',
  cyanAccent: '38BDF8',
  font: 'Tahoma'
};

/**
 * ตัดชื่อโครงการที่ยาวเกิน 20 ตัวอักษร ให้เหลือเฉพาะ 20 ตัวอักษรแรก
 */
function truncateProjectName20(name) {
  const clean = String(name || '').trim();
  if (clean.length > 20) {
    return clean.slice(0, 20);
  }
  return clean;
}

/**
 * ทำความสะอาดและย่อประโยคภาษาไทยให้จบความสมบูรณ์ ไม่ตัดกลางคำด้วย "..."
 */
function formatReadableThaiClause(rawText, maxLen = 155) {
  let clean = String(rawText || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\-\•\*]+\s*/, '')
    .replace(/\.\.\.+$/g, '')
    .trim();

  if (!clean) return '';
  if (clean.length <= maxLen) return clean;

  const slice = clean.slice(0, maxLen);
  const boundaryIdx = Math.max(
    slice.lastIndexOf(' '),
    slice.lastIndexOf(')'),
    slice.lastIndexOf(','),
    slice.lastIndexOf(';'),
    slice.lastIndexOf(' / ')
  );

  let result = (boundaryIdx >= Math.floor(maxLen * 0.55))
    ? slice.slice(0, boundaryIdx + (slice[boundaryIdx] === ')' ? 1 : 0))
    : slice;

  result = result
    .replace(/[\s,;\/\-–]+$/, '')
    .replace(/\s+(และ|หรือ|แต่|ที่|ซึ่ง|โดย|เพื่อ|ของ|ใน|กับ|จาก|ถึง|ประมาณ|รวมถึง)$/u, '')
    .trim();

  return result;
}

/**
 * แปลงข้อความวันที่เป็น Timestamp เพื่อใช้เรียงลำดับวันที่เข้าตรวจจากเก่าไปใหม่
 */
function parseVisitDateTimestamp(dateStr) {
  const clean = String(dateStr || '').trim();
  if (!clean || clean === '-') return Number.MAX_SAFE_INTEGER;

  const dmyMatch = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10) - 1;
    let y = parseInt(dmyMatch[3], 10);
    if (typeof normalizeYear === 'function') {
      y = normalizeYear(y, false);
    } else if (y > 2400) {
      y -= 543;
    } else if (y < 100) {
      y += 2000;
    }
    const dt = new Date(y, m, d);
    if (!isNaN(dt.getTime())) return dt.getTime();
  }

  const ymdMatch = clean.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymdMatch) {
    let y = parseInt(ymdMatch[1], 10);
    if (y > 2400) y -= 543;
    const m = parseInt(ymdMatch[2], 10) - 1;
    const d = parseInt(ymdMatch[3], 10);
    const dt = new Date(y, m, d);
    if (!isNaN(dt.getTime())) return dt.getTime();
  }

  const parsed = Date.parse(clean);
  return isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
}

/**
 * รวบรวมวันที่เข้าตรวจทั้งหมดจากรายการรายงานย่อยของโครงการ ตัดค่าซ้ำ และเรียงลำดับครบทุกวัน
 */
function collectAllUniqueVisitDates(items) {
  const uniqueDates = new Set();
  (items || []).forEach(it => {
    const raw = String(it?.visitDate || '').trim();
    if (!raw || raw === '-') return;
    raw.split(',').forEach(part => {
      const token = part.trim();
      if (token && token !== '-') {
        uniqueDates.add(token);
      }
    });
  });

  return Array.from(uniqueDates)
    .sort((a, b) => parseVisitDateTimestamp(a) - parseVisitDateTimestamp(b))
    .join(', ');
}

function buildAvailableProjectsForPptx() {
  const map = new Map();

  if (Array.isArray(allProjectListGlobal)) {
    allProjectListGlobal.forEach(p => {
      if (!p) return;
      const key = String(p.key || p.id || p.name || '').trim();
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, {
          key: key,
          id: String(p.id || '').trim(),
          name: String(p.name || p.id || 'ไม่ระบุชื่อโครงการ').trim()
        });
      }
    });
  }

  if (Array.isArray(siteVisitLogsGlobal)) {
    siteVisitLogsGlobal.forEach(v => {
      if (!v) return;
      const vId = String(v.projectId || '').trim();
      const vName = String(v.projectName || '').trim();
      const lookupKey = (vId && vId !== '-' && vId !== 'Unknown') ? vId : vName;
      if (!lookupKey) return;

      const alreadyExists = Array.from(map.values()).some(existing =>
        existing.key === lookupKey ||
        (vId && vId !== '-' && vId !== 'Unknown' && existing.id === vId) ||
        (vName && existing.name === vName)
      );

      if (!alreadyExists) {
        map.set(lookupKey, {
          key: lookupKey,
          id: (vId && vId !== '-' && vId !== 'Unknown') ? vId : '',
          name: vName || vId
        });
      }
    });
  }

  pptxAvailableProjectsList = Array.from(map.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'th')
  );
}

const EXPORT_AI_MODEL_STORAGE_KEY = 'sales_analytics_export_ai_model';
const VALID_EXPORT_AI_PRESETS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen:LOW', 'gemini-4-hydrogen:MEDIUM'];

function normalizeExportAiPreset(rawVal) {
  if (rawVal === 'gemini-3.8-flash' || rawVal === 'gemini-3.8-flash:LOW' || rawVal === 'gemini-4-hydrogen') {
    return 'gemini-4-hydrogen:LOW';
  }
  if (rawVal === 'gemini-3.8-flash:MEDIUM') {
    return 'gemini-4-hydrogen:MEDIUM';
  }
  if (VALID_EXPORT_AI_PRESETS.includes(rawVal)) return rawVal;
  return 'gemini-3.5-flash-lite';
}

function getSelectedExportAiModel() {
  try {
    const saved = localStorage.getItem(EXPORT_AI_MODEL_STORAGE_KEY);
    if (saved) return normalizeExportAiPreset(saved);
  } catch (err) {}
  return 'gemini-3.5-flash-lite';
}

function getSelectedExportAiModelLabel() {
  const preset = getSelectedExportAiModel();
  if (preset === 'gemini-4-hydrogen:LOW') return 'gemini-4-hydrogen (Low)';
  if (preset === 'gemini-4-hydrogen:MEDIUM') return 'gemini-4-hydrogen (Medium)';
  return 'gemini-3.5-flash-lite';
}

function updateExportAiModelButtonsUI(rawVal) {
  const active = normalizeExportAiPreset(rawVal);
  const btn35 = document.getElementById('exportAiModelBtn-35');
  const btn4hLow = document.getElementById('exportAiModelBtn-4h-low');
  const btn4hMed = document.getElementById('exportAiModelBtn-4h-medium');
  const labelEl = document.getElementById('exportAiModelActiveLabel');
  if (labelEl) {
    labelEl.textContent = (active === 'gemini-4-hydrogen:LOW')
      ? 'gemini-4-hydrogen (Low)'
      : (active === 'gemini-4-hydrogen:MEDIUM')
        ? 'gemini-4-hydrogen (Medium)'
        : 'gemini-3.5-flash-lite';
  }

  const activeCls = 'px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all bg-purple-600 text-white border-purple-600 shadow-xs';
  const idleCls = 'px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all bg-white text-purple-800 border-purple-200 hover:bg-purple-50';

  if (btn35) btn35.className = (active === 'gemini-3.5-flash-lite') ? activeCls : idleCls;
  if (btn4hLow) btn4hLow.className = (active === 'gemini-4-hydrogen:LOW') ? activeCls : idleCls;
  if (btn4hMed) btn4hMed.className = (active === 'gemini-4-hydrogen:MEDIUM') ? activeCls : idleCls;
}

function setExportAiModel(modelPreset) {
  const validPreset = normalizeExportAiPreset(modelPreset);
  try {
    localStorage.setItem(EXPORT_AI_MODEL_STORAGE_KEY, validPreset);
  } catch (err) {}
  updateExportAiModelButtonsUI(validPreset);
}

window.getSelectedExportAiModel = getSelectedExportAiModel;
window.setExportAiModel = setExportAiModel;

function openPptxExportModal() {
  updateExportAiModelButtonsUI(getSelectedExportAiModel());
  const modal = document.getElementById('pptxExportModal');
  if (!modal) {
    alert('ไม่พบหน้าต่าง Export PowerPoint ในหน้าเว็บ กรุณารีเฟรชหน้าจออีกครั้ง');
    return;
  }

  document.querySelectorAll('.header-dropdown-menu').forEach(m => m.classList.add('hidden'));
  const weeklyTools = document.getElementById('weeklyToolsDropdownMenu');
  if (weeklyTools) weeklyTools.classList.add('hidden');
  modal.classList.remove('hidden');

  try {
    buildAvailableProjectsForPptx();

    selectedPptxProjectKeys.clear();
    if (typeof selectedMasterProject !== 'undefined' && selectedMasterProject !== 'all') {
      const matched = pptxAvailableProjectsList.find(p =>
        p.key === selectedMasterProject ||
        p.id === selectedMasterProject ||
        p.name === selectedMasterProject
      );
      if (matched) {
        selectedPptxProjectKeys.add(matched.key);
      } else {
        pptxAvailableProjectsList.forEach(p => selectedPptxProjectKeys.add(p.key));
      }
    } else {
      pptxAvailableProjectsList.forEach(p => selectedPptxProjectKeys.add(p.key));
    }

    const searchInput = document.getElementById('pptxProjectSearchInput');
    if (searchInput) searchInput.value = '';

    renderPptxProjectCheckboxes();
    updatePptxExportPreviewStats();
  } catch (err) {
    console.error('Error initializing PPTX export modal:', err);
  }
}

function closePptxExportModal() {
  const modal = document.getElementById('pptxExportModal');
  if (modal) modal.classList.add('hidden');
}

function renderPptxProjectCheckboxes() {
  const container = document.getElementById('pptxProjectCheckboxList');
  const countBadge = document.getElementById('pptxSelectedProjectsCountBadge');
  if (countBadge) {
    countBadge.textContent = `เลือก ${selectedPptxProjectKeys.size} จาก ${pptxAvailableProjectsList.length} โครงการ`;
  }
  if (!container) return;

  if (pptxAvailableProjectsList.length === 0) {
    container.innerHTML = `<div class="text-slate-400 text-center py-4">ยังไม่มีรายการโครงการในระบบ</div>`;
    return;
  }

  const searchTerm = (document.getElementById('pptxProjectSearchInput')?.value || '').toLowerCase().trim();
  const filtered = pptxAvailableProjectsList.filter(p => {
    if (!searchTerm) return true;
    return p.name.toLowerCase().includes(searchTerm) || p.id.toLowerCase().includes(searchTerm);
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="text-slate-400 text-center py-3">ไม่พบโครงการตามคำค้นหา</div>`;
    return;
  }

  container.innerHTML = filtered.map(p => {
    const isChecked = selectedPptxProjectKeys.has(p.key);
    const jsKey = escapeJsString(p.key);
    return `
      <label class="flex items-center justify-between gap-2 p-1.5 rounded-lg hover:bg-orange-50/70 border ${isChecked ? 'border-orange-200 bg-orange-50/30' : 'border-transparent'} cursor-pointer transition-colors">
        <div class="flex items-center gap-2 min-w-0">
          <input type="checkbox" ${isChecked ? 'checked' : ''}
                 onchange="toggleSinglePptxProject('${jsKey}', this.checked)"
                 class="rounded text-orange-600 focus:ring-orange-500 w-3.5 h-3.5 shrink-0">
          <span class="font-medium text-slate-800 truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
        </div>
        <span class="text-[10px] font-mono text-slate-400 shrink-0">${escapeHtml(p.id || '-')}</span>
      </label>
    `;
  }).join('');
}

function toggleSinglePptxProject(projKey, isChecked) {
  if (isChecked) {
    selectedPptxProjectKeys.add(projKey);
  } else {
    selectedPptxProjectKeys.delete(projKey);
  }
  const countBadge = document.getElementById('pptxSelectedProjectsCountBadge');
  if (countBadge) {
    countBadge.textContent = `เลือก ${selectedPptxProjectKeys.size} จาก ${pptxAvailableProjectsList.length} โครงการ`;
  }
  updatePptxExportPreviewStats();
}

function toggleAllPptxProjects(shouldSelect) {
  const searchTerm = (document.getElementById('pptxProjectSearchInput')?.value || '').toLowerCase().trim();
  pptxAvailableProjectsList.forEach(p => {
    const matchSearch = !searchTerm ||
      p.name.toLowerCase().includes(searchTerm) ||
      p.id.toLowerCase().includes(searchTerm);

    if (matchSearch) {
      if (shouldSelect) {
        selectedPptxProjectKeys.add(p.key);
      } else {
        selectedPptxProjectKeys.delete(p.key);
      }
    }
  });
  renderPptxProjectCheckboxes();
  updatePptxExportPreviewStats();
}

function isProjectSelectedForPptx(projId, projName, projKey = '') {
  if (!pptxAvailableProjectsList || pptxAvailableProjectsList.length === 0) return true;
  if (selectedPptxProjectKeys.size === 0) return false;
  if (selectedPptxProjectKeys.size === pptxAvailableProjectsList.length) return true;

  const cleanId = String(projId || '').trim();
  const cleanName = String(projName || '').trim();
  const cleanKey = String(projKey || '').trim();

  for (const key of selectedPptxProjectKeys) {
    if (cleanKey && key === cleanKey) return true;
    if (cleanId && key === cleanId) return true;
    if (cleanName && key === cleanName) return true;

    const projObj = pptxAvailableProjectsList.find(p => p.key === key);
    if (projObj) {
      if (cleanId && cleanId !== '-' && cleanId !== 'Unknown' && projObj.id === cleanId) return true;
      if (cleanName && projObj.name === cleanName) return true;
    }
  }
  return false;
}

function isProductSelectedForForecastPptx(productGroup) {
  if (!selectedForecastProducts || !Array.isArray(allForecastProductGroups) || allForecastProductGroups.length === 0) {
    return true;
  }
  return selectedForecastProducts.has(productGroup);
}

function getSelectedProjectsSummaryLabel() {
  const total = pptxAvailableProjectsList.length;
  const count = selectedPptxProjectKeys.size;

  if (total === 0 || count === total) {
    return total > 0 ? `โครงการทั้งหมด (${total} โครงการ)` : 'โครงการทั้งหมด (All Projects)';
  }
  if (count === 0) {
    return 'ไม่ได้เลือกโครงการ (0 โครงการ)';
  }

  const selectedObjs = pptxAvailableProjectsList.filter(p => selectedPptxProjectKeys.has(p.key));
  if (selectedObjs.length === 1) {
    const p = selectedObjs[0];
    const shortName = truncateProjectName20(p.name);
    return `${shortName}${p.id ? ` (${p.id})` : ''}`;
  }
  if (selectedObjs.length <= 3) {
    return `เลือก ${selectedObjs.length} โครงการ: ${selectedObjs.map(p => truncateProjectName20(p.name)).join(', ')}`;
  }
  return `เลือก ${selectedObjs.length} โครงการ (${selectedObjs.slice(0, 2).map(p => truncateProjectName20(p.name)).join(', ')} และอีก ${selectedObjs.length - 2} โครงการ)`;
}

function groupVisitsByProjectForPptx(visits) {
  const groupsMap = new Map();
  (visits || []).forEach(v => {
    const rawId = String(v.projectId || '').trim();
    const rawName = String(v.projectName || 'ไม่ระบุชื่อโครงการ').trim();
    const validId = (rawId && rawId !== '-' && rawId !== 'Unknown') ? rawId : '';
    const groupKey = validId || rawName.toLowerCase();

    if (!groupsMap.has(groupKey)) {
      groupsMap.set(groupKey, {
        groupKey,
        projectId: validId,
        projectName: rawName,
        items: []
      });
    }
    groupsMap.get(groupKey).items.push(v);
  });
  return Array.from(groupsMap.values());
}

async function updatePptxExportPreviewStats() {
  const scopeLabelEl = document.getElementById('pptxScopeProjectLabel');
  const siteCountEl = document.getElementById('pptxPreviewSiteCount');
  const chartCountEl = document.getElementById('pptxPreviewChartCount');
  const useAiSummary = Boolean(document.getElementById('pptxAiSummarizeSiteReportCheckbox')?.checked);
  const includeOnePage = Boolean(document.getElementById('pptxIncludeSiteOnePageSummaryCheckbox')?.checked);

  if (scopeLabelEl) scopeLabelEl.textContent = getSelectedProjectsSummaryLabel();

  const visits = await getFilteredSiteVisitsForPptx();
  if (siteCountEl) {
    const onePageSuffix = (includeOnePage && visits.length > 0) ? ' + 1 สไลด์สรุป One Page' : '';
    if (useAiSummary && visits.length > 0) {
      const groupedProjects = groupVisitsByProjectForPptx(visits);
      siteCountEl.textContent = `${visits.length} รายการ (AI สรุปรวมเหลือ ${groupedProjects.length} สไลด์${onePageSuffix})`;
    } else {
      siteCountEl.textContent = `${visits.length} รายการ (${visits.length} สไลด์${onePageSuffix})`;
    }
  }

  const availableCharts = collectAvailableChartConfigs();
  const matrixData = computeForecastMatrixForPptx();
  if (chartCountEl) {
    const matrixLabel = matrixData
      ? ` + ตารางคาดการณ์ (${matrixData.products.length} สินค้า)`
      : '';
    chartCountEl.textContent = `KPI + ${availableCharts.length} กราฟวิเคราะห์${matrixLabel}`;
  }
}

async function getFilteredSiteVisitsForPptx() {
  let allVisits = Array.isArray(siteVisitLogsGlobal) ? siteVisitLogsGlobal : [];
  if (allVisits.length === 0 && typeof dbGetAll === 'function') {
    if (!db && typeof initIndexedDB === 'function') await initIndexedDB();
    allVisits = await dbGetAll('site_visits');
  }

  let list = typeof filterSiteVisitsBySelectedMonths === 'function'
    ? filterSiteVisitsBySelectedMonths(allVisits)
    : allVisits;

  list = list.filter(item => isProjectSelectedForPptx(item.projectId, item.projectName));

  return [...list].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

async function prepareSummarizedSiteVisitsForPptx(visits, statusTextEl) {
  const groups = groupVisitsByProjectForPptx(visits);
  const needsAi = groups.some(g => g.items.length > 1);

  let activeKey = geminiApiKey;
  if (!activeKey && typeof dbGet === 'function') {
    if (!db && typeof initIndexedDB === 'function') await initIndexedDB();
    activeKey = (await dbGet('settings', 'gemini_api_key')) || '';
    geminiApiKey = activeKey;
  }

  if (needsAi && !activeKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }

  const finalSlidesData = new Array(groups.length);
  const multiVisitEntries = [];

  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];

    if (group.items.length === 1) {
      finalSlidesData[i] = group.items[0];
      continue;
    }

    const combinedImages = [];
    const seenImageKeys = new Set();
    group.items.forEach(item => {
      const itemImgs = (item.images && item.images.length > 0)
        ? item.images
        : (item.imageData ? [{ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg', isCover: false }] : []);

      itemImgs.forEach(imgObj => {
        if (!imgObj || !imgObj.base64Data) return;
        const cleanB64 = String(imgObj.base64Data).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const fingerprint = `${cleanB64.length}_${cleanB64.slice(0, 64)}`;
        if (!seenImageKeys.has(fingerprint)) {
          seenImageKeys.add(fingerprint);
          combinedImages.push({
            base64Data: cleanB64,
            mimeType: imgObj.mimeType || 'image/jpeg',
            isCover: Boolean(imgObj.isCover)
          });
        }
      });
    });

    combinedImages.sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));
    multiVisitEntries.push({
      originalIndex: i,
      projectKey: (group.projectId && group.projectId !== '-') ? group.projectId : group.projectName,
      group,
      combinedImages
    });
  }

  // รวมส่งแบบ Batch สูงสุด 5 โครงการต่อ 1 API Request เพื่อประหยัดโควตา RPM
  const BATCH_SIZE = 5;
  const totalBatches = Math.ceil(multiVisitEntries.length / BATCH_SIZE);

  for (let b = 0; b < totalBatches; b++) {
    const batch = multiVisitEntries.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
    if (statusTextEl) {
      statusTextEl.textContent = totalBatches > 1
        ? `กำลังให้ AI (${getSelectedExportAiModelLabel()}) สรุปแบบ Batch ชุดที่ ${b + 1}/${totalBatches} (${batch.length} โครงการ)...`
        : `กำลังให้ AI (${getSelectedExportAiModelLabel()}) สรุปรวม ${batch.length} โครงการใน 1 Request...`;
    }

    if (batch.length === 1) {
      const entry = batch[0];
      finalSlidesData[entry.originalIndex] = await summarizeSingleProjectGroupWithAI(
        entry.group,
        entry.combinedImages,
        activeKey
      );
    } else {
      const batchResults = await summarizeProjectGroupsBatchWithAI(batch, activeKey);
      batch.forEach((entry, idx) => {
        finalSlidesData[entry.originalIndex] = batchResults[idx];
      });
    }

    if (b < totalBatches - 1) {
      await new Promise(resolve => setTimeout(resolve, 600));
    }
  }

  return finalSlidesData;
}

/**
 * เรียก Gemini 3.8 Flash (thinkingLevel: LOW) พร้อม Timeout 22 วินาที
 * หากช้าเกินกำหนดหรือติดโควตา จะสลับไปใช้ gemini-3.5-flash-lite ให้อัตโนมัติเพื่อไม่ให้หน้าจอค้าง
 */
async function callExecutiveGeminiJson(apiKey, promptText, timeoutMs = 22000) {
  async function invokeModel(modelName, genConfig, limitMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: genConfig
        })
      });
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`HTTP ${response.status} (${modelName}): ${errText}`);
      }
      const resData = await response.json();
      const replyParts = resData?.candidates?.[0]?.content?.parts || [];
      const textPart = replyParts.find(p => p && !p.thought && typeof p.text === 'string') || replyParts[0];
      const rawReply = textPart?.text || '{}';
      const cleanedJsonStr = rawReply.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
      return JSON.parse(cleanedJsonStr);
    } finally {
      clearTimeout(timer);
    }
  }

  const chosenPreset = getSelectedExportAiModel();
  if (chosenPreset === 'gemini-3.5-flash-lite') {
    return await invokeModel('gemini-3.5-flash-lite', {
      responseMimeType: 'application/json'
    }, 18000);
  }

  const thinkingLevel = (chosenPreset === 'gemini-4-hydrogen:MEDIUM') ? 'MEDIUM' : 'LOW';
  const effectiveTimeout = (thinkingLevel === 'MEDIUM') ? Math.max(timeoutMs, 45000) : timeoutMs;

  try {
    return await invokeModel('gemini-4-hydrogen', {
      thinkingConfig: { thinkingLevel: thinkingLevel },
      responseMimeType: 'application/json'
    }, effectiveTimeout);
  } catch (err4h) {
    console.warn(`gemini-4-hydrogen (${thinkingLevel}) unavailable/timeout, falling back to gemini-3.5-flash-lite:`, err4h);
    return await invokeModel('gemini-3.5-flash-lite', {
      responseMimeType: 'application/json'
    }, 18000);
  }
}

function buildFallbackSummarizedProjectItem(group, combinedImages) {
  const allVisitDatesStr = collectAllUniqueVisitDates(group.items);
  const sortedItems = [...group.items].sort(
    (a, b) => parseVisitDateTimestamp(a.visitDate) - parseVisitDateTimestamp(b.visitDate)
  );
  const uniqueValues = (arr) => Array.from(new Set(arr.map(x => String(x || '').trim()).filter(x => x && x !== '-')));
  const contractors = uniqueValues(sortedItems.map(it => it.contractor));
  const progressList = uniqueValues(sortedItems.map(it => it.siteProgress));
  const forecastList = uniqueValues(sortedItems.map(it => it.materialForecast));
  let issuesList = uniqueValues(sortedItems.map(it => it.issuesAndRisks));
  if (issuesList.length > 1) {
    const nonNormalIssues = issuesList.filter(txt => !txt.includes('หน้างานดำเนินไปตามแผนงานปกติ'));
    if (nonNormalIssues.length > 0) issuesList = nonNormalIssues;
  }
  const actionsList = uniqueValues(sortedItems.map(it => it.nextWeekActions));

  let highestRisk = 'Low';
  if (sortedItems.some(it => it.riskLevel === 'High')) highestRisk = 'High';
  else if (sortedItems.some(it => it.riskLevel === 'Medium')) highestRisk = 'Medium';

  return {
    projectId: group.projectId || '-',
    projectName: group.projectName,
    contractor: contractors.join(', ') || '-',
    visitDate: allVisitDatesStr || '-',
    siteProgress: progressList.join('\n• ') ? (progressList.length > 1 ? `• ${progressList.join('\n• ')}` : progressList[0]) : '-',
    materialForecast: forecastList.join('\n• ') ? (forecastList.length > 1 ? `• ${forecastList.join('\n• ')}` : forecastList[0]) : '-',
    issuesAndRisks: issuesList.join('\n• ') ? (issuesList.length > 1 ? `• ${issuesList.join('\n• ')}` : issuesList[0]) : '-',
    nextWeekActions: actionsList.join('\n• ') ? (actionsList.length > 1 ? `• ${actionsList.join('\n• ')}` : actionsList[0]) : '-',
    riskLevel: highestRisk,
    images: combinedImages,
    imageData: combinedImages.length > 0 ? combinedImages[0].base64Data : '',
    mimeType: combinedImages.length > 0 ? combinedImages[0].mimeType : ''
  };
}

async function summarizeProjectGroupsBatchWithAI(batchEntries, apiKey) {
  const projectsInput = batchEntries.map((entry, pIdx) => {
    const sortedItems = [...entry.group.items].sort(
      (a, b) => parseVisitDateTimestamp(a.visitDate) - parseVisitDateTimestamp(b.visitDate)
    );
    const reportsText = sortedItems.map((item, idx) =>
      `  [รายงานย่อยที่ ${idx + 1}] วันที่: ${item.visitDate || '-'} | ผู้รับเหมา: ${item.contractor || '-'} | ความเสี่ยง: ${item.riskLevel || 'Low'}\n` +
      `    - ความคืบหน้า & สินค้า: ${item.siteProgress || '-'}\n` +
      `    - แผนเรียกสินค้า: ${item.materialForecast || '-'}\n` +
      `    - ปัญหา/ความเสี่ยง: ${item.issuesAndRisks || '-'}\n` +
      `    - แผนติดตามต่อ: ${item.nextWeekActions || '-'}`
    ).join('\n');

    return `=== [โครงการที่ ${pIdx + 1}] projectKey="${entry.projectKey}" | ชื่อโครงการ: ${entry.group.projectName} (${entry.group.projectId || '-'}) ===\n${reportsText}`;
  }).join('\n\n');

  const promptText = `คุณคือผู้ช่วยวิศวกรและผู้จัดการฝ่ายขายโครงการก่อสร้าง (SCG B2B Sales) จงสังเคราะห์และสรุปรวมรายงานการเข้าเยี่ยมหน้างาน (Site Visit) ของทั้ง ${batchEntries.length} โครงการต่อไปนี้ แยกสรุปทีละโครงการเพื่อจัดวางลงในสไลด์ PowerPoint (1 โครงการ = 1 สไลด์)

ข้อกำหนดสำคัญในการเขียนเพื่อให้อ่านง่าย กระชับ และพอดีกรอบสไลด์:
1. ห้ามนำข้อความของแต่ละสัปดาห์มาต่อกันด้วยเครื่องหมาย "|" ให้ "ยุบรวมเรื่องเดียวกันที่อัปเดตซ้ำข้ามสัปดาห์" โดยยึดสถานะล่าสุดเป็นหลัก และตัดคำฟุ่มเฟือยออก
2. ในช่อง "issuesAndRisks": หากสัปดาห์เก่าเคยระบุว่า "ไม่มีปัญหา/หน้างานปกติ" แต่สัปดาห์ถัดมามีปัญหา ให้ตัดข้อความไม่มีปัญหาทิ้ง แสดงเฉพาะปัญหาหรือความเสี่ยงจริง
3. เขียนเป็นข้อสั้นๆ (ขึ้นต้นแต่ละข้อด้วย "• ") หัวข้อละ 2-3 ข้อ จบประโยคสมบูรณ์ ห้ามตัดจบด้วย "..." ความยาวประมาณ 200-260 ตัวอักษรต่อช่อง โดยเก็บตัวเลข ชื่อสินค้า คู่แข่ง และกำหนดการสำคัญไว้ครบถ้วน
4. ค่า "riskLevel" ต้องเป็นภาษาอังกฤษคำใดคำหนึ่งเท่านั้น คือ "Low" หรือ "Medium" หรือ "High"
5. ต้องส่งกลับครบทุกโครงการจำนวน ${batchEntries.length} รายการ โดยระบุ "projectKey" ให้ตรงตามข้อมูลต้นฉบับทุกตัวอักษร

ตอบกลับเป็น JSON Object บริสุทธิ์เท่านั้น ตามโครงสร้างนี้:
{
  "projects": [
    {
      "projectKey": "P000...",
      "contractor": "รายชื่อบริษัทผู้รับเหมาทั้งหมดที่เกี่ยวข้อง (คั่นด้วยเครื่องหมายจุลภาค)",
      "visitDate": "วันที่เข้าตรวจทั้งหมดเรียงตามลำดับ คั่นด้วยเครื่องหมายจุลภาค",
      "siteProgress": "• สรุปความคืบหน้าและสินค้าล่าสุด (~220-260 ตัวอักษร)",
      "materialForecast": "• สรุปแผนเรียกสินค้าและปริมาณ (~200-250 ตัวอักษร)",
      "issuesAndRisks": "• สรุปปัญหาและความเสี่ยง (หากไม่มีให้ระบุ • หน้างานดำเนินไปตามแผนงานปกติ)",
      "nextWeekActions": "• สรุปสิ่งที่ต้องติดตามต่อ (~200-240 ตัวอักษร)",
      "riskLevel": "Low"
    }
  ]
}

ข้อมูลรายงานทั้ง ${batchEntries.length} โครงการ (เรียงจากเก่าไปล่าสุด):
${projectsInput}`;

  try {
    const parsed = await callExecutiveGeminiJson(apiKey, promptText, 38000);
    const aiList = Array.isArray(parsed?.projects)
      ? parsed.projects
      : (Array.isArray(parsed) ? parsed : []);

    return batchEntries.map((entry, idx) => {
      const matched = aiList.find(p => {
        const k = String(p?.projectKey || '').trim();
        return k && (k === entry.projectKey || k === entry.group.projectId || k === entry.group.projectName);
      }) || aiList[idx];

      if (!matched || typeof matched !== 'object') {
        return buildFallbackSummarizedProjectItem(entry.group, entry.combinedImages);
      }

      const rawRisk = String(matched.riskLevel || '').trim().toLowerCase();
      let finalRisk = 'Low';
      if (rawRisk.includes('high') || rawRisk.includes('วิกฤต')) finalRisk = 'High';
      else if (rawRisk.includes('med') || rawRisk.includes('เฝ้าระวัง')) finalRisk = 'Medium';

      const allVisitDatesStr = collectAllUniqueVisitDates(entry.group.items);
      return {
        projectId: entry.group.projectId || '-',
        projectName: entry.group.projectName,
        contractor: String(matched.contractor || '-').trim(),
        visitDate: allVisitDatesStr || String(matched.visitDate || '-').trim(),
        siteProgress: String(matched.siteProgress || '-').trim(),
        materialForecast: String(matched.materialForecast || '-').trim(),
        issuesAndRisks: String(matched.issuesAndRisks || '-').trim(),
        nextWeekActions: String(matched.nextWeekActions || '-').trim(),
        riskLevel: finalRisk,
        images: entry.combinedImages,
        imageData: entry.combinedImages.length > 0 ? entry.combinedImages[0].base64Data : '',
        mimeType: entry.combinedImages.length > 0 ? entry.combinedImages[0].mimeType : ''
      };
    });
  } catch (err) {
    console.error('Batch AI summarization fallback used:', err);
    return batchEntries.map(entry => buildFallbackSummarizedProjectItem(entry.group, entry.combinedImages));
  }
}

async function summarizeSingleProjectGroupWithAI(group, combinedImages, apiKey) {
  const allVisitDatesStr = collectAllUniqueVisitDates(group.items);

  const sortedItems = [...group.items].sort(
    (a, b) => parseVisitDateTimestamp(a.visitDate) - parseVisitDateTimestamp(b.visitDate)
  );

  const rawReportsText = sortedItems.map((item, idx) => {
    return `[รายงานย่อยที่ ${idx + 1}]
- วันที่เข้าตรวจ: ${item.visitDate || '-'}
- ผู้รับเหมา: ${item.contractor || '-'}
- ระดับความเสี่ยง: ${item.riskLevel || 'Low'}
- ความคืบหน้า & การใช้งานสินค้า: ${item.siteProgress || '-'}
- แผนเรียกสินค้า (Material Forecast): ${item.materialForecast || '-'}
- ปัญหา / ความเสี่ยง: ${item.issuesAndRisks || '-'}
- สิ่งที่ต้องติดตามต่อ: ${item.nextWeekActions || '-'}`;
  }).join('\n\n---\n\n');

  const promptText = `คุณคือผู้ช่วยวิศวกรและผู้จัดการฝ่ายขายโครงการก่อสร้าง (SCG B2B Sales) จงสังเคราะห์และสรุปรวมรายงานการเข้าเยี่ยมหน้างาน (Site Visit) จำนวน ${group.items.length} รายการต่อไปนี้ ซึ่งอยู่ภายใต้โครงการเดียวกันคือ "${group.projectName}" (${group.projectId || '-'}) ให้รวมเป็นรายงานสรุปฉบับเดียวสำหรับจัดวางลงในสไลด์ PowerPoint 1 หน้า

ข้อกำหนดสำคัญในการเขียนเพื่อให้อ่านง่าย กระชับ และพอดีกรอบสไลด์:
1. ห้ามนำข้อความของแต่ละสัปดาห์มาต่อกันด้วยเครื่องหมาย "|" ให้ "ยุบรวมเรื่องเดียวกันที่อัปเดตซ้ำข้ามสัปดาห์" โดยยึดสถานะล่าสุดเป็นหลัก และตัดคำฟุ่มเฟือย/คำเชื่อมยาวๆ ออก
2. ในช่อง "issuesAndRisks": หากสัปดาห์เก่าเคยระบุว่า "ไม่มีปัญหา/หน้างานปกติ" แต่สัปดาห์ถัดมามีปัญหาหรือความเสี่ยง ให้ "ตัดข้อความไม่มีปัญหาของสัปดาห์เก่าทิ้งไปเลย" แสดงเฉพาะปัญหาหรือความเสี่ยงที่เกิดขึ้นจริง
3. เขียนเป็นข้อสั้นๆ (ขึ้นต้นแต่ละข้อด้วย "• ") หัวข้อละ 2-3 ข้อ จบประโยคสมบูรณ์ ห้ามตัดจบด้วย "..." และสรุปให้กระชับอยู่ในช่วง 200-260 ตัวอักษรต่อช่อง โดยยังเก็บตัวเลขสำคัญ ชื่อสินค้า คู่แข่ง และกำหนดการสำคัญไว้ครบถ้วน
4. ค่า "riskLevel" ต้องตอบเป็นภาษาอังกฤษคำใดคำหนึ่งเท่านั้น คือ "Low" หรือ "Medium" หรือ "High"

ตอบกลับเป็น JSON Object บริสุทธิ์เท่านั้น ตามโครงสร้างนี้:
{
  "contractor": "รายชื่อบริษัทผู้รับเหมาทั้งหมดที่เกี่ยวข้อง (คั่นด้วยเครื่องหมายจุลภาค)",
  "visitDate": "ระบุวันที่เข้าตรวจทั้งหมดทุกวันเรียงตามลำดับ คั่นด้วยเครื่องหมายจุลภาค ห้ามย่อเป็นช่วงวันที่",
  "siteProgress": "สรุปความคืบหน้าหน้างานและการใช้งานสินค้าล่าสุด (เป็น • Bullet สั้นกระชับ จบความสมบูรณ์ ~220-260 ตัวอักษร)",
  "materialForecast": "สรุปแผนเรียกสินค้าและปริมาณที่ต้องเข้าหน้างาน (เป็น • Bullet สั้นกระชับ จบความสมบูรณ์ ~200-250 ตัวอักษร)",
  "issuesAndRisks": "สรุปปัญหาและความเสี่ยงหน้างานที่ยังค้างอยู่ (หากไม่มีเลยให้ระบุ • หน้างานดำเนินไปตามแผนงานปกติ ~200-240 ตัวอักษร)",
  "nextWeekActions": "สรุปสิ่งที่ต้องติดตามต่อ (เป็น • Bullet สั้นกระชับ จบความสมบูรณ์ ~200-240 ตัวอักษร)",
  "riskLevel": "Low"
}

ข้อมูลรายงานย่อยของโครงการ (เรียงจากเก่าไปล่าสุด):
${rawReportsText}`;

  try {
    const parsed = await callExecutiveGeminiJson(apiKey, promptText, 22000);

    const rawRisk = String(parsed.riskLevel || '').trim().toLowerCase();
    let finalRisk = 'Low';
    if (rawRisk.includes('high') || rawRisk.includes('วิกฤต')) finalRisk = 'High';
    else if (rawRisk.includes('med') || rawRisk.includes('เฝ้าระวัง')) finalRisk = 'Medium';

    return {
      projectId: group.projectId || '-',
      projectName: group.projectName,
      contractor: String(parsed.contractor || '-').trim(),
      visitDate: allVisitDatesStr || String(parsed.visitDate || '-').trim(),
      siteProgress: String(parsed.siteProgress || '-').trim(),
      materialForecast: String(parsed.materialForecast || '-').trim(),
      issuesAndRisks: String(parsed.issuesAndRisks || '-').trim(),
      nextWeekActions: String(parsed.nextWeekActions || '-').trim(),
      riskLevel: finalRisk,
      images: combinedImages,
      imageData: combinedImages.length > 0 ? combinedImages[0].base64Data : '',
      mimeType: combinedImages.length > 0 ? combinedImages[0].mimeType : ''
    };
  } catch (err) {
    console.error(`AI summarization fallback for project ${group.projectName}:`, err);
    const uniqueValues = (arr) => Array.from(new Set(arr.map(x => String(x || '').trim()).filter(x => x && x !== '-')));
    const contractors = uniqueValues(sortedItems.map(it => it.contractor));
    const progressList = uniqueValues(sortedItems.map(it => it.siteProgress));
    const forecastList = uniqueValues(sortedItems.map(it => it.materialForecast));
    let issuesList = uniqueValues(sortedItems.map(it => it.issuesAndRisks));
    if (issuesList.length > 1) {
      const nonNormalIssues = issuesList.filter(txt => !txt.includes('หน้างานดำเนินไปตามแผนงานปกติ'));
      if (nonNormalIssues.length > 0) issuesList = nonNormalIssues;
    }
    const actionsList = uniqueValues(sortedItems.map(it => it.nextWeekActions));

    let highestRisk = 'Low';
    if (sortedItems.some(it => it.riskLevel === 'High')) highestRisk = 'High';
    else if (sortedItems.some(it => it.riskLevel === 'Medium')) highestRisk = 'Medium';

    return {
      projectId: group.projectId || '-',
      projectName: group.projectName,
      contractor: contractors.join(', ') || '-',
      visitDate: allVisitDatesStr || '-',
      siteProgress: progressList.join('\n• ') ? (progressList.length > 1 ? `• ${progressList.join('\n• ')}` : progressList[0]) : '-',
      materialForecast: forecastList.join('\n• ') ? (forecastList.length > 1 ? `• ${forecastList.join('\n• ')}` : forecastList[0]) : '-',
      issuesAndRisks: issuesList.join('\n• ') ? (issuesList.length > 1 ? `• ${issuesList.join('\n• ')}` : issuesList[0]) : '-',
      nextWeekActions: actionsList.join('\n• ') ? (actionsList.length > 1 ? `• ${actionsList.join('\n• ')}` : actionsList[0]) : '-',
      riskLevel: highestRisk,
      images: combinedImages,
      imageData: combinedImages.length > 0 ? combinedImages[0].base64Data : '',
      mimeType: combinedImages.length > 0 ? combinedImages[0].mimeType : ''
    };
  }
}

function extractFallbackProductsForProject(projectId, projectName, combinedText) {
  const knownRules = [
    { label: 'ShinkoLite', regex: /shinkolite|ชินโคไลท์|อะคริลิค/i },
    { label: 'SCG Roof Truss', regex: /roof\s*truss|โครงหลังคา|โครงเหล็กหลังคา/i },
    { label: 'Metal Sheet', regex: /metal\s*sheet|เมทัลชีท|หลังคาเหล็ก|standing\s*seam|snaplock|snap\s*lock/i },
    { label: 'คอนกรีต CPAC (Slipform)', regex: /slipform|สลิปฟอร์ม/i },
    { label: 'คอนกรีต CPAC (Post-Tension)', regex: /post[\s\-]*tension|โพสต์เทนชั่น|พื้นโพสต์|post\s*plus/i },
    { label: 'คอนกรีต CPAC', regex: /cpac|ซีแพค|คอนกรีต|เทคอนกรีต/i },
    { label: 'Silo Mortar / เครื่องพ่น', regex: /silo\s*mortar|mortar|มอร์ตาร์|ปูนฉาบ|เครื่องพ่น|ไซโล/i },
    { label: 'อิฐบล็อก Fast Brick', regex: /fast\s*brick|ฟาสต์บริค|อิฐมวลเบา|อิฐบล็อก/i },
    { label: 'Smartboard / ผนัง-ฝ้า', regex: /smartboard|สมาร์ทบอร์ด|ไม้ฝา|เชิงชาย/i },
    { label: 'รั้วสำเร็จรูป SCG', regex: /classic\s*smart|maid\s*fence|mesh\s*fence|รั้วสำเร็จรูป/i }
  ];

  const rawSentences = String(combinedText || '')
    .split(/[\n•|]+/)
    .map(s => formatReadableThaiClause(s, 180))
    .filter(s => s && s !== '-' && !s.includes('หน้างานดำเนินไปตามแผนงานปกติ'));

  const sentences = Array.from(new Set(rawSentences));

  const matchedProducts = [];
  const sentenceToProductsMap = new Map();

  knownRules.forEach(rule => {
    if (!rule.regex.test(combinedText)) return;

    if (rule.label === 'คอนกรีต CPAC' && matchedProducts.some(p => p.startsWith('คอนกรีต CPAC ('))) {
      return;
    }

    matchedProducts.push(rule.label);
    const matchedSentence = sentences.find(s => rule.regex.test(s)) || sentences[0] || 'ติดตามความคืบหน้าและแผนเรียกสินค้าตามกำหนด';
    const readableSummary = formatReadableThaiClause(matchedSentence, 155);

    if (!sentenceToProductsMap.has(readableSummary)) {
      sentenceToProductsMap.set(readableSummary, []);
    }
    sentenceToProductsMap.get(readableSummary).push(rule.label);
  });

  if (matchedProducts.length === 0 && typeof projectsMapGlobal === 'object' && projectsMapGlobal) {
    const pObj = Object.values(projectsMapGlobal).find(
      p => (projectId && p.id === projectId) || (projectName && p.name === projectName)
    );
    if (pObj && pObj.productDetails) {
      const topProds = Object.keys(pObj.productDetails).slice(0, 3);
      if (topProds.length > 0) {
        const primaryNote = sentences[0] ? formatReadableThaiClause(sentences[0], 155) : 'อัปเดตความคืบหน้าและติดตามแผนเรียกสินค้า';
        return {
          productsText: topProds.map(p => `• ${p}`).join('\n'),
          summaryText: `• ${topProds.join(' / ')}: ${primaryNote}`
        };
      }
    }
  }

  if (matchedProducts.length === 0) {
    const fallbackNote = sentences.slice(0, 2).map(s => formatReadableThaiClause(s, 120)).join(' — ') || 'อัปเดตความคืบหน้าหน้างาน';
    return {
      productsText: '• สินค้าโครงการ (ทั่วไป)',
      summaryText: `• ${fallbackNote}`
    };
  }

  const summaryBullets = [];
  sentenceToProductsMap.forEach((prodLabels, summaryText) => {
    const combinedLabel = prodLabels.join(' / ');
    summaryBullets.push(`• ${combinedLabel}: ${summaryText}`);
  });

  return {
    productsText: matchedProducts.map(p => `• ${p}`).join('\n'),
    summaryText: summaryBullets.join('\n')
  };
}

function collectOnePageGalleryPhotos(visits) {
  const groups = groupVisitsByProjectForPptx(visits);
  const perProjectQueues = [];
  const seenFingerprints = new Set();

  groups.forEach(group => {
    const projPhotos = [];
    const sortedItems = [...group.items].sort(
      (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );

    sortedItems.forEach(item => {
      const imgs = (Array.isArray(item.images) && item.images.length > 0)
        ? item.images
        : (item.imageData ? [{ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg', isCover: false }] : []);

      imgs.forEach(imgObj => {
        if (!imgObj || !imgObj.base64Data) return;
        const cleanB64 = String(imgObj.base64Data).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const fingerprint = `${cleanB64.length}_${cleanB64.slice(0, 64)}`;
        if (!seenFingerprints.has(fingerprint)) {
          seenFingerprints.add(fingerprint);
          projPhotos.push({
            base64Data: cleanB64,
            mimeType: imgObj.mimeType || 'image/jpeg',
            isCover: Boolean(imgObj.isCover),
            projectName: group.projectName,
            projectId: group.projectId || '',
            visitDate: item.visitDate || ''
          });
        }
      });
    });

    projPhotos.sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));

    if (projPhotos.length > 0) {
      perProjectQueues.push(projPhotos);
    }
  });

  perProjectQueues.sort((qA, qB) => (qB[0]?.isCover ? 1 : 0) - (qA[0]?.isCover ? 1 : 0));

  const selectedPhotos = [];
  let round = 0;
  while (selectedPhotos.length < 3 && perProjectQueues.some(q => q.length > round)) {
    for (let i = 0; i < perProjectQueues.length && selectedPhotos.length < 3; i++) {
      if (perProjectQueues[i][round]) {
        selectedPhotos.push(perProjectQueues[i][round]);
      }
    }
    round++;
  }

  return selectedPhotos;
}

function countSoldScgProductsInSelectedProjects(groups) {
  const soldProductsSet = new Set();

  if (Array.isArray(matchedDealerList) && matchedDealerList.length > 0) {
    matchedDealerList.forEach(item => {
      if (!item) return;
      if (!isProjectSelectedForPptx(item.projectId, item.projectName)) return;
      if (typeof isDealerItemInMasterMonthRange === 'function' && !isDealerItemInMasterMonthRange(item)) return;

      const hasSales = (item.actual || 0) > 0 || (item.netAmount || 0) > 0;
      const prodLabel = String(item.productGroup || '').trim();
      if (hasSales && prodLabel && prodLabel !== '-') {
        soldProductsSet.add(prodLabel);
      }
    });
  }

  if (Array.isArray(projectList) && projectList.length > 0) {
    projectList.forEach(p => {
      if (!p) return;
      if (!isProjectSelectedForPptx(p.id, p.name, p.key)) return;
      if (Array.isArray(p.boughtProducts)) {
        p.boughtProducts.forEach(prodName => {
          const clean = String(prodName || '').trim();
          if (clean && clean !== '-') {
            soldProductsSet.add(clean);
          }
        });
      }
    });
  }

  if (soldProductsSet.size === 0 && Array.isArray(groups)) {
    groups.forEach(g => {
      const combined = g.items
        .map(it => `${it.siteProgress || ''} ${it.materialForecast || ''}`)
        .join('\n');
      if (/shinkolite|ชินโคไลท์/i.test(combined)) soldProductsSet.add('ShinkoLite');
      if (/roof\s*truss|โครงหลังคา/i.test(combined)) soldProductsSet.add('SCG Roof Truss');
      if (/metal\s*sheet|เมทัลชีท/i.test(combined)) soldProductsSet.add('Metal Sheet');
      if (/slipform/i.test(combined)) soldProductsSet.add('CPAC Slipform');
      if (/post[\s\-]*tension|post\s*plus/i.test(combined)) soldProductsSet.add('CPAC Post-Tension / Post Plus');
      if (/cpac|คอนกรีต/i.test(combined)) soldProductsSet.add('คอนกรีต CPAC');
      if (/mortar|มอร์ตาร์/i.test(combined)) soldProductsSet.add('Silo Mortar');
      if (/fast\s*brick|ฟาสต์บริค/i.test(combined)) soldProductsSet.add('Fast Brick');
    });
  }

  return soldProductsSet.size;
}

async function prepareSiteVisitOnePageSummaryData(visits, statusTextEl, useAiSummary = true) {
  const groups = groupVisitsByProjectForPptx(visits);
  const soldScgProductCount = countSoldScgProductsInSelectedProjects(groups);
  const galleryPhotos = collectOnePageGalleryPhotos(visits);

  const projectSummaries = groups.map(g => {
    const sorted = [...g.items].sort(
      (a, b) => parseVisitDateTimestamp(a.visitDate) - parseVisitDateTimestamp(b.visitDate)
    );

    let risk = 'Low';
    if (sorted.some(it => String(it.riskLevel || '').toLowerCase().includes('high'))) {
      risk = 'High';
    } else if (sorted.some(it => String(it.riskLevel || '').toLowerCase().includes('med'))) {
      risk = 'Medium';
    }

    const combinedProgress = sorted.map(it => it.siteProgress).filter(x => x && x !== '-').join(' | ');
    const combinedForecast = sorted.map(it => it.materialForecast).filter(x => x && x !== '-').join(' | ');
    const combinedIssue = sorted.map(it => it.issuesAndRisks).filter(x => x && x !== '-' && !x.includes('หน้างานดำเนินไปตามแผนงานปกติ')).join(' | ');
    const combinedAction = sorted.map(it => it.nextWeekActions).filter(x => x && x !== '-').join(' | ');

    const allCombinedText = [combinedProgress, combinedForecast, combinedIssue, combinedAction].filter(Boolean).join('\n');
    const fallbackProdInfo = extractFallbackProductsForProject(g.projectId, g.projectName, allCombinedText);

    return {
      projectId: g.projectId || '-',
      projectName: g.projectName,
      visitCount: g.items.length,
      risk,
      productsText: fallbackProdInfo.productsText,
      productSummaryText: fallbackProdInfo.summaryText,
      latestProgress: combinedProgress || '-',
      latestForecast: combinedForecast || '-',
      latestIssue: combinedIssue || 'หน้างานดำเนินไปตามแผนงานปกติ',
      latestAction: combinedAction || '-'
    };
  });

  const riskRank = { High: 0, Medium: 1, Low: 2 };
  projectSummaries.sort((a, b) => (riskRank[a.risk] ?? 2) - (riskRank[b.risk] ?? 2));

  let activeKey = geminiApiKey;
  if (!activeKey && typeof dbGet === 'function') {
    if (!db && typeof initIndexedDB === 'function') await initIndexedDB();
    activeKey = (await dbGet('settings', 'gemini_api_key')) || '';
    geminiApiKey = activeKey;
  }

  let executiveSummary = '';
  let aiSummarized = false;

  if (useAiSummary && activeKey && projectSummaries.length > 0) {
    try {
      if (statusTextEl) {
        statusTextEl.textContent = `กำลังให้ AI (${getSelectedExportAiModelLabel()}) สกัดสินค้าและสรุปสาระสำคัญหน้า One Page...`;
      }

      const digestInput = projectSummaries.map((p, idx) =>
        `[โครงการที่ ${idx + 1}] projectKey="${p.projectId !== '-' ? p.projectId : p.projectName}" | ชื่อโครงการ: ${p.projectName} (${p.projectId})\n` +
        `   - ความคืบหน้า & สินค้า: ${p.latestProgress}\n` +
        `   - แผนเรียกสินค้า: ${p.latestForecast}\n` +
        `   - ปัญหา/ความเสี่ยง: ${p.latestIssue}\n` +
        `   - แผนติดตามต่อ: ${p.latestAction}`
      ).join('\n\n');

      const promptText = `คุณคือผู้จัดการฝ่ายขายโครงการก่อสร้าง (SCG B2B Sales) จงวิเคราะห์รายงานการเข้าเยี่ยมหน้างาน (Site Visit) ทั้งหมดจำนวน ${projectSummaries.length} โครงการ เพื่อจัดทำตารางสรุปรายโครงการและสินค้าสำหรับสไลด์ผู้บริหารหน้าเดียว (Executive One-Page Summary)

กติกาการเขียนสำคัญมาก (ต้องทำตามทุกข้อ):
1. ห้ามตัดประโยคกลางคำ และห้ามลงท้ายด้วย "..." เด็ดขาด ทุกข้อต้องเขียนเป็นประโยคภาษาไทยที่กระชับ จบความสมบูรณ์ และผู้บริหารอ่านเข้าใจทันที
2. ห้ามเขียนข้อความซ้ำกันระหว่างสินค้าในโครงการเดียวกัน หากสินค้าหลายตัวมีสถานะหรือแผนงานร่วมกัน ให้ยุบรวมเป็น 1 ข้อ เช่น "• คอนกรีต CPAC / มอร์ตาร์ / อิฐบล็อก: รอเริ่มงานโครงสร้าง Q2/2026"
3. แต่ละโครงการในช่อง "productSummaries" ให้เขียนสั้น กระชับ ตรงประเด็น (1-2 ข้อ หรือไม่เกิน 3 ข้อ ความยาวรวมประมาณ 90-150 ตัวอักษรต่อโครงการ) โดยคงตัวเลข กำหนดการ และประเด็นสำคัญไว้ครบถ้วน
4. ใช้ชื่อสินค้าให้ถูกต้องตาม SCG (เช่น SCG Roof Truss, ShinkoLite, Metal Sheet, คอนกรีต CPAC, Silo Mortar, Fast Brick)

5. เพิ่มฟิลด์ "executiveSummary" สรุปภาพรวมผู้บริหาร 2-3 ประโยคกระชับ (ความยาวไม่เกิน 260 ตัวอักษร) ครอบคลุมภาพรวมความคืบหน้าหน้างาน สินค้าหลักที่มีโอกาส/กำลังส่งมอบ และประเด็นเสี่ยงหรือสิ่งที่ต้องเร่งติดตามสูงสุด

ตอบกลับเป็น JSON Object บริสุทธิ์เท่านั้น ตามโครงสร้างนี้:
{
  "executiveSummary": "สรุปภาพรวมผู้บริหาร 2-3 ประโยคกระชับ จบความสมบูรณ์ ไม่ตัดคำ",
  "projects": [
    {
      "projectKey": "P000...",
      "relatedProducts": "• สินค้า A\\n• สินค้า B",
      "productSummaries": "• สินค้า A: สรุปความคืบหน้าและกำหนดการให้จบประโยคสมบูรณ์\\n• สินค้า B: สรุปสถานะและสิ่งที่ต้องติดตามให้จบประโยคสมบูรณ์"
    }
  ]
}

ข้อมูลรายงานทั้ง ${projectSummaries.length} โครงการ:
${digestInput}`;

      const parsed = await callExecutiveGeminiJson(activeKey, promptText, 30000);
      if (parsed) {
        aiSummarized = true;
        if (parsed.executiveSummary && String(parsed.executiveSummary).trim()) {
          executiveSummary = String(parsed.executiveSummary)
            .replace(/\.\.\.+$/gm, '')
            .trim();
        }
        if (Array.isArray(parsed.projects)) {
          parsed.projects.forEach((aiProj, idx) => {
            const k = String(aiProj.projectKey || '').trim();
            const target = projectSummaries.find(
              ps => (k && (ps.projectId === k || ps.projectName === k))
            ) || projectSummaries[idx];

            if (target) {
              if (aiProj.relatedProducts && String(aiProj.relatedProducts).trim()) {
                target.productsText = String(aiProj.relatedProducts).trim();
              }
              if (aiProj.productSummaries && String(aiProj.productSummaries).trim()) {
                target.productSummaryText = String(aiProj.productSummaries)
                  .replace(/\.\.\.+$/gm, '')
                  .trim();
              }
            }
          });
        }
      }
    } catch (err) {
      console.warn('Executive One-Page AI summary fallback used:', err);
    }
  }

  return {
    totalProjects: projectSummaries.length,
    soldScgProductCount,
    totalVisits: visits.length,
    executiveSummary,
    aiSummarized,
    projectSummaries,
    galleryPhotos
  };
}

function addSiteVisitOnePageSummarySlide(pptx, onePageData) {
  if (!onePageData) return;

  const slide = pptx.addSlide();
  const meta = getCurrentFilterMetadataText();

  addSlideHeaderBar(
    slide,
    pptx,
    'EXECUTIVE ONE-PAGE',
    PPTX_THEME.sky,
    'สรุปภาพรวมการเข้าเยี่ยมหน้างาน (Site Visit Summary)',
    `ขอบเขต: ${meta.projLabel}   |   สรุปแยกตามโครงการ กลุ่มสินค้า และภาพถ่ายไฮไลต์`
  );

  const kpiCards = [
    {
      label: 'โครงการที่เข้าดูแล (On-board)',
      value: `${onePageData.totalProjects} โครงการ`,
      sub: 'จำนวนโครงการที่มีรายงานหน้างาน',
      accent: PPTX_THEME.sky
    },
    {
      label: 'กลุ่มสินค้า SCG ที่มียอดขายจริง',
      value: `${onePageData.soldScgProductCount} กลุ่มสินค้า`,
      sub: 'เกิดยอดขายจริง (Actual) ในขอบเขตที่เลือก',
      accent: PPTX_THEME.emerald
    },
    {
      label: 'จำนวนการเข้า Site ให้บริการ',
      value: `${onePageData.totalVisits} ครั้ง`,
      sub: 'จำนวนรอบการเข้าตรวจและติดตามหน้างาน',
      accent: PPTX_THEME.indigo
    }
  ];

  const cardW = 4.02;
  const gap = 0.185;
  kpiCards.forEach((c, idx) => {
    const xPos = 0.45 + idx * (cardW + gap);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: xPos, y: 1.06, w: cardW, h: 1.04,
      fill: { color: PPTX_THEME.white },
      line: { color: PPTX_THEME.borderLight, width: 1 }
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: xPos, y: 1.06, w: cardW, h: 0.055,
      fill: { color: c.accent }
    });
    slide.addText(c.label, {
      x: xPos + 0.16, y: 1.15, w: cardW - 0.32, h: 0.22,
      fontFace: PPTX_THEME.font, fontSize: 9, bold: true, color: PPTX_THEME.slate500
    });
    slide.addText(c.value, {
      x: xPos + 0.16, y: 1.38, w: cardW - 0.32, h: 0.38,
      fontFace: PPTX_THEME.font, fontSize: 16, bold: true, color: PPTX_THEME.navy
    });
    slide.addText(c.sub, {
      x: xPos + 0.16, y: 1.79, w: cardW - 0.32, h: 0.22,
      fontFace: PPTX_THEME.font, fontSize: 8.5, color: PPTX_THEME.slate400
    });
  });

  const hasExecSummary = Boolean(onePageData.executiveSummary && String(onePageData.executiveSummary).trim());
  if (hasExecSummary) {
    const sumY = 2.18;
    const sumH = 0.62;
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.45, y: sumY, w: 12.43, h: sumH,
      fill: { color: 'EEF2FF' },
      line: { color: 'C7D2FE', width: 1 }
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.45, y: sumY, w: 0.08, h: sumH,
      fill: { color: PPTX_THEME.indigo }
    });
    slide.addText([
      { text: '✨ AI Executive Summary: ', options: { bold: true, color: PPTX_THEME.indigo } },
      { text: String(onePageData.executiveSummary).trim(), options: { bold: false, color: PPTX_THEME.slate800 } }
    ], {
      x: 0.63, y: sumY + 0.06, w: 12.12, h: sumH - 0.12,
      fontFace: PPTX_THEME.font, fontSize: 8.8, valign: 'middle'
    });
  }

  const leftX = 0.45;
  const leftW = 8.15;
  const bodyY = hasExecSummary ? 2.88 : 2.24;
  const bodyH = hasExecSummary ? 4.22 : 4.86;

  slide.addShape(pptx.ShapeType.roundRect, {
    x: leftX, y: bodyY, w: leftW, h: bodyH,
    fill: { color: PPTX_THEME.white },
    line: { color: PPTX_THEME.borderLight, width: 1 }
  });

  const aiBadgeSuffix = onePageData.aiSummarized ? '  •  ✨ AI สรุป' : '';
  slide.addText(`สรุปสินค้าที่เกี่ยวข้องและสาระสำคัญรายโครงการ (${onePageData.totalProjects} โครงการ)${aiBadgeSuffix}`, {
    x: leftX + 0.16, y: bodyY + 0.09, w: leftW - 0.32, h: 0.26,
    fontFace: PPTX_THEME.font, fontSize: 10.5, bold: true, color: PPTX_THEME.navy
  });

  const maxVisibleRows = Math.min(onePageData.projectSummaries.length, 9);
  const displayedProjects = onePageData.projectSummaries.slice(0, maxVisibleRows);

  const totalSummaryChars = displayedProjects.reduce(
    (sum, p) => sum + String(p.productSummaryText || '').length,
    0
  );
  let tableFontSize = 8.6;
  if (maxVisibleRows >= 7 || totalSummaryChars > 950) {
    tableFontSize = 7.4;
  } else if (maxVisibleRows >= 5 || totalSummaryChars > 680) {
    tableFontSize = 7.9;
  }

  const tableRows = [
    [
      { text: 'โครงการ', options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'left' } },
      { text: 'สินค้าที่เกี่ยวข้อง', options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.teal, align: 'left' } },
      { text: 'สรุปสาระสำคัญของแต่ละสินค้า', options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'left' } }
    ]
  ];

  displayedProjects.forEach((p, idx) => {
    const rowBg = idx % 2 === 0 ? PPTX_THEME.white : 'F8FAFC';
    const prodBg = idx % 2 === 0 ? 'F0FDFA' : 'E6FFFA';
    const shortName = truncateProjectName20(p.projectName);
    const projCell = p.projectId && p.projectId !== '-' ? `${shortName}\n(${p.projectId})` : shortName;

    tableRows.push([
      { text: projCell, options: { fill: rowBg, bold: true, color: PPTX_THEME.navy, align: 'left' } },
      { text: p.productsText || '-', options: { fill: prodBg, bold: true, color: PPTX_THEME.teal, align: 'left' } },
      { text: p.productSummaryText || '-', options: { fill: rowBg, color: PPTX_THEME.slate800, align: 'left' } }
    ]);
  });

  if (onePageData.projectSummaries.length > maxVisibleRows) {
    const extraCount = onePageData.projectSummaries.length - maxVisibleRows;
    tableRows.push([
      {
        text: `+ อีก ${extraCount} โครงการ (ดูรายละเอียดครบถ้วนในสไลด์ถัดไป)`,
        options: { colspan: 3, fill: 'F1F5F9', italic: true, color: PPTX_THEME.slate600, align: 'center' }
      }
    ]);
  }

  slide.addTable(tableRows, {
    x: leftX + 0.14,
    y: bodyY + 0.40,
    w: leftW - 0.28,
    colW: [1.75, 1.75, 4.37],
    fontFace: PPTX_THEME.font,
    fontSize: tableFontSize,
    border: { type: 'solid', color: PPTX_THEME.borderLight, pt: 0.6 },
    margin: [2.5, 4, 2.5, 4],
    valign: 'top'
  });

  const rightX = 8.78;
  const rightW = 4.10;
  const photos = Array.isArray(onePageData.galleryPhotos) ? onePageData.galleryPhotos.slice(0, 3) : [];

  slide.addShape(pptx.ShapeType.roundRect, {
    x: rightX, y: bodyY, w: rightW, h: bodyH,
    fill: { color: PPTX_THEME.white },
    line: { color: PPTX_THEME.borderLight, width: 1 }
  });

  slide.addText(
    photos.length > 0 ? `ภาพถ่ายหน้างานไฮไลต์ (${photos.length} ภาพ)` : 'ภาพถ่ายหน้างาน',
    {
      x: rightX + 0.15, y: bodyY + 0.09, w: rightW - 0.30, h: 0.26,
      fontFace: PPTX_THEME.font, fontSize: 10, bold: true, color: PPTX_THEME.navy
    }
  );

  const innerX = rightX + 0.14;
  const innerY = bodyY + 0.39;
  const innerW = rightW - 0.28;
  const innerH = bodyH - 0.52;

  if (photos.length === 0) {
    slide.addShape(pptx.ShapeType.roundRect, {
      x: innerX, y: innerY, w: innerW, h: innerH,
      fill: { color: PPTX_THEME.canvasBg },
      line: { color: PPTX_THEME.borderMed, width: 1, dashType: 'dash' }
    });
    slide.addText('ยังไม่มีรูปถ่ายหน้างานแนบในรายการที่เลือก', {
      x: innerX, y: innerY, w: innerW, h: innerH,
      fontFace: PPTX_THEME.font, fontSize: 9.5, color: PPTX_THEME.slate400, align: 'center', valign: 'middle'
    });
  } else {
    const slotCount = photos.length;
    const slotGap = 0.10;
    const slotH = (innerH - slotGap * (slotCount - 1)) / slotCount;
    const captionH = 0.23;

    photos.forEach((photoObj, pIdx) => {
      const slotY = innerY + pIdx * (slotH + slotGap);

      slide.addShape(pptx.ShapeType.roundRect, {
        x: innerX, y: slotY, w: innerW, h: slotH,
        fill: { color: PPTX_THEME.canvasBg },
        line: { color: PPTX_THEME.borderLight, width: 0.8 }
      });

      const imgH = Math.max(0.45, slotH - captionH - 0.04);
      addFormattedSitePhoto(slide, photoObj, innerX + 0.04, slotY + 0.03, innerW - 0.08, imgH);

      const shortProj = truncateProjectName20(photoObj.projectName || 'หน้างาน');
      slide.addShape(pptx.ShapeType.rect, {
        x: innerX, y: slotY + slotH - captionH, w: innerW, h: captionH,
        fill: { color: PPTX_THEME.navy }
      });
      slide.addText(`${pIdx + 1}. ${shortProj}`, {
        x: innerX + 0.08, y: slotY + slotH - captionH, w: innerW - 0.16, h: captionH,
        fontFace: PPTX_THEME.font, fontSize: 8, bold: true, color: PPTX_THEME.white, align: 'left', valign: 'middle'
      });
    });
  }

  addSlideFooter(slide, pptx, 'Executive Site Visit One-Page Summary');
}

function getSelectElementOptionText(selectId) {
  const el = document.getElementById(selectId);
  if (!el || el.selectedIndex < 0 || !el.options[el.selectedIndex]) return '';
  return String(el.options[el.selectedIndex].text || '').trim();
}

function getForecastActualFilterNote() {
  let note = '';
  if (typeof forecastOnlyDealerActual !== 'undefined' && forecastOnlyDealerActual) {
    const manualAddedCount = (typeof manualAddedForecastProducts !== 'undefined' && manualAddedForecastProducts)
      ? Array.from(manualAddedForecastProducts).filter(p => selectedForecastProducts && selectedForecastProducts.has(p)).length
      : 0;
    note += manualAddedCount > 0
      ? ` | กรองสินค้าที่มี Actual (Dealer) + เพิ่มเอง ${manualAddedCount} รายการ`
      : ' | กรองเฉพาะสินค้าที่มี Actual (Dealer)';
  }
  if (typeof excludedForecastProjectProducts !== 'undefined' && excludedForecastProjectProducts && excludedForecastProjectProducts.size > 0) {
    note += ` | ตัดออกเฉพาะโครงการ ${excludedForecastProjectProducts.size} รายการ`;
  }
  return note;
}

/**
 * สร้างชุดข้อมูลแผนผังพอร์ตโครงการ (Portfolio Quadrant)
 * - แกน X = จำนวนกลุ่มสินค้าที่ซื้อจริง (Cross-sell Breadth)
 * - แกน Y = อัตราความสำเร็จ (% Realized)
 * - ขนาดฟอง (r) = แปรผันตามมูลค่าโอกาส (Ropp)
 */
function buildPortfolioQuadrantDataForExport() {
  if (!Array.isArray(projectList) || projectList.length === 0) return null;

  const filtered = projectList.filter(p => {
    if (!isProjectSelectedForPptx(p.id, p.name, p.key)) return false;
    return (p.totalRopp > 0 || p.totalAct > 0);
  });

  if (filtered.length === 0) return null;

  const topPortfolio = [...filtered]
    .sort((a, b) => (b.totalRopp + b.totalAct) - (a.totalRopp + a.totalAct))
    .slice(0, 35);

  const unitSuffix = getUnitSuffix();
  const avgRopp = topPortfolio.length > 0
    ? topPortfolio.reduce((s, p) => s + (p.totalRopp || 0), 0) / topPortfolio.length
    : 0;
  const maxRopp = topPortfolio.reduce((m, p) => Math.max(m, p.totalRopp || 0), 0);
  const maxProdCount = topPortfolio.reduce((m, p) => Math.max(m, Array.isArray(p.boughtProducts) ? p.boughtProducts.length : 0), 0);

  const starPoints = [];
  const pushPoints = [];
  const monitorPoints = [];
  let pushTotalGap = 0;

  topPortfolio.forEach(p => {
    const prodCount = Array.isArray(p.boughtProducts) ? p.boughtProducts.length : 0;
    const roppVal = p.totalRopp || 0;
    const rateVal = Number(p.rate || 0);
    const cappedRate = Math.min(150, Number(rateVal.toFixed(1)));
    const gapVal = p.remainingGap !== undefined ? p.remainingGap : Math.max(0, roppVal - (p.totalAct || 0));
    const bubbleRadius = maxRopp > 0
      ? Math.max(6, Math.min(26, 6 + Math.sqrt(roppVal / maxRopp) * 20))
      : 8;

    const pt = {
      x: prodCount,
      y: cappedRate,
      r: Number(bubbleRadius.toFixed(1)),
      meta: {
        id: p.id || '-',
        name: p.name || 'ไม่ระบุชื่อโครงการ',
        ropp: roppVal,
        act: p.totalAct || 0,
        gap: gapVal,
        rate: rateVal,
        prodCount: prodCount
      }
    };

    if (rateVal >= 50) {
      starPoints.push(pt);
    } else if (roppVal >= avgRopp) {
      pushPoints.push(pt);
      pushTotalGap += gapVal;
    } else {
      monitorPoints.push(pt);
    }
  });

  const insightText = `พอร์ต Top ${topPortfolio.length} โครงการ: กลุ่มผลงานดี (Realized ≥ 50%) ${starPoints.length} โครงการ  |  กลุ่มเป้าหมายเร่งปิดการขาย (ฟองใหญ่ Ropp สูง) ${pushPoints.length} โครงการ (โอกาสคงเหลือรวม ${formatNumber(pushTotalGap)} ${unitSuffix})`;

  return {
    unitSuffix,
    avgRopp,
    maxRopp,
    maxProdCount,
    totalCount: topPortfolio.length,
    starPoints,
    pushPoints,
    monitorPoints,
    insightText
  };
}

function collectAvailableChartConfigs() {
  const dealerUnitText = getUnitSuffix();
  const forecastUnitText = typeof getForecastUnitSuffix === 'function' ? getForecastUnitSuffix() : getUnitSuffix();
  const hasParsedRows = Array.isArray(parsedDataRowsGlobal) && parsedDataRowsGlobal.length > 0;
  const hasForecastMonths = Array.isArray(availableForecastMonths) && availableForecastMonths.length > 0;
  const hasPortfolioData = Boolean(buildPortfolioQuadrantDataForExport());
  const hasProjectMapData = typeof buildProjectMapDataForExport === 'function' && Boolean(buildProjectMapDataForExport());

  const dStartLabel = getSelectElementOptionText('dealerCompStartMonthSelect');
  const dEndLabel = getSelectElementOptionText('dealerCompEndMonthSelect');
  const dealerPeriodSuffix = (dStartLabel && dEndLabel)
    ? ` | ช่วงเวลา: ${dStartLabel === dEndLabel ? dStartLabel : `${dStartLabel} - ${dEndLabel}`}`
    : '';

  const dSubStartLabel = getSelectElementOptionText('dealerSubChartsStartMonthSelect');
  const dSubEndLabel = getSelectElementOptionText('dealerSubChartsEndMonthSelect');
  const dealerSubPeriodSuffix = (dSubStartLabel && dSubEndLabel)
    ? ` | ช่วงเวลา: ${dSubStartLabel === dSubEndLabel ? dSubStartLabel : `${dSubStartLabel} - ${dSubEndLabel}`}`
    : dealerPeriodSuffix;

  const fStartLabel = getSelectElementOptionText('forecastStartSelect');
  const fEndLabel = getSelectElementOptionText('forecastEndSelect');
  const forecastRangeSuffix = (fStartLabel && fEndLabel)
    ? ` | ช่วงเวลา: ${fStartLabel === fEndLabel ? fStartLabel : `${fStartLabel} - ${fEndLabel}`}`
    : '';

  const fSingleLabel = getSelectElementOptionText('forecastProjectSingleMonthSelect');
  const fProjEndLabel = getSelectElementOptionText('forecastProjectEndMonthSelect');
  const forecastSingleSuffix = (fSingleLabel && fProjEndLabel && fSingleLabel !== fProjEndLabel)
    ? ` | เทียบช่วงเวลา: ${fSingleLabel} - ${fProjEndLabel}`
    : (fSingleLabel ? ` | เดือนที่ดู: ${fSingleLabel}` : '');
  const actualFilterNote = getForecastActualFilterNote();

  const candidates = [
    {
      id: 'projectLocationMap',
      available: hasProjectMapData,
      title: `แผนที่ตำแหน่งและสถานะโครงการ (Project Location Map) (${dealerUnitText})`,
      subtitle: 'แสดงพิกัดโครงการที่ปักหมุด • สีหมุดตามสถานะผลงาน • ขนาดวงกลมตามมูลค่าโอกาส (Ropp)',
      category: 'Project Map'
    },
    {
      id: 'dealerCompMonthlyChart',
      available: hasParsedRows && Array.isArray(allMonthHeadersGlobal) && allMonthHeadersGlobal.length > 0,
      title: `Ropp vs Dealer Actual & % Realized รายเดือน (${dealerUnitText})`,
      subtitle: `เปรียบเทียบโอกาสขาย (Ropp) กับยอดขายจริง (Actual) พร้อมเส้นอัตราความสำเร็จ (% Realized)${dealerPeriodSuffix}`,
      category: 'Actual Performance'
    },
    {
      id: 'dealerCompProjectChart',
      available: hasParsedRows,
      title: `Ropp vs Dealer Actual ใน Top 10 โครงการ (${dealerUnitText})`,
      subtitle: `เปรียบเทียบโอกาสและยอดขายจริงรายโครงการสูงสุด 10 อันดับ${dealerSubPeriodSuffix}`,
      category: 'Actual Performance'
    },
    {
      id: 'dealerCompProductChart',
      available: hasParsedRows,
      title: `Ropp vs Dealer Actual รายกลุ่มสินค้า (${dealerUnitText})`,
      subtitle: `เปรียบเทียบโอกาสและยอดขายจริงแยกตามกลุ่มสินค้าหลัก${dealerSubPeriodSuffix}`,
      category: 'Actual Performance'
    },
    {
      id: 'forecastProductChart',
      available: hasParsedRows && hasForecastMonths,
      title: `คาดการณ์ยอดขายล่วงหน้า รายกลุ่มสินค้า (${forecastUnitText})`,
      subtitle: `แผนโอกาสขายล่วงหน้า (Sales Forecast) แยกตามกลุ่มสินค้า${forecastRangeSuffix}${actualFilterNote}`,
      category: 'Sales Forecast'
    },
    {
      id: 'forecastProjectChart',
      available: hasParsedRows && hasForecastMonths,
      title: `คาดการณ์ยอดขายล่วงหน้า รายโครงการ (${forecastUnitText})`,
      subtitle: `สัดส่วนกลุ่มสินค้าที่คาดการณ์ล่วงหน้าในแต่ละโครงการ${forecastSingleSuffix}${actualFilterNote}`,
      category: 'Sales Forecast'
    }
  ];

  return candidates.filter(cfg => cfg.available);
}

function computeForecastMatrixForPptx() {
  if (!Array.isArray(parsedDataRowsGlobal) || parsedDataRowsGlobal.length === 0) return null;
  if (!Array.isArray(availableForecastMonths) || availableForecastMonths.length === 0) return null;

  const activeMatrixMode = typeof matrixDisplayMode !== 'undefined' ? matrixDisplayMode : displayMode;
  const mMonth = document.getElementById('matrixMonthSelect');
  const rawIdx = mMonth ? parseInt(mMonth.value, 10) : NaN;
  const selectedMonthIdx = !Number.isNaN(rawIdx) ? rawIdx : 0;
  const targetMonth = availableForecastMonths[selectedMonthIdx];
  if (!targetMonth) return null;

  const matrix = {};
  const projectTotals = {};
  const productTotals = {};
  const projectMeta = {};
  let grandTotal = 0;

  parsedDataRowsGlobal.forEach(row => {
    const projectCode = (row[0] || '').trim();
    const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
    const projectKey = projectCode || projectName;

    if (!isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;

    const productGroup = (row[4] || 'อื่นๆ').trim();
    if (!isProductSelectedForForecastPptx(productGroup)) return;
    if (typeof isForecastProjectProductExcluded === 'function' && isForecastProjectProductExcluded(projectCode, projectName, productGroup)) return;

    const unitPrice = getUnitPrice(productGroup);
    const fUnit = parseNum(row[targetMonth.roppCol]);
    const fVal = activeMatrixMode === 'baht' ? (fUnit * unitPrice) : fUnit;

    if (fVal > 0) {
      if (!matrix[projectKey]) {
        matrix[projectKey] = {};
        projectTotals[projectKey] = 0;
        projectMeta[projectKey] = { code: projectCode, name: projectName };
      }
      matrix[projectKey][productGroup] = (matrix[projectKey][productGroup] || 0) + fVal;
      projectTotals[projectKey] += fVal;
      productTotals[productGroup] = (productTotals[productGroup] || 0) + fVal;
      grandTotal += fVal;
    }
  });

  const activeProducts = Object.entries(productTotals)
    .filter(e => e[1] > 0)
    .sort((a, b) => b[1] - a[1])
    .map(e => e[0]);

  const activeProjects = Object.entries(projectTotals)
    .filter(e => e[1] > 0)
    .sort((a, b) => b[1] - a[1])
    .map(e => ({
      key: e[0],
      code: projectMeta[e[0]].code,
      name: projectMeta[e[0]].name,
      total: e[1]
    }));

  if (activeProjects.length === 0 || activeProducts.length === 0) return null;

  return {
    monthName: targetMonth.monthYear,
    projects: activeProjects,
    products: activeProducts,
    matrix: matrix,
    projectTotals: projectTotals,
    productTotals: productTotals,
    grandTotal: grandTotal
  };
}

function addForecastMatrixSlides(pptx) {
  const matrixData = computeForecastMatrixForPptx();
  if (!matrixData) return;

  const unitText = typeof getMatrixUnitSuffix === 'function' ? getMatrixUnitSuffix() : getUnitSuffix();
  const actualFilterNote = getForecastActualFilterNote();
  const MAX_COLS_PER_SLIDE = 6;
  const MAX_ROWS_PER_SLIDE = 10;

  const colChunks = [];
  for (let c = 0; c < matrixData.products.length; c += MAX_COLS_PER_SLIDE) {
    colChunks.push(matrixData.products.slice(c, c + MAX_COLS_PER_SLIDE));
  }

  const rowChunks = [];
  for (let r = 0; r < matrixData.projects.length; r += MAX_ROWS_PER_SLIDE) {
    rowChunks.push(matrixData.projects.slice(r, r + MAX_ROWS_PER_SLIDE));
  }

  const totalSlides = colChunks.length * rowChunks.length;
  let slideCounter = 0;

  rowChunks.forEach((projSlice) => {
    colChunks.forEach((prodSlice, cPageIdx) => {
      slideCounter++;
      const slide = pptx.addSlide();

      const pageSuffix = totalSlides > 1 ? ` [${slideCounter}/${totalSlides}]` : '';
      const colRangeNote = colChunks.length > 1
        ? ` | แสดงสินค้าที่ ${cPageIdx * MAX_COLS_PER_SLIDE + 1}-${cPageIdx * MAX_COLS_PER_SLIDE + prodSlice.length} จาก ${matrixData.products.length} กลุ่ม`
        : '';

      addSlideHeaderBar(
        slide,
        pptx,
        'FORECAST MATRIX',
        PPTX_THEME.indigo,
        `ตารางคาดการณ์ยอดขายล่วงหน้า — เดือน ${matrixData.monthName} (${unitText})${pageSuffix}`,
        `โครงการ × กลุ่มสินค้าที่มี Forecast (${matrixData.products.length} สินค้า, ${matrixData.projects.length} โครงการ)${colRangeNote}${actualFilterNote}`
      );

      const tableTotalW = 12.43;
      const projColW = 2.95;
      const sumColW = 1.50;
      const remainingW = tableTotalW - projColW - sumColW;
      const singleProdColW = Number((remainingW / prodSlice.length).toFixed(4));
      const colWidths = [projColW, sumColW, ...prodSlice.map(() => singleProdColW)];

      const headerRow = [
        {
          text: 'ชื่อโครงการ / รหัส',
          options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'left' }
        },
        {
          text: `ยอดรวม\n(${unitText})`,
          options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.indigo, align: 'right' }
        },
        ...prodSlice.map(prod => ({
          text: prod,
          options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'right' }
        }))
      ];

      const tableRows = [headerRow];

      projSlice.forEach((p, idx) => {
        const rowBg = idx % 2 === 0 ? PPTX_THEME.white : 'F8FAFC';
        const shortName = truncateProjectName20(p.name);
        const projDisplay = p.code ? `${shortName}\n(${p.code})` : shortName;

        const dataCells = prodSlice.map(prod => {
          const val = (matrixData.matrix[p.key] && matrixData.matrix[p.key][prod]) || 0;
          return {
            text: val > 0 ? formatNumber(val) : '-',
            options: {
              fill: rowBg,
              align: 'right',
              color: val > 0 ? PPTX_THEME.navy : PPTX_THEME.slate400,
              bold: val > 0
            }
          };
        });

        tableRows.push([
          {
            text: projDisplay,
            options: { fill: rowBg, bold: true, color: PPTX_THEME.navy, align: 'left' }
          },
          {
            text: formatNumber(p.total),
            options: { fill: PPTX_THEME.indigoLight, bold: true, color: PPTX_THEME.indigo, align: 'right' }
          },
          ...dataCells
        ]);
      });

      const footerCells = prodSlice.map(prod => {
        const sumVal = matrixData.productTotals[prod] || 0;
        return {
          text: formatNumber(sumVal),
          options: { fill: 'E2E8F0', bold: true, color: PPTX_THEME.navy, align: 'right' }
        };
      });

      tableRows.push([
        {
          text: 'รวมทั้งสิ้น (ทุกโครงการที่เลือก)',
          options: { fill: 'E2E8F0', bold: true, color: PPTX_THEME.navy, align: 'left' }
        },
        {
          text: formatNumber(matrixData.grandTotal),
          options: { fill: 'C7D2FE', bold: true, color: PPTX_THEME.indigo, align: 'right' }
        },
        ...footerCells
      ]);

      slide.addTable(tableRows, {
        x: 0.45,
        y: 1.08,
        w: tableTotalW,
        colW: colWidths,
        fontFace: PPTX_THEME.font,
        fontSize: 8.5,
        border: { type: 'solid', color: PPTX_THEME.borderLight, pt: 0.65 },
        margin: [3, 4, 3, 4],
        valign: 'middle'
      });

      addSlideFooter(slide, pptx, `Forecast Matrix — ${matrixData.monthName}`);
    });
  });
}

/**
 * สร้างภาพ PNG ความละเอียดสูง (1400x600) จาก Chart.js พร้อม Executive Insight Summary
 */
function renderOffscreenChartPngForSelectedProjects(chartId) {
  if (!parsedDataRowsGlobal || parsedDataRowsGlobal.length === 0) return null;
  if (typeof Chart === 'undefined') return null;

  const unitSuffix = getUnitSuffix();
  const activeForecastMode = typeof forecastDisplayMode !== 'undefined' ? forecastDisplayMode : displayMode;
  const forecastUnitSuffix = typeof getForecastUnitSuffix === 'function' ? getForecastUnitSuffix() : getUnitSuffix();
  let chartConfig = null;
  let insightText = '';

  const commonGridOpt = { color: '#f1f5f9', drawBorder: false };

  if (chartId === 'portfolioBubbleChart') {
    const pq = buildPortfolioQuadrantDataForExport();
    if (!pq) return null;
    insightText = pq.insightText;

    const bubbleLabelPlugin = {
      id: 'pptxBubbleLabels',
      afterDatasetsDraw(chart) {
        const ctx = chart.ctx;
        ctx.save();
        ctx.font = 'bold 11px Tahoma';
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';

        chart.data.datasets.forEach((dataset, dsIdx) => {
          const meta = chart.getDatasetMeta(dsIdx);
          if (!meta || meta.hidden) return;
          meta.data.forEach((element, idx) => {
            const rawPt = dataset.data[idx];
            if (!rawPt || !rawPt.meta) return;
            if (dsIdx <= 1 && idx < 7) {
              const label = truncateProjectName20(rawPt.meta.name);
              const radius = element.options?.radius || rawPt.r || 8;
              ctx.fillText(label, element.x, element.y - radius - 4);
            }
          });
        });
        ctx.restore();
      }
    };

    chartConfig = {
      type: 'bubble',
      data: {
        datasets: [
          {
            label: 'ผลงานดี / ขยายผล (Realized ≥ 50%)',
            data: pq.starPoints,
            backgroundColor: 'rgba(16, 185, 129, 0.72)',
            borderColor: '#059669',
            borderWidth: 2
          },
          {
            label: 'เป้าหมายเร่งปิดการขาย (โอกาส Ropp สูง • Realized < 50%)',
            data: pq.pushPoints,
            backgroundColor: 'rgba(245, 158, 11, 0.78)',
            borderColor: '#d97706',
            borderWidth: 2
          },
          {
            label: 'ติดตามทั่วไป',
            data: pq.monitorPoints,
            backgroundColor: 'rgba(99, 102, 241, 0.55)',
            borderColor: '#4f46e5',
            borderWidth: 1.5
          }
        ]
      },
      options: {
        responsive: false,
        animation: false,
        layout: { padding: { top: 22, right: 24, left: 10, bottom: 8 } },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: { boxWidth: 14, padding: 16, font: { family: 'Tahoma', size: 12 } }
          }
        },
        scales: {
          x: {
            min: 0,
            suggestedMax: Math.max(4, (pq.maxProdCount || 0) + 1),
            title: { display: true, text: 'จำนวนกลุ่มสินค้าที่ซื้อจริง (กลุ่มสินค้า)', font: { family: 'Tahoma', size: 12, weight: 'bold' }, color: '#334155' },
            grid: commonGridOpt,
            ticks: {
              stepSize: 1,
              precision: 0,
              font: { family: 'Tahoma', size: 11 },
              color: '#475569',
              callback: (v) => `${v} กลุ่ม`
            }
          },
          y: {
            min: 0,
            suggestedMax: 110,
            title: { display: true, text: 'อัตราความสำเร็จ (% Realized)', font: { family: 'Tahoma', size: 12, weight: 'bold' }, color: '#334155' },
            grid: commonGridOpt,
            ticks: { font: { family: 'Tahoma', size: 11 }, color: '#475569', callback: (v) => `${v}%` }
          }
        }
      },
      _extraPlugins: [bubbleLabelPlugin]
    };
  } else if (chartId === 'dealerCompMonthlyChart' || chartId === 'dealerCompProjectChart' || chartId === 'dealerCompProductChart') {
    const isSubChart = (chartId === 'dealerCompProjectChart' || chartId === 'dealerCompProductChart');
    const sMonth = document.getElementById(isSubChart ? 'dealerSubChartsStartMonthSelect' : 'dealerCompStartMonthSelect')
      || document.getElementById('dealerCompStartMonthSelect');
    const eMonth = document.getElementById(isSubChart ? 'dealerSubChartsEndMonthSelect' : 'dealerCompEndMonthSelect')
      || document.getElementById('dealerCompEndMonthSelect');
    const rawStart = sMonth ? parseInt(sMonth.value, 10) : NaN;
    const rawEnd = eMonth ? parseInt(eMonth.value, 10) : NaN;

    let startIdx = !Number.isNaN(rawStart) ? rawStart : 0;
    let endIdx = !Number.isNaN(rawEnd) ? rawEnd : (allMonthHeadersGlobal.length - 1);
    if (startIdx > endIdx) [startIdx, endIdx] = [endIdx, startIdx];

    const selectedMonthHeaders = allMonthHeadersGlobal.slice(startIdx, endIdx + 1);
    const monthlyRoppArr = new Array(selectedMonthHeaders.length).fill(0);
    const monthlyDealerActArr = new Array(selectedMonthHeaders.length).fill(0);
    const projectRoppMap = {};
    const productRoppMap = {};

    parsedDataRowsGlobal.forEach(row => {
      const projectCode = (row[0] || '').trim();
      const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
      const projectKey = projectCode || projectName;
      const productGroup = (row[4] || 'อื่นๆ').trim();

      if (typeof dealerOnlyActualMaterialNamesSet !== 'undefined' && dealerOnlyActualMaterialNamesSet.has(productGroup)) return;

      if (!isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;
      if (selectedDealerCompProducts.size > 0 && !selectedDealerCompProducts.has(productGroup)) return;

      const unitPrice = getUnitPrice(productGroup);
      let rowRoppSum = 0;

      selectedMonthHeaders.forEach((m, mIdx) => {
        const rUnit = parseNum(row[m.roppCol]);
        const rVal = displayMode === 'baht' ? (rUnit * unitPrice) : rUnit;
        rowRoppSum += rVal;
        monthlyRoppArr[mIdx] += rVal;
      });

      if (!projectRoppMap[projectKey]) {
        projectRoppMap[projectKey] = { name: projectName, code: projectCode, ropp: 0 };
      }
      projectRoppMap[projectKey].ropp += rowRoppSum;
      productRoppMap[productGroup] = (productRoppMap[productGroup] || 0) + rowRoppSum;
    });

    const projectDealerActMap = {};
    const projectDealerNameMap = {};
    const productDealerActMap = {};

    (matchedDealerList || []).forEach(item => {
      if (!isProjectSelectedForPptx(item.projectId, item.projectName)) return;
      if (selectedDealerCompProducts.size > 0 && !selectedDealerCompProducts.has(item.productGroup)) return;

      const matchedMIdx = typeof getDealerItemMonthHeaderIndex === 'function'
        ? getDealerItemMonthHeaderIndex(item, selectedMonthHeaders)
        : -1;
      if (matchedMIdx === -1) return;

      const actVal = displayMode === 'baht' ? item.netAmount : item.actual;
      monthlyDealerActArr[matchedMIdx] += actVal;
      projectDealerActMap[item.projectId] = (projectDealerActMap[item.projectId] || 0) + actVal;
      if (item.projectName && item.projectName !== '-') {
        projectDealerNameMap[item.projectId] = item.projectName;
      }
      productDealerActMap[item.productGroup] = (productDealerActMap[item.productGroup] || 0) + actVal;
    });

    if (chartId === 'dealerCompMonthlyChart') {
      const sumRopp = monthlyRoppArr.reduce((a, b) => a + b, 0);
      const sumAct = monthlyDealerActArr.reduce((a, b) => a + b, 0);
      const ratio = sumRopp > 0 ? ((sumAct / sumRopp) * 100).toFixed(1) : '0.0';
      insightText = `สรุปช่วงเวลาที่เลือก: โอกาสรวม (Ropp) ${formatNumber(sumRopp)} ${unitSuffix}  |  ยอดขายจริง (Actual) ${formatNumber(sumAct)} ${unitSuffix}  (Realized ${ratio}%)`;

      const monthlyRateArr = selectedMonthHeaders.map((_, idx) => {
        const r = monthlyRoppArr[idx] || 0;
        const a = monthlyDealerActArr[idx] || 0;
        if (r > 0) return Number(((a / r) * 100).toFixed(1));
        return a > 0 ? 100 : 0;
      });

      chartConfig = {
        type: 'bar',
        data: {
          labels: selectedMonthHeaders.map(m => m.monthYear),
          datasets: [
            { type: 'bar', label: `โอกาส (Ropp - ${unitSuffix})`, data: monthlyRoppArr, backgroundColor: '#60a5fa', borderRadius: 6, barPercentage: 0.72, yAxisID: 'y', order: 2 },
            { type: 'bar', label: `ยอดขายจริง (Actual - ${unitSuffix})`, data: monthlyDealerActArr, backgroundColor: '#059669', borderRadius: 6, barPercentage: 0.72, yAxisID: 'y', order: 3 },
            {
              type: 'line',
              label: '% Realized',
              data: monthlyRateArr,
              borderColor: '#f59e0b',
              backgroundColor: '#f59e0b',
              borderWidth: 3,
              pointRadius: 4.5,
              tension: 0.25,
              fill: false,
              yAxisID: 'y1',
              order: 1
            }
          ]
        },
        options: {
          responsive: false,
          animation: false,
          plugins: { legend: { position: 'top', align: 'end', labels: { boxWidth: 14, padding: 16, font: { family: 'Tahoma', size: 13 } } } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { family: 'Tahoma', size: 12 }, color: '#475569' } },
            y: { type: 'linear', position: 'left', grid: commonGridOpt, ticks: { font: { family: 'Tahoma', size: 12 }, color: '#475569', callback: (v) => v.toLocaleString() } },
            y1: {
              type: 'linear',
              position: 'right',
              min: 0,
              suggestedMax: 100,
              grid: { drawOnChartArea: false },
              ticks: { font: { family: 'Tahoma', size: 12 }, color: '#d97706', callback: (v) => `${v}%` }
            }
          }
        }
      };
    } else if (chartId === 'dealerCompProjectChart') {
      const allKeys = new Set([...Object.keys(projectRoppMap), ...Object.keys(projectDealerActMap)]);
      const list = Array.from(allKeys).map(key => {
        const fallbackName = projectDealerNameMap[key] || key;
        const roppData = projectRoppMap[key] || { name: fallbackName, code: key, ropp: 0 };
        const dealerAct = projectDealerActMap[key] || 0;
        return { name: roppData.name || fallbackName, ropp: roppData.ropp, dealerAct, total: roppData.ropp + dealerAct };
      }).sort((a, b) => b.total - a.total).slice(0, 10);

      if (list.length > 0) {
        const top1 = list[0];
        insightText = `Top Project อันดับ 1: "${truncateProjectName20(top1.name)}" — ยอดขายจริง ${formatNumber(top1.dealerAct)} ${unitSuffix} จากโอกาส ${formatNumber(top1.ropp)} ${unitSuffix}`;
      }

      chartConfig = {
        type: 'bar',
        data: {
          labels: list.map(p => p.name.length > 18 ? p.name.slice(0, 18) + '...' : p.name),
          datasets: [
            { label: `โอกาส (Ropp - ${unitSuffix})`, data: list.map(p => p.ropp), backgroundColor: '#60a5fa', borderRadius: 6, barPercentage: 0.72 },
            { label: `ยอดขายจริง (Actual - ${unitSuffix})`, data: list.map(p => p.dealerAct), backgroundColor: '#059669', borderRadius: 6, barPercentage: 0.72 }
          ]
        },
        options: {
          responsive: false,
          animation: false,
          plugins: { legend: { position: 'top', align: 'end', labels: { boxWidth: 14, padding: 16, font: { family: 'Tahoma', size: 13 } } } },
          scales: {
            x: { grid: { display: false }, ticks: { font: { family: 'Tahoma', size: 11 }, color: '#475569' } },
            y: { grid: commonGridOpt, ticks: { font: { family: 'Tahoma', size: 12 }, color: '#475569', callback: (v) => v.toLocaleString() } }
          }
        }
      };
    } else if (chartId === 'dealerCompProductChart') {
      const allProds = new Set([...Object.keys(productRoppMap), ...Object.keys(productDealerActMap)]);
      const list = Array.from(allProds).map(prod => {
        const isOnlyActual = typeof dealerOnlyActualMaterialNamesSet !== 'undefined' && dealerOnlyActualMaterialNamesSet.has(prod);
        const ropp = isOnlyActual ? 0 : (productRoppMap[prod] || 0);
        const dealerAct = productDealerActMap[prod] || 0;
        return { name: prod, ropp, dealerAct, total: ropp + dealerAct };
      }).sort((a, b) => b.total - a.total).slice(0, 10);

      if (list.length > 0) {
        const topProd = list[0];
        insightText = `กลุ่มสินค้าหลักอันดับ 1: "${topProd.name}" — ยอดขายจริง ${formatNumber(topProd.dealerAct)} ${unitSuffix} | โอกาส ${formatNumber(topProd.ropp)} ${unitSuffix}`;
      }

      chartConfig = {
        type: 'bar',
        data: {
          labels: list.map(p => p.name.length > 26 ? p.name.slice(0, 26) + '...' : p.name),
          datasets: [
            { label: `โอกาส (Ropp - ${unitSuffix})`, data: list.map(p => p.ropp), backgroundColor: '#60a5fa', borderRadius: 6, barPercentage: 0.72 },
            { label: `ยอดขายจริง (Actual - ${unitSuffix})`, data: list.map(p => p.dealerAct), backgroundColor: '#059669', borderRadius: 6, barPercentage: 0.72 }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: false,
          animation: false,
          plugins: { legend: { position: 'top', align: 'end', labels: { boxWidth: 14, padding: 16, font: { family: 'Tahoma', size: 13 } } } },
          scales: {
            x: { grid: commonGridOpt, ticks: { font: { family: 'Tahoma', size: 12 }, color: '#475569', callback: (v) => v.toLocaleString() } },
            y: { grid: { display: false }, ticks: { font: { family: 'Tahoma', size: 11 }, color: '#1e293b' } }
          }
        }
      };
    }
  } else if (chartId === 'forecastProductChart') {
    const fStart = document.getElementById('forecastStartSelect');
    const fEnd = document.getElementById('forecastEndSelect');
    const rawFStart = fStart ? parseInt(fStart.value, 10) : NaN;
    const rawFEnd = fEnd ? parseInt(fEnd.value, 10) : NaN;

    let startIdx = !Number.isNaN(rawFStart) ? rawFStart : 0;
    let endIdx = !Number.isNaN(rawFEnd) ? rawFEnd : Math.min(availableForecastMonths.length - 1, 2);
    if (startIdx > endIdx) [startIdx, endIdx] = [endIdx, startIdx];

    const selectedMonths = availableForecastMonths.slice(startIdx, endIdx + 1);
    const forecastProducts = {};

    parsedDataRowsGlobal.forEach(row => {
      const projectCode = (row[0] || '').trim();
      const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
      const projectKey = projectCode || projectName;
      if (!isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;

      const productGroup = (row[4] || 'อื่นๆ').trim();
      if (!isProductSelectedForForecastPptx(productGroup)) return;
      if (typeof isForecastProjectProductExcluded === 'function' && isForecastProjectProductExcluded(projectCode, projectName, productGroup)) return;

      const unitPrice = getUnitPrice(productGroup);
      if (!forecastProducts[productGroup]) {
        forecastProducts[productGroup] = new Array(selectedMonths.length).fill(0);
      }
      selectedMonths.forEach((fm, fIdx) => {
        const fUnit = parseNum(row[fm.roppCol]);
        const fVal = activeForecastMode === 'baht' ? (fUnit * unitPrice) : fUnit;
        forecastProducts[productGroup][fIdx] += fVal;
      });
    });

    const topProds = Object.entries(forecastProducts)
      .map(([name, vals]) => ({ name, vals, total: vals.reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);

    const grandForecastSum = topProds.reduce((acc, p) => acc + p.total, 0);
    if (topProds.length > 0) {
      insightText = `คาดการณ์รวม Top ${topProds.length} กลุ่มสินค้า: ${formatNumber(grandForecastSum)} ${forecastUnitSuffix} (สูงสุด: ${topProds[0].name} ${formatNumber(topProds[0].total)} ${forecastUnitSuffix})`;
    }

    chartConfig = {
      type: 'bar',
      data: {
        labels: selectedMonths.map(m => m.monthYear),
        datasets: topProds.map(p => ({
          label: `${p.name} (${forecastUnitSuffix})`,
          data: p.vals,
          backgroundColor: getProductColor(p.name),
          borderRadius: 5,
          barPercentage: 0.65
        }))
      },
      options: {
        responsive: false,
        animation: false,
        plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 14, font: { family: 'Tahoma', size: 11 } } } },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { font: { family: 'Tahoma', size: 12 }, color: '#1e293b' } },
          y: { stacked: true, grid: commonGridOpt, ticks: { font: { family: 'Tahoma', size: 12 }, color: '#475569', callback: (v) => v.toLocaleString() } }
        }
      }
    };
  } else if (chartId === 'forecastProjectChart') {
    const projSelectedMonths = typeof getForecastProjectSelectedMonths === 'function'
      ? getForecastProjectSelectedMonths()
      : availableForecastMonths.slice(0, 1);
    if (!projSelectedMonths.length) return null;

    const isMultiMonthProj = projSelectedMonths.length > 1;
    const projectTotals = {};
    const projectMonthProducts = {};
    const allGroups = new Set();

    parsedDataRowsGlobal.forEach(row => {
      const projectCode = (row[0] || '').trim();
      const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
      const projectKey = projectCode || projectName;
      if (!isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;

      const productGroup = (row[4] || 'อื่นๆ').trim();
      if (!isProductSelectedForForecastPptx(productGroup)) return;
      if (typeof isForecastProjectProductExcluded === 'function' && isForecastProjectProductExcluded(projectCode, projectName, productGroup)) return;

      const unitPrice = getUnitPrice(productGroup);
      projSelectedMonths.forEach((m, mIdx) => {
        const fUnit = parseNum(row[m.roppCol]);
        const fVal = activeForecastMode === 'baht' ? (fUnit * unitPrice) : fUnit;
        if (fVal > 0) {
          projectTotals[projectName] = (projectTotals[projectName] || 0) + fVal;
          if (!projectMonthProducts[projectName]) projectMonthProducts[projectName] = {};
          if (!projectMonthProducts[projectName][mIdx]) projectMonthProducts[projectName][mIdx] = {};
          projectMonthProducts[projectName][mIdx][productGroup] = (projectMonthProducts[projectName][mIdx][productGroup] || 0) + fVal;
          allGroups.add(productGroup);
        }
      });
    });

    const sortedProjects = Object.entries(projectTotals).sort((a, b) => b[1] - a[1]);
    const topProjects = sortedProjects.slice(0, 8).map(entry => entry[0]);

    if (sortedProjects.length > 0) {
      const periodLabel = isMultiMonthProj
        ? `${projSelectedMonths[0].monthYear} – ${projSelectedMonths[projSelectedMonths.length - 1].monthYear}`
        : projSelectedMonths[0].monthYear;
      insightText = isMultiMonthProj
        ? `ช่วง ${periodLabel}: โครงการเป้าหมายรวมอันดับ 1 คือ "${truncateProjectName20(sortedProjects[0][0])}" (${formatNumber(sortedProjects[0][1])} ${forecastUnitSuffix})`
        : `เดือน ${periodLabel}: โครงการเป้าหมายอันดับ 1 คือ "${truncateProjectName20(sortedProjects[0][0])}" (${formatNumber(sortedProjects[0][1])} ${forecastUnitSuffix})`;
    }

    const datasets = [];
    projSelectedMonths.forEach((m, mIdx) => {
      Array.from(allGroups).forEach(prod => {
        const vals = topProjects.map(proj => (projectMonthProducts[proj] && projectMonthProducts[proj][mIdx] && projectMonthProducts[proj][mIdx][prod]) || 0);
        if (vals.some(v => v > 0)) {
          datasets.push({
            label: `${prod} (${forecastUnitSuffix})`,
            monthLabel: m.monthYear,
            stack: m.monthYear,
            data: vals,
            backgroundColor: getProductColor(prod),
            borderRadius: 3,
            barPercentage: isMultiMonthProj ? 0.82 : 0.65
          });
        }
      });
    });

    const pptxMonthLabelPlugin = {
      id: 'pptxMonthLabelPlugin',
      afterDatasetsDraw(chart) {
        if (!isMultiMonthProj) return;
        const { ctx } = chart;
        const topByBar = new Map();
        chart.data.datasets.forEach((ds, dsIdx) => {
          const meta = chart.getDatasetMeta(dsIdx);
          if (!meta || meta.hidden) return;
          meta.data.forEach((barEl, dataIdx) => {
            const val = Number(ds.data[dataIdx] || 0);
            if (val <= 0) return;
            const key = `${dataIdx}||${ds.stack}`;
            const prev = topByBar.get(key);
            if (!prev || barEl.y < prev.y) {
              topByBar.set(key, { x: barEl.x, y: barEl.y, label: ds.monthLabel || ds.stack });
            }
          });
        });
        ctx.save();
        ctx.font = 'bold 11px Tahoma, sans-serif';
        ctx.fillStyle = '#334155';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        topByBar.forEach(info => {
          ctx.fillText(info.label, info.x, info.y - 5);
        });
        ctx.restore();
      }
    };

    chartConfig = {
      type: 'bar',
      data: {
        labels: topProjects.map(p => p.length > 18 ? p.slice(0, 18) + '...' : p),
        datasets: datasets
      },
      plugins: isMultiMonthProj ? [pptxMonthLabelPlugin] : [],
      options: {
        responsive: false,
        animation: false,
        layout: { padding: { top: isMultiMonthProj ? 24 : 6 } },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              boxWidth: 12,
              padding: 14,
              font: { family: 'Tahoma', size: 11 },
              filter: (item, data) => data.datasets.findIndex(d => d.label === item.text) === item.datasetIndex
            }
          }
        },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { font: { family: 'Tahoma', size: 11 }, color: '#1e293b' } },
          y: { stacked: true, grid: commonGridOpt, ticks: { font: { family: 'Tahoma', size: 12 }, color: '#475569', callback: (v) => v.toLocaleString() } }
        }
      }
    };
  }

  if (!chartConfig) return null;

  const whiteBgPlugin = {
    id: 'pptxWhiteBackground',
    beforeDraw(chart) {
      const ctx = chart.ctx;
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, chart.width, chart.height);
      ctx.restore();
    }
  };

  const extraPlugins = Array.isArray(chartConfig._extraPlugins) ? chartConfig._extraPlugins : [];
  delete chartConfig._extraPlugins;
  chartConfig.plugins = [whiteBgPlugin, ...extraPlugins];

  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = 1400;
  offscreenCanvas.height = 600;
  const ctx = offscreenCanvas.getContext('2d');

  const tempChart = new Chart(ctx, chartConfig);
  const dataUrl = offscreenCanvas.toDataURL('image/png');
  tempChart.destroy();

  return { dataUrl, insightText };
}

async function executePptxExport(mode = 'combined') {
  if (typeof PptxGenJS === 'undefined') {
    alert('ไม่พบไลบรารี PptxGenJS กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตหรือรีเฟรชหน้าเว็บอีกครั้ง');
    return;
  }

  if (pptxAvailableProjectsList.length > 0 && selectedPptxProjectKeys.size === 0) {
    alert('กรุณาเลือกโครงการอย่างน้อย 1 โครงการก่อนสั่ง Export PowerPoint');
    return;
  }

  const statusBox = document.getElementById('pptxExportProgressBox');
  const statusText = document.getElementById('pptxExportProgressText');
  const actionBtns = document.querySelectorAll('.pptx-export-action-btn');
  const useAiSummary = Boolean(document.getElementById('pptxAiSummarizeSiteReportCheckbox')?.checked);
  const includeOnePage = Boolean(document.getElementById('pptxIncludeSiteOnePageSummaryCheckbox')?.checked);

  if (statusBox) statusBox.classList.remove('hidden');
  if (statusText) statusText.textContent = 'กำลังเตรียมข้อมูลและสร้างสไลด์ PowerPoint...';
  actionBtns.forEach(btn => { btn.disabled = true; });

  try {
    const rawVisits = await getFilteredSiteVisitsForPptx();
    let visits = [...rawVisits];
    const charts = collectAvailableChartConfigs();
    const matrixData = computeForecastMatrixForPptx();
    const hasSalesData = (Array.isArray(projectList) && projectList.length > 0) ||
                         (Array.isArray(matchedDealerList) && matchedDealerList.length > 0) ||
                         Boolean(matrixData);

    if (mode === 'site_only' && visits.length === 0) {
      alert('ไม่พบข้อมูล Site Report สำหรับโครงการที่เลือก');
      return;
    }

    if (mode === 'charts_only' && !hasSalesData && charts.length === 0) {
      alert('ไม่พบข้อมูล KPI, ตารางคาดการณ์ หรือกราฟวิเคราะห์ กรุณาอัปโหลดไฟล์ยอดขาย CSV ก่อน');
      return;
    }

    if ((mode === 'combined' || mode === 'separate_files') && visits.length === 0 && !hasSalesData && charts.length === 0) {
      alert('ยังไม่มีข้อมูลสำหรับ Export PowerPoint กรุณาอัปโหลดไฟล์ยอดขายหรือเพิ่มรายงานหน้างานก่อน');
      return;
    }

    const needsSiteSlides = (mode === 'site_only' || mode === 'combined' || mode === 'separate_files') && visits.length > 0;

    let onePageSummaryData = null;
    if (needsSiteSlides && includeOnePage) {
      onePageSummaryData = await prepareSiteVisitOnePageSummaryData(rawVisits, statusText, useAiSummary);
    }

    if (useAiSummary && needsSiteSlides) {
      try {
        visits = await prepareSummarizedSiteVisitsForPptx(visits, statusText);
      } catch (aiErr) {
        if (aiErr && aiErr.message === 'MISSING_GEMINI_API_KEY') {
          alert('กรุณาตั้งค่า Gemini API Key ก่อนใช้งานฟังก์ชัน AI สรุปรวม Site Report');
          if (typeof openGeminiKeyModal === 'function') openGeminiKeyModal();
          return;
        }
        throw aiErr;
      }
    }

    const dateStamp = new Date().toISOString().slice(0, 10);
    let projSlug = '_All_Projects';
    if (pptxAvailableProjectsList.length > 0 && selectedPptxProjectKeys.size < pptxAvailableProjectsList.length) {
      if (selectedPptxProjectKeys.size === 1) {
        const onlyProj = pptxAvailableProjectsList.find(p => selectedPptxProjectKeys.has(p.key));
        const rawName = onlyProj ? (onlyProj.id || truncateProjectName20(onlyProj.name)) : 'Selected';
        projSlug = `_${String(rawName).replace(/[^a-zA-Z0-9ก-๙_-]/g, '_').slice(0, 25)}`;
      } else {
        projSlug = `_${selectedPptxProjectKeys.size}_Projects`;
      }
    }

    if (mode === 'separate_files') {
      let exportedCount = 0;

      if (visits.length > 0) {
        if (statusText) statusText.textContent = 'กำลังสร้างไฟล์ที่ 1: Site Visit Report (.pptx)...';
        const pptxSite = createBasePptxInstance('Weekly Site Visit Report');
        addCoverSlide(pptxSite, 'รายงานความคืบหน้าหน้างาน (Site Visit Report)', 'สรุปผลการเข้าเยี่ยมหน้างาน แผนเรียกสินค้า ความเสี่ยง และภาพถ่ายประกอบ');
        buildSiteReportSlides(pptxSite, visits, false, onePageSummaryData);
        await pptxSite.writeFile({ fileName: `Site_Report${projSlug}_${dateStamp}.pptx` });
        exportedCount++;
      }

      if (hasSalesData || charts.length > 0) {
        if (statusText) statusText.textContent = 'กำลังสร้างไฟล์ที่ 2: Sales Analytics, Forecast Matrix & Charts (.pptx)...';
        const pptxCharts = createBasePptxInstance('Sales & Cross-sell Analytics');
        addCoverSlide(pptxCharts, 'รายงานวิเคราะห์ยอดขาย กราฟ และตารางคาดการณ์', 'สรุปตัวชี้วัด KPI, แผนที่โครงการ, เปรียบเทียบ Ropp vs Actual และตารางคาดการณ์ยอดขาย');
        await buildAnalyticsAndChartSlides(pptxCharts, charts, false);
        await pptxCharts.writeFile({ fileName: `Sales_Charts_Analytics${projSlug}_${dateStamp}.pptx` });
        exportedCount++;
      }

      if (exportedCount === 0) {
        alert('ไม่พบข้อมูลสำหรับสร้างไฟล์ PowerPoint');
      } else {
        closePptxExportModal();
      }
      return;
    }

    if (mode === 'site_only') {
      if (statusText) statusText.textContent = 'กำลังสร้างไฟล์ PowerPoint: Site Report...';
      const pptx = createBasePptxInstance('Weekly Site Visit Report');
      addCoverSlide(pptx, 'รายงานความคืบหน้าหน้างาน (Site Visit Report)', 'สรุปผลการเข้าเยี่ยมหน้างาน แผนเรียกสินค้า ความเสี่ยง และภาพถ่ายประกอบ');
      buildSiteReportSlides(pptx, visits, false, onePageSummaryData);
      await pptx.writeFile({ fileName: `Site_Report${projSlug}_${dateStamp}.pptx` });
      closePptxExportModal();
      return;
    }

    if (mode === 'charts_only') {
      if (statusText) statusText.textContent = 'กำลังสร้างไฟล์ PowerPoint: Sales Analytics, Forecast Matrix & Charts...';
      const pptx = createBasePptxInstance('Sales & Cross-sell Analytics');
      addCoverSlide(pptx, 'รายงานวิเคราะห์ยอดขาย กราฟ และตารางคาดการณ์', 'สรุปตัวชี้วัด KPI, แผนที่โครงการ, เปรียบเทียบ Ropp vs Actual และตารางคาดการณ์ยอดขาย');
      await buildAnalyticsAndChartSlides(pptx, charts, false);
      await pptx.writeFile({ fileName: `Sales_Charts_Analytics${projSlug}_${dateStamp}.pptx` });
      closePptxExportModal();
      return;
    }

    if (statusText) statusText.textContent = 'กำลังสร้างไฟล์ PowerPoint รวมทั้ง 2 ส่วน...';
    const pptx = createBasePptxInstance('Sales Analytics & Site Visit Report');
    addCoverSlide(
      pptx,
      'Executive Sales & Site Visit Report',
      'รายงานสรุปผลประกอบการ แผนที่โครงการ กราฟวิเคราะห์ ตารางคาดการณ์ยอดขาย และความคืบหน้าหน้างาน'
    );

    if (hasSalesData || charts.length > 0) {
      await buildAnalyticsAndChartSlides(pptx, charts, true);
    }
    if (visits.length > 0) {
      buildSiteReportSlides(pptx, visits, true, onePageSummaryData);
    }

    await pptx.writeFile({ fileName: `Sales_And_SiteReport${projSlug}_${dateStamp}.pptx` });
    closePptxExportModal();
  } catch (err) {
    console.error('PPTX Export Error:', err);
    alert('เกิดข้อผิดพลาดในการสร้างไฟล์ PowerPoint: ' + err.message);
  } finally {
    if (statusBox) statusBox.classList.add('hidden');
    actionBtns.forEach(btn => { btn.disabled = false; });
  }
}

function createBasePptxInstance(title) {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 inches (16:9)
  pptx.author = 'Sales & Cross-sell Analytics Dashboard';
  pptx.subject = title;
  pptx.title = title;
  pptx._slideCounter = 0;
  return pptx;
}

function getCurrentFilterMetadataText() {
  const projLabel = getSelectedProjectsSummaryLabel();
  const mainUnit = displayMode === 'baht' ? 'บาท' : 'Unit';
  const fMode = typeof forecastDisplayMode !== 'undefined' ? forecastDisplayMode : displayMode;
  const fUnit = fMode === 'baht' ? 'บาท' : 'Unit';
  const mMode = typeof matrixDisplayMode !== 'undefined' ? matrixDisplayMode : displayMode;
  const mUnit = mMode === 'baht' ? 'บาท' : 'Unit';

  const unitLabel = (mainUnit === fUnit && mainUnit === mUnit)
    ? (mainUnit === 'บาท' ? 'มูลค่า (บาท)' : 'ปริมาณ (Unit)')
    : `หลัก: ${mainUnit} | Forecast: ${fUnit} | Matrix: ${mUnit}`;
  const dateLabel = new Date().toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  return { projLabel, unitLabel, dateLabel };
}

/**
 * สร้างสไลด์ปก (Executive Editorial Cover Slide)
 */
function addCoverSlide(pptx, mainTitle, subTitle) {
  const slide = pptx.addSlide();
  const meta = getCurrentFilterMetadataText();

  slide.background = { color: PPTX_THEME.navyDark };

  slide.addShape(pptx.ShapeType.rect, {
    x: 9.8, y: 0, w: 3.533, h: 7.5,
    fill: { color: PPTX_THEME.navy }
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 9.8, y: 0, w: 0.04, h: 7.5,
    fill: { color: PPTX_THEME.indigo }
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 10.3, y: 1.3, w: 2.5, h: 0.05,
    fill: { color: PPTX_THEME.cyanAccent }
  });

  slide.addText('REPORT BRIEFING', {
    x: 10.3, y: 1.5, w: 2.6, h: 0.3,
    fontFace: PPTX_THEME.font, fontSize: 9.5, bold: true, color: PPTX_THEME.cyanAccent
  });
  slide.addText([
    { text: 'ขอบเขตโครงการ\n', options: { bold: true, color: PPTX_THEME.slate400, fontSize: 9.5 } },
    { text: `${meta.projLabel}\n\n`, options: { color: PPTX_THEME.white, fontSize: 11 } },
    { text: 'หน่วยแสดงผลข้อมูล\n', options: { bold: true, color: PPTX_THEME.slate400, fontSize: 9.5 } },
    { text: `${meta.unitLabel}\n\n`, options: { color: '34D399', fontSize: 11, bold: true } },
    { text: 'วันที่จัดทำรายงาน\n', options: { bold: true, color: PPTX_THEME.slate400, fontSize: 9.5 } },
    { text: `${meta.dateLabel}`, options: { color: PPTX_THEME.white, fontSize: 11 } }
  ], {
    x: 10.3, y: 2.0, w: 2.6, h: 4.5,
    fontFace: PPTX_THEME.font, valign: 'top', lineSpacingMultiple: 1.25
  });

  slide.addShape(pptx.ShapeType.rect, {
    x: 0.85, y: 1.55, w: 0.08, h: 3.7,
    fill: { color: PPTX_THEME.cyanAccent }
  });

  slide.addText('EXECUTIVE SALES & CROSS-SELL ANALYTICS', {
    x: 1.15, y: 1.55, w: 8.2, h: 0.35,
    fontFace: PPTX_THEME.font, fontSize: 10.5, bold: true, color: PPTX_THEME.cyanAccent
  });

  slide.addText(mainTitle, {
    x: 1.15, y: 2.05, w: 8.2, h: 1.85,
    fontFace: PPTX_THEME.font, fontSize: 30, bold: true, color: PPTX_THEME.white, valign: 'top', lineSpacingMultiple: 1.15
  });

  slide.addText(subTitle, {
    x: 1.15, y: 4.05, w: 8.0, h: 0.95,
    fontFace: PPTX_THEME.font, fontSize: 14, color: 'CBD5E1', valign: 'top', lineSpacingMultiple: 1.3
  });

  slide.addText('Prepared for Sales Leadership  •  Confidential Internal Briefing', {
    x: 1.15, y: 6.75, w: 8.2, h: 0.3,
    fontFace: PPTX_THEME.font, fontSize: 9, color: PPTX_THEME.slate500
  });
}

/**
 * สร้างสไลด์คั่นหมวด (Clean Consulting Section Divider)
 */
function addSectionDividerSlide(pptx, sectionNumber, sectionTitle, sectionDesc, accentHex) {
  const slide = pptx.addSlide();
  slide.background = { color: PPTX_THEME.white };

  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 3.4, h: 7.5,
    fill: { color: PPTX_THEME.navy }
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 3.4, y: 0, w: 0.08, h: 7.5,
    fill: { color: accentHex }
  });

  slide.addText('SECTION', {
    x: 0.65, y: 2.2, w: 2.2, h: 0.35,
    fontFace: PPTX_THEME.font, fontSize: 11, bold: true, color: PPTX_THEME.slate400
  });
  slide.addText(sectionNumber, {
    x: 0.65, y: 2.55, w: 2.4, h: 1.3,
    fontFace: PPTX_THEME.font, fontSize: 58, bold: true, color: PPTX_THEME.white
  });

  slide.addText(sectionTitle, {
    x: 4.1, y: 2.35, w: 8.4, h: 1.2,
    fontFace: PPTX_THEME.font, fontSize: 28, bold: true, color: PPTX_THEME.navy, valign: 'bottom'
  });

  slide.addShape(pptx.ShapeType.rect, {
    x: 4.1, y: 3.72, w: 1.6, h: 0.06,
    fill: { color: accentHex }
  });

  slide.addText(sectionDesc, {
    x: 4.1, y: 3.98, w: 8.3, h: 1.1,
    fontFace: PPTX_THEME.font, fontSize: 14, color: PPTX_THEME.slate600, valign: 'top', lineSpacingMultiple: 1.35
  });
}

function addSlideHeaderBar(slide, pptx, badgeText, badgeColor, titleText, subText, options = {}) {
  slide.background = { color: PPTX_THEME.canvasBg };

  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 0.90,
    fill: { color: PPTX_THEME.white }
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0.90, w: 13.333, h: 0.02,
    fill: { color: PPTX_THEME.borderLight }
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.45, y: 0.24, w: 1.85, h: 0.42,
    fill: { color: badgeColor }
  });
  slide.addText(badgeText, {
    x: 0.45, y: 0.24, w: 1.85, h: 0.42,
    fontFace: PPTX_THEME.font, fontSize: 9.5, bold: true, color: PPTX_THEME.white, align: 'center', valign: 'middle'
  });

  const maxTextW = options.maxTextW || 10.35;
  const subFontSize = String(subText || '').length > 75 ? 8.8 : 9.5;

  slide.addText(titleText, {
    x: 2.48, y: 0.11, w: maxTextW, h: 0.36,
    fontFace: PPTX_THEME.font, fontSize: 16, bold: true, color: PPTX_THEME.navy, valign: 'middle'
  });

  slide.addText(subText, {
    x: 2.48, y: 0.47, w: maxTextW, h: 0.38,
    fontFace: PPTX_THEME.font, fontSize: subFontSize, color: PPTX_THEME.slate500, valign: 'top', wrap: true
  });
}

function addSlideFooter(slide, pptx, sectionLabel = '') {
  pptx._slideCounter = (pptx._slideCounter || 0) + 1;
  const dateShort = new Date().toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric' });

  slide.addShape(pptx.ShapeType.rect, {
    x: 0.45, y: 7.18, w: 12.43, h: 0.012,
    fill: { color: PPTX_THEME.borderLight }
  });
  slide.addText(`Sales & Cross-sell Executive Report  •  ${sectionLabel || 'Analytics'}  •  ${dateShort}`, {
    x: 0.45, y: 7.21, w: 9.5, h: 0.24,
    fontFace: PPTX_THEME.font, fontSize: 8, color: PPTX_THEME.slate400, align: 'left', valign: 'middle'
  });
  slide.addText(`Slide ${pptx._slideCounter}`, {
    x: 11.2, y: 7.21, w: 1.68, h: 0.24,
    fontFace: PPTX_THEME.font, fontSize: 8, bold: true, color: PPTX_THEME.slate500, align: 'right', valign: 'middle'
  });
}

// ==========================================
// ส่วนที่ 1: สไลด์ KPI, แผนผังพอร์ตโครงการ, กราฟวิเคราะห์ และตาราง Matrix
// ==========================================
async function buildAnalyticsAndChartSlides(pptx, charts, includeSectionDivider) {
  if (includeSectionDivider) {
    addSectionDividerSlide(
      pptx,
      '01',
      'Sales KPI, Portfolio & Forecast',
      'สรุปตัวชี้วัดหลัก (KPI), แผนผังพอร์ตโครงการ, เปรียบเทียบ Ropp vs Actual และตารางคาดการณ์ยอดขาย',
      PPTX_THEME.indigo
    );
  }

  addKpiSummarySlide(pptx);

  for (const chartCfg of charts) {
    let captured = null;
    if (chartCfg.id === 'projectLocationMap') {
      if (typeof renderOffscreenMapPngForSelectedProjects === 'function') {
        captured = await renderOffscreenMapPngForSelectedProjects();
      }
    } else {
      captured = renderOffscreenChartPngForSelectedProjects(chartCfg.id);
    }
    if (!captured) continue;

    const slide = pptx.addSlide();
    let badgeColor = PPTX_THEME.indigo;
    if (chartCfg.category === 'Actual Performance') badgeColor = PPTX_THEME.emerald;
    else if (chartCfg.category === 'Portfolio Strategy') badgeColor = PPTX_THEME.amber;
    else if (chartCfg.category === 'Project Map') badgeColor = PPTX_THEME.teal;

    addSlideHeaderBar(
      slide,
      pptx,
      chartCfg.category.toUpperCase(),
      badgeColor,
      chartCfg.title,
      chartCfg.subtitle
    );

    let cardY = 1.08;
    let cardH = 6.00;

    if (captured.insightText) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.45, y: 1.05, w: 12.43, h: 0.42,
        fill: { color: PPTX_THEME.white },
        line: { color: PPTX_THEME.borderLight, width: 1 }
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.45, y: 1.05, w: 0.08, h: 0.42,
        fill: { color: badgeColor }
      });
      slide.addText(`KEY INSIGHT:  ${captured.insightText}`, {
        x: 0.65, y: 1.05, w: 12.10, h: 0.42,
        fontFace: PPTX_THEME.font, fontSize: 9.5, bold: true, color: PPTX_THEME.slate800, valign: 'middle'
      });
      cardY = 1.56;
      cardH = 5.52;
    }

    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.45, y: cardY, w: 12.43, h: cardH,
      fill: { color: PPTX_THEME.white },
      line: { color: PPTX_THEME.borderLight, width: 1 }
    });

    slide.addImage({
      data: captured.dataUrl,
      x: 0.65,
      y: cardY + 0.14,
      w: 12.03,
      h: cardH - 0.28,
      sizing: { type: 'contain', w: 12.03, h: cardH - 0.28 }
    });

    addSlideFooter(slide, pptx, chartCfg.category);
  }

  addForecastMatrixSlides(pptx);
}

function computeKpiStatsForSelectedProjects() {
  let totalRopp = 0;
  let totalAct = 0;
  let crossSellCount = 0;

  const projectSummaryMap = new Map();

  const filteredProjects = (projectList || []).filter(p =>
    isProjectSelectedForPptx(p.id, p.name, p.key)
  );

  filteredProjects.forEach(p => {
    const pId = String(p.id || '').trim();
    const pName = String(p.name || p.id || 'ไม่ระบุชื่อโครงการ').trim();
    const mapKey = pId || pName;

    totalRopp += p.totalRopp || 0;

    if (!projectSummaryMap.has(mapKey)) {
      projectSummaryMap.set(mapKey, {
        key: p.key || mapKey,
        id: pId,
        name: pName,
        totalRopp: p.totalRopp || 0,
        totalAct: 0,
        dealerProductTotals: {},
        fallbackSalesActProducts: Array.isArray(p.boughtProducts) ? [...p.boughtProducts] : [],
        fallbackSalesActTotal: p.totalAct || 0,
        rate: 0
      });
    } else {
      const existing = projectSummaryMap.get(mapKey);
      existing.totalRopp += p.totalRopp || 0;
      existing.fallbackSalesActTotal += p.totalAct || 0;
    }
  });

  function findOrCreateProjectSummaryEntry(rawId, rawName) {
    const cleanId = String(rawId || '').trim();
    const cleanName = String(rawName || '').trim();
    const validId = (cleanId && cleanId !== '-') ? cleanId : '';

    if (validId && projectSummaryMap.has(validId)) {
      return projectSummaryMap.get(validId);
    }

    for (const entry of projectSummaryMap.values()) {
      if (validId && entry.id && entry.id === validId) return entry;
      if (cleanName && cleanName !== '-' && entry.name && entry.name === cleanName) return entry;
    }

    const newKey = validId || cleanName || 'Unknown';
    const created = {
      key: newKey,
      id: validId,
      name: (cleanName && cleanName !== '-') ? cleanName : newKey,
      totalRopp: 0,
      totalAct: 0,
      dealerProductTotals: {},
      fallbackSalesActProducts: [],
      fallbackSalesActTotal: 0,
      rate: 0
    };
    projectSummaryMap.set(newKey, created);
    return created;
  }

  const hasDealerData = Array.isArray(matchedDealerList) && matchedDealerList.length > 0;

  if (hasDealerData) {
    matchedDealerList.forEach(item => {
      if (!isProjectSelectedForPptx(item.projectId, item.projectName)) return;
      if (typeof isDealerItemInMasterMonthRange === 'function' && !isDealerItemInMasterMonthRange(item)) return;

      const actVal = displayMode === 'baht' ? (item.netAmount || 0) : (item.actual || 0);
      totalAct += actVal;

      const entry = findOrCreateProjectSummaryEntry(item.projectId, item.projectName);
      entry.totalAct += actVal;

      const prodLabel = String(item.productGroup || '').trim();
      if (prodLabel && prodLabel !== '-' && (actVal > 0 || (item.actual || 0) > 0 || (item.netAmount || 0) > 0)) {
        entry.dealerProductTotals[prodLabel] = (entry.dealerProductTotals[prodLabel] || 0) + actVal;
      }
    });
  }

  const mergedProjectsList = Array.from(projectSummaryMap.values()).map(entry => {
    let boughtProducts = [];
    if (hasDealerData) {
      boughtProducts = Object.entries(entry.dealerProductTotals)
        .filter(([, val]) => val > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([prodName]) => prodName);
    } else {
      entry.totalAct = entry.fallbackSalesActTotal;
      boughtProducts = entry.fallbackSalesActProducts;
      totalAct += entry.totalAct;
    }

    if (boughtProducts.length > 1) {
      crossSellCount++;
    }

    const rate = entry.totalRopp > 0 ? (entry.totalAct / entry.totalRopp) * 100 : 0;

    return {
      key: entry.key,
      id: entry.id,
      name: entry.name,
      totalRopp: entry.totalRopp,
      totalAct: entry.totalAct,
      boughtProducts: boughtProducts,
      rate: rate
    };
  });

  const filteredInactive = (inactiveList || []).filter(it =>
    isProjectSelectedForPptx(it.projectCode, it.projectName)
  );
  const inactiveCount = filteredInactive.length;
  const inactiveRev = filteredInactive.reduce((acc, curr) => acc + (curr.totalPastAct || 0), 0);

  const realizeRate = totalRopp > 0 ? ((totalAct / totalRopp) * 100).toFixed(1) : '0';

  return {
    totalRopp,
    totalAct,
    realizeRate,
    crossSellCount,
    inactiveCount,
    inactiveRev,
    filteredProjects: mergedProjectsList
  };
}

function addKpiSummarySlide(pptx) {
  const slide = pptx.addSlide();
  const meta = getCurrentFilterMetadataText();
  const unitText = getUnitSuffix();
  const stats = computeKpiStatsForSelectedProjects();

  addSlideHeaderBar(
    slide,
    pptx,
    'EXECUTIVE KPI',
    PPTX_THEME.indigo,
    `สรุปตัวชี้วัดยอดขายและโอกาสทางธุรกิจ (${meta.projLabel})`,
    `ข้อมูล ณ วันที่ ${meta.dateLabel}   |   หน่วยแสดงผล: ${meta.unitLabel}`
  );

  const cards = [
    { label: `มูลค่าโอกาสรวม (${unitText})`, value: formatNumber(stats.totalRopp), sub: 'Total Opportunity (Ropp)', accent: PPTX_THEME.blue },
    { label: `ยอดขายจริงรวม (${unitText})`, value: formatNumber(stats.totalAct), sub: 'Total Actual Sales', accent: PPTX_THEME.emerald },
    { label: 'อัตราความสำเร็จ (Realized)', value: `${stats.realizeRate}%`, sub: 'Actual / Opportunity Ratio', accent: PPTX_THEME.indigo },
    { label: 'โครงการ Cross-sell', value: `${stats.crossSellCount} โครงการ`, sub: 'ซื้อจริงมากกว่า 1 กลุ่มสินค้า', accent: PPTX_THEME.amber },
    { label: 'Actual หาย > 2 เดือน', value: `${stats.inactiveCount} รายการ`, sub: `อดีต: ${formatNumber(stats.inactiveRev)} ${unitText}`, accent: PPTX_THEME.rose }
  ];

  const cardW = 2.34;
  const gap = 0.18;
  cards.forEach((c, idx) => {
    const xPos = 0.45 + idx * (cardW + gap);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: xPos, y: 1.08, w: cardW, h: 1.38,
      fill: { color: PPTX_THEME.white },
      line: { color: PPTX_THEME.borderLight, width: 1 }
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: xPos, y: 1.08, w: cardW, h: 0.055,
      fill: { color: c.accent }
    });
    slide.addText(c.label, {
      x: xPos + 0.14, y: 1.19, w: cardW - 0.28, h: 0.28,
      fontFace: PPTX_THEME.font, fontSize: 9, bold: true, color: PPTX_THEME.slate500
    });
    slide.addText(c.value, {
      x: xPos + 0.14, y: 1.50, w: cardW - 0.28, h: 0.48,
      fontFace: PPTX_THEME.font, fontSize: 15.5, bold: true, color: PPTX_THEME.navy
    });
    slide.addText(c.sub, {
      x: xPos + 0.14, y: 2.06, w: cardW - 0.28, h: 0.28,
      fontFace: PPTX_THEME.font, fontSize: 8.2, color: PPTX_THEME.slate400
    });
  });

  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.45, y: 2.58, w: 12.43, h: 0.38,
    fill: { color: PPTX_THEME.white },
    line: { color: PPTX_THEME.borderLight, width: 1 }
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.45, y: 2.58, w: 0.08, h: 0.38,
    fill: { color: PPTX_THEME.indigo }
  });
  slide.addText(
    `EXECUTIVE SUMMARY:  ทำยอดขายจริงได้ ${formatNumber(stats.totalAct)} ${unitText} (${stats.realizeRate}% ของโอกาส)  |  ขยายผล Cross-sell แล้ว ${stats.crossSellCount} โครงการ  |  จุดเฝ้าระวังสินค้ายอดหาย ${stats.inactiveCount} รายการ`,
    {
      x: 0.65, y: 2.58, w: 12.10, h: 0.38,
      fontFace: PPTX_THEME.font, fontSize: 9, bold: true, color: PPTX_THEME.slate800, valign: 'middle'
    }
  );

  const topProjects = [...stats.filteredProjects]
    .sort((a, b) => (b.totalAct - a.totalAct) || (b.totalRopp - a.totalRopp))
    .slice(0, 8);

  slide.addText('โครงการสำคัญเรียงตามยอดขายจริงและโอกาส (Top Projects Performance)', {
    x: 0.45, y: 3.06, w: 12.4, h: 0.30,
    fontFace: PPTX_THEME.font, fontSize: 11, bold: true, color: PPTX_THEME.navy
  });

  const tableRows = [
    [
      { text: 'รหัสโครงการ', options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'center' } },
      { text: 'ชื่อโครงการ', options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy } },
      { text: 'สินค้าที่เกิด Actual แล้ว', options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy } },
      { text: `ยอดโอกาส (${unitText})`, options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'right' } },
      { text: `ยอดจริง (${unitText})`, options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'right' } },
      { text: '% Realized', options: { bold: true, color: PPTX_THEME.white, fill: PPTX_THEME.navy, align: 'center' } }
    ]
  ];

  if (topProjects.length === 0) {
    tableRows.push([
      { text: '-', options: { align: 'center', color: PPTX_THEME.slate500 } },
      { text: 'ไม่พบข้อมูลโครงการตามเงื่อนไขที่เลือก', options: { color: PPTX_THEME.slate500 } },
      { text: '-', options: { color: PPTX_THEME.slate500 } },
      { text: '0.00', options: { align: 'right', color: PPTX_THEME.slate500 } },
      { text: '0.00', options: { align: 'right', color: PPTX_THEME.slate500 } },
      { text: '0.0%', options: { align: 'center', color: PPTX_THEME.slate500 } }
    ]);
  } else {
    topProjects.forEach((p, idx) => {
      const rowBg = idx % 2 === 0 ? PPTX_THEME.white : 'F8FAFC';
      const boughtText = p.boughtProducts && p.boughtProducts.length > 0
        ? p.boughtProducts.slice(0, 3).join(', ') + (p.boughtProducts.length > 3 ? ` (+${p.boughtProducts.length - 3})` : '')
        : '-';
      const rateDisplay = p.totalRopp > 0
        ? `${(p.rate || 0).toFixed(1)}%`
        : (p.totalAct > 0 ? '100%+' : '0.0%');

      tableRows.push([
        { text: p.id || '-', options: { fill: rowBg, align: 'center', color: PPTX_THEME.slate500 } },
        { text: p.name || '-', options: { fill: rowBg, bold: true, color: PPTX_THEME.navy } },
        { text: boughtText, options: { fill: rowBg, color: PPTX_THEME.slate600 } },
        { text: formatNumber(p.totalRopp), options: { fill: rowBg, align: 'right', color: PPTX_THEME.blue } },
        { text: formatNumber(p.totalAct), options: { fill: rowBg, align: 'right', bold: true, color: PPTX_THEME.emerald } },
        { text: rateDisplay, options: { fill: rowBg, align: 'center', bold: true, color: PPTX_THEME.indigo } }
      ]);
    });
  }

  slide.addTable(tableRows, {
    x: 0.45,
    y: 3.40,
    w: 12.43,
    colW: [1.45, 3.35, 3.33, 1.65, 1.65, 1.0],
    fontFace: PPTX_THEME.font,
    fontSize: 9.2,
    border: { type: 'solid', color: PPTX_THEME.borderLight, pt: 0.6 },
    margin: [3.5, 6, 3.5, 6],
    valign: 'middle'
  });

  addSlideFooter(slide, pptx, 'Executive KPI Overview');
}

// ==========================================
// ส่วนที่ 2: สไลด์ Site Report
// ==========================================
function calcAutoFitTextLayout(rawText, boxWidthInches, boxHeightInches) {
  const cleanText = String(rawText || '-').replace(/\r\n/g, '\n').trim() || '-';
  const textAreaH = Math.max(0.55, boxHeightInches - 0.36);

  const baseCharsPerLine = boxWidthInches >= 10 ? 118 : (boxWidthInches <= 5.2 ? 44 : 60);

  const fontSteps = [
    { size: 9.5, lineHeightIn: 0.182, spacing: 1.12 },
    { size: 9.0, lineHeightIn: 0.170, spacing: 1.10 },
    { size: 8.5, lineHeightIn: 0.158, spacing: 1.08 },
    { size: 8.0, lineHeightIn: 0.146, spacing: 1.05 },
    { size: 7.5, lineHeightIn: 0.136, spacing: 1.03 },
    { size: 7.0, lineHeightIn: 0.126, spacing: 1.00 },
    { size: 6.5, lineHeightIn: 0.118, spacing: 1.00 }
  ];

  for (const step of fontSteps) {
    const charsPerLine = Math.max(24, Math.floor(baseCharsPerLine * (9.5 / step.size)));
    const paragraphs = cleanText.split('\n');
    let estimatedLines = 0;

    paragraphs.forEach(p => {
      const len = p.trim().length;
      estimatedLines += len === 0 ? 1 : Math.ceil(len / charsPerLine);
    });

    const maxAllowedLines = Math.floor(textAreaH / step.lineHeightIn);
    if (estimatedLines <= maxAllowedLines) {
      return {
        text: cleanText,
        fontSize: step.size,
        lineSpacingMultiple: step.spacing
      };
    }
  }

  const minStep = fontSteps[fontSteps.length - 1];
  return {
    text: cleanText,
    fontSize: minStep.size,
    lineSpacingMultiple: minStep.spacing
  };
}

function buildSiteReportSlides(pptx, visits, includeSectionDivider, onePageSummaryData = null) {
  if (!visits || visits.length === 0) return;

  if (includeSectionDivider) {
    const extraNote = onePageSummaryData ? 'รวมหน้าสรุปภาพรวม One Page และรายละเอียด' : '';
    addSectionDividerSlide(
      pptx,
      '02',
      'Weekly Site Visit Report',
      `รายงานความคืบหน้าหน้างาน แผนเรียกสินค้า ปัญหา/ความเสี่ยง และภาพถ่ายประกอบ (${extraNote}${visits.length} รายการ)`,
      PPTX_THEME.sky
    );
  }

  if (onePageSummaryData) {
    addSiteVisitOnePageSummarySlide(pptx, onePageSummaryData);
  }

  visits.forEach((item, index) => {
    const slide = pptx.addSlide();

    const shortProjName = truncateProjectName20(item.projectName || 'ไม่ระบุชื่อโครงการ');
    const projTitle = `${index + 1}. ${shortProjName}${item.projectId && item.projectId !== '-' ? ` (${item.projectId})` : ''}`;
    const formattedDates = collectAllUniqueVisitDates([item]) || (item.visitDate || '-');
    const subInfo = `ผู้รับเหมา: ${item.contractor || '-'}   |   วันที่เข้าตรวจ: ${formattedDates}`;

    addSlideHeaderBar(
      slide,
      pptx,
      'SITE REPORT',
      PPTX_THEME.sky,
      projTitle,
      subInfo,
      { maxTextW: 8.15 }
    );

    const rawRisk = String(item.riskLevel || '').trim().toLowerCase();
    let riskBg = PPTX_THEME.emeraldLight;
    let riskColor = PPTX_THEME.emerald;
    let riskLabel = 'ปกติ (Low Risk)';
    if (rawRisk.includes('high') || rawRisk.includes('วิกฤต')) {
      riskBg = PPTX_THEME.roseLight;
      riskColor = PPTX_THEME.rose;
      riskLabel = 'วิกฤต (High Risk)';
    } else if (rawRisk.includes('med') || rawRisk.includes('เฝ้าระวัง')) {
      riskBg = PPTX_THEME.amberLight;
      riskColor = PPTX_THEME.amber;
      riskLabel = 'เฝ้าระวัง (Medium Risk)';
    }

    slide.addShape(pptx.ShapeType.roundRect, {
      x: 10.85, y: 0.24, w: 2.03, h: 0.42,
      fill: { color: riskBg },
      line: { color: riskColor, width: 1 }
    });
    slide.addText(riskLabel, {
      x: 10.85, y: 0.24, w: 2.03, h: 0.42,
      fontFace: PPTX_THEME.font, fontSize: 9.5, bold: true, color: riskColor, align: 'center', valign: 'middle'
    });

    const miniKpi = typeof getProjectSalesMiniKpi === 'function'
      ? getProjectSalesMiniKpi(item.projectId, item.projectName)
      : null;
    const showMiniKpi = Boolean(miniKpi && miniKpi.hasData);

    let contentStartY = 1.05;
    let contentTotalH = 6.035;

    if (showMiniKpi) {
      const kpiStripY = 1.00;
      const kpiStripH = 0.39;
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.45, y: kpiStripY, w: 12.43, h: kpiStripH,
        fill: { color: PPTX_THEME.white },
        line: { color: PPTX_THEME.borderLight, width: 1 }
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.45, y: kpiStripY, w: 0.07, h: kpiStripH,
        fill: { color: PPTX_THEME.indigo }
      });

      const inactivePart = miniKpi.inactiveCount > 0 ? `   |   สินค้ายอดหาย >2 ด.: ${miniKpi.inactiveCount} รายการ` : '';
      slide.addText(
        `PROJECT SALES KPI:   โอกาส (Ropp) ${formatNumber(miniKpi.ropp)} ${miniKpi.unitSuffix}   |   ยอดขายจริง (${miniKpi.sourceLabel}) ${formatNumber(miniKpi.act)} ${miniKpi.unitSuffix}   |   โอกาสคงเหลือ ${formatNumber(miniKpi.gap)} ${miniKpi.unitSuffix}   |   Realized ${miniKpi.rate.toFixed(1)}%${inactivePart}`,
        {
          x: 0.62, y: kpiStripY, w: 12.16, h: kpiStripH,
          fontFace: PPTX_THEME.font, fontSize: 8.8, bold: true, color: PPTX_THEME.slate800, valign: 'middle'
        }
      );

      contentStartY = 1.48;
      contentTotalH = 5.605;
    }

    const rawImagesList = (item.images && item.images.length > 0)
      ? [...item.images]
      : (item.imageData ? [{ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg', isCover: false }] : []);

    const imagesList = rawImagesList.sort((a, b) => (b?.isCover ? 1 : 0) - (a?.isCover ? 1 : 0));

    const hasPhotos = imagesList.length > 0;
    const leftPanelW = hasPhotos ? 6.45 : 12.43;

    const sectionHeights = showMiniKpi ? [1.45, 1.34, 1.25, 1.25] : [1.58, 1.44, 1.35, 1.35];
    const sections = [
      {
        title: '1. ความคืบหน้า & การใช้งานสินค้า',
        body: item.siteProgress || '-',
        accent: PPTX_THEME.slate800,
        h: sectionHeights[0]
      },
      {
        title: '2. แผนเรียกสินค้า (Material Forecast)',
        body: item.materialForecast || '-',
        accent: PPTX_THEME.indigo,
        h: sectionHeights[1]
      },
      {
        title: '3. ปัญหา / ความเสี่ยงหน้างาน',
        body: item.issuesAndRisks || '-',
        accent: PPTX_THEME.rose,
        h: sectionHeights[2]
      },
      {
        title: '4. สิ่งที่ต้องติดตามต่อ',
        body: item.nextWeekActions || '-',
        accent: PPTX_THEME.emerald,
        h: sectionHeights[3]
      }
    ];

    let curY = contentStartY;
    sections.forEach(sec => {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.45, y: curY, w: leftPanelW, h: sec.h,
        fill: { color: PPTX_THEME.white },
        line: { color: PPTX_THEME.borderLight, width: 1 }
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.45, y: curY, w: 0.065, h: sec.h,
        fill: { color: sec.accent }
      });

      slide.addText(sec.title, {
        x: 0.64, y: curY + 0.06, w: leftPanelW - 0.34, h: 0.24,
        fontFace: PPTX_THEME.font, fontSize: 10, bold: true, color: sec.accent
      });

      const fitted = calcAutoFitTextLayout(sec.body, leftPanelW, sec.h);

      slide.addText(fitted.text, {
        x: 0.64,
        y: curY + 0.30,
        w: leftPanelW - 0.34,
        h: sec.h - 0.35,
        fontFace: PPTX_THEME.font,
        fontSize: fitted.fontSize,
        color: PPTX_THEME.slate800,
        valign: 'top',
        wrap: true,
        fit: 'shrink',
        lineSpacingMultiple: fitted.lineSpacingMultiple
      });

      curY += sec.h + 0.105;
    });

    if (hasPhotos) {
      const rightX = 7.12;
      const rightW = 5.76;
      const rightY = contentStartY;
      const rightH = contentTotalH;

      slide.addShape(pptx.ShapeType.roundRect, {
        x: rightX, y: rightY, w: rightW, h: rightH,
        fill: { color: PPTX_THEME.white },
        line: { color: PPTX_THEME.borderLight, width: 1 }
      });

      const showImages = imagesList.slice(0, 4);
      const captionSuffix = imagesList.length > 4 ? ` (แสดง 4 จากทั้งหมด ${imagesList.length} รูป)` : ` (${imagesList.length} รูป)`;

      slide.addText(`รูปถ่ายประกอบหน้างาน${captionSuffix}`, {
        x: rightX + 0.18, y: rightY + 0.10, w: rightW - 0.36, h: 0.28,
        fontFace: PPTX_THEME.font, fontSize: 10.5, bold: true, color: PPTX_THEME.navy
      });

      const imgAreaX = rightX + 0.18;
      const imgAreaY = rightY + 0.44;
      const imgAreaW = rightW - 0.36;
      const imgAreaH = rightH - 0.60;

      if (showImages.length === 1) {
        addFormattedSitePhoto(slide, showImages[0], imgAreaX, imgAreaY, imgAreaW, imgAreaH);
      } else if (showImages.length === 2) {
        const halfH = (imgAreaH - 0.14) / 2;
        addFormattedSitePhoto(slide, showImages[0], imgAreaX, imgAreaY, imgAreaW, halfH);
        addFormattedSitePhoto(slide, showImages[1], imgAreaX, imgAreaY + halfH + 0.14, imgAreaW, halfH);
      } else {
        const cellW = (imgAreaW - 0.14) / 2;
        const cellH = (imgAreaH - 0.14) / 2;
        showImages.forEach((imgObj, pIdx) => {
          const col = pIdx % 2;
          const row = Math.floor(pIdx / 2);
          const px = imgAreaX + col * (cellW + 0.14);
          const py = imgAreaY + row * (cellH + 0.14);
          addFormattedSitePhoto(slide, imgObj, px, py, cellW, cellH);
        });
      }
    }

    addSlideFooter(slide, pptx, `Site Report — ${shortProjName}`);
  });
}

function addFormattedSitePhoto(slide, imgObj, x, y, w, h) {
  if (!imgObj || !imgObj.base64Data) return;
  const cleanB64 = String(imgObj.base64Data).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const mime = imgObj.mimeType || 'image/jpeg';
  slide.addImage({
    data: `data:${mime};base64,${cleanB64}`,
    x: x,
    y: y,
    w: w,
    h: h,
    sizing: { type: 'contain', w: w, h: h }
  });
}

window.openPptxExportModal = openPptxExportModal;
window.closePptxExportModal = closePptxExportModal;
window.renderPptxProjectCheckboxes = renderPptxProjectCheckboxes;
window.toggleSinglePptxProject = toggleSinglePptxProject;
window.toggleAllPptxProjects = toggleAllPptxProjects;
window.updatePptxExportPreviewStats = updatePptxExportPreviewStats;
window.executePptxExport = executePptxExport;
window.buildPortfolioQuadrantDataForExport = buildPortfolioQuadrantDataForExport;