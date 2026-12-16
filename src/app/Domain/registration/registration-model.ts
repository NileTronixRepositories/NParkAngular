import type { CurrentPricingClassification } from '../Pricing/pricing-tree';
import { PricingSchemeType } from '../Pricing/pricing-scheme.models';
import { MembershipPurchase } from '../Membership/membership-finance.models';

export { PricingSchemeType } from '../Pricing/pricing-scheme.models';
export type {
  DurationTypeValue,
  MembershipReceipt,
  SubscriptionPlan,
} from '../Membership/membership-finance.models';

export interface PlateGroup {
  p1: string;
  p2: string;
  p3: string;
  p4: string;
}

export interface DocumentItem {
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
  isImage: boolean;
  file?: File | null;
  remoteId?: string;
}

export interface EnterPriceSchemaSelectionDto {
  id: string;
  name: string;
  salary: number;
  pricingSchemeType?: PricingSchemeType | null;
}

export interface MembershipProfile {
  memberName: string;
  phone: string;
  nationalId: string;
  vehicleNumber: string;
  cardNumber: string;
  files: readonly File[];
}

export type CreateMembershipRequest = MembershipProfile & MembershipPurchase;

export interface UpdateMembershipRequest extends MembershipProfile {
  id: string;
  removeAttachmentIds: readonly string[];
}

export interface VehicleImageDto {
  id?: string;
  filePath?: string;
  imagePath?: string;
  path?: string;
  url?: string;
  fileUrl?: string;
  fileName?: string;
  name?: string;
  contentType?: string;
  mimeType?: string;
}
export interface ParkingMembershipDto extends CurrentPricingClassification {
  id: string;
  name: string;
  phone: string;
  nationalId: string;
  vehicleImage?: VehicleImageDto[];
  vehicleImages?: VehicleImageDto[];
  attachments?: VehicleImageDto[];
  vehicleNumber: string;
  cardNumber: string;
  pricingSchemeId: string;
  startTime: string | null;
  endTime: string | null;
  createdAt: string;
  endDate: string;
}
