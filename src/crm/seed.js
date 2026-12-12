// The CRM's starting data: deal stages, markets and neighbourhoods, the
// service catalog, business settings, and the first real opportunity
// (Luken Wealth). Prices are deliberately blank: nothing is invented.

import crypto from 'node:crypto';

export const id = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const now = () => new Date().toISOString();

// The pipeline: Prospect -> Verbal Yes -> Confirmed, or No (with a reason).
export const DEFAULT_STAGES = [
  ['prospect', 'Prospect', 'Estimate requested, scheduled or sent.', 'open', 20],
  ['verbal_yes', 'Verbal Yes', 'Said yes; follow up to confirm.', 'open', 75],
  ['confirmed', 'Confirmed', 'Confirmed customer; follow up to get started.', 'won', 100],
  ['lost', 'No', 'Went another way. Record the reason.', 'lost', 0],
].map(([key, name, description, kind, probability], i) => ({ id: key, name, description, kind, probability, order: i, system: true }));

// Stage ids from the earlier 14-stage pipeline, and where each one lives now.
export const LEGACY_STAGES = {
  identified: 'prospect', outreach_pending: 'prospect', contacted: 'prospect', engaged: 'prospect', discovery_scheduled: 'prospect',
  property_assessed: 'prospect', quote_in_progress: 'prospect', proposal_sent: 'prospect', proposal_viewed: 'prospect', negotiation: 'prospect',
  nurture: 'prospect', awaiting_signature: 'verbal_yes', closed_won: 'confirmed', closed_lost: 'lost',
};

// Why a prospect said no (deal.lostReasonCode), with an optional note in deal.lostReason.
export const LOST_REASONS = [
  ['price', 'Price too high'],
  ['competitor', 'Went with another company'],
  ['diy', 'Doing it themselves'],
  ['timing', 'Not the right time'],
  ['no_response', 'Stopped responding'],
  ['scope', 'Needed services we don\'t offer'],
  ['other', 'Other'],
];

export const MARKETS = ['Franklin', 'Brentwood', 'Nashville', 'Other'];

const NEIGHBORHOODS = {
  Franklin: ['Westhaven', 'Downtown Franklin', 'Founders Pointe', 'Fieldstone Farms', "McKay's Mill", 'Berry Farms', 'Cool Springs', 'Other Franklin neighborhoods'],
  Brentwood: ['Governors Club', 'Annandale', 'Taramore', 'Witherspoon', 'Brentwood Country Club', 'Other Brentwood neighborhoods'],
  Nashville: ['Green Hills', 'Belle Meade area', 'Forest Hills area', '12 South', 'Oak Hill area', 'The Gulch', 'Downtown Nashville', 'Other Nashville neighborhoods'],
  Other: ['Other area'],
};

