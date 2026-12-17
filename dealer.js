/**
 * Dealer Actual Reconciliation & Charts (dealer.js)
 * จัดการข้อมูลยอดขายผ่านผู้แทนจำหน่าย (Dealer), จับคู่รหัสโครงการ, กราฟเปรียบเทียบ Ropp vs Dealer Actual
 * ปรับปรุง:
 * 1. ยอด Actual ดึงค่าปริมาณขายจากช่อง AL (Actual_RUNIT) แทนช่อง AB (Actual)
 * 2. ช่องหน่วย (Unit) ดึงจากช่อง AM (Report_Unit) / Sales_Unit
 * 3. เชื่อมโยงช่วงเวลา (Two-way Sync) กับตัวกรองช่วงเวลาหลักบน Header (Master Period Filter)
 * 4. รองรับการรวมยอด Dealer Actual เข้าโครงการหลัก (Main Project) ตามกฎการรวมโครงการ
 * 5. อัปเดตรายชื่อกลุ่มสินค้าที่เคยเกิด Actual เพื่อเชื่อมกับตัวกรองในส่วน Sales Forecast อัตโนมัติ
 * 6. หากแถวในไฟล์ Dealer ไม่มีชื่อในช่อง APP_NAME (ช่อง I) และ PRD_GROUP_NAME (ช่อง K) ให้ใช้ชื่อจากช่อง MATERIALNAME (ช่อง O) และแสดงเฉพาะยอด Actual ในกราฟโดยไม่มี Opp
 * 7. (v31) อัปเกรดกราฟแนวโน้มรายเดือนเป็น Combo Chart (Bar + Line % Realized บนแกนขวา) และซิงค์สถานะข้อมูล/Mini-KPI อัตโนมัติ
 */

function isValidDealerGroupLabel(val) {
  if (val === undefined || val === null) return false;
  const clean = String(val).trim();
  if (!clean || clean === '-' || clean.toLowerCase() === 'null' || clean.toLowerCase() === 'undefined') {
    return false;
  }
  return true;
}

/**
 * รวมรายชื่อกลุ่มสินค้าสำหรับตัวกรองกราฟ Dealer Comparison
 * ประกอบด้วยกลุ่มสินค้าจากไฟล์ยอดขายหลัก (Col E) + สินค้าจาก MATERIALNAME (ช่อง O) ที่ไม่มี App/Prd Group
 */
function syncDealerCompProductGroups() {
  const combinedSet = new Set(Array.isArray(allForecastProductGroups) ? allForecastProductGroups : []);

  if (Array.isArray(matchedDealerList)) {
    matchedDealerList.forEach(item => {
      if (item && isValidDealerGroupLabel(item.productGroup)) {
        combinedSet.add(item.productGroup);
      }
    });
  }

  allDealerCompProductGroups = Array.from(combinedSet).sort((a, b) => a.localeCompare(b, 'th'));

  if (selectedDealerCompProducts.size === 0) {
    selectedDealerCompProducts = new Set(allDealerCompProductGroups);
  } else {
    // เพิ่มรายการสินค้าจาก MATERIALNAME (เฉพาะ Actual) เข้าไปในรายการที่เลือกอัตโนมัติเพื่อให้แสดงในกราฟทันที
    dealerOnlyActualMaterialNamesSet.forEach(matName => {
      if (allDealerCompProductGroups.includes(matName)) {
        selectedDealerCompProducts.add(matName);
      }
    });
  }
}

function handleDealerFile(file) {
  if (!file) return;
  readFileWithEncodingDetection(file, function(csvText) {
    Papa.parse(csvText, {
      header: true,
      skipEmptyLines: true,
      complete: function(results) {
        dealerRawRows = results.data;
        dbSave('cached_files', { fileType: 'dealer_data', data: dealerRawRows });
        processDealerCSV(dealerRawRows);
      }
    });
  });
}

