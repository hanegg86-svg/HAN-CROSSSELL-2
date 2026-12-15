/**
 * Interactive Project Location Map Module (map.js)
 * แสดงแผนที่ตำแหน่งโครงการ (Leaflet.js) ในแท็บ Overview พร้อมเชื่อมโยง 2 ทางกับ Master Project Filter
 * คุณสมบัติ:
 * 1. กดที่หมุดโครงการ -> เลือกโครงการนั้นเข้า Master Filter ทันที พร้อม Popup Mini-KPI และปุ่มลัด
 * 2. เลือกโครงการจาก Dropdown ด้านบน -> แผนที่ซูม (flyTo) ตามอัตโนมัติ
 * 3. ระบบปักหมุดสำหรับไฟล์ CSV ที่ไม่มีพิกัด: วางลิงก์ Google Maps / พิมพ์ lat,lng / จิ้มบนแผนที่ (Click-to-Pin) / ดึง GPS ปัจจุบัน
 * 4. จัดเก็บพิกัดใน IndexedDB (settings -> 'project_locations') และเชื่อมกับ Backup/Restore JSON
 * 5. รองรับ Export แผนที่ลงทั้ง Interactive HTML Slides (Leaflet จริง) และ PowerPoint (.pptx ผ่าน Off-screen Canvas Tile Compositor พร้อม Offline Fallback)
 */

let projectMapInstance = null;
let projectMapMarkersLayer = null;
let projectMapTileLayers = {};
let currentProjectMapTileKey = 'street';
let projectMapStatusFilter = 'all'; // 'all' | 'star' | 'push' | 'risk'
let projectMapPinPickerMode = false;
let projectMapPinPickerTargetKey = '';
let projectMapRenderedMarkersByKey = {};
let lastMapAutoFocusedKey = null;

// ==========================================
// 1. Helpers: Lookup & Coordinate Parsing
// ==========================================

function getProjectLocation(projId, projName, projKey = '') {
  if (!projectLocationsMap || typeof projectLocationsMap !== 'object') return null;

  const cleanKey = String(projKey || '').trim();
  const cleanId = String(projId || '').trim();
  const cleanName = String(projName || '').trim();

  if (cleanKey && projectLocationsMap[cleanKey]) return projectLocationsMap[cleanKey];
  if (cleanId && cleanId !== '-' && projectLocationsMap[cleanId]) return projectLocationsMap[cleanId];
  if (cleanName && projectLocationsMap[cleanName]) return projectLocationsMap[cleanName];

  const lowerName = cleanName.toLowerCase();
  for (const [k, loc] of Object.entries(projectLocationsMap)) {
    if (!loc) continue;
    if (cleanId && cleanId !== '-' && loc.projectId && loc.projectId === cleanId) return loc;
    if (lowerName && (k.toLowerCase() === lowerName || (loc.projectName && loc.projectName.toLowerCase() === lowerName))) {
      return loc;
    }
  }
  return null;
}

function getAllKnownProjectsForMap() {
  const map = new Map();

  if (Array.isArray(projectList)) {
    projectList.forEach(p => {
      if (!p) return;
      const key = String(p.key || p.id || p.name || '').trim();
      if (!key) return;
      map.set(key, {
        key,
        id: String(p.id || '').trim(),
        name: String(p.name || p.id || 'ไม่ระบุชื่อโครงการ').trim(),
        totalRopp: p.totalRopp || 0,
        totalAct: p.totalAct || 0,
        remainingGap: p.remainingGap !== undefined ? p.remainingGap : Math.max(0, (p.totalRopp || 0) - (p.totalAct || 0)),
        rate: p.rate || 0,
        boughtProducts: Array.isArray(p.boughtProducts) ? p.boughtProducts : []
      });
    });
  }

  if (Array.isArray(allProjectListGlobal)) {
    allProjectListGlobal.forEach(p => {
      if (!p) return;
      const key = String(p.key || p.id || p.name || '').trim();
      if (!key || map.has(key)) return;
      map.set(key, {
        key,
        id: String(p.id || '').trim(),
        name: String(p.name || p.id || 'ไม่ระบุชื่อโครงการ').trim(),
        totalRopp: 0,
        totalAct: 0,
        remainingGap: 0,
        rate: 0,
        boughtProducts: []
      });
    });
  }

  return Array.from(map.values());
}

/**
 * แกะค่าพิกัด Latitude, Longitude จากข้อความหรือ URL ของ Google Maps
 */
