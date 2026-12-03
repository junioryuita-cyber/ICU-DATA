import React, { useState, useMemo } from 'react';
import {
  DailyMedicationRecord,
  DailyEmergencyCartRecord,
  DailyEmergencyBoxRecord,
  THAI_MONTHS,
  THAI_YEARS,
  ICU_SHIFTS,
  ShiftType,
  ICU_MEDICATION_CATALOG,
  EMERGENCY_CART_CATALOG,
  EMERGENCY_BOX_CATALOG,
  MedicationItemRecord,
} from '../types/icu';
import { getDaysInMonth, checkExpiryAlert } from '../services/icuService';
import {
  Table,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FileSpreadsheet,
  Printer,
  Search,
  Filter,
  CheckSquare,
  ShieldCheck,
  Package,
  Ambulance,
  Briefcase,
  Pill,
} from 'lucide-react';

interface DashboardSuppliesProps {
  selectedYearCE: number;
  selectedMonth: number;
  medRecords: Record<number, DailyMedicationRecord>;
  cartRecords: Record<number, DailyEmergencyCartRecord>;
  boxRecords: Record<number, DailyEmergencyBoxRecord>;
  onSelectDayForEdit?: (day: number, tabId: string) => void;
  onOpenPrintModal: () => void;
}

export const DashboardSupplies: React.FC<DashboardSuppliesProps> = ({
  selectedYearCE,
  selectedMonth,
  medRecords,
  cartRecords,
  boxRecords,
  onOpenPrintModal,
}) => {
  const daysInMonth = getDaysInMonth(selectedYearCE, selectedMonth);
  const thaiYear = THAI_YEARS.find((y) => y.ceYear === selectedYearCE)?.thaiYear || selectedYearCE + 543;
  const monthObj = THAI_MONTHS.find((m) => m.value === selectedMonth) || THAI_MONTHS[0];

  const [activeFilter, setActiveFilter] = useState<'all' | 'med' | 'cart' | 'box'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Calculate Monthly Metrics
  const metrics = useMemo(() => {
    let totalCartShiftsPossible = daysInMonth * 3; // morning, afternoon, night for cart
    let medCompletedDays = 0;
    let cartCompletedShifts = 0;
    let boxCompletedDays = 0;
    let lowStockCount = 0;
    let expiringItemsCount = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const med = medRecords[d];
      const cart = cartRecords[d];
      const box = boxRecords[d];

      // Med check (Morning shift 08.30-16.30)
      const morningMed = med?.shifts?.morning;
      if (morningMed?.isComplete) {
        medCompletedDays++;
        if (morningMed.items) {
          (Object.values(morningMed.items) as MedicationItemRecord[]).forEach((item) => {
            if (item.remainingCount !== null && item.remainingCount < item.targetCount) {
              lowStockCount++;
            }
          });
        }
      }

      // Cart checks across 3 shifts (45 items, expiry check in morning shift)
      (['morning', 'afternoon', 'night'] as ShiftType[]).forEach((sh) => {
        const cShift = cart?.shifts?.[sh];
        if (cShift?.isComplete) {
          cartCompletedShifts++;
          if (cShift.items) {
            EMERGENCY_CART_CATALOG.forEach((def) => {
              const item = cShift.items?.[def.id];
              if (item && item.remainingCount !== null && item.remainingCount < def.targetCount) {
                lowStockCount++;
              }
              if (sh === 'morning' && item?.expiryDate) {
                const exp = checkExpiryAlert(item.expiryDate);
                if (exp.status === 'warning_3months' || exp.status === 'expired') {
                  expiringItemsCount++;
                }
              }
            });
          }
        }
      });

      // Med morning expiry check
      if (morningMed?.items) {
        ICU_MEDICATION_CATALOG.forEach((def) => {
          const item = morningMed.items?.[def.id];
          if (item?.expiryDate) {
            const exp = checkExpiryAlert(item.expiryDate);
            if (exp.status === 'warning_3months' || exp.status === 'expired') {
              expiringItemsCount++;
            }
          }
        });
      }

      // Box check (Night shift stock + Morning shift expiry)
      if (box?.nightShift?.isComplete) {
        boxCompletedDays++;
        if (box.nightShift.items) {
          EMERGENCY_BOX_CATALOG.forEach((def) => {
            const item = box.nightShift?.items?.[def.id];
            if (item && item.remainingCount !== null && item.remainingCount < def.targetCount) {
              lowStockCount++;
            }
          });
        }
      }
      const boxExpiryItems = box?.morningShift?.items || box?.nightShift?.items;
      if (boxExpiryItems) {
        EMERGENCY_BOX_CATALOG.forEach((def) => {
          const item = boxExpiryItems[def.id];
          if (item?.expiryDate) {
            const exp = checkExpiryAlert(item.expiryDate);
            if (exp.status === 'warning_3months' || exp.status === 'expired') {
              expiringItemsCount++;
            }
          }
        });
      }
    }

    const totalTasks = daysInMonth + totalCartShiftsPossible + daysInMonth;
    const completedTasks = medCompletedDays + cartCompletedShifts + boxCompletedDays;
    const overallRate = Math.round((completedTasks / totalTasks) * 100);

    return {
      daysInMonth,
      medCompletedDays,
      cartCompletedShifts,
      totalCartShiftsPossible,
      boxCompletedDays,
      lowStockCount,
      expiringItemsCount,
      overallRate: isNaN(overallRate) ? 0 : overallRate,
    };
  }, [daysInMonth, medRecords, cartRecords, boxRecords]);

  // Export to CSV
  const handleExportCSV = () => {
    const rows = [
      ['ICU-DATA สรุปยา 29 รายการ รถ Emergency และ Emergency Box ประจำเดือน', `${monthObj.name} พ.ศ. ${thaiYear}`],
      ['วันที่', 'เวร', 'งาน', 'รายการ', 'เกณฑ์', 'คงเหลือ', 'หน่วย', 'วันหมดอายุ', 'สถานะ', 'ผู้บันทึก', 'หมายเหตุ'],
    ];

    for (let d = 1; d <= daysInMonth; d++) {
      const med = medRecords[d];
      const cart = cartRecords[d];
      const box = boxRecords[d];

      (['morning', 'afternoon', 'night'] as ShiftType[]).forEach((sh) => {
        const shName = ICU_SHIFTS[sh].nameThai;
        const m = med?.shifts?.[sh];
        if (m && m.items) {
          ICU_MEDICATION_CATALOG.forEach((catMed) => {
            const item = m.items[catMed.id];
            if (item) {
              rows.push([
                `${d}/${selectedMonth}/${thaiYear}`,
                shName,
                'ยาและเวชภัณฑ์ (29 รายการ)',
                catMed.name,
                String(catMed.targetCount),
                String(item.remainingCount ?? '-'),
                catMed.unit,
                item.expiryDate || '-',
                item.status,
                m.recorderName,
                item.notes || '',
              ]);
            }
          });
        }
        const c = cart?.shifts?.[sh];
        if (c && c.items) {
          EMERGENCY_CART_CATALOG.forEach((catCart) => {
            const item = c.items?.[catCart.id];
            if (item) {
              rows.push([
                `${d}/${selectedMonth}/${thaiYear}`,
                shName,
                `รถ Emergency (${catCart.shelfName})`,
                catCart.name,
                String(catCart.targetCount),
                String(item.remainingCount ?? '-'),
                catCart.unit,
                sh === 'morning' ? item.expiryDate || '-' : '-',
                item.status,
                c.recorderName,
                item.notes || '',
              ]);
            }
          });
        }
      });

      const bNight = box?.nightShift;
      if (bNight && bNight.items) {
        EMERGENCY_BOX_CATALOG.forEach((catBox) => {
          const item = bNight.items?.[catBox.id];
          const expItem = box?.morningShift?.items?.[catBox.id];
          if (item) {
            rows.push([
              `${d}/${selectedMonth}/${thaiYear}`,
              'เวรดึก (00.30-08.30)',
              'Emergency Box (26 รายการ)',
              catBox.name,
              String(catBox.targetCount),
              String(item.remainingCount ?? '-'),
              catBox.unit,
              expItem?.expiryDate || item.expiryDate || '-',
              item.status,
              bNight.recorderName,
              item.notes || '',
            ]);
          }
        });
      }
      if (box?.morningShift?.isComplete && !bNight?.items && box.morningShift.items) {
        EMERGENCY_BOX_CATALOG.forEach((catBox) => {
          const expItem = box.morningShift?.items?.[catBox.id];
          if (expItem) {
            rows.push([
              `${d}/${selectedMonth}/${thaiYear}`,
              'เวรเช้า (08.30-16.30)',
              'Emergency Box (ตรวจวันหมดอายุ)',
              catBox.name,
              String(catBox.targetCount),
              String(expItem.remainingCount ?? '-'),
              catBox.unit,
              expItem.expiryDate || '-',
              expItem.status,
              box.morningShift?.recorderName || '',
              expItem.notes || '',
            ]);
          }
        });
      }
    }

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      rows.map((e) => e.map((val) => `"${String(val).replace(/"/g, '""')}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `ICU_Supplies_Summary_${selectedYearCE}_${selectedMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-blue-700 font-semibold text-sm mb-1">
            <Table className="w-4 h-4 text-blue-600" />
            <span>Dashboard สรุป ยาและเวชภัณฑ์ (29 รายการ), รถ Emergency, Emergency Box</span>
          </div>
          <h2 className="text-xl font-bold text-slate-800">
            ตารางสรุปการตรวจเช็คสต็อกประจำเดือน — {monthObj.name} พ.ศ. {thaiYear}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            สรุปข้อมูลรายวัน: ตรวจสอบยาและเวชภัณฑ์ 29 รายการ (เวรเช้า 08.30-16.30 น.), รถ Emergency (3 เวร) และ Emergency Box (เวรดึก)
          </p>
        </div>

        {/* Export & Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-semibold transition-colors"
            title="ส่งออกรายงานตารางเป็นไฟล์ CSV/Excel"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>ส่งออก CSV</span>
          </button>

          <button
            onClick={onOpenPrintModal}
            className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm shadow-blue-500/20"
          >
            <Printer className="w-4 h-4" />
            <span>พิมพ์รายงานสรุป</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-xs font-semibold text-slate-400">อัตราการบันทึกครบถ้วน</div>
          <div className="text-2xl font-black text-blue-700 mt-1">{metrics.overallRate}%</div>
          <div className="text-[11px] text-slate-500 mt-0.5">ครอบคลุมทุกเวรตลอดเดือน</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-xs font-semibold text-slate-400">บันทึกยา (29 รายการ)</div>
          <div className="text-2xl font-black text-indigo-700 mt-1">
            {metrics.medCompletedDays}{' '}
            <span className="text-xs font-normal text-slate-500">/ {daysInMonth} วัน</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">เวรเช้า (08.30-16.30 น.)</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-xs font-semibold text-slate-400">บันทึกรถ Emergency</div>
          <div className="text-2xl font-black text-rose-700 mt-1">
            {metrics.cartCompletedShifts}{' '}
            <span className="text-xs font-normal text-slate-500">/ {metrics.totalCartShiftsPossible} กะ</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">เช้า, บ่าย, ดึก</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-xs font-semibold text-slate-400">เตือนวันหมดอายุ (&le; 3 ด.)</div>
          <div
            className={`text-2xl font-black mt-1 ${
              metrics.expiringItemsCount > 0 ? 'text-amber-600' : 'text-emerald-600'
            }`}
          >
            {metrics.expiringItemsCount} <span className="text-xs font-normal text-slate-500">รายการ</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">ยา 29 รายการ, รถและกล่อง (เวรเช้า)</div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-semibold text-slate-500 flex items-center gap-1 px-1">
            <Filter className="w-3.5 h-3.5" /> มุมมอง:
          </span>
          <button
            onClick={() => setActiveFilter('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${
              activeFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            ตารางรวม 3 งาน (ครบวงจร)
          </button>
          <button
            onClick={() => setActiveFilter('med')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${
              activeFilter === 'med' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            💊 เฉพาะยา 29 รายการ
          </button>
          <button
            onClick={() => setActiveFilter('cart')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${
              activeFilter === 'cart' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            🚑 เฉพาะรถ Emergency
          </button>
          <button
            onClick={() => setActiveFilter('box')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${
              activeFilter === 'box' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            🧰 เฉพาะ Emergency Box
          </button>
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="ค้นหาวันที่ หรือชื่อผู้บันทึก..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 w-56"
          />
        </div>
      </div>

      {/* The Master 31-Day Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white">
                <th className="py-3 px-3 border-b border-slate-800 font-bold sticky left-0 bg-slate-900 z-10 w-24">
                  วันที่
                </th>
                <th className="py-3 px-3 border-b border-slate-800 font-bold border-l border-slate-800 min-w-[200px]">
                  เวรเช้า (08.30-16.30 น.)
                </th>
                <th className="py-3 px-3 border-b border-slate-800 font-bold border-l border-slate-800 min-w-[200px]">
                  เวรบ่าย (16.30-00.30 น.)
                </th>
                <th className="py-3 px-3 border-b border-slate-800 font-bold border-l border-slate-800 min-w-[200px]">
                  เวรดึก (00.30-08.30 น.)
                </th>
                <th className="py-3 px-3 border-b border-slate-800 font-bold border-l border-slate-800 min-w-[180px]">
                  Emergency Box (ดึก 1 ครั้ง)
                </th>
                <th className="py-3 px-3 border-b border-slate-800 font-bold border-l border-slate-800 text-center w-28">
                  สถานะความพร้อม
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {Array.from({ length: daysInMonth }, (_, i) => i + 1)
                .filter((d) => {
                  if (!searchQuery) return true;
                  const dayStr = `วันที่ ${d}`;
                  const med = medRecords[d];
                  const cart = cartRecords[d];
                  const box = boxRecords[d];
                    const nurses = [
                    med?.shifts?.morning?.recorderName,
                    med?.shifts?.afternoon?.recorderName,
                    med?.shifts?.night?.recorderName,
                    cart?.shifts?.morning?.recorderName,
                    cart?.shifts?.afternoon?.recorderName,
                    cart?.shifts?.night?.recorderName,
                    box?.nightShift?.recorderName,
                    box?.morningShift?.recorderName,
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return dayStr.includes(searchQuery) || nurses.includes(searchQuery);
                })
                .map((d) => {
                  const med = medRecords[d];
                  const cart = cartRecords[d];
                  const box = boxRecords[d];

                  const medMorning = med?.shifts?.morning;
                  const medAfternoon = med?.shifts?.afternoon;
                  const medNight = med?.shifts?.night;

                  const cartMorning = cart?.shifts?.morning;
                  const cartAfternoon = cart?.shifts?.afternoon;
                  const cartNight = cart?.shifts?.night;

                  const boxNight = box?.nightShift;
                  const boxMorning = box?.morningShift;

                  const allComplete =
                    medMorning?.isComplete &&
                    cartMorning?.isComplete &&
                    cartAfternoon?.isComplete &&
                    cartNight?.isComplete &&
                    boxNight?.isComplete;

                  const partialComplete =
                    medMorning?.isComplete ||
                    cartMorning?.isComplete ||
                    cartAfternoon?.isComplete ||
                    cartNight?.isComplete ||
                    boxNight?.isComplete ||
                    boxMorning?.isComplete;

                  const getMedCountText = (mShift: any) => {
                    if (!mShift) return null;
                    if (mShift.items) {
                      const total = ICU_MEDICATION_CATALOG.length;
                      let complete = 0;
                      let hasExpAlert = false;
                      ICU_MEDICATION_CATALOG.forEach((item) => {
                        const rec = mShift.items[item.id];
                        if (rec && rec.remainingCount !== null && rec.remainingCount >= item.targetCount) {
                          complete++;
                        }
                        if (rec?.expiryDate) {
                          const exp = checkExpiryAlert(rec.expiryDate);
                          if (exp.status === 'warning_3months' || exp.status === 'expired') {
                            hasExpAlert = true;
                          }
                        }
                      });
                      return { text: `💊 ยา 29 รายการ: ครบ ${complete}/${total}`, hasExpAlert };
                    }
                    return { text: '💊 ยา: ตรวจแล้ว', hasExpAlert: false };
                  };

                  const getCartSummary = (cShift: any, checkExpiry: boolean) => {
                    if (!cShift) return null;
                    const total = EMERGENCY_CART_CATALOG.length;
                    let complete = 0;
                    let hasExpAlert = false;
                    if (cShift.items) {
                      EMERGENCY_CART_CATALOG.forEach((item) => {
                        const rec = cShift.items?.[item.id];
                        if (rec && rec.remainingCount !== null && rec.remainingCount >= item.targetCount) {
                          complete++;
                        }
                        if (checkExpiry && rec?.expiryDate) {
                          const exp = checkExpiryAlert(rec.expiryDate);
                          if (exp.status === 'warning_3months' || exp.status === 'expired') {
                            hasExpAlert = true;
                          }
                        }
                      });
                    }
                    return { complete, total, hasExpAlert };
                  };

                  const getBoxSummary = (bShift: any) => {
                    if (!bShift) return null;
                    const total = EMERGENCY_BOX_CATALOG.length;
                    let complete = 0;
                    if (bShift.items) {
                      EMERGENCY_BOX_CATALOG.forEach((item) => {
                        const rec = bShift.items?.[item.id];
                        if (rec && rec.remainingCount !== null && rec.remainingCount >= item.targetCount) {
                          complete++;
                        }
                      });
                    }
                    return { complete, total };
                  };

                  const medMorningSummary = getMedCountText(medMorning);
                  const cartMorningSummary = getCartSummary(cartMorning, true);
                  const cartAfternoonSummary = getCartSummary(cartAfternoon, false);
                  const cartNightSummary = getCartSummary(cartNight, false);
                  const boxNightSummary = getBoxSummary(boxNight);

                  let boxMorningExpAlert = false;
                  if (boxMorning?.items) {
                    EMERGENCY_BOX_CATALOG.forEach((item) => {
                      const rec = boxMorning.items?.[item.id];
                      if (rec?.expiryDate) {
                        const exp = checkExpiryAlert(rec.expiryDate);
                        if (exp.status === 'warning_3months' || exp.status === 'expired') {
                          boxMorningExpAlert = true;
                        }
                      }
                    });
                  }

                  return (
                    <tr key={d} className="hover:bg-slate-50/80 transition-colors">
                      {/* Sticky Date */}
                      <td className="py-3 px-3 font-bold text-slate-900 sticky left-0 bg-white shadow-xs">
                        <div className="flex flex-col">
                          <span className="text-sm font-extrabold text-blue-700">วันที่ {d}</span>
                          <span className="text-[10px] text-slate-400 font-normal">
                            {monthObj.short} {thaiYear}
                          </span>
                        </div>
                      </td>

                      {/* Morning Shift */}
                      <td className="py-2.5 px-3 border-l border-slate-100 align-top space-y-1.5">
                        {(activeFilter === 'all' || activeFilter === 'med') && medMorning && medMorningSummary && (
                          <div className="bg-blue-50/60 p-2 rounded-lg border border-blue-200/60">
                            <div className="flex items-center justify-between font-semibold text-blue-900 text-[11px] gap-1">
                              <span>{medMorningSummary.text}</span>
                              {medMorningSummary.hasExpAlert && (
                                <span className="text-[9px] bg-amber-200 text-amber-900 font-bold px-1 rounded">
                                  เตือน EXP
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {medMorning.recorderName}</div>
                          </div>
                        )}

                        {(activeFilter === 'all' || activeFilter === 'cart') && cartMorning && cartMorningSummary && (
                          <div className="bg-rose-50/60 p-2 rounded-lg border border-rose-200/60">
                            <div className="flex items-center justify-between font-semibold text-rose-900 text-[11px] gap-1">
                              <span>🚑 Cart: ครบ {cartMorningSummary.complete}/{cartMorningSummary.total}</span>
                              {cartMorningSummary.hasExpAlert && (
                                <span className="text-[9px] bg-amber-200 text-amber-900 font-bold px-1 rounded">
                                  เตือน EXP
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {cartMorning.recorderName}</div>
                          </div>
                        )}

                        {(activeFilter === 'all' || activeFilter === 'box') && boxMorning && (
                          <div className="bg-amber-50/70 p-2 rounded-lg border border-amber-200/70">
                            <div className="flex items-center justify-between font-semibold text-amber-900 text-[11px] gap-1">
                              <span>🧰 Box (เช็ค EXP เช้า)</span>
                              {boxMorningExpAlert ? (
                                <span className="text-[9px] bg-amber-200 text-amber-900 font-bold px-1 rounded">
                                  เตือน EXP
                                </span>
                              ) : (
                                <span className="text-[10px] text-emerald-700 font-bold">ปกติ</span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {boxMorning.recorderName}</div>
                          </div>
                        )}

                        {!medMorning && !cartMorning && !boxMorning && (
                          <span className="text-slate-300 italic text-[11px]">- รอดำเนินการ -</span>
                        )}
                      </td>

                      {/* Afternoon Shift */}
                      <td className="py-2.5 px-3 border-l border-slate-100 align-top">
                        {(activeFilter === 'all' || activeFilter === 'med') && medAfternoon && (
                          <div className="bg-blue-50/60 p-2 rounded-lg border border-blue-200/60 mb-1.5">
                            <div className="flex items-center justify-between font-semibold text-blue-900 text-[11px]">
                              <span>{getMedCountText(medAfternoon)?.text}</span>
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {medAfternoon.recorderName}</div>
                          </div>
                        )}

                        {(activeFilter === 'all' || activeFilter === 'cart') && cartAfternoon && cartAfternoonSummary && (
                          <div className="bg-rose-50/60 p-2 rounded-lg border border-rose-200/60">
                            <div className="flex items-center justify-between font-semibold text-rose-900 text-[11px]">
                              <span>🚑 Cart: ครบ {cartAfternoonSummary.complete}/{cartAfternoonSummary.total}</span>
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {cartAfternoon.recorderName}</div>
                          </div>
                        )}

                        {!medAfternoon && !cartAfternoon && (
                          <span className="text-slate-300 italic text-[11px]">- รอดำเนินการ -</span>
                        )}
                      </td>

                      {/* Night Shift */}
                      <td className="py-2.5 px-3 border-l border-slate-100 align-top">
                        {(activeFilter === 'all' || activeFilter === 'med') && medNight && (
                          <div className="bg-blue-50/60 p-2 rounded-lg border border-blue-200/60 mb-1.5">
                            <div className="flex items-center justify-between font-semibold text-blue-900 text-[11px]">
                              <span>{getMedCountText(medNight)?.text}</span>
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {medNight.recorderName}</div>
                          </div>
                        )}

                        {(activeFilter === 'all' || activeFilter === 'cart') && cartNight && cartNightSummary && (
                          <div className="bg-rose-50/60 p-2 rounded-lg border border-rose-200/60">
                            <div className="flex items-center justify-between font-semibold text-rose-900 text-[11px]">
                              <span>🚑 Cart: ครบ {cartNightSummary.complete}/{cartNightSummary.total}</span>
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {cartNight.recorderName}</div>
                          </div>
                        )}

                        {!medNight && !cartNight && (
                          <span className="text-slate-300 italic text-[11px]">- รอดำเนินการ -</span>
                        )}
                      </td>

                      {/* Emergency Box (Night Shift) */}
                      <td className="py-2.5 px-3 border-l border-slate-100 align-top">
                        {(activeFilter === 'all' || activeFilter === 'box') && boxNight && boxNightSummary ? (
                          <div className="bg-indigo-50/70 p-2 rounded-lg border border-indigo-200/70">
                            <div className="flex items-center justify-between font-semibold text-indigo-900 text-[11px]">
                              <span>🧰 Box: ครบ {boxNightSummary.complete}/{boxNightSummary.total}</span>
                              <span className="text-emerald-700 font-bold">ตรวจแล้ว</span>
                            </div>
                            <div className="text-[10px] text-slate-500">ผู้ตรวจ: {boxNight.recorderName}</div>
                          </div>
                        ) : (
                          <span className="text-slate-300 italic text-[11px]">- รอดำเนินการ -</span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-3 border-l border-slate-100 text-center align-middle">
                        {allComplete ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-800 font-bold text-[11px] rounded-full">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> ครบทุกเวร
                          </span>
                        ) : partialComplete ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-100 text-blue-800 font-semibold text-[11px] rounded-full">
                            กำลังบันทึก
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-slate-500 font-medium text-[11px] rounded-full">
                            ยังไม่บันทึก
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
