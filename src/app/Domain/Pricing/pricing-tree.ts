import type { DurationType } from '../Subscription-type/subscription-type.models';
import { PricingSchemeType } from './pricing-scheme.models';
import type { SubscriptionPlan } from '../Membership/membership-finance.models';
import type { EnterPriceSchemaSelectionDto } from '../registration/registration-model';
import type { RepeatedPricingDto } from '../VisitorDTO/visitorPriceSchema.model';
import { isValidNonNegativeMoney } from '../finance/finance.models';

export type EntranceLeaf = EnterPriceSchemaSelectionDto & { pricingSchemeType: PricingSchemeType.Entrance };
export type ExitLeaf = Omit<RepeatedPricingDto, 'count' | 'categoryId' | 'categoryName'> & {
  pricingSchemeType: PricingSchemeType.Exit;
  durationType: DurationType.Hours;
  totalHours: number;
  isRepeated: true;
};
export type PricingLeaf = EntranceLeaf | SubscriptionPlan | ExitLeaf;

export interface PricingCategoryNode<T> {
  id: string;
  name: string;
  children: T[];
}

export interface PricingTreeDto<T extends PricingLeaf> {
  pricingSchemeType: T['pricingSchemeType'];
  standaloneSchemes: T[];
  categories: PricingCategoryNode<T>[];
}

export interface PricingCatalog<T extends PricingLeaf = PricingLeaf> extends PricingTreeDto<T> {
  leaves: T[];
  byId: ReadonlyMap<string, T>;
  parentById: ReadonlyMap<string, PricingCategoryNode<T>>;
}

export class PricingContractError extends Error {
  localized(ar: boolean): string {
    return ar
      ? 'بيانات التعريفات غير متوافقة. تحقق من تحديث خدمة التعريفات ثم أعد المحاولة.'
      : 'Incompatible pricing data. Check the server supports pricing trees, then retry.';
  }
}

function validTerms(leaf: PricingLeaf): boolean {
  if ('salary' in leaf && leaf.pricingSchemeType === PricingSchemeType.Entrance) {
    return isValidNonNegativeMoney(leaf.salary);
  }
  if (!('price' in leaf) || !Number.isFinite(leaf.price) || leaf.price < 0) return false;
  if (leaf.pricingSchemeType === PricingSchemeType.Exit) {
    return 'isRepeated' in leaf && leaf.isRepeated === true && leaf.durationType === 2 &&
      Number.isInteger(leaf.totalHours) && leaf.totalHours > 0;
  }
  return leaf.pricingSchemeType === PricingSchemeType.Subscription && 'durationValue' in leaf &&
    [1, 2, 3].includes(leaf.durationType) && Number.isInteger(leaf.durationValue) && leaf.durationValue > 0;
}

export function indexPricingTree<T extends PricingLeaf>(
  tree: PricingTreeDto<T>, expected: PricingSchemeType,
): PricingCatalog<T> {
  if (!tree || tree.pricingSchemeType !== expected || !Array.isArray(tree.categories) ||
      !Array.isArray(tree.standaloneSchemes)) throw new PricingContractError();

  const ids = new Set<string>();
  const byId = new Map<string, T>();
  const parentById = new Map<string, PricingCategoryNode<T>>();
  function checkIdentity(node: { id: string; name: string }) {
    if (typeof node?.id !== 'string' || !node.id.trim() || node.id.trim() !== node.id ||
        typeof node.name !== 'string' || !node.name.trim() || ids.has(node.id.toLowerCase())) {
      throw new PricingContractError();
    }
    ids.add(node.id.toLowerCase());
  }
  function add(leaf: T, parent?: PricingCategoryNode<T>) {
    checkIdentity(leaf);
    if (leaf.pricingSchemeType !== expected || 'children' in leaf || !validTerms(leaf)) {
      throw new PricingContractError();
    }
    byId.set(leaf.id, leaf);
    if (parent) parentById.set(leaf.id, parent);
  }
  for (const leaf of tree.standaloneSchemes) add(leaf);
  for (const parent of tree.categories) {
    checkIdentity(parent);
    if (!Array.isArray(parent.children) || !parent.children.length || 'price' in parent ||
        'salary' in parent || 'durationType' in parent) throw new PricingContractError();
    for (const leaf of parent.children) add(leaf, parent);
  }
  return { ...tree, leaves: Array.from(byId.values()), byId, parentById };
}

export interface CurrentPricingClassification {
  pricingSchemeId?: string;
  pricingSchemeName?: string | null;
  pricingCategoryId?: string | null;
  pricingCategoryName?: string | null;
}

export function pricingLabel(name: string, category?: string | null): string {
  return category ? `${category} / ${name}` : name;
}

export function currentPlanLabel(row: CurrentPricingClassification, catalog?: PricingCatalog | null): string {
  const id = row.pricingSchemeId ?? '';
  const name = row.pricingSchemeName || catalog?.byId.get(id)?.name || id || '—';
  const category = row.pricingCategoryName === undefined
    ? catalog?.parentById.get(id)?.name : row.pricingCategoryName;
  return pricingLabel(name, category);
}
