import type { DiagnosisRecord, RepairHistoryEntry, RepairShop } from '../types';

export const BRAND = {
  name: 'FIXORA AI',
  tagline: 'From Fault to Fix.',
  headline: 'Smart Diagnosis. Safer Repairs. Faster Solutions.',
  description:
    'An intelligent AI-powered platform that helps users identify appliance faults through images, understand possible causes, receive safe troubleshooting guidance, and discover nearby repair professionals.',
  supportEmail: 'support@fixora.ai',
  copyright: '© 2026 FIXORA AI. All rights reserved.',
} as const;

export interface FeatureItem {
  id: string;
  title: string;
  description: string;
  iconName: 'scan' | 'cpu' | 'shield' | 'mapPin' | 'history';
}

export const FEATURES: FeatureItem[] = [
  {
    id: 'visual-detection',
    title: 'AI Visual Fault Detection',
    description:
      'Capture or upload a clear photo of any appliance or machine part to pinpoint visible wear, leaks, burn marks, or error codes.',
    iconName: 'scan',
  },
  {
    id: 'intelligent-diagnosis',
    title: 'Intelligent Fault Diagnosis',
    description:
      'Receive structured root-cause probabilities and clear plain-language explanations tailored to your exact appliance category.',
    iconName: 'cpu',
  },
  {
    id: 'safe-guidance',
    title: 'Safe Repair Guidance',
    description:
      'Safety-first troubleshooting steps that flag high-voltage, gas, or pressurized hazards before you touch a single tool.',
    iconName: 'shield',
  },
  {
    id: 'nearby-discovery',
    title: 'Nearby Repair Shop Discovery',
    description:
      'When a fault requires professional equipment, connect with verified local repair technicians specialized in your machine.',
    iconName: 'mapPin',
  },
  {
    id: 'repair-history',
    title: 'Smart Repair History',
    description:
      'Keep an organized service log of past diagnostics, parts inspected, and repair outcomes for every appliance you own.',
    iconName: 'history',
  },
];

export interface HowItWorksStep {
  stepNumber: string;
  title: string;
  description: string;
}

export const HOW_IT_WORKS_STEPS: HowItWorksStep[] = [
  {
    stepNumber: '01',
    title: 'Select your appliance.',
    description:
      'Choose your home appliance or workshop machinery category so diagnostic checks match the right components.',
  },
  {
    stepNumber: '02',
    title: 'Upload a device image.',
    description:
      'Snap a live photo or upload an image showing the faulty component, display panel error, or physical symptom.',
  },
  {
    stepNumber: '03',
    title: 'Get AI-powered fault analysis.',
    description:
      'Review probable fault causes, severity indicators, and step-by-step safety precautions generated for your issue.',
  },
  {
    stepNumber: '04',
    title: 'Find nearby repair professionals.',
    description:
      'Share your structured fault summary with trusted nearby repair shops for faster, transparent service.',
  },
];

export const ABOUT_COPY = {
  title: 'Built for clarity, safety, and confidence when machines break down.',
  lead: 'FIXORA AI bridges the gap between confusing appliance symptoms and reliable repair decisions.',
  paragraphs: [
    'When a washing machine stalls mid-cycle, an HVAC unit loses pressure, or workshop machinery overheats, guesswork costs time and creates safety risks. FIXORA AI brings structured visual diagnostics and clear repair guidance into one calm, accessible workspace.',
    'Designed from the ground up with safety boundaries first, the platform helps customers recognize what can be safely inspected at home versus when a certified technician should take over—while preparing a clear diagnostic brief for nearby repair professionals.',
  ],
  highlights: [
    { label: 'Safety-First Protocol', value: 'Hazard checks before every step' },
    { label: 'Multi-Appliance Scope', value: 'Home & light commercial equipment' },
    { label: 'Hybrid Platform', value: 'Synced web & mobile experience' },
  ],
};

export const INITIAL_ASSISTANT_MESSAGE =
  "Hello! I'm your FIXORA AI Repair Assistant. Upload a photo of your appliance or describe the symptom you're seeing—such as unusual noise, error codes, leaks, or power issues—and I'll help walk you through safe diagnostic steps.";

