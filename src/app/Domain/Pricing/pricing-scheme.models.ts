export enum PricingSchemeType {
  Entrance = 1,
  Subscription = 2,
  Exit = 3,
}

export function normalizePricingSchemeType(raw: unknown): PricingSchemeType | null {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }

  if (typeof raw === 'number') {
    if (
      raw === PricingSchemeType.Entrance ||
      raw === PricingSchemeType.Subscription ||
      raw === PricingSchemeType.Exit
    ) {
      return raw;
    }
    return null;
  }

  const normalized = String(raw).trim().toLowerCase();
  if (normalized === '1' || normalized === 'entrance') {
    return PricingSchemeType.Entrance;
  }
  if (normalized === '2' || normalized === 'subscription') {
    return PricingSchemeType.Subscription;
  }
  if (normalized === '3' || normalized === 'exit') {
    return PricingSchemeType.Exit;
  }

  return null;
}

export function isValidPricingSchemeType(raw: unknown): raw is PricingSchemeType {
  return normalizePricingSchemeType(raw) !== null;
}