function parseCoordinatesFromInput(rawInput) {
  const text = String(rawInput || '').trim();
  if (!text) return null;

  const isValidCoord = (lat, lng) =>
    !isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;

  // 1. รูปแบบ !3dLAT!4dLNG (พิกัดหมุดจริงในลิงก์ Google Maps Place)
  const bangMatch = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (bangMatch) {
    const lat = parseFloat(bangMatch[1]);
    const lng = parseFloat(bangMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  // 2. รูปแบบ ?q=LAT,LNG หรือ &query=LAT,LNG หรือ &ll=LAT,LNG หรือ destination=LAT,LNG
  const queryMatch = text.match(/[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?)[,\s+]+(-?\d+(?:\.\d+)?)/i);
  if (queryMatch) {
    const lat = parseFloat(queryMatch[1]);
    const lng = parseFloat(queryMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  // 3. รูปแบบ @LAT,LNG (จุดศูนย์กลางหน้าจอในลิงก์ Google Maps)
  const atMatch = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  // 4. รูปแบบพิกัดตรงๆ เช่น "13.7563, 100.5018" หรือ "13.7563 100.5018"
  const plainMatch = text.match(/(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/);
  if (plainMatch) {
    const lat = parseFloat(plainMatch[1]);
    const lng = parseFloat(plainMatch[2]);
    if (isValidCoord(lat, lng)) return { lat, lng };
  }

  return null;
}

function getLatestSiteVisitRiskForProject(projId, projName) {
  if (!Array.isArray(siteVisitLogsGlobal) || siteVisitLogsGlobal.length === 0) return 'Low';
  const cleanId = String(projId || '').trim();
  const cleanName = String(projName || '').trim().toLowerCase();

  const matched = siteVisitLogsGlobal.filter(v => {
    const vId = String(v.projectId || '').trim();
    const vName = String(v.projectName || '').trim().toLowerCase();
    return (cleanId && cleanId !== '-' && vId === cleanId) || (cleanName && vName === cleanName);
  });

  if (matched.length === 0) return 'Low';
  matched.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  if (matched.some(v => v.riskLevel === 'High')) return 'High';
  if (matched.some(v => v.riskLevel === 'Medium')) return 'Medium';
  return matched[0].riskLevel || 'Low';
}

function classifyProjectMapStatus(proj, avgRopp, miniKpi) {
  const ropp = miniKpi ? miniKpi.ropp : (proj.totalRopp || 0);
  const rate = miniKpi ? miniKpi.rate : (proj.rate || 0);

  // ใช้เกณฑ์และสีเดียวกับกราฟแผนผังพอร์ตโครงการ (Portfolio Quadrant) 100%
  if (rate >= 50) {
    return {
      code: 'star',
      label: 'ผลงานดี / ขยายผล (Realized ≥ 50%)',
      color: '#059669',
      bgSoft: '#ecfdf5',
      textColor: '#047857'
    };
  }
  if (ropp >= avgRopp) {
    return {
      code: 'push',
      label: 'เป้าหมายเร่งปิดการขาย (Ropp สูง)',
      color: '#d97706',
      bgSoft: '#fffbeb',
      textColor: '#b45309'
    };
  }
  return {
    code: 'monitor',
    label: 'ติดตามทั่วไป',
    color: '#4f46e5',
    bgSoft: '#eef2ff',
    textColor: '#3730a3'
  };
}

// ==========================================
// 2. Leaflet Map Initialization & Rendering
// ==========================================

function initProjectMapIfNeeded() {
  const container = document.getElementById('projectMapContainer');
  if (!container || typeof L === 'undefined') return false;

  if (projectMapInstance) return true;

  projectMapInstance = L.map(container, {
    center: [13.7563, 100.5018],
    zoom: 6,
    zoomControl: true,
    scrollWheelZoom: true
  });

  const isLocalFileProtocol = typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
  projectMapTileLayers.street = L.tileLayer(
    isLocalFileProtocol
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
      : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    {
      attribution: isLocalFileProtocol ? 'Tiles &copy; Esri — World Street Map' : '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }
  );

  projectMapTileLayers.satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      attribution: 'Tiles &copy; Esri',
      maxZoom: 19
    }
  );

  projectMapTileLayers[currentProjectMapTileKey].addTo(projectMapInstance);
  projectMapMarkersLayer = L.layerGroup().addTo(projectMapInstance);

  // รองรับโหมด Click-to-Pin บนแผนที่
  projectMapInstance.on('click', (e) => {
    if (!projectMapPinPickerMode) return;
    const lat = Number(e.latlng.lat.toFixed(6));
    const lng = Number(e.latlng.lng.toFixed(6));
    exitMapPinPickerMode();
    openProjectLocationModal(projectMapPinPickerTargetKey, { lat, lng });
  });

  return true;
}

function toggleProjectMapLayer() {
  if (!projectMapInstance) return;
  const nextKey = currentProjectMapTileKey === 'street' ? 'satellite' : 'street';
  if (projectMapTileLayers[currentProjectMapTileKey]) {
    projectMapInstance.removeLayer(projectMapTileLayers[currentProjectMapTileKey]);
  }
  currentProjectMapTileKey = nextKey;
  projectMapTileLayers[currentProjectMapTileKey].addTo(projectMapInstance);

  const btn = document.getElementById('toggleMapLayerBtn');
  if (btn) {
    btn.innerHTML = currentProjectMapTileKey === 'satellite'
      ? '<span>🗺️</span> <span>แผนที่ถนน</span>'
      : '<span>🛰️</span> <span>ดาวเทียม</span>';
  }
}

function setProjectMapStatusFilter(statusCode) {
  projectMapStatusFilter = statusCode || 'all';
  document.querySelectorAll('.map-status-filter-btn').forEach(btn => {
    const isActive = btn.getAttribute('data-map-status') === projectMapStatusFilter;
    btn.classList.toggle('bg-indigo-600', isActive);
    btn.classList.toggle('text-white', isActive);
    btn.classList.toggle('bg-slate-100', !isActive);
    btn.classList.toggle('text-slate-600', !isActive);
  });
  renderProjectMap();
}


/**
 * ดึงภาพ Preview หน้างานล่าสุดของโครงการ (ให้สิทธิ์รูปปก isCover ก่อน ถ้าไม่มีใช้รูปล่าสุด)
 */
function getLatestSiteVisitPreviewForProject(projectId, projectName, projectKey, visitsPoolOverride = null) {
  const pool = Array.isArray(visitsPoolOverride) && visitsPoolOverride.length > 0
    ? visitsPoolOverride
    : (typeof siteVisitLogsGlobal !== 'undefined' && Array.isArray(siteVisitLogsGlobal) ? siteVisitLogsGlobal : []);

  if (pool.length === 0) return null;

  const cleanStr = (s) => String(s || '').trim().toLowerCase();
  const compactStr = (s) => cleanStr(s).replace(/\s+/g, '');

  const idSet = new Set();
  const nameSet = new Set();
  const compactNameSet = new Set();
  const keySet = new Set();

  const addCandidate = (id, name, key) => {
    const cid = cleanStr(id);
    const cname = cleanStr(name);
    const ckey = cleanStr(key);
    if (cid && cid !== '-' && cid !== 'unknown') idSet.add(cid);
    if (cname && cname !== '-') {
      nameSet.add(cname);
      compactNameSet.add(compactStr(cname));
    }
    if (ckey && ckey !== '-') keySet.add(ckey);
  };

  addCandidate(projectId, projectName, projectKey);

  // รวมโครงการย่อยที่ถูก Merge เข้ากับโครงการหลักนี้ด้วย
  if (typeof projectMergeRules !== 'undefined' && Array.isArray(projectMergeRules)) {
    projectMergeRules.forEach(rule => {
      if (!rule) return;
      const mId = cleanStr(rule.mainId);
      const mName = cleanStr(rule.mainName);
      const mKey = cleanStr(rule.mainKey);
      const isMatchMain = (mKey && keySet.has(mKey)) || (mId && idSet.has(mId)) || (mName && nameSet.has(mName));
      if (isMatchMain && Array.isArray(rule.sources)) {
        rule.sources.forEach(src => addCandidate(src.id, src.name, src.key));
      }
    });
  }

  const matchingVisits = pool.filter(v => {
    if (!v) return false;
    const vId = cleanStr(v.projectId);
    const vName = cleanStr(v.projectName);
    const vCompact = compactStr(v.projectName);
    const vKey = cleanStr(v.projectKey);
    if (vKey && keySet.has(vKey)) return true;
    if (vId && vId !== 'unknown' && idSet.has(vId)) return true;
    if (vName && nameSet.has(vName)) return true;
    if (vCompact && vCompact.length >= 4 && compactNameSet.has(vCompact)) return true;
    return false;
  });

  if (matchingVisits.length === 0) return null;

  matchingVisits.sort((a, b) => {
    const da = String(a.visitDate || a.createdAt || '');
    const db = String(b.visitDate || b.createdAt || '');
    if (db !== da) return db.localeCompare(da);
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });

  const allPhotos = [];
  let coverPick = null;

  for (const visit of matchingVisits) {
    const imgs = (Array.isArray(visit.images) && visit.images.length > 0)
      ? visit.images
      : (visit.imageData ? [{ base64Data: visit.imageData, mimeType: visit.mimeType || 'image/jpeg', isCover: true }] : []);

    imgs.forEach((imgObj, idx) => {
      if (!imgObj || !imgObj.base64Data) return;
      const cleanB64 = String(imgObj.base64Data).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const mime = imgObj.mimeType || 'image/jpeg';
      const candidate = {
        visitId: visit.id,
        photoIdx: idx,
        mimeType: mime,
        dataUrl: `data:${mime};base64,${cleanB64}`,
        visitDate: visit.visitDate || '',
        isCover: Boolean(imgObj.isCover)
      };
      allPhotos.push(candidate);
      if (!coverPick && candidate.isCover) coverPick = candidate;
    });
  }

  if (allPhotos.length === 0) return null;
  const chosen = coverPick || allPhotos[0];
  // จัดเรียงให้รูปหลักอยู่หน้าสุด และเก็บ gallery สูงสุด 4 รูปสำหรับแสดงใน HTML Export
  const gallery = [chosen, ...allPhotos.filter(item => item !== chosen)].slice(0, 4).map(item => ({
    dataUrl: item.dataUrl,
    visitDate: item.visitDate,
    isCover: item.isCover
  }));

  return {
    ...chosen,
    totalPhotos: allPhotos.length,
    gallery
  };
}

/**
 * เลื่อนแผนที่ให้หมุดอยู่ช่วงล่างของกรอบ เพื่อให้ Popup + ภาพ Preview แสดงครบไม่หลุดขอบบน
 */
function focusMarkerAndOpenPopup(marker, shouldZoom = true) {
  if (!projectMapInstance || !marker) return;
  try {
    projectMapInstance.stop();
    const targetLatLng = marker.getLatLng();
    const targetZoom = shouldZoom ? Math.max(projectMapInstance.getZoom(), 13) : projectMapInstance.getZoom();

    // เลื่อนจุดศูนย์กลางแผนที่ขึ้นด้านบน ~115px เพื่อเว้นที่ว่างให้ Popup ด้านบนหมุดไม่โดนตัดขอบ
    const mapSize = projectMapInstance.getSize();
    const verticalOffsetPx = Math.min(135, Math.max(85, Math.round((mapSize.y || 400) * 0.28)));
    const projected = projectMapInstance.project(targetLatLng, targetZoom);
    const offsetCenter = projectMapInstance.unproject(
      L.point(projected.x, projected.y - verticalOffsetPx),
      targetZoom
    );

    let opened = false;
    const openOnce = () => {
      if (opened) return;
      opened = true;
      try {
        marker.openPopup();
      } catch (_) {}
    };

    projectMapInstance.once('moveend', openOnce);
    projectMapInstance.setView(offsetCenter, targetZoom, { animate: true, duration: 0.45 });
    setTimeout(openOnce, 520);
  } catch (_) {
    try { marker.openPopup(); } catch (__) {}
  }
}

function selectProjectFromMap(projectKey) {
  if (!projectKey) return;
  const masterSelect = document.getElementById('masterProjectSelect');

  if (selectedMasterProject === projectKey) {
    // หากคลิกซ้ำโครงการที่เลือกอยู่แล้ว ให้จัดตำแหน่งให้ Popup ไม่หลุดขอบแล้วเปิด
    const marker = projectMapRenderedMarkersByKey[projectKey];
    if (marker) focusMarkerAndOpenPopup(marker, false);
    return;
  }

  selectedMasterProject = projectKey;
  if (masterSelect) {
    const hasOpt = Array.from(masterSelect.options).some(opt => opt.value === projectKey);
    if (hasOpt) masterSelect.value = projectKey;
  }

  if (typeof applyMasterProjectFilter === 'function') {
    applyMasterProjectFilter();
  }
}

function resetMapToAllProjects() {
  if (selectedMasterProject !== 'all') {
    selectedMasterProject = 'all';
    const masterSelect = document.getElementById('masterProjectSelect');
    if (masterSelect) masterSelect.value = 'all';
    if (typeof applyMasterProjectFilter === 'function') {
      applyMasterProjectFilter();
    }
  } else {
    lastMapAutoFocusedKey = null;
    fitMapToAllMarkers();
  }
}

function fitMapToAllMarkers() {
  if (!projectMapInstance) return;
  const markers = Object.values(projectMapRenderedMarkersByKey);
  if (markers.length === 0) {
    projectMapInstance.setView([13.7563, 100.5018], 6);
    return;
  }
  const latLngs = markers.map(m => m.getLatLng());
  if (latLngs.length === 1) {
    projectMapInstance.setView(latLngs[0], 13);
  } else {
    projectMapInstance.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 14 });
  }
}

function resizeProjectMap() {
  if (!projectMapInstance) return;
  [60, 220, 420].forEach(delay => {
    setTimeout(() => {
      try {
        projectMapInstance.invalidateSize({ animate: false });
      } catch (_) {}
    }, delay);
  });
}

// ==========================================
// ตัวกรองช่วงเวลาเฉพาะแผนที่ (แยกอิสระจากช่วงเวลารวมด้านบน)
// ==========================================
let selectedMapStartMonthIdx = null;
let selectedMapEndMonthIdx = null;

function getEffectiveMapMonthRange() {
  const total = Array.isArray(allMonthHeadersGlobal) ? allMonthHeadersGlobal.length : 0;
  if (total === 0) {
    return { startIdx: 0, endIdx: -1, isFullRange: true, label: 'ทุกเดือน' };
  }
  let s = (selectedMapStartMonthIdx === null || selectedMapStartMonthIdx === undefined || selectedMapStartMonthIdx < 0 || selectedMapStartMonthIdx >= total)
    ? 0
    : selectedMapStartMonthIdx;
  let e = (selectedMapEndMonthIdx === null || selectedMapEndMonthIdx === undefined || selectedMapEndMonthIdx < 0 || selectedMapEndMonthIdx >= total)
    ? total - 1
    : selectedMapEndMonthIdx;
  if (e < s) {
    const tmp = s; s = e; e = tmp;
  }
  const isFullRange = (s === 0 && e === total - 1);
  const sLabel = allMonthHeadersGlobal[s]?.monthYear || allMonthHeadersGlobal[s]?.label || '';
  const eLabel = allMonthHeadersGlobal[e]?.monthYear || allMonthHeadersGlobal[e]?.label || '';
  const label = isFullRange
    ? (sLabel && eLabel ? `ทุกเดือน (${sLabel} - ${eLabel})` : 'ทุกเดือน')
    : (sLabel === eLabel ? sLabel : `${sLabel} - ${eLabel}`);
  return { startIdx: s, endIdx: e, isFullRange, label };
}

function populateMapMonthSelects() {
  const sEl = document.getElementById('mapStartMonthSelect');
  const eEl = document.getElementById('mapEndMonthSelect');
  if (!sEl || !eEl) return;

  const headers = Array.isArray(allMonthHeadersGlobal) ? allMonthHeadersGlobal : [];
  if (headers.length === 0) {
    sEl.innerHTML = '<option value="">ทุกเดือน</option>';
    eEl.innerHTML = '<option value="">ทุกเดือน</option>';
    return;
  }

  const { startIdx, endIdx } = getEffectiveMapMonthRange();
  const optionsHtml = headers.map((m, idx) =>
    `<option value="${idx}">${escapeHtml(m.monthYear || m.label || `เดือน ${idx + 1}`)}</option>`
  ).join('');

  sEl.innerHTML = optionsHtml;
  eEl.innerHTML = optionsHtml;
  sEl.value = String(startIdx);
  eEl.value = String(endIdx);
}

function handleMapMonthRangeChange() {
  const sEl = document.getElementById('mapStartMonthSelect');
  const eEl = document.getElementById('mapEndMonthSelect');
  if (!sEl || !eEl || !Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) return;

  let s = parseInt(sEl.value, 10);
  let e = parseInt(eEl.value, 10);
  if (isNaN(s)) s = 0;
  if (isNaN(e)) e = allMonthHeadersGlobal.length - 1;
  if (e < s) {
    e = s;
    eEl.value = String(e);
  }
  selectedMapStartMonthIdx = s;
  selectedMapEndMonthIdx = e;
  renderProjectMap();
  if (typeof renderPortfolioBubbleChart === 'function') {
    renderPortfolioBubbleChart();
  }
}

function resetMapMonthRange() {
  selectedMapStartMonthIdx = null;
  selectedMapEndMonthIdx = null;
  populateMapMonthSelects();
  renderProjectMap();
  if (typeof renderPortfolioBubbleChart === 'function') {
    renderPortfolioBubbleChart();
  }
}

function isDealerItemInMapMonthRange(item) {
  if (!Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) return true;
  const { startIdx, endIdx, isFullRange } = getEffectiveMapMonthRange();
  if (isFullRange) return true;
  if (endIdx < startIdx) return false;

  const targetHeaders = allMonthHeadersGlobal.slice(startIdx, endIdx + 1);
  if (typeof getDealerItemMonthHeaderIndex === 'function') {
    return getDealerItemMonthHeaderIndex(item, targetHeaders) !== -1;
  }

  const mNum = parseInt(item.month, 10);
  const yNum = parseInt(item.year, 10);
  if (isNaN(mNum) || isNaN(yNum)) return true;
  const normY = yNum > 2400 ? yNum - 543 : yNum;
  return targetHeaders.some(h => h.parsedDate && h.parsedDate.year === normY && h.parsedDate.month === mNum);
}

/**
 * คำนวณ Ropp / Actual / Gap / % Realized และรายชื่อสินค้าที่มียอด Actual > 0
 * โดยใช้ช่วงเวลาเฉพาะของแผนที่ (แยกอิสระจากช่วงเวลารวมด้านบน)
 */
function computeProjectMapMetricsForRange(projectId, projectName, projectKey) {
  const unitSuffix = typeof getUnitSuffix === 'function' ? getUnitSuffix() : 'ตัน';
  const { startIdx, endIdx, label: periodLabel } = getEffectiveMapMonthRange();
  const headers = Array.isArray(allMonthHeadersGlobal) ? allMonthHeadersGlobal : [];
  const activeHeaders = (headers.length > 0 && endIdx >= startIdx) ? headers.slice(startIdx, endIdx + 1) : [];

  const cleanStr = (s) => String(s || '').trim().toLowerCase();
  const idSet = new Set();
  const nameSet = new Set();
  const keySet = new Set();

  const addCand = (id, name, key) => {
    const cid = cleanStr(id);
    const cname = cleanStr(name);
    const ckey = cleanStr(key);
    if (cid && cid !== '-' && cid !== 'unknown') idSet.add(cid);
    if (cname && cname !== '-') nameSet.add(cname);
    if (ckey && ckey !== '-') keySet.add(ckey);
  };
  addCand(projectId, projectName, projectKey);

  const actIdSet = new Set(idSet);
  const actNameSet = new Set(nameSet);
  const actKeySet = new Set(keySet);

  if (typeof projectMergeRules !== 'undefined' && Array.isArray(projectMergeRules)) {
    projectMergeRules.forEach(rule => {
      if (!rule) return;
      const mId = cleanStr(rule.mainId);
      const mName = cleanStr(rule.mainName);
      const mKey = cleanStr(rule.mainKey);
      const isMain = (mKey && keySet.has(mKey)) || (mId && idSet.has(mId)) || (mName && nameSet.has(mName));
      if (isMain && Array.isArray(rule.sources)) {
        rule.sources.forEach(src => {
          const sid = cleanStr(src.id);
          const sname = cleanStr(src.name);
          const skey = cleanStr(src.key);
          if (sid && sid !== '-') actIdSet.add(sid);
          if (sname && sname !== '-') actNameSet.add(sname);
          if (skey && skey !== '-') actKeySet.add(skey);
        });
      }
    });
  }

  let ropp = 0;
  let salesAct = 0;
  const salesProductsMap = {};

  if (Array.isArray(parsedDataRowsGlobal) && parsedDataRowsGlobal.length > 0 && activeHeaders.length > 0) {
    parsedDataRowsGlobal.forEach(r => {
      if (!Array.isArray(r)) return;
      const rowCode = (r[0] || '').trim();
      const rowName = (r[1] || r[2] || rowCode || '').trim();
      const rowKey = rowCode || rowName;
      const prodGroup = (r[4] || '').trim() || 'ไม่ระบุสินค้า';

      const rc = cleanStr(rowCode);
      const rn = cleanStr(rowName);
      const rk = cleanStr(rowKey);

      const isMainMatch = (rk && keySet.has(rk)) || (rc && idSet.has(rc)) || (rn && nameSet.has(rn));
      const isActMatch = isMainMatch || (rk && actKeySet.has(rk)) || (rc && actIdSet.has(rc)) || (rn && actNameSet.has(rn));
      if (!isMainMatch && !isActMatch) return;

      const unitPrice = (typeof displayMode !== 'undefined' && displayMode === 'baht' && typeof getUnitPrice === 'function')
        ? (getUnitPrice(prodGroup) || 0)
        : 1;

      activeHeaders.forEach(m => {
        if (isMainMatch && m.roppCol !== undefined && m.roppCol >= 0) {
          const valRopp = (typeof parseNum === 'function' ? parseNum(r[m.roppCol]) : (parseFloat(r[m.roppCol]) || 0)) * unitPrice;
          if (valRopp > 0) ropp += valRopp;
        }
        if (isActMatch && m.actCol !== undefined && m.actCol >= 0) {
          const valAct = (typeof parseNum === 'function' ? parseNum(r[m.actCol]) : (parseFloat(r[m.actCol]) || 0)) * unitPrice;
          if (valAct > 0) {
            salesAct += valAct;
            salesProductsMap[prodGroup] = (salesProductsMap[prodGroup] || 0) + valAct;
          }
        }
      });
    });
  }

  const hasDealerData = typeof matchedDealerList !== 'undefined' && Array.isArray(matchedDealerList) && matchedDealerList.length > 0;
  let act = 0;
  let sourceLabel = 'Sales';
  const actualProductsMap = {};

  if (hasDealerData) {
    sourceLabel = 'Dealer';
    matchedDealerList.forEach(item => {
      if (!item || !isDealerItemInMapMonthRange(item)) return;
      const iid = cleanStr(item.projectId);
      const iname = cleanStr(item.projectName);
      const match = (iid && actIdSet.has(iid)) || (iname && actNameSet.has(iname));
      if (!match) return;

      const val = (typeof displayMode !== 'undefined' && displayMode === 'baht')
        ? (Number(item.netAmount) || 0)
        : (Number(item.actual) || 0);
      if (val > 0) {
        act += val;
        const pName = (item.productGroup || 'ไม่ระบุสินค้า').trim();
        actualProductsMap[pName] = (actualProductsMap[pName] || 0) + val;
      }
    });
  } else {
    act = salesAct;
    Object.assign(actualProductsMap, salesProductsMap);
  }

  const actualProducts = Object.entries(actualProductsMap)
    .filter(([, v]) => v > 0)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  const gap = Math.max(0, ropp - act);
  const rate = ropp > 0 ? (act / ropp) * 100 : (act > 0 ? 100 : 0);

  return {
    ropp,
    act,
    gap,
    rate,
    inactiveCount: 0,
    unitSuffix,
    sourceLabel,
    periodLabel,
    actualProducts
  };
}

function renderProjectMap() {
  const ready = initProjectMapIfNeeded();
  if (!ready) return;
  populateMapMonthSelects();

  const allProjects = getAllKnownProjectsForMap();
  const unitSuffix = getUnitSuffix();
  const searchTerm = (document.getElementById('mapProjectSearchInput')?.value || '').toLowerCase().trim();

  // คำนวณยอดของทุกโครงการตามช่วงเวลาแผนที่ & Portfolio ก่อน เพื่อหา avgRopp / maxRopp เกณฑ์เดียวกับกราฟ Portfolio 100%
  const metricsByProjKey = new Map();
  const activeForAvg = [];
  allProjects.forEach(p => {
    const mk = computeProjectMapMetricsForRange(p.id, p.name, p.key);
    metricsByProjKey.set(p.key, mk);
    if ((mk.ropp || 0) > 0 || (mk.act || 0) > 0) {
      activeForAvg.push(mk);
    }
  });
  const topForAvg = activeForAvg.sort((a, b) => (b.ropp + b.act) - (a.ropp + a.act)).slice(0, 35);
  const avgRopp = topForAvg.length > 0
    ? topForAvg.reduce((sum, mk) => sum + (mk.ropp || 0), 0) / topForAvg.length
    : 0;
  const maxRopp = topForAvg.reduce((m, mk) => Math.max(m, mk.ropp || 0), 0);

  let totalPinnedCount = 0;
  const enrichedPinned = [];

  allProjects.forEach(p => {
    const loc = getProjectLocation(p.id, p.name, p.key);
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;
    totalPinnedCount++;

    const miniKpi = metricsByProjKey.get(p.key) || computeProjectMapMetricsForRange(p.id, p.name, p.key);

    const status = classifyProjectMapStatus(p, avgRopp, miniKpi);

    const matchStatus = projectMapStatusFilter === 'all' || status.code === projectMapStatusFilter;
    const matchSearch = !searchTerm ||
      p.name.toLowerCase().includes(searchTerm) ||
      p.id.toLowerCase().includes(searchTerm) ||
      (loc.address || '').toLowerCase().includes(searchTerm);

    const isSelectedMaster = selectedMasterProject !== 'all' &&
      (p.key === selectedMasterProject || p.id === selectedMasterProject || p.name === selectedMasterProject);

    if (matchStatus && matchSearch) {
      enrichedPinned.push({ p, loc, miniKpi, status, isSelectedMaster });
    } else if (isSelectedMaster) {
      // แสดงโครงการที่เลือกไว้เสมอแม้ไม่ได้ตรงตัวกรองย่อย
      enrichedPinned.push({ p, loc, miniKpi, status, isSelectedMaster });
    }
  });

  // อัปเดตป้ายจำนวนโครงการที่ปักหมุดแล้ว
  const pinnedBadge = document.getElementById('mapPinnedCountBadge');
  if (pinnedBadge) {
    pinnedBadge.textContent = `ปักหมุดแล้ว ${totalPinnedCount} / ${allProjects.length} โครงการ`;
  }

  // แจ้งเตือนเมื่อเลือกโครงการจาก Dropdown แต่ยังไม่มีพิกัด
  const unpinnedNotice = document.getElementById('mapSelectedUnpinnedNotice');
  if (unpinnedNotice) {
    if (selectedMasterProject !== 'all') {
      const selProj = allProjects.find(
        p => p.key === selectedMasterProject || p.id === selectedMasterProject || p.name === selectedMasterProject
      );
      const selLoc = selProj ? getProjectLocation(selProj.id, selProj.name, selProj.key) : null;
      if (selProj && !selLoc) {
        unpinnedNotice.classList.remove('hidden');
        const nameEl = document.getElementById('mapUnpinnedProjName');
        if (nameEl) nameEl.textContent = `${selProj.name}${selProj.id ? ` (${selProj.id})` : ''}`;
      } else {
        unpinnedNotice.classList.add('hidden');
      }
    } else {
      unpinnedNotice.classList.add('hidden');
    }
  }

  // แสดง/ซ่อน Empty Hint Overlay เมื่อยังไม่มีพิกัดเลย
  const emptyOverlay = document.getElementById('mapEmptyOverlay');
  if (emptyOverlay) {
    if (totalPinnedCount === 0 && !projectMapPinPickerMode) {
      emptyOverlay.classList.remove('hidden');
    } else {
      emptyOverlay.classList.add('hidden');
    }
  }

  // วาดหมุดใหม่ทั้งหมด
  projectMapMarkersLayer.clearLayers();
  projectMapRenderedMarkersByKey = {};

  let selectedMarkerRef = null;

  enrichedPinned.forEach(({ p, loc, miniKpi, status, isSelectedMaster }) => {
    const roppVal = miniKpi.ropp || 0;
    const baseSize = maxRopp > 0
      ? Math.round(16 + Math.sqrt(Math.max(0, roppVal) / maxRopp) * 18)
      : 20;
    const markerSize = isSelectedMaster ? Math.max(baseSize + 6, 26) : baseSize;

    const pulseClass = status.code === 'risk' ? 'map-pin-risk-pulse' : '';
    const selectedClass = isSelectedMaster ? 'map-pin-selected' : '';

    const iconHtml = `
      <div class="map-custom-pin ${pulseClass} ${selectedClass}"
           style="width:${markerSize}px;height:${markerSize}px;background:${status.color};"
           title="${escapeHtml(p.name)}">
        <span class="map-pin-inner-dot"></span>
      </div>
    `;

    const customIcon = L.divIcon({
      className: 'map-div-icon-wrapper',
      html: iconHtml,
      iconSize: [markerSize, markerSize],
      iconAnchor: [markerSize / 2, markerSize / 2],
      popupAnchor: [0, -(markerSize / 2 + 4)]
    });

    const jsKey = escapeJsString(p.key);
    const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}`;
    const addressLine = loc.address
      ? `<div class="text-[10px] text-slate-400 mt-0.5 truncate" title="${escapeHtml(loc.address)}">📍 ${escapeHtml(loc.address)}</div>`
      : '';

    const previewPhoto = getLatestSiteVisitPreviewForProject(p.id, p.name, p.key);
    const previewPhotoHtml = previewPhoto
      ? `<div class="relative w-full h-[104px] rounded-lg overflow-hidden bg-slate-100 border border-slate-200/80 cursor-pointer group" onclick="if(typeof openImageLightboxByIndex==='function'){openImageLightboxByIndex(${Number(previewPhoto.visitId)}, ${Number(previewPhoto.photoIdx)});}">
           <img src="${previewPhoto.dataUrl}" alt="ภาพหน้างาน ${escapeHtml(p.name)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200">
           <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/75 via-slate-900/25 to-transparent px-2 py-1 flex items-center justify-between text-[9.5px] text-white">
             <span class="font-medium truncate">📸 ${escapeHtml(previewPhoto.visitDate || 'ภาพหน้างาน')}</span>
             <span class="shrink-0 bg-black/45 px-1.5 py-0.5 rounded-full font-semibold">${previewPhoto.totalPhotos > 1 ? `${previewPhoto.totalPhotos} รูป` : '🔍 ดูรูปใหญ่'}</span>
           </div>
         </div>`
      : '';

    const popupHtml = `
      <div class="font-['Prompt'] text-xs min-w-[232px] max-w-[265px] space-y-1.5">
        ${previewPhotoHtml}
        <div class="border-b border-slate-100 pb-1.5">
          <div class="flex items-start justify-between gap-1.5">
            <div class="font-bold text-slate-900 leading-snug">${escapeHtml(p.name)}</div>
            <span class="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full" style="background:${status.bgSoft};color:${status.textColor};">
              ${escapeHtml(status.code === 'star' ? 'ผลงานดี' : status.code === 'push' ? 'เร่งปิดการขาย' : 'ติดตามทั่วไป')}
            </span>
          </div>
          <div class="flex items-center justify-between gap-1 text-[10px] mt-0.5">
            <span class="font-mono text-slate-400">${escapeHtml(p.id || '-')}</span>
            <span class="text-[9.5px] font-semibold text-teal-700 bg-teal-50 border border-teal-200/70 px-1.5 py-0.5 rounded">📅 ${escapeHtml(miniKpi.periodLabel || 'ทุกเดือน')}</span>
          </div>
          ${addressLine}
        </div>

        <div class="grid grid-cols-2 gap-1.5 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-100">
          <div>
            <div class="text-[9.5px] text-slate-400">โอกาส (Ropp)</div>
            <div class="font-bold text-blue-600 tabular-nums">${formatNumber(miniKpi.ropp)}</div>
          </div>
          <div>
            <div class="text-[9.5px] text-slate-400">ยอดจริง (${escapeHtml(miniKpi.sourceLabel)})</div>
            <div class="font-bold text-emerald-600 tabular-nums">${formatNumber(miniKpi.act)}</div>
          </div>
          <div>
            <div class="text-[9.5px] text-slate-400">โอกาสคงเหลือ</div>
            <div class="font-bold text-amber-600 tabular-nums">${formatNumber(miniKpi.gap)}</div>
          </div>
          <div>
            <div class="text-[9.5px] text-slate-400">% Realized</div>
            <div class="font-bold text-indigo-600 tabular-nums">${Number(miniKpi.rate || 0).toFixed(1)}% <span class="text-[9px] font-normal text-slate-400">(${unitSuffix})</span></div>
          </div>
        </div>

        <div class="bg-emerald-50/60 border border-emerald-200/70 rounded-lg p-1.5">
          <div class="text-[9.5px] font-bold text-emerald-900 mb-1 flex items-center justify-between">
            <span>📦 สินค้าที่มียอด Actual (${miniKpi.actualProducts.length})</span>
            <span class="text-[9px] font-normal text-emerald-700">${escapeHtml(unitSuffix)}</span>
          </div>
          ${miniKpi.actualProducts.length > 0
            ? `<div class="max-h-[72px] overflow-y-auto space-y-0.5 pr-0.5">${miniKpi.actualProducts.map(ap => `
                <div class="flex items-center justify-between gap-2 text-[10px] bg-white/90 px-1.5 py-0.5 rounded border border-emerald-100">
                  <span class="text-slate-700 truncate" title="${escapeHtml(ap.name)}">${escapeHtml(ap.name)}</span>
                  <span class="font-bold text-emerald-700 tabular-nums shrink-0">${formatNumber(ap.value)}</span>
                </div>`).join('')}</div>`
            : '<div class="text-[10px] text-slate-400 italic">ไม่มียอด Actual ในช่วงเวลาที่เลือก</div>'}
        </div>

        <div class="flex flex-wrap gap-1 pt-0.5">
          <button type="button" onclick="openProjectModal('${jsKey}')"
                  class="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-semibold px-2 py-1.5 rounded-lg transition-colors">
            📊 ดูสินค้า
          </button>
          <button type="button" onclick="switchDashboardTab('sitevisit')"
                  class="flex-1 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[10.5px] font-semibold px-2 py-1.5 rounded-lg transition-colors">
            📸 หน้างาน
          </button>
        </div>
        <div class="flex items-center justify-between gap-2 text-[10.5px] pt-0.5">
          <a href="${navUrl}" target="_blank" rel="noopener noreferrer"
             class="text-emerald-700 hover:underline font-semibold">
            🧭 นำทาง Google Maps
          </a>
          <button type="button" onclick="openProjectLocationModal('${jsKey}')"
                  class="text-slate-500 hover:text-indigo-600 hover:underline font-medium">
            ✏️ แก้พิกัด
          </button>
        </div>
      </div>
    `;

    const marker = L.marker([loc.lat, loc.lng], {
      icon: customIcon,
      zIndexOffset: isSelectedMaster ? 1000 : (status.code === 'risk' ? 500 : 100)
    });

    marker.bindPopup(popupHtml, {
      maxWidth: 280,
      minWidth: 235,
      closeButton: true,
      autoPan: true,
      keepInView: true,
      autoPanPaddingTopLeft: L.point(16, 16),
      autoPanPaddingBottomRight: L.point(16, 16)
    });
    marker.on('click', () => {
      if (projectMapPinPickerMode) return;
      selectProjectFromMap(p.key);
    });

    marker.addTo(projectMapMarkersLayer);
    projectMapRenderedMarkersByKey[p.key] = marker;

    if (isSelectedMaster) {
      selectedMarkerRef = marker;
    }
  });

  // Two-Way Sync Zoom Behavior (จัดหมุดให้อยู่ช่วงล่างเพื่อไม่ให้ Popup หลุดขอบบน)
  if (selectedMasterProject !== 'all' && selectedMarkerRef) {
    const isNewSelection = lastMapAutoFocusedKey !== selectedMasterProject;
    lastMapAutoFocusedKey = selectedMasterProject;
    focusMarkerAndOpenPopup(selectedMarkerRef, isNewSelection);
  } else if (selectedMasterProject === 'all' && lastMapAutoFocusedKey !== 'all') {
    lastMapAutoFocusedKey = 'all';
    if (enrichedPinned.length > 0) {
      fitMapToAllMarkers();
    }
  }
}

// ==========================================
// 3. Pin Picker Mode & Location Modal
// ==========================================

function openProjectLocationModal(preselectKey = '', pickedCoords = null) {
  const modal = document.getElementById('projectLocationModal');
  const selectEl = document.getElementById('locModalProjectSelect');
  if (!modal || !selectEl) return;

  const allProjects = getAllKnownProjectsForMap().sort((a, b) => a.name.localeCompare(b.name, 'th'));

  let optsHtml = '<option value="">-- เลือกโครงการที่ต้องการปักหมุด --</option>';
  allProjects.forEach(p => {
    const hasLoc = Boolean(getProjectLocation(p.id, p.name, p.key));
    const prefix = hasLoc ? '✅ ' : '⏳ ';
    optsHtml += `<option value="${escapeHtml(p.key)}">${prefix}${escapeHtml(p.name)}${p.id ? ` (${escapeHtml(p.id)})` : ''}</option>`;
  });
  selectEl.innerHTML = optsHtml;

  const targetKey = preselectKey || (selectedMasterProject !== 'all' ? selectedMasterProject : '');
  if (targetKey && Array.from(selectEl.options).some(o => o.value === targetKey)) {
    selectEl.value = targetKey;
  }

  onLocModalProjectChange();

  if (pickedCoords && typeof pickedCoords.lat === 'number' && typeof pickedCoords.lng === 'number') {
    document.getElementById('locModalLatInput').value = pickedCoords.lat;
    document.getElementById('locModalLngInput').value = pickedCoords.lng;
    const statusEl = document.getElementById('locModalParseHint');
    if (statusEl) {
      statusEl.textContent = `✅ รับพิกัดจากแผนที่แล้ว: ${pickedCoords.lat}, ${pickedCoords.lng}`;
      statusEl.className = 'text-[11px] font-semibold text-emerald-700';
    }
  }

  renderPinnedProjectsListInModal();
  modal.classList.remove('hidden');
}

function closeProjectLocationModal() {
  const modal = document.getElementById('projectLocationModal');
  if (modal) modal.classList.add('hidden');
}

function onLocModalProjectChange() {
  const projKey = document.getElementById('locModalProjectSelect')?.value || '';
  const latInput = document.getElementById('locModalLatInput');
  const lngInput = document.getElementById('locModalLngInput');
  const addrInput = document.getElementById('locModalAddressInput');
  const gmapInput = document.getElementById('locModalGoogleMapsInput');
  const hintEl = document.getElementById('locModalParseHint');
  const delBtn = document.getElementById('locModalDeleteBtn');

  if (gmapInput) gmapInput.value = '';
  if (hintEl) {
    hintEl.textContent = 'รองรับลิงก์ Google Maps (แบบเต็มที่มี @lat,lng) หรือพิมพ์พิกัด เช่น 13.7563, 100.5018';
    hintEl.className = 'text-[10.5px] text-slate-400';
  }

  const allProjects = getAllKnownProjectsForMap();
  const proj = allProjects.find(p => p.key === projKey);
  const existing = proj ? getProjectLocation(proj.id, proj.name, proj.key) : (projectLocationsMap[projKey] || null);

  if (existing) {
    if (latInput) latInput.value = existing.lat;
    if (lngInput) lngInput.value = existing.lng;
    if (addrInput) addrInput.value = existing.address || '';
    if (delBtn) delBtn.classList.remove('hidden');
  } else {
    if (latInput) latInput.value = '';
    if (lngInput) lngInput.value = '';
    if (addrInput) addrInput.value = '';
    if (delBtn) delBtn.classList.add('hidden');
  }
}

function handleGoogleMapsLinkInput() {
  const raw = document.getElementById('locModalGoogleMapsInput')?.value || '';
  const hintEl = document.getElementById('locModalParseHint');
  if (!raw.trim()) return;

  const parsed = parseCoordinatesFromInput(raw);
  if (parsed) {
    document.getElementById('locModalLatInput').value = parsed.lat;
    document.getElementById('locModalLngInput').value = parsed.lng;
    if (hintEl) {
      hintEl.textContent = `✅ แกะพิกัดสำเร็จ: ${parsed.lat}, ${parsed.lng}`;
      hintEl.className = 'text-[11px] font-semibold text-emerald-700';
    }
  } else if (hintEl) {
    hintEl.textContent = '⚠️ ไม่พบตัวเลขพิกัดในลิงก์นี้ (หากเป็นลิงก์สั้น maps.app.goo.gl ให้เปิดในเบราว์เซอร์แล้วคัดลอก URL เต็มที่มี @lat,lng)';
    hintEl.className = 'text-[11px] font-medium text-amber-700';
  }
}

function useCurrentGpsForLocationModal() {
  if (!navigator.geolocation) {
    alert('เบราว์เซอร์นี้ไม่รองรับการดึงพิกัด GPS');
    return;
  }
  const hintEl = document.getElementById('locModalParseHint');
  if (hintEl) {
    hintEl.textContent = '📡 กำลังดึงพิกัด GPS ปัจจุบันจากอุปกรณ์...';
    hintEl.className = 'text-[11px] font-semibold text-sky-700';
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      document.getElementById('locModalLatInput').value = lat;
      document.getElementById('locModalLngInput').value = lng;
      if (hintEl) {
        hintEl.textContent = `✅ ดึงพิกัด GPS สำเร็จ: ${lat}, ${lng}`;
        hintEl.className = 'text-[11px] font-semibold text-emerald-700';
      }
    },
    (err) => {
      alert('ไม่สามารถดึงพิกัด GPS ได้: ' + err.message);
      if (hintEl) {
        hintEl.textContent = '⚠️ ไม่สามารถดึงพิกัด GPS ได้ กรุณาอนุญาตสิทธิ์ Location หรือปักหมุดบนแผนที่แทน';
        hintEl.className = 'text-[11px] text-rose-600';
      }
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function startMapPinPickerFromModal() {
  const projKey = document.getElementById('locModalProjectSelect')?.value || '';
  if (!projKey) {
    alert('กรุณาเลือกโครงการก่อนกดจิ้มตำแหน่งบนแผนที่');
    return;
  }
  projectMapPinPickerTargetKey = projKey;
  projectMapPinPickerMode = true;
  closeProjectLocationModal();

  // สลับกลับมาแท็บ Overview ถ้าไม่ได้อยู่
  if (typeof switchDashboardTab === 'function') {
    switchDashboardTab('overview');
  }

  const banner = document.getElementById('mapPinPickerBanner');
  if (banner) banner.classList.remove('hidden');

  const emptyOverlay = document.getElementById('mapEmptyOverlay');
  if (emptyOverlay) emptyOverlay.classList.add('hidden');

  const container = document.getElementById('projectMapContainer');
  if (container) {
    container.classList.add('map-pin-picker-cursor');
    container.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function exitMapPinPickerMode() {
  projectMapPinPickerMode = false;
  const banner = document.getElementById('mapPinPickerBanner');
  if (banner) banner.classList.add('hidden');
  const container = document.getElementById('projectMapContainer');
  if (container) container.classList.remove('map-pin-picker-cursor');
}

async function saveProjectLocationFromModal() {
  const projKey = document.getElementById('locModalProjectSelect')?.value || '';
  const lat = parseFloat(document.getElementById('locModalLatInput')?.value || '');
  const lng = parseFloat(document.getElementById('locModalLngInput')?.value || '');
  const address = (document.getElementById('locModalAddressInput')?.value || '').trim();

  if (!projKey) {
    alert('กรุณาเลือกโครงการ');
    return;
  }
  if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    alert('กรุณาระบุพิกัด Latitude (-90 ถึง 90) และ Longitude (-180 ถึง 180) ให้ถูกต้อง');
    return;
  }

  const allProjects = getAllKnownProjectsForMap();
  const proj = allProjects.find(p => p.key === projKey);

  projectLocationsMap[projKey] = {
    projectKey: projKey,
    projectId: proj ? proj.id : '',
    projectName: proj ? proj.name : projKey,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    address: address,
    updatedAt: new Date().toISOString()
  };

  if (!db && typeof initIndexedDB === 'function') await initIndexedDB();
  await dbSave('settings', { key: 'project_locations', value: projectLocationsMap });

  lastMapAutoFocusedKey = null;
  renderProjectMap();
  renderPinnedProjectsListInModal();
  onLocModalProjectChange();

  // อัปเดต option เครื่องหมาย ✅
  const selectEl = document.getElementById('locModalProjectSelect');
  if (selectEl) {
    const opt = selectEl.querySelector(`option[value="${CSS.escape(projKey)}"]`);
    if (opt && opt.textContent.startsWith('⏳ ')) {
      opt.textContent = opt.textContent.replace(/^⏳ /, '✅ ');
    }
  }
}

async function deleteProjectLocationFromModal(overrideKey = '') {
  const projKey = overrideKey || document.getElementById('locModalProjectSelect')?.value || '';
  if (!projKey || !projectLocationsMap[projKey]) return;

  if (!confirm('ต้องการลบพิกัดแผนที่ของโครงการนี้ใช่หรือไม่?')) return;

  delete projectLocationsMap[projKey];
  if (!db && typeof initIndexedDB === 'function') await initIndexedDB();
  await dbSave('settings', { key: 'project_locations', value: projectLocationsMap });

  renderProjectMap();
  renderPinnedProjectsListInModal();
  onLocModalProjectChange();
}

function renderPinnedProjectsListInModal() {
  const container = document.getElementById('locModalPinnedList');
  if (!container) return;

  const entries = Object.entries(projectLocationsMap || {});
  if (entries.length === 0) {
    container.innerHTML = `<div class="text-slate-400 text-center py-3">ยังไม่มีโครงการที่ปักหมุดไว้</div>`;
    return;
  }

  container.innerHTML = entries.map(([key, loc]) => {
    const jsKey = escapeJsString(key);
    return `
      <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200/70">
        <div class="min-w-0">
          <div class="font-semibold text-slate-800 truncate">${escapeHtml(loc.projectName || key)}</div>
          <div class="text-[10px] font-mono text-slate-500">${loc.lat}, ${loc.lng}${loc.address ? ` • ${escapeHtml(loc.address)}` : ''}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" onclick="document.getElementById('locModalProjectSelect').value='${jsKey}'; onLocModalProjectChange();"
                  class="text-[11px] text-indigo-600 hover:underline font-semibold">แก้ไข</button>
          <button type="button" onclick="deleteProjectLocationFromModal('${jsKey}')"
                  class="text-[11px] text-rose-600 hover:underline font-semibold">ลบ</button>
        </div>
      </div>
    `;
  }).join('');
}

// ==========================================
// 4. Export Data & Off-screen HD Map Renderer (HTML & PowerPoint)
// ==========================================

function buildProjectMapDataForExport(visitsPoolOverride = null) {
  const allProjects = getAllKnownProjectsForMap();
  const unitSuffix = getUnitSuffix();

  const selectedProjects = allProjects.filter(p =>
    typeof isProjectSelectedForPptx === 'function'
      ? isProjectSelectedForPptx(p.id, p.name, p.key)
      : true
  );

  const mapRangeInfo = getEffectiveMapMonthRange();
  const exportMetricsMap = new Map();
  const exportActive = [];
  selectedProjects.forEach(p => {
    const mk = computeProjectMapMetricsForRange(p.id, p.name, p.key);
    exportMetricsMap.set(p.key, mk);
    if ((mk.ropp || 0) > 0 || (mk.act || 0) > 0) exportActive.push(mk);
  });
  const topExportActive = exportActive.sort((a, b) => (b.ropp + b.act) - (a.ropp + a.act)).slice(0, 35);
  const avgRopp = topExportActive.length > 0
    ? topExportActive.reduce((s, mk) => s + (mk.ropp || 0), 0) / topExportActive.length
    : 0;
  const maxRopp = topExportActive.reduce((m, mk) => Math.max(m, mk.ropp || 0), 0);

  const points = [];
  let countStar = 0;
  let countPush = 0;
  let countMonitor = 0;
  let totalGap = 0;

  selectedProjects.forEach(p => {
    const loc = getProjectLocation(p.id, p.name, p.key);
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;

    const miniKpi = exportMetricsMap.get(p.key) || computeProjectMapMetricsForRange(p.id, p.name, p.key);

    const status = classifyProjectMapStatus(p, avgRopp, miniKpi);
    if (status.code === 'star') countStar++;
    else if (status.code === 'push') countPush++;
    else countMonitor++;
    totalGap += (miniKpi.gap || 0);

    const radiusPx = maxRopp > 0
      ? Math.round(9 + Math.sqrt(Math.max(0, miniKpi.ropp || 0) / maxRopp) * 15)
      : 12;

    const previewPhoto = getLatestSiteVisitPreviewForProject(p.id, p.name, p.key, visitsPoolOverride);
    points.push({
      key: p.key,
      id: p.id || '-',
      name: p.name,
      lat: loc.lat,
      lng: loc.lng,
      address: loc.address || '',
      previewPhotoUrl: previewPhoto ? previewPhoto.dataUrl : '',
      previewPhotoDate: previewPhoto ? previewPhoto.visitDate : '',
      previewPhotoCount: previewPhoto ? previewPhoto.totalPhotos : 0,
      previewGallery: previewPhoto && Array.isArray(previewPhoto.gallery) ? previewPhoto.gallery : [],
      ropp: miniKpi.ropp || 0,
      act: miniKpi.act || 0,
      gap: miniKpi.gap || 0,
      rate: Number(miniKpi.rate || 0),
      sourceLabel: miniKpi.sourceLabel || 'Sales',
      actualProducts: Array.isArray(miniKpi.actualProducts) ? miniKpi.actualProducts : [],
      statusCode: status.code,
      statusLabel: status.label,
      color: status.color,
      radiusPx
    });
  });

  if (points.length === 0) return null;

  const insightText = `ช่วงเวลาแผนที่ & พอร์ต: ${mapRangeInfo.label}  |  ปักหมุด ${points.length}/${selectedProjects.length} โครงการ (ผลงานดี ${countStar} • เร่งปิด ${countPush} • ติดตามทั่วไป ${countMonitor})  |  โอกาสคงเหลือรวม ${formatNumber(totalGap)} ${unitSuffix}`;

  return {
    unitSuffix,
    periodLabel: mapRangeInfo.label,
    totalSelectedCount: selectedProjects.length,
    pinnedCount: points.length,
    counts: { star: countStar, push: countPush, monitor: countMonitor, risk: countMonitor },
    totalGap,
    insightText,
    points
  };
}

/**
 * เรนเดอร์แผนที่ความละเอียดสูง (1400x600 PNG) สำหรับส่งออก PowerPoint (.pptx)
 * ใช้ CartoDB Tiles (CORS-enabled) ประกอบลง Off-screen Canvas + วาดหมุดและป้ายชื่อโครงการ
 * มี Offline/CORS Fallback วาดกริดพิกัดสะอาดๆ อัตโนมัติหากไม่มีอินเทอร์เน็ต
 */
async function renderOffscreenMapPngForSelectedProjects() {
  const mapData = buildProjectMapDataForExport();
  if (!mapData || !mapData.points || mapData.points.length === 0) return null;

  const W = 1400;
  const H = 600;
  const TILE_SIZE = 256;

  const lonToWorldX = (lon, z) => ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, z);
  const latToWorldY = (lat, z) => {
    const rad = (lat * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * Math.pow(2, z);
  };

  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  mapData.points.forEach(pt => {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
  });

  // คำนวณ Zoom ที่พอดีกับพื้นที่ 1400x600 (เว้นขอบ 120px)
  let zoom = 13;
  if (mapData.points.length > 1) {
    for (let z = 15; z >= 4; z--) {
      const spanX = Math.abs(lonToWorldX(maxLng, z) - lonToWorldX(minLng, z));
      const spanY = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
      if (spanX <= (W - 240) && spanY <= (H - 180)) {
        zoom = z;
        break;
      }
      zoom = z;
    }
  }

  const centerWorldX = (lonToWorldX(minLng, zoom) + lonToWorldX(maxLng, zoom)) / 2;
  const centerWorldY = (latToWorldY(minLat, zoom) + latToWorldY(maxLat, zoom)) / 2;
  const originWorldX = centerWorldX - W / 2;
  const originWorldY = centerWorldY - H / 2;

  const minTileX = Math.floor(originWorldX / TILE_SIZE);
  const maxTileX = Math.floor((originWorldX + W) / TILE_SIZE);
  const minTileY = Math.floor(originWorldY / TILE_SIZE);
  const maxTileY = Math.floor((originWorldY + H) / TILE_SIZE);
  const maxTileIdx = Math.pow(2, zoom);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // พื้นหลังสำรองกรณี Tile โหลดไม่ทันหรือออฟไลน์
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, W, H);

  const loadTileImage = (tx, ty) => new Promise((resolve) => {
    if (ty < 0 || ty >= maxTileIdx) return resolve(null);
    const wrappedX = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx;
    const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${wrappedX}`;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 3500);

    img.onload = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ img, tx, ty });
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = url;
  });

  const tilePromises = [];
  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      tilePromises.push(loadTileImage(tx, ty));
    }
  }

  const loadedTiles = await Promise.all(tilePromises);
  let drawnTileCount = 0;

  loadedTiles.forEach(res => {
    if (!res || !res.img) return;
    const drawX = Math.round(res.tx * TILE_SIZE - originWorldX);
    const drawY = Math.round(res.ty * TILE_SIZE - originWorldY);
    try {
      ctx.drawImage(res.img, drawX, drawY, TILE_SIZE, TILE_SIZE);
      drawnTileCount++;
    } catch (_) {}
  });

  // Offline / CORS Fallback Grid
  if (drawnTileCount === 0) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < W; gx += 70) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
    }
    for (let gy = 0; gy < H; gy += 70) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
    }
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px Tahoma';
    ctx.fillText('Offline Geo-Coordinate View (Relative Positions)', 20, 28);
  }

  // วาดหมุดโครงการเรียงตาม Ropp (ใหญ่ไปเล็กเพื่อให้หมุดเล็กอยู่ด้านบน)
  const sortedPts = [...mapData.points].sort((a, b) => (b.ropp || 0) - (a.ropp || 0));
  const placedLabels = [];

  sortedPts.forEach(pt => {
    const px = lonToWorldX(pt.lng, zoom) - originWorldX;
    const py = latToWorldY(pt.lat, zoom) - originWorldY;
    const r = pt.radiusPx;

    // เงาหมุด
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py + 2, r + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fill();

    // วงกลมหลัก
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = pt.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // จุดขาวตรงกลาง
    ctx.beginPath();
    ctx.arc(px, py, Math.max(3, r * 0.28), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    // วาดป้ายชื่อโครงการแบบกันทับซ้อน
    const shortName = typeof truncateProjectName20 === 'function' ? truncateProjectName20(pt.name) : pt.name.slice(0, 20);
    ctx.font = 'bold 12px Tahoma';
    const textW = ctx.measureText(shortName).width;
    const boxW = textW + 14;
    const boxH = 22;
    let boxX = Math.max(8, Math.min(W - boxW - 8, px - boxW / 2));
    let boxY = py - r - boxH - 6;
    if (boxY < 8) boxY = py + r + 6;

    const overlaps = placedLabels.some(lb =>
      !(boxX + boxW < lb.x || boxX > lb.x + lb.w || boxY + boxH < lb.y || boxY > lb.y + lb.h)
    );

    if (!overlaps && placedLabels.length < 18) {
      placedLabels.push({ x: boxX, y: boxY, w: boxW, h: boxH });
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(boxX, boxY, boxW, boxH, 6);
      } else {
        ctx.rect(boxX, boxY, boxW, boxH);
      }
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(shortName, boxX + 7, boxY + boxH / 2);
      ctx.restore();
    }
  });

  // วาด Legend มุมล่างซ้าย
  const legendItems = [
    { color: '#059669', label: 'ผลงานดี / ขยายผล (≥50%)' },
    { color: '#d97706', label: 'เร่งปิดการขาย (Ropp สูง)' },
    { color: '#4f46e5', label: 'ติดตามทั่วไป' }
  ];
  const legW = 500;
  const legH = 34;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(14, H - legH - 14, legW, legH, 10);
  else ctx.rect(14, H - legH - 14, legW, legH);
  ctx.fill();
  ctx.stroke();

  let lx = 26;
  const ly = H - legH / 2 - 14;
  ctx.font = 'bold 11.5px Tahoma';
  ctx.textBaseline = 'middle';
  legendItems.forEach(item => {
    ctx.beginPath();
    ctx.arc(lx + 6, ly, 6, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.fillText(item.label, lx + 17, ly);
    lx += ctx.measureText(item.label).width + 32;
  });
  ctx.restore();

  // Attribution มุมล่างขวา
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(W - 210, H - 24, 200, 18);
  ctx.fillStyle = '#64748b';
  ctx.font = '10px Tahoma';
  ctx.textBaseline = 'middle';
  ctx.fillText('Tiles © Esri — World Street Map', W - 210, H - 15);
  ctx.restore();

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/png');
  } catch (secErr) {
    console.warn('Canvas tainted by map tiles, retrying offline fallback:', secErr);
    return null;
  }

  return {
    dataUrl,
    insightText: mapData.insightText,
    pinnedCount: mapData.pinnedCount,
    totalSelectedCount: mapData.totalSelectedCount
  };
}