function processDealerCSV(rows) {
  if (!rows || rows.length === 0) return;
  matchedDealerList = [];
  dealerOnlyActualMaterialNamesSet.clear();
  const yearOptionsSet = new Set();
  const monthOptionsSet = new Set();

  rows.forEach(r => {
    const rawProjectSiteId = String(r['BP_PROJECT_SITE'] || r['bp_project_site'] || '').trim();
    if (!rawProjectSiteId) return;
    if (validProjectIdsSet.size > 0 && !validProjectIdsSet.has(rawProjectSiteId)) {
      return;
    }
    const dealerName = (r['Dealer_Name'] || r['dealer_name'] || '-').trim();
    const dealerId = (r['Dealer_ID'] || r['dealer_id'] || '-').trim();
    const rawProjectName = (r['BP_PROJECT_SITE_NAME'] || r['bp_project_site_name'] || '-').trim();

    // ตรวจสอบกฎการรวมโครงการ (ย้ายเฉพาะยอด Actual เข้าโครงการหลัก)
    const mergedTarget = getMergedTargetProjectInfo(rawProjectSiteId, rawProjectName);
    const projectSiteId = mergedTarget ? (mergedTarget.id || rawProjectSiteId) : rawProjectSiteId;
    const projectName = mergedTarget ? (mergedTarget.name || rawProjectName) : rawProjectName;

    // ตรวจสอบชื่อกลุ่มสินค้าตามลำดับ: PRD_GROUP_NAME (ช่อง K) -> APP_NAME (ช่อง I) -> MATERIALNAME (ช่อง O)
    const rawPrdGroup = r['PRD_GROUP_NAME'] !== undefined ? r['PRD_GROUP_NAME'] : r['prd_group_name'];
    const rawAppName = r['APP_NAME'] !== undefined ? r['APP_NAME'] : r['app_name'];
    const rawMaterialName = r['MATERIALNAME'] !== undefined
      ? r['MATERIALNAME']
      : (r['materialname'] !== undefined ? r['materialname'] : r['Material_Name']);

    let prodGroupName = '-';
    let isOnlyActualMaterial = false;

    if (isValidDealerGroupLabel(rawPrdGroup)) {
      prodGroupName = String(rawPrdGroup).trim();
    } else if (isValidDealerGroupLabel(rawAppName)) {
      prodGroupName = String(rawAppName).trim();
    } else if (isValidDealerGroupLabel(rawMaterialName)) {
      prodGroupName = String(rawMaterialName).trim();
      isOnlyActualMaterial = true;
      dealerOnlyActualMaterialNamesSet.add(prodGroupName);
    }

    const monthVal = String(r['Months'] || r['months'] || '-').trim();
    const yearVal = String(r['Years'] || r['years'] || '-').trim();

    // ดึงค่ายอด Actual จากช่อง AL (Actual_RUNIT) แทนช่อง AB (Actual)
    const rawActualRUNIT = r['Actual_RUNIT'] !== undefined ? r['Actual_RUNIT'] : (r['actual_runit'] !== undefined ? r['actual_runit'] : r['ACTUAL_RUNIT']);
    let actualVal = 0;
    if (rawActualRUNIT !== undefined && rawActualRUNIT !== null && String(rawActualRUNIT).trim() !== '') {
      actualVal = parseNum(rawActualRUNIT);
    } else {
      actualVal = parseNum(r['Actual'] || r['actual']);
    }

    // ดึงชื่อหน่วยจากช่อง AM (Report_Unit) หรือ Sales_Unit
    const runitVal = (
      r['Report_Unit'] ||
      r['report_unit'] ||
      r['REPORT_UNIT'] ||
      r['Sales_Unit'] ||
      r['sales_unit'] ||
      r['Actual_RUNIT_NAME'] ||
      '-'
    ).trim();

    const netAmountVal = parseNum(r['NetAmount'] || r['netamount']);
    const periodStr = `${monthVal}/${yearVal}`;

    matchedDealerList.push({
      dealerId: dealerId,
      dealerName: dealerName,
      projectId: projectSiteId,
      projectName: projectName,
      origProjectId: rawProjectSiteId,
      origProjectName: rawProjectName,
      productGroup: prodGroupName,
      isOnlyActualMaterial: isOnlyActualMaterial,
      period: periodStr,
      month: monthVal,
      year: yearVal,
      actual: actualVal,
      runit: runitVal,
      netAmount: netAmountVal
    });

    if (yearVal !== '-' && yearVal !== '') {
      yearOptionsSet.add(yearVal);
    }
    if (monthVal !== '-' && monthVal !== '') {
      monthOptionsSet.add(monthVal);
    }
  });

  // ซิงค์รายการกลุ่มสินค้า (รวม MATERIALNAME ที่ไม่มี App/Prd Group)
  syncDealerCompProductGroups();

  const dealerYearSelect = document.getElementById('dealerYearFilter');
  if (dealerYearSelect) {
    let yrOptions = '<option value="all">ปีทั้งหมด</option>';
    Array.from(yearOptionsSet).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).forEach(y => {
      yrOptions += `<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`;
    });
    dealerYearSelect.innerHTML = yrOptions;
  }

  const thaiMonthNames = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];
  function getMonthOrder(m) {
    const num = parseInt(m, 10);
    if (!isNaN(num)) return num;
    const idx = thaiMonthNames.findIndex(name => m.includes(name.replace('.', '')));
    return idx !== -1 ? idx + 1 : 99;
  }

  const dealerMonthSelect = document.getElementById('dealerMonthFilter');
  if (dealerMonthSelect) {
    let moOptions = '<option value="all">เดือนทั้งหมด</option>';
    Array.from(monthOptionsSet).sort((a, b) => getMonthOrder(a) - getMonthOrder(b)).forEach(m => {
      const mNum = parseInt(m, 10);
      const label = (!isNaN(mNum) && mNum >= 1 && mNum <= 12) ? `${thaiMonthNames[mNum - 1]} (${m})` : m;
      moOptions += `<option value="${escapeHtml(m)}">${escapeHtml(label)}</option>`;
    });
    dealerMonthSelect.innerHTML = moOptions;
  }

  const elMatchSummary = document.getElementById('dealerMatchSummary');
  if (elMatchSummary) {
    const matFallbackCount = dealerOnlyActualMaterialNamesSet.size;
    const matNote = matFallbackCount > 0 ? ` | ใช้ชื่อ Material Name (เฉพาะ Actual) ${matFallbackCount} รายการ` : '';
    elMatchSummary.textContent = `จับคู่ตรงกับไฟล์ยอดขายได้ ${matchedDealerList.length.toLocaleString()} แถว${matNote}`;
  }
  renderDealerTable();
  initDealerComparisonControls();

  if (typeof updateKpiSummary === 'function') {
    updateKpiSummary();
  }
  if (typeof updateDataReadinessStrip === 'function') {
    updateDataReadinessStrip();
  }
  if (typeof renderPortfolioBubbleChart === 'function') {
    renderPortfolioBubbleChart();
  }
  if (typeof renderWeeklySiteVisitDashboard === 'function') {
    renderWeeklySiteVisitDashboard();
  }

  // อัปเดตรายชื่อสินค้าที่เคยเกิด Actual สำหรับตัวกรองในส่วน Sales Forecast
  if (typeof refreshDealerActualForecastSelection === 'function') {
    refreshDealerActualForecastSelection(false);
  }
  if (typeof renderForecastProductCheckboxes === 'function') {
    renderForecastProductCheckboxes();
  }
  if (typeof forecastOnlyDealerActual !== 'undefined' && forecastOnlyDealerActual) {
    if (typeof updateForecastProductChart === 'function') updateForecastProductChart();
    if (typeof updateForecastProjectChart === 'function') updateForecastProjectChart();
    if (typeof updateForecastMatrix === 'function') updateForecastMatrix();
  }
}

