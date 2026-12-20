import type { Medicine, Pharmacy } from '../../ports/pharmacy.port.js';
import { BRANCH } from './organisation.js';

type MedicineRow = [
  medicineId: string,
  name: string,
  genericName: string,
  form: string,
  strength: string,
  packSize: string,
  priceRupees: number,
  prescriptionRequired: boolean,
  restricted?: boolean,
  pickupOnly?: Medicine['pickupOnly'],
];

const MEDICINE_ROWS: MedicineRow[] = [
  [
    'MED-001',
    'Paracetamol 650 mg Tablet',
    'Paracetamol',
    'tablet',
    '650 mg',
    '15 tablets',
    32,
    false,
  ],
  ['MED-002', 'Cetirizine 10 mg Tablet', 'Cetirizine', 'tablet', '10 mg', '10 tablets', 25, false],
  [
    'MED-003',
    'Oral Rehydration Salts',
    'Oral rehydration salts',
    'powder',
    '21.8 g',
    '1 sachet',
    21,
    false,
  ],
  [
    'MED-004',
    'Vitamin D3 60000 IU Capsule',
    'Cholecalciferol',
    'capsule',
    '60000 IU',
    '4 capsules',
    135,
    false,
  ],
  ['MED-005', 'Calamine Lotion', 'Calamine', 'lotion', '8% w/v', '100 ml bottle', 115, false],
  [
    'MED-006',
    'Pantoprazole 40 mg Tablet',
    'Pantoprazole',
    'tablet',
    '40 mg',
    '15 tablets',
    110,
    true,
  ],
  ['MED-007', 'Metformin 500 mg Tablet', 'Metformin', 'tablet', '500 mg', '20 tablets', 35, true],
  [
    'MED-008',
    'Atorvastatin 10 mg Tablet',
    'Atorvastatin',
    'tablet',
    '10 mg',
    '15 tablets',
    98,
    true,
  ],
  ['MED-009', 'Amlodipine 5 mg Tablet', 'Amlodipine', 'tablet', '5 mg', '15 tablets', 45, true],
  ['MED-010', 'Telmisartan 40 mg Tablet', 'Telmisartan', 'tablet', '40 mg', '15 tablets', 90, true],
  [
    'MED-011',
    'Amoxicillin 500 mg Capsule',
    'Amoxicillin',
    'capsule',
    '500 mg',
    '15 capsules',
    95,
    true,
  ],
  [
    'MED-012',
    'Amoxicillin Oral Suspension',
    'Amoxicillin',
    'suspension',
    '250 mg/5 ml',
    '60 ml bottle',
    72,
    true,
  ],
  [
    'MED-013',
    'Azithromycin 500 mg Tablet',
    'Azithromycin',
    'tablet',
    '500 mg',
    '3 tablets',
    119,
    true,
  ],
  [
    'MED-014',
    'Levothyroxine 50 mcg Tablet',
    'Levothyroxine',
    'tablet',
    '50 mcg',
    '100 tablets',
    150,
    true,
  ],
  [
    'MED-015',
    'Salbutamol Inhaler',
    'Salbutamol',
    'inhaler',
    '100 mcg/dose',
    '200 doses',
    165,
    true,
  ],
  [
    'MED-016',
    'Insulin Glargine Pen',
    'Insulin glargine',
    'injection',
    '100 IU/ml',
    '3 ml pen',
    720,
    true,
    false,
    'cold-storage',
  ],
  [
    'MED-017',
    'Montelukast 10 mg Tablet',
    'Montelukast',
    'tablet',
    '10 mg',
    '15 tablets',
    180,
    true,
  ],
  // Habit-forming or narcotic medicines: sold only at the counter, never through the app.
  [
    'MED-018',
    'Alprazolam 0.25 mg Tablet',
    'Alprazolam',
    'tablet',
    '0.25 mg',
    '15 tablets',
    40,
    true,
    true,
  ],
  [
    'MED-019',
    'Tramadol 50 mg Capsule',
    'Tramadol',
    'capsule',
    '50 mg',
    '10 capsules',
    60,
    true,
    true,
  ],
  [
    'MED-020',
    'Morphine Sulphate 10 mg Tablet',
    'Morphine',
    'tablet',
    '10 mg',
    '10 tablets',
    85,
    true,
    true,
  ],
  // Schedule X: sold at the counter only, against the original prescription.
  [
    'MED-021',
    'Methylphenidate 10 mg Tablet',
    'Methylphenidate',
    'tablet',
    '10 mg',
    '10 tablets',
    95,
    true,
    false,
    'schedule-x',
  ],
  // The same as MED-015 and MED-013 of other makers: one dearer, and one cheaper.
  [
    'MED-022',
    'Salbutamol Inhaler Easybreathe',
    'Salbutamol',
    'inhaler',
    '100 mcg/dose',
    '200 doses',
    195,
    true,
  ],
  [
    'MED-023',
    'Azithromycin 500 mg Tablet Value Pack',
    'Azithromycin',
    'tablet',
    '500 mg',
    '3 tablets',
    84,
    true,
  ],
];

