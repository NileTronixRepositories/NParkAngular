export function formatPlateForDisplay(value: string): string {
  return value
    .replace(/(?<=\p{L}\p{M}*)\p{White_Space}*(?=[\p{L}\p{Nd}])/gu, ' ')
    .replace(/(?<=\p{Nd})\p{White_Space}*(?=\p{L})/gu, ' ')
    .replace(/(?<=\p{Nd})\p{White_Space}+(?=\p{Nd})/gu, '');
}
