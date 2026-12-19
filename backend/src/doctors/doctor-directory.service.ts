import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import {
  SchedulingPort,
  type Branch,
  type ConsultationMode,
  type Doctor,
  type DoctorFee,
  type Slot,
} from '../integrations/ports/scheduling.port.js';
import { relatedSpecialties, specialtiesForTerms, wordsOf } from './doctor-terms.js';

export interface DoctorFilters {
  branchId?: string;
  specialty?: string;
  mode?: ConsultationMode;
  language?: string;
  gender?: Doctor['gender'];
  minFeePaise?: number;
  maxFeePaise?: number;
}

export interface FoundDoctor extends Omit<Doctor, 'branchIds'> {
  branches: Pick<Branch, 'branchId' | 'name' | 'city'>[];
  /** The earliest free slot that fits the filters, within the next 14 days. */
  nextSlot: Slot | null;
}

export interface DoctorSearchResult {
  doctors: FoundDoctor[];
  /** Filled only when no doctor was found. `doctorCount` is how many each would show. */
  suggestions: { specialty: string; doctorCount: number }[];
  /** False when the other filters have to be cleared before a suggestion shows anyone. */
  suggestionsFitFilters: boolean;
  /** Everything there is to filter by, whatever the search. */
  options: { specialties: string[]; languages: string[] };
}

export interface DoctorProfile extends Omit<Doctor, 'branchIds'> {
  branches: Branch[];
  slots: Slot[];
}

interface Match {
  doctor: Doctor;
  /** 0 when the name or specialty fits the text, then by how likely the specialty is. */
  rank: number;
  fees: DoctorFee[];
}

const SLOT_DAYS = 14;
const MAX_SUGGESTIONS = 3;
const DAY_MS = 24 * 60 * 60_000;
const IST_OFFSET_MS = 330 * 60_000;

/** Doctors with their fees and free times. The hospital system owns all of it; nothing is kept. */
@Injectable()
export class DoctorDirectoryService {
  constructor(private readonly scheduling: SchedulingPort) {}

  async search(text: string | undefined, filters: DoctorFilters): Promise<DoctorSearchResult> {
    const [all, branches] = await Promise.all([
      this.scheduling.listDoctors(),
      this.scheduling.listBranches(),
    ]);
    const specialties = uniqueSorted(all.map((doctor) => doctor.specialty));
    const options = {
      specialties,
      languages: uniqueSorted(all.flatMap((doctor) => doctor.languages)),
    };
    const matches = findMatches(all, text, filters);
    if (matches.length === 0) {
      return { doctors: [], options, ...suggest(all, specialties, text, filters) };
    }

    const nextSlots = await this.scheduling.listNextSlots({
      doctors: matches.map(({ doctor, fees }) => ({ doctorId: doctor.doctorId, places: fees })),
      ...slotWindow(),
    });
    const slotByDoctor = new Map(nextSlots.map((slot) => [slot.doctorId, slot]));
    const startOf = ({ doctor }: Match) => {
      const slot = slotByDoctor.get(doctor.doctorId);
      return slot ? Date.parse(slot.startsAt) : Number.MAX_SAFE_INTEGER;
    };
    matches.sort(
      (a, b) =>
        a.rank - b.rank ||
        startOf(a) - startOf(b) ||
        a.doctor.name.localeCompare(b.doctor.name, 'en'),
    );
    return {
      doctors: matches.map(({ doctor: { branchIds, ...doctor } }) => ({
        ...doctor,
        branches: branchesOf(branchIds, branches).map(({ branchId, name, city }) => ({
          branchId,
          name,
          city,
        })),
        nextSlot: slotByDoctor.get(doctor.doctorId) ?? null,
      })),
      suggestions: [],
      suggestionsFitFilters: true,
      options,
    };
  }

  async profile(doctorId: string): Promise<DoctorProfile> {
    const doctor = await this.scheduling.getDoctor(doctorId);
    if (!doctor) {
      throw apiError(HttpStatus.NOT_FOUND, 'DOCTOR_NOT_FOUND', 'This doctor was not found.');
    }
    const [branches, slots] = await Promise.all([
      this.scheduling.listBranches(),
      this.scheduling.listSlots({ doctorId, ...slotWindow() }),
    ]);
    const { branchIds, ...details } = doctor;
    return { ...details, branches: branchesOf(branchIds, branches), slots };
  }
}

/** The fees that fit the filters. One and the same fee must fit the branch, type and price. */
function fittingFees(doctor: Doctor, filters: DoctorFilters): DoctorFee[] {
  const { branchId, mode, minFeePaise = 0, maxFeePaise = Infinity } = filters;
  return doctor.fees.filter(
    (fee) =>
      (!branchId || fee.branchId === branchId) &&
      (!mode || fee.mode === mode) &&
      fee.amountPaise >= minFeePaise &&
      fee.amountPaise <= maxFeePaise,
  );
}

function findMatches(all: Doctor[], text: string | undefined, filters: DoctorFilters): Match[] {
  const typed = wordsOf(text ?? '');
  const bySymptom = specialtiesForTerms(typed);

  function rankOf(doctor: Doctor): number | null {
    if (!text) return 0;
    if (typed.length === 0) return null;
    const own = [...wordsOf(doctor.name), ...wordsOf(doctor.specialty), 'doctor'];
    if (typed.every((part) => own.some((word) => word.startsWith(part)))) return 0;
    const index = bySymptom.indexOf(doctor.specialty);
    return index < 0 ? null : index + 1;
  }

  return all.flatMap((doctor) => {
    const { specialty, language, gender } = filters;
    if (specialty && doctor.specialty !== specialty) return [];
    if (language && !doctor.languages.includes(language)) return [];
    if (gender && doctor.gender !== gender) return [];
    const rank = rankOf(doctor);
    const fees = fittingFees(doctor, filters);
    return rank === null || fees.length === 0 ? [] : [{ doctor, rank, fees }];
  });
}

/** Choosing a suggestion replaces the text and the specialty, and keeps the other filters. */
function suggest(
  all: Doctor[],
  specialties: string[],
  text: string | undefined,
  filters: DoctorFilters,
): Pick<DoctorSearchResult, 'suggestions' | 'suggestionsFitFilters'> {
  const related = relatedSpecialties(wordsOf(text ?? ''), filters.specialty, specialties);
  const count = (others: DoctorFilters) =>
    related
      .map((specialty) => ({
        specialty,
        doctorCount: findMatches(all, undefined, { ...others, specialty }).length,
      }))
      .filter(({ doctorCount }) => doctorCount > 0)
      .slice(0, MAX_SUGGESTIONS);
  const fitting = count(filters);
  return fitting.length
    ? { suggestions: fitting, suggestionsFitFilters: true }
    : { suggestions: count({}), suggestionsFitFilters: false };
}

function branchesOf(branchIds: string[], branches: Branch[]): Branch[] {
  return branchIds.flatMap((id) => branches.find((branch) => branch.branchId === id) ?? []);
}

/** From now until the end of the 14th day after today, in India. */
function slotWindow(): { from: string; to: string } {
  const now = Date.now();
  const today = Math.floor((now + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  return {
    from: new Date(now).toISOString(),
    to: new Date(today + (SLOT_DAYS + 1) * DAY_MS).toISOString(),
  };
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'en'));
}
