/**
 * Site Visit & Photo Management (site-visit.js)
 * จัดการรูปถ่ายหน้างาน (อัปโหลดตรงทันที ไม่ต้องผ่าน AI พร้อมบีบอัดขนาดไม่เกิน 100 KB ต่อรูป),
 * ระบบบีบอัดย่อขนาดรูปภาพที่เคยอัปโหลดไปแล้วใน IndexedDB (ไม่เกิน 50 KB / 10 KB),
 * รวมภาพชุดวิเคราะห์ AI ด้วยโมเดล gemini-3.5-flash-lite เป็น 1 รายงานเดียว (ไม่แสดงภาพสแกนเอกสาร),
 * ระบบจัดการรูปภาพประจำแต่ละกล่อง (อัปโหลดรูปหน้างาน, เพิ่มรูป, ลบเฉพาะรูป, ตั้งเป็นรูปปก ⭐),
 * ระบบเพิ่มรายงานแบบกรอกเอง (Manual Entry) & แก้ไขข้อความรายงาน (Edit Modal),
 * Mini-KPI ยอดขายโครงการบนการ์ด, มิเตอร์พื้นที่รูปภาพ, Lightbox (ไม่ฝัง Base64 ใน DOM),
 * คัดลอกส่ง LINE และ Export ข้อมูลรายงานหน้างานออกเป็น Excel (.xlsx)
 */

let previewObjectUrlsCache = [];

function openGeminiKeyModal() {
  const modal = document.getElementById('geminiKeyModal');
  const input = document.getElementById('geminiApiKeyInput');
  if (input) input.value = geminiApiKey || '';
  updateApiKeyStatusUI();
  if (modal) modal.classList.remove('hidden');
}

function closeGeminiKeyModal() {
  const modal = document.getElementById('geminiKeyModal');
  if (modal) modal.classList.add('hidden');
}

async function saveGeminiApiKey() {
  const input = document.getElementById('geminiApiKeyInput');
  const val = (input?.value || '').trim();
  if (!val) {
    alert('กรุณากรอก API Key');
    return;
  }
  geminiApiKey = val;
  await dbSave('settings', { key: 'gemini_api_key', value: val });
  updateApiKeyStatusUI();
  closeGeminiKeyModal();
  alert('บันทึก Gemini API Key เรียบร้อยแล้ว');
}

async function deleteGeminiApiKey() {
  if (!confirm('ต้องการลบ Gemini API Key ที่บันทึกไว้ออกจากอุปกรณ์นี้ใช่หรือไม่?')) return;
  geminiApiKey = '';
  await dbDelete('settings', 'gemini_api_key');
  const input = document.getElementById('geminiApiKeyInput');
  if (input) input.value = '';
  updateApiKeyStatusUI();
  alert('ลบ Key เรียบร้อยแล้ว');
}

function updateApiKeyStatusUI() {
  const btnLabel = document.getElementById('apiKeyBtnLabel');
  const statusText = document.getElementById('keyStatusText');
  const hasKey = Boolean(geminiApiKey && geminiApiKey.length > 5);

  if (btnLabel) {
    btnLabel.textContent = hasKey ? 'จัดการ Gemini Key' : 'ตั้งค่า Gemini Key';
  }
  if (statusText) {
    if (hasKey) {
      statusText.textContent = `พร้อมใช้งาน (ลงท้ายด้วย ...${geminiApiKey.slice(-4)})`;
      statusText.className = 'font-bold text-emerald-600';
    } else {
      statusText.textContent = 'ยังไม่ได้ระบุ';
      statusText.className = 'font-bold text-amber-600';
    }
  }
}

// ==========================================
// Helper ตรวจการจับคู่โครงการกับ Master Project Filter (แก้บั๊กตกหล่นรายการที่ไม่มีรหัส)
// ==========================================
function doesVisitMatchMasterProject(item) {
  if (!item) return false;
  if (selectedMasterProject === 'all') return true;

  const proj = projectsMapGlobal ? projectsMapGlobal[selectedMasterProject] : null;
  const itemId = String(item.projectId || '').trim();
  const itemName = String(item.projectName || '').trim().toLowerCase();
  const selVal = String(selectedMasterProject || '').trim();
  const selLower = selVal.toLowerCase();

  if (itemId && itemId === selVal) return true;
  if (itemName && itemName === selLower) return true;

  if (proj) {
    const pId = String(proj.id || '').trim();
    const pName = String(proj.name || '').trim().toLowerCase();
    if (pId && itemId === pId) return true;
    if (pName && itemName === pName) return true;
  }

  return false;
}