export const SAMPLE_DIAGNOSES: DiagnosisRecord[] = [
  {
    id: 'diag-101',
    applianceName: 'Front-Load Washing Machine',
    category: 'Laundry',
    symptomSummary: 'E24 drain timeout error & standing water in drum',
    probableCause: 'Obstructed coin trap filter or failing drain pump impeller',
    severity: 'moderate',
    safetyNote: 'Unplug machine and shut off water supply valves before opening lower service panel.',
    dateLabel: 'Sample • 2 days ago',
    status: 'Analyzed',
  },
  {
    id: 'diag-102',
    applianceName: 'Split Inverter Air Conditioner',
    category: 'HVAC & Cooling',
    symptomSummary: 'Frost buildup on outdoor copper suction line',
    severity: 'critical',
    probableCause: 'Restricted evaporator airflow or low refrigerant charge',
    safetyNote: 'Do not puncture refrigerant lines; schedule certified HVAC inspection.',
    dateLabel: 'Sample • 1 week ago',
    status: 'Repair Booked',
  },
  {
    id: 'diag-103',
    applianceName: 'Dual-Door Refrigerator',
    category: 'Kitchen',
    symptomSummary: 'Warm fresh-food compartment while freezer stays cold',
    probableCause: 'Evaporator fan obstruction or stuck damper control baffle',
    severity: 'low',
    safetyNote: 'Disconnect power before removing rear interior air duct cover.',
    dateLabel: 'Sample • 3 weeks ago',
    status: 'Resolved',
  },
];

export const SAMPLE_REPAIR_SHOPS: RepairShop[] = [
  {
    id: 'shop-1',
    name: 'Apex Precision Appliance Care',
    specialty: 'Washers, Dryers & Refrigerators',
    distance: '1.4 km away',
    rating: 4.9,
    reviewCount: 184,
    availability: 'Available Today',
    verified: true,
    address: '42 Industrial Park Ave, Suite 4',
  },
  {
    id: 'shop-2',
    name: 'Metro Climate & HVAC Engineers',
    specialty: 'Inverter AC, Heat Pumps & Compressors',
    distance: '2.8 km away',
    rating: 4.8,
    reviewCount: 129,
    availability: 'Next Slot: Tomorrow 10:00 AM',
    verified: true,
    address: '118 Cedar Commercial Blvd',
  },
  {
    id: 'shop-3',
    name: 'VoltSafe Machinery & Motor Works',
    specialty: 'Small Motors, Pumps & Workshop Tools',
    distance: '3.6 km away',
    rating: 4.7,
    reviewCount: 92,
    availability: 'Available Today',
    verified: true,
    address: '75 Tech Corridor West',
  },
];

export const SAMPLE_REPAIR_HISTORY: RepairHistoryEntry[] = [
  {
    id: 'hist-1',
    appliance: 'Bosch Series 6 Washer',
    issue: 'Drain filter blockage (Error E18)',
    actionTaken: 'Cleaned debris trap & tested spin cycle',
    date: 'Sample • Nov 28, 2026',
    outcome: 'DIY Fixed',
  },
  {
    id: 'hist-2',
    appliance: 'LG Inverter Split AC',
    issue: 'Condenser coil thermal trip',
    actionTaken: 'Dispatched Metro Climate for pressure & coil service',
    date: 'Sample • Nov 12, 2026',
    outcome: 'Technician Visited',
  },
  {
    id: 'hist-3',
    appliance: 'Whirlpool Convection Microwave',
    issue: 'Turntable motor intermittent stall',
    actionTaken: 'Inspected drive coupler alignment',
    date: 'Sample • Oct 19, 2026',
    outcome: 'Monitoring',
  },
];

export const QUICK_DIAGNOSIS_PROMPTS = [
  'Washing machine showing drain error',
  'Refrigerator not cooling evenly',
  'AC unit making rattling noise',
  'Microwave sparks or won’t heat',
];
