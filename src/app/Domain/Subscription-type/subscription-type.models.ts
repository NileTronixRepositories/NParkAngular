import { PricingSchemeType } from '../Pricing/pricing-scheme.models';

export { PricingSchemeType } from '../Pricing/pricing-scheme.models';

export enum DurationType {
  Days = 1,
  Hours = 2,
  Year = 3,
}

export interface SubscriptionPricingSchemaAddDto {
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

export interface ExitPricingSchemaAddDto {
  name: string;
  pricingSchemeType: PricingSchemeType.Exit;
  durationType: DurationType.Hours;
  totalHours: number;
  price: number;
  isRepeated?: true;
  isEnterPriceSchema?: false;
}

export type PricingSchemaAddDto = SubscriptionPricingSchemaAddDto | ExitPricingSchemaAddDto;

export interface EnterPricingSchemaUpdateDto {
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

export interface PricingSchemaRow {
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

export interface CreateEnterPricingSchemaRequest {
  name: string;
  salary: number;
}

export interface CreateEnterPricingSchemaResponse {
  id: string;
  name: string;
  salary: number;
  isEnterPriceSchema: boolean;
  pricingSchemeType: PricingSchemeType | null;
}
