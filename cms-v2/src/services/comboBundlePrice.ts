import { listActiveGeoPricesByZenlerCourseId } from '../models/courseGeoPrice';
import { buildCourseDisplayPricing } from './courseDisplayPricing';
import {
  isAccaCoursesComboStory,
  isSinglePurchaseComboStory,
  loadMultiCourseStoryContent,
} from './multiCourseStoryblokAllowlist';

/** Default when Storyblok combo_discount_percent is missing or invalid. */
export const DEFAULT_COMBO_DISCOUNT_PERCENT = 35;
/** @deprecated Use DEFAULT_COMBO_DISCOUNT_PERCENT or Storyblok field. */
export const COMBO_DISCOUNT_PERCENT = DEFAULT_COMBO_DISCOUNT_PERCENT;
export const COMBO_MIN_COURSES = 2;

/**
 * Extra percent off the EvenDeals total for the ACCA courses combo.
 * One course keeps the EvenDeals price. Two take 10% more. Three or more take 15%.
 * Keep this in step with vls-web `accaComboExtraDiscountPercent`.
 */
export function accaComboExtraDiscountPercent(courseCount: number): number {
  if (courseCount <= 1) return 0;
  if (courseCount === 2) return 10;
  return 15;
}

export function resolveComboDiscountPercent(value: unknown): number {
  const parsed = typeof value === 'string' ? parseFloat(value.trim()) : Number(value);
  // 0 is a real Storyblok setting: no combo discount. Only a missing or unusable value falls back.
  if (!Number.isFinite(parsed) || parsed < 0 || parsed >= 100) {
    return DEFAULT_COMBO_DISCOUNT_PERCENT;
  }
  return Math.round(parsed * 100) / 100;
}

export class ComboBundlePriceError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type ComboPlanAmount = {
  /** Catalogue USD price before Evendeals. */
  amount: number;
  /** Price after Evendeals. Display FX is applied to this, not to the catalogue price. */
  effectiveAmount?: number | null;
  displayAmount?: number | null;
  displayCurrency?: string | null;
  fxApplied?: boolean;
  sessionMonth: number | null;
  sessionYear: number | null;
  sessionTitle: string;
  isDefault: boolean;
  coursePriceId?: number | null;
  /** Course this plan belongs to. Shown on the checkout breakdown. */
  zenlerCourseId?: string | null;
  courseName?: string | null;
};

/** One selected course and the catalogue price that went into the list total. */
export type ComboChargeLine = {
  zenlerCourseId: string | null;
  courseName: string | null;
  planTitle: string | null;
  /** Vault price the paper was charged on. Its Zenler plan is the one the paper is enrolled on. */
  coursePriceId: number | null;
  listAmountUsd: number;
};

export type ComboQuotePaperLine = {
  planName: string;
  /** This paper's share of listAmount. The lines add up to listAmount. */
  listAmount: number;
};

/** One chosen paper on the payment page. listAmount values add up to the quote list total. */
export type ComboQuoteItem = {
  zenlerCourseId: string;
  title: string;
  planName: string;
  listAmount: number;
};

export type ComboChargeQuote = {
  listAmountUsd: number;
  chargeAmountUsd: number;
  /** Amount Stripe should collect, in USD. */
  chargeAmount: number;
  chargeCurrency: 'USD';
  /** Pre-discount total in USD. */
  listAmount: number;
  /** Local total shown on the course page. Null when the papers are not all in one local currency. */
  presentmentAmount: number | null;
  presentmentCurrency: string | null;
  discountPercent: number;
  sessionTitle: string | null;
  sessionMonth: number | null;
  sessionYear: number | null;
  /** The selected courses in order. Their amounts add up to listAmountUsd. */
  lines: ComboChargeLine[];
};

export function roundComboMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/**
 * Round each paper's list price, then put any leftover cent on the last paper.
 * The payment page only shows the papers when these amounts add up to the list total.
 */
export function paperListAmounts(rawAmounts: number[], total: number): number[] {
  if (rawAmounts.length === 0) return [];
  const rounded = rawAmounts.map((amount) => roundComboMoney(amount));
  const drift = roundComboMoney(total - rounded.reduce((sum, amount) => sum + amount, 0));
  const last = rounded.length - 1;
  rounded[last] = roundComboMoney((rounded[last] ?? 0) + drift);
  return rounded;
}

