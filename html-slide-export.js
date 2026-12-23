/**
 * Interactive HTML Slide Deck Export Module (html-slide-export.js)
 * สร้างไฟล์นำเสนอรูปแบบ Interactive HTML (.html) จบในไฟล์เดียว (Self-Contained)
 * คุณสมบัติ Interactive ภายในไฟล์ที่ส่งออก:
 * 1. Slide Navigation ครบครัน: ปุ่มเลื่อนซ้าย/ขวา, คีย์บอร์ด (ลูกศร / Space / Esc), ปัดหน้าจอ (Touch Swipe), Fullscreen และหน้าสารบัญ Slide Grid
 * 2. Live Interactive Charts (Chart.js): รวมถึงกราฟแผนผังพอร์ตโครงการ (แกน X = จำนวนกลุ่มสินค้าที่ซื้อจริง, แกน Y = % Realized, ขนาดฟอง = มูลค่าโอกาส Ropp)
 * 3. Searchable & Sortable Tables: ค้นหาโครงการและคลิกหัวตารางเพื่อเรียงลำดับได้ทั้งตาราง Top Projects และตาราง Forecast Matrix
 * 4. Site Visit Interactive Gallery & Risk Filter: กดซูมดูรูปถ่ายหน้างานเต็มจอ (Lightbox) และสลับดูเฉพาะงานที่มีความเสี่ยงได้
 * 5. ใช้ข้อมูลและระบบสรุป AI (gemini-3.5-flash-lite) ชุดเดียวกับโมดูล Export รายงาน
 */

function openHtmlSlideExportModal() {
  if (typeof openPptxExportModal === 'function') {
    openPptxExportModal();
    setTimeout(() => {
      const htmlBtn = document.getElementById('exportInteractiveHtmlMainBtn');
      if (htmlBtn) {
        htmlBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        htmlBtn.classList.add('ring-2', 'ring-teal-400');
        setTimeout(() => htmlBtn.classList.remove('ring-2', 'ring-teal-400'), 1600);
      }
    }, 120);
  } else {
    alert('ไม่พบหน้าต่างตั้งค่าการส่งออก กรุณารีเฟรชหน้าเว็บอีกครั้ง');
  }
}

/**
 * รวบรวมข้อมูลกราฟทั้ง 6 ชุด (รวมแผนผังพอร์ตโครงการ Portfolio Quadrant) ในรูปแบบ Structured Data เพื่อสร้างกราฟ Chart.js แบบ Interactive ในไฟล์ HTML
 */