export const MEDICINES: Medicine[] = MEDICINE_ROWS.map(
  ([
    medicineId,
    name,
    genericName,
    form,
    strength,
    packSize,
    priceRupees,
    prescriptionRequired,
    restricted,
    pickupOnly,
  ]) => ({
    medicineId,
    name,
    genericName,
    form,
    strength,
    packSize,
    pricePaise: priceRupees * 100,
    prescriptionRequired,
    restricted: restricted ?? false,
    ...(pickupOnly && { pickupOnly }),
  }),
);

/** Branches that cannot keep medicines cold on the way to a patient. */
export const NO_COLD_DELIVERY: string[] = [BRANCH.nizamabad, BRANCH.sangareddy];

// Made up, like the phone numbers: the hospital has to set the terms of each branch.
const HYDERABAD = ['500001', '500003', '500016', '500038', '500067', '500070', '500082'];
const inHyderabad = { pincodes: HYDERABAD, feePaise: 4_000, freeFromPaise: 50_000 };

export const PHARMACIES: Pharmacy[] = [
  {
    branchId: BRANCH.ameerpet,
    phone: '+914000000150',
    delivery: { ...inHyderabad, minimumPaise: 10_000 },
  },
  {
    branchId: BRANCH.begumpet,
    phone: '+914000000250',
    delivery: { ...inHyderabad, minimumPaise: 20_000 },
  },
  {
    branchId: BRANCH.hastinapuram,
    phone: '+914000000350',
    delivery: { ...inHyderabad, minimumPaise: 10_000 },
  },
  {
    branchId: BRANCH.kompally,
    phone: '+914000000450',
    delivery: { ...inHyderabad, minimumPaise: 10_000 },
  },
  { branchId: BRANCH.leelaNagar, phone: '+914000000750' },
  {
    branchId: BRANCH.nizamabad,
    phone: '+914000000550',
    delivery: { pincodes: ['503001', '503003'], feePaise: 3_000, minimumPaise: 0 },
  },
  { branchId: BRANCH.sangareddy, phone: '+914000000650' },
];

const DEFAULT_STOCK = 50;

/** Items out of stock at one branch, for the substitution and stock-check flows. */
const OUT_OF_STOCK: [branchId: string, medicineId: string][] = [
  [BRANCH.begumpet, 'MED-015'],
  [BRANCH.nizamabad, 'MED-013'],
  [BRANCH.ameerpet, 'MED-016'],
];

/** Stock by `${branchId}:${medicineId}`. */
export function buildStock(): Map<string, number> {
  const stock = new Map<string, number>();
  for (const branchId of Object.values(BRANCH)) {
    for (const medicine of MEDICINES)
      stock.set(`${branchId}:${medicine.medicineId}`, DEFAULT_STOCK);
  }
  for (const [branchId, medicineId] of OUT_OF_STOCK) stock.set(`${branchId}:${medicineId}`, 0);
  return stock;
}
