import type { Ionicons } from '@expo/vector-icons';

export type ApplianceId =
  | 'washing_machine'
  | 'refrigerator'
  | 'air_conditioner'
  | 'television'
  | 'other_appliance';

export interface ApplianceSpec {
  id: ApplianceId;
  title: string;
  shortTitle: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  brandPlaceholder: string;
  modelPlaceholder: string;
  otherPlaceholder: string;
  symptoms: readonly string[];
}

export const APPLIANCE_CATALOG: readonly ApplianceSpec[] = [
  {
    id: 'washing_machine',
    title: 'Washing Machine',
    shortTitle: 'Washer',
    subtitle: 'Door seal, water leaks, drum & panel',
    icon: 'water-outline',
    brandPlaceholder: 'e.g., LG, Samsung, Bosch',
    modelPlaceholder: 'e.g., WM3400CW',
    otherPlaceholder: 'e.g., Door stays locked after cycle finishes',
    symptoms: [
      'Machine not starting',
      'Water not draining',
      'Drum not spinning',
      'Unusual noise',
      'Water leakage',
      'Excessive vibration',
      'Other problem',
    ],
  },
  {
    id: 'refrigerator',
    title: 'Refrigerator',
    shortTitle: 'Fridge',
    subtitle: 'Gaskets, frost buildup, leaks & coils',
    icon: 'snow-outline',
    brandPlaceholder: 'e.g., Whirlpool, Samsung, LG',
    modelPlaceholder: 'e.g., RF28R7351SR',
    otherPlaceholder: 'e.g., Fresh food section feels warm while freezer is icy',
    symptoms: [
      'Not cooling properly',
      'Freezer too icy / frost buildup',
      'Water leaking inside or on floor',
      'Door not sealing tightly',
      'Unusual compressor or fan noise',
      'Unit not turning on',
      'Other problem',
    ],
  },
  {
    id: 'air_conditioner',
    title: 'Air Conditioner',
    shortTitle: 'AC',
    subtitle: 'Filters, coil icing, airflow & drainage',
    icon: 'thermometer-outline',
    brandPlaceholder: 'e.g., Daikin, Carrier, LG',
    modelPlaceholder: 'e.g., FTKF50TV',
    otherPlaceholder: 'e.g., Error code E4 blinking on indoor display',
    symptoms: [
      'Not cooling / warm air',
      'Weak airflow',
      'Water dripping from indoor unit',
      'Ice formation on coils or pipes',
      'Unusual noise or vibration',
      'Foul odor',
      'Unit not starting / error code',
      'Other problem',
    ],
  },
  {
    id: 'television',
    title: 'Television',
    shortTitle: 'TV',
    subtitle: 'Screen cracks, lines, backlight & ports',
    icon: 'tv-outline',
    brandPlaceholder: 'e.g., Sony, Samsung, LG',
    modelPlaceholder: 'e.g., XR-55A80L',
    otherPlaceholder: 'e.g., Standby red LED blinks 4 times with black screen',
    symptoms: [
      'No display / black screen',
      'Cracked or shattered screen',
      'Lines or dead pixels on screen',
      'Dim or flickering picture',
      'No power / blinking standby LED',
      'Distorted colors or image',
      'No sound',
      'Other problem',
    ],
  },
  {
    id: 'other_appliance',
    title: 'Other Appliance',
    shortTitle: 'Other',
    subtitle: 'Microwave, mixer grinder, dishwasher, purifier, stove & more',
    icon: 'construct-outline',
    brandPlaceholder: 'e.g., Bosch, Philips, Kent',
    modelPlaceholder: 'e.g., 28L Convection / HL7756',
    otherPlaceholder: 'e.g., Microwave turntable stops and makes humming sound',
    symptoms: [
      'Not turning on / no power',
      'Not heating / not cooling properly',
      'Unusual noise or vibration',
      'Water or liquid leakage',
      'Error code or blinking light',
      'Sparks, smoke, or burning smell',
      'Physical or exterior damage',
      'Other problem',
    ],
  },
] as const;

export function getMobileApplianceSpec(id: ApplianceId = 'washing_machine'): ApplianceSpec {
  return APPLIANCE_CATALOG.find((item) => item.id === id) || APPLIANCE_CATALOG[0];
}