// ==========================================
// ระบบจับคู่ชื่อ/รหัสโครงการที่ AI อ่านได้ เข้ากับโครงการที่มีอยู่ในระบบอัตโนมัติ
// ==========================================
function normalizeProjectMatchText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/โครงการ|project|บริษัท|บจก\.?|จก\.?|จำกัด|co\.?,?\s*ltd\.?|public\s*company/gi, ' ')
    .replace(/[()\[\]{}"'`~_.,:;!?\\/|+*-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getCharacterBigramDice(a, b) {
  const s1 = String(a || '').replace(/\s+/g, '');
  const s2 = String(b || '').replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams1 = new Map();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams1.set(bg, (bigrams1.get(bg) || 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = bigrams1.get(bg) || 0;
    if (count > 0) {
      intersection++;
      bigrams1.set(bg, count - 1);
    }
  }
  return (2 * intersection) / ((s1.length - 1) + (s2.length - 1));
}

function getExistingProjectCandidates() {
  const map = new Map();
  const addCandidate = (p) => {
    if (!p) return;
    const id = String(p.id || '').trim();
    const name = String(p.name || '').trim();
    if (!id && !name) return;
    const key = String(p.key || id || name).trim();
    if (!map.has(key)) {
      map.set(key, { key, id, name });
    }
  };
  if (Array.isArray(allProjectListGlobal)) allProjectListGlobal.forEach(addCandidate);
  if (Array.isArray(projectList)) projectList.forEach(addCandidate);
  if (projectsMapGlobal && typeof projectsMapGlobal === 'object') {
    Object.values(projectsMapGlobal).forEach(addCandidate);
  }
  return Array.from(map.values());
}

/**
 * จับคู่ rawProjectId / rawProjectName ที่ AI อ่านได้เข้ากับโครงการที่มีอยู่ในระบบ
 * คืนค่า { project: { key, id, name }, score, matchType } หรือ null หากไม่พบที่ตรงพอ
 */
function matchExistingProjectFromAiResult(rawProjectId, rawProjectName) {
  const candidates = getExistingProjectCandidates();
  if (candidates.length === 0) return null;

  const cleanId = String(rawProjectId || '').trim();
  const validId = (cleanId && cleanId !== '-' && cleanId.toLowerCase() !== 'unknown') ? cleanId : '';
  const cleanName = String(rawProjectName || '').trim();
  const validName = (cleanName && cleanName !== '-' && cleanName !== 'ไม่ระบุชื่อโครงการ') ? cleanName : '';

  // 0. ตรวจผ่านกฎรวมโครงการก่อน (กรณี AI อ่านชื่อโครงการย่อยที่ถูกรวมไปแล้ว)
  if (typeof getMergedTargetProjectInfo === 'function') {
    const merged = getMergedTargetProjectInfo(validId, validName);
    if (merged && (merged.id || merged.name)) {
      return {
        project: { key: merged.key || merged.id || merged.name, id: merged.id || '', name: merged.name || '' },
        score: 0.99,
        matchType: 'merge_rule'
      };
    }
  }

  // 1. ตรวจรหัสโครงการตรงกัน (Exact ID หรือพบรหัสโครงการฝังอยู่ในชื่อที่ AI อ่านได้)
  const combinedRawUpper = `${validId} ${validName}`.toUpperCase();
  if (validId || combinedRawUpper) {
    for (const p of candidates) {
      const pId = String(p.id || '').trim();
      if (!pId || pId === '-' || pId.toLowerCase() === 'unknown') continue;
      if (validId && pId.toLowerCase() === validId.toLowerCase()) {
        return { project: p, score: 1.0, matchType: 'exact_id' };
      }
      if (pId.length >= 6 && combinedRawUpper.includes(pId.toUpperCase())) {
        return { project: p, score: 0.97, matchType: 'embedded_id' };
      }
    }
  }

  if (!validName) return null;

  const normInput = normalizeProjectMatchText(validName);
  const compactInput = normInput.replace(/\s+/g, '');
  const inputTokens = normInput.split(' ').filter(t => t.length >= 2);

  let best = null;

  for (const p of candidates) {
    const pName = String(p.name || '').trim();
    if (!pName) continue;

    // 2. ชื่อตรงกันเป๊ะ (ไม่สนตัวพิมพ์เล็ก/ใหญ่)
    if (pName.toLowerCase() === validName.toLowerCase()) {
      return { project: p, score: 0.99, matchType: 'exact_name' };
    }

    const normCand = normalizeProjectMatchText(pName);
    const compactCand = normCand.replace(/\s+/g, '');
    if (!normCand) continue;

    if (normCand === normInput || (compactInput.length >= 4 && compactCand === compactInput)) {
      return { project: p, score: 0.98, matchType: 'normalized_exact' };
    }

    let score = 0;
    let matchType = 'fuzzy';

    // 3. ชื่อหนึ่งเป็นส่วนหนึ่งของอีกชื่อหนึ่ง (Containment)
    const minCompactLen = Math.min(compactInput.length, compactCand.length);
    const maxCompactLen = Math.max(compactInput.length, compactCand.length);
    if (minCompactLen >= 4 && (compactCand.includes(compactInput) || compactInput.includes(compactCand))) {
      const lenRatio = minCompactLen / maxCompactLen;
      score = Math.max(score, 0.72 + lenRatio * 0.22);
      matchType = 'substring';
    }

    // 4. เปรียบเทียบ Token + Bigram Dice (รองรับทั้งไทยและอังกฤษ)
    const candTokens = normCand.split(' ').filter(t => t.length >= 2);
    let tokenScore = 0;
    if (inputTokens.length > 0 && candTokens.length > 0) {
      let matchedTokens = 0;
      inputTokens.forEach(tk => {
        if (candTokens.some(ct => ct === tk || (tk.length >= 3 && ct.includes(tk)) || (ct.length >= 3 && tk.includes(ct)))) {
          matchedTokens++;
        }
      });
      const recallInput = matchedTokens / inputTokens.length;
      const recallCand = matchedTokens / candTokens.length;
      tokenScore = (recallInput * 0.65) + (recallCand * 0.35);
    }

    const diceScore = getCharacterBigramDice(compactInput, compactCand);
    const combinedFuzzy = Math.max(
      diceScore,
      tokenScore > 0 ? (tokenScore * 0.55 + diceScore * 0.45) : diceScore
    );

    if (combinedFuzzy > score) {
      score = combinedFuzzy;
      matchType = 'fuzzy';
    }

    if (!best || score > best.score) {
      best = { project: p, score, matchType };
    }
  }

  // รับผลจับคู่เมื่อคะแนนความมั่นใจ >= 0.62
  if (best && best.score >= 0.62) {
    return best;
  }
  return null;
}

// ==========================================
// ระบบย่อขนาดและบีบอัดรูปภาพให้ไม่เกินขนาดเป้าหมาย (100 KB / 50 KB / 10 KB)
// ==========================================
function getBase64ByteLength(base64Str) {
  if (!base64Str) return 0;
  const cleanB64 = String(base64Str).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const paddingMatch = cleanB64.match(/=+$/);
  const paddingLen = paddingMatch ? paddingMatch[0].length : 0;
  return Math.max(0, Math.floor((cleanB64.length * 3) / 4) - paddingLen);
}

/**
 * ฟังก์ชันแกนกลางสำหรับบีบอัด Data URL รูปภาพด้วย HTML5 Canvas ให้มีขนาดไม่เกิน maxKB
 * คืนค่า { mimeType: 'image/jpeg', base64Data, sizeBytes }
 */
function compressImageDataUrlToMaxKB(dataUrl, maxKB = 100) {
  const maxBytes = maxKB * 1024;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const origW = img.naturalWidth || img.width || 1280;
        const origH = img.naturalHeight || img.height || 720;

        // กำหนดความละเอียดเริ่มต้นให้เหมาะสมกับขนาด KB เป้าหมาย (รองรับ 300 KB / 100 KB / 50 KB / 10 KB)
        let initialCap = 1280;
        if (maxKB >= 250) {
          initialCap = 1920;
        } else if (maxKB <= 10) {
          initialCap = 420;
        } else if (maxKB <= 50) {
          initialCap = 800;
        }
        let maxDim = Math.min(initialCap, Math.max(origW, origH));

        const qualitySteps = maxKB >= 250
          ? [0.92, 0.86, 0.80, 0.72, 0.64, 0.55, 0.45]
          : (maxKB <= 10
            ? [0.65, 0.55, 0.45, 0.35, 0.25, 0.18, 0.12]
            : [0.85, 0.75, 0.65, 0.55, 0.45, 0.35, 0.25]);

        const minAllowedDim = maxKB <= 10 ? 120 : 200;
        let bestBase64 = '';
        let bestBytes = Infinity;

        for (let dimAttempt = 0; dimAttempt < 8; dimAttempt++) {
          const scale = Math.min(1, maxDim / Math.max(origW, origH));
          const targetW = Math.max(1, Math.round(origW * scale));
          const targetH = Math.max(1, Math.round(origH * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');

          // เติมพื้นหลังสีขาวเผื่อกรณีรูปเดิมเป็น PNG พื้นหลังโปร่งใส
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, targetW, targetH);

          for (let q of qualitySteps) {
            const outDataUrl = canvas.toDataURL('image/jpeg', q);
            const base64Data = outDataUrl.split(',')[1] || '';
            const byteSize = getBase64ByteLength(base64Data);

            if (byteSize < bestBytes) {
              bestBytes = byteSize;
              bestBase64 = base64Data;
            }

            if (byteSize <= maxBytes) {
              resolve({
                mimeType: 'image/jpeg',
                base64Data: base64Data,
                sizeBytes: byteSize
              });
              return;
            }
          }

          if (maxDim <= minAllowedDim) break;
          maxDim = Math.max(minAllowedDim, Math.round(maxDim * 0.72));
        }

        resolve({
          mimeType: 'image/jpeg',
          base64Data: bestBase64,
          sizeBytes: bestBytes
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

/**
 * บีบอัดไฟล์รูปภาพ (File Object) ให้มีขนาดไฟล์จริงไม่เกิน maxKB
 */
function compressImageToMaxKB(file, maxKB = 100) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      compressImageDataUrlToMaxKB(event.target.result, maxKB)
        .then(resolve)
        .catch(reject);
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

/**
 * บีบอัดข้อมูลรูปภาพ Base64 ที่เก็บอยู่ในระบบแล้วให้ไม่เกิน maxKB (เช่น 50 KB หรือ 10 KB)
 */
function compressBase64ImageToMaxKB(base64Data, mimeType = 'image/jpeg', maxKB = 50) {
  const cleanB64 = String(base64Data || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const dataUrl = `data:${mimeType || 'image/jpeg'};base64,${cleanB64}`;
  return compressImageDataUrlToMaxKB(dataUrl, maxKB);
}

// ==========================================
// มิเตอร์แสดงขนาดพื้นที่รูปภาพทั้งหมดใน IndexedDB
// ==========================================
function formatByteSizeLabel(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function updateSiteVisitStorageBadge(visitsSource) {
  const badgeEl = document.getElementById('siteVisitStorageBadge');
  if (!badgeEl) return;

  const list = Array.isArray(visitsSource) ? visitsSource : (Array.isArray(siteVisitLogsGlobal) ? siteVisitLogsGlobal : []);
  let totalPhotos = 0;
  let totalBytes = 0;

  list.forEach(visit => {
    const imgs = (Array.isArray(visit.images) && visit.images.length > 0)
      ? visit.images
      : (visit.imageData ? [{ base64Data: visit.imageData }] : []);
    imgs.forEach(imgObj => {
      if (imgObj && imgObj.base64Data) {
        totalPhotos++;
        totalBytes += getBase64ByteLength(imgObj.base64Data);
      }
    });
  });

  if (totalPhotos === 0) {
    badgeEl.textContent = 'รูปภาพ 0 รูป (0 KB)';
    badgeEl.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200';
  } else {
    const isHeavy = totalBytes >= 15 * 1024 * 1024;
    badgeEl.textContent = `รูปภาพ ${totalPhotos} รูป (${formatByteSizeLabel(totalBytes)})`;
    badgeEl.className = isHeavy
      ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-300 cursor-pointer'
      : 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 cursor-pointer';
  }
}

// ==========================================
// Modal & ระบบบีบอัดย่อขนาดรูปภาพที่เคยอัปโหลดไปแล้ว (≤ 50 KB / ≤ 10 KB)
// ==========================================
function getTargetSiteVisitsForCompression(allVisits, scope) {
  const list = Array.isArray(allVisits) ? allVisits : [];
  if (scope === 'current_project' && selectedMasterProject !== 'all') {
    return list.filter(v => doesVisitMatchMasterProject(v));
  }
  return list;
}

async function openCompressExistingPhotosModal() {
  const modal = document.getElementById('compressPhotosModal');
  if (!modal) return;

  const scopeSelect = document.getElementById('compressScopeSelect');
  if (scopeSelect) {
    const currentProjOpt = scopeSelect.querySelector('option[value="current_project"]');
    if (selectedMasterProject !== 'all') {
      const proj = projectsMapGlobal[selectedMasterProject];
      const projName = proj ? proj.name : selectedMasterProject;
      if (currentProjOpt) {
        currentProjOpt.disabled = false;
        currentProjOpt.textContent = `เฉพาะโครงการที่เลือก (${projName})`;
      }
      scopeSelect.value = 'current_project';
    } else {
      if (currentProjOpt) {
        currentProjOpt.disabled = true;
        currentProjOpt.textContent = 'เฉพาะโครงการที่เลือก (กรุณาเลือกโครงการด้านบนก่อน)';
      }
      scopeSelect.value = 'all';
    }
  }

  const progressContainer = document.getElementById('compressProgressContainer');
  if (progressContainer) progressContainer.classList.add('hidden');

  await updateCompressPhotosModalStats();
  modal.classList.remove('hidden');
}

function closeCompressExistingPhotosModal() {
  const modal = document.getElementById('compressPhotosModal');
  if (modal) modal.classList.add('hidden');
}

async function updateCompressPhotosModalStats() {
  const countEl = document.getElementById('compressTotalPhotosStat');
  const sizeEl = document.getElementById('compressTotalSizeStat');
  const scope = document.getElementById('compressScopeSelect')?.value || 'all';

  try {
    if (!db && typeof initIndexedDB === 'function') await initIndexedDB();
    const allVisits = await dbGetAll('site_visits');
    const targetVisits = getTargetSiteVisitsForCompression(allVisits, scope);

    let totalPhotos = 0;
    let totalBytes = 0;

    targetVisits.forEach(visit => {
      const imgs = (Array.isArray(visit.images) && visit.images.length > 0)
        ? visit.images
        : (visit.imageData ? [{ base64Data: visit.imageData, mimeType: visit.mimeType || 'image/jpeg' }] : []);

      imgs.forEach(imgObj => {
        if (imgObj && imgObj.base64Data) {
          totalPhotos++;
          totalBytes += getBase64ByteLength(imgObj.base64Data);
        }
      });
    });

    if (countEl) countEl.textContent = `${totalPhotos.toLocaleString()} รูป (จาก ${targetVisits.length} รายการ)`;
    if (sizeEl) sizeEl.textContent = formatByteSizeLabel(totalBytes);
  } catch (err) {
    console.error('Error calculating photo stats:', err);
  }
}

async function executeCompressExistingPhotos() {
  const targetRadio = document.querySelector('input[name="compressTargetKB"]:checked');
  const targetKB = targetRadio ? parseInt(targetRadio.value, 10) : 50;
  const maxAllowedBytes = targetKB * 1024;
  const scope = document.getElementById('compressScopeSelect')?.value || 'all';

  const progressContainer = document.getElementById('compressProgressContainer');
  const progressText = document.getElementById('compressProgressText');
  const progressPercent = document.getElementById('compressProgressPercent');
  const progressFill = document.getElementById('compressProgressFill');
  const execBtn = document.getElementById('executeCompressPhotosBtn');

  try {
    if (!db && typeof initIndexedDB === 'function') await initIndexedDB();
    const allVisits = await dbGetAll('site_visits');
    const targetVisits = getTargetSiteVisitsForCompression(allVisits, scope);

    let totalPhotos = 0;
    targetVisits.forEach(v => {
      const imgs = (Array.isArray(v.images) && v.images.length > 0)
        ? v.images
        : (v.imageData ? [{ base64Data: v.imageData }] : []);
      totalPhotos += imgs.filter(img => img && img.base64Data).length;
    });

    if (totalPhotos === 0) {
      alert('ไม่พบรูปภาพในขอบเขตที่เลือก');
      return;
    }

    const ok = confirm(
      `ยืนยันการบีบอัดย่อขนาดรูปภาพเดิม?\n` +
      `• จำนวนรูปที่ตรวจสอบ: ${totalPhotos.toLocaleString()} รูป\n` +
      `• ขนาดไฟล์สูงสุดเป้าหมาย: ไม่เกิน ${targetKB} KB ต่อรูป\n\n` +
      `ℹ️ รูปภาพที่มีขนาดเล็กกว่า ${targetKB} KB อยู่แล้วจะถูกข้ามโดยอัตโนมัติ`
    );
    if (!ok) return;

    if (progressContainer) progressContainer.classList.remove('hidden');
    if (execBtn) execBtn.disabled = true;

    let processedCount = 0;
    let compressedCount = 0;
    let bytesBefore = 0;
    let bytesAfter = 0;

    for (const visit of targetVisits) {
      let imgs = (Array.isArray(visit.images) && visit.images.length > 0)
        ? visit.images
        : (visit.imageData ? [{ base64Data: visit.imageData, mimeType: visit.mimeType || 'image/jpeg' }] : []);

      if (imgs.length === 0) continue;

      let visitModified = false;
      const updatedImages = [];

      for (const imgObj of imgs) {
        if (!imgObj || !imgObj.base64Data) continue;

        processedCount++;
        const pct = Math.round((processedCount / totalPhotos) * 100);
        if (progressText) progressText.textContent = `กำลังประมวลผลรูปที่ ${processedCount} / ${totalPhotos} (เป้าหมาย ≤ ${targetKB} KB)...`;
        if (progressPercent) progressPercent.textContent = `${pct}%`;
        if (progressFill) progressFill.style.width = `${pct}%`;

        const cleanB64 = String(imgObj.base64Data).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const origBytes = getBase64ByteLength(cleanB64);
        bytesBefore += origBytes;
        const preserveCover = Boolean(imgObj.isCover);

        if (origBytes > maxAllowedBytes) {
          try {
            const compressed = await compressBase64ImageToMaxKB(cleanB64, imgObj.mimeType || 'image/jpeg', targetKB);
            if (compressed && compressed.base64Data && compressed.sizeBytes < origBytes) {
              updatedImages.push({
                base64Data: compressed.base64Data,
                mimeType: compressed.mimeType,
                isCover: preserveCover
              });
              bytesAfter += compressed.sizeBytes;
              compressedCount++;
              visitModified = true;
            } else {
              updatedImages.push({ base64Data: cleanB64, mimeType: imgObj.mimeType || 'image/jpeg', isCover: preserveCover });
              bytesAfter += origBytes;
            }
          } catch (imgErr) {
            console.error('Failed to compress existing photo:', imgErr);
            updatedImages.push({ base64Data: cleanB64, mimeType: imgObj.mimeType || 'image/jpeg', isCover: preserveCover });
            bytesAfter += origBytes;
          }
        } else {
          updatedImages.push({ base64Data: cleanB64, mimeType: imgObj.mimeType || 'image/jpeg', isCover: preserveCover });
          bytesAfter += origBytes;
        }
      }

      if (visitModified) {
        visit.images = updatedImages;
        visit.imageData = updatedImages.length > 0 ? updatedImages[0].base64Data : '';
        visit.mimeType = updatedImages.length > 0 ? updatedImages[0].mimeType : '';
        await dbSave('site_visits', visit);
      }
    }

    await loadSiteVisitLogsFromDB();
    await updateCompressPhotosModalStats();

    const savedBytes = Math.max(0, bytesBefore - bytesAfter);
    alert(
      `ย่อขนาดรูปภาพเรียบร้อยแล้ว!\n` +
      `• รูปที่ถูกบีบอัดใหม่: ${compressedCount} จาก ${totalPhotos} รูป (≤ ${targetKB} KB)\n` +
      `• ขนาดรวมก่อนทำ: ${formatByteSizeLabel(bytesBefore)}\n` +
      `• ขนาดรวมหลังทำ: ${formatByteSizeLabel(bytesAfter)}\n` +
      `• ประหยัดพื้นที่ได้: ${formatByteSizeLabel(savedBytes)}`
    );

    closeCompressExistingPhotosModal();
  } catch (err) {
    console.error('Execute compress existing photos error:', err);
    alert('เกิดข้อผิดพลาดระหว่างการย่อขนาดรูปภาพ: ' + err.message);
  } finally {
    if (progressContainer) progressContainer.classList.add('hidden');
    if (execBtn) execBtn.disabled = false;
  }
}

// ==========================================
// Direct Photo Upload จากแถบด้านบน (ไม่ผ่าน AI)
// ==========================================
async function handleDirectSitePhotoUpload(files) {
  if (!files || files.length === 0) return;

  let targetProjId = '';
  let targetProjName = 'รูปถ่ายหน้างานทั่วไป';

  if (selectedMasterProject !== 'all') {
    const p = projectsMapGlobal[selectedMasterProject];
    if (p) {
      targetProjId = p.id || '';
      targetProjName = p.name || 'ไม่ระบุชื่อโครงการ';
    } else {
      targetProjId = selectedMasterProject;
      targetProjName = selectedMasterProject;
    }
  }

  const currentDateStr = new Date().toLocaleDateString('th-TH', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  const imgObjs = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.type.startsWith('image/')) {
      try {
        const imgData = await compressImageToMaxKB(file, 100);
        imgObjs.push(imgData);
      } catch (err) {
        console.error('Image compression error:', err);
      }
    }
  }

  if (imgObjs.length === 0) return;

  const siteLog = {
    projectId: targetProjId,
    projectName: targetProjName,
    contractor: 'บันทึกรูปถ่ายหน้างาน',
    visitDate: currentDateStr,
    siteProgress: `บันทึกรูปถ่ายความคืบหน้าหน้างานจำนวน ${imgObjs.length} ภาพ`,
    materialForecast: '-',
    issuesAndRisks: 'หน้างานดำเนินไปตามแผนงานปกติ',
    nextWeekActions: '-',
    riskLevel: 'Low',
    images: imgObjs.map((img, idx) => ({
      base64Data: img.base64Data,
      mimeType: img.mimeType,
      isCover: idx === 0
    })),
    imageData: imgObjs[0].base64Data,
    mimeType: imgObjs[0].mimeType,
    createdAt: new Date().toISOString()
  };

  await dbSave('site_visits', siteLog);
  await loadSiteVisitLogsFromDB();
}

// ==========================================
// การจัดการรูปภาพประจำแต่ละกล่อง (เพิ่ม / ลบรูป / ตั้งเป็นรูปปก ⭐)
// ==========================================

/**
 * เรียกหน้าต่างเลือกไฟล์เพื่ออัปโหลดรูปเข้ากล่องที่กำหนด
 */
function triggerBoxPhotoUpload(visitId) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.onchange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleBoxPhotoUpload(visitId, e.target.files);
    }
  };
  input.click();
}

/**
 * บันทึกรูปภาพที่เลือกลงในการ์ดใบนั้นๆ (บีบอัดไม่เกิน 100 KB ต่อรูป)
 */
async function handleBoxPhotoUpload(visitId, files) {
  const item = siteVisitLogsGlobal.find(i => i.id === visitId);
  if (!item) return;

  if (!item.images) {
    item.images = [];
  }
  if (item.imageData && item.images.length === 0) {
    item.images.push({ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg', isCover: true });
  }

  const hadAnyCover = item.images.some(img => img && img.isCover);

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.type.startsWith('image/')) {
      try {
        const imgData = await compressImageToMaxKB(file, 100);
        item.images.push({
          base64Data: imgData.base64Data,
          mimeType: imgData.mimeType,
          isCover: !hadAnyCover && item.images.length === 0
        });
      } catch (err) {
        console.error('Box photo upload & compress error:', err);
      }
    }
  }

  if (item.images.length > 0) {
    item.imageData = item.images[0].base64Data;
    item.mimeType = item.images[0].mimeType;
  }

  await dbSave('site_visits', item);
  await loadSiteVisitLogsFromDB();
}

/**
 * กำหนดรูปภาพที่เลือกเป็น "รูปปก (Cover Photo ⭐)" เพื่อนำไปแสดงเด่นบนหน้า Executive One-Page ของ PowerPoint
 */
async function setCoverPhotoForBox(visitId, photoIdx) {
  const item = siteVisitLogsGlobal.find(i => i.id === visitId);
  if (!item) return;

  if (!Array.isArray(item.images) || item.images.length === 0) {
    if (item.imageData) {
      item.images = [{ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg', isCover: true }];
    } else {
      return;
    }
  }

  const isAlreadyCover = Boolean(item.images[photoIdx]?.isCover);
  item.images = item.images.map((img, idx) => ({
    ...img,
    isCover: isAlreadyCover ? false : (idx === photoIdx)
  }));

  await dbSave('site_visits', item);
  await loadSiteVisitLogsFromDB();
}

/**
 * ลบรูปภาพเฉพาะภาพที่เลือกออกจากกล่อง
 */
async function deleteSinglePhotoFromBox(visitId, photoIdx) {
  if (!confirm('ต้องการลบรูปภาพนี้ออกจากกล่องรายงานใช่หรือไม่?')) return;
  const item = siteVisitLogsGlobal.find(i => i.id === visitId);
  if (!item || !item.images) return;

  item.images.splice(photoIdx, 1);
  if (item.images.length > 0) {
    item.imageData = item.images[0].base64Data;
    item.mimeType = item.images[0].mimeType;
  } else {
    item.imageData = '';
    item.mimeType = '';
  }

  await dbSave('site_visits', item);
  await loadSiteVisitLogsFromDB();
}

// ==========================================
// AI Analysis Modal & Execution (gemini-3.5-flash-lite)
// สแกนข้อความหลายภาพรวมเป็น 1 กล่อง (ไม่เก็บรูปเอกสารที่สแกน)
// ==========================================
function openSiteVisitModal() {
  if (!geminiApiKey) {
    alert('กรุณาตั้งค่า Gemini API Key ก่อนใช้งานระบบอ่านรูปภาพ AI');
    openGeminiKeyModal();
    return;
  }
  populateMasterProjectSelect();
  const modal = document.getElementById('siteVisitModal');
  if (modal) modal.classList.remove('hidden');
}

function closeSiteVisitModal() {
  const modal = document.getElementById('siteVisitModal');
  if (modal) modal.classList.add('hidden');
}

function handleSiteVisitFilesSelected(files) {
  if (!files || files.length === 0) return;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.type.startsWith('image/')) {
      selectedSiteFiles.push(f);
    }
  }
  renderSiteImagesThumbnails();
}

function revokePreviewObjectUrls() {
  previewObjectUrlsCache.forEach(url => {
    try {
      URL.revokeObjectURL(url);
    } catch (_) {}
  });
  previewObjectUrlsCache = [];
}

function renderSiteImagesThumbnails() {
  const container = document.getElementById('selectedImagesPreviewContainer');
  const grid = document.getElementById('siteImagesThumbnailGrid');
  const countEl = document.getElementById('selectedImagesCount');
  if (!container || !grid) return;

  revokePreviewObjectUrls();

  if (selectedSiteFiles.length === 0) {
    container.classList.add('hidden');
    grid.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');
  if (countEl) countEl.textContent = selectedSiteFiles.length;

  grid.innerHTML = selectedSiteFiles.map((f, idx) => {
    const url = URL.createObjectURL(f);
    previewObjectUrlsCache.push(url);
    return `
      <div class="thumbnail-preview">
        <img src="${url}" alt="preview">
        <button type="button" class="remove-btn" onclick="removeSelectedSiteImage(${idx})">×</button>
      </div>
    `;
  }).join('');
}

function removeSelectedSiteImage(idx) {
  selectedSiteFiles.splice(idx, 1);
  renderSiteImagesThumbnails();
}

function clearSelectedSiteImages() {
  selectedSiteFiles = [];
  renderSiteImagesThumbnails();
}

function fileToBase64(file) {
  return compressImageToMaxKB(file, 100);
}

/**
 * วิเคราะห์ภาพทั้งหมดพร้อมกันใน 1 คำขอ แล้วบันทึกเป็น 1 กล่องสรุป (ไม่เก็บรูปเอกสารสแกน)
 */
async function processSiteVisitImagesWithAI() {
  if (!geminiApiKey) {
    alert('กรุณาตั้งค่า Gemini API Key ก่อน');
    openGeminiKeyModal();
    return;
  }

  if (selectedSiteFiles.length === 0) {
    alert('กรุณาเลือกรูปภาพอย่างน้อย 1 ภาพ');
    return;
  }

  const selectedTargetKey = document.getElementById('modalSiteProjectSelect')?.value || 'auto';
  const targetProjectObj = allProjectListGlobal.find(p => p.key === selectedTargetKey);

  const progressBar = document.getElementById('aiProcessProgressBar');
  const statusText = document.getElementById('aiProcessStatusText');
  const percentText = document.getElementById('aiProcessPercent');
  const fillBar = document.getElementById('aiProcessProgressFill');
  const startBtn = document.getElementById('startAiAnalysisBtn');

  if (progressBar) progressBar.classList.remove('hidden');
  if (startBtn) startBtn.disabled = true;

  try {
    if (statusText) statusText.textContent = `กำลังปรับขนาดและแปลงไฟล์รูปภาพ ${selectedSiteFiles.length} รูป (≤ 100 KB/รูป)...`;
    if (fillBar) fillBar.style.width = '30%';
    if (percentText) percentText.textContent = '30%';

    const imgObjs = [];
    for (let i = 0; i < selectedSiteFiles.length; i++) {
      const imgData = await compressImageToMaxKB(selectedSiteFiles[i], 100);
      imgObjs.push(imgData);
    }

    if (statusText) statusText.textContent = `กำลังวิเคราะห์และสังเคราะห์ข้อมูลด้วย gemini-3.5-flash-lite...`;
    if (fillBar) fillBar.style.width = '65%';
    if (percentText) percentText.textContent = '65%';

    const aiResult = await callGeminiFlashLiteVision(imgObjs, targetProjectObj);

    const currentDateStr = new Date().toLocaleDateString('th-TH', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });

    const rawAiProjId = String(aiResult.projectId || '').trim();
    const rawAiProjName = String(aiResult.projectName || '').trim();

    let resolvedProjectId = '';
    let resolvedProjectName = '';
    let autoMatchedInfo = null;

    if (targetProjectObj) {
      // ผู้ใช้เลือกโครงการเป้าหมายเอง -> ยึดตามโครงการที่เลือกเสมอ
      resolvedProjectId = targetProjectObj.id || rawAiProjId || 'Unknown';
      resolvedProjectName = targetProjectObj.name || rawAiProjName || 'ไม่ระบุชื่อโครงการ';
    } else {
      // โหมดเลือกอัตโนมัติ (auto) -> จับคู่กับโครงการที่มีอยู่ในระบบ (Sales / Dealer / Merge Rules)
      autoMatchedInfo = matchExistingProjectFromAiResult(rawAiProjId, rawAiProjName);
      if (autoMatchedInfo && autoMatchedInfo.project) {
        resolvedProjectId = autoMatchedInfo.project.id || rawAiProjId || 'Unknown';
        resolvedProjectName = autoMatchedInfo.project.name || rawAiProjName || 'ไม่ระบุชื่อโครงการ';
      } else {
        resolvedProjectId = rawAiProjId || 'Unknown';
        resolvedProjectName = rawAiProjName || 'ไม่ระบุชื่อโครงการ';
      }
    }

    const siteLog = {
      projectId: resolvedProjectId,
      projectName: resolvedProjectName,
      contractor: aiResult.contractor || '-',
      visitDate: aiResult.visitDate || currentDateStr,
      siteProgress: aiResult.siteProgress || '-',
      materialForecast: aiResult.materialForecast || '-',
      issuesAndRisks: aiResult.issuesAndRisks || '-',
      nextWeekActions: aiResult.nextWeekActions || '-',
      riskLevel: aiResult.riskLevel || 'Low',
      images: [],
      imageData: '',
      mimeType: '',
      createdAt: new Date().toISOString()
    };

    if (rawAiProjName && rawAiProjName !== resolvedProjectName) {
      siteLog.aiDetectedProjectName = rawAiProjName;
    }

    await dbSave('site_visits', siteLog);

    if (fillBar) fillBar.style.width = '100%';
    if (percentText) percentText.textContent = '100%';
    if (statusText) {
      if (autoMatchedInfo && autoMatchedInfo.project) {
        statusText.textContent = `จับคู่เข้าโครงการ "${resolvedProjectName}" (${resolvedProjectId}) อัตโนมัติเรียบร้อยแล้ว!`;
      } else {
        statusText.textContent = `วิเคราะห์และบันทึกข้อมูลโครงการ "${resolvedProjectName}" เรียบร้อยแล้ว!`;
      }
    }

    await loadSiteVisitLogsFromDB();

    setTimeout(() => {
      if (progressBar) progressBar.classList.add('hidden');
      if (startBtn) startBtn.disabled = false;
      clearSelectedSiteImages();
      closeSiteVisitModal();
    }, autoMatchedInfo ? 1100 : 600);
  } catch (err) {
    console.error('AI analysis failed:', err);
    alert('เกิดข้อผิดพลาดในการวิเคราะห์ AI: ' + err.message);
    if (progressBar) progressBar.classList.add('hidden');
    if (startBtn) startBtn.disabled = false;
  }
}

/**
 * เรียกใช้ Gemini API โดยระบุ Model เป็น gemini-3.5-flash-lite รองรับ Multi-Image
 */
async function callGeminiFlashLiteVision(imgObjs, targetProjectObj) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiApiKey}`;

  let existingProjectsPromptSection = '';
  if (!targetProjectObj) {
    const existingCandidates = getExistingProjectCandidates().slice(0, 250);
    if (existingCandidates.length > 0) {
      const catalogLines = existingCandidates
        .map(p => `- รหัส: ${p.id || '-'} | ชื่อโครงการ: ${p.name}`)
        .join('\n');
      existingProjectsPromptSection = `
รายชื่อโครงการที่มีอยู่ในระบบ Dashboard ปัจจุบัน (หากชื่อหรือรหัสโครงการในภาพตรงกันหรือหมายถึงโครงการเดียวกัน แม้จะย่อชื่อ สะกดต่างเล็กน้อย หรือมีคำว่าโครงการนำหน้า ให้เลือกใช้ "projectId" และ "projectName" ให้ตรงกับรายการด้านล่างนี้ทุกตัวอักษร):
${catalogLines}
`;
    }
  }

  const promptText = `
คุณเป็นผู้ช่วยวิศวกรและผู้จัดการฝ่ายขาย สรุปข้อมูลรายงานประวัติการเข้าเยี่ยมหน้างาน (Site Visit) จากภาพที่แนบมาทั้งหมดนี้ (มีจำนวน ${imgObjs.length} ภาพ อาจประกอบด้วยภาพสภาพหน้างาน ภาพเอกสาร หรือป้ายโครงการ ให้เชื่อมโยงและสังเคราะห์ข้อมูลทั้งหมดเข้าด้วยกันเป็นรายงานเดียว)
โครงการเป้าหมายเบื้องต้น: ${targetProjectObj ? `${targetProjectObj.name} (รหัส: ${targetProjectObj.id})` : 'ระบุจากข้อมูลในภาพและจับคู่กับรายชื่อโครงการที่มีอยู่ในระบบ'}
${existingProjectsPromptSection}
โปรดอ่านข้อความ ปริมาณสินค้า วันที่ และความคืบหน้า แล้วตอบกลับเป็นรูปแบบ JSON บริสุทธิ์ (Pure JSON) เท่านั้น โดยมีโครงสร้างดังนี้:
{
  "projectId": "รหัสโครงการ เช่น P000422560 (หากตรงกับโครงการในระบบให้ใช้รหัสจากระบบเป๊ะๆ ถ้าไม่มีให้ใส่ว่าง)",
  "projectName": "ชื่อโครงการ (หากตรงกับโครงการในระบบให้ใช้ชื่อจากระบบเป๊ะๆ เพื่อเชื่อมเข้า Dashboard อัตโนมัติ)",
  "contractor": "ชื่อบริษัทผู้รับเหมา (เช่น บ.ซี.อี.เอส. จก.)",
  "visitDate": "วันที่และเวลาเข้าเยี่ยม เช่น 05/11/2026",
  "siteProgress": "สรุปแผนงานและความคืบหน้าหน้างาน และการใช้งานสินค้าปัจจุบันอย่างกระชับ สังเคราะห์จากทุกภาพรวมกัน",
  "materialForecast": "สินค้าที่มีแผนเรียกเข้า / แผน Material Forecast สัปดาห์หน้า",
  "issuesAndRisks": "ปัญหาหน้างาน สภาพอากาศ หรือข้อกังวลจากลูกค้า (หากไม่มีให้ระบุว่า หน้างานดำเนินไปตามแผนงานปกติ)",
  "nextWeekActions": "การประสานงานแก้ไข หรือสิ่งที่ต้องติดตามต่อในสัปดาห์หน้า",
  "riskLevel": "Low หรือ Medium หรือ High"
}
ห้ามใส่ข้อความเกริ่นนำหรือคำลงท้ายใดๆ ส่งกลับเฉพาะ JSON String เท่านั้น
`;

  const parts = [{ text: promptText }];
  imgObjs.forEach(img => {
    parts.push({
      inline_data: {
        mime_type: img.mimeType,
        data: img.base64Data
      }
    });
  });

  const payload = {
    contents: [{ parts: parts }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json"
    }
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`Gemini API Error (${response.status}): ${errBody}`);
  }

  const resData = await response.json();
  const rawText = resData.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

  try {
    const cleanJsonStr = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    return JSON.parse(cleanJsonStr);
  } catch (parseErr) {
    console.error('Failed to parse AI JSON:', rawText);
    return {
      projectId: targetProjectObj ? targetProjectObj.id : '',
      projectName: targetProjectObj ? targetProjectObj.name : 'รายงานหน้างาน',
      siteProgress: rawText.slice(0, 200),
      riskLevel: 'Low'
    };
  }
}

async function loadSiteVisitLogsFromDB() {
  siteVisitLogsGlobal = await dbGetAll('site_visits');
  updateSiteVisitStorageBadge(siteVisitLogsGlobal);
  renderWeeklySiteVisitDashboard();
}

/**
 * ลบรายการการ์ดรายงานหน้างานทั้งกล่อง
 */
async function deleteSingleSiteVisit(id) {
  if (!confirm('ต้องการลบรายการรายงานหน้างานนี้ใช่หรือไม่?')) return;
  await dbDelete('site_visits', id);
  await loadSiteVisitLogsFromDB();
}

// ==========================================
// ระบบเพิ่มรายงานแบบกรอกเอง (Manual Entry) & แก้ไขข้อความรายงาน (Edit Modal)
// ==========================================
function openManualSiteVisitModal() {
  const titleEl = document.getElementById('editSiteVisitModalTitle');
  const subtitleEl = document.getElementById('editSiteVisitModalSubtitle');
  const saveBtnEl = document.getElementById('saveEditSiteVisitBtn');

  if (titleEl) titleEl.textContent = 'เพิ่มรายงานหน้างานใหม่ (Manual Entry)';
  if (subtitleEl) subtitleEl.textContent = 'จดบันทึกความคืบหน้า แผนเรียกสินค้า และความเสี่ยงได้ทันที (แนบรูปเพิ่มทีหลังได้)';
  if (saveBtnEl) saveBtnEl.innerHTML = '<span>➕</span> บันทึกรายงานใหม่';

  const currentDateStr = new Date().toLocaleDateString('th-TH', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  let defaultProjName = '';
  let defaultProjId = '';
  if (selectedMasterProject !== 'all') {
    const proj = projectsMapGlobal[selectedMasterProject];
    if (proj) {
      defaultProjName = proj.name || '';
      defaultProjId = proj.id || '';
    } else {
      defaultProjName = selectedMasterProject;
    }
  }

  document.getElementById('editVisitId').value = '';
  document.getElementById('editProjectName').value = defaultProjName;
  document.getElementById('editProjectId').value = defaultProjId;
  document.getElementById('editContractor').value = '';
  document.getElementById('editVisitDate').value = currentDateStr;
  document.getElementById('editRiskLevel').value = 'Low';
  document.getElementById('editSiteProgress').value = '';
  document.getElementById('editMaterialForecast').value = '';
  document.getElementById('editIssuesAndRisks').value = 'หน้างานดำเนินไปตามแผนงานปกติ';
  document.getElementById('editNextWeekActions').value = '';

  const modal = document.getElementById('editSiteVisitModal');
  if (modal) modal.classList.remove('hidden');
}

function openEditSiteVisitModal(id) {
  const item = siteVisitLogsGlobal.find(i => i.id === id);
  if (!item) return;

  const titleEl = document.getElementById('editSiteVisitModalTitle');
  const subtitleEl = document.getElementById('editSiteVisitModalSubtitle');
  const saveBtnEl = document.getElementById('saveEditSiteVisitBtn');

  if (titleEl) titleEl.textContent = 'แก้ไขข้อมูลรายงานหน้างาน';
  if (subtitleEl) subtitleEl.textContent = 'ปรับแต่งข้อความ ความคืบหน้า และแผนงานได้โดยตรง';
  if (saveBtnEl) saveBtnEl.innerHTML = '<span>💾</span> บันทึกการแก้ไข';

  document.getElementById('editVisitId').value = item.id;
  document.getElementById('editProjectName').value = item.projectName || '';
  document.getElementById('editProjectId').value = item.projectId || '';
  document.getElementById('editContractor').value = item.contractor || '';
  document.getElementById('editVisitDate').value = item.visitDate || '';
  document.getElementById('editRiskLevel').value = item.riskLevel || 'Low';
  document.getElementById('editSiteProgress').value = item.siteProgress || '';
  document.getElementById('editMaterialForecast').value = item.materialForecast || '';
  document.getElementById('editIssuesAndRisks').value = item.issuesAndRisks || '';
  document.getElementById('editNextWeekActions').value = item.nextWeekActions || '';

  const modal = document.getElementById('editSiteVisitModal');
  if (modal) modal.classList.remove('hidden');
}

function closeEditSiteVisitModal() {
  const modal = document.getElementById('editSiteVisitModal');
  if (modal) modal.classList.add('hidden');
}

async function saveEditSiteVisit() {
  const rawId = (document.getElementById('editVisitId')?.value || '').trim();
  const projectNameVal = document.getElementById('editProjectName').value.trim();

  if (!projectNameVal) {
    alert('กรุณาระบุชื่อโครงการ');
    return;
  }

  const projectIdVal = document.getElementById('editProjectId').value.trim();
  const contractorVal = document.getElementById('editContractor').value.trim() || '-';
  const visitDateVal = document.getElementById('editVisitDate').value.trim() || new Date().toLocaleDateString('th-TH');
  const riskLevelVal = document.getElementById('editRiskLevel').value || 'Low';
  const siteProgressVal = document.getElementById('editSiteProgress').value.trim() || '-';
  const materialForecastVal = document.getElementById('editMaterialForecast').value.trim() || '-';
  const issuesAndRisksVal = document.getElementById('editIssuesAndRisks').value.trim() || '-';
  const nextWeekActionsVal = document.getElementById('editNextWeekActions').value.trim() || '-';

  if (!rawId) {
    // โหมดสร้างรายงานใหม่ (Manual Entry)
    const newLog = {
      projectId: projectIdVal,
      projectName: projectNameVal,
      contractor: contractorVal,
      visitDate: visitDateVal,
      siteProgress: siteProgressVal,
      materialForecast: materialForecastVal,
      issuesAndRisks: issuesAndRisksVal,
      nextWeekActions: nextWeekActionsVal,
      riskLevel: riskLevelVal,
      images: [],
      imageData: '',
      mimeType: '',
      createdAt: new Date().toISOString()
    };
    await dbSave('site_visits', newLog);
    await loadSiteVisitLogsFromDB();
    closeEditSiteVisitModal();
    return;
  }

  const id = parseInt(rawId, 10);
  const item = siteVisitLogsGlobal.find(i => i.id === id);
  if (!item) return;

  item.projectName = projectNameVal;
  item.projectId = projectIdVal;
  item.contractor = contractorVal;
  item.visitDate = visitDateVal;
  item.riskLevel = riskLevelVal;
  item.siteProgress = siteProgressVal;
  item.materialForecast = materialForecastVal;
  item.issuesAndRisks = issuesAndRisksVal;
  item.nextWeekActions = nextWeekActionsVal;

  await dbSave('site_visits', item);
  await loadSiteVisitLogsFromDB();
  closeEditSiteVisitModal();
}

/**
 * ส่งออกรายงานประวัติการตรวจหน้างาน (Site Visit) เป็นไฟล์ Excel (.xlsx)
 * โดยจะกรองข้อมูลตาม Master Project Filter ปัจจุบันอัตโนมัติ
 */
function exportSiteVisitsToExcel() {
  if (!siteVisitLogsGlobal || siteVisitLogsGlobal.length === 0) {
    alert('ไม่มีข้อมูลรายงานหน้างานสำหรับ Export');
    return;
  }

  let list = siteVisitLogsGlobal;
  if (selectedMasterProject !== 'all') {
    list = siteVisitLogsGlobal.filter(item => doesVisitMatchMasterProject(item));
  }

  if (list.length === 0) {
    alert('ไม่พบข้อมูลรายงานหน้างานสำหรับโครงการที่เลือก');
    return;
  }

  const excelData = list.map(item => {
    const imgCount = (item.images && item.images.length > 0)
      ? item.images.length
      : (item.imageData ? 1 : 0);

    let riskLabel = 'ปกติ (Low Risk)';
    if (item.riskLevel === 'High') riskLabel = 'วิกฤต (High Risk)';
    else if (item.riskLevel === 'Medium') riskLabel = 'เฝ้าระวัง (Medium Risk)';

    return {
      "รหัสโครงการ": item.projectId || '-',
      "ชื่อโครงการ": item.projectName || '-',
      "ผู้รับเหมา": item.contractor || '-',
      "วันที่เข้าตรวจ": item.visitDate || '-',
      "ระดับความเสี่ยง": riskLabel,
      "ความคืบหน้า & การใช้งานสินค้า": item.siteProgress || '-',
      "แผนเรียกสินค้า (Material Forecast)": item.materialForecast || '-',
      "ปัญหา / ความเสี่ยง": item.issuesAndRisks || '-',
      "สิ่งที่ต้องติดตามสัปดาห์หน้า": item.nextWeekActions || '-',
      "จำนวนรูปภาพที่แนบ": imgCount,
      "วันที่บันทึกระบบ": item.createdAt ? new Date(item.createdAt).toLocaleString('th-TH') : '-'
    };
  });

  const projSuffix = selectedMasterProject !== 'all' ? `_${selectedMasterProject}` : '_All_Projects';
  downloadExcel(excelData, `Weekly_Site_Visits${projSuffix}`, 'Site_Visits');
}

/**
 * Render รายการรายงานหน้างาน พร้อม Mini-KPI โครงการ, ปุ่มตั้งรูปปก ⭐, ปุ่มอัปโหลดรูปประจำกล่อง และ Lightbox แบบไม่ฝัง Base64
 */
function renderWeeklySiteVisitDashboard() {
  const emptyState = document.getElementById('weeklyEmptyState');
  const cardsGrid = document.getElementById('weeklyCardsGrid');

  if (!siteVisitLogsGlobal || siteVisitLogsGlobal.length === 0) {
    if (emptyState) emptyState.classList.remove('hidden');
    if (cardsGrid) cardsGrid.classList.add('hidden');
    return;
  }

  let list = siteVisitLogsGlobal;
  if (selectedMasterProject !== 'all') {
    list = siteVisitLogsGlobal.filter(item => doesVisitMatchMasterProject(item));
  }

  if (list.length === 0) {
    if (emptyState) {
      emptyState.classList.remove('hidden');
      emptyState.innerHTML = `
        <span class="text-3xl">🔍</span>
        <p class="text-sm font-semibold text-slate-700 mt-2">ไม่พบประวัติการเข้าเยี่ยมสำหรับโครงการนี้</p>
        <p class="text-xs text-slate-400 mt-0.5">โปรดเลือกโครงการอื่น หรือกดเพิ่มรูปภาพ/รายงานใหม่</p>
      `;
    }
    if (cardsGrid) cardsGrid.classList.add('hidden');
    return;
  }

  if (emptyState) emptyState.classList.add('hidden');
  if (cardsGrid) {
    cardsGrid.classList.remove('hidden');
    list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    cardsGrid.innerHTML = list.map(item => {
      let riskBadgeClass = 'risk-badge-low';
      let riskText = 'ปกติ (Low Risk)';
      if (item.riskLevel === 'High') {
        riskBadgeClass = 'risk-badge-high';
        riskText = 'วิกฤต (High Risk)';
      } else if (item.riskLevel === 'Medium') {
        riskBadgeClass = 'risk-badge-medium';
        riskText = 'เฝ้าระวัง (Medium Risk)';
      }

      // ดึง Mini-KPI ยอดขายของโครงการนี้มาแสดงเชื่อมโยงกับการ์ดหน้างาน
      let miniKpiHtml = '';
      if (typeof getProjectSalesMiniKpi === 'function') {
        const kpi = getProjectSalesMiniKpi(item.projectId, item.projectName);
        if (kpi && kpi.hasData) {
          const inactiveBadge = kpi.inactiveCount > 0
            ? `<span class="ml-1 px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">ยอดหาย ${kpi.inactiveCount}</span>`
            : '';
          miniKpiHtml = `
            <div class="site-mini-kpi mt-3 text-[11px]">
              <div>
                <div class="text-[10px] text-slate-400">โอกาส (Ropp)</div>
                <div class="font-bold text-slate-800 tabular-nums truncate">${formatNumber(kpi.ropp)}</div>
              </div>
              <div>
                <div class="text-[10px] text-slate-400">ยอดจริง (${escapeHtml(kpi.sourceLabel)})</div>
                <div class="font-bold text-emerald-600 tabular-nums truncate">${formatNumber(kpi.act)}</div>
              </div>
              <div>
                <div class="text-[10px] text-slate-400">% Realized ${inactiveBadge}</div>
                <div class="font-bold text-indigo-600 tabular-nums">${kpi.rate.toFixed(1)}% <span class="text-[9px] font-normal text-slate-400">(${kpi.unitSuffix})</span></div>
              </div>
            </div>
          `;
        }
      }

      // ดึงรูปภาพหน้างานทั้งหมดของกล่องนี้
      const imagesList = (item.images && item.images.length > 0)
        ? item.images
        : (item.imageData ? [{ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg', isCover: true }] : []);

      let photoHtml = '';

      if (imagesList.length === 0) {
        photoHtml = `
          <div class="mt-3">
            <div class="p-3.5 rounded-xl border border-dashed border-sky-300 hover:border-sky-500 bg-sky-50/30 hover:bg-sky-50/70 flex items-center justify-between cursor-pointer transition-all"
                 onclick="triggerBoxPhotoUpload(${item.id})">
              <div class="flex items-center gap-2">
                <span class="text-xl">📷</span>
                <div>
                  <div class="text-xs font-semibold text-sky-900">ยังไม่มีรูปถ่ายหน้างานในกล่องนี้</div>
                  <div class="text-[10px] text-slate-400">คลิกเพื่ออัปโหลดรูปภาพไซต์งาน (เพิ่มได้หลายรูป, ย่อ ≤ 100 KB อัตโนมัติ)</div>
                </div>
              </div>
              <button type="button" class="text-xs bg-sky-600 hover:bg-sky-700 text-white font-semibold px-2.5 py-1 rounded-lg shadow-sm">
                + เพิ่มรูป
              </button>
            </div>
          </div>
        `;
      } else {
        const gridColsClass = imagesList.length === 1 ? 'grid-cols-1' : 'grid-cols-2';
        const imgHeightClass = imagesList.length === 1 ? 'h-52 sm:h-60' : 'h-36 sm:h-44';

        photoHtml = `
          <div class="mt-3 space-y-2">
            <div class="flex justify-between items-center text-[11px] font-semibold text-slate-600">
              <span class="flex items-center gap-1">📸 รูปถ่ายหน้างาน (${imagesList.length} รูป):</span>
              <button type="button" onclick="triggerBoxPhotoUpload(${item.id})"
                      class="inline-flex items-center gap-1 text-[11px] text-sky-600 hover:text-sky-800 font-semibold bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2 py-0.5 rounded-md transition-colors">
                <span>➕</span> เพิ่มรูปในกล่องนี้
              </button>
            </div>
            <div class="grid ${gridColsClass} gap-2">
              ${imagesList.map((imgObj, pIdx) => {
                const isCover = Boolean(imgObj.isCover);
                const mime = imgObj.mimeType || 'image/jpeg';
                return `
                  <div class="rounded-xl overflow-hidden border ${isCover ? 'border-amber-400 ring-2 ring-amber-300/60' : 'border-slate-200'} bg-slate-100 relative group cursor-pointer shadow-sm"
                       onclick="openImageLightboxByIndex(${item.id}, ${pIdx})">
                    <img src="data:${mime};base64,${imgObj.base64Data}" alt="Site Photo"
                         class="w-full ${imgHeightClass} object-cover group-hover:scale-105 transition-transform duration-200">
                    <div class="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1 text-white text-[11px] font-semibold backdrop-blur-[1px]">
                      <span>🔍 ซูมภาพ</span>
                    </div>
                    <!-- ปุ่มตั้งเป็นรูปปกสำหรับ PPTX One-Page -->
                    <button type="button"
                            onclick="event.stopPropagation(); setCoverPhotoForBox(${item.id}, ${pIdx})"
                            title="${isCover ? 'รูปปกสำหรับสไลด์ One-Page (คลิกเพื่อยกเลิก)' : 'ตั้งเป็นรูปปกสำหรับสไลด์ One-Page'}"
                            class="cover-photo-btn ${isCover ? 'is-cover' : ''}">
                      <span>${isCover ? '⭐ ปก' : '☆ ตั้งปก'}</span>
                    </button>
                    <!-- ปุ่มลบเฉพาะรูปนี้ -->
                    <button type="button"
                            onclick="event.stopPropagation(); deleteSinglePhotoFromBox(${item.id}, ${pIdx})"
                            title="ลบรูปนี้ออกจากกล่อง"
                            class="absolute top-2 right-2 bg-rose-600/90 hover:bg-rose-700 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold shadow-md transition-all z-10">
                      ×
                    </button>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }

      return `
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between space-y-4 hover:border-sky-300 transition-colors">
          <div>
            <!-- Header การ์ด พร้อมปุ่มลบกล่องนี้ -->
            <div class="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-base font-bold text-slate-900">${escapeHtml(item.projectName)}</span>
                  ${item.projectId && item.projectId !== '-' ? `<span class="bg-sky-50 text-sky-700 text-[10px] font-mono px-2 py-0.5 rounded font-semibold">${escapeHtml(item.projectId)}</span>` : ''}
                </div>
                <div class="text-[11px] text-slate-500 mt-0.5">
                  ผู้รับเหมา: <span class="font-medium text-slate-700">${escapeHtml(item.contractor || '-')}</span> | วันที่: <span class="font-medium text-slate-700">${escapeHtml(item.visitDate || '-')}</span>
                </div>
              </div>
              <div class="flex items-center gap-1.5">
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${riskBadgeClass} whitespace-nowrap">
                  ${riskText}
                </span>
                <button onclick="deleteSingleSiteVisit(${item.id})" title="ลบรายการนี้ทั้งกล่อง"
                        class="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                </button>
              </div>
            </div>

            <!-- Mini-KPI ยอดขายโครงการ -->
            ${miniKpiHtml}

            <!-- โซนรูปถ่ายหน้างานประจำกล่อง -->
            ${photoHtml}

            <!-- ข้อมูลสรุปความคืบหน้า -->
            <div class="mt-3 space-y-2 text-xs">
              <div class="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                <div class="font-bold text-slate-700 flex items-center gap-1.5 mb-1">
                  <span>🏗️</span> ความคืบหน้า &amp; การใช้งานสินค้า:
                </div>
                <p class="text-slate-600 leading-relaxed whitespace-pre-line">${escapeHtml(item.siteProgress || '-')}</p>
              </div>

              <div class="bg-indigo-50/50 p-2.5 rounded-lg border border-indigo-100/60">
                <div class="font-bold text-indigo-900 flex items-center gap-1.5 mb-1">
                  <span>🚚</span> แผนเรียกสินค้า (Material Forecast):
                </div>
                <p class="text-indigo-950 leading-relaxed whitespace-pre-line">${escapeHtml(item.materialForecast || '-')}</p>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div class="bg-rose-50/40 p-2.5 rounded-lg border border-rose-100">
                  <div class="font-bold text-rose-800 flex items-center gap-1.5 mb-1">
                    <span>⚠️</span> ปัญหา/ความเสี่ยง:
                  </div>
                  <p class="text-rose-900 leading-relaxed whitespace-pre-line">${escapeHtml(item.issuesAndRisks || '-')}</p>
                </div>

                <div class="bg-emerald-50/40 p-2.5 rounded-lg border border-emerald-100">
                  <div class="font-bold text-emerald-800 flex items-center gap-1.5 mb-1">
                    <span>📋</span> สิ่งที่ต้องติดตาม:
                  </div>
                  <p class="text-emerald-950 leading-relaxed whitespace-pre-line">${escapeHtml(item.nextWeekActions || '-')}</p>
                </div>
              </div>
            </div>
          </div>

          <!-- ท้ายการ์ด: เวลาบันทึก + ปุ่มแก้ไข + ปุ่มคัดลอก + ปุ่มลบ -->
          <div class="pt-2 border-t border-slate-100 flex flex-wrap justify-between items-center gap-2 text-[11px] text-slate-400">
            <span>บันทึกเมื่อ: ${new Date(item.createdAt).toLocaleString('th-TH')}</span>
            <div class="flex items-center gap-2.5">
              <button onclick="openEditSiteVisitModal(${item.id})" class="text-amber-600 hover:text-amber-800 font-semibold flex items-center gap-1 hover:underline">
                <span>✏️</span> แก้ไข
              </button>
              <button onclick="copySingleProjectSummary(${item.id})" class="text-sky-600 hover:text-sky-800 font-semibold flex items-center gap-1 hover:underline">
                <span>📋</span> คัดลอก
              </button>
              <button onclick="deleteSingleSiteVisit(${item.id})" class="text-rose-500 hover:text-rose-700 font-semibold flex items-center gap-0.5 hover:underline">
                <span>🗑️</span> ลบ
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }
}

/**
 * เปิด Lightbox โดยอ้างอิงจาก visitId และ photoIdx แทนการฝัง Base64 ลงใน onclick (ลดขนาด DOM)
 */
function openImageLightboxByIndex(visitId, photoIdx) {
  const item = siteVisitLogsGlobal.find(i => i.id === visitId);
  if (!item) return;

  const imagesList = (item.images && item.images.length > 0)
    ? item.images
    : (item.imageData ? [{ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg' }] : []);

  const imgObj = imagesList[photoIdx];
  if (!imgObj || !imgObj.base64Data) return;

  const caption = `${item.projectName || 'รูปถ่ายหน้างาน'} (รูปที่ ${photoIdx + 1}/${imagesList.length})`;
  openImageLightbox(imgObj.base64Data, caption, imgObj.mimeType || 'image/jpeg');
}

function openImageLightbox(base64Data, caption, mimeType = 'image/jpeg') {
  const modal = document.getElementById('imageLightboxModal');
  const img = document.getElementById('lightboxImage');
  const cap = document.getElementById('lightboxCaption');
  if (modal && img) {
    const cleanB64 = String(base64Data || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    img.src = `data:${mimeType || 'image/jpeg'};base64,${cleanB64}`;
    if (cap) cap.textContent = caption || 'รูปถ่ายหน้างาน';
    modal.classList.remove('hidden');
  }
}

function closeImageLightbox() {
  const modal = document.getElementById('imageLightboxModal');
  if (modal) modal.classList.add('hidden');
}

function copyWeeklySummaryText() {
  if (!siteVisitLogsGlobal || siteVisitLogsGlobal.length === 0) {
    alert('ไม่มีข้อมูลสรุปหน้างานสำหรับคัดลอก');
    return;
  }

  let list = siteVisitLogsGlobal;
  if (selectedMasterProject !== 'all') {
    list = siteVisitLogsGlobal.filter(i => doesVisitMatchMasterProject(i));
  }

  if (list.length === 0) {
    alert('ไม่พบข้อมูลสรุปหน้างานสำหรับโครงการที่เลือก');
    return;
  }

  let text = `📢 สรุปรายงานหน้างานและแผนสินค้าประจำสัปดาห์\n---------------------------------------\n`;
  list.forEach((item, idx) => {
    text += `\n[${idx + 1}] โครงการ: ${item.projectName} (${item.projectId || '-'})\n`;
    text += `👤 ผรม.: ${item.contractor || '-'}\n`;
    text += `📅 วันที่เข้าเยี่ยม: ${item.visitDate || '-'}\n`;
    text += `🏗️ ความคืบหน้า: ${item.siteProgress || '-'}\n`;
    text += `🚚 แผนเรียกสินค้า: ${item.materialForecast || '-'}\n`;
    text += `⚠️ ปัญหา/ข้อกังวล: ${item.issuesAndRisks || '-'}\n`;
    text += `📋 Action สัปดาห์หน้า: ${item.nextWeekActions || '-'}\n`;
    text += `---------------------------------------\n`;
  });

  navigator.clipboard.writeText(text).then(() => {
    alert('คัดลอกข้อความสรุปรายสัปดาห์เรียบร้อยแล้ว สามารถนำไปวางใน LINE หรืออีเมลได้ทันที');
  }).catch(err => {
    console.error('Copy failed:', err);
  });
}

function copySingleProjectSummary(id) {
  const item = siteVisitLogsGlobal.find(i => i.id === id);
  if (!item) return;

  let text = `📢 รายงานความคืบหน้าหน้างาน: ${item.projectName} (${item.projectId || '-'})\n`;
  text += `👤 ผรม.: ${item.contractor || '-'}\n`;
  text += `📅 วันที่เข้าเยี่ยม: ${item.visitDate || '-'}\n`;
  text += `🏗️ ความคืบหน้า: ${item.siteProgress || '-'}\n`;
  text += `🚚 แผนเรียกสินค้า: ${item.materialForecast || '-'}\n`;
  text += `⚠️ ปัญหา/ข้อกังวล: ${item.issuesAndRisks || '-'}\n`;
  text += `📋 Action สัปดาห์หน้า: ${item.nextWeekActions || '-'}\n`;

  navigator.clipboard.writeText(text).then(() => {
    alert(`คัดลอกข้อความสรุปโครงการ ${item.projectName} เรียบร้อยแล้ว`);
  });
}

async function clearSiteVisitData() {
  if (!confirm('ต้องการล้างข้อมูลประวัติรายงานหน้างานทั้งหมดใช่หรือไม่?')) return;
  await dbClearStore('site_visits');
  siteVisitLogsGlobal = [];
  updateSiteVisitStorageBadge([]);
  renderWeeklySiteVisitDashboard();
  alert('ล้างข้อมูลเรียบร้อยแล้ว');
}

window.openCompressExistingPhotosModal = openCompressExistingPhotosModal;
window.closeCompressExistingPhotosModal = closeCompressExistingPhotosModal;
window.updateCompressPhotosModalStats = updateCompressPhotosModalStats;
window.executeCompressExistingPhotos = executeCompressExistingPhotos;
window.openManualSiteVisitModal = openManualSiteVisitModal;
window.setCoverPhotoForBox = setCoverPhotoForBox;
window.openImageLightboxByIndex = openImageLightboxByIndex;
window.updateSiteVisitStorageBadge = updateSiteVisitStorageBadge;