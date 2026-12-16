import { PricingSchemeType } from '../Pricing/pricing-scheme.models';

export { PricingSchemeType } from '../Pricing/pricing-scheme.models';

export enum DurationType {
  Days = 1,
  Hours = 2,
  Year = 3,
}

export interface PricingCategoryDto {
  id: string;
  name: string;
  pricingSchemeType: PricingSchemeType;
  childrenCount: number;
}

export type CreatePricingCategoryRequest = Pick<PricingCategoryDto, 'name' | 'pricingSchemeType'>;
export type UpdatePricingCategoryRequest = Pick<PricingCategoryDto, 'id' | 'name'>;

export interface CategoryAssignment {
  categoryId?: string | null;
}

export interface PricingClassification {
  categoryId: string | null;
  categoryName: string | null;
}

export interface SubscriptionPricingSchemaAddDto extends CategoryAssignment {
  name: string;
  pricingSchemeType: PricingSchemeType.Subscription;
  durationType: DurationType;
  totalDays?: number | null;
  totalHours?: number | null;
  price: number;
  startTime: string;
  endTime: string;
  isRepeated?: false;
  isEnterPriceSchema?: false;
}

export interface ExitPricingSchemaAddDto extends CategoryAssignment {
  name: string;
  pricingSchemeType: PricingSchemeType.Exit;
  durationType: DurationType.Hours;
  totalHours: number;
  price: number;
  isRepeated?: true;
  isEnterPriceSchema?: false;
}

export type PricingSchemaAddDto = SubscriptionPricingSchemaAddDto | ExitPricingSchemaAddDto;

export interface EnterPricingSchemaUpdateDto extends CategoryAssignment {
  id: string;
  name: string;
  price: number;
  pricingSchemeType: PricingSchemeType.Entrance;
  isEnterPriceSchema?: true;
}

export interface SubscriptionPricingSchemaUpdateDto extends SubscriptionPricingSchemaAddDto {
  id: string;
}

export interface ExitPricingSchemaUpdateDto extends ExitPricingSchemaAddDto {
  id: string;
}

export type PricingSchemaUpdateDto =
  | SubscriptionPricingSchemaUpdateDto
  | ExitPricingSchemaUpdateDto;

export type PricingSchemaUpdateRequest =
  | EnterPricingSchemaUpdateDto
  | SubscriptionPricingSchemaUpdateDto
  | ExitPricingSchemaUpdateDto;

export interface PricingSchemaRow extends Partial<PricingClassification> {
  id: string;
  name: string;
  pricingSchemeType: PricingSchemeType | null;
  durationType: DurationType;
  startTime: string | null;
  endTime: string | null;
  price: number;
  isRepeated: boolean;
  totalDays: number | null;
  totalHours: number | null;
  isEnterPriceSchema: boolean;
}

export interface CreateEnterPricingSchemaRequest extends CategoryAssignment {
  name: string;
  salary: number;
}

export interface CreateEnterPricingSchemaResponse extends Partial<PricingClassification> {
  id: string;
  name: string;
  salary: number;
  isEnterPriceSchema: boolean;
  pricingSchemeType: PricingSchemeType | null;
}