function collectInteractiveChartsPayload() {
  if (!Array.isArray(parsedDataRowsGlobal) || parsedDataRowsGlobal.length === 0) return [];

  const unitSuffix = getUnitSuffix();
  const activeForecastMode = typeof forecastDisplayMode !== 'undefined' ? forecastDisplayMode : displayMode;
  const forecastUnitSuffix = typeof getForecastUnitSuffix === 'function' ? getForecastUnitSuffix() : getUnitSuffix();
  const actualFilterNote = typeof getForecastActualFilterNote === 'function' ? getForecastActualFilterNote() : '';

  const chartsList = [];

  // 1. กราฟเปรียบเทียบ Dealer Actual รายเดือน + % Realized (ใช้ช่วงเดือนของกราฟรายเดือน)
  if (Array.isArray(allMonthHeadersGlobal) && allMonthHeadersGlobal.length > 0) {
    const sMonth = document.getElementById('dealerCompStartMonthSelect');
    const eMonth = document.getElementById('dealerCompEndMonthSelect');
    const rawStart = sMonth ? parseInt(sMonth.value, 10) : NaN;
    const rawEnd = eMonth ? parseInt(eMonth.value, 10) : NaN;

    let startIdx = !Number.isNaN(rawStart) ? rawStart : 0;
    let endIdx = !Number.isNaN(rawEnd) ? rawEnd : (allMonthHeadersGlobal.length - 1);
    if (startIdx > endIdx) [startIdx, endIdx] = [endIdx, startIdx];

    const selectedMonthHeaders = allMonthHeadersGlobal.slice(startIdx, endIdx + 1);
    const monthlyRoppArr = new Array(selectedMonthHeaders.length).fill(0);
    const monthlyDealerActArr = new Array(selectedMonthHeaders.length).fill(0);

    parsedDataRowsGlobal.forEach(row => {
      const projectCode = (row[0] || '').trim();
      const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
      const projectKey = projectCode || projectName;
      const productGroup = (row[4] || 'อื่นๆ').trim();

      if (typeof dealerOnlyActualMaterialNamesSet !== 'undefined' && dealerOnlyActualMaterialNamesSet.has(productGroup)) return;
      if (typeof isProjectSelectedForPptx === 'function' && !isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;
      if (selectedDealerCompProducts.size > 0 && !selectedDealerCompProducts.has(productGroup)) return;

      const unitPrice = getUnitPrice(productGroup);

      selectedMonthHeaders.forEach((m, mIdx) => {
        const rUnit = parseNum(row[m.roppCol]);
        const rVal = displayMode === 'baht' ? (rUnit * unitPrice) : rUnit;
        monthlyRoppArr[mIdx] += rVal;
      });
    });

    (matchedDealerList || []).forEach(item => {
      if (typeof isProjectSelectedForPptx === 'function' && !isProjectSelectedForPptx(item.projectId, item.projectName)) return;
      if (selectedDealerCompProducts.size > 0 && !selectedDealerCompProducts.has(item.productGroup)) return;

      const matchedMIdx = typeof getDealerItemMonthHeaderIndex === 'function'
        ? getDealerItemMonthHeaderIndex(item, selectedMonthHeaders)
        : -1;
      if (matchedMIdx === -1) return;

      const actVal = displayMode === 'baht' ? item.netAmount : item.actual;
      monthlyDealerActArr[matchedMIdx] += actVal;
    });

    const sumRopp = monthlyRoppArr.reduce((a, b) => a + b, 0);
    const sumAct = monthlyDealerActArr.reduce((a, b) => a + b, 0);
    const ratio = sumRopp > 0 ? ((sumAct / sumRopp) * 100).toFixed(1) : '0.0';
    const monthlyRateArr = selectedMonthHeaders.map((_, idx) => {
      const r = monthlyRoppArr[idx] || 0;
      const a = monthlyDealerActArr[idx] || 0;
      if (r > 0) return Number(((a / r) * 100).toFixed(1));
      return a > 0 ? 100 : 0;
    });

    const monthlyStartLabel = selectedMonthHeaders[0]?.monthYear || '';
    const monthlyEndLabel = selectedMonthHeaders[selectedMonthHeaders.length - 1]?.monthYear || '';
    const monthlyRangeText = (monthlyStartLabel && monthlyEndLabel)
      ? ` • ช่วงเวลา: ${monthlyStartLabel === monthlyEndLabel ? monthlyStartLabel : `${monthlyStartLabel} - ${monthlyEndLabel}`}`
      : '';

    chartsList.push({
      id: 'htmlChartMonthly',
      badge: 'ACTUAL PERFORMANCE',
      badgeColor: '#059669',
      title: `Ropp vs Dealer Actual & % Realized รายเดือน (${unitSuffix})`,
      subtitle: `คลิกที่ชื่อชุดข้อมูลด้านบนกราฟเพื่อเปิด/ปิดการแสดงผล และชี้บนแท่งกราฟเพื่อดูตัวเลขละเอียด${monthlyRangeText}`,
      insight: `โอกาสรวม (Ropp) ${formatNumber(sumRopp)} ${unitSuffix} | ยอดขายจริง (Actual) ${formatNumber(sumAct)} ${unitSuffix} (Realized ${ratio}%)`,
      unitSuffix: unitSuffix,
      chartType: 'combo_monthly',
      labels: selectedMonthHeaders.map(m => m.monthYear),
      datasets: [
        { type: 'bar', label: `โอกาส (Ropp - ${unitSuffix})`, data: monthlyRoppArr, backgroundColor: '#60a5fa', borderRadius: 6, yAxisID: 'y', order: 2 },
        { type: 'bar', label: `ยอดขายจริง (Actual - ${unitSuffix})`, data: monthlyDealerActArr, backgroundColor: '#059669', borderRadius: 6, yAxisID: 'y', order: 3 },
        { type: 'line', label: '% Realized', data: monthlyRateArr, borderColor: '#f59e0b', backgroundColor: '#f59e0b', borderWidth: 3, pointRadius: 4, tension: 0.25, fill: false, yAxisID: 'y1', order: 1 }
      ]
    });

    // 2 & 3. Top 10 โครงการ และ Top 10 กลุ่มสินค้า (ดึงช่วงเวลาจากตัวกรองอิสระ dealerSubCharts)
    const subStartEl = document.getElementById('dealerSubChartsStartMonthSelect');
    const subEndEl = document.getElementById('dealerSubChartsEndMonthSelect');
    const rawSubStart = subStartEl ? parseInt(subStartEl.value, 10) : NaN;
    const rawSubEnd = subEndEl ? parseInt(subEndEl.value, 10) : NaN;

    let subStartIdx = !Number.isNaN(rawSubStart) ? rawSubStart : startIdx;
    let subEndIdx = !Number.isNaN(rawSubEnd) ? rawSubEnd : endIdx;
    if (subStartIdx > subEndIdx) [subStartIdx, subEndIdx] = [subEndIdx, subStartIdx];

    const subSelectedMonthHeaders = allMonthHeadersGlobal.slice(subStartIdx, subEndIdx + 1);
    const subStartLabel = subSelectedMonthHeaders[0]?.monthYear || '';
    const subEndLabel = subSelectedMonthHeaders[subSelectedMonthHeaders.length - 1]?.monthYear || '';
    const subRangeText = (subStartLabel && subEndLabel)
      ? ` • ช่วงเวลา: ${subStartLabel === subEndLabel ? subStartLabel : `${subStartLabel} - ${subEndLabel}`}`
      : '';

    const projectRoppMap = {};
    const productRoppMap = {};

    parsedDataRowsGlobal.forEach(row => {
      const projectCode = (row[0] || '').trim();
      const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
      const projectKey = projectCode || projectName;
      const productGroup = (row[4] || 'อื่นๆ').trim();

      if (typeof dealerOnlyActualMaterialNamesSet !== 'undefined' && dealerOnlyActualMaterialNamesSet.has(productGroup)) return;
      if (typeof isProjectSelectedForPptx === 'function' && !isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;
      if (selectedDealerCompProducts.size > 0 && !selectedDealerCompProducts.has(productGroup)) return;

      const unitPrice = getUnitPrice(productGroup);
      let rowRoppSum = 0;

      subSelectedMonthHeaders.forEach(m => {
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

    (matchedDealerList || []).forEach(item => {
      if (typeof isProjectSelectedForPptx === 'function' && !isProjectSelectedForPptx(item.projectId, item.projectName)) return;
      if (selectedDealerCompProducts.size > 0 && !selectedDealerCompProducts.has(item.productGroup)) return;

      const matchedMIdx = typeof getDealerItemMonthHeaderIndex === 'function'
        ? getDealerItemMonthHeaderIndex(item, subSelectedMonthHeaders)
        : -1;
      if (matchedMIdx === -1) return;

      const actVal = displayMode === 'baht' ? item.netAmount : item.actual;
      projectDealerActMap[item.projectId] = (projectDealerActMap[item.projectId] || 0) + actVal;
      if (item.projectName && item.projectName !== '-') {
        projectDealerNameMap[item.projectId] = item.projectName;
      }
      productDealerActMap[item.productGroup] = (productDealerActMap[item.productGroup] || 0) + actVal;
    });

    // 2. Top 10 โครงการ
    const allKeys = new Set([...Object.keys(projectRoppMap), ...Object.keys(projectDealerActMap)]);
    const topProjList = Array.from(allKeys).map(key => {
      const fallbackName = projectDealerNameMap[key] || key;
      const roppData = projectRoppMap[key] || { name: fallbackName, code: key, ropp: 0 };
      const dealerAct = projectDealerActMap[key] || 0;
      return { name: roppData.name || fallbackName, ropp: roppData.ropp, dealerAct, total: roppData.ropp + dealerAct };
    }).sort((a, b) => b.total - a.total).slice(0, 10);

    if (topProjList.length > 0) {
      chartsList.push({
        id: 'htmlChartTopProjects',
        badge: 'ACTUAL PERFORMANCE',
        badgeColor: '#059669',
        title: `Ropp vs Dealer Actual ใน Top 10 โครงการ (${unitSuffix})`,
        subtitle: `เปรียบเทียบโอกาสขายกับยอดขายจริงผ่านผู้แทนจำหน่ายใน 10 โครงการหลัก${subRangeText}`,
        insight: `โครงการอันดับ 1: "${topProjList[0].name}" — ยอดขายจริง ${formatNumber(topProjList[0].dealerAct)} ${unitSuffix} จากโอกาส ${formatNumber(topProjList[0].ropp)} ${unitSuffix}`,
        unitSuffix: unitSuffix,
        chartType: 'bar_vertical',
        fullLabels: topProjList.map(p => p.name),
        labels: topProjList.map(p => p.name.length > 20 ? p.name.slice(0, 20) + '...' : p.name),
        datasets: [
          { label: `โอกาส (Ropp - ${unitSuffix})`, data: topProjList.map(p => p.ropp), backgroundColor: '#60a5fa', borderRadius: 6 },
          { label: `ยอดขายจริง (Actual - ${unitSuffix})`, data: topProjList.map(p => p.dealerAct), backgroundColor: '#059669', borderRadius: 6 }
        ]
      });
    }

    // 3. Top 10 กลุ่มสินค้า
    const allProds = new Set([...Object.keys(productRoppMap), ...Object.keys(productDealerActMap)]);
    const topProdList = Array.from(allProds).map(prod => {
      const isOnlyActual = typeof dealerOnlyActualMaterialNamesSet !== 'undefined' && dealerOnlyActualMaterialNamesSet.has(prod);
      const ropp = isOnlyActual ? 0 : (productRoppMap[prod] || 0);
      const dealerAct = productDealerActMap[prod] || 0;
      return { name: prod, ropp, dealerAct, total: ropp + dealerAct };
    }).sort((a, b) => b.total - a.total).slice(0, 10);

    if (topProdList.length > 0) {
      chartsList.push({
        id: 'htmlChartTopProducts',
        badge: 'ACTUAL PERFORMANCE',
        badgeColor: '#059669',
        title: `Ropp vs Dealer Actual รายกลุ่มสินค้า (${unitSuffix})`,
        subtitle: `เปรียบเทียบโอกาสและยอดขายจริงแยกตามกลุ่มสินค้าสูงสุด 10 อันดับ${subRangeText}`,
        insight: `กลุ่มสินค้าหลักอันดับ 1: "${topProdList[0].name}" — ยอดขายจริง ${formatNumber(topProdList[0].dealerAct)} ${unitSuffix}`,
        unitSuffix: unitSuffix,
        chartType: 'bar_horizontal',
        fullLabels: topProdList.map(p => p.name),
        labels: topProdList.map(p => p.name.length > 28 ? p.name.slice(0, 28) + '...' : p.name),
        datasets: [
          { label: `โอกาส (Ropp - ${unitSuffix})`, data: topProdList.map(p => p.ropp), backgroundColor: '#60a5fa', borderRadius: 6 },
          { label: `ยอดขายจริง (Actual - ${unitSuffix})`, data: topProdList.map(p => p.dealerAct), backgroundColor: '#059669', borderRadius: 6 }
        ]
      });
    }
  }

  // 4 & 5. กราฟคาดการณ์ยอดขายล่วงหน้า (Sales Forecast)
  if (Array.isArray(availableForecastMonths) && availableForecastMonths.length > 0) {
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
      if (typeof isProjectSelectedForPptx === 'function' && !isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;

      const productGroup = (row[4] || 'อื่นๆ').trim();
      if (typeof isProductSelectedForForecastPptx === 'function' && !isProductSelectedForForecastPptx(productGroup)) return;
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

    if (topProds.length > 0) {
      const grandForecastSum = topProds.reduce((acc, p) => acc + p.total, 0);
      chartsList.push({
        id: 'htmlChartForecastProduct',
        badge: 'SALES FORECAST',
        badgeColor: '#4338ca',
        title: `คาดการณ์ยอดขายล่วงหน้า รายกลุ่มสินค้า (${forecastUnitSuffix})`,
        subtitle: `แผนโอกาสขายล่วงหน้าแยกตามกลุ่มสินค้า${actualFilterNote}`,
        insight: `คาดการณ์รวม Top ${topProds.length} กลุ่มสินค้า: ${formatNumber(grandForecastSum)} ${forecastUnitSuffix} (สูงสุด: ${topProds[0].name})`,
        unitSuffix: forecastUnitSuffix,
        chartType: 'bar_stacked',
        labels: selectedMonths.map(m => m.monthYear),
        datasets: topProds.map(p => ({
          label: p.name,
          data: p.vals,
          backgroundColor: getProductColor(p.name),
          borderRadius: 4
        }))
      });
    }

    const projSelectedMonths = typeof getForecastProjectSelectedMonths === 'function'
      ? getForecastProjectSelectedMonths()
      : availableForecastMonths.slice(0, 1);

    if (projSelectedMonths.length > 0) {
      const isMultiMonthProj = projSelectedMonths.length > 1;
      const projectTotals = {};
      const projectMonthProducts = {};
      const allGroups = new Set();

      parsedDataRowsGlobal.forEach(row => {
        const projectCode = (row[0] || '').trim();
        const projectName = (row[1] || row[2] || projectCode || 'ไม่ระบุชื่อโครงการ').trim();
        const projectKey = projectCode || projectName;
        if (typeof isProjectSelectedForPptx === 'function' && !isProjectSelectedForPptx(projectCode, projectName, projectKey)) return;

        const productGroup = (row[4] || 'อื่นๆ').trim();
        if (typeof isProductSelectedForForecastPptx === 'function' && !isProductSelectedForForecastPptx(productGroup)) return;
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

      if (topProjects.length > 0) {
        const periodLabel = isMultiMonthProj
          ? `${projSelectedMonths[0].monthYear} – ${projSelectedMonths[projSelectedMonths.length - 1].monthYear}`
          : projSelectedMonths[0].monthYear;

        const datasets = [];
        projSelectedMonths.forEach((m, mIdx) => {
          Array.from(allGroups).forEach(prod => {
            const vals = topProjects.map(proj => (projectMonthProducts[proj] && projectMonthProducts[proj][mIdx] && projectMonthProducts[proj][mIdx][prod]) || 0);
            if (vals.some(v => v > 0)) {
              datasets.push({
                label: prod,
                monthLabel: m.monthYear,
                stack: m.monthYear,
                data: vals,
                backgroundColor: getProductColor(prod),
                borderRadius: 3
              });
            }
          });
        });

        chartsList.push({
          id: 'htmlChartForecastProject',
          badge: 'SALES FORECAST',
          badgeColor: '#4338ca',
          title: isMultiMonthProj
            ? `คาดการณ์ยอดขายล่วงหน้า รายโครงการ — เทียบ ${periodLabel} (${forecastUnitSuffix})`
            : `คาดการณ์ยอดขายล่วงหน้า รายโครงการ — ${periodLabel} (${forecastUnitSuffix})`,
          subtitle: isMultiMonthProj
            ? `เปรียบเทียบรายเดือน (${projSelectedMonths.length} เดือน) แบ่งสีตามกลุ่มสินค้าในแต่ละโครงการ${actualFilterNote}`
            : `สัดส่วนกลุ่มสินค้าที่คาดการณ์ในแต่ละโครงการ${actualFilterNote}`,
          insight: isMultiMonthProj
            ? `ช่วง ${periodLabel}: โครงการเป้าหมายรวมอันดับ 1 คือ "${sortedProjects[0][0]}" (${formatNumber(sortedProjects[0][1])} ${forecastUnitSuffix})`
            : `เดือน ${periodLabel}: โครงการเป้าหมายอันดับ 1 คือ "${sortedProjects[0][0]}" (${formatNumber(sortedProjects[0][1])} ${forecastUnitSuffix})`,
          unitSuffix: forecastUnitSuffix,
          chartType: isMultiMonthProj ? 'bar_grouped_stacked' : 'bar_stacked',
          fullLabels: topProjects,
          labels: topProjects.map(p => p.length > 20 ? p.slice(0, 20) + '...' : p),
          datasets: datasets
        });
      }
    }
  }

  return chartsList;
}

/**
 * ฟังก์ชันหลักสำหรับสร้างและดาวน์โหลดไฟล์ Interactive HTML Slides (.html)
 */
async function executeInteractiveHtmlSlideExport(mode = 'combined') {
  if (typeof pptxAvailableProjectsList !== 'undefined' && pptxAvailableProjectsList.length > 0 && selectedPptxProjectKeys.size === 0) {
    alert('กรุณาเลือกโครงการอย่างน้อย 1 โครงการก่อนสั่งสร้างสไลด์ HTML');
    return;
  }

  const statusBox = document.getElementById('pptxExportProgressBox');
  const statusText = document.getElementById('pptxExportProgressText');
  const actionBtns = document.querySelectorAll('.pptx-export-action-btn');
  const useAiSummary = Boolean(document.getElementById('pptxAiSummarizeSiteReportCheckbox')?.checked);
  const includeOnePage = Boolean(document.getElementById('pptxIncludeSiteOnePageSummaryCheckbox')?.checked);

  if (statusBox) statusBox.classList.remove('hidden');
  if (statusText) statusText.textContent = 'กำลังเตรียมข้อมูลสำหรับสร้าง Interactive HTML Slides...';
  actionBtns.forEach(btn => { btn.disabled = true; });

  try {
    const rawVisits = typeof getFilteredSiteVisitsForPptx === 'function'
      ? await getFilteredSiteVisitsForPptx()
      : [];
    let visits = [...rawVisits];

    const chartsPayload = collectInteractiveChartsPayload();
    if (statusText) statusText.textContent = 'กำลังจับภาพแผนที่และเตรียมข้อมูลสำหรับสไลด์ Offline...';
    const allDbVisitsForMap = (typeof dbGetAll === 'function')
      ? await dbGetAll('site_visits').catch(() => rawVisits)
      : rawVisits;
    const mapData = typeof renderInteractiveMapSnapshotForHtmlExport === 'function'
      ? await renderInteractiveMapSnapshotForHtmlExport(allDbVisitsForMap && allDbVisitsForMap.length > 0 ? allDbVisitsForMap : rawVisits)
      : (typeof buildProjectMapDataForExport === 'function' ? buildProjectMapDataForExport(allDbVisitsForMap || rawVisits) : null);
    const matrixData = typeof computeForecastMatrixForPptx === 'function' ? computeForecastMatrixForPptx() : null;
    const kpiStats = typeof computeKpiStatsForSelectedProjects === 'function' ? computeKpiStatsForSelectedProjects() : null;

    const hasSalesData = Boolean(
      (kpiStats && (kpiStats.totalRopp > 0 || kpiStats.totalAct > 0 || kpiStats.filteredProjects.length > 0)) ||
      chartsPayload.length > 0 ||
      mapData ||
      matrixData
    );

    if (mode === 'site_only' && visits.length === 0) {
      alert('ไม่พบข้อมูล Site Report สำหรับโครงการที่เลือก');
      return;
    }
    if (mode === 'charts_only' && !hasSalesData) {
      alert('ไม่พบข้อมูล KPI, กราฟวิเคราะห์ หรือตารางคาดการณ์ กรุณาอัปโหลดไฟล์ยอดขาย CSV ก่อน');
      return;
    }
    if (visits.length === 0 && !hasSalesData) {
      alert('ยังไม่มีข้อมูลสำหรับสร้างสไลด์ HTML กรุณาอัปโหลดไฟล์ยอดขายหรือเพิ่มรายงานหน้างานก่อน');
      return;
    }

    const needsSiteSlides = (mode === 'site_only' || mode === 'combined') && visits.length > 0;
    const needsAnalyticsSlides = (mode === 'charts_only' || mode === 'combined') && hasSalesData;

    let onePageSummaryData = null;
    if (needsSiteSlides && includeOnePage && typeof prepareSiteVisitOnePageSummaryData === 'function') {
      onePageSummaryData = await prepareSiteVisitOnePageSummaryData(rawVisits, statusText, useAiSummary);
    }

    if (useAiSummary && needsSiteSlides && typeof prepareSummarizedSiteVisitsForPptx === 'function') {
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

    if (statusText) statusText.textContent = 'กำลังประกอบไฟล์ Interactive HTML Presentation...';

    const meta = typeof getCurrentFilterMetadataText === 'function'
      ? getCurrentFilterMetadataText()
      : { projLabel: 'โครงการทั้งหมด', unitLabel: 'บาท', dateLabel: new Date().toLocaleDateString('th-TH') };

    const unitText = getUnitSuffix();
    const matrixUnitText = typeof getMatrixUnitSuffix === 'function' ? getMatrixUnitSuffix() : unitText;

    const enrichedVisits = needsSiteSlides ? visits.map(item => {
      const miniKpi = typeof getProjectSalesMiniKpi === 'function'
        ? getProjectSalesMiniKpi(item.projectId, item.projectName)
        : null;
      const rawImgs = (Array.isArray(item.images) && item.images.length > 0)
        ? [...item.images]
        : (item.imageData ? [{ base64Data: item.imageData, mimeType: item.mimeType || 'image/jpeg', isCover: false }] : []);

      rawImgs.sort((a, b) => (b?.isCover ? 1 : 0) - (a?.isCover ? 1 : 0));

      const cleanImages = rawImgs.slice(0, 6).map(img => ({
        dataUrl: `data:${img.mimeType || 'image/jpeg'};base64,${String(img.base64Data || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')}`,
        isCover: Boolean(img.isCover)
      }));

      const formattedDates = typeof collectAllUniqueVisitDates === 'function'
        ? (collectAllUniqueVisitDates([item]) || item.visitDate || '-')
        : (item.visitDate || '-');

      return {
        projectId: item.projectId || '-',
        projectName: item.projectName || 'ไม่ระบุชื่อโครงการ',
        contractor: item.contractor || '-',
        visitDate: formattedDates,
        riskLevel: item.riskLevel || 'Low',
        siteProgress: item.siteProgress || '-',
        materialForecast: item.materialForecast || '-',
        issuesAndRisks: item.issuesAndRisks || '-',
        nextWeekActions: item.nextWeekActions || '-',
        miniKpi: (miniKpi && miniKpi.hasData) ? miniKpi : null,
        images: cleanImages
      };
    }) : [];

    const enrichedOnePage = onePageSummaryData ? {
      totalProjects: onePageSummaryData.totalProjects,
      soldScgProductCount: onePageSummaryData.soldScgProductCount,
      totalVisits: onePageSummaryData.totalVisits,
      executiveSummary: onePageSummaryData.executiveSummary || '',
      aiSummarized: Boolean(onePageSummaryData.aiSummarized),
      projectSummaries: onePageSummaryData.projectSummaries || [],
      galleryPhotos: (onePageSummaryData.galleryPhotos || []).map(p => ({
        projectName: p.projectName || 'หน้างาน',
        visitDate: p.visitDate || '',
        isCover: Boolean(p.isCover),
        dataUrl: `data:${p.mimeType || 'image/jpeg'};base64,${String(p.base64Data || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')}`
      }))
    } : null;

    const deckPayload = {
      title: mode === 'site_only'
        ? 'รายงานความคืบหน้าหน้างาน (Interactive Site Report)'
        : mode === 'charts_only'
          ? 'รายงานวิเคราะห์ยอดขาย กราฟ และตารางคาดการณ์ (Interactive Analytics)'
          : 'Executive Sales & Site Visit Interactive Presentation',
      subtitle: mode === 'site_only'
        ? 'สรุปผลการเข้าเยี่ยมหน้างาน แผนเรียกสินค้า ความเสี่ยง และแกลเลอรีภาพถ่ายแบบโต้ตอบได้'
        : 'สรุปตัวชี้วัด KPI, แผนที่โครงการ, เปรียบเทียบ Ropp vs Actual, กราฟวิเคราะห์ และรายงานหน้างาน',
      meta,
      unitText,
      matrixUnitText,
      needsAnalyticsSlides,
      needsSiteSlides,
      kpiStats: needsAnalyticsSlides ? kpiStats : null,
      mapData: needsAnalyticsSlides ? mapData : null,
      charts: needsAnalyticsSlides ? chartsPayload : [],
      matrixData: needsAnalyticsSlides ? matrixData : null,
      onePageSummary: enrichedOnePage,
      visits: enrichedVisits
    };

    const htmlDocumentString = buildStandaloneInteractiveHtmlDocument(deckPayload);

    const dateStamp = new Date().toISOString().slice(0, 10);
    let projSlug = '_All_Projects';
    if (typeof pptxAvailableProjectsList !== 'undefined' && pptxAvailableProjectsList.length > 0 && selectedPptxProjectKeys.size < pptxAvailableProjectsList.length) {
      if (selectedPptxProjectKeys.size === 1) {
        const onlyProj = pptxAvailableProjectsList.find(p => selectedPptxProjectKeys.has(p.key));
        const rawName = onlyProj ? (onlyProj.id || onlyProj.name) : 'Selected';
        projSlug = `_${String(rawName).replace(/[^a-zA-Z0-9ก-๙_-]/g, '_').slice(0, 25)}`;
      } else {
        projSlug = `_${selectedPptxProjectKeys.size}_Projects`;
      }
    }

    const blob = new Blob([htmlDocumentString], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Interactive_Slides${projSlug}_${dateStamp}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    if (typeof closePptxExportModal === 'function') {
      closePptxExportModal();
    }
  } catch (err) {
    console.error('Interactive HTML Slide Export Error:', err);
    alert('เกิดข้อผิดพลาดในการสร้างไฟล์สไลด์ HTML: ' + err.message);
  } finally {
    if (statusBox) statusBox.classList.add('hidden');
    actionBtns.forEach(btn => { btn.disabled = false; });
  }
}

/**
 * สร้างโค้ด HTML5 + CSS + Vanilla JS ฉบับสมบูรณ์สำหรับไฟล์สไลด์ Interactive
 */
function buildStandaloneInteractiveHtmlDocument(payload) {
  const safeJsonPayload = JSON.stringify(payload).replace(/<\/script>/gi, '<\\/script>');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(payload.title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Prompt:wght@300;400;500;600;700&display=swap" rel="stylesheet">
  <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
  <style>
    :root {
      --navy-dark: #0b1120;
      --navy: #0f172a;
      --slate-800: #1e293b;
      --slate-600: #475569;
      --slate-500: #64748b;
      --slate-400: #94a3b8;
      --border: #e2e8f0;
      --bg: #f1f5f9;
      --white: #ffffff;
      --indigo: #4338ca;
      --indigo-soft: #eef2ff;
      --emerald: #059669;
      --emerald-soft: #ecfdf5;
      --sky: #0284c7;
      --sky-soft: #f0f9ff;
      --amber: #d97706;
      --amber-soft: #fffbeb;
      --rose: #e11d48;
      --rose-soft: #fff1f2;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Prompt', -apple-system, BlinkMacSystemFont, sans-serif;
      background: #0f172a;
      color: var(--navy);
      height: 100vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      -webkit-font-smoothing: antialiased;
    }

    /* Top Control Bar */
    .deck-toolbar {
      height: 54px;
      background: #0b1120;
      border-bottom: 1px solid rgba(255,255,255,0.1);
      color: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      gap: 12px;
      shrink: 0;
      z-index: 30;
    }
    .toolbar-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand-dot {
      width: 10px; height: 10px; border-radius: 50%;
      background: #38bdf8; box-shadow: 0 0 10px #38bdf8; shrink: 0;
    }
    .deck-doc-title {
      font-size: 13px; font-weight: 600; color: #e2e8f0;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .toolbar-controls { display: flex; align-items: center; gap: 8px; shrink: 0; }
    .tb-btn {
      background: rgba(255,255,255,0.08);
      border: 1px solid rgba(255,255,255,0.14);
      color: #f8fafc;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      padding: 6px 12px;
      border-radius: 10px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s ease;
    }
    .tb-btn:hover:not(:disabled) { background: rgba(255,255,255,0.18); }
    .tb-btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .tb-btn.primary { background: #4f46e5; border-color: #6366f1; }
    .tb-btn.primary:hover:not(:disabled) { background: #4338ca; }
    .slide-counter-pill {
      background: rgba(56, 189, 248, 0.15);
      border: 1px solid rgba(56, 189, 248, 0.35);
      color: #7dd3fc;
      font-size: 12px;
      font-weight: 700;
      padding: 5px 12px;
      border-radius: 999px;
      font-variant-numeric: tabular-nums;
    }

    /* Progress Bar */
    .progress-track { height: 3px; background: rgba(255,255,255,0.08); width: 100%; }
    .progress-fill { height: 100%; background: linear-gradient(90deg, #38bdf8, #818cf8); transition: width 0.25s ease; width: 0%; }

    /* Main Slide Stage */
    .stage-wrapper {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
      overflow: hidden;
      position: relative;
    }
    .slide-card {
      width: 100%;
      max-width: 1340px;
      height: 100%;
      max-height: 760px;
      background: #f8fafc;
      border-radius: 18px;
      box-shadow: 0 25px 60px rgba(0,0,0,0.45);
      display: none;
      flex-direction: column;
      overflow: hidden;
      animation: slideFadeIn 0.22s ease-out;
    }
    .slide-card.active { display: flex; }

    @keyframes slideFadeIn {
      from { opacity: 0; transform: translateY(6px) scale(0.995); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    /* Cover Slide */
    .cover-slide {
      background: linear-gradient(135deg, #0b1120 0%, #0f172a 68%, #1e1b4b 100%);
      color: white;
      display: none;
      grid-template-columns: 1fr 340px;
    }
    .cover-slide.active { display: grid; }
    .cover-main {
      padding: 56px 52px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      border-right: 1px solid rgba(99, 102, 241, 0.35);
      position: relative;
    }
    .cover-eyebrow {
      color: #38bdf8;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      margin-bottom: 14px;
    }
    .cover-title {
      font-size: clamp(24px, 3.2vw, 40px);
      font-weight: 700;
      line-height: 1.2;
      margin-bottom: 18px;
      border-left: 5px solid #38bdf8;
      padding-left: 20px;
    }
    .cover-subtitle {
      font-size: clamp(14px, 1.4vw, 17px);
      color: #cbd5e1;
      line-height: 1.6;
      max-width: 720px;
      padding-left: 25px;
    }
    .cover-side {
      background: rgba(15, 23, 42, 0.75);
      padding: 48px 32px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 22px;
    }
    .meta-item-label { font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.05em; }
    .meta-item-value { font-size: 14px; font-weight: 600; color: #f8fafc; margin-top: 4px; line-height: 1.45; }

    /* Standard Slide Header & Body */
    .slide-header {
      background: var(--white);
      border-bottom: 1px solid var(--border);
      padding: 14px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      shrink: 0;
    }
    .header-left { display: flex; align-items: center; gap: 14px; min-width: 0; }
    .slide-badge {
      padding: 5px 12px;
      border-radius: 8px;
      color: white;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      shrink: 0;
    }
    .slide-title-group { min-width: 0; }
    .slide-title { font-size: 17px; font-weight: 700; color: var(--navy); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .slide-subtitle { font-size: 12px; color: var(--slate-500); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .slide-body {
      flex: 1;
      padding: 16px 24px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .slide-footer {
      background: var(--white);
      border-top: 1px solid var(--border);
      padding: 7px 24px;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: var(--slate-400);
      shrink: 0;
    }

    /* KPI Grid */
    .kpi-grid-5 { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
    .kpi-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .kpi-box {
      background: var(--white);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 14px;
      position: relative;
      overflow: hidden;
    }
    .kpi-box::before {
      content: ''; position: absolute; top: 0; left: 0; right: 0; height: 4px;
      background: var(--accent, var(--indigo));
    }
    .kpi-label { font-size: 11px; font-weight: 600; color: var(--slate-500); }
    .kpi-value { font-size: 20px; font-weight: 700; color: var(--navy); margin: 4px 0; font-variant-numeric: tabular-nums; }
    .kpi-sub { font-size: 10.5px; color: var(--slate-400); }

    /* Insight Banner */
    .insight-bar {
      background: var(--white);
      border: 1px solid var(--border);
      border-left: 4px solid var(--accent, var(--indigo));
      border-radius: 10px;
      padding: 9px 14px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--slate-800);
    }

    /* Interactive Table Controls & Table */
    .panel-box {
      background: var(--white);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 0;
    }
    .table-tools {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    .search-input {
      padding: 6px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 9px;
      font-family: inherit;
      font-size: 12px;
      width: 260px;
      max-width: 100%;
    }
    .search-input:focus { outline: none; border-color: var(--indigo); box-shadow: 0 0 0 3px rgba(67,56,202,0.12); }

    .table-scroll {
      flex: 1;
      overflow: auto;
      border: 1px solid var(--border);
      border-radius: 10px;
    }
    table.exec-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      text-align: left;
    }
    table.exec-table th {
      background: #0f172a;
      color: #ffffff;
      font-weight: 600;
      padding: 9px 12px;
      position: sticky;
      top: 0;
      z-index: 5;
      white-space: nowrap;
      user-select: none;
    }
    table.exec-table th.sortable { cursor: pointer; }
    table.exec-table th.sortable:hover { background: #1e293b; }
    table.exec-table td {
      padding: 8px 12px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: top;
    }
    table.exec-table tr:nth-child(even) td { background: #f8fafc; }
    table.exec-table tr:hover td { background: #eef2ff; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .center { text-align: center; }

    /* Chart Container */
    .chart-canvas-wrap {
      flex: 1;
      min-height: 320px;
      position: relative;
      background: var(--white);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px;
    }

    /* Site Visit Layout */
    .site-grid {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 14px;
      flex: 1;
      min-height: 0;
    }
    .site-grid.no-photos { grid-template-columns: 1fr; }
    .site-sections { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; }
    .sec-card {
      background: var(--white);
      border: 1px solid var(--border);
      border-left: 4px solid var(--accent, var(--slate-800));
      border-radius: 11px;
      padding: 10px 14px;
    }
    .sec-title { font-size: 12px; font-weight: 700; color: var(--accent, var(--slate-800)); margin-bottom: 4px; }
    .sec-text { font-size: 12.5px; color: var(--slate-800); line-height: 1.55; white-space: pre-line; }

    .photo-panel {
      background: var(--white);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      overflow-y: auto;
    }
    .photo-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      flex: 1;
    }
    .photo-grid.single { grid-template-columns: 1fr; }
    .photo-thumb {
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid var(--border);
      background: #f1f5f9;
      position: relative;
      cursor: zoom-in;
      min-height: 130px;
    }
    .photo-thumb img {
      width: 100%; height: 100%; object-fit: cover; display: block;
      transition: transform 0.2s ease;
    }
    .photo-thumb:hover img { transform: scale(1.04); }
    .cover-star {
      position: absolute; top: 6px; left: 6px;
      background: #f59e0b; color: white; font-size: 10px; font-weight: 700;
      padding: 2px 7px; border-radius: 999px;
    }

    .risk-pill {
      padding: 5px 12px; border-radius: 999px; font-size: 11.5px; font-weight: 700; shrink: 0;
    }
    .risk-Low { background: var(--emerald-soft); color: var(--emerald); border: 1px solid #a7f3d0; }
    .risk-Medium { background: var(--amber-soft); color: var(--amber); border: 1px solid #fde68a; }
    .risk-High { background: var(--rose-soft); color: var(--rose); border: 1px solid #fecdd3; }

    /* One-Page Split */
    .onepage-grid {
      display: grid;
      grid-template-columns: 1.55fr 0.85fr;
      gap: 14px;
      flex: 1;
      min-height: 0;
    }

    /* Slide Overview Grid Modal & Lightbox Modal */
    .overlay-modal {
      position: fixed; inset: 0;
      background: rgba(11, 17, 32, 0.85);
      backdrop-filter: blur(6px);
      z-index: 60;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .overlay-modal.open { display: flex; }
    .grid-modal-box {
      background: #1e293b;
      border: 1px solid rgba(255,255,255,0.15);
      border-radius: 18px;
      width: 100%;
      max-width: 1100px;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: white;
    }
    .grid-modal-header {
      padding: 14px 20px;
      border-bottom: 1px solid rgba(255,255,255,0.1);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .slides-thumb-grid {
      padding: 18px;
      overflow-y: auto;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
      gap: 12px;
    }
    .thumb-card {
      background: #0f172a;
      border: 2px solid rgba(255,255,255,0.12);
      border-radius: 12px;
      padding: 12px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .thumb-card:hover { border-color: #38bdf8; transform: translateY(-2px); }
    .thumb-card.current { border-color: #6366f1; background: #1e1b4b; }
    .thumb-num { font-size: 11px; font-weight: 700; color: #38bdf8; margin-bottom: 4px; }
    .thumb-title { font-size: 12.5px; font-weight: 600; color: #f8fafc; line-height: 1.4; }

    .lightbox-img {
      max-width: 92vw; max-height: 82vh; border-radius: 14px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.6);
    }

    @media (max-width: 900px) {
      .cover-slide.active { grid-template-columns: 1fr; overflow-y: auto; }
      .cover-main { padding: 28px 24px; border-right: none; border-bottom: 1px solid rgba(99,102,241,0.3); }
      .cover-side { padding: 24px; }
      .kpi-grid-5 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .site-grid, .onepage-grid { grid-template-columns: 1fr; }
      .stage-wrapper { padding: 8px; }
    }

    @media print {
      body { background: white; height: auto; overflow: visible; }
      .deck-toolbar, .progress-track, .table-tools, .overlay-modal { display: none !important; }
      .stage-wrapper { display: block; padding: 0; }
      .slide-card {
        display: flex !important;
        height: 100vh;
        max-height: none;
        border-radius: 0;
        box-shadow: none;
        page-break-after: always;
      }
    }

    /* Interactive Map Slide Styles */
    .map-slide-wrap {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .map-slide-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      color: var(--slate-600);
    }
    .map-legend-group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .map-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 500;
    }
    .map-legend-dot {
      width: 10px;
      height: 10px;
      border-radius: 999px;
      display: inline-block;
    }
    .map-layer-btn {
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      color: #0f172a;
      padding: 4px 10px;
      border-radius: 8px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .map-layer-btn:hover {
      background: #e2e8f0;
    }
    .map-offline-grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(0, 1.85fr) minmax(260px, 0.95fr);
      gap: 12px;
    }
    @media (max-width: 900px) {
      .map-offline-grid {
        grid-template-columns: 1fr;
      }
    }
    .map-snapshot-viewport {
      position: relative;
      width: 100%;
      height: 100%;
      min-height: 320px;
      background: #e2e8f0;
      border-radius: 12px;
      border: 1px solid #cbd5e1;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .map-snapshot-canvas-box {
      position: relative;
      width: 100%;
      aspect-ratio: 1200 / 640;
      max-height: 100%;
      max-width: 100%;
      overflow: hidden;
    }
    .map-snapshot-img {
      width: 100%;
      height: 100%;
      object-fit: fill;
      display: block;
      user-select: none;
      -webkit-user-drag: none;
    }
    .map-pin-btn {
      position: absolute;
      transform: translate(-50%, -50%);
      border-radius: 999px;
      border: 2.5px solid #ffffff;
      box-shadow: 0 3px 10px rgba(15, 23, 42, 0.35);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: transform 0.16s ease, box-shadow 0.16s ease;
      z-index: 5;
      padding: 0;
    }
    .map-pin-btn:hover {
      transform: translate(-50%, -50%) scale(1.22);
      z-index: 15;
    }
    .map-pin-btn.active {
      transform: translate(-50%, -50%) scale(1.32);
      box-shadow: 0 0 0 5px rgba(79, 70, 229, 0.38), 0 6px 16px rgba(15, 23, 42, 0.45);
      z-index: 20;
    }
    .map-pin-btn-dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.92);
      pointer-events: none;
    }
    .map-pin-label {
      position: absolute;
      bottom: calc(100% + 6px);
      left: 50%;
      transform: translateX(-50%);
      background: rgba(15, 23, 42, 0.9);
      color: #ffffff;
      font-size: 10px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 6px;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.15s ease;
    }
    .map-pin-btn:hover .map-pin-label,
    .map-pin-btn.active .map-pin-label {
      opacity: 1;
    }
    .map-inspector-panel {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-height: 0;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 12px;
      overflow-y: auto;
    }
    .map-proj-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-top: 4px;
      border-top: 1px solid #e2e8f0;
      padding-top: 8px;
    }
    .map-proj-item-btn {
      width: 100%;
      text-align: left;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 6px 8px;
      font-family: inherit;
      font-size: 11px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      color: #1e293b;
    }
    .map-proj-item-btn:hover {
      background: #f1f5f9;
    }
    .map-proj-item-btn.active {
      background: #eef2ff;
      border-color: #6366f1;
      color: #312e81;
      font-weight: 700;
    }

    /* Inline Edit Mode Styles */
    .tb-btn.edit-active {
      background: #f59e0b;
      border-color: #d97706;
      color: #ffffff;
    }
    .tb-btn.save-btn {
      background: #059669;
      border-color: #047857;
      color: #ffffff;
    }
    .tb-btn.save-btn:hover {
      background: #047857;
    }
    .tb-btn.pptx-btn {
      background: #ea580c;
      border-color: #c2410c;
      color: #ffffff;
    }
    .tb-btn.pptx-btn:hover {
      background: #c2410c;
    }
    .tb-btn.pptx-btn:disabled {
      opacity: 0.65;
      cursor: wait;
    }
    .edit-mode-banner {
      display: none;
      background: #fef3c7;
      color: #92400e;
      border-bottom: 1px solid #fcd34d;
      padding: 6px 16px;
      font-size: 12px;
      font-weight: 600;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    body.edit-mode-active .edit-mode-banner {
      display: flex;
    }
    body.edit-mode-active [data-edit-id],
    body.edit-mode-active [data-onepage-field],
    body.edit-mode-active [data-onepage-exec-summary] {
      outline: 1.5px dashed #f59e0b;
      outline-offset: 2px;
      border-radius: 6px;
      cursor: text;
      transition: background-color 0.15s ease, outline-color 0.15s ease;
    }
    body.edit-mode-active [data-edit-id]:hover,
    body.edit-mode-active [data-onepage-field]:hover,
    body.edit-mode-active [data-onepage-exec-summary]:hover {
      background-color: rgba(254, 243, 199, 0.45);
    }
    body.edit-mode-active [data-edit-id]:focus,
    body.edit-mode-active [data-onepage-field]:focus,
    body.edit-mode-active [data-onepage-exec-summary]:focus {
      outline: 2px solid #4f46e5;
      background-color: rgba(255, 255, 255, 0.96);
      color: #0f172a;
    }
    body.edit-mode-active .cover-slide [data-edit-id]:focus {
      background-color: rgba(15, 23, 42, 0.85);
      color: #ffffff;
    }
    @media print {
      .edit-mode-banner { display: none !important; }
    }
  </style>
</head>
<body>

  <!-- Top Interactive Control Bar -->
  <div class="deck-toolbar">
    <div class="toolbar-left">
      <span class="brand-dot"></span>
      <span class="deck-doc-title" id="toolbarTitle">Interactive Presentation</span>
    </div>
    <div class="toolbar-controls">
      <button type="button" class="tb-btn" id="btnPrevSlide" onclick="prevSlide()">◀ ก่อนหน้า</button>
      <span class="slide-counter-pill" id="slideCounterPill">1 / 1</span>
      <button type="button" class="tb-btn primary" id="btnNextSlide" onclick="nextSlide()">ถัดไป ▶</button>
      <button type="button" class="tb-btn" id="btnToggleEditMode" onclick="toggleEditMode()" title="เปิด/ปิดโหมดแก้ไขข้อความบนสไลด์">✏️ แก้ไข</button>
      <button type="button" class="tb-btn save-btn" id="btnSaveEditedHtml" onclick="saveEditedHtmlDeck()" style="display:none;" title="บันทึกการแก้ไขเป็นไฟล์ HTML ใหม่">💾 บันทึก HTML ใหม่</button>
      <button type="button" class="tb-btn pptx-btn" id="btnExportPptxFromHtml" onclick="exportDeckToPptx()" title="บันทึกสไลด์นี้ (รวมข้อความที่แก้ไขแล้ว) เป็นไฟล์ PowerPoint (.pptx)">📊 บันทึก PowerPoint</button>
      <button type="button" class="tb-btn" onclick="openSlideGridModal()" title="ดูสารบัญสไลด์ทั้งหมด">📑 สารบัญ</button>
      <button type="button" class="tb-btn" onclick="toggleDeckFullscreen()" title="ขยายเต็มจอ">⛶ เต็มจอ</button>
      <button type="button" class="tb-btn" onclick="window.print()" title="พิมพ์หรือบันทึกเป็น PDF">🖨️ พิมพ์</button>
    </div>
  </div>
  <div class="progress-track"><div class="progress-fill" id="progressFill"></div></div>
  <div class="edit-mode-banner" id="editModeBanner">
    <span>✏️ โหมดแก้ไขข้อความเปิดอยู่ — คลิกแก้ข้อความบนสไลด์ (หัวข้อ, สรุป AI, ตาราง One-Page, รายงานหน้างาน) ได้ทันที</span>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
      <button type="button" class="tb-btn save-btn" onclick="saveEditedHtmlDeck()" style="padding:4px 10px;font-size:11.5px;">💾 บันทึกเป็นไฟล์ HTML ใหม่</button>
      <button type="button" class="tb-btn pptx-btn" onclick="exportDeckToPptx()" style="padding:4px 10px;font-size:11.5px;">📊 บันทึกเป็น PowerPoint (.pptx)</button>
      <button type="button" class="tb-btn" onclick="toggleEditMode()" style="padding:4px 10px;font-size:11.5px;background:#fff;color:#334155;border-color:#cbd5e1;">เสร็จสิ้น</button>
    </div>
  </div>

  <!-- Slide Stage -->
  <div class="stage-wrapper" id="slideStage"></div>

  <!-- Slide Grid Overview Modal -->
  <div class="overlay-modal" id="slideGridModal" onclick="if(event.target===this) closeSlideGridModal()">
    <div class="grid-modal-box">
      <div class="grid-modal-header">
        <strong style="font-size:15px;">📑 สารบัญสไลด์ทั้งหมด (คลิกเพื่อไปยังหน้าที่ต้องการ)</strong>
        <button type="button" class="tb-btn" onclick="closeSlideGridModal()">✖ ปิด</button>
      </div>
      <div class="slides-thumb-grid" id="slidesThumbGrid"></div>
    </div>
  </div>

  <!-- Photo Lightbox Modal -->
  <div class="overlay-modal" id="photoLightboxModal" onclick="if(event.target===this) closePhotoLightbox()">
    <div style="text-align:center;">
      <img id="lightboxImgEl" class="lightbox-img" src="" alt="Zoom Photo">
      <div id="lightboxCaptionEl" style="color:#e2e8f0; font-size:13px; margin-top:10px; font-weight:600;"></div>
      <button type="button" class="tb-btn" style="margin-top:10px;" onclick="closePhotoLightbox()">✖ ปิดภาพขยาย</button>
    </div>
  </div>

  <!-- Embedded Slide Deck Data -->
  <script id="slideDeckPayload" type="application/json">${safeJsonPayload}</script>

  <script>
    const deckData = JSON.parse(document.getElementById('slideDeckPayload').textContent);
    let currentSlideIdx = 0;
    let totalSlidesCount = 0;
    const chartInstances = {};
    let topProjectsSortState = { col: 'totalAct', asc: false };
    let matrixSortState = { col: 'total', asc: false };

    function esc(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function fmtNum(n) {
      return (Number(n) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function buildAllSlides() {
      const stage = document.getElementById('slideStage');
      document.getElementById('toolbarTitle').textContent = deckData.title;
      const slidesHtml = [];

      // 1. Cover Slide
      slidesHtml.push(\`
        <section class="slide-card cover-slide" data-slide-kind="cover" data-slide-title="หน้าปก: \${esc(deckData.title)}">
          <div class="cover-main">
            <div class="cover-eyebrow">INTERACTIVE EXECUTIVE PRESENTATION</div>
            <h1 class="cover-title">\${esc(deckData.title)}</h1>
            <p class="cover-subtitle">\${esc(deckData.subtitle)}</p>
          </div>
          <div class="cover-side">
            <div>
              <div class="meta-item-label">ขอบเขตโครงการ</div>
              <div class="meta-item-value">\${esc(deckData.meta.projLabel)}</div>
            </div>
            <div>
              <div class="meta-item-label">หน่วยแสดงผลข้อมูล</div>
              <div class="meta-item-value" style="color:#34d399;">\${esc(deckData.meta.unitLabel)}</div>
            </div>
            <div>
              <div class="meta-item-label">วันที่จัดทำรายงาน</div>
              <div class="meta-item-value">\${esc(deckData.meta.dateLabel)}</div>
            </div>
            <div style="margin-top:auto; font-size:11px; color:#64748b;">
              💡 ใช้ปุ่มลูกศร ◀ ▶ บนคีย์บอร์ด หรือคลิกบนกราฟและตารางเพื่อโต้ตอบข้อมูลได้ทันที
            </div>
          </div>
        </section>
      \`);

      // 2. KPI & Interactive Top Projects Slide
      if (deckData.needsAnalyticsSlides && deckData.kpiStats) {
        const s = deckData.kpiStats;
        const u = esc(deckData.unitText);
        slidesHtml.push(\`
          <section class="slide-card" data-slide-kind="kpi" data-slide-title="สรุปตัวชี้วัดหลัก (Executive KPI & Top Projects)">
            <div class="slide-header">
              <div class="header-left">
                <span class="slide-badge" style="background:#4338ca;">EXECUTIVE KPI</span>
                <div class="slide-title-group">
                  <div class="slide-title">สรุปตัวชี้วัดยอดขายและโอกาสทางธุรกิจ (\${esc(deckData.meta.projLabel)})</div>
                  <div class="slide-subtitle">ข้อมูล ณ วันที่ \${esc(deckData.meta.dateLabel)} • พิมพ์ค้นหาหรือคลิกหัวตารางเพื่อเรียงลำดับได้ทันที</div>
                </div>
              </div>
            </div>
            <div class="slide-body">
              <div class="kpi-grid-5">
                <div class="kpi-box" style="--accent:#2563eb;">
                  <div class="kpi-label">มูลค่าโอกาสรวม (\${u})</div>
                  <div class="kpi-value" style="color:#2563eb;">\${fmtNum(s.totalRopp)}</div>
                  <div class="kpi-sub">Total Opportunity (Ropp)</div>
                </div>
                <div class="kpi-box" style="--accent:#059669;">
                  <div class="kpi-label">ยอดขายจริงรวม (\${u})</div>
                  <div class="kpi-value" style="color:#059669;">\${fmtNum(s.totalAct)}</div>
                  <div class="kpi-sub">Total Actual Sales</div>
                </div>
                <div class="kpi-box" style="--accent:#4338ca;">
                  <div class="kpi-label">อัตราความสำเร็จ (Realized)</div>
                  <div class="kpi-value" style="color:#4338ca;">\${esc(s.realizeRate)}%</div>
                  <div class="kpi-sub">Actual / Opportunity Ratio</div>
                </div>
                <div class="kpi-box" style="--accent:#d97706;">
                  <div class="kpi-label">โครงการ Cross-sell</div>
                  <div class="kpi-value" style="color:#d97706;">\${s.crossSellCount} โครงการ</div>
                  <div class="kpi-sub">ซื้อจริงมากกว่า 1 กลุ่มสินค้า</div>
                </div>
                <div class="kpi-box" style="--accent:#e11d48;">
                  <div class="kpi-label">Actual หาย &gt; 2 เดือน</div>
                  <div class="kpi-value" style="color:#e11d48;">\${s.inactiveCount} รายการ</div>
                  <div class="kpi-sub">อดีต: \${fmtNum(s.inactiveRev)} \${u}</div>
                </div>
              </div>

              <div class="panel-box">
                <div class="table-tools">
                  <strong style="font-size:13px;">ตารางผลงานรายโครงการ (Interactive Table)</strong>
                  <input type="text" class="search-input" id="topProjSearchInput" oninput="renderTopProjectsTable()" placeholder="🔍 ค้นหาชื่อโครงการ, รหัส หรือสินค้า...">
                </div>
                <div class="table-scroll">
                  <table class="exec-table">
                    <thead>
                      <tr>
                        <th class="sortable" onclick="sortTopProjects('id')">รหัสโครงการ ⇅</th>
                        <th class="sortable" onclick="sortTopProjects('name')">ชื่อโครงการ ⇅</th>
                        <th>สินค้าที่เกิด Actual แล้ว</th>
                        <th class="num sortable" onclick="sortTopProjects('totalRopp')">ยอดโอกาส (\${u}) ⇅</th>
                        <th class="num sortable" onclick="sortTopProjects('totalAct')">ยอดจริง (\${u}) ⇅</th>
                        <th class="center sortable" onclick="sortTopProjects('rate')">% Realized ⇅</th>
                      </tr>
                    </thead>
                    <tbody id="topProjectsTableBody"></tbody>
                  </table>
                </div>
              </div>
            </div>
            <div class="slide-footer">
              <span>Interactive Sales Analytics Deck</span>
              <span class="footer-page-num"></span>
            </div>
          </section>
        \`);
      }

      // 2.5 Interactive Project Location Map Slide
      if (deckData.needsAnalyticsSlides && deckData.mapData && Array.isArray(deckData.mapData.points) && deckData.mapData.points.length > 0) {
        const md = deckData.mapData;
        slidesHtml.push(\`
          <section class="slide-card" data-slide-kind="map" data-slide-title="แผนที่ตำแหน่งโครงการ (Project Location Map)" data-map-slide="true">
            <div class="slide-header">
              <div class="header-left">
                <span class="slide-badge" style="background:#0f766e;">PROJECT MAP</span>
                <div class="slide-title-group">
                  <div class="slide-title">แผนที่ตำแหน่งและสถานะโครงการ (\${esc(deckData.meta.projLabel)})</div>
                  <div class="slide-subtitle">คลิกที่หมุดตำแหน่งบนภาพแผนที่ หรือรายชื่อโครงการด้านขวาเพื่อดูภาพหน้างานและ KPI (ใช้งานได้ 100% Offline)</div>
                </div>
              </div>
            </div>
            <div class="slide-body">
              \${md.insightText ? \`<div class="insight-bar" style="--accent:#0f766e;">🗺️ KEY INSIGHT: \${esc(md.insightText)}</div>\` : ''}
              <div class="map-slide-wrap">
                <div class="map-slide-toolbar">
                  <div class="map-legend-group">
                    <span class="map-legend-item"><span class="map-legend-dot" style="background:#059669;"></span> ผลงานดี / ขยายผล (\${md.counts.star || 0})</span>
                    <span class="map-legend-item"><span class="map-legend-dot" style="background:#d97706;"></span> เร่งปิดการขาย (\${md.counts.push || 0})</span>
                    <span class="map-legend-item"><span class="map-legend-dot" style="background:#4f46e5;"></span> ติดตามทั่วไป (\${md.counts.monitor ?? md.counts.risk ?? 0})</span>
                  </div>
                  \${md.satelliteImageDataUrl ? '<button type="button" id="slideMapLayerBtn" class="map-layer-btn" onclick="toggleSlideMapLayer()">🛰️ สลับภาพดาวเทียม (Offline)</button>' : ''}
                </div>
                <div class="map-offline-grid">
                  <div class="map-snapshot-viewport">
                    <div id="slideMapCanvasBox" class="map-snapshot-canvas-box">
                      <img id="slideMapSnapshotImg" class="map-snapshot-img" src="\${md.streetImageDataUrl || ''}" alt="Project Location Map Snapshot">
                      <div id="slideMapPinsOverlay"></div>
                    </div>
                  </div>
                  <div id="slideMapInspector" class="map-inspector-panel"></div>
                </div>
              </div>
            </div>
            <div class="slide-footer">
              <span>PROJECT LOCATION MAP • Offline Interactive Snapshot</span>
              <span class="footer-page-num"></span>
            </div>
          </section>
        \`);
      }

      // 3. Interactive Chart Slides (รวมแผนผังพอร์ตโครงการ Portfolio Quadrant Bubble Chart)
      if (deckData.needsAnalyticsSlides && Array.isArray(deckData.charts)) {
        deckData.charts.forEach(c => {
          slidesHtml.push(\`
            <section class="slide-card" data-slide-kind="chart" data-slide-title="\${esc(c.title)}" data-chart-id="\${esc(c.id)}">
              <div class="slide-header">
                <div class="header-left">
                  <span class="slide-badge" style="background:\${esc(c.badgeColor)};">\${esc(c.badge)}</span>
                  <div class="slide-title-group">
                    <div class="slide-title">\${esc(c.title)}</div>
                    <div class="slide-subtitle">\${esc(c.subtitle)}</div>
                  </div>
                </div>
              </div>
              <div class="slide-body">
                \${c.insight ? \`<div class="insight-bar" style="--accent:\${esc(c.badgeColor)};">💡 KEY INSIGHT: \${esc(c.insight)}</div>\` : ''}
                <div class="chart-canvas-wrap">
                  <canvas id="\${esc(c.id)}"></canvas>
                </div>
              </div>
              <div class="slide-footer">
                <span>\${esc(c.badge)} • Interactive Chart</span>
                <span class="footer-page-num"></span>
              </div>
            </section>
          \`);
        });
      }

      // 4. Interactive Forecast Matrix Slide
      if (deckData.needsAnalyticsSlides && deckData.matrixData) {
        const m = deckData.matrixData;
        const mu = esc(deckData.matrixUnitText);
        slidesHtml.push(\`
          <section class="slide-card" data-slide-kind="matrix" data-slide-title="ตารางคาดการณ์ยอดขายล่วงหน้า — เดือน \${esc(m.monthName)}">
            <div class="slide-header">
              <div class="header-left">
                <span class="slide-badge" style="background:#4338ca;">FORECAST MATRIX</span>
                <div class="slide-title-group">
                  <div class="slide-title">ตารางคาดการณ์ยอดขายล่วงหน้า — เดือน \${esc(m.monthName)} (\${mu})</div>
                  <div class="slide-subtitle">โครงการ × กลุ่มสินค้า (\${m.projects.length} โครงการ, \${m.products.length} กลุ่มสินค้า) • ค้นหาและคลิกหัวตารางเพื่อเรียงลำดับได้</div>
                </div>
              </div>
            </div>
            <div class="slide-body">
              <div class="panel-box">
                <div class="table-tools">
                  <strong style="font-size:13px;">ยอดรวมคาดการณ์ทั้งสิ้น: <span style="color:#4338ca;">\${fmtNum(m.grandTotal)} \${mu}</span></strong>
                  <input type="text" class="search-input" id="matrixSearchInputHtml" oninput="renderMatrixTableHtml()" placeholder="🔍 ค้นหาชื่อโครงการ หรือ รหัส...">
                </div>
                <div class="table-scroll">
                  <table class="exec-table">
                    <thead id="matrixTableHeadHtml"></thead>
                    <tbody id="matrixTableBodyHtml"></tbody>
                  </table>
                </div>
              </div>
            </div>
            <div class="slide-footer">
              <span>Forecast Matrix — \${esc(m.monthName)}</span>
              <span class="footer-page-num"></span>
            </div>
          </section>
        \`);
      }

      // 5. Site Visit Executive One-Page Summary Slide
      if (deckData.needsSiteSlides && deckData.onePageSummary) {
        const op = deckData.onePageSummary;
        const photosHtml = (op.galleryPhotos || []).slice(0, 3).map((ph, idx) => \`
          <div class="photo-thumb" onclick="openPhotoLightbox('\${ph.dataUrl}', '\${esc(ph.projectName)}')">
            <img src="\${ph.dataUrl}" alt="Site Photo">
            \${ph.isCover ? '<span class="cover-star">⭐ รูปปก</span>' : ''}
            <div style="position:absolute;bottom:0;left:0;right:0;background:rgba(15,23,42,0.82);color:white;font-size:11px;padding:4px 8px;font-weight:600;">
              \${idx + 1}. \${esc(ph.projectName)}
            </div>
          </div>
        \`).join('');

        slidesHtml.push(\`
          <section class="slide-card" data-slide-kind="onepage" data-slide-title="สรุปภาพรวมการเข้าเยี่ยมหน้างาน (Site Visit One-Page)">
            <div class="slide-header">
              <div class="header-left">
                <span class="slide-badge" style="background:#0284c7;">EXECUTIVE ONE-PAGE</span>
                <div class="slide-title-group">
                  <div class="slide-title">สรุปภาพรวมการเข้าเยี่ยมหน้างาน (Site Visit Summary)</div>
                  <div class="slide-subtitle">ขอบเขต: \${esc(deckData.meta.projLabel)} • คลิกที่ภาพถ่ายเพื่อขยายดูภาพใหญ่</div>
                </div>
              </div>
            </div>
            <div class="slide-body">
              <div class="kpi-grid-3">
                <div class="kpi-box" style="--accent:#0284c7;">
                  <div class="kpi-label">โครงการที่เข้าดูแล (On-board)</div>
                  <div class="kpi-value">\${op.totalProjects} โครงการ</div>
                  <div class="kpi-sub">จำนวนโครงการที่มีรายงานหน้างาน</div>
                </div>
                <div class="kpi-box" style="--accent:#059669;">
                  <div class="kpi-label">กลุ่มสินค้า SCG ที่มียอดขายจริง</div>
                  <div class="kpi-value">\${op.soldScgProductCount} กลุ่มสินค้า</div>
                  <div class="kpi-sub">เกิดยอดขายจริง (Actual) ในขอบเขตที่เลือก</div>
                </div>
                <div class="kpi-box" style="--accent:#4338ca;">
                  <div class="kpi-label">จำนวนการเข้า Site ให้บริการ</div>
                  <div class="kpi-value">\${op.totalVisits} ครั้ง</div>
                  <div class="kpi-sub">จำนวนรอบการเข้าตรวจและติดตามหน้างาน</div>
                </div>
              </div>

              \${op.executiveSummary ? \`
                <div style="background:linear-gradient(90deg,#eef2ff,#f0f9ff);border:1px solid #c7d2fe;border-left:4px solid #4f46e5;border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:12px;line-height:1.5;color:#1e293b;">
                  <strong style="color:#4338ca;">✨ AI Executive Summary:</strong>
                  <span data-onepage-exec-summary="1" oninput="if(deckData.onePageSummary){deckData.onePageSummary.executiveSummary=this.innerText;markDeckHasEdits();}">\${esc(op.executiveSummary)}</span>
                </div>
              \` : ''}

              <div class="onepage-grid">
                <div class="panel-box">
                  <div class="table-tools">
                    <strong style="font-size:13px;">สรุปสินค้าที่เกี่ยวข้องและสาระสำคัญรายโครงการ \${op.aiSummarized ? '<span style="display:inline-block;margin-left:6px;padding:2px 7px;border-radius:999px;background:#eef2ff;color:#4338ca;font-size:10px;font-weight:700;border:1px solid #c7d2fe;">✨ AI สรุป</span>' : ''}</strong>
                    <select id="onePageRiskFilter" onchange="renderOnePageTableHtml()" style="padding:5px 10px;border:1px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:12px;">
                      <option value="all">สถานะความเสี่ยงทั้งหมด</option>
                      <option value="High">เฉพาะวิกฤต (High Risk)</option>
                      <option value="Medium">เฉพาะเฝ้าระวัง (Medium Risk)</option>
                      <option value="Low">เฉพาะปกติ (Low Risk)</option>
                    </select>
                  </div>
                  <div class="table-scroll">
                    <table class="exec-table">
                      <thead>
                        <tr>
                          <th style="width:24%;">โครงการ</th>
                          <th style="width:24%;">สินค้าที่เกี่ยวข้อง</th>
                          <th>สรุปสาระสำคัญของแต่ละสินค้า</th>
                        </tr>
                      </thead>
                      <tbody id="onePageSummaryTableBody"></tbody>
                    </table>
                  </div>
                </div>

                <div class="photo-panel">
                  <strong style="font-size:13px;">📸 ภาพถ่ายหน้างานไฮไลต์ (คลิกเพื่อซูม)</strong>
                  \${photosHtml
                    ? \`<div style="display:flex;flex-direction:column;gap:8px;flex:1;">\${photosHtml}</div>\`
                    : \`<div style="flex:1;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:12px;">ไม่มีรูปถ่ายหน้างานแนบ</div>\`}
                </div>
              </div>
            </div>
            <div class="slide-footer">
              <span>Executive Site Visit One-Page Summary</span>
              <span class="footer-page-num"></span>
            </div>
          </section>
        \`);
      }

      // 6. Individual Site Visit Slides
      if (deckData.needsSiteSlides && Array.isArray(deckData.visits)) {
        deckData.visits.forEach((v, idx) => {
          const riskNorm = String(v.riskLevel || 'Low').includes('High') ? 'High' : String(v.riskLevel || 'Low').includes('Med') ? 'Medium' : 'Low';
          const riskLabel = riskNorm === 'High' ? 'วิกฤต (High Risk)' : riskNorm === 'Medium' ? 'เฝ้าระวัง (Medium Risk)' : 'ปกติ (Low Risk)';
          const hasPhotos = Array.isArray(v.images) && v.images.length > 0;

          const miniKpiBar = v.miniKpi ? \`
            <div class="insight-bar" style="--accent:#4338ca;">
              📊 PROJECT SALES KPI: โอกาส (Ropp) \${fmtNum(v.miniKpi.ropp)} \${esc(v.miniKpi.unitSuffix)} | ยอดจริง \${fmtNum(v.miniKpi.act)} \${esc(v.miniKpi.unitSuffix)} | โอกาสคงเหลือ \${fmtNum(v.miniKpi.gap)} \${esc(v.miniKpi.unitSuffix)} | Realized \${Number(v.miniKpi.rate || 0).toFixed(1)}%
            </div>
          \` : '';

          const photosGridHtml = hasPhotos ? \`
            <div class="photo-panel">
              <strong style="font-size:13px;">📸 รูปถ่ายประกอบหน้างาน (\${v.images.length} รูป • คลิกเพื่อขยาย)</strong>
              <div class="photo-grid \${v.images.length === 1 ? 'single' : ''}">
                \${v.images.map((img, pIdx) => \`
                  <div class="photo-thumb" onclick="openPhotoLightbox('\${img.dataUrl}', '\${esc(v.projectName)} (รูปที่ \${pIdx + 1})')">
                    <img src="\${img.dataUrl}" alt="Site Photo">
                    \${img.isCover ? '<span class="cover-star">⭐ ปก</span>' : ''}
                  </div>
                \`).join('')}
              </div>
            </div>
          \` : '';

          slidesHtml.push(\`
            <section class="slide-card" data-slide-kind="sitevisit" data-visit-idx="\${idx}" data-slide-title="Site Report: \${esc(v.projectName)}">
              <div class="slide-header">
                <div class="header-left">
                  <span class="slide-badge" style="background:#0284c7;">SITE REPORT #\${idx + 1}</span>
                  <div class="slide-title-group">
                    <div class="slide-title">\${esc(v.projectName)} \${v.projectId && v.projectId !== '-' ? \`(\${esc(v.projectId)})\` : ''}</div>
                    <div class="slide-subtitle">ผู้รับเหมา: \${esc(v.contractor)} • วันที่เข้าตรวจ: \${esc(v.visitDate)}</div>
                  </div>
                </div>
                <span class="risk-pill risk-\${riskNorm}">\${riskLabel}</span>
              </div>
              <div class="slide-body">
                \${miniKpiBar}
                <div class="site-grid \${hasPhotos ? '' : 'no-photos'}">
                  <div class="site-sections">
                    <div class="sec-card" style="--accent:#1e293b;">
                      <div class="sec-title">1. ความคืบหน้า &amp; การใช้งานสินค้า</div>
                      <div class="sec-text">\${esc(v.siteProgress)}</div>
                    </div>
                    <div class="sec-card" style="--accent:#4338ca;">
                      <div class="sec-title">2. แผนเรียกสินค้า (Material Forecast)</div>
                      <div class="sec-text">\${esc(v.materialForecast)}</div>
                    </div>
                    <div class="sec-card" style="--accent:#e11d48;">
                      <div class="sec-title">3. ปัญหา / ความเสี่ยงหน้างาน</div>
                      <div class="sec-text">\${esc(v.issuesAndRisks)}</div>
                    </div>
                    <div class="sec-card" style="--accent:#059669;">
                      <div class="sec-title">4. สิ่งที่ต้องติดตามต่อ</div>
                      <div class="sec-text">\${esc(v.nextWeekActions)}</div>
                    </div>
                  </div>
                  \${photosGridHtml}
                </div>
              </div>
              <div class="slide-footer">
                <span>Site Report — \${esc(v.projectName)}</span>
                <span class="footer-page-num"></span>
              </div>
            </section>
          \`);
        });
      }

      stage.innerHTML = slidesHtml.join('');
      const allCards = Array.from(document.querySelectorAll('.slide-card'));
      totalSlidesCount = allCards.length;

      allCards.forEach((card, i) => {
        const footerNum = card.querySelector('.footer-page-num');
        if (footerNum) footerNum.textContent = \`Slide \${i + 1} / \${totalSlidesCount}\`;
      });

      renderTopProjectsTable();
      renderMatrixTableHtml();
      renderOnePageTableHtml();
      initEditableElementsAndRestore();
      renderSlideThumbnails();
      goToSlide(0);
    }

    function goToSlide(index) {
      const allCards = Array.from(document.querySelectorAll('.slide-card'));
      if (allCards.length === 0) return;

      currentSlideIdx = Math.max(0, Math.min(index, allCards.length - 1));
      allCards.forEach((card, idx) => {
        if (idx === currentSlideIdx) {
          card.classList.add('active');
          const chartId = card.getAttribute('data-chart-id');
          if (chartId) {
            requestAnimationFrame(() => initOrResizeSlideChart(chartId));
          }
          if (card.getAttribute('data-map-slide') === 'true') {
            requestAnimationFrame(() => initOrResizeSlideMap());
          }
        } else {
          card.classList.remove('active');
        }
      });

      document.getElementById('slideCounterPill').textContent = \`\${currentSlideIdx + 1} / \${totalSlidesCount}\`;
      document.getElementById('btnPrevSlide').disabled = currentSlideIdx === 0;
      document.getElementById('btnNextSlide').disabled = currentSlideIdx === totalSlidesCount - 1;

      const pct = totalSlidesCount > 1 ? ((currentSlideIdx + 1) / totalSlidesCount) * 100 : 100;
      document.getElementById('progressFill').style.width = pct + '%';
      renderSlideThumbnails();
    }

    function nextSlide() { goToSlide(currentSlideIdx + 1); }
    function prevSlide() { goToSlide(currentSlideIdx - 1); }

    let slideMapLayerMode = 'street';
    let slideMapSelectedIdx = 0;
    let slideMapInitialized = false;

    function toggleSlideMapLayer() {
      if (!deckData.mapData) return;
      slideMapLayerMode = slideMapLayerMode === 'street' ? 'satellite' : 'street';
      const imgEl = document.getElementById('slideMapSnapshotImg');
      if (imgEl) {
        imgEl.src = slideMapLayerMode === 'satellite'
          ? (deckData.mapData.satelliteImageDataUrl || deckData.mapData.streetImageDataUrl || '')
          : (deckData.mapData.streetImageDataUrl || '');
      }
      const btn = document.getElementById('slideMapLayerBtn');
      if (btn) btn.textContent = slideMapLayerMode === 'satellite' ? '🗺️ สลับแผนที่ถนน (Offline)' : '🛰️ สลับภาพดาวเทียม (Offline)';
    }

    function getSlideMapPhotosForPoint(p) {
      if (!p) return [];
      if (Array.isArray(p.previewGallery) && p.previewGallery.length > 0) return p.previewGallery;
      if (p.previewPhotoUrl) return [{ dataUrl: p.previewPhotoUrl, visitDate: p.previewPhotoDate || '', isCover: true }];
      // Fallback ค้นหารูปจาก deckData.visits หากมีในสไลด์
      if (Array.isArray(deckData.visits) && deckData.visits.length > 0) {
        const pid = String(p.id || '').trim().toLowerCase();
        const pname = String(p.name || '').trim().toLowerCase().replace(/\s+/g, '');
        const found = [];
        deckData.visits.forEach(v => {
          const vid = String(v.projectId || '').trim().toLowerCase();
          const vname = String(v.projectName || '').trim().toLowerCase().replace(/\s+/g, '');
          if ((pid && pid !== '-' && vid === pid) || (pname && vname === pname)) {
            (v.photos || []).forEach(ph => {
              if (ph && ph.dataUrl) found.push({ dataUrl: ph.dataUrl, visitDate: v.visitDate || '', isCover: Boolean(ph.isCover) });
            });
          }
        });
        if (found.length > 0) return found.slice(0, 4);
      }
      return [];
    }

    function openSlideMapPhotoLightbox(pointIdx, photoIdx) {
      if (!deckData.mapData || !Array.isArray(deckData.mapData.points)) return;
      const p = deckData.mapData.points[pointIdx];
      const photos = getSlideMapPhotosForPoint(p);
      const ph = photos[photoIdx || 0];
      if (!ph || !ph.dataUrl) return;
      const cap = p.name + (ph.visitDate ? ' (' + ph.visitDate + ')' : '');
      if (typeof openPhotoLightbox === 'function') openPhotoLightbox(ph.dataUrl, cap);
    }

    function selectSlideMapProject(idx, activePhotoIdx = 0) {
      if (!deckData.mapData || !Array.isArray(deckData.mapData.points)) return;
      const pts = deckData.mapData.points;
      if (pts.length === 0) return;
      slideMapSelectedIdx = Math.max(0, Math.min(idx, pts.length - 1));

      document.querySelectorAll('.map-pin-btn').forEach(b => {
        b.classList.toggle('active', Number(b.getAttribute('data-pin-idx')) === slideMapSelectedIdx);
      });

      const p = pts[slideMapSelectedIdx];
      const unit = esc(deckData.mapData.unitSuffix || deckData.unitText || '');
      const gmapsUrl = \`https://www.google.com/maps/search/?api=1&query=\${p.lat},\${p.lng}\`;
      const photos = getSlideMapPhotosForPoint(p);
      const safePhotoIdx = Math.max(0, Math.min(activePhotoIdx || 0, Math.max(0, photos.length - 1)));
      const mainPhoto = photos[safePhotoIdx] || null;
      const totalPhotos = Math.max(p.previewPhotoCount || 0, photos.length);

      let previewHtml = '';
      if (mainPhoto) {
        const thumbsHtml = photos.length > 1
          ? \`<div style="display:grid; grid-template-columns:repeat(\${photos.length}, 1fr); gap:4px; margin-top:4px;">\${photos.map((ph, pi) => \`
              <button type="button" onclick="selectSlideMapProject(\${slideMapSelectedIdx}, \${pi})" style="padding:0; border:\${pi === safePhotoIdx ? '2px solid #4f46e5' : '1px solid #cbd5e1'}; border-radius:6px; overflow:hidden; height:36px; cursor:pointer; background:#f1f5f9;">
                <img src="\${ph.dataUrl}" style="width:100%; height:100%; object-fit:cover; display:block;" alt="thumb">
              </button>
            \`).join('')}</div>\`
          : '';
        previewHtml = \`
          <div>
            <div style="width:100%; height:136px; border-radius:9px; overflow:hidden; background:#f1f5f9; border:1px solid #e2e8f0; cursor:pointer; position:relative;" onclick="openSlideMapPhotoLightbox(\${slideMapSelectedIdx}, \${safePhotoIdx})">
              <img src="\${mainPhoto.dataUrl}" style="width:100%; height:100%; object-fit:cover; display:block;" alt="Preview">
              <div style="position:absolute; left:0; right:0; bottom:0; background:linear-gradient(transparent, rgba(15,23,42,0.8)); color:#fff; font-size:10px; padding:4px 8px; display:flex; justify-content:space-between; align-items:center;">
                <span>📸 \${esc(mainPhoto.visitDate || 'ภาพหน้างาน')}</span>
                <span style="background:rgba(0,0,0,0.45); padding:1px 6px; border-radius:999px; font-weight:600;">\${totalPhotos > 1 ? totalPhotos + ' รูป • 🔍 ขยาย' : '🔍 คลิกขยาย'}</span>
              </div>
            </div>
            \${thumbsHtml}
          </div>
        \`;
      } else {
        previewHtml = \`<div style="width:100%; padding:10px; border-radius:8px; background:#f8fafc; border:1px dashed #cbd5e1; text-align:center; font-size:10.5px; color:#94a3b8;">📷 ยังไม่มีรูปภาพหน้างานสำหรับโครงการนี้</div>\`;
      }

      const listHtml = pts.map((item, i) => {
        const hasPic = getSlideMapPhotosForPoint(item).length > 0;
        return \`
          <button type="button" class="map-proj-item-btn \${i === slideMapSelectedIdx ? 'active' : ''}" onclick="selectSlideMapProject(\${i}, 0)">
            <span style="display:flex; align-items:center; gap:6px; min-width:0;">
              <span style="width:8px; height:8px; border-radius:999px; background:\${esc(item.color || '#0f766e')}; flex-shrink:0;"></span>
              <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">\${esc(item.name)}</span>
            </span>
            <span style="font-size:10px; color:#64748b; flex-shrink:0;">\${hasPic ? '📸 ' : ''}\${Number(item.rate || 0).toFixed(0)}%</span>
          </button>
        \`;
      }).join('');

      const inspector = document.getElementById('slideMapInspector');
      if (inspector) {
        inspector.innerHTML = \`
          \${previewHtml}
          <div>
            <div style="font-size:13px; font-weight:700; color:#0f172a; line-height:1.3;">\${esc(p.name)}</div>
            <div style="font-size:10px; color:#64748b; margin-top:2px;">รหัส: \${esc(p.id)} • <strong style="color:\${esc(p.color)};">\${esc(p.statusLabel)}</strong></div>
            \${p.address ? \`<div style="font-size:10px; color:#475569; margin-top:3px;">📍 \${esc(p.address)}</div>\` : ''}
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; background:#f8fafc; padding:8px; border-radius:8px; border:1px solid #e2e8f0; font-size:11px;">
            <div><div style="font-size:9.5px; color:#64748b;">โอกาส (Ropp)</div><strong style="color:#2563eb;">\${fmtNum(p.ropp)}</strong></div>
            <div><div style="font-size:9.5px; color:#64748b;">ยอดจริง</div><strong style="color:#059669;">\${fmtNum(p.act)}</strong></div>
            <div><div style="font-size:9.5px; color:#64748b;">โอกาสคงเหลือ</div><strong style="color:#d97706;">\${fmtNum(p.gap)}</strong></div>
            <div><div style="font-size:9.5px; color:#64748b;">% Realized (\${unit})</div><strong style="color:#4338ca;">\${Number(p.rate || 0).toFixed(1)}%</strong></div>
          </div>
          <div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; padding:7px;">
            <div style="font-size:10px; font-weight:700; color:#065f46; margin-bottom:4px; display:flex; justify-content:space-between;">
              <span>📦 สินค้าที่มียอด Actual (\${(p.actualProducts || []).length})</span>
              <span style="font-weight:500; color:#047857;">\${esc(deckData.mapData.periodLabel || '')}</span>
            </div>
            \${Array.isArray(p.actualProducts) && p.actualProducts.length > 0
              ? \`<div style="max-height:84px; overflow-y:auto; display:flex; flex-direction:column; gap:3px;">\${p.actualProducts.map(ap => \`<div style="display:flex; justify-content:space-between; gap:6px; font-size:10.5px; background:#fff; padding:3px 6px; border-radius:5px; border:1px solid #d1fae5;"><span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#334155;">\${esc(ap.name)}</span><strong style="color:#059669; flex-shrink:0;">\${fmtNum(ap.value)}</strong></div>\`).join('')}</div>\`
              : '<div style="font-size:10px; color:#64748b;">ไม่มียอด Actual ในช่วงเวลาที่เลือก</div>'}
          </div>
          <a href="\${gmapsUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; justify-content:center; gap:6px; background:#0f766e; color:#fff; text-decoration:none; padding:6px 10px; border-radius:8px; font-size:11px; font-weight:600;">🧭 เปิดนำทาง Google Maps</a>
          <div class="map-proj-list">
            <div style="font-size:10px; font-weight:700; color:#64748b; margin-bottom:2px;">📌 เลือกโครงการบนแผนที่ (\${pts.length})</div>
            \${listHtml}
          </div>
        \`;
      }
    }

    function initOrResizeSlideMap() {
      if (!deckData.mapData || !Array.isArray(deckData.mapData.points)) return;
      if (slideMapInitialized) return;
      slideMapInitialized = true;
      const overlay = document.getElementById('slideMapPinsOverlay');
      if (!overlay) return;
      const pts = deckData.mapData.points;
      overlay.innerHTML = pts.map((p, idx) => {
        const size = Math.max(16, Math.min(28, (p.radiusPx || 12) + 6));
        const x = typeof p.xPct === 'number' ? p.xPct : 50;
        const y = typeof p.yPct === 'number' ? p.yPct : 50;
        return \`<button type="button" class="map-pin-btn" data-pin-idx="\${idx}" onclick="selectSlideMapProject(\${idx})" style="left:\${x}%; top:\${y}%; width:\${size}px; height:\${size}px; background:\${esc(p.color || '#0f766e')};" title="\${esc(p.name)}">
          <span class="map-pin-btn-dot"></span>
          <span class="map-pin-label">\${esc(p.name)}</span>
        </button>\`;
      }).join('');
      selectSlideMapProject(0);
    }

    function initOrResizeSlideChart(chartId) {
      if (typeof Chart === 'undefined') return;
      if (chartInstances[chartId]) {
        chartInstances[chartId].resize();
        return;
      }
      const cfg = (deckData.charts || []).find(c => c.id === chartId);
      const canvas = document.getElementById(chartId);
      if (!cfg || !canvas) return;

      if (cfg.chartType === 'bubble_portfolio') {
        chartInstances[chartId] = new Chart(canvas.getContext('2d'), {
          type: 'bubble',
          data: { datasets: cfg.datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { top: 14, right: 18, left: 6, bottom: 4 } },
            plugins: {
              legend: { position: 'top', labels: { font: { family: 'Prompt', size: 12 }, boxWidth: 13 } },
              tooltip: {
                callbacks: {
                  title: (items) => {
                    const m = items[0]?.raw?.meta;
                    return m ? \`\${m.name} (\${m.id || '-'})\` : '';
                  },
                  label: (ctx) => {
                    const m = ctx.raw?.meta;
                    if (!m) return '';
                    return [
                      \`จำนวนกลุ่มสินค้าที่ซื้อ: \${m.prodCount} สินค้า\`,
                      \`ขนาดฟอง — โอกาส (Ropp): \${fmtNum(m.ropp)} \${cfg.unitSuffix}\`,
                      \`ยอดจริง (Act): \${fmtNum(m.act)} \${cfg.unitSuffix} (\${Number(m.rate || 0).toFixed(1)}%)\`,
                      \`โอกาสคงเหลือ (Gap): \${fmtNum(m.gap)} \${cfg.unitSuffix}\`
                    ];
                  }
                }
              }
            },
            scales: {
              x: {
                min: 0,
                suggestedMax: Math.max(4, (cfg.maxProdCount || 0) + 1),
                title: { display: true, text: 'จำนวนกลุ่มสินค้าที่ซื้อจริง (กลุ่มสินค้า)', font: { family: 'Prompt', size: 12, weight: 'bold' } },
                ticks: {
                  stepSize: 1,
                  precision: 0,
                  font: { family: 'Prompt', size: 11 },
                  callback: v => v + ' กลุ่ม'
                },
                grid: { color: '#f1f5f9' }
              },
              y: {
                min: 0,
                suggestedMax: 105,
                title: { display: true, text: 'อัตราความสำเร็จ (% Realized)', font: { family: 'Prompt', size: 12, weight: 'bold' } },
                ticks: { font: { family: 'Prompt', size: 11 }, callback: v => v + '%' },
                grid: { color: '#f1f5f9' }
              }
            }
          }
        });
        return;
      }

      const isHorizontal = cfg.chartType === 'bar_horizontal';
      const isGroupedStacked = cfg.chartType === 'bar_grouped_stacked';
      const isStacked = cfg.chartType === 'bar_stacked' || isGroupedStacked;
      const isCombo = cfg.chartType === 'combo_monthly';

      // แยกการตั้งค่าแกนข้อความ (Category Axis) ออกจากแกนตัวเลข (Numeric Axis) เพื่อไม่ให้เขียนทับ Label เริ่มต้นของ Chart.js
      let scalesOpt;
      if (isCombo) {
        scalesOpt = {
          x: { grid: { display: false }, ticks: { font: { family: 'Prompt', size: 11 } } },
          y: { type: 'linear', position: 'left', ticks: { font: { family: 'Prompt', size: 11 }, callback: v => Number(v).toLocaleString() } },
          y1: { type: 'linear', position: 'right', min: 0, suggestedMax: 100, grid: { drawOnChartArea: false }, ticks: { font: { family: 'Prompt', size: 11 }, color: '#d97706', callback: v => v + '%' } }
        };
      } else if (isHorizontal) {
        scalesOpt = {
          x: { stacked: isStacked, ticks: { font: { family: 'Prompt', size: 11 }, callback: v => Number(v).toLocaleString() } },
          y: { stacked: isStacked, ticks: { font: { family: 'Prompt', size: 11 } } }
        };
      } else {
        scalesOpt = {
          x: { stacked: isStacked, ticks: { font: { family: 'Prompt', size: 11 } } },
          y: { stacked: isStacked, ticks: { font: { family: 'Prompt', size: 11 }, callback: v => Number(v).toLocaleString() } }
        };
      }

      const groupedStackMonthPlugin = {
        id: 'groupedStackMonthPlugin',
        afterDatasetsDraw(chart) {
          if (!isGroupedStacked) return;
          const { ctx } = chart;
          const topByBar = new Map();
          chart.data.datasets.forEach((ds, dsIdx) => {
            if (!chart.isDatasetVisible(dsIdx)) return;
            const meta = chart.getDatasetMeta(dsIdx);
            if (!meta || meta.hidden) return;
            meta.data.forEach((barEl, dataIdx) => {
              const val = Number(ds.data[dataIdx] || 0);
              if (val <= 0) return;
              const key = dataIdx + '||' + ds.stack;
              const prev = topByBar.get(key);
              if (!prev || barEl.y < prev.y) {
                topByBar.set(key, { x: barEl.x, y: barEl.y, label: ds.monthLabel || ds.stack });
              }
            });
          });
          ctx.save();
          ctx.font = '600 10px Prompt, sans-serif';
          ctx.fillStyle = '#475569';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          topByBar.forEach(info => {
            ctx.fillText(info.label, info.x, info.y - 4);
          });
          ctx.restore();
        }
      };

      chartInstances[chartId] = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels: cfg.labels, datasets: cfg.datasets },
        plugins: isGroupedStacked ? [groupedStackMonthPlugin] : [],
        options: {
          indexAxis: isHorizontal ? 'y' : 'x',
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { top: isGroupedStacked ? 20 : 4 } },
          interaction: isGroupedStacked
            ? { mode: 'nearest', intersect: true }
            : { mode: 'index', axis: isHorizontal ? 'y' : 'x', intersect: false },
          plugins: {
            legend: {
              position: 'top',
              labels: {
                font: { family: 'Prompt', size: 12 },
                boxWidth: 13,
                filter: isGroupedStacked
                  ? (item, data) => data.datasets.findIndex(d => d.label === item.text) === item.datasetIndex
                  : undefined
              },
              onClick: isGroupedStacked
                ? (e, legendItem, legend) => {
                    const ch = legend.chart;
                    const lbl = legendItem.text;
                    const show = legendItem.hidden;
                    ch.data.datasets.forEach((ds, idx) => {
                      if (ds.label === lbl) ch.setDatasetVisibility(idx, show);
                    });
                    ch.update();
                  }
                : undefined
            },
            tooltip: {
              mode: isGroupedStacked ? 'nearest' : undefined,
              intersect: isGroupedStacked ? true : undefined,
              callbacks: {
                title: (items) => {
                  const it = items[0];
                  if (!it) return '';
                  const idx = it.dataIndex;
                  const baseTitle = (cfg.fullLabels && cfg.fullLabels[idx]) ? cfg.fullLabels[idx] : (it.label || '');
                  return (isGroupedStacked && it.dataset?.monthLabel) ? (baseTitle + ' (' + it.dataset.monthLabel + ')') : baseTitle;
                },
                label: (ctx) => {
                  if (ctx.dataset.yAxisID === 'y1') {
                    return \`\${ctx.dataset.label}: \${Number(ctx.raw || 0).toFixed(1)}%\`;
                  }
                  return \`\${ctx.dataset.label}: \${fmtNum(ctx.raw)} \${cfg.unitSuffix}\`;
                },
                footer: isGroupedStacked
                  ? (items) => {
                      const it = items[0];
                      if (!it) return '';
                      const st = it.dataset?.stack;
                      const dIdx = it.dataIndex;
                      let barSum = 0;
                      it.chart.data.datasets.forEach((ds, i) => {
                        if (ds.stack === st && it.chart.isDatasetVisible(i)) {
                          barSum += Number(ds.data[dIdx] || 0);
                        }
                      });
                      return 'รวมเดือน ' + (it.dataset?.monthLabel || st) + ': ' + fmtNum(barSum) + ' ' + cfg.unitSuffix;
                    }
                  : undefined
              }
            }
          },
          scales: scalesOpt
        }
      });
    }

    function renderTopProjectsTable() {
      const tbody = document.getElementById('topProjectsTableBody');
      if (!tbody || !deckData.kpiStats) return;
      const term = (document.getElementById('topProjSearchInput')?.value || '').toLowerCase().trim();
      let list = [...(deckData.kpiStats.filteredProjects || [])];

      if (term) {
        list = list.filter(p =>
          (p.name || '').toLowerCase().includes(term) ||
          (p.id || '').toLowerCase().includes(term) ||
          (p.boughtProducts || []).some(b => b.toLowerCase().includes(term))
        );
      }

      const { col, asc } = topProjectsSortState;
      list.sort((a, b) => {
        if (col === 'name' || col === 'id') {
          return asc
            ? String(a[col] || '').localeCompare(String(b[col] || ''), 'th')
            : String(b[col] || '').localeCompare(String(a[col] || ''), 'th');
        }
        return asc ? ((a[col] || 0) - (b[col] || 0)) : ((b[col] || 0) - (a[col] || 0));
      });

      if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="center" style="padding:18px;color:#94a3b8;">ไม่พบข้อมูลโครงการตามคำค้นหา</td></tr>';
        return;
      }

      tbody.innerHTML = list.map(p => {
        const bought = (p.boughtProducts && p.boughtProducts.length > 0) ? p.boughtProducts.join(', ') : '-';
        const rateStr = p.totalRopp > 0 ? \`\${Number(p.rate || 0).toFixed(1)}%\` : (p.totalAct > 0 ? '100%+' : '0.0%');
        return \`
          <tr>
            <td style="font-family:monospace;color:#64748b;">\${esc(p.id || '-')}</td>
            <td style="font-weight:600;color:#0f172a;">\${esc(p.name)}</td>
            <td style="color:#475569;">\${esc(bought)}</td>
            <td class="num" style="color:#2563eb;">\${fmtNum(p.totalRopp)}</td>
            <td class="num" style="color:#059669;font-weight:700;">\${fmtNum(p.totalAct)}</td>
            <td class="center" style="color:#4338ca;font-weight:700;">\${rateStr}</td>
          </tr>
        \`;
      }).join('');
    }

    function sortTopProjects(col) {
      if (topProjectsSortState.col === col) {
        topProjectsSortState.asc = !topProjectsSortState.asc;
      } else {
        topProjectsSortState.col = col;
        topProjectsSortState.asc = false;
      }
      renderTopProjectsTable();
    }

    function renderMatrixTableHtml() {
      const thead = document.getElementById('matrixTableHeadHtml');
      const tbody = document.getElementById('matrixTableBodyHtml');
      if (!thead || !tbody || !deckData.matrixData) return;

      const m = deckData.matrixData;
      const mu = esc(deckData.matrixUnitText);
      const term = (document.getElementById('matrixSearchInputHtml')?.value || '').toLowerCase().trim();

      thead.innerHTML = \`
        <tr>
          <th class="sortable" onclick="sortMatrixHtml('name')">ชื่อโครงการ / รหัส ⇅</th>
          <th class="num sortable" style="background:#312e81;" onclick="sortMatrixHtml('total')">ยอดรวม (\${mu}) ⇅</th>
          \${m.products.map(prod => \`<th class="num sortable" onclick="sortMatrixHtml('\${esc(prod)}')">\${esc(prod)} ⇅</th>\`).join('')}
        </tr>
      \`;

      let projects = [...m.projects];
      if (term) {
        projects = projects.filter(p =>
          (p.name || '').toLowerCase().includes(term) || (p.code || '').toLowerCase().includes(term)
        );
      }

      const { col, asc } = matrixSortState;
      projects.sort((a, b) => {
        if (col === 'name') {
          return asc ? a.name.localeCompare(b.name, 'th') : b.name.localeCompare(a.name, 'th');
        }
        if (col === 'total') {
          return asc ? (a.total - b.total) : (b.total - a.total);
        }
        const valA = (m.matrix[a.key] && m.matrix[a.key][col]) || 0;
        const valB = (m.matrix[b.key] && m.matrix[b.key][col]) || 0;
        return asc ? (valA - valB) : (valB - valA);
      });

      if (projects.length === 0) {
        tbody.innerHTML = \`<tr><td colspan="\${m.products.length + 2}" class="center" style="padding:18px;color:#94a3b8;">ไม่พบโครงการตามคำค้นหา</td></tr>\`;
        return;
      }

      const rowsHtml = projects.map(p => \`
        <tr>
          <td>
            <div style="font-weight:600;color:#0f172a;">\${esc(p.name)}</div>
            <div style="font-size:10.5px;font-family:monospace;color:#94a3b8;">\${esc(p.code || '-')}</div>
          </td>
          <td class="num" style="font-weight:700;color:#4338ca;background:#eef2ff;">\${fmtNum(p.total)}</td>
          \${m.products.map(prod => {
            const v = (m.matrix[p.key] && m.matrix[p.key][prod]) || 0;
            return \`<td class="num" style="color:\${v > 0 ? '#0f172a' : '#cbd5e1'};font-weight:\${v > 0 ? '600' : '400'};">\${v > 0 ? fmtNum(v) : '-'}</td>\`;
          }).join('')}
        </tr>
      \`).join('');

      const footerRow = \`
        <tr style="background:#e2e8f0;font-weight:700;">
          <td>รวมทั้งสิ้น</td>
          <td class="num" style="color:#4338ca;">\${fmtNum(m.grandTotal)}</td>
          \${m.products.map(prod => \`<td class="num">\${fmtNum(m.productTotals[prod] || 0)}</td>\`).join('')}
        </tr>
      \`;

      tbody.innerHTML = rowsHtml + footerRow;
    }

    function sortMatrixHtml(col) {
      if (matrixSortState.col === col) {
        matrixSortState.asc = !matrixSortState.asc;
      } else {
        matrixSortState.col = col;
        matrixSortState.asc = false;
      }
      renderMatrixTableHtml();
    }

    function renderOnePageTableHtml() {
      const tbody = document.getElementById('onePageSummaryTableBody');
      if (!tbody || !deckData.onePageSummary) return;
      const riskFilter = document.getElementById('onePageRiskFilter')?.value || 'all';

      const fullList = deckData.onePageSummary.projectSummaries || [];
      let list = fullList.map((p, origIdx) => ({ p, origIdx }));
      if (riskFilter !== 'all') {
        list = list.filter(item => item.p.risk === riskFilter);
      }

      if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="center" style="padding:16px;color:#94a3b8;">ไม่พบโครงการตามระดับความเสี่ยงที่เลือก</td></tr>';
        return;
      }

      const ceAttr = isEditMode ? 'contenteditable="true"' : '';
      tbody.innerHTML = list.map(({ p, origIdx }) => \`
        <tr>
          <td style="font-weight:700;color:#0f172a;">
            \${esc(p.projectName)}
            \${p.projectId && p.projectId !== '-' ? \`<div style="font-size:10.5px;color:#64748b;font-family:monospace;">(\${esc(p.projectId)})</div>\` : ''}
          </td>
          <td data-onepage-idx="\${origIdx}" data-onepage-field="productsText" \${ceAttr} oninput="onOnePageCellInput(this)" style="font-weight:600;color:#0f766e;background:#f0fdfa;white-space:pre-line;">\${esc(p.productsText)}</td>
          <td data-onepage-idx="\${origIdx}" data-onepage-field="productSummaryText" \${ceAttr} oninput="onOnePageCellInput(this)" style="color:#1e293b;white-space:pre-line;line-height:1.5;">\${esc(p.productSummaryText)}</td>
        </tr>
      \`).join('');
    }

    function renderSlideThumbnails() {
      const grid = document.getElementById('slidesThumbGrid');
      if (!grid) return;
      const allCards = Array.from(document.querySelectorAll('.slide-card'));
      grid.innerHTML = allCards.map((c, idx) => \`
        <div class="thumb-card \${idx === currentSlideIdx ? 'current' : ''}" onclick="goToSlide(\${idx}); closeSlideGridModal();">
          <div class="thumb-num">SLIDE \${idx + 1}</div>
          <div class="thumb-title">\${esc(c.getAttribute('data-slide-title') || 'สไลด์ที่ ' + (idx + 1))}</div>
        </div>
      \`).join('');
    }

    function openSlideGridModal() { document.getElementById('slideGridModal').classList.add('open'); }
    function closeSlideGridModal() { document.getElementById('slideGridModal').classList.remove('open'); }

    function openPhotoLightbox(src, caption) {
      document.getElementById('lightboxImgEl').src = src;
      document.getElementById('lightboxCaptionEl').textContent = caption || '';
      document.getElementById('photoLightboxModal').classList.add('open');
    }
    function closePhotoLightbox() { document.getElementById('photoLightboxModal').classList.remove('open'); }

    function toggleDeckFullscreen() {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    }

    // ==========================================
    // Inline Edit Mode & Save Updated HTML Deck
    // ==========================================
    let isEditMode = false;
    let hasUnsavedEdits = false;

    function markDeckHasEdits() {
      hasUnsavedEdits = true;
      const saveBtn = document.getElementById('btnSaveEditedHtml');
      if (saveBtn) saveBtn.style.display = 'inline-flex';
    }

    function onOnePageCellInput(el) {
      if (!el || !deckData.onePageSummary || !Array.isArray(deckData.onePageSummary.projectSummaries)) return;
      const idx = parseInt(el.getAttribute('data-onepage-idx'), 10);
      const field = el.getAttribute('data-onepage-field');
      if (!isNaN(idx) && field && deckData.onePageSummary.projectSummaries[idx]) {
        deckData.onePageSummary.projectSummaries[idx][field] = el.innerText;
        markDeckHasEdits();
      }
    }

    function initEditableElementsAndRestore() {
      if (!deckData.customTextEdits || typeof deckData.customTextEdits !== 'object') {
        deckData.customTextEdits = {};
      }
      const selectors = [
        '.cover-title',
        '.cover-subtitle',
        '.slide-title',
        '.slide-subtitle',
        '.insight-bar',
        '.sec-title',
        '.sec-text'
      ].join(', ');

      const nodes = document.querySelectorAll('#slideStage ' + selectors.split(', ').join(', #slideStage '));
      nodes.forEach((el, idx) => {
        const editId = 'edit-' + idx;
        el.setAttribute('data-edit-id', editId);
        if (Object.prototype.hasOwnProperty.call(deckData.customTextEdits, editId)) {
          el.innerText = deckData.customTextEdits[editId];
        }
        el.addEventListener('input', () => {
          deckData.customTextEdits[editId] = el.innerText;
          markDeckHasEdits();
        });
      });
    }

    function applyEditModeState(enabled) {
      isEditMode = Boolean(enabled);
      document.body.classList.toggle('edit-mode-active', isEditMode);
      const btn = document.getElementById('btnToggleEditMode');
      if (btn) {
        btn.classList.toggle('edit-active', isEditMode);
        btn.textContent = isEditMode ? '✅ เสร็จสิ้นการแก้' : '✏️ แก้ไข';
      }
      const saveBtn = document.getElementById('btnSaveEditedHtml');
      if (saveBtn) {
        saveBtn.style.display = (isEditMode || hasUnsavedEdits) ? 'inline-flex' : 'none';
      }
      document.querySelectorAll('[data-edit-id], [data-onepage-field], [data-onepage-exec-summary]').forEach(el => {
        el.contentEditable = isEditMode ? 'true' : 'false';
      });
    }

    function toggleEditMode() {
      applyEditModeState(!isEditMode);
    }

    function syncAllInlineEditsToDeckData() {
      if (!deckData.customTextEdits || typeof deckData.customTextEdits !== 'object') {
        deckData.customTextEdits = {};
      }
      document.querySelectorAll('[data-edit-id]').forEach(el => {
        const id = el.getAttribute('data-edit-id');
        if (id) deckData.customTextEdits[id] = el.innerText;
      });
      document.querySelectorAll('[data-onepage-field]').forEach(el => {
        onOnePageCellInput(el);
      });
      const execSumEl = document.querySelector('[data-onepage-exec-summary]');
      if (execSumEl && deckData.onePageSummary) {
        deckData.onePageSummary.executiveSummary = execSumEl.innerText;
      }
    }

    function saveEditedHtmlDeck() {
      syncAllInlineEditsToDeckData();

      const wasEdit = isEditMode;
      if (wasEdit) applyEditModeState(false);

      try {
        const docClone = document.documentElement.cloneNode(true);
        docClone.querySelector('body')?.classList.remove('edit-mode-active');
        const stageClone = docClone.querySelector('#slideStage');
        if (stageClone) stageClone.innerHTML = '';
        const thumbsClone = docClone.querySelector('#slidesThumbGrid');
        if (thumbsClone) thumbsClone.innerHTML = '';
        const saveBtnClone = docClone.querySelector('#btnSaveEditedHtml');
        if (saveBtnClone) saveBtnClone.style.display = 'none';
        const toggleBtnClone = docClone.querySelector('#btnToggleEditMode');
        if (toggleBtnClone) {
          toggleBtnClone.classList.remove('edit-active');
          toggleBtnClone.textContent = '✏️ แก้ไข';
        }
        const payloadEl = docClone.querySelector('#slideDeckPayload');
        if (payloadEl) {
          payloadEl.textContent = JSON.stringify(deckData).replace(new RegExp('<' + '/script', 'gi'), '<\\/' + 'script');
        }

        const fullHtml = '<!DOCTYPE html>\\n' + docClone.outerHTML;
        const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const dateStamp = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = 'Interactive_Slides_Edited_' + dateStamp + '.html';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        hasUnsavedEdits = false;
      } catch (err) {
        alert('ไม่สามารถบันทึกไฟล์ HTML ได้: ' + err.message);
      } finally {
        if (wasEdit) applyEditModeState(true);
      }
    }

    // ==========================================
    // Export Current (Edited) HTML Deck to PowerPoint (.pptx)
    // ==========================================
    function ensurePptxGenJsLoaded() {
      return new Promise((resolve, reject) => {
        if (typeof window.PptxGenJS !== 'undefined') {
          resolve(window.PptxGenJS);
          return;
        }
        const existing = document.querySelector('script[data-pptxgen-loader="1"]');
        if (existing) {
          existing.addEventListener('load', () => resolve(window.PptxGenJS));
          existing.addEventListener('error', () => reject(new Error('ไม่สามารถโหลดไลบรารี PptxGenJS จากอินเทอร์เน็ตได้')));
          return;
        }
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js';
        s.setAttribute('data-pptxgen-loader', '1');
        s.onload = () => {
          if (typeof window.PptxGenJS !== 'undefined') resolve(window.PptxGenJS);
          else reject(new Error('โหลด PptxGenJS ไม่สำเร็จ'));
        };
        s.onerror = () => reject(new Error('ไม่สามารถโหลดไลบรารี PptxGenJS ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต'));
        document.head.appendChild(s);
      });
    }

    function pptxNormalizeHex(hex, fallback) {
      const clean = String(hex || '').replace('#', '').trim();
      if (/^[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
      return fallback || '4338CA';
    }

    function pptxGetDomText(parentEl, selector, fallback) {
      if (!parentEl) return String(fallback || '').trim();
      const el = parentEl.querySelector(selector);
      if (!el) return String(fallback || '').trim();
      const txt = String(el.innerText || el.textContent || '').trim();
      return txt || String(fallback || '').trim();
    }

    function pptxAutoFitPt(text, boxWIn, boxHIn, maxPt, minPt) {
      const str = String(text || '').trim();
      if (!str) return maxPt;
      const lines = str.split(/\\r?\\n/);
      for (let pt = maxPt; pt >= minPt; pt -= 0.5) {
        const charsPerLine = Math.max(10, Math.floor((boxWIn * 72) / (pt * 0.56)));
        let totalLines = 0;
        for (let i = 0; i < lines.length; i++) {
          totalLines += Math.max(1, Math.ceil((lines[i].length || 1) / charsPerLine));
        }
        const neededHIn = (totalLines * pt * 1.38) / 72;
        if (neededHIn <= boxHIn) return pt;
      }
      return minPt;
    }

    function renderChartCfgToPngForPptx(cfg) {
      if (typeof Chart === 'undefined' || !cfg) return null;
      const canvas = document.createElement('canvas');
      canvas.width = 1400;
      canvas.height = 660;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      const whiteBgPlugin = {
        id: 'pptxWhiteBgPlugin',
        beforeDraw(chart) {
          const c = chart.ctx;
          c.save();
          c.fillStyle = '#ffffff';
          c.fillRect(0, 0, chart.width, chart.height);
          c.restore();
        }
      };

      let tempChart = null;
      try {
        if (cfg.chartType === 'bubble_portfolio') {
          tempChart = new Chart(ctx, {
            type: 'bubble',
            data: { datasets: cfg.datasets },
            plugins: [whiteBgPlugin],
            options: {
              responsive: false,
              animation: false,
              layout: { padding: { top: 18, right: 24, left: 10, bottom: 10 } },
              plugins: {
                legend: { position: 'top', labels: { font: { family: 'Tahoma', size: 15 }, boxWidth: 16 } }
              },
              scales: {
                x: {
                  min: 0,
                  suggestedMax: Math.max(4, (cfg.maxProdCount || 0) + 1),
                  title: { display: true, text: 'จำนวนกลุ่มสินค้าที่ซื้อจริง (กลุ่มสินค้า)', font: { family: 'Tahoma', size: 15, weight: 'bold' } },
                  ticks: { stepSize: 1, precision: 0, font: { family: 'Tahoma', size: 13 }, callback: v => v + ' กลุ่ม' },
                  grid: { color: '#e2e8f0' }
                },
                y: {
                  min: 0,
                  suggestedMax: 105,
                  title: { display: true, text: 'อัตราความสำเร็จ (% Realized)', font: { family: 'Tahoma', size: 15, weight: 'bold' } },
                  ticks: { font: { family: 'Tahoma', size: 13 }, callback: v => v + '%' },
                  grid: { color: '#e2e8f0' }
                }
              }
            }
          });
        } else {
          const isHorizontal = cfg.chartType === 'bar_horizontal';
          const isGroupedStacked = cfg.chartType === 'bar_grouped_stacked';
          const isStacked = cfg.chartType === 'bar_stacked' || isGroupedStacked;
          const isCombo = cfg.chartType === 'combo_monthly';

          let scalesOpt;
          if (isCombo) {
            scalesOpt = {
              x: { grid: { display: false }, ticks: { font: { family: 'Tahoma', size: 13 } } },
              y: { type: 'linear', position: 'left', ticks: { font: { family: 'Tahoma', size: 13 }, callback: v => Number(v).toLocaleString() } },
              y1: { type: 'linear', position: 'right', min: 0, suggestedMax: 100, grid: { drawOnChartArea: false }, ticks: { font: { family: 'Tahoma', size: 13 }, color: '#d97706', callback: v => v + '%' } }
            };
          } else if (isHorizontal) {
            scalesOpt = {
              x: { stacked: isStacked, ticks: { font: { family: 'Tahoma', size: 13 }, callback: v => Number(v).toLocaleString() } },
              y: { stacked: isStacked, ticks: { font: { family: 'Tahoma', size: 13 } } }
            };
          } else {
            scalesOpt = {
              x: { stacked: isStacked, ticks: { font: { family: 'Tahoma', size: 13 } } },
              y: { stacked: isStacked, ticks: { font: { family: 'Tahoma', size: 13 }, callback: v => Number(v).toLocaleString() } }
            };
          }

          const groupedMonthLabelPlugin = {
            id: 'pptxGroupedMonthLabel',
            afterDatasetsDraw(chart) {
              if (!isGroupedStacked) return;
              const c = chart.ctx;
              const topByBar = new Map();
              chart.data.datasets.forEach((ds, dsIdx) => {
                const meta = chart.getDatasetMeta(dsIdx);
                if (!meta || meta.hidden) return;
                meta.data.forEach((barEl, dataIdx) => {
                  const val = Number(ds.data[dataIdx] || 0);
                  if (val <= 0) return;
                  const key = dataIdx + '||' + ds.stack;
                  const prev = topByBar.get(key);
                  if (!prev || barEl.y < prev.y) {
                    topByBar.set(key, { x: barEl.x, y: barEl.y, label: ds.monthLabel || ds.stack });
                  }
                });
              });
              c.save();
              c.font = 'bold 12px Tahoma, sans-serif';
              c.fillStyle = '#475569';
              c.textAlign = 'center';
              c.textBaseline = 'bottom';
              topByBar.forEach(info => c.fillText(info.label, info.x, info.y - 4));
              c.restore();
            }
          };

          const pluginsArr = [whiteBgPlugin];
          if (isGroupedStacked) pluginsArr.push(groupedMonthLabelPlugin);

          tempChart = new Chart(ctx, {
            type: 'bar',
            data: { labels: cfg.labels, datasets: cfg.datasets },
            plugins: pluginsArr,
            options: {
              indexAxis: isHorizontal ? 'y' : 'x',
              responsive: false,
              animation: false,
              layout: { padding: { top: isGroupedStacked ? 26 : 12, right: 16, left: 8, bottom: 8 } },
              plugins: {
                legend: {
                  position: 'top',
                  labels: {
                    font: { family: 'Tahoma', size: 14 },
                    boxWidth: 16,
                    filter: isGroupedStacked
                      ? (item, data) => data.datasets.findIndex(d => d.label === item.text) === item.datasetIndex
                      : undefined
                  }
                }
              },
              scales: scalesOpt
            }
          });
        }
        return canvas.toDataURL('image/png', 1.0);
      } catch (err) {
        console.warn('Offscreen chart render failed:', cfg.id, err);
        return null;
      } finally {
        if (tempChart) {
          try { tempChart.destroy(); } catch (e) {}
        }
      }
    }

    async function exportDeckToPptx() {
      syncAllInlineEditsToDeckData();
      const pptxBtns = Array.from(document.querySelectorAll('.pptx-btn'));
      const origLabels = pptxBtns.map(b => b.textContent);
      pptxBtns.forEach(b => {
        b.disabled = true;
        b.textContent = '⏳ กำลังสร้าง PPTX...';
      });

      const wasEdit = isEditMode;
      if (wasEdit) applyEditModeState(false);

      try {
        await ensurePptxGenJsLoaded();
        const T = {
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
          sky: '0284C7',
          emerald: '059669',
          emeraldLight: 'ECFDF5',
          teal: '0F766E',
          tealLight: 'F0FDFA',
          amber: 'D97706',
          amberLight: 'FFFBEB',
          rose: 'E11D48',
          roseLight: 'FFF1F2',
          cyanAccent: '38BDF8',
          font: 'Tahoma'
        };

        const pptx = new window.PptxGenJS();
        pptx.layout = 'LAYOUT_WIDE';
        pptx.author = 'Sales & Cross-sell Analytics Dashboard';
        pptx.company = 'Executive Sales Team';
        pptx.title = deckData.title || 'Sales Presentation';

        let pageCounter = 0;

        function addExecHeader(slide, badgeText, badgeHex, titleText, subText, rightPill) {
          slide.background = { color: T.canvasBg };
          slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.96, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
          slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.08, h: 0.96, fill: { color: badgeHex } });

          const badgeW = Math.min(2.35, Math.max(1.45, String(badgeText || '').length * 0.095 + 0.35));
          slide.addShape(pptx.ShapeType.roundRect, { x: 0.3, y: 0.24, w: badgeW, h: 0.34, rectRadius: 0.06, fill: { color: badgeHex }, line: { color: badgeHex, pt: 0 } });
          slide.addText(String(badgeText || ''), { x: 0.3, y: 0.24, w: badgeW, h: 0.34, fontFace: T.font, fontSize: 9.5, bold: true, color: T.white, align: 'center', valign: 'middle' });

          const titleX = 0.3 + badgeW + 0.16;
          const titleW = rightPill ? (13.333 - titleX - 2.35) : (13.333 - titleX - 0.35);
          slide.addText(String(titleText || ''), { x: titleX, y: 0.12, w: titleW, h: 0.42, fontFace: T.font, fontSize: 16, bold: true, color: T.navy, valign: 'middle', shrinkText: true });
          slide.addText(String(subText || ''), { x: titleX, y: 0.54, w: titleW, h: 0.3, fontFace: T.font, fontSize: 9.5, color: T.slate500, valign: 'middle', shrinkText: true });

          if (rightPill) {
            slide.addShape(pptx.ShapeType.roundRect, {
              x: 11.15, y: 0.25, w: 1.88, h: 0.42, rectRadius: 0.08,
              fill: { color: rightPill.bg }, line: { color: rightPill.border, pt: 1 }
            });
            slide.addText(rightPill.text, {
              x: 11.15, y: 0.25, w: 1.88, h: 0.42,
              fontFace: T.font, fontSize: 9.5, bold: true, color: rightPill.color, align: 'center', valign: 'middle'
            });
          }
        }

        function addExecFooter(slide, label) {
          pageCounter += 1;
          slide.addShape(pptx.ShapeType.line, { x: 0.35, y: 7.12, w: 12.633, h: 0, line: { color: T.borderLight, pt: 0.75 } });
          slide.addText(String(label || 'Sales & Cross-sell Analytics'), { x: 0.35, y: 7.16, w: 9.5, h: 0.26, fontFace: T.font, fontSize: 8.5, color: T.slate400, valign: 'middle' });
          slide.addText('Slide ' + pageCounter, { x: 11.2, y: 7.16, w: 1.78, h: 0.26, fontFace: T.font, fontSize: 8.5, bold: true, color: T.slate500, align: 'right', valign: 'middle' });
        }

        function addSafePhoto(slide, dataUrl, x, y, w, h) {
          if (!dataUrl || !String(dataUrl).startsWith('data:image/')) return;
          slide.addShape(pptx.ShapeType.rect, { x: x, y: y, w: w, h: h, fill: { color: '0F172A' }, line: { color: T.borderMed, pt: 0.75 } });
          slide.addImage({ data: dataUrl, x: x + 0.02, y: y + 0.02, w: w - 0.04, h: h - 0.04, sizing: { type: 'contain', w: w - 0.04, h: h - 0.04 } });
        }

        // 1. Cover Slide
        const coverCard = document.querySelector('.slide-card[data-slide-kind="cover"]');
        const coverTitle = pptxGetDomText(coverCard, '.cover-title', deckData.title);
        const coverSub = pptxGetDomText(coverCard, '.cover-subtitle', deckData.subtitle);
        {
          const s = pptx.addSlide();
          pageCounter += 1;
          s.background = { color: T.navyDark };
          s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.16, h: 7.5, fill: { color: T.indigo } });
          s.addShape(pptx.ShapeType.rect, { x: 8.85, y: 0, w: 4.483, h: 7.5, fill: { color: '111C33' }, line: { color: '1E293B', pt: 0.75 } });

          s.addText('EXECUTIVE SALES PRESENTATION', { x: 0.75, y: 1.45, w: 7.6, h: 0.35, fontFace: T.font, fontSize: 11, bold: true, color: T.cyanAccent, charSpacing: 2 });
          s.addText(coverTitle, { x: 0.75, y: 1.95, w: 7.7, h: 2.1, fontFace: T.font, fontSize: 28, bold: true, color: T.white, valign: 'top', shrinkText: true });
          s.addShape(pptx.ShapeType.rect, { x: 0.75, y: 4.18, w: 1.4, h: 0.07, fill: { color: T.cyanAccent } });
          s.addText(coverSub, { x: 0.75, y: 4.42, w: 7.6, h: 1.35, fontFace: T.font, fontSize: 13.5, color: 'CBD5E1', valign: 'top', shrinkText: true });

          const meta = deckData.meta || {};
          const metaItems = [
            { label: 'ขอบเขตโครงการ', val: meta.projLabel || '-', color: T.white },
            { label: 'หน่วยแสดงผลข้อมูล', val: meta.unitLabel || '-', color: '34D399' },
            { label: 'วันที่จัดทำรายงาน', val: meta.dateLabel || '-', color: T.white }
          ];
          metaItems.forEach((mItem, idx) => {
            const my = 1.65 + idx * 1.45;
            s.addText(mItem.label, { x: 9.25, y: my, w: 3.6, h: 0.28, fontFace: T.font, fontSize: 10, bold: true, color: T.slate400 });
            s.addText(String(mItem.val), { x: 9.25, y: my + 0.3, w: 3.6, h: 0.85, fontFace: T.font, fontSize: 14, bold: true, color: mItem.color, valign: 'top', shrinkText: true });
          });
          s.addText('Exported from Interactive HTML Report', { x: 9.25, y: 6.78, w: 3.6, h: 0.3, fontFace: T.font, fontSize: 9, color: T.slate500 });
        }

        // 2. KPI & Top Projects Slide
        if (deckData.needsAnalyticsSlides && deckData.kpiStats) {
          const kpiCard = document.querySelector('.slide-card[data-slide-kind="kpi"]');
          const st = deckData.kpiStats;
          const u = deckData.unitText || '';
          const s = pptx.addSlide();
          addExecHeader(
            s, 'EXECUTIVE KPI', T.indigo,
            pptxGetDomText(kpiCard, '.slide-title', 'สรุปตัวชี้วัดยอดขายและโอกาสทางธุรกิจ (' + (deckData.meta?.projLabel || '') + ')'),
            pptxGetDomText(kpiCard, '.slide-subtitle', 'ข้อมูล ณ วันที่ ' + (deckData.meta?.dateLabel || ''))
          );

          const kpis = [
            { label: 'มูลค่าโอกาสรวม (' + u + ')', val: fmtNum(st.totalRopp), sub: 'Total Opportunity (Ropp)', color: T.blue },
            { label: 'ยอดขายจริงรวม (' + u + ')', val: fmtNum(st.totalAct), sub: 'Total Actual Sales', color: T.emerald },
            { label: 'อัตราความสำเร็จ (Realized)', val: String(st.realizeRate || '0') + '%', sub: 'Actual / Opportunity', color: T.indigo },
            { label: 'โครงการ Cross-sell', val: String(st.crossSellCount || 0) + ' โครงการ', sub: 'ซื้อจริงมากกว่า 1 กลุ่ม', color: T.amber },
            { label: 'Actual หาย > 2 เดือน', val: String(st.inactiveCount || 0) + ' รายการ', sub: 'อดีต: ' + fmtNum(st.inactiveRev) + ' ' + u, color: T.rose }
          ];
          const cardW = 2.42;
          const gapX = 0.13;
          kpis.forEach((k, i) => {
            const cx = 0.35 + i * (cardW + gapX);
            s.addShape(pptx.ShapeType.roundRect, { x: cx, y: 1.12, w: cardW, h: 1.18, rectRadius: 0.08, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
            s.addShape(pptx.ShapeType.rect, { x: cx, y: 1.12, w: cardW, h: 0.06, fill: { color: k.color } });
            s.addText(k.label, { x: cx + 0.1, y: 1.22, w: cardW - 0.2, h: 0.28, fontFace: T.font, fontSize: 8.5, bold: true, color: T.slate500, shrinkText: true });
            s.addText(k.val, { x: cx + 0.1, y: 1.5, w: cardW - 0.2, h: 0.44, fontFace: T.font, fontSize: 16, bold: true, color: k.color, shrinkText: true });
            s.addText(k.sub, { x: cx + 0.1, y: 1.95, w: cardW - 0.2, h: 0.26, fontFace: T.font, fontSize: 8, color: T.slate400, shrinkText: true });
          });

          const projs = [...(st.filteredProjects || [])].sort((a, b) => (b.totalRopp || 0) - (a.totalRopp || 0)).slice(0, 10);
          const rows = [[
            { text: 'รหัสโครงการ', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 9 } },
            { text: 'ชื่อโครงการ', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 9 } },
            { text: 'สินค้าที่เกิด Actual แล้ว', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 9 } },
            { text: 'ยอดโอกาส (' + u + ')', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 9, align: 'right' } },
            { text: 'ยอดจริง (' + u + ')', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 9, align: 'right' } },
            { text: '% Realized', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 9, align: 'center' } }
          ]];
          projs.forEach((p, idx) => {
            const bg = idx % 2 === 1 ? 'F8FAFC' : T.white;
            const bought = (p.boughtProducts && p.boughtProducts.length > 0) ? p.boughtProducts.join(', ') : '-';
            const rateStr = p.totalRopp > 0 ? (Number(p.rate || 0).toFixed(1) + '%') : (p.totalAct > 0 ? '100%+' : '0.0%');
            rows.push([
              { text: String(p.id || '-'), options: { fill: { color: bg }, color: T.slate500, fontSize: 8.5 } },
              { text: String(p.name || '-'), options: { fill: { color: bg }, color: T.navy, bold: true, fontSize: 8.5 } },
              { text: bought, options: { fill: { color: bg }, color: T.slate600, fontSize: 8 } },
              { text: fmtNum(p.totalRopp), options: { fill: { color: bg }, color: T.blue, align: 'right', fontSize: 8.5 } },
              { text: fmtNum(p.totalAct), options: { fill: { color: bg }, color: T.emerald, bold: true, align: 'right', fontSize: 8.5 } },
              { text: rateStr, options: { fill: { color: bg }, color: T.indigo, bold: true, align: 'center', fontSize: 8.5 } }
            ]);
          });
          s.addTable(rows, {
            x: 0.35, y: 2.48, w: 12.633,
            colW: [1.35, 3.05, 3.633, 1.65, 1.65, 1.3],
            fontFace: T.font, border: { pt: 0.5, color: T.borderLight },
            valign: 'middle', margin: [3, 5, 3, 5]
          });
          addExecFooter(s, 'Executive KPI & Top Projects');
        }

        // 2.5 Project Location Map Slide
        if (deckData.needsAnalyticsSlides && deckData.mapData && Array.isArray(deckData.mapData.points) && deckData.mapData.points.length > 0) {
          const mapCard = document.querySelector('.slide-card[data-slide-kind="map"]');
          const md = deckData.mapData;
          const s = pptx.addSlide();
          addExecHeader(
            s, 'PROJECT MAP', T.teal,
            pptxGetDomText(mapCard, '.slide-title', 'แผนที่ตำแหน่งและสถานะโครงการ'),
            pptxGetDomText(mapCard, '.slide-subtitle', 'แผนที่ตำแหน่งโครงการและสถานะยอดขาย')
          );

          let contentY = 1.12;
          const mapInsight = pptxGetDomText(mapCard, '.insight-bar', md.insightText ? ('🗺️ KEY INSIGHT: ' + md.insightText) : '');
          if (mapInsight) {
            s.addShape(pptx.ShapeType.roundRect, { x: 0.35, y: contentY, w: 12.633, h: 0.44, rectRadius: 0.06, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
            s.addShape(pptx.ShapeType.rect, { x: 0.35, y: contentY, w: 0.08, h: 0.44, fill: { color: T.teal } });
            s.addText(mapInsight, { x: 0.52, y: contentY + 0.02, w: 12.35, h: 0.4, fontFace: T.font, fontSize: 9.5, color: T.slate800, valign: 'middle', shrinkText: true });
            contentY += 0.54;
          }

          const boxH = 7.02 - contentY;
          const mapImgUrl = (slideMapLayerMode === 'satellite' && md.satelliteImageDataUrl)
            ? md.satelliteImageDataUrl
            : (md.streetImageDataUrl || md.satelliteImageDataUrl || '');

          if (mapImgUrl && mapImgUrl.startsWith('data:image/')) {
            s.addShape(pptx.ShapeType.rect, { x: 0.35, y: contentY, w: 8.55, h: boxH, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
            s.addImage({ data: mapImgUrl, x: 0.38, y: contentY + 0.03, w: 8.49, h: boxH - 0.06, sizing: { type: 'contain', w: 8.49, h: boxH - 0.06 } });
          }

          // Right summary panel
          s.addShape(pptx.ShapeType.roundRect, { x: 9.05, y: contentY, w: 3.933, h: boxH, rectRadius: 0.08, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
          s.addText('สรุปสถานะโครงการบนแผนที่', { x: 9.2, y: contentY + 0.12, w: 3.65, h: 0.32, fontFace: T.font, fontSize: 11, bold: true, color: T.navy });
          const counts = md.counts || {};
          const legendLines = [
            '🟢 ผลงานดี / ขยายผล: ' + (counts.star || 0) + ' โครงการ',
            '🟡 เร่งปิดการขาย: ' + (counts.push || 0) + ' โครงการ',
            '🔵 ติดตามทั่วไป: ' + (counts.monitor ?? counts.risk ?? 0) + ' โครงการ'
          ].join('\\n');
          s.addText(legendLines, { x: 9.2, y: contentY + 0.48, w: 3.65, h: 0.85, fontFace: T.font, fontSize: 9.5, color: T.slate800, lineSpacingMultiple: 1.25 });

          const uMap = md.unitSuffix || deckData.unitText || '';
          const topPts = md.points.slice(0, 8);
          const ptRows = [[
            { text: 'โครงการ', options: { bold: true, color: T.white, fill: { color: T.teal }, fontSize: 8.5 } },
            { text: 'Ropp / Act (' + uMap + ')', options: { bold: true, color: T.white, fill: { color: T.teal }, fontSize: 8, align: 'right' } }
          ]];
          topPts.forEach((pt, idx) => {
            const bg = idx % 2 === 1 ? 'F8FAFC' : T.white;
            ptRows.push([
              { text: String(pt.name || '-').slice(0, 26), options: { fill: { color: bg }, color: T.navy, bold: true, fontSize: 8 } },
              { text: fmtNum(pt.ropp) + ' / ' + fmtNum(pt.act), options: { fill: { color: bg }, color: T.slate600, fontSize: 8, align: 'right' } }
            ]);
          });
          s.addTable(ptRows, {
            x: 9.18, y: contentY + 1.42, w: 3.68,
            colW: [2.13, 1.55], fontFace: T.font,
            border: { pt: 0.5, color: T.borderLight }, valign: 'middle', margin: [2, 4, 2, 4]
          });
          addExecFooter(s, 'Project Location Map');
        }

        // 3. Chart Slides
        if (deckData.needsAnalyticsSlides && Array.isArray(deckData.charts)) {
          for (let ci = 0; ci < deckData.charts.length; ci++) {
            const c = deckData.charts[ci];
            const chartCard = document.querySelector('.slide-card[data-chart-id="' + c.id + '"]');
            const s = pptx.addSlide();
            const badgeHex = pptxNormalizeHex(c.badgeColor, T.indigo);
            addExecHeader(
              s, c.badge || 'ANALYTICS', badgeHex,
              pptxGetDomText(chartCard, '.slide-title', c.title),
              pptxGetDomText(chartCard, '.slide-subtitle', c.subtitle)
            );

            let cy = 1.12;
            const insightText = pptxGetDomText(chartCard, '.insight-bar', c.insight ? ('💡 KEY INSIGHT: ' + c.insight) : '');
            if (insightText) {
              s.addShape(pptx.ShapeType.roundRect, { x: 0.35, y: cy, w: 12.633, h: 0.48, rectRadius: 0.06, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
              s.addShape(pptx.ShapeType.rect, { x: 0.35, y: cy, w: 0.08, h: 0.48, fill: { color: badgeHex } });
              s.addText(insightText, { x: 0.52, y: cy + 0.02, w: 12.35, h: 0.44, fontFace: T.font, fontSize: 9.5, color: T.slate800, valign: 'middle', shrinkText: true });
              cy += 0.58;
            }

            const chartH = 7.02 - cy;
            s.addShape(pptx.ShapeType.roundRect, { x: 0.35, y: cy, w: 12.633, h: chartH, rectRadius: 0.08, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });

            const chartPng = renderChartCfgToPngForPptx(c);
            if (chartPng) {
              s.addImage({ data: chartPng, x: 0.45, y: cy + 0.08, w: 12.433, h: chartH - 0.16, sizing: { type: 'contain', w: 12.433, h: chartH - 0.16 } });
            } else {
              s.addText('ไม่สามารถเรนเดอร์ภาพกราฟได้ (กรุณาตรวจสอบการเชื่อมต่อ Chart.js)', { x: 0.5, y: cy + 1.5, w: 12.3, h: 0.5, fontFace: T.font, fontSize: 12, color: T.slate400, align: 'center' });
            }
            addExecFooter(s, (c.badge || 'Chart') + ' — Analytics');
          }
        }

        // 4. Forecast Matrix Slides
        if (deckData.needsAnalyticsSlides && deckData.matrixData && Array.isArray(deckData.matrixData.projects) && deckData.matrixData.projects.length > 0) {
          const matCard = document.querySelector('.slide-card[data-slide-kind="matrix"]');
          const m = deckData.matrixData;
          const mu = deckData.matrixUnitText || '';
          const baseTitle = pptxGetDomText(matCard, '.slide-title', 'ตารางคาดการณ์ยอดขายล่วงหน้า — เดือน ' + m.monthName + ' (' + mu + ')');
          const baseSub = pptxGetDomText(matCard, '.slide-subtitle', 'โครงการ × กลุ่มสินค้า (' + m.projects.length + ' โครงการ)');

          const maxProdCols = 8;
          const topProds = m.products.slice(0, maxProdCols);
          const extraProds = m.products.slice(maxProdCols);
          const hasExtra = extraProds.length > 0;
          const rowsPerSlide = 12;
          const totalChunks = Math.ceil(m.projects.length / rowsPerSlide);

          for (let ch = 0; ch < totalChunks; ch++) {
            const s = pptx.addSlide();
            const chunkTitle = totalChunks > 1 ? (baseTitle + ' (' + (ch + 1) + '/' + totalChunks + ')') : baseTitle;
            addExecHeader(s, 'FORECAST MATRIX', T.indigo, chunkTitle, baseSub);

            const sliceProjs = m.projects.slice(ch * rowsPerSlide, (ch + 1) * rowsPerSlide);
            const hdrRow = [
              { text: 'โครงการ', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 8.5 } },
              { text: 'รวม (' + mu + ')', options: { bold: true, color: T.white, fill: { color: '312E81' }, fontSize: 8.5, align: 'right' } }
            ];
            topProds.forEach(pr => hdrRow.push({ text: String(pr).slice(0, 14), options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 8, align: 'right' } }));
            if (hasExtra) hdrRow.push({ text: 'อื่นๆ (' + extraProds.length + ')', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 8, align: 'right' } });

            const tblRows = [hdrRow];
            sliceProjs.forEach((p, rIdx) => {
              const bg = rIdx % 2 === 1 ? 'F8FAFC' : T.white;
              const row = [
                { text: String(p.name || '-').slice(0, 30), options: { fill: { color: bg }, color: T.navy, bold: true, fontSize: 8 } },
                { text: fmtNum(p.total), options: { fill: { color: T.indigoLight }, color: T.indigo, bold: true, fontSize: 8, align: 'right' } }
              ];
              topProds.forEach(pr => {
                const v = (m.matrix[p.key] && m.matrix[p.key][pr]) || 0;
                row.push({ text: v > 0 ? fmtNum(v) : '-', options: { fill: { color: bg }, color: v > 0 ? T.slate800 : T.slate400, fontSize: 8, align: 'right' } });
              });
              if (hasExtra) {
                let sumExtra = 0;
                extraProds.forEach(pr => { sumExtra += Number((m.matrix[p.key] && m.matrix[p.key][pr]) || 0); });
                row.push({ text: sumExtra > 0 ? fmtNum(sumExtra) : '-', options: { fill: { color: bg }, color: sumExtra > 0 ? T.slate800 : T.slate400, fontSize: 8, align: 'right' } });
              }
              tblRows.push(row);
            });

            if (ch === totalChunks - 1) {
              const sumRow = [
                { text: 'รวมทั้งสิ้น', options: { bold: true, fill: { color: T.borderLight }, color: T.navy, fontSize: 8.5 } },
                { text: fmtNum(m.grandTotal), options: { bold: true, fill: { color: T.borderLight }, color: T.indigo, fontSize: 8.5, align: 'right' } }
              ];
              topProds.forEach(pr => sumRow.push({ text: fmtNum(m.productTotals[pr] || 0), options: { bold: true, fill: { color: T.borderLight }, color: T.navy, fontSize: 8, align: 'right' } }));
              if (hasExtra) {
                let extraGrand = 0;
                extraProds.forEach(pr => { extraGrand += Number(m.productTotals[pr] || 0); });
                sumRow.push({ text: fmtNum(extraGrand), options: { bold: true, fill: { color: T.borderLight }, color: T.navy, fontSize: 8, align: 'right' } });
              }
              tblRows.push(sumRow);
            }

            const numDynCols = topProds.length + (hasExtra ? 1 : 0);
            const dynColW = numDynCols > 0 ? (12.633 - 2.65 - 1.25) / numDynCols : 1.0;
            const colWidths = [2.65, 1.25];
            for (let k = 0; k < numDynCols; k++) colWidths.push(dynColW);

            s.addTable(tblRows, {
              x: 0.35, y: 1.15, w: 12.633,
              colW: colWidths, fontFace: T.font,
              border: { pt: 0.5, color: T.borderLight }, valign: 'middle', margin: [3, 4, 3, 4]
            });
            addExecFooter(s, 'Forecast Matrix — ' + m.monthName);
          }
        }

        // 5. Site Visit Executive One-Page Summary Slide
        if (deckData.needsSiteSlides && deckData.onePageSummary) {
          const opCard = document.querySelector('.slide-card[data-slide-kind="onepage"]');
          const op = deckData.onePageSummary;
          const s = pptx.addSlide();
          addExecHeader(
            s, 'EXECUTIVE ONE-PAGE', T.sky,
            pptxGetDomText(opCard, '.slide-title', 'สรุปภาพรวมการเข้าเยี่ยมหน้างาน (Site Visit Summary)'),
            pptxGetDomText(opCard, '.slide-subtitle', 'ขอบเขต: ' + (deckData.meta?.projLabel || ''))
          );

          // 3 KPI cards
          const opKpis = [
            { label: 'โครงการที่เข้าดูแล (On-board)', val: String(op.totalProjects || 0) + ' โครงการ', color: T.sky },
            { label: 'กลุ่มสินค้า SCG ที่มียอดขายจริง', val: String(op.soldScgProductCount || 0) + ' กลุ่มสินค้า', color: T.emerald },
            { label: 'จำนวนการเข้า Site ให้บริการ', val: String(op.totalVisits || 0) + ' ครั้ง', color: T.indigo }
          ];
          opKpis.forEach((k, i) => {
            const cx = 0.35 + i * (4.11 + 0.15);
            s.addShape(pptx.ShapeType.roundRect, { x: cx, y: 1.08, w: 4.11, h: 0.82, rectRadius: 0.07, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
            s.addShape(pptx.ShapeType.rect, { x: cx, y: 1.08, w: 0.08, h: 0.82, fill: { color: k.color } });
            s.addText(k.label, { x: cx + 0.18, y: 1.14, w: 3.85, h: 0.25, fontFace: T.font, fontSize: 8.5, bold: true, color: T.slate500 });
            s.addText(k.val, { x: cx + 0.18, y: 1.4, w: 3.85, h: 0.42, fontFace: T.font, fontSize: 16, bold: true, color: k.color });
          });

          let bodyY = 2.02;
          const execSummaryText = String(op.executiveSummary || '').trim();
          if (execSummaryText) {
            const sumH = 0.72;
            const sumPt = pptxAutoFitPt(execSummaryText, 12.2, sumH - 0.1, 9.5, 7.5);
            s.addShape(pptx.ShapeType.roundRect, { x: 0.35, y: bodyY, w: 12.633, h: sumH, rectRadius: 0.07, fill: { color: T.indigoLight }, line: { color: 'C7D2FE', pt: 0.75 } });
            s.addShape(pptx.ShapeType.rect, { x: 0.35, y: bodyY, w: 0.08, h: sumH, fill: { color: T.indigo } });
            s.addText([
              { text: '✨ AI Executive Summary: ', options: { bold: true, color: T.indigo } },
              { text: execSummaryText, options: { color: T.slate800 } }
            ], { x: 0.5, y: bodyY + 0.05, w: 12.38, h: sumH - 0.1, fontFace: T.font, fontSize: sumPt, valign: 'middle', shrinkText: true });
            bodyY += sumH + 0.1;
          }

          const hasGallery = Array.isArray(op.galleryPhotos) && op.galleryPhotos.length > 0;
          const tblW = hasGallery ? 8.95 : 12.633;
          const summaries = (op.projectSummaries || []).slice(0, 12);
          const rowFontPt = summaries.length > 8 ? 7.5 : (summaries.length > 5 ? 8 : 8.5);
          const opRows = [[
            { text: 'โครงการ', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 8.5 } },
            { text: 'สินค้าที่เกี่ยวข้อง', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 8.5 } },
            { text: 'สรุปสาระสำคัญของแต่ละสินค้า', options: { bold: true, color: T.white, fill: { color: T.navy }, fontSize: 8.5 } }
          ]];
          summaries.forEach((p, idx) => {
            const bg = idx % 2 === 1 ? 'F8FAFC' : T.white;
            const pLabel = String(p.projectName || '-') + (p.projectId && p.projectId !== '-' ? ('\\n(' + p.projectId + ')') : '');
            opRows.push([
              { text: pLabel, options: { fill: { color: bg }, color: T.navy, bold: true, fontSize: rowFontPt } },
              { text: String(p.productsText || '-'), options: { fill: { color: T.tealLight }, color: T.teal, bold: true, fontSize: rowFontPt } },
              { text: String(p.productSummaryText || '-'), options: { fill: { color: bg }, color: T.slate800, fontSize: rowFontPt } }
            ]);
          });
          s.addTable(opRows, {
            x: 0.35, y: bodyY, w: tblW,
            colW: [tblW * 0.24, tblW * 0.24, tblW * 0.52],
            fontFace: T.font, border: { pt: 0.5, color: T.borderLight }, valign: 'top', margin: [3, 4, 3, 4]
          });

          if (hasGallery) {
            const gx = 9.45;
            const gw = 3.533;
            const availH = 7.02 - bodyY;
            const photos = op.galleryPhotos.slice(0, 3);
            const phH = (availH - (photos.length - 1) * 0.1) / photos.length;
            photos.forEach((ph, idx) => {
              const py = bodyY + idx * (phH + 0.1);
              addSafePhoto(s, ph.dataUrl, gx, py, gw, phH);
              s.addShape(pptx.ShapeType.rect, { x: gx, y: py + phH - 0.28, w: gw, h: 0.28, fill: { color: T.navy, transparency: 18 } });
              s.addText((idx + 1) + '. ' + String(ph.projectName || 'หน้างาน').slice(0, 28) + (ph.isCover ? ' ⭐' : ''), {
                x: gx + 0.08, y: py + phH - 0.28, w: gw - 0.16, h: 0.28,
                fontFace: T.font, fontSize: 8, bold: true, color: T.white, valign: 'middle', shrinkText: true
              });
            });
          }
          addExecFooter(s, 'Executive Site Visit One-Page Summary');
        }

        // 6. Individual Site Visit Slides
        if (deckData.needsSiteSlides && Array.isArray(deckData.visits)) {
          deckData.visits.forEach((v, idx) => {
            const visitCard = document.querySelector('.slide-card[data-slide-kind="sitevisit"][data-visit-idx="' + idx + '"]');
            const s = pptx.addSlide();
            const riskNorm = String(v.riskLevel || 'Low').includes('High') ? 'High' : String(v.riskLevel || 'Low').includes('Med') ? 'Medium' : 'Low';
            const riskPill = riskNorm === 'High'
              ? { text: 'วิกฤต (High Risk)', bg: T.roseLight, border: 'FECDD3', color: T.rose }
              : riskNorm === 'Medium'
                ? { text: 'เฝ้าระวัง (Medium Risk)', bg: T.amberLight, border: 'FDE68A', color: T.amber }
                : { text: 'ปกติ (Low Risk)', bg: T.emeraldLight, border: 'A7F3D0', color: T.emerald };

            const fallbackTitle = String(v.projectName || 'ไม่ระบุชื่อโครงการ') + (v.projectId && v.projectId !== '-' ? (' (' + v.projectId + ')') : '');
            const fallbackSub = 'ผู้รับเหมา: ' + (v.contractor || '-') + ' • วันที่เข้าตรวจ: ' + (v.visitDate || '-');
            addExecHeader(
              s, 'SITE REPORT #' + (idx + 1), T.sky,
              pptxGetDomText(visitCard, '.slide-title', fallbackTitle),
              pptxGetDomText(visitCard, '.slide-subtitle', fallbackSub),
              riskPill
            );

            let topY = 1.08;
            const miniKpiText = pptxGetDomText(visitCard, '.insight-bar', '');
            if (miniKpiText) {
              s.addShape(pptx.ShapeType.roundRect, { x: 0.35, y: topY, w: 12.633, h: 0.42, rectRadius: 0.06, fill: { color: T.indigoLight }, line: { color: 'C7D2FE', pt: 0.75 } });
              s.addShape(pptx.ShapeType.rect, { x: 0.35, y: topY, w: 0.08, h: 0.42, fill: { color: T.indigo } });
              s.addText(miniKpiText, { x: 0.5, y: topY + 0.02, w: 12.38, h: 0.38, fontFace: T.font, fontSize: 9, bold: true, color: T.indigo, valign: 'middle', shrinkText: true });
              topY += 0.5;
            }

            const secEls = visitCard ? Array.from(visitCard.querySelectorAll('.sec-card')) : [];
            const secDefaults = [
              { title: '1. ความคืบหน้า & การใช้งานสินค้า', text: v.siteProgress || '-', accent: T.slate800 },
              { title: '2. แผนเรียกสินค้า (Material Forecast)', text: v.materialForecast || '-', accent: T.indigo },
              { title: '3. ปัญหา / ความเสี่ยงหน้างาน', text: v.issuesAndRisks || '-', accent: T.rose },
              { title: '4. สิ่งที่ต้องติดตามต่อ', text: v.nextWeekActions || '-', accent: T.emerald }
            ];
            const sections = secDefaults.map((def, si) => ({
              title: secEls[si] ? pptxGetDomText(secEls[si], '.sec-title', def.title) : def.title,
              text: secEls[si] ? pptxGetDomText(secEls[si], '.sec-text', def.text) : def.text,
              accent: def.accent
            }));

            const photos = Array.isArray(v.images) ? v.images.slice(0, 6) : [];
            const hasPhotos = photos.length > 0;
            const leftW = hasPhotos ? 7.65 : 12.633;
            const availH = 7.02 - topY;
            const secGap = 0.1;
            const secH = (availH - secGap * 3) / 4;

            sections.forEach((sec, si) => {
              const sy = topY + si * (secH + secGap);
              s.addShape(pptx.ShapeType.roundRect, { x: 0.35, y: sy, w: leftW, h: secH, rectRadius: 0.07, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
              s.addShape(pptx.ShapeType.rect, { x: 0.35, y: sy, w: 0.08, h: secH, fill: { color: sec.accent } });
              s.addText(sec.title, { x: 0.52, y: sy + 0.05, w: leftW - 0.25, h: 0.24, fontFace: T.font, fontSize: 9.5, bold: true, color: sec.accent });
              const bodyPt = pptxAutoFitPt(sec.text, leftW - 0.28, secH - 0.32, 9.5, 7.5);
              s.addText(sec.text, { x: 0.52, y: sy + 0.29, w: leftW - 0.28, h: secH - 0.34, fontFace: T.font, fontSize: bodyPt, color: T.slate800, valign: 'top', shrinkText: true });
            });

            if (hasPhotos) {
              const px = 8.15;
              const pw = 4.833;
              s.addShape(pptx.ShapeType.roundRect, { x: px, y: topY, w: pw, h: availH, rectRadius: 0.07, fill: { color: T.white }, line: { color: T.borderLight, pt: 0.75 } });
              s.addText('📸 รูปถ่ายประกอบหน้างาน (' + photos.length + ' รูป)', { x: px + 0.12, y: topY + 0.08, w: pw - 0.24, h: 0.28, fontFace: T.font, fontSize: 9.5, bold: true, color: T.navy });

              const gridX = px + 0.12;
              const gridY = topY + 0.4;
              const gridW = pw - 0.24;
              const gridH = availH - 0.52;

              if (photos.length === 1) {
                addSafePhoto(s, photos[0].dataUrl, gridX, gridY, gridW, gridH);
              } else if (photos.length === 2) {
                const itemH = (gridH - 0.1) / 2;
                addSafePhoto(s, photos[0].dataUrl, gridX, gridY, gridW, itemH);
                addSafePhoto(s, photos[1].dataUrl, gridX, gridY + itemH + 0.1, gridW, itemH);
              } else {
                const cols = 2;
                const rowsCnt = Math.ceil(photos.length / cols);
                const cellW = (gridW - 0.1) / cols;
                const cellH = (gridH - (rowsCnt - 1) * 0.1) / rowsCnt;
                photos.forEach((img, pIdx) => {
                  const r = Math.floor(pIdx / cols);
                  const c = pIdx % cols;
                  addSafePhoto(s, img.dataUrl, gridX + c * (cellW + 0.1), gridY + r * (cellH + 0.1), cellW, cellH);
                });
              }
            }

            addExecFooter(s, 'Site Report — ' + String(v.projectName || ''));
          });
        }

        const dateStamp = new Date().toISOString().slice(0, 10);
        const fileName = 'Presentation_FromHTML_' + dateStamp + '.pptx';
        await pptx.writeFile({ fileName: fileName });
      } catch (err) {
        console.error('HTML-to-PPTX Export Error:', err);
        alert('ไม่สามารถสร้างไฟล์ PowerPoint ได้: ' + (err?.message || err));
      } finally {
        pptxBtns.forEach((b, i) => {
          b.disabled = false;
          b.textContent = origLabels[i] || '📊 บันทึก PowerPoint';
        });
        if (wasEdit) applyEditModeState(true);
      }
    }

    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); nextSlide(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); prevSlide(); }
      else if (e.key === 'Escape') { closeSlideGridModal(); closePhotoLightbox(); }
    });

    let touchStartX = 0;
    document.addEventListener('touchstart', (e) => { touchStartX = e.changedTouches[0].screenX; }, { passive: true });
    document.addEventListener('touchend', (e) => {
      const diff = e.changedTouches[0].screenX - touchStartX;
      if (Math.abs(diff) > 55) {
        if (diff < 0) nextSlide();
        else prevSlide();
      }
    }, { passive: true });

    window.addEventListener('DOMContentLoaded', buildAllSlides);
  </script>
</body>
</html>`;
}

window.openHtmlSlideExportModal = openHtmlSlideExportModal;
window.executeInteractiveHtmlSlideExport = executeInteractiveHtmlSlideExport;