// ==========================================
// ตัวกรองช่วงเวลาอิสระเฉพาะแท็บ ยอดขายรายโครงการ (Actual / Dealer)
// (แยกออกจากช่วงเวลาภาพรวมด้านบนอย่างสมบูรณ์)
// ==========================================
let selectedDealerStartMonthIdx = null;
let selectedDealerEndMonthIdx = null;

function getEffectiveDealerMonthRange() {
  const total = Array.isArray(allMonthHeadersGlobal) ? allMonthHeadersGlobal.length : 0;
  if (total === 0) {
    return { startIdx: 0, endIdx: -1, isFullRange: true };
  }
  let s = (selectedDealerStartMonthIdx === null || selectedDealerStartMonthIdx === undefined || selectedDealerStartMonthIdx < 0 || selectedDealerStartMonthIdx >= total)
    ? 0
    : selectedDealerStartMonthIdx;
  let e = (selectedDealerEndMonthIdx === null || selectedDealerEndMonthIdx === undefined || selectedDealerEndMonthIdx < 0 || selectedDealerEndMonthIdx >= total)
    ? total - 1
    : selectedDealerEndMonthIdx;
  if (e < s) {
    const tmp = s; s = e; e = tmp;
  }
  return { startIdx: s, endIdx: e, isFullRange: (s === 0 && e === total - 1) };
}