export function comboDiscountedAmount(
  listAmountUsd: number,
  discountPercent: number = DEFAULT_COMBO_DISCOUNT_PERCENT,
): number {
  const rate = discountPercent / 100;
  if (!Number.isFinite(rate) || rate < 0 || rate >= 1) {
    return roundComboMoney(listAmountUsd * (1 - DEFAULT_COMBO_DISCOUNT_PERCENT / 100));
  }
  return roundComboMoney(listAmountUsd * (1 - rate));
}

const MONTH_BY_NAME: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sept: 9, sep: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

function parseExamSessionFromText(text: string | null | undefined): { month: number; year: number } | null {
  const raw = text?.trim();
  if (!raw || !/\bsession\b/i.test(raw)) return null;
  const match = raw.match(/\b([a-z]+)\s+(\d{4})\b/i);
  if (!match) return null;
  const month = MONTH_BY_NAME[match[1].toLowerCase()];
  const year = Number(match[2]);
  if (!month || !Number.isInteger(year) || year < 2000) return null;
  return { month, year };
}

function planSessionIdentity(plan: ComboPlanAmount): { month: number; year: number } | null {
  if (
    plan.sessionMonth != null
    && plan.sessionYear != null
    && plan.sessionMonth >= 1
    && plan.sessionMonth <= 12
    && plan.sessionYear >= 2000
  ) {
    return { month: plan.sessionMonth, year: plan.sessionYear };
  }
  return parseExamSessionFromText(plan.sessionTitle);
}

function isSessionPlan(plan: ComboPlanAmount): boolean {
  return planSessionIdentity(plan) != null;
}

function sessionsMatch(plan: ComboPlanAmount, month: number, year: number): boolean {
  const identity = planSessionIdentity(plan);
  return identity != null && identity.month === month && identity.year === year;
}

