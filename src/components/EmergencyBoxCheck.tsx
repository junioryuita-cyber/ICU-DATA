import React, { useState, useEffect, useMemo } from 'react';
import {
  DailyEmergencyBoxRecord,
  StaffRecorder,
  THAI_MONTHS,
  THAI_YEARS,
  EMERGENCY_BOX_CATALOG,
  BoxItemDef,
  MedicationItemRecord,
} from '../types/icu';
import {
  saveEmergencyBoxRecord,
  getDaysInMonth,
  checkExpiryAlert,
} from '../services/icuService';
import {
  Briefcase,
  Save,
  CheckCircle2,
  User,
  AlertTriangle,
  Sparkles,
  Search,
  Filter,
  Moon,
  Sun,
  Clock,
} from 'lucide-react';

interface EmergencyBoxCheckProps {
  selectedYearCE: number;
  selectedMonth: number;
  onYearChange?: (yearCE: number) => void;
  onMonthChange?: (month: number) => void;
  currentStaff: StaffRecorder;
  records: Record<number, DailyEmergencyBoxRecord>;
  onToast?: (toast: any) => void;
}

export const EmergencyBoxCheck: React.FC<EmergencyBoxCheckProps> = ({
  selectedYearCE,
  selectedMonth,
  onYearChange,
  onMonthChange,
  currentStaff,
  records,
  onToast,
}) => {
  const daysInMonth = getDaysInMonth(selectedYearCE, selectedMonth);
  const thaiYear = THAI_YEARS.find((y) => y.ceYear === selectedYearCE)?.thaiYear || selectedYearCE + 543;
  const monthObj = THAI_MONTHS.find((m) => m.value === selectedMonth) || THAI_MONTHS[0];

  const [selectedDay, setSelectedDay] = useState<number>(() => {
    const today = new Date();
    return today.getMonth() + 1 === selectedMonth && today.getFullYear() === selectedYearCE
      ? today.getDate()
      : 1;
  });

  useEffect(() => {
    if (selectedDay > daysInMonth) {
      setSelectedDay(daysInMonth);
    }
  }, [daysInMonth, selectedDay]);

  const [activeShift, setActiveShift] = useState<'night' | 'morning'>('night');
  const isMorningShift = activeShift === 'morning';

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Form states for the 26 items in Emergency Box (start empty for real entry)
  const [itemsState, setItemsState] = useState<
    Record<string, { count: number | ''; notes: string; expiryDate: string }>
  >(() => {
    const initial: Record<string, { count: number | ''; notes: string; expiryDate: string }> = {};
    EMERGENCY_BOX_CATALOG.forEach((item) => {
      initial[item.id] = {
        count: '',
        notes: '',
        expiryDate: '',
      };
    });
    return initial;
  });

  const [recorderName, setRecorderName] = useState<string>(currentStaff.name || '');
  const [overallNotes, setOverallNotes] = useState<string>('');

  // Categories list
  const categories = useMemo(() => {
    const set = new Set(EMERGENCY_BOX_CATALOG.map((i) => i.category));
    return ['all', ...Array.from(set)];
  }, []);

  // Filtered items
  const filteredItems = useMemo(() => {
    return EMERGENCY_BOX_CATALOG.filter((item) => {
      const matchCat = selectedCategory === 'all' || item.category === selectedCategory;
      const matchSearch =
        item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.category.toLowerCase().includes(searchTerm.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [selectedCategory, searchTerm]);

  // Synchronize state when selected day, activeShift, month, year, or records change
  useEffect(() => {
    const dayRecord = records[selectedDay];
    const shiftData = activeShift === 'night' ? dayRecord?.nightShift : dayRecord?.morningShift;

    if (shiftData && shiftData.items) {
      const nextState: Record<string, { count: number | ''; notes: string; expiryDate: string }> = {};
      EMERGENCY_BOX_CATALOG.forEach((item) => {
        const saved = shiftData.items?.[item.id];
        if (saved) {
          nextState[item.id] = {
            count: saved.remainingCount !== null && saved.remainingCount !== undefined ? saved.remainingCount : '',
            notes: saved.notes || '',
            expiryDate: saved.expiryDate || '',
          };
        } else {
          nextState[item.id] = { count: '', notes: '', expiryDate: '' };
        }
      });
      setItemsState(nextState);
      setRecorderName(shiftData.recorderName || currentStaff.name || '');
      setOverallNotes(shiftData.overallNotes || '');
    } else {
      // Empty defaults for real stock / expiry entry
      // If switching to morning expiry check and night stock already exists, copy stock counts as convenient reference (not notes/expiry)
      const nightRefItems = activeShift === 'morning' ? dayRecord?.nightShift?.items : undefined;
      const defaultState: Record<string, { count: number | ''; notes: string; expiryDate: string }> = {};
      EMERGENCY_BOX_CATALOG.forEach((item) => {
        const refSaved = nightRefItems?.[item.id];
        defaultState[item.id] = {
          count:
            refSaved && refSaved.remainingCount !== null && refSaved.remainingCount !== undefined
              ? refSaved.remainingCount
              : '',
          notes: '',
          expiryDate: '',
        };
      });
      setItemsState(defaultState);
      setRecorderName(currentStaff.name || '');
      setOverallNotes('');
    }
    setSaveSuccess(false);
  }, [selectedDay, activeShift, selectedMonth, selectedYearCE, records, currentStaff.name]);

  const handleCountChange = (id: string, value: string) => {
    setItemsState((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        count: value === '' ? '' : Math.max(0, Number(value)),
      },
    }));
  };

  const handleAdjustCount = (id: string, delta: number) => {
    setItemsState((prev) => {
      const current = typeof prev[id]?.count === 'number' ? (prev[id].count as number) : 0;
      return {
        ...prev,
        [id]: {
          ...prev[id],
          count: Math.max(0, current + delta),
        },
      };
    });
  };

  const handleSetStandard = (id: string, targetCount: number) => {
    setItemsState((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        count: targetCount,
        notes: 'ครบตามเกณฑ์',
      },
    }));
  };

  const handleExpiryDateChange = (id: string, expiryDate: string) => {
    setItemsState((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        expiryDate,
      },
    }));
  };

  const handleNotesChange = (id: string, notes: string) => {
    setItemsState((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        notes,
      },
    }));
  };

  // Quick fill 100% full
  const handleFillAllFull = () => {
    const fullState: Record<string, { count: number | ''; notes: string; expiryDate: string }> = {};
    EMERGENCY_BOX_CATALOG.forEach((item) => {
      fullState[item.id] = {
        count: item.targetCount,
        notes: `ครบ ${item.targetCount} ${item.unit} ในกล่องฉุกเฉิน`,
        expiryDate: itemsState[item.id]?.expiryDate || '',
      };
    });
    setItemsState(fullState);
    setOverallNotes('ตรวจสอบครบ 26 รายการ ซีลกล่องสมบูรณ์พร้อมใช้งาน 100%');
  };

  // Save handler for night shift (00.30 - 08.30)
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const itemsMap: Record<string, MedicationItemRecord> = {};
      EMERGENCY_BOX_CATALOG.forEach((item) => {
        const itemVal = itemsState[item.id];
        const val = itemVal?.count !== '' ? Number(itemVal?.count) : null;
        const status =
          val === null
            ? 'unrecorded'
            : val >= item.targetCount
            ? 'complete'
            : val > 0
            ? 'low'
            : 'empty';

        const expiryDate = isMorningShift ? itemVal?.expiryDate || '' : '';
        const expAlert = expiryDate ? checkExpiryAlert(expiryDate).status : 'normal';

        itemsMap[item.id] = {
          remainingCount: val,
          targetCount: item.targetCount,
          unit: item.unit,
          notes: itemVal?.notes?.trim() || '',
          status,
          expiryDate,
          expiryAlert: expAlert,
        };
      });

      const shiftData = {
        recorderName: (recorderName.trim() || currentStaff.name || 'พยาบาลวิชาชีพ ICU').trim(),
        recorderRole: currentStaff.role || 'พยาบาลวิชาชีพ',
        checkedAt: new Date().toISOString(),
        items: itemsMap,
        overallNotes: overallNotes.trim(),
        isComplete: true,
      };

      const shiftKey = activeShift === 'night' ? 'nightShift' : 'morningShift';
      await saveEmergencyBoxRecord(
        selectedYearCE,
        thaiYear,
        selectedMonth,
        selectedDay,
        shiftData,
        shiftKey
      );

      setSaveSuccess(true);
      if (onToast) {
        const shiftLabel = activeShift === 'night' ? 'เวรดึก 00.30-08.30 น.' : 'เวรเช้า 08.30-16.30 น. (วันหมดอายุ)';
        onToast({
          type: 'success',
          title: `บันทึก Emergency Box (${shiftLabel}) สำเร็จ`,
          message: `บันทึกอุปกรณ์กล่องฉุกเฉิน 26 รายการ วันที่ ${selectedDay} ${monthObj.name} พ.ศ. ${thaiYear} ลง Firebase Firestore เรียบร้อยแล้ว`,
          collection: 'icu_emergency_box',
          docId: `${selectedYearCE}_${String(selectedMonth).padStart(2, '0')}_${String(selectedDay).padStart(2, '0')}`,
        });
      }
      setTimeout(() => setSaveSuccess(false), 4500);
    } catch (err: any) {
      console.error('Error saving emergency box check:', err);
      if (onToast) {
        onToast({
          type: 'error',
          title: 'เกิดข้อผิดพลาดในการบันทึกข้อมูล',
          message: err?.message || 'ไม่สามารถเชื่อมต่อ Firestore ได้ในขณะนี้',
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Form stats
  const formStats = useMemo(() => {
    let completed = 0;
    let low = 0;
    let empty = 0;
    let expiringWarning = 0;

    EMERGENCY_BOX_CATALOG.forEach((item) => {
      const state = itemsState[item.id];
      const val = state?.count;
      if (typeof val === 'number') {
        if (val >= item.targetCount) completed++;
        else if (val > 0) low++;
        else empty++;
      }
      if (state?.expiryDate) {
        const al = checkExpiryAlert(state.expiryDate);
        if (al.status === 'warning_3months' || al.status === 'expired') {
          expiringWarning++;
        }
      }
    });

    return { completed, low, empty, expiringWarning, total: EMERGENCY_BOX_CATALOG.length };
  }, [itemsState]);

  return (
    <div className="space-y-6">
      {/* 1. Header Banner */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-indigo-700 font-semibold text-xs mb-1.5">
            <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-800 rounded-full font-bold border border-indigo-200 flex items-center gap-1">
              <Briefcase className="w-3.5 h-3.5" />
              <span>งานหลัก: ตรวจสอบ Emergency Box ประจำเดือน (26 รายการ)</span>
            </span>
            <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 rounded-full font-bold border border-indigo-200 flex items-center gap-1">
              <Moon className="w-3 h-3 text-indigo-600" />
              <span>ตรวจวันละ 1 ครั้ง ในเวรดึก (00.30 - 08.30 น.)</span>
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Emergency Box ประจำเดือน — {monthObj.name} พ.ศ. {thaiYear}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            ตรวจนับสต็อก 26 รายการ วันละ 1 ครั้งในเวรดึก (00.30-08.30 น.) และตรวจเช็ควันหมดอายุล่วงหน้า 3 เดือนเฉพาะเวรเช้า (08.30-16.30 น.) พร้อมลงชื่อผู้บันทึกในแต่ละเวร
          </p>
        </div>

        {/* Year Dropdown */}
        <div className="flex items-center gap-2">
          <select
            value={selectedYearCE}
            onChange={(e) => onYearChange && onYearChange(Number(e.target.value))}
            aria-label="เลือกปี พ.ศ."
            className="px-3 py-1.5 bg-slate-50 border border-slate-200 text-slate-800 font-bold text-xs rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
          >
            {THAI_YEARS.map((y) => (
              <option key={y.ceYear} value={y.ceYear}>
                {y.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 2. 12-Month Selector Bar */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-12 gap-1.5">
          {THAI_MONTHS.map((m) => {
            const isSelected = selectedMonth === m.value;
            return (
              <button
                key={m.value}
                type="button"
                onClick={() => onMonthChange && onMonthChange(m.value)}
                className={`px-2 py-2 rounded-xl text-center text-xs transition-all cursor-pointer border ${
                  isSelected
                    ? 'bg-indigo-600 border-indigo-700 text-white font-bold shadow-xs ring-2 ring-indigo-300'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700 hover:text-indigo-700'
                }`}
              >
                <div className="font-semibold text-xs leading-none">{m.short}</div>
                <div className={`text-[10px] mt-0.5 truncate ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                  {m.name}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Day Picker Pills */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs space-y-2">
        <div className="flex items-center justify-between px-2">
          <span className="text-xs font-bold text-slate-700">
            เลือกวันที่ตรวจเช็ค (เดือน {monthObj.name} พ.ศ. {thaiYear}):
          </span>
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-indigo-600"></span> ดึก (สต็อก)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-500"></span> เช้า (หมดอายุ)
            </span>
          </div>
        </div>

        <div className="overflow-x-auto scrollbar-none pb-1">
          <div className="flex items-center gap-1.5 min-w-max">
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
              const isSelected = d === selectedDay;
              const rec = records[d];
              const hasNight = !!rec?.nightShift?.isComplete;
              const hasMorning = !!rec?.morningShift?.isComplete;

              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDay(d)}
                  className={`w-10 h-12 rounded-xl flex flex-col items-center justify-center text-xs transition-all relative cursor-pointer border ${
                    isSelected
                      ? 'bg-indigo-600 border-indigo-700 text-white font-black shadow-md ring-2 ring-indigo-300'
                      : hasNight
                      ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900 font-semibold'
                      : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                  }`}
                >
                  <span className="text-xs">{d}</span>
                  <div className="flex gap-1 mt-1">
                    <span className={`w-1.5 h-1.5 rounded-full ${hasNight ? (isSelected ? 'bg-white' : 'bg-indigo-600') : 'bg-slate-300'}`} />
                    <span className={`w-1.5 h-1.5 rounded-full ${hasMorning ? (isSelected ? 'bg-amber-200' : 'bg-amber-500') : 'bg-slate-300'}`} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Shift Switcher (เวรดึก: สต็อกประจำวัน 1 ครั้ง/วัน | เวรเช้า: ช่องแจ้งเตือนวันหมดอายุ 3 เดือน) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setActiveShift('night')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            activeShift === 'night'
              ? 'bg-white border-indigo-500 shadow-md ring-2 ring-indigo-500/20'
              : 'bg-white/80 hover:bg-white border-slate-200 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
              <Moon className="w-4 h-4 text-indigo-600" />
              <span>เวรดึก — ตรวจสต็อกประจำวัน (1 ครั้ง/วัน)</span>
            </span>
            {records[selectedDay]?.nightShift?.isComplete ? (
              <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>ตรวจแล้ว</span>
              </span>
            ) : (
              <span className="text-[11px] font-medium text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                ยังไม่บันทึก
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>รอบเวลา: <span className="font-semibold text-slate-700">00.30 - 08.30 น.</span> (กรอกจำนวนคงเหลือใน stock + หมายเหตุ)</span>
          </div>
          {records[selectedDay]?.nightShift?.recorderName && (
            <div className="text-[11px] text-slate-600 mt-2 pt-2 border-t border-slate-100">
              ผู้ตรวจเวรดึก: <span className="font-semibold text-slate-900">{records[selectedDay]?.nightShift?.recorderName}</span>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveShift('morning')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            activeShift === 'morning'
              ? 'bg-white border-amber-500 shadow-md ring-2 ring-amber-500/20'
              : 'bg-white/80 hover:bg-white border-slate-200 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
              <Sun className="w-4 h-4 text-amber-500" />
              <span>เวรเช้า — แจ้งเตือนวันหมดอายุ (ล่วงหน้า 3 เดือน)</span>
            </span>
            {records[selectedDay]?.morningShift?.isComplete ? (
              <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>ตรวจแล้ว</span>
              </span>
            ) : (
              <span className="text-[11px] font-medium text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                ยังไม่บันทึก
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>รอบเวลา: <span className="font-semibold text-slate-700">08.30 - 16.30 น.</span> (ช่องวันหมดอายุแสดงเฉพาะเวรเช้า)</span>
          </div>
          {records[selectedDay]?.morningShift?.recorderName && (
            <div className="text-[11px] text-slate-600 mt-2 pt-2 border-t border-slate-100">
              ผู้ตรวจเวรเช้า: <span className="font-semibold text-slate-900">{records[selectedDay]?.morningShift?.recorderName}</span>
            </div>
          )}
        </button>
      </div>

      {/* 5. Form Container */}
      <form onSubmit={handleSave} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        {/* Form Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              {activeShift === 'night' ? (
                <span className="px-2.5 py-1 bg-indigo-100 text-indigo-900 border border-indigo-300 rounded-lg text-xs font-bold flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5 text-indigo-600" />
                  <span>เวรดึก (00.30 - 08.30 น.) — วันละ 1 ครั้ง</span>
                </span>
              ) : (
                <span className="px-2.5 py-1 bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5 text-amber-600" />
                  <span>เวรเช้า (08.30 - 16.30 น.) — ตรวจเช็ควันหมดอายุ 3 เดือน</span>
                </span>
              )}
              <span className="text-xs text-slate-400">|</span>
              <span className="text-xs font-semibold text-slate-600">
                วันที่ {selectedDay} {monthObj.name} พ.ศ. {thaiYear}
              </span>
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1">
              บันทึกรายการอุปกรณ์ Emergency Box (26 รายการ)
            </h3>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500">
              <span className="text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                ครบ: {formStats.completed}
              </span>
              <span className="text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                ขาด: {formStats.low}
              </span>
              <span className="text-rose-700 font-semibold bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                หมด: {formStats.empty}
              </span>
              {isMorningShift && formStats.expiringWarning > 0 && (
                <span className="text-amber-800 font-semibold bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-amber-600" />
                  <span>ใกล้หมดอายุใน 3 เดือน ({formStats.expiringWarning})</span>
                </span>
              )}
              {!isMorningShift && (
                <span className="text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                  ช่องแจ้งเตือนวันหมดอายุ (3 เดือน) แสดงเฉพาะเวรเช้า
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFillAllFull}
              className="flex items-center gap-1.5 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-2xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              <span>เติมสต็อกครบเกณฑ์ 26 รายการ (100%)</span>
            </button>
          </div>
        </div>

        {/* Recorder Profile & Notes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-indigo-600" />
              <span>
                ลงชื่อผู้บันทึกข้อมูล ({activeShift === 'night' ? 'เวรดึก 00.30-08.30' : 'เวรเช้า 08.30-16.30'}) *
              </span>
            </label>
            <input
              type="text"
              required
              placeholder="ระบุชื่อ-นามสกุล พยาบาลผู้ตรวจเวร"
              value={recorderName}
              onChange={(e) => setRecorderName(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              หมายเหตุภาพรวม Emergency Box
            </label>
            <input
              type="text"
              placeholder="เช่น หมายเลขซีล ICU-BOX-02 ล็อกแน่นหนา ไม่มีการฉีกขาด"
              value={overallNotes}
              onChange={(e) => setOverallNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
            />
          </div>
        </div>

        {/* Category Pills & Search */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-1">
            <span className="text-xs font-semibold text-slate-400 px-1 shrink-0 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" /> หมวด:
            </span>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-indigo-600 text-white font-bold shadow-2xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                {cat === 'all' ? 'ทั้งหมด (26)' : cat}
              </button>
            ))}
          </div>

          <div className="relative shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="ค้นหาอุปกรณ์..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full sm:w-56"
            />
          </div>
        </div>

        {/* 26 Items Table */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <th className="py-2.5 px-3 w-12 text-center">ลำดับ</th>
                  <th className="py-2.5 px-3 min-w-[200px]">รายการอุปกรณ์ Emergency Box</th>
                  <th className="py-2.5 px-3 w-32">หมวดหมู่</th>
                  <th className="py-2.5 px-3 w-24 text-center">เกณฑ์มาตรฐาน</th>
                  <th className="py-2.5 px-3 w-44 text-center">คงเหลือจริง</th>
                  <th className="py-2.5 px-3 w-24 text-center">สถานะ</th>
                  {isMorningShift && (
                    <th className="py-2.5 px-3 w-40">วันหมดอายุ (เตือน 3 ด.)</th>
                  )}
                  <th className="py-2.5 px-3 min-w-[150px]">หมายเหตุ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item, idx) => {
                  const state = itemsState[item.id];
                  const countVal = state?.count;
                  const hasCount = typeof countVal === 'number';
                  const isComplete = hasCount && countVal >= item.targetCount;
                  const isLow = hasCount && countVal > 0 && countVal < item.targetCount;
                  const isEmpty = hasCount && countVal === 0;

                  const expAlert = isMorningShift && state?.expiryDate ? checkExpiryAlert(state.expiryDate) : null;
                  const isWarning = expAlert?.status === 'warning_3months';
                  const isExpired = expAlert?.status === 'expired';

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isExpired
                          ? 'bg-rose-100/50'
                          : isWarning
                          ? 'bg-amber-50/60'
                          : isLow
                          ? 'bg-amber-50/40'
                          : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center text-slate-400 font-medium">
                        {idx + 1}
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-800">{item.name}</div>
                      </td>

                      <td className="py-2.5 px-3">
                        <span className="text-[10px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded font-medium">
                          {item.category}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-center font-bold text-slate-700">
                        {item.targetCount} <span className="text-slate-400 font-normal">{item.unit}</span>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleAdjustCount(item.id, -1)}
                            className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center cursor-pointer"
                          >
                            -
                          </button>

                          <input
                            type="number"
                            min="0"
                            value={countVal}
                            onChange={(e) => handleCountChange(item.id, e.target.value)}
                            className={`w-16 px-2 py-1 text-center font-bold border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs ${
                              isComplete
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                : isLow
                                ? 'border-amber-300 bg-amber-50 text-amber-900'
                                : isEmpty
                                ? 'border-rose-300 bg-rose-50 text-rose-900'
                                : 'border-slate-300 bg-white text-slate-800'
                            }`}
                          />

                          <button
                            type="button"
                            onClick={() => handleAdjustCount(item.id, 1)}
                            className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center cursor-pointer"
                          >
                            +
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSetStandard(item.id, item.targetCount)}
                            className="px-1.5 py-1 text-[10px] rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 border border-slate-200 font-medium cursor-pointer"
                          >
                            ครบ
                          </button>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        {isComplete && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>ครบ</span>
                          </span>
                        )}
                        {isLow && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                            <span>ขาด {item.targetCount - (countVal as number)}</span>
                          </span>
                        )}
                        {isEmpty && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                            <span>หมด</span>
                          </span>
                        )}
                        {!hasCount && <span className="text-slate-400">-</span>}
                      </td>

                      {isMorningShift && (
                        <td className="py-2.5 px-3">
                          <input
                            type="date"
                            value={state?.expiryDate || ''}
                            onChange={(e) => handleExpiryDateChange(item.id, e.target.value)}
                            className={`w-full px-2 py-1 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 ${
                              isExpired
                                ? 'border-rose-400 bg-rose-50 text-rose-900 font-bold'
                                : isWarning
                                ? 'border-amber-400 bg-amber-50 text-amber-900 font-bold'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          />
                          {isWarning && (
                            <div className="text-[10px] text-amber-700 font-semibold mt-0.5 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              <span>เหลือ {expAlert.daysRemaining} วัน (&le; 3 ด.)</span>
                            </div>
                          )}
                          {isExpired && (
                            <div className="text-[10px] text-rose-700 font-bold mt-0.5">
                              หมดอายุแล้ว!
                            </div>
                          )}
                        </td>
                      )}

                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          placeholder="หมายเหตุ..."
                          value={state?.notes || ''}
                          onChange={(e) => handleNotesChange(item.id, e.target.value)}
                          className="w-full px-2 py-1 bg-transparent border border-slate-200 hover:border-slate-300 focus:bg-white rounded-lg focus:outline-none text-xs text-slate-700"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-100">
          <div>
            {saveSuccess ? (
              <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200 text-xs font-bold animate-pulse">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>
                  บันทึก Emergency Box ({activeShift === 'night' ? 'เวรดึก' : 'เวรเช้า - วันหมดอายุ'}) สำเร็จแล้ว
                </span>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                ข้อมูลบันทึกลง Cloud (Firestore: icu_emergency_box)
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-indigo-500/20 disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>
              {isSaving
                ? 'กำลังบันทึกลง Cloud...'
                : `บันทึก Emergency Box (${activeShift === 'night' ? 'เวรดึก' : 'เวรเช้า'}) วันที่ ${selectedDay} ${monthObj.short}`}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
