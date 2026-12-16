const imageTypes: Record<string, string[]> = {
  jpg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  png: ['image/png', 'image/x-png'],
  webp: ['image/webp'],
  gif: ['image/gif'],
  bmp: ['image/bmp', 'image/x-ms-bmp'],
  tif: ['image/tiff', 'image/tif'],
};
imageTypes['jpeg'] = imageTypes['jpg'];
imageTypes['tiff'] = imageTypes['tif'];

export const vehicleImageAccept = Object.keys(imageTypes)
  .map((ext) => '.' + ext)
  .join(',');

export function supportsVehicleImage(name: string, type: string): boolean {
  const extension = name.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  if (!extension || !Object.hasOwn(imageTypes, extension)) return false;
  return !type || imageTypes[extension].includes(type.toLowerCase());
}