/** Exam sittings shared by every selected course that has sessions. */
export function sharedComboSessions(
  courses: ComboPlanAmount[][],
): Array<{ month: number; year: number; title: string }> {
  const sessionCourses = courses.filter(plans => plans.some(isSessionPlan));
  if (sessionCourses.length === 0) return [];

  const [first, ...rest] = sessionCourses;
  const shared = first.filter(isSessionPlan).filter(plan => {
    const identity = planSessionIdentity(plan);
    if (!identity) return false;
    return rest.every(plans => plans.some(other => sessionsMatch(other, identity.month, identity.year)));
  });

  const seen = new Set<string>();
  const sessions: Array<{ month: number; year: number; title: string }> = [];
  for (const plan of shared) {
    const identity = planSessionIdentity(plan);
    if (!identity) continue;
    const { month, year } = identity;
    const key = `${year}-${month}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sessions.push({ month, year, title: plan.sessionTitle });
  }
  sessions.sort((a, b) => a.year - b.year || a.month - b.month);
  return sessions;
}

function sellingUsd(plan: ComboPlanAmount): number {
  const effective = plan.effectiveAmount;
  if (
    effective != null
    && Number.isFinite(effective)
    && effective > 0
    && effective <= plan.amount
  ) {
    return effective;
  }
  return plan.amount;
}

function discountPercentBetween(listAmount: number, chargeAmount: number): number {
  if (!(listAmount > 0) || !(chargeAmount > 0) || chargeAmount >= listAmount) return 0;
  return Math.round((1 - chargeAmount / listAmount) * 10000) / 100;
}

/**
 * Workbook bundle tiers. A saved Storyblok tier list replaces these.
 * One workbook stays at the vault price. Keep the defaults in step with
 * vls-web `DEFAULT_WORKBOOK_TIERS`.
 */
export function workbookBundleDiscountPercent(
  content: Record<string, unknown> | null | undefined,
  count: number,
): number {
  const rows = Array.isArray(content?.tiers) ? content.tiers : [];
  const parsed: Array<{ min: number; percent: number }> = [];
  for (const tier of rows) {
    if (!tier || typeof tier !== 'object') continue;
    const row = tier as Record<string, unknown>;
    const minRaw = typeof row.min_books === 'string' ? row.min_books.trim() : row.min_books;
    const percentRaw = typeof row.discount_percent === 'string' ? row.discount_percent.trim() : row.discount_percent;
    const min = Number(minRaw);
    const percent = Number(percentRaw);
    if (!Number.isFinite(min) || min < 1) continue;
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) continue;
    parsed.push({ min: Math.floor(min), percent });
  }
  const source = parsed.length
    ? parsed.sort((a, b) => a.min - b.min)
    : [
      { min: 2, percent: 10 },
      { min: 3, percent: 15 },
      { min: 5, percent: 22 },
      { min: 9, percent: 30 },
    ];
  let match = 0;
  for (const tier of source) {
    if (count >= tier.min && tier.percent > 0) match = tier.percent;
  }
  return match;
}

/**
 * Sum the selected courses for one sitting, then apply the combo discount.
 * A notes pack passes chargeSellingPrice and charges each paper's current offer.
 * A workbook bundle discounts each paper's vault selling price by the page tier.
 * Courses without exam sessions contribute their default plan to every sitting.
 */
export function quoteComboCharge(
  courses: ComboPlanAmount[][],
  session: { month: number; year: number } | null,
  discountPercent: number = DEFAULT_COMBO_DISCOUNT_PERCENT,
  minCourses: number = COMBO_MIN_COURSES,
  options?: { chargeSellingPrice?: boolean; evendealsBase?: boolean; workbookBundle?: boolean },
): ComboChargeQuote {
  const minimum = Number.isInteger(minCourses) && minCourses >= 1 ? minCourses : COMBO_MIN_COURSES;
  if (courses.length < minimum) {
    throw new ComboBundlePriceError(
      `Select at least ${minimum} course${minimum === 1 ? '' : 's'} for this combo pack.`,
    );
  }

  const sessions = sharedComboSessions(courses);
  let chosenSession = session;
  if (sessions.length === 0) {
    chosenSession = null;
  } else if (
    !chosenSession
    || !sessions.some(item => item.month === chosenSession!.month && item.year === chosenSession!.year)
  ) {
    // No separate session picker — use the nearest shared sitting every selected session course offers.
    chosenSession = { month: sessions[0].month, year: sessions[0].year };
  }

  const sessionTitle = chosenSession
    ? sessions.find(item => item.month === chosenSession!.month && item.year === chosenSession!.year)?.title ?? null
    : null;

  const chosen: ComboPlanAmount[] = [];
  const lineRaw: number[] = [];
  let list = 0;
  let selling = 0;
  const workbookBundle = options?.workbookBundle === true;
  const evendealsBase = !workbookBundle && options?.evendealsBase === true;
  const chargeSellingPrice = !evendealsBase && !workbookBundle && options?.chargeSellingPrice === true;
  const sellingBase = evendealsBase || workbookBundle;
  for (const plans of courses) {
    const sessionPlans = plans.filter(isSessionPlan);
    const plan = sessionPlans.length > 0
      ? (
        chosenSession
          ? sessionPlans.find(item => sessionsMatch(item, chosenSession.month, chosenSession.year))
          : null
      ) ?? plans.find(item => item.isDefault) ?? plans[0]
      : plans.find(item => item.isDefault) ?? plans[0];
    if (!plan || !Number.isFinite(plan.amount)) {
      throw new ComboBundlePriceError('Pricing is unavailable for one of the selected courses.');
    }
    chosen.push(plan);
    lineRaw.push(sellingBase ? sellingUsd(plan) : plan.amount);
    list += plan.amount;
    if (chargeSellingPrice || sellingBase) selling += sellingUsd(plan);
  }

  const catalogueTotal = roundComboMoney(list);
  const sellingAmountUsd = roundComboMoney(selling);
  const extraPercent = evendealsBase ? accaComboExtraDiscountPercent(courses.length) : discountPercent;
  const listAmountUsd = sellingBase ? sellingAmountUsd : catalogueTotal;
  const chargeAmountUsd = sellingBase
    ? comboDiscountedAmount(sellingAmountUsd, extraPercent)
    : chargeSellingPrice
      ? sellingAmountUsd
      : comboDiscountedAmount(catalogueTotal, discountPercent);
  const appliedDiscount = sellingBase
    ? extraPercent
    : chargeSellingPrice
      ? discountPercentBetween(catalogueTotal, chargeAmountUsd)
      : discountPercent;
  if (!(chargeAmountUsd > 0)) {
    throw new ComboBundlePriceError('Pricing is unavailable for this selection.');
  }

  const local = sellingBase
    ? localEvendealsCharge(chosen, extraPercent)
    : chargeSellingPrice
      ? localSellingCharge(chosen)
      : localComboCharge(chosen, discountPercent);
  const allocated = paperListAmounts(lineRaw, listAmountUsd);
  return {
    listAmountUsd,
    chargeAmountUsd,
    chargeAmount: chargeAmountUsd,
    chargeCurrency: 'USD',
    listAmount: listAmountUsd,
    presentmentAmount: local?.amount ?? null,
    presentmentCurrency: local?.currency ?? null,
    discountPercent: appliedDiscount,
    sessionTitle,
    sessionMonth: chosenSession?.month ?? null,
    sessionYear: chosenSession?.year ?? null,
    lines: chosen.map((plan, index) => ({
      zenlerCourseId: plan.zenlerCourseId?.trim() || null,
      courseName: plan.courseName?.trim() || null,
      planTitle: plan.sessionTitle?.trim() || null,
      coursePriceId: plan.coursePriceId != null && plan.coursePriceId > 0 ? plan.coursePriceId : null,
      listAmountUsd: allocated[index] ?? roundComboMoney(plan.amount),
    })),
  };
}

/** Payment-page rows. Titles come from the vault course; amounts come from the quote lines. */
export function comboQuoteItems(
  papers: Array<{ zenlerCourseId: string; title: string }>,
  lines: ComboQuotePaperLine[],
): ComboQuoteItem[] {
  return papers.map((paper, index) => ({
    zenlerCourseId: paper.zenlerCourseId,
    title: paper.title.trim() || `Course ${index + 1}`,
    planName: lines[index]?.planName ?? '',
    listAmount: lines[index]?.listAmount ?? 0,
  }));
}

/** Stripe zero-decimal currencies. Payment confirmation treats minor units as cents. */
const ZERO_DECIMAL = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF',
  'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);

/** Local catalogue price: Evendeals is ignored, then the same FX rate is applied to the list price. */
function catalogueLocalAmount(plan: ComboPlanAmount): number | null {
  if (plan.displayAmount == null || !Number.isFinite(plan.displayAmount)) return null;
  const currency = (plan.displayCurrency || 'USD').toUpperCase();
  if (currency === 'USD' || ZERO_DECIMAL.has(currency)) return null;
  const effective = plan.effectiveAmount ?? plan.amount;
  if (effective > 0 && effective < plan.amount) {
    return roundComboMoney(plan.amount * (plan.displayAmount / effective));
  }
  return plan.displayAmount;
}

function localSellingCharge(
  chosen: ComboPlanAmount[],
): { amount: number; currency: string } | null {
  const currencies = new Set(chosen.map(plan => (plan.displayCurrency || 'USD').toUpperCase()));
  if (currencies.size !== 1) return null;
  const currency = [...currencies][0]!;
  if (currency === 'USD' || ZERO_DECIMAL.has(currency)) return null;
  let total = 0;
  for (const plan of chosen) {
    if (plan.displayAmount == null || !Number.isFinite(plan.displayAmount)) return null;
    total += plan.displayAmount;
  }
  total = roundComboMoney(total);
  if (!(total > 0)) return null;
  return { amount: total, currency };
}

/** Local EvenDeals total, then the same extra percent taken off the USD EvenDeals total. */
function localEvendealsCharge(
  chosen: ComboPlanAmount[],
  discountPercent: number,
): { amount: number; currency: string } | null {
  const base = localSellingCharge(chosen);
  if (!base) return null;
  const amount = comboDiscountedAmount(base.amount, discountPercent);
  if (!(amount > 0)) return null;
  return { amount, currency: base.currency };
}

function localComboCharge(
  chosen: ComboPlanAmount[],
  discountPercent: number,
): { amount: number; list: number; currency: string } | null {
  const currencies = new Set(chosen.map(plan => (plan.displayCurrency || 'USD').toUpperCase()));
  if (currencies.size !== 1) return null;
  const currency = [...currencies][0]!;
  if (currency === 'USD' || ZERO_DECIMAL.has(currency)) return null;
  let list = 0;
  for (const plan of chosen) {
    const local = catalogueLocalAmount(plan);
    if (local == null) return null;
    list += local;
  }
  list = roundComboMoney(list);
  const amount = comboDiscountedAmount(list, discountPercent);
  if (!(amount > 0)) return null;
  return { amount, list, currency };
}

export async function priceComboAccessSelection(input: {
  zenlerCourseIds: string[];
  session: { month: number; year: number } | null;
  /** Sitting the student picked for each paper, by Zenler course id. */
  coursePriceIds?: Record<string, number> | null;
  comboStorySlug?: string | null;
  countryCode: string | null;
  ipAddress: string | null;
  ignoreVpnBlock: boolean;
}): Promise<ComboChargeQuote> {
  const ids: string[] = [];
  for (const raw of input.zenlerCourseIds) {
    const id = String(raw ?? '').trim();
    if (!/^\d+$/.test(id) || ids.includes(id)) continue;
    ids.push(id);
  }

  const courses = await Promise.all(ids.map(async (zenlerCourseId) => {
    const course = await listActiveGeoPricesByZenlerCourseId(zenlerCourseId);
    if (!course) {
      throw new ComboBundlePriceError('Pricing is unavailable for one of the selected courses.');
    }
    const pricing = await buildCourseDisplayPricing({
      zenlerCourseId: course.zenlerCourseId,
      courseSlug: course.courseSlug,
      courseName: course.courseName,
      courseId: course.courseId,
      qualification: course.qualification,
      prices: course.prices,
      countryCode: input.countryCode,
      ipAddress: input.ipAddress,
      ignoreVpnBlock: input.ignoreVpnBlock,
    });
    if (!pricing || pricing.plans.length === 0) {
      throw new ComboBundlePriceError('Pricing is unavailable for one of the selected courses.');
    }
    if (isAccaCoursesComboStory(input.comboStorySlug) && pricing.evenDealsLookupFailed) {
      throw new ComboBundlePriceError('Pricing is unavailable for one of the selected courses.', 503);
    }
    const wanted = input.coursePriceIds?.[zenlerCourseId];
    const plans = wanted
      ? pricing.plans.filter(plan => plan.coursePriceId === wanted)
      : pricing.plans;
    const source = plans.length > 0 ? plans : pricing.plans;
    return source.map(plan => ({
      amount: plan.amount,
      effectiveAmount: plan.effectiveAmount,
      displayAmount: plan.displayAmount,
      displayCurrency: plan.displayCurrency,
      fxApplied: plan.fxApplied,
      sessionMonth: plan.sessionMonth,
      sessionYear: plan.sessionYear,
      sessionTitle: plan.sessionTitle,
      isDefault: plan.isDefault,
      coursePriceId: plan.coursePriceId,
      zenlerCourseId: course.zenlerCourseId,
      courseName: course.courseName,
    }));
  }));

  let discountPercent = DEFAULT_COMBO_DISCOUNT_PERCENT;
  let minCourses = COMBO_MIN_COURSES;
  let chargeSellingPrice = false;
  let evendealsBase = false;
  let workbookBundle = false;
  const slug = String(input.comboStorySlug ?? '').trim();
  if (isAccaCoursesComboStory(slug)) {
    // EvenDeals price, then 0/10/15% more. The Storyblok percent does not set this pack.
    minCourses = 1;
    evendealsBase = true;
  } else if (slug) {
    const storyContent = await loadMultiCourseStoryContent(slug);
    if (storyContent?.component === 'interactive_workbook_page') {
      // Vault selling price, then the bundle tier. Do not use the 35% course-combo default.
      discountPercent = workbookBundleDiscountPercent(storyContent, ids.length);
      minCourses = 1;
      workbookBundle = true;
    } else {
      const singlePurchase = isSinglePurchaseComboStory(storyContent, slug);
      if (singlePurchase) {
        // Each notes paper keeps its current offer. Do not add a second combo percent.
        discountPercent = 0;
        minCourses = 1;
        chargeSellingPrice = true;
      } else if (storyContent?.component === 'multi_course_page') {
        discountPercent = resolveComboDiscountPercent(storyContent.combo_discount_percent);
      }
    }
  }

  return quoteComboCharge(courses, input.session, discountPercent, minCourses, {
    chargeSellingPrice,
    evendealsBase,
    workbookBundle,
  });
}
