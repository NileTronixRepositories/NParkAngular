import type { PricingClassification } from '../Subscription-type/subscription-type.models';
import { PricingSchemeType } from '../Pricing/pricing-scheme.models';
import { DurationType } from '../Subscription-type/subscription-type.models';

export { PricingSchemeType } from '../Pricing/pricing-scheme.models';
export { DurationType } from '../Subscription-type/subscription-type.models';

export interface RepeatedPricingDto extends Partial<PricingClassification> {
  id: string;
  name: string;
  price: number;
  isRepeated: boolean;
  totalHours: number | null;
  durationType: DurationType;
  pricingSchemeType: PricingSchemeType | null;
  count?: number;
}
