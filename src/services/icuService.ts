import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  DailyMedicationRecord,
  DailyEmergencyCartRecord,
  DailyEmergencyBoxRecord,
  DailyFridgeTempRecord,
  DailyHumidityRecord,
  StaffRecorder,
  ShiftType,
} from '../types/icu';

// Firestore collection names for ICU-DATA
export const COLL_MEDICATIONS = 'icu_medications';
export const COLL_EMERGENCY_CART = 'icu_emergency_cart';
export const COLL_EMERGENCY_BOX = 'icu_emergency_box';
export const COLL_FRIDGE_TEMP = 'icu_fridge_temp';
export const COLL_HUMIDITY = 'icu_humidity';
export const COLL_STAFF = 'icu_staff';

// Helper to calculate days in month
export function getDaysInMonth(yearCE: number, month: number): number {
  return new Date(yearCE, month, 0).getDate();
}

// Check expiry status against today (warn if within 90 days / 3 months)
export function checkExpiryAlert(expiryDateStr?: string): {
  status: 'normal' | 'warning_3months' | 'expired';
  daysRemaining: number;
} {
  if (!expiryDateStr) return { status: 'normal', daysRemaining: 999 };

  const exp = new Date(expiryDateStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  exp.setHours(0, 0, 0, 0);

  const diffTime = exp.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { status: 'expired', daysRemaining: diffDays };
  } else if (diffDays <= 90) {
    return { status: 'warning_3months', daysRemaining: diffDays };
  }
  return { status: 'normal', daysRemaining: diffDays };
}