function isDealerItemInDealerMonthRange(item) {
  if (!Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) return true;
  const { startIdx, endIdx, isFullRange } = getEffectiveDealerMonthRange();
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

function resetDealerCompMonthRange() {
  if (!Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) return;
  selectedDealerStartMonthIdx = 0;
  selectedDealerEndMonthIdx = allMonthHeadersGlobal.length - 1;
  const sMonth = document.getElementById('dealerCompStartMonthSelect');
  const eMonth = document.getElementById('dealerCompEndMonthSelect');
  if (sMonth) sMonth.value = '0';
  if (eMonth) eMonth.value = String(allMonthHeadersGlobal.length - 1);
  updateDealerComparisonCharts();
  renderDealerTable();
}

function getFilteredDealerItems() {
  const searchTerm = (document.getElementById('dealerSearchInput')?.value || '').toLowerCase().trim();
  const selectedYear = document.getElementById('dealerYearFilter')?.value || 'all';
  const selectedMonth = document.getElementById('dealerMonthFilter')?.value || 'all';

  return matchedDealerList.filter(item => {
    if (selectedMasterProject !== 'all') {
      const matchProj = item.projectId === selectedMasterProject || item.projectName === selectedMasterProject;
      if (!matchProj) return false;
    }
    if (!isDealerItemInDealerMonthRange(item)) {
      return false;
    }
    if (selectedYear !== 'all' && item.year !== selectedYear) return false;
    if (selectedMonth !== 'all' && item.month !== selectedMonth) return false;
    if (searchTerm) {
      const match = item.dealerName.toLowerCase().includes(searchTerm) ||
                    item.dealerId.toLowerCase().includes(searchTerm) ||
                    item.projectId.toLowerCase().includes(searchTerm) ||
                    item.projectName.toLowerCase().includes(searchTerm) ||
                    item.productGroup.toLowerCase().includes(searchTerm);
      if (!match) return false;
    }
    return true;
  });
}

function renderDealerTable() {
  const tbody = document.getElementById('dealerTableBody');
  if (!tbody) return;

  const filtered = getFilteredDealerItems();

  let sumActual = 0;
  let sumNetAmount = 0;
  filtered.forEach(it => {
    sumActual += it.actual;
    sumNetAmount += it.netAmount;
  });

  const elMatchedCount = document.getElementById('dealerMatchedCount');
  if (elMatchedCount) elMatchedCount.textContent = `${filtered.length.toLocaleString()} รายการ`;
  const elTotalActualQty = document.getElementById('dealerTotalActualQty');
  if (elTotalActualQty) elTotalActualQty.textContent = formatNumber(sumActual);
  const elTotalNetAmount = document.getElementById('dealerTotalNetAmount');
  if (elTotalNetAmount) elTotalNetAmount.textContent = `${formatNumber(sumNetAmount)} บาท`;

  if (filtered.length === 0) {
    const hasUploadedDealer = Array.isArray(dealerRawRows) && dealerRawRows.length > 0;
    if (!hasUploadedDealer) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="py-8 text-center">
            <div class="space-y-2">
              <div class="text-slate-500 font-medium">ยังไม่ได้อัปโหลดไฟล์ยอดขายผู้แทนจำหน่าย (Dealer CSV)</div>
              <label for="dealerFileInput" class="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-xs cursor-pointer transition-colors">
                <span>🏬</span> <span>อัปโหลดไฟล์ Dealer CSV ตอนนี้</span>
              </label>
            </div>
          </td>
        </tr>
      `;
    } else {
      tbody.innerHTML = `<tr><td colspan="8" class="py-6 text-center text-slate-400">ไม่พบรายการยอดขาย Dealer ตามเงื่อนไขและตัวกรองที่เลือก</td></tr>`;
    }
    return;
  }

  tbody.innerHTML = filtered.map(item => {
    const onlyActBadge = (item.isOnlyActualMaterial || dealerOnlyActualMaterialNamesSet.has(item.productGroup))
      ? `<span class="ml-1 inline-block text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-semibold" title="ไม่มีชื่อ App Name / Prd Group ใช้ชื่อจาก MATERIALNAME (แสดงเฉพาะ Actual)">Material (Actual เท่านั้น)</span>`
      : '';

    return `
      <tr class="hover:bg-emerald-50/40 transition-colors">
        <td class="py-2.5 px-3">
          <div class="font-semibold text-slate-800">${escapeHtml(item.dealerName)}</div>
          <div class="text-[10px] text-slate-400 font-mono">${escapeHtml(item.dealerId)}</div>
        </td>
        <td class="py-2.5 px-3 font-mono font-bold text-indigo-700">${escapeHtml(item.projectId)}</td>
        <td class="py-2.5 px-3 font-medium text-slate-800 max-w-xs truncate" title="${escapeHtml(item.projectName)}">${escapeHtml(item.projectName)}</td>
        <td class="py-2.5 px-3 text-slate-600">
          <span>${escapeHtml(item.productGroup)}</span>${onlyActBadge}
        </td>
        <td class="py-2.5 px-2 text-center font-mono text-slate-500">${escapeHtml(item.period)}</td>
        <td class="py-2.5 px-3 text-right font-mono text-slate-700 font-medium">${formatNumber(item.actual)}</td>
        <td class="py-2.5 px-3 text-center font-mono text-slate-500 bg-slate-50/60 rounded">${escapeHtml(item.runit)}</td>
        <td class="py-2.5 px-3 text-right font-mono font-bold text-emerald-600">${formatNumber(item.netAmount)}</td>
      </tr>
    `;
  }).join('');
}

function exportDealerToExcel() {
  const filtered = getFilteredDealerItems();

  if (!filtered || filtered.length === 0) {
    alert('ไม่มีข้อมูล Dealer ตามเงื่อนไขสำหรับ Export');
    return;
  }

  const data = filtered.map(item => ({
    "Dealer ID": item.dealerId,
    "Dealer Name": item.dealerName,
    "BP_PROJECT_SITE (ตรงกับไฟล์แรก)": item.projectId,
    "ชื่อโครงการ": item.projectName,
    "กลุ่มสินค้า / Material Name": item.productGroup,
    "ประเภทข้อมูล": (item.isOnlyActualMaterial || dealerOnlyActualMaterialNamesSet.has(item.productGroup)) ? 'Material Name (เฉพาะ Actual)' : 'กลุ่มสินค้าปกติ',
    "งวด (เดือน/ปี)": item.period,
    "ปริมาณขายจริง (Actual)": item.actual,
    "หน่วย (Report_Unit)": item.runit,
    "ยอดขายสุทธิ (NetAmount บาท)": item.netAmount
  }));
  downloadExcel(data, 'Dealer_Actual_Sales_Matched_Only', 'Dealer_Sales');
}

function initDealerComparisonControls() {
  syncDealerCompProductGroups();

  const sMonth = document.getElementById('dealerCompStartMonthSelect');
  const eMonth = document.getElementById('dealerCompEndMonthSelect');
  if (sMonth && eMonth && allMonthHeadersGlobal.length > 0) {
    const opts = allMonthHeadersGlobal.map((m, idx) => `<option value="${idx}">${escapeHtml(m.monthYear)}</option>`).join('');
    sMonth.innerHTML = opts;
    eMonth.innerHTML = opts;

    const { startIdx, endIdx } = getEffectiveDealerMonthRange();
    sMonth.value = String(startIdx);
    eMonth.value = String(endIdx);
  }

  populateDealerSubChartsMonthSelects();
  renderDealerCompProductCheckboxes();
  updateDealerComparisonCharts();
}

function handleDealerCompMonthRangeChange(e) {
  const sMonth = document.getElementById('dealerCompStartMonthSelect');
  const eMonth = document.getElementById('dealerCompEndMonthSelect');
  if (!sMonth || !eMonth) return;
  let startIdx = parseInt(sMonth.value, 10);
  let endIdx = parseInt(eMonth.value, 10);
  if (startIdx > endIdx) {
    if (e && e.target && e.target.id === 'dealerCompStartMonthSelect') {
      endIdx = startIdx;
      eMonth.value = String(endIdx);
    } else {
      startIdx = endIdx;
      sMonth.value = String(startIdx);
    }
  }

  // อัปเดตเฉพาะช่วงเวลาของแท็บยอดขายรายโครงการ (แยกอิสระจากตัวกรองภาพรวมด้านบน)
  selectedDealerStartMonthIdx = startIdx;
  selectedDealerEndMonthIdx = endIdx;
  updateDealerComparisonCharts();
  renderDealerTable();
}

function renderDealerCompProductCheckboxes() {
  const elList = document.getElementById('dealerCompProductCheckboxList');
  if (!elList) return;
  const groupList = (Array.isArray(allDealerCompProductGroups) && allDealerCompProductGroups.length > 0)
    ? allDealerCompProductGroups
    : allForecastProductGroups;

  if (!groupList || groupList.length === 0) {
    elList.innerHTML = `<div class="text-slate-400 py-1 text-center">ไม่พบกลุ่มสินค้า</div>`;
    return;
  }
  elList.innerHTML = groupList.map(p => {
    const isChecked = selectedDealerCompProducts.has(p);
    const isOnlyActual = dealerOnlyActualMaterialNamesSet.has(p);
    const jsVal = escapeJsString(p);
    const badgeHtml = isOnlyActual
      ? `<span class="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-semibold shrink-0" title="ใช้ชื่อจาก MATERIALNAME แสดงเฉพาะ Actual (ไม่มี Opp)">Actual เท่านั้น</span>`
      : '';

    return `
      <label class="flex items-center gap-2 hover:bg-slate-50 p-1 rounded cursor-pointer transition-colors">
        <input type="checkbox" value="${escapeHtml(p)}" ${isChecked ? 'checked' : ''} onchange="toggleDealerCompProduct('${jsVal}')"
               class="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5 shrink-0">
        <span class="truncate flex-1" title="${escapeHtml(p)}">${escapeHtml(p)}</span>
        ${badgeHtml}
      </label>
    `;
  }).join('');
  updateDealerCompProductDropdownLabel();
}

function toggleDealerCompProduct(prodName) {
  if (selectedDealerCompProducts.has(prodName)) {
    selectedDealerCompProducts.delete(prodName);
  } else {
    selectedDealerCompProducts.add(prodName);
  }
  updateDealerCompProductDropdownLabel();
  updateDealerComparisonCharts();
}

function selectAllDealerCompProducts(shouldSelectAll) {
  const groupList = (Array.isArray(allDealerCompProductGroups) && allDealerCompProductGroups.length > 0)
    ? allDealerCompProductGroups
    : allForecastProductGroups;

  if (shouldSelectAll) {
    selectedDealerCompProducts = new Set(groupList);
  } else {
    selectedDealerCompProducts.clear();
  }
  renderDealerCompProductCheckboxes();
  updateDealerComparisonCharts();
}

function updateDealerCompProductDropdownLabel() {
  const label = document.getElementById('dealerCompProductDropdownLabel');
  if (!label) return;
  const groupList = (Array.isArray(allDealerCompProductGroups) && allDealerCompProductGroups.length > 0)
    ? allDealerCompProductGroups
    : allForecastProductGroups;
  const count = selectedDealerCompProducts.size;
  const total = groupList.length;
  if (count === total) {
    label.textContent = 'เลือกกลุ่มสินค้าทั้งหมด';
  } else if (count === 0) {
    label.textContent = 'ไม่ได้เลือกกลุ่มสินค้า (0)';
  } else {
    label.textContent = `เลือก ${count} จาก ${total} สินค้า`;
  }
}

function getDealerItemMonthHeaderIndex(item, targetMonthHeaders) {
  let mNum = parseInt(item.month, 10);
  if (isNaN(mNum)) {
    const thaiMonthNames = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const idx = thaiMonthNames.findIndex(name => item.month.includes(name.replace('.', '')));
    if (idx !== -1) mNum = idx + 1;
  }
  let yNum = parseInt(item.year, 10);
  if (!isNaN(yNum)) {
    yNum = normalizeYear(yNum);
  }
  if (isNaN(mNum) || isNaN(yNum)) return -1;
  const mIdx0 = mNum - 1;

  return targetMonthHeaders.findIndex(h => h.parsedDate && h.parsedDate.year === yNum && h.parsedDate.month === mIdx0);
}

// ==========================================
// ตัวกรองช่วงเวลาอิสระเฉพาะกราฟ Top โครงการ & รายกลุ่มสินค้า (Dealer vs Ropp)
// แยกอิสระจากกราฟรายเดือนด้านบน ตัวกรองหลัก และแท็บอื่น
// ==========================================
let selectedDealerSubChartsStartMonthIdx = null;
let selectedDealerSubChartsEndMonthIdx = null;

function getEffectiveDealerSubChartsMonthRange() {
  if (!Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) {
    return { startIdx: 0, endIdx: 0, isFullRange: true };
  }
  const maxIdx = allMonthHeadersGlobal.length - 1;
  let s = (selectedDealerSubChartsStartMonthIdx === null || selectedDealerSubChartsStartMonthIdx === undefined || isNaN(selectedDealerSubChartsStartMonthIdx))
    ? 0
    : Math.max(0, Math.min(maxIdx, Number(selectedDealerSubChartsStartMonthIdx)));
  let e = (selectedDealerSubChartsEndMonthIdx === null || selectedDealerSubChartsEndMonthIdx === undefined || isNaN(selectedDealerSubChartsEndMonthIdx))
    ? maxIdx
    : Math.max(0, Math.min(maxIdx, Number(selectedDealerSubChartsEndMonthIdx)));
  if (s > e) {
    const tmp = s;
    s = e;
    e = tmp;
  }
  return { startIdx: s, endIdx: e, isFullRange: (s === 0 && e === maxIdx) };
}

function populateDealerSubChartsMonthSelects() {
  const sMonth = document.getElementById('dealerSubChartsStartMonthSelect');
  const eMonth = document.getElementById('dealerSubChartsEndMonthSelect');
  if (!sMonth || !eMonth) return;

  if (!Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) {
    sMonth.innerHTML = '<option value="">ทั้งหมด</option>';
    eMonth.innerHTML = '<option value="">ทั้งหมด</option>';
    return;
  }

  const { startIdx, endIdx } = getEffectiveDealerSubChartsMonthRange();
  const opts = allMonthHeadersGlobal.map((m, idx) => `<option value="${idx}">${escapeHtml(m.monthYear)}</option>`).join('');
  sMonth.innerHTML = opts;
  eMonth.innerHTML = opts;
  sMonth.value = String(startIdx);
  eMonth.value = String(endIdx);
}

function handleDealerSubChartsMonthRangeChange(e) {
  const sMonth = document.getElementById('dealerSubChartsStartMonthSelect');
  const eMonth = document.getElementById('dealerSubChartsEndMonthSelect');
  if (!sMonth || !eMonth || !Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) return;

  let startIdx = parseInt(sMonth.value, 10);
  let endIdx = parseInt(eMonth.value, 10);
  if (isNaN(startIdx)) startIdx = 0;
  if (isNaN(endIdx)) endIdx = allMonthHeadersGlobal.length - 1;

  if (startIdx > endIdx) {
    if (e && e.target && e.target.id === 'dealerSubChartsStartMonthSelect') {
      endIdx = startIdx;
      eMonth.value = String(endIdx);
    } else {
      startIdx = endIdx;
      sMonth.value = String(startIdx);
    }
  }

  selectedDealerSubChartsStartMonthIdx = startIdx;
  selectedDealerSubChartsEndMonthIdx = endIdx;
  updateDealerSubCharts();
}

function resetDealerSubChartsMonthRange() {
  if (!Array.isArray(allMonthHeadersGlobal) || allMonthHeadersGlobal.length === 0) return;
  selectedDealerSubChartsStartMonthIdx = 0;
  selectedDealerSubChartsEndMonthIdx = allMonthHeadersGlobal.length - 1;
  populateDealerSubChartsMonthSelects();
  updateDealerSubCharts();
}

function updateDealerComparisonCharts() {
  if (!parsedDataRowsGlobal || parsedDataRowsGlobal.length === 0) return;
  const unitSuffix = getUnitSuffix();

  const { startIdx, endIdx } = getEffectiveDealerMonthRange();
  const selectedMonthHeaders = allMonthHeadersGlobal.slice(startIdx, endIdx + 1);

  const monthlyRoppArr = new Array(selectedMonthHeaders.length).fill(0);
  const monthlyDealerActArr = new Array(selectedMonthHeaders.length).fill(0);

  parsedDataRowsGlobal.forEach(row => {
    const projectCode = (row[0] || '').trim();
    const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
    const projectKey = projectCode || projectName;
    const productGroup = (row[4] || 'อื่นๆ').trim();

    if (dealerOnlyActualMaterialNamesSet.has(productGroup)) return;

    if (selectedMasterProject !== 'all') {
      if (projectKey !== selectedMasterProject && projectCode !== selectedMasterProject && projectName !== selectedMasterProject) return;
    }
    if (!selectedDealerCompProducts.has(productGroup)) return;

    const unitPrice = getUnitPrice(productGroup);

    selectedMonthHeaders.forEach((m, mIdx) => {
      const rUnit = parseNum(row[m.roppCol]);
      const rVal = displayMode === 'baht' ? (rUnit * unitPrice) : rUnit;
      monthlyRoppArr[mIdx] += rVal;
    });
  });

  matchedDealerList.forEach(item => {
    const productGroup = item.productGroup;

    if (selectedMasterProject !== 'all') {
      if (item.projectId !== selectedMasterProject && item.projectName !== selectedMasterProject) return;
    }
    if (!selectedDealerCompProducts.has(productGroup)) return;

    const matchedMIdx = getDealerItemMonthHeaderIndex(item, selectedMonthHeaders);
    if (matchedMIdx === -1) return;

    const actVal = displayMode === 'baht' ? item.netAmount : item.actual;
    monthlyDealerActArr[matchedMIdx] += actVal;
  });

  // คำนวณ % Realized รายเดือนสำหรับเส้น Combo Chart
  const monthlyRealizeRateArr = selectedMonthHeaders.map((_, idx) => {
    const ropp = monthlyRoppArr[idx] || 0;
    const act = monthlyDealerActArr[idx] || 0;
    if (ropp > 0) return Number(((act / ropp) * 100).toFixed(1));
    return act > 0 ? 100 : 0;
  });

  // กราฟ 1: Combo Chart (Bar: Ropp vs Dealer Actual + Line: % Realized บนแกนขวา)
  const canvasMonthlyComp = document.getElementById('dealerCompMonthlyChart');
  if (canvasMonthlyComp) {
    const ctxMonthlyComp = canvasMonthlyComp.getContext('2d');
    if (chartDealerCompMonthlyInstance) chartDealerCompMonthlyInstance.destroy();
    chartDealerCompMonthlyInstance = new Chart(ctxMonthlyComp, {
      type: 'bar',
      data: {
        labels: selectedMonthHeaders.map(m => m.monthYear),
        datasets: [
          {
            type: 'bar',
            label: `โอกาส (Ropp - ${unitSuffix})`,
            data: monthlyRoppArr,
            backgroundColor: '#60a5fa',
            borderRadius: 4,
            yAxisID: 'y',
            order: 2
          },
          {
            type: 'bar',
            label: `ยอดขายจริง Dealer (Actual - ${unitSuffix})`,
            data: monthlyDealerActArr,
            backgroundColor: '#059669',
            borderRadius: 4,
            yAxisID: 'y',
            order: 3
          },
          {
            type: 'line',
            label: '% Realized (อัตราความสำเร็จ)',
            data: monthlyRealizeRateArr,
            borderColor: '#f59e0b',
            backgroundColor: '#f59e0b',
            borderWidth: 2.5,
            pointRadius: 3.5,
            pointHoverRadius: 5,
            tension: 0.25,
            fill: false,
            yAxisID: 'y1',
            order: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 12, font: { family: 'Prompt' } } },
          tooltip: {
            callbacks: {
              label: (context) => {
                if (context.dataset.yAxisID === 'y1') {
                  return `${context.dataset.label}: ${Number(context.raw || 0).toFixed(1)}%`;
                }
                return `${context.dataset.label}: ${formatNumber(context.raw)} ${unitSuffix}`;
              }
            }
          }
        },
        scales: {
          x: { stacked: false, ticks: { font: { family: 'Prompt', size: 11 } } },
          y: {
            type: 'linear',
            position: 'left',
            stacked: false,
            ticks: { font: { family: 'Prompt' }, callback: (v) => v.toLocaleString() }
          },
          y1: {
            type: 'linear',
            position: 'right',
            min: 0,
            suggestedMax: 100,
            grid: { drawOnChartArea: false },
            ticks: {
              font: { family: 'Prompt', size: 10 },
              color: '#d97706',
              callback: (v) => `${v}%`
            }
          }
        }
      }
    });
  }

  // อัปเดตกราฟ 2 และ 3 โดยใช้ช่วงเวลาอิสระของตัวเอง
  updateDealerSubCharts();
}

function updateDealerSubCharts() {
  if (!parsedDataRowsGlobal || parsedDataRowsGlobal.length === 0) return;
  const unitSuffix = getUnitSuffix();

  const { startIdx, endIdx } = getEffectiveDealerSubChartsMonthRange();
  const selectedMonthHeaders = allMonthHeadersGlobal.slice(startIdx, endIdx + 1);

  const projectRoppMap = {};
  const productRoppMap = {};

  parsedDataRowsGlobal.forEach(row => {
    const projectCode = (row[0] || '').trim();
    const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
    const projectKey = projectCode || projectName;
    const productGroup = (row[4] || 'อื่นๆ').trim();

    if (dealerOnlyActualMaterialNamesSet.has(productGroup)) return;

    if (selectedMasterProject !== 'all') {
      if (projectKey !== selectedMasterProject && projectCode !== selectedMasterProject && projectName !== selectedMasterProject) return;
    }
    if (!selectedDealerCompProducts.has(productGroup)) return;

    const unitPrice = getUnitPrice(productGroup);
    let rowRoppSum = 0;

    selectedMonthHeaders.forEach(m => {
      const rUnit = parseNum(row[m.roppCol]);
      const rVal = displayMode === 'baht' ? (rUnit * unitPrice) : rUnit;
      rowRoppSum += rVal;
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

  matchedDealerList.forEach(item => {
    const projectKey = item.projectId;
    const productGroup = item.productGroup;

    if (selectedMasterProject !== 'all') {
      if (item.projectId !== selectedMasterProject && item.projectName !== selectedMasterProject) return;
    }
    if (!selectedDealerCompProducts.has(productGroup)) return;

    const matchedMIdx = getDealerItemMonthHeaderIndex(item, selectedMonthHeaders);
    if (matchedMIdx === -1) return;

    const actVal = displayMode === 'baht' ? item.netAmount : item.actual;

    projectDealerActMap[projectKey] = (projectDealerActMap[projectKey] || 0) + actVal;
    if (item.projectName && item.projectName !== '-') {
      projectDealerNameMap[projectKey] = item.projectName;
    }
    productDealerActMap[productGroup] = (productDealerActMap[productGroup] || 0) + actVal;
  });

  // กราฟ 2: Top โครงการ
  const allCompProjectKeys = new Set([...Object.keys(projectRoppMap), ...Object.keys(projectDealerActMap)]);
  const projectCompList = Array.from(allCompProjectKeys).map(key => {
    const fallbackName = projectDealerNameMap[key] || key;
    const roppData = projectRoppMap[key] || { name: fallbackName, code: key, ropp: 0 };
    const dealerAct = projectDealerActMap[key] || 0;
    return {
      key: key,
      name: roppData.name || fallbackName,
      code: roppData.code || key,
      ropp: roppData.ropp,
      dealerAct: dealerAct,
      total: roppData.ropp + dealerAct
    };
  }).sort((a, b) => b.total - a.total).slice(0, 10);

  const canvasProjComp = document.getElementById('dealerCompProjectChart');
  if (canvasProjComp) {
    const ctxProjComp = canvasProjComp.getContext('2d');
    if (chartDealerCompProjectInstance) chartDealerCompProjectInstance.destroy();
    chartDealerCompProjectInstance = new Chart(ctxProjComp, {
      type: 'bar',
      data: {
        labels: projectCompList.map(p => p.name.length > 15 ? p.name.slice(0, 15) + '...' : p.name),
        datasets: [
          {
            label: `โอกาส (Ropp - ${unitSuffix})`,
            data: projectCompList.map(p => p.ropp),
            backgroundColor: '#60a5fa',
            borderRadius: 4
          },
          {
            label: `ยอดขายจริง Dealer (Actual - ${unitSuffix})`,
            data: projectCompList.map(p => p.dealerAct),
            backgroundColor: '#059669',
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 12, font: { family: 'Prompt' } } },
          tooltip: {
            callbacks: {
              title: (items) => projectCompList[items[0].dataIndex].name,
              label: (context) => `${context.dataset.label}: ${formatNumber(context.raw)} ${unitSuffix}`
            }
          }
        },
        scales: {
          x: { stacked: false, ticks: { font: { family: 'Prompt', size: 10 } } },
          y: { stacked: false, ticks: { font: { family: 'Prompt' }, callback: (v) => v.toLocaleString() } }
        }
      }
    });
  }

  // กราฟ 3: Top กลุ่มสินค้า (รวมสินค้าจาก MATERIALNAME ที่มีเฉพาะ Actual โดยให้ Ropp = 0)
  const allCompProductNames = new Set([...Object.keys(productRoppMap), ...Object.keys(productDealerActMap)]);
  const productCompList = Array.from(allCompProductNames).map(prod => {
    const isOnlyActual = dealerOnlyActualMaterialNamesSet.has(prod);
    const ropp = isOnlyActual ? 0 : (productRoppMap[prod] || 0);
    const dealerAct = productDealerActMap[prod] || 0;
    return {
      name: prod,
      isOnlyActual: isOnlyActual,
      ropp: ropp,
      dealerAct: dealerAct,
      total: ropp + dealerAct
    };
  }).sort((a, b) => b.total - a.total).slice(0, 10);

  const canvasProdComp = document.getElementById('dealerCompProductChart');
  if (canvasProdComp) {
    const ctxProdComp = canvasProdComp.getContext('2d');
    if (chartDealerCompProductInstance) chartDealerCompProductInstance.destroy();
    chartDealerCompProductInstance = new Chart(ctxProdComp, {
      type: 'bar',
      data: {
        labels: productCompList.map(p => p.name.length > 26 ? p.name.slice(0, 26) + '...' : p.name),
        datasets: [
          {
            label: `โอกาส (Ropp - ${unitSuffix})`,
            data: productCompList.map(p => p.ropp),
            backgroundColor: '#60a5fa',
            borderRadius: 4
          },
          {
            label: `ยอดขายจริง Dealer (Actual - ${unitSuffix})`,
            data: productCompList.map(p => p.dealerAct),
            backgroundColor: '#059669',
            borderRadius: 4
          }
        ]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 12, font: { family: 'Prompt' } } },
          tooltip: {
            callbacks: {
              title: (items) => {
                const item = productCompList[items[0].dataIndex];
                return item.isOnlyActual ? `${item.name} [Material Name - เฉพาะ Actual]` : item.name;
              },
              label: (context) => `${context.dataset.label}: ${formatNumber(context.raw)} ${unitSuffix}`
            }
          }
        },
        scales: {
          x: { stacked: false, ticks: { font: { family: 'Prompt' }, callback: (v) => v.toLocaleString() } },
          y: { stacked: false, ticks: { font: { family: 'Prompt', size: 10 } } }
        }
      }
    });
  }
}

window.syncDealerCompProductGroups = syncDealerCompProductGroups;
window.resetDealerCompMonthRange = resetDealerCompMonthRange;
window.getEffectiveDealerMonthRange = getEffectiveDealerMonthRange;
window.isDealerItemInDealerMonthRange = isDealerItemInDealerMonthRange;
window.handleDealerSubChartsMonthRangeChange = handleDealerSubChartsMonthRangeChange;
window.resetDealerSubChartsMonthRange = resetDealerSubChartsMonthRange;
window.populateDealerSubChartsMonthSelects = populateDealerSubChartsMonthSelects;
window.updateDealerSubCharts = updateDealerSubCharts;