// name, category, description, billing unit, default frequency
const SERVICES = [
  ['Lawn Maintenance', [
    ['Lawn mowing', 'Mowing at the correct height for the season, with clippings blown off hard surfaces.', 'per_visit', 'weekly'],
    ['Edging', 'Crisp edges along walks, drives and curbs.', 'per_visit', 'weekly'],
    ['String trimming', 'Trimming around obstacles, fences and structures.', 'per_visit', 'weekly'],
    ['Blowing hard surfaces', 'Walks, drives, entries and parking areas blown clear.', 'per_visit', 'weekly'],
    ['General lawn maintenance', 'Mowing, edging, trimming and blowing as one routine visit.', 'per_visit', 'weekly'],
  ]],
  ['Landscape Maintenance', [
    ['Hedge and shrub trimming', 'Shaping and maintaining hedges and shrubs, timed to each plant.', 'per_visit', 'monthly'],
    ['Weed removal', 'Hand weeding of landscape beds and hard-surface joints.', 'per_visit', 'monthly'],
    ['Mulch installation', 'Fresh mulch installed or refreshed in landscape beds.', 'per_application', 'twice_season'],
    ['Flower bed maintenance', 'Bed upkeep: weeding, edging, deadheading and tidying.', 'per_visit', 'monthly'],
    ['Seasonal cleanup', 'Spring or fall reset of beds, lawn debris and organic material.', 'per_cleanup', 'seasonal'],
    ['Leaf removal', 'Leaves and seasonal debris cleared and hauled away.', 'per_visit', 'as_needed'],
  ]],
  ['Exterior Property Maintenance', [
    ['Pressure washing', 'Walks, entries and hardscape surfaces pressure washed.', 'per_service', 'quarterly'],
    ['Exterior signage cleaning', 'Monument and building signage cleaned.', 'per_service', 'quarterly'],
    ['Walkway cleaning', 'Walkways and entries cleaned.', 'per_service', 'monthly'],
    ['Exterior window cleaning', 'Ground-level exterior windows cleaned.', 'per_service', 'quarterly'],
    ['Landscape lighting maintenance', 'Bulb replacement and fixture checks for low-voltage landscape lighting. Electrical repairs are referred to a licensed electrician.', 'per_visit', 'quarterly'],
    ['General exterior inspections', 'Walk-around inspection of the exterior with issues documented.', 'per_visit', 'included'],
  ]],
  ['Interior Handyman Services', [
    ['HVAC filter replacement', 'Replacement of accessible HVAC return filters (filters billed at cost). Does not include HVAC system service or repair.', 'per_visit', 'quarterly'],
    ['Light bulb replacement', 'Replacement of accessible light bulbs and tubes (bulbs billed at cost). Does not include electrical wiring or fixture repair.', 'per_visit', 'as_needed'],
    ['Minor hardware adjustments', 'Tightening and adjusting cabinet, drawer and fixture hardware.', 'hourly', 'as_needed'],
    ['Door hardware maintenance', 'Inspection and adjustment of door closers, hinges, strikes and handles.', 'hourly', 'as_needed'],
    ['Minor non-structural repairs', 'Small repairs such as patching, caulking and touch-ups. No structural, electrical, plumbing or HVAC work.', 'hourly', 'as_needed'],
    ['General property walkthroughs', 'Scheduled walkthrough of the property to spot maintenance issues early.', 'per_visit', 'monthly'],
    ['Maintenance issue documentation', 'Written and photo documentation of issues found.', 'per_visit', 'included'],
    ['Vendor coordination', 'Scheduling and coordinating licensed or specialized vendors on your behalf.', 'hourly', 'as_needed'],
  ]],
  ['Property Management Support', [
    ['Preventative maintenance inspections', 'Scheduled preventative inspections with findings reported.', 'per_visit', 'quarterly'],
    ['Monthly property condition reports', 'A monthly written condition report with photos.', 'per_month', 'monthly'],
    ['Maintenance task tracking', 'Tracking open maintenance items through to completion.', 'per_month', 'monthly'],
    ['Repair recommendations', 'Prioritized recommendations for repairs and improvements.', 'per_visit', 'included'],
    ['Recurring maintenance scheduling', 'Planning and scheduling recurring maintenance tasks.', 'per_month', 'monthly'],
  ]],
  ['Licensed Trade Referrals', [
    ['Licensed trade referral', 'Electrical, plumbing, HVAC repair and other licensed work is documented and referred to a properly licensed vendor. Not performed under general handyman agreements.', 'referral', 'as_needed'],
  ]],
];

export const DEFAULT_TERMS = {
  paymentTerms: 'Monthly payments are due on the first day of each month of the agreement, beginning with the month service starts. Payment instructions are provided with each invoice.',
  weather: 'Scheduled services may be moved to the next suitable day because of rain, extreme heat, frozen ground or other unsafe conditions. Weather delays do not change the monthly payment. Visits are scheduled based on actual lawn growth, and some weekly visits may be skipped during periods of drought or dormancy.',
  exclusions: 'Unless listed in the scope of services, this agreement does not include: tree removal or work above 12 feet, irrigation repair or installation, hardscape construction, pesticide or fertilizer applications, snow and ice removal, storm damage cleanup, or any licensed trade work (electrical, plumbing, HVAC repair).',
  terms: [
    'Scope. Curb Appeal will perform the services described in this proposal at the service property for the agreement period. Work outside the described scope will be quoted separately and performed only with your approval.',
    'Schedule. Visits are scheduled on a regular route. Specific days and times may vary, and we will communicate any changes in advance where possible.',
    'Access. You agree to provide reasonable access to the service areas, including gates, and to keep areas reasonably clear of obstacles during scheduled visits.',
    'Insurance and care. Curb Appeal will take reasonable care to protect the property. Please report any concern within 48 hours of a visit so we can make it right.',
    'Changes. Material changes to the scope or pricing require a written revision of this agreement signed by both parties.',
    'Term and renewal. This agreement runs for the agreement period shown. Either party may end it with 30 days’ written notice. Amounts for services already performed remain due.',
  ].join('\n\n'),
  legalNote: 'These default terms are a plain-English starting point, not legal advice. Have a Tennessee attorney review them before relying on them.',
};