// Document ID generator e.g. "2026_08_day15"
function makeDocId(yearCE: number, month: number, day: number): string {
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${yearCE}_${m}_${d}`;
}

// LocalStorage helpers for zero-loss offline and instant optimistic UI
function getLocalCache<T>(key: string, defaultVal: T): T {
  try {
    const raw = localStorage.getItem(`icu_${key}`);
    return raw ? JSON.parse(raw) : defaultVal;
  } catch {
    return defaultVal;
  }
}

function setLocalCache<T>(key: string, val: T): void {
  try {
    localStorage.setItem(`icu_${key}`, JSON.stringify(val));
  } catch (e) {
    console.warn('LocalStorage cache error:', e);
  }
}

// Check Firebase Firestore connectivity
export async function testFirestoreConnection(): Promise<{ success: boolean; message: string }> {
  try {
    const testDocRef = doc(db, '_health_check', 'ping');
    await setDoc(testDocRef, { timestamp: new Date().toISOString(), status: 'online' }, { merge: true });
    return { success: true, message: 'เชื่อมต่อ Firestore (ICU-DATA) สำเร็จ' };
  } catch (err: any) {
    console.warn('Firestore connection test warning:', err);
    return { success: false, message: err?.message || 'ไม่สามารถติดต่อฐานข้อมูลได้' };
  }
}

// 1. Staff Recorders Service (Cleared for real production use)
const MOCK_NAMES_TO_PURGE = [
  'พว. กานดา รัตนวิชัย',
  'พว. สมชาย ทรงคุณ',
  'พว. ณภัทร สุขสมบูรณ์',
  'พว. วรรณภา มั่นคง',
  'พว. ปิยะวัฒน์ เจริญสุข',
];

export async function getStaffList(): Promise<StaffRecorder[]> {
  const localStaff = getLocalCache<StaffRecorder[]>('staff', []);
  // Clean mock names if found in local cache
  const cleanLocal = localStaff.filter((s) => !MOCK_NAMES_TO_PURGE.includes(s.name));
  if (cleanLocal.length !== localStaff.length) {
    setLocalCache('staff', cleanLocal);
  }

  try {
    const snap = await getDocs(collection(db, COLL_STAFF));
    if (snap.empty) {
      return cleanLocal;
    }
    const staffList = snap.docs
      .map((d) => d.data() as StaffRecorder)
      .filter((s) => !MOCK_NAMES_TO_PURGE.includes(s.name));

    // Also purge mock documents from firestore if any exist
    for (const d of snap.docs) {
      const data = d.data() as StaffRecorder;
      if (MOCK_NAMES_TO_PURGE.includes(data?.name)) {
        deleteDoc(d.ref).catch(() => {});
      }
    }

    setLocalCache('staff', staffList);
    return staffList;
  } catch (err) {
    console.warn('Firebase staff read error, using cached data:', err);
    return cleanLocal;
  }
}

export async function saveStaffMember(staff: StaffRecorder): Promise<void> {
  const current = getLocalCache<StaffRecorder[]>('staff', []);
  const updated = [...current.filter((s) => s.id !== staff.id), staff];
  setLocalCache('staff', updated);

  try {
    await setDoc(doc(db, COLL_STAFF, staff.id), staff);
  } catch (err) {
    console.warn('Staff save error in Firestore:', err);
  }
}

export async function deleteStaffMember(staffId: string): Promise<void> {
  const current = getLocalCache<StaffRecorder[]>('staff', []);
  const updated = current.filter((s) => s.id !== staffId);
  setLocalCache('staff', updated);

  try {
    await deleteDoc(doc(db, COLL_STAFF, staffId));
  } catch (err) {
    console.warn('Staff delete error in Firestore:', err);
  }
}

// 2. Daily Medication & Supplies (Adenosine 5 amp, Adrenaline 10 amp)
export function subscribeMonthMedications(
  yearCE: number,
  month: number,
  onUpdate: (records: Record<number, DailyMedicationRecord>) => void
) {
  const cacheKey = `meds_${yearCE}_${month}`;
  const initialData = getLocalCache<Record<number, DailyMedicationRecord>>(cacheKey, {});
  if (Object.keys(initialData).length > 0) {
    onUpdate(initialData);
  }

  const collRef = collection(db, COLL_MEDICATIONS);
  const q = query(collRef, where('yearCE', '==', yearCE), where('month', '==', month));

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<number, DailyMedicationRecord> = { ...initialData };
      snap.forEach((docSnap) => {
        const data = docSnap.data() as DailyMedicationRecord;
        map[data.day] = data;
      });
      setLocalCache(cacheKey, map);
      onUpdate(map);
    },
    (err) => {
      console.warn('Medications listener warning, using local cache:', err);
      onUpdate(initialData);
    }
  );
}

export async function saveShiftMedication(
  yearCE: number,
  yearThai: number,
  month: number,
  day: number,
  shift: ShiftType,
  shiftData: any
): Promise<void> {
  const cacheKey = `meds_${yearCE}_${month}`;
  const currentMap = getLocalCache<Record<number, DailyMedicationRecord>>(cacheKey, {});
  
  const existingRecord: DailyMedicationRecord = currentMap[day] || {
    day,
    month,
    yearCE,
    yearThai,
    shifts: {},
  };

  existingRecord.shifts[shift] = shiftData;
  existingRecord.updatedAt = new Date().toISOString();
  currentMap[day] = existingRecord;
  setLocalCache(cacheKey, currentMap);

  // Sync to Firestore
  try {
    const docId = makeDocId(yearCE, month, day);
    const docRef = doc(db, COLL_MEDICATIONS, docId);
    await setDoc(docRef, existingRecord, { merge: true });
  } catch (err) {
    console.error('Firestore saveShiftMedication error:', err);
    throw err;
  }
}

// 3. Emergency Cart (Alcohol 10 pcs, Adrenaline 5 amp, Cotton 2 packs + 3-month expiry alert)
export function subscribeMonthEmergencyCart(
  yearCE: number,
  month: number,
  onUpdate: (records: Record<number, DailyEmergencyCartRecord>) => void
) {
  const cacheKey = `cart_${yearCE}_${month}`;
  const initialData = getLocalCache<Record<number, DailyEmergencyCartRecord>>(cacheKey, {});
  if (Object.keys(initialData).length > 0) {
    onUpdate(initialData);
  }

  const collRef = collection(db, COLL_EMERGENCY_CART);
  const q = query(collRef, where('yearCE', '==', yearCE), where('month', '==', month));

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<number, DailyEmergencyCartRecord> = { ...initialData };
      snap.forEach((docSnap) => {
        const data = docSnap.data() as DailyEmergencyCartRecord;
        map[data.day] = data;
      });
      setLocalCache(cacheKey, map);
      onUpdate(map);
    },
    (err) => {
      console.warn('Emergency Cart listener warning, using local cache:', err);
      onUpdate(initialData);
    }
  );
}

export async function saveShiftEmergencyCart(
  yearCE: number,
  yearThai: number,
  month: number,
  day: number,
  shift: ShiftType,
  shiftData: any
): Promise<void> {
  const cacheKey = `cart_${yearCE}_${month}`;
  const currentMap = getLocalCache<Record<number, DailyEmergencyCartRecord>>(cacheKey, {});
  
  const existingRecord: DailyEmergencyCartRecord = currentMap[day] || {
    day,
    month,
    yearCE,
    yearThai,
    shifts: {},
  };

  existingRecord.shifts[shift] = shiftData;
  existingRecord.updatedAt = new Date().toISOString();
  currentMap[day] = existingRecord;
  setLocalCache(cacheKey, currentMap);

  try {
    const docId = makeDocId(yearCE, month, day);
    const docRef = doc(db, COLL_EMERGENCY_CART, docId);
    await setDoc(docRef, existingRecord, { merge: true });
  } catch (err) {
    console.error('Firestore saveShiftEmergencyCart error:', err);
    throw err;
  }
}

// 4. Emergency Box (Daily once in Night shift 00.30-08.30)
export function subscribeMonthEmergencyBox(
  yearCE: number,
  month: number,
  onUpdate: (records: Record<number, DailyEmergencyBoxRecord>) => void
) {
  const cacheKey = `box_${yearCE}_${month}`;
  const initialData = getLocalCache<Record<number, DailyEmergencyBoxRecord>>(cacheKey, {});
  if (Object.keys(initialData).length > 0) {
    onUpdate(initialData);
  }

  const collRef = collection(db, COLL_EMERGENCY_BOX);
  const q = query(collRef, where('yearCE', '==', yearCE), where('month', '==', month));

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<number, DailyEmergencyBoxRecord> = { ...initialData };
      snap.forEach((docSnap) => {
        const data = docSnap.data() as DailyEmergencyBoxRecord;
        map[data.day] = data;
      });
      setLocalCache(cacheKey, map);
      onUpdate(map);
    },
    (err) => {
      console.warn('Emergency Box listener warning, using local cache:', err);
      onUpdate(initialData);
    }
  );
}

export async function saveEmergencyBoxRecord(
  yearCE: number,
  yearThai: number,
  month: number,
  day: number,
  shiftData: any,
  shiftKey: 'nightShift' | 'morningShift' = 'nightShift'
): Promise<void> {
  const cacheKey = `box_${yearCE}_${month}`;
  const currentMap = getLocalCache<Record<number, DailyEmergencyBoxRecord>>(cacheKey, {});

  const existingRecord: DailyEmergencyBoxRecord = currentMap[day] || {
    day,
    month,
    yearCE,
    yearThai,
  };

  existingRecord[shiftKey] = shiftData;
  existingRecord.updatedAt = new Date().toISOString();

  currentMap[day] = existingRecord;
  setLocalCache(cacheKey, currentMap);

  try {
    const docId = makeDocId(yearCE, month, day);
    const docRef = doc(db, COLL_EMERGENCY_BOX, docId);
    await setDoc(docRef, existingRecord, { merge: true });
  } catch (err) {
    console.error('Firestore saveEmergencyBoxRecord error:', err);
    throw err;
  }
}

// 5. Medication Fridge Temperature (14.00, 22.00, 06.00)
export function subscribeMonthFridgeTemp(
  yearCE: number,
  month: number,
  onUpdate: (records: Record<number, DailyFridgeTempRecord>) => void
) {
  const cacheKey = `fridge_${yearCE}_${month}`;
  const initialData = getLocalCache<Record<number, DailyFridgeTempRecord>>(cacheKey, {});
  if (Object.keys(initialData).length > 0) {
    onUpdate(initialData);
  }

  const collRef = collection(db, COLL_FRIDGE_TEMP);
  const q = query(collRef, where('yearCE', '==', yearCE), where('month', '==', month));

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<number, DailyFridgeTempRecord> = { ...initialData };
      snap.forEach((docSnap) => {
        const data = docSnap.data() as DailyFridgeTempRecord;
        map[data.day] = data;
      });
      setLocalCache(cacheKey, map);
      onUpdate(map);
    },
    (err) => {
      console.warn('Fridge Temp listener warning, using local cache:', err);
      onUpdate(initialData);
    }
  );
}

export async function saveFridgeTempRecord(
  yearCE: number,
  yearThai: number,
  month: number,
  day: number,
  partialData: Partial<DailyFridgeTempRecord>
): Promise<void> {
  const cacheKey = `fridge_${yearCE}_${month}`;
  const currentMap = getLocalCache<Record<number, DailyFridgeTempRecord>>(cacheKey, {});

  const baseData: DailyFridgeTempRecord = currentMap[day] || {
    day,
    month,
    yearCE,
    yearThai,
    morning_14: { temp: null, recorderName: '', status: 'unrecorded' },
    afternoon_22: { temp: null, recorderName: '', status: 'unrecorded' },
    night_06: { temp: null, recorderName: '', status: 'unrecorded' },
    dailyMax_09: { temp: null, recorderName: '' },
    dailyMin_09: { temp: null, recorderName: '' },
  };

  const merged: DailyFridgeTempRecord = {
    ...baseData,
    ...partialData,
    day,
    month,
    yearCE,
    yearThai,
    updatedAt: new Date().toISOString(),
  };

  currentMap[day] = merged;
  setLocalCache(cacheKey, currentMap);

  try {
    const docId = makeDocId(yearCE, month, day);
    const docRef = doc(db, COLL_FRIDGE_TEMP, docId);
    await setDoc(docRef, merged, { merge: true });
  } catch (err) {
    console.error('Firestore saveFridgeTempRecord error:', err);
    throw err;
  }
}

// 6. Humidity Monitoring (%RH: 14.00, 22.00, 06.00)
export function subscribeMonthHumidity(
  yearCE: number,
  month: number,
  onUpdate: (records: Record<number, DailyHumidityRecord>) => void
) {
  const cacheKey = `humidity_${yearCE}_${month}`;
  const initialData = getLocalCache<Record<number, DailyHumidityRecord>>(cacheKey, {});
  if (Object.keys(initialData).length > 0) {
    onUpdate(initialData);
  }

  const collRef = collection(db, COLL_HUMIDITY);
  const q = query(collRef, where('yearCE', '==', yearCE), where('month', '==', month));

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<number, DailyHumidityRecord> = { ...initialData };
      snap.forEach((docSnap) => {
        const data = docSnap.data() as DailyHumidityRecord;
        map[data.day] = data;
      });
      setLocalCache(cacheKey, map);
      onUpdate(map);
    },
    (err) => {
      console.warn('Humidity listener warning, using local cache:', err);
      onUpdate(initialData);
    }
  );
}

export async function saveHumidityRecord(
  yearCE: number,
  yearThai: number,
  month: number,
  day: number,
  partialData: Partial<DailyHumidityRecord>
): Promise<void> {
  const cacheKey = `humidity_${yearCE}_${month}`;
  const currentMap = getLocalCache<Record<number, DailyHumidityRecord>>(cacheKey, {});

  const baseData: DailyHumidityRecord = currentMap[day] || {
    day,
    month,
    yearCE,
    yearThai,
    morning_14: { humidity: null, recorderName: '', status: 'unrecorded' },
    afternoon_22: { humidity: null, recorderName: '', status: 'unrecorded' },
    night_06: { humidity: null, recorderName: '', status: 'unrecorded' },
  };

  const merged: DailyHumidityRecord = {
    ...baseData,
    ...partialData,
    day,
    month,
    yearCE,
    yearThai,
    updatedAt: new Date().toISOString(),
  };

  currentMap[day] = merged;
  setLocalCache(cacheKey, currentMap);

  try {
    const docId = makeDocId(yearCE, month, day);
    const docRef = doc(db, COLL_HUMIDITY, docId);
    await setDoc(docRef, merged, { merge: true });
  } catch (err) {
    console.error('Firestore saveHumidityRecord error:', err);
    throw err;
  }
}

// Clear/Reset data for a specific month (allows user to purge any test/sample data to start 100% clean)
export async function clearMonthData(yearCE: number, month: number): Promise<void> {
  const daysInMonth = getDaysInMonth(yearCE, month);

  // Clear local caches for this month
  localStorage.removeItem(`icu_meds_${yearCE}_${month}`);
  localStorage.removeItem(`icu_cart_${yearCE}_${month}`);
  localStorage.removeItem(`icu_box_${yearCE}_${month}`);
  localStorage.removeItem(`icu_fridge_${yearCE}_${month}`);
  localStorage.removeItem(`icu_humidity_${yearCE}_${month}`);

  // Collections to clear
  const collections = [
    COLL_MEDICATIONS,
    COLL_EMERGENCY_CART,
    COLL_EMERGENCY_BOX,
    COLL_FRIDGE_TEMP,
    COLL_HUMIDITY,
  ];

  const deletePromises: Promise<void>[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const docId = makeDocId(yearCE, month, day);
    for (const coll of collections) {
      deletePromises.push(
        deleteDoc(doc(db, coll, docId)).catch(() => {})
      );
    }
  }

  await Promise.all(deletePromises);
}