/**
 * จับภาพพื้นหลังแผนที่ (Street + Satellite) ฝังลงใน HTML Slides แบบ 100% Offline
 * พร้อมคำนวณพิกัดร้อยละ (xPct, yPct) ของทุกหมุด เพื่อให้คลิกเลือกโครงการและดูรูป Preview ได้โดยไม่โดนบล็อก 403
 */
async function renderInteractiveMapSnapshotForHtmlExport(extraVisits = null) {
  let visitsPool = (Array.isArray(extraVisits) && extraVisits.length > 0)
    ? extraVisits
    : (typeof siteVisitLogsGlobal !== 'undefined' && Array.isArray(siteVisitLogsGlobal) && siteVisitLogsGlobal.length > 0 ? siteVisitLogsGlobal : []);
  if (visitsPool.length === 0 && typeof dbGetAll === 'function') {
    try {
      if (typeof db === 'undefined' || !db) {
        if (typeof initIndexedDB === 'function') await initIndexedDB();
      }
      const dbVisits = await dbGetAll('site_visits');
      if (Array.isArray(dbVisits)) visitsPool = dbVisits;
    } catch (_) {}
  }
  const mapData = buildProjectMapDataForExport(visitsPool);
  if (!mapData || !mapData.points || mapData.points.length === 0) return null;

  const W = 1200;
  const H = 640;
  const TILE_SIZE = 256;

  const lonToWorldX = (lon, z) => ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, z);
  const latToWorldY = (lat, z) => {
    const rad = (lat * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * Math.pow(2, z);
  };

  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  mapData.points.forEach(pt => {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
  });

  let zoom = 13;
  if (mapData.points.length > 1) {
    for (let z = 15; z >= 4; z--) {
      const spanX = Math.abs(lonToWorldX(maxLng, z) - lonToWorldX(minLng, z));
      const spanY = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
      if (spanX <= (W - 220) && spanY <= (H - 160)) {
        zoom = z;
        break;
      }
      zoom = z;
    }
  }

  const centerWorldX = (lonToWorldX(minLng, zoom) + lonToWorldX(maxLng, zoom)) / 2;
  const centerWorldY = (latToWorldY(minLat, zoom) + latToWorldY(maxLat, zoom)) / 2;
  const originWorldX = centerWorldX - W / 2;
  const originWorldY = centerWorldY - H / 2;

  const minTileX = Math.floor(originWorldX / TILE_SIZE);
  const maxTileX = Math.floor((originWorldX + W) / TILE_SIZE);
  const minTileY = Math.floor(originWorldY / TILE_SIZE);
  const maxTileY = Math.floor((originWorldY + H) / TILE_SIZE);
  const maxTileIdx = Math.pow(2, zoom);

  const renderLayerCanvas = async (tileUrlBuilder, attributionText) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, W, H);

    const loadTile = (tx, ty) => new Promise((resolve) => {
      if (ty < 0 || ty >= maxTileIdx) return resolve(null);
      const wrappedX = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx;
      const url = tileUrlBuilder(zoom, wrappedX, ty);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, 4000);
      img.onload = () => { if (!done) { done = true; clearTimeout(timer); resolve({ img, tx, ty }); } };
      img.onerror = () => { if (!done) { done = true; clearTimeout(timer); resolve(null); } };
      img.src = url;
    });

    const jobs = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        jobs.push(loadTile(tx, ty));
      }
    }
    const loaded = await Promise.all(jobs);
    let okCount = 0;
    loaded.forEach(item => {
      if (!item || !item.img) return;
      const dx = Math.round(item.tx * TILE_SIZE - originWorldX);
      const dy = Math.round(item.ty * TILE_SIZE - originWorldY);
      try {
        ctx.drawImage(item.img, dx, dy, TILE_SIZE, TILE_SIZE);
        okCount++;
      } catch (_) {}
    });

    if (okCount === 0) {
      // Fallback กรณีออฟไลน์ตอนกด Export
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += 80) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 0; y <= H; y += 80) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 14px Tahoma';
      ctx.fillText('Offline Map Grid (ไม่สามารถโหลดพื้นหลังแผนที่ขณะส่งออก)', 24, 32);
    } else if (attributionText) {
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.fillRect(W - 210, H - 22, 202, 16);
      ctx.fillStyle = '#475569';
      ctx.font = '10px Tahoma';
      ctx.textBaseline = 'middle';
      ctx.fillText(attributionText, W - 204, H - 14);
    }

    try {
      return canvas.toDataURL('image/jpeg', 0.84);
    } catch (_) {
      return '';
    }
  };

  const [streetImageDataUrl, satelliteImageDataUrl] = await Promise.all([
    renderLayerCanvas(
      (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
      'Tiles © Esri — World Street Map'
    ),
    renderLayerCanvas(
      (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
      'Tiles © Esri — World Imagery'
    )
  ]);

  const projectedPoints = mapData.points.map(pt => {
    const px = lonToWorldX(pt.lng, zoom) - originWorldX;
    const py = latToWorldY(pt.lat, zoom) - originWorldY;
    return {
      ...pt,
      xPct: Number(Math.max(3, Math.min(97, (px / W) * 100)).toFixed(2)),
      yPct: Number(Math.max(5, Math.min(95, (py / H) * 100)).toFixed(2))
    };
  });

  return {
    ...mapData,
    width: W,
    height: H,
    streetImageDataUrl,
    satelliteImageDataUrl,
    points: projectedPoints
  };
}

// Export functions to global window scope
window.getProjectLocation = getProjectLocation;
window.renderProjectMap = renderProjectMap;
window.resizeProjectMap = resizeProjectMap;
window.toggleProjectMapLayer = toggleProjectMapLayer;
window.setProjectMapStatusFilter = setProjectMapStatusFilter;
window.selectProjectFromMap = selectProjectFromMap;
window.resetMapToAllProjects = resetMapToAllProjects;
window.openProjectLocationModal = openProjectLocationModal;
window.closeProjectLocationModal = closeProjectLocationModal;
window.onLocModalProjectChange = onLocModalProjectChange;
window.handleGoogleMapsLinkInput = handleGoogleMapsLinkInput;
window.useCurrentGpsForLocationModal = useCurrentGpsForLocationModal;
window.startMapPinPickerFromModal = startMapPinPickerFromModal;
window.exitMapPinPickerMode = exitMapPinPickerMode;
window.saveProjectLocationFromModal = saveProjectLocationFromModal;
window.deleteProjectLocationFromModal = deleteProjectLocationFromModal;
window.buildProjectMapDataForExport = buildProjectMapDataForExport;
window.renderOffscreenMapPngForSelectedProjects = renderOffscreenMapPngForSelectedProjects;
window.renderInteractiveMapSnapshotForHtmlExport = renderInteractiveMapSnapshotForHtmlExport;
window.handleMapMonthRangeChange = handleMapMonthRangeChange;
window.resetMapMonthRange = resetMapMonthRange;
window.populateMapMonthSelects = populateMapMonthSelects;
window.getEffectiveMapMonthRange = getEffectiveMapMonthRange;
window.computeProjectMapMetricsForRange = computeProjectMapMetricsForRange;