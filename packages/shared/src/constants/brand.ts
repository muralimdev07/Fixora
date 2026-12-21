import type {
  DiagnosisRecord,
  RepairHistoryEntry,
  RepairShop,
  ResolveApplianceType,
} from '../types';

export const BRAND = {
  name: 'ResolveAI',
  tagline: 'Intelligent Appliance Support & Resolution.',
  headline: 'Agentic AI Support. Faster Complaint Resolution. Trusted Care.',
  description:
    'An agentic AI-powered customer support and complaint resolution platform for the home appliances industry—combining manual-grounded troubleshooting, ticket tracking, duplicate recognition, and technician escalation.',
  supportEmail: 'support@resolveai.platform',
  copyright: '© 2026 ResolveAI. All rights reserved.',
} as const;

export const RESOLVEAI_APPLIANCES: Array<{
  id: ResolveApplianceType;
  label: string;
  description: string;
}> = [
  {
    id: 'washing_machine',
    label: 'Washing Machine',
    description: 'Front-load, top-load, and washer-dryer combos',
  },
  {
    id: 'refrigerator',
    label: 'Refrigerator',
    description: 'Single-door, double-door, side-by-side & inverter chillers',
  },
  {
    id: 'air_conditioner',
    label: 'Air Conditioner',
    description: 'Split, window, and inverter HVAC units',
  },
  {
    id: 'microwave',
    label: 'Microwave Oven',
    description: 'Solo, grill, and convection microwave ovens',
  },
  {
    id: 'dishwasher',
    label: 'Dishwasher',
    description: 'Built-in and freestanding kitchen dishwashers',
  },
  {
    id: 'water_purifier',
    label: 'Water Purifier',
    description: 'RO, UV, UF, and gravity residential purifiers',
  },
  {
    id: 'television',
    label: 'Television',
    description: 'LED, QLED, OLED, and Smart TV displays',
  },
  {
    id: 'other_appliance',
    label: 'Other Home Appliance',
    description: 'General household electrical and kitchen appliances',
  },
];

export const RESOLVEAI_BRANDS = [
  'Samsung',
  'LG',
  'Whirlpool',
  'Bosch',
  'IFB',
  'Voltas',
  'Daikin',
  'Kent / Aquaguard',
  'Other',
] as const;

export interface FeatureItem {
  id: string;
  title: string;
  description: string;
  iconName: 'scan' | 'cpu' | 'shield' | 'mapPin' | 'history';
}

export const FEATURES: FeatureItem[] = [
  {
    id: 'agentic-triage',
    title: 'Multi-Agent Complaint Triage',
    description:
      'Automatically identifies appliance type, brand, model, complaint category, urgency, and safety hazards before routing.',
    iconName: 'cpu',
  },
  {
    id: 'repeat-recognition',
    title: 'Repeat Complaint Recognition',
    description:
      'Matches unresolved customer history in MySQL so repeated issues link back to active tickets instead of getting lost.',
    iconName: 'history',
  },
  {
    id: 'manual-rag',
    title: 'Manual-Grounded RAG Solutions',
    description:
      'Retrieves verified troubleshooting guides, error-code manuals, and warranty policies from ChromaDB with clear citations.',
    iconName: 'scan',
  },
  {
    id: 'safety-escalation',
    title: 'Safety-First Triage & Escalation',
    description:
      'Detects high-risk electrical, refrigerant, leak, or overdue complaints and escalates directly to the Admin dashboard.',
    iconName: 'shield',
  },
  {
    id: 'technician-handoff',
    title: 'Optional Visual & Technician Handoff',
    description:
      'Attach an appliance photo for secondary Gemini Vision reading and book verified technicians when DIY checks fail.',
    iconName: 'mapPin',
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
    title: 'Submit your appliance complaint.',
    description:
      'Select your appliance, brand, and model, describe the issue, and optionally attach a photo of error codes or damage.',
  },
  {
    stepNumber: '02',
    title: 'Five specialized agents inspect & match.',
    description:
      'ResolveAI checks your open ticket history, flags safety risks, and searches brand manuals and error-code documentation.',
  },
  {
    stepNumber: '03',
    title: 'Follow verified troubleshooting steps.',
    description:
      'Review safe guidance backed by cited manuals and confirm whether the proposed fix resolved your appliance problem.',
  },
  {
    stepNumber: '04',
    title: 'Track tickets or escalate to service.',
    description:
      'Unresolved, repeat, or critical complaints escalate to the support operations dashboard and certified technicians.',
  },
];

export const ABOUT_COPY = {
  title: 'End-to-end complaint resolution for the modern home appliances industry.',
  lead: 'ResolveAI unifies multi-agent reasoning, manual-grounded retrieval, and structured ticket tracking in one platform.',
  paragraphs: [
    'Traditional appliance support forces customers to repeat themselves across fragmented tickets while agents manually hunt through PDFs for brand error codes. ResolveAI connects a five-agent LangGraph workflow directly with verified MySQL complaint history and ChromaDB product documentation.',
    'Built with strict safety boundaries and human confirmation before ticket closure, ResolveAI reduces preventable escalations while routing genuinely complex or hazardous faults to operations managers and specialized technicians.',
  ],
  highlights: [
    { label: '5-Agent LangGraph Flow', value: 'Triage, history, RAG, tickets & escalation' },
    { label: 'Multi-Brand Appliance Hub', value: 'Washers, fridges, ACs, microwaves & more' },
    { label: 'Three Connected Portals', value: 'Customer, Admin Ops & Technician views' },
  ],
};

export const INITIAL_ASSISTANT_MESSAGE =
  "Hello! I'm your ResolveAI Support Agent. Share your appliance type, brand, model, and what problem you're facing (plus an optional photo of any error code or visible symptom) to open or update a support ticket.";

export const QUICK_DIAGNOSIS_PROMPTS = [
  'My Samsung washing machine shows 4C / 4E water supply error and will not fill.',
  'Whirlpool refrigerator freezer has frost buildup and fresh food is warm.',
  'LG split air conditioner is dripping water indoors and flashing CH05.',
  'Bosch dishwasher stopped mid-cycle with E24 drain error.',
];

// Preserved empty placeholders solely for legacy symbol compatibility in older imports.
export const SAMPLE_DIAGNOSES: DiagnosisRecord[] = [];
export const SAMPLE_REPAIR_SHOPS: RepairShop[] = [];
export const SAMPLE_REPAIR_HISTORY: RepairHistoryEntry[] = [];