export function initialData() {
  const t = now();
  const neighborhoods = Object.entries(NEIGHBORHOODS).flatMap(([market, names]) => names.map((name, i) => ({ id: id('nbh'), market, name, order: i })));
  const services = SERVICES.flatMap(([category, items]) => items.map(([name, description, unit, frequency]) => ({
    id: id('svc'), category, name, description, unit, frequency,
    priceCents: null, laborMinutes: null, materialCents: null, internalNotes: '', active: true,
    regulated: category === 'Licensed Trade Referrals', createdAt: t,
  })));

  // ----- Luken Wealth: the first real opportunity -----
  const account = { id: id('acc'), name: 'Luken Wealth', kind: 'commercial', lifecycle: 'prospect', customerStatus: null, industry: 'Wealth management', website: '', phone: '', market: 'Brentwood', neighborhoodId: null, source: '', tags: ['commercial'], notes: '', createdAt: t, updatedAt: t, lastContactedAt: null, nextFollowUp: null };
  const property = { id: id('prp'), accountId: account.id, label: 'Luken Wealth office', address: '', city: 'Brentwood', state: 'TN', zip: '', market: 'Brentwood', neighborhoodId: null, classification: 'commercial', type: 'Office', lotSize: '', lawnSize: '', notes: '', photos: [], createdAt: t, updatedAt: t };
  const deal = {
    id: id('deal'), name: 'Luken Wealth — Commercial Property Maintenance', accountId: account.id, propertyIds: [property.id], contactId: null,
    stageId: 'prospect', stageEnteredAt: t, services: ['Lawn maintenance', 'Landscape maintenance', 'Handyman & preventative maintenance'],
    monthlyCents: null, totalCents: null, probability: 50, expectedClose: '', source: '', notes: '', tags: [],
    stageHistory: [{ stageId: 'prospect', at: t, by: 'setup' }], createdAt: t, updatedAt: t, lastActivityAt: t, nextFollowUp: null,
  };
  const common = {
    recipient: { name: '', email: '', title: '' },
    company: { name: 'Luken Wealth' },
    property: { address: '', city: 'Brentwood', state: 'TN', zip: '' },
    validUntil: '',
    paymentTerms: DEFAULT_TERMS.paymentTerms,
    terms: DEFAULT_TERMS.terms,
  };
  const li = (name, description, frequency, qty, billing = 'recurring', extra = {}) => ({ id: id('li'), serviceId: null, name, description, frequency, qty, unitCents: null, billing, autoQty: false, cost: {}, internalNote: '', ...extra });

  const lawnProgram = {
    id: id('prg'), name: 'Seasonal Commercial Lawn & Landscape Maintenance', kind: 'seasonal', months: 8, startDate: '', endDate: '', pricingDisplay: 'summary',
    description: 'A complete eight-month program that keeps the grounds consistently clean, sharp and well kept, so the property makes the right first impression on every client, employee and visitor.',
    discount: null, taxBps: 0,
    lineItems: [
      li('Lawn mowing, edging, trimming and blowing', 'Turf mowed at the correct height for the season, edges kept crisp along walks and curbs, trimming around obstacles, and all hard surfaces blown clear.', 'weekly', 3500, 'recurring', { autoQty: true }),
      li('Landscape bed weed removal', 'Beds hand weeded and kept clean and presentable.', 'monthly', 800, 'recurring', { autoQty: true }),
      li('Hedge and shrub trimming', 'Hedges and shrubs shaped and maintained, timed to each plant and subject to seasonal needs.', 'monthly', 800, 'recurring', { autoQty: true }),
      li('Mulch installation or refresh', 'Fresh mulch installed or refreshed in landscape beds.', 'twice_season', 200),
      li('General exterior appearance inspection', 'Walk-around check of the grounds during scheduled maintenance, with any issues reported to you.', 'included', null, 'included'),
    ],
  };
  const handyProgram = {
    id: id('prg'), name: 'Commercial Handyman & Preventative Maintenance', kind: 'retainer', months: null, startDate: '', endDate: '', pricingDisplay: 'summary',
    description: 'One reliable point of contact for routine office maintenance and minor property issues. Small problems are caught and handled early, larger ones are documented and coordinated with the right specialist.',
    discount: null, taxBps: 0,
    handyman: { includedHours: null, visitFrequency: '', hourlyCents: null, materialPolicy: '', emergencyPolicy: '', thirdPartyPolicy: '', cancellation: '' },
    lineItems: [
      li('Monthly maintenance retainer', 'Scheduled visits and the included labor hours each month.', 'monthly', null, 'recurring', { autoQty: true }),
      li('Scheduled property walkthroughs', 'Regular walkthroughs to spot maintenance issues early.', 'per_visit', null, 'included'),
      li('HVAC filter replacement', 'Accessible HVAC return filters replaced on schedule. Filters billed at cost. HVAC service and repair excluded.', 'quarterly', null, 'included'),
      li('Light bulb replacement', 'Accessible bulbs and tubes replaced. Bulbs billed at cost. Electrical work excluded.', 'as_needed', null, 'included'),
      li('Inspection of doors and hardware', 'Door closers, hinges, strikes and handles checked and adjusted.', 'per_visit', null, 'included'),
      li('Minor handyman repairs', 'Small non-structural repairs within the included hours.', 'as_needed', null, 'included'),
      li('Identification of maintenance issues', 'Issues found during visits are identified and reported promptly.', 'per_visit', null, 'included'),
      li('Documentation of recommended repairs', 'Written and photo documentation of recommended repairs.', 'per_visit', null, 'included'),
      li('Preventative maintenance scheduling', 'Recurring maintenance planned and scheduled.', 'monthly', null, 'included'),
      li('Coordination with specialized service providers', 'Licensed trades (electrical, plumbing, HVAC repair) coordinated on your behalf; their charges are billed separately.', 'as_needed', null, 'included'),
    ],
  };
  const proposal = (number, title, program, extra) => ({
    id: id('prop'), number, title, accountId: account.id, dealId: deal.id, propertyId: property.id, contactId: null,
    status: 'draft', archived: false, required: true, currentVersion: 1,
    versions: [{ n: 1, status: 'draft', createdAt: t, data: { title, ...common, programs: [program], ...extra } }],
    link: null, envelope: null, manualSignature: null, views: [], events: [{ at: t, type: 'created', text: 'Draft created' }],
    createdAt: t, updatedAt: t,
  });
  const propA = proposal('CA-2026-0001', 'Seasonal Commercial Lawn & Landscape Maintenance', lawnProgram, {
    intro: 'Thank you for the opportunity to care for the grounds at Luken Wealth. Your property is the first thing clients, employees and visitors see, and it should reflect the same standard they expect from your firm. This proposal sets out an eight-month maintenance program that keeps the lawn, beds and shrubs consistently clean, sharp and professional, with one fixed monthly payment and one point of contact.',
    weather: DEFAULT_TERMS.weather,
    exclusions: DEFAULT_TERMS.exclusions,
  });
  const propB = proposal('CA-2026-0002', 'Commercial Handyman & Preventative Maintenance', handyProgram, {
    intro: 'Beyond the grounds, Curb Appeal can be Luken Wealth’s reliable point of contact for routine office maintenance. Scheduled visits keep filters, lighting and hardware in order, minor issues are handled before they become disruptions, and anything that needs a licensed specialist is documented and coordinated for you.',
    weather: '',
    exclusions: 'Electrical, plumbing and HVAC repair, and any other work that requires a licensed contractor, are not performed under this agreement. They are documented and referred to appropriately licensed vendors, whose charges are billed separately. Structural repairs, roofing, and work requiring permits are also excluded.',
  });

  return {
    schema: 1,
    counters: { proposal: 2 },
    settings: {
      business: {
        name: 'Curb Appeal', owner: 'Paul Hayslip', email: 'paul@curbappealfranklin.com', website: 'https://curbappealfranklin.com',
        serviceAreas: 'Franklin, Brentwood, and Nashville, Tennessee', phone: '(615) 945-1614', address: '', paymentInstructions: '', otherContact: '',
      },
      notifyEmail: 'paul@curbappealfranklin.com',
      proposalDefaults: { validDays: 30, linkDays: 60, ...DEFAULT_TERMS },
    },
    stages: DEFAULT_STAGES,
    markets: MARKETS,
    neighborhoods,
    services,
    accounts: [account],
    contacts: [],
    properties: [property],
    deals: [deal],
    activities: [{ id: id('act'), type: 'note', accountId: account.id, dealId: deal.id, contactId: null, at: t, text: 'Opportunity created. Two draft proposals prepared: seasonal lawn & landscape (8 months) and handyman & preventative maintenance.', by: 'setup' }],
    tasks: [{ id: id('tsk'), title: 'Finish Luken Wealth proposals: contact, address, dates and pricing', due: t.slice(0, 10), priority: 'high', status: 'open', accountId: account.id, dealId: deal.id, kind: 'proposal_follow_up', repeat: null, createdAt: t, completedAt: null, notes: '' }],
    proposals: [propA, propB],
    agreements: [],
    emails: [],
    audit: [{ at: t, by: 'setup', action: 'seed', entity: 'crm', id: null, detail: 'Initial data created' }],
    webhookEvents: [],
  };
}
