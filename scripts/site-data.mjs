// Single source of truth for the public website's business details, service
// pages and location pages. `npm run site` stamps all of it into the HTML.
//
// Only facts the owner has given belong here. Leave a field empty rather than
// guessing: empty fields are simply left out of the pages and structured data.

export const SITE = 'https://curbappealfranklin.com';

export const BUSINESS = {
  // Must match the Google Business Profile name exactly.
  name: 'Curb Appeal Franklin',
  alternateName: 'Curb Appeal',
  url: `${SITE}/`,
  logo: `${SITE}/logo.png`,
  image: `${SITE}/logo.png`,
  telephone: '+1-615-945-1614',
  phoneDisplay: '(615) 945-1614',
  founder: 'Paul Hayslip',
  description: 'Year-round lawn care and landscape maintenance for homes and businesses in Franklin, Brentwood and the greater Nashville area, on one annual plan with predictable monthly pricing.',
  // Service-area business: city and state only, no street address.
  locality: 'Franklin',
  region: 'TN',
  country: 'US',
  areas: ['Franklin', 'Brentwood', 'Nashville'],
  // The official Google Business Profile link (share link from the profile, or
  // its Google Maps URL). Empty until the owner provides it.
  googleBusinessProfileUrl: '',
  // Other official profiles (Facebook, Instagram, Nextdoor...). Owner-provided only.
  sameAs: [],
  // Opening hours, owner-provided only. Example:
  // [{ days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '07:00', closes: '18:00' }]
  hours: [],
};

// Service landing pages. `id` is the anchor on /services/; `slug` the page.
// Copy describes only what the business offers (see the /services/ page).
export const SERVICES = [
  {
    id: 'comprehensive', slug: 'comprehensive-lawn-maintenance', icon: 'plan',
    name: 'Comprehensive Lawn Maintenance', short: 'Comprehensive Lawn Maintenance',
    line: 'Complete year-round exterior upkeep.',
    title: 'Year-Round Lawn Maintenance Plans in Franklin, TN | Curb Appeal Franklin',
    description: 'One annual plan for mowing, beds, shrubs, mulch, aeration, leaves and cleanups in Franklin and Brentwood, TN, with one predictable monthly price.',
    eyebrow: 'Signature service · Franklin & Brentwood, TN',
    h1: 'Year-Round Lawn & Landscape Maintenance Plans',
    lead: 'Everything your lawn and landscape need in Franklin or Brentwood, scheduled through the year and billed as one predictable monthly payment.',
    intro: [
      'Most homeowners in Franklin and Brentwood juggle a mowing crew, a separate call for mulch in spring, someone else for leaves in November, and reminders for aeration that come a month too late. A comprehensive plan replaces all of that with one agreement.',
      'We walk your property, build a maintenance schedule for your lawn, beds and shrubs, and price the full year up front. That annual price is divided into equal monthly payments, so a busy November costs the same as a quiet January, and nothing gets out of hand between visits.',
    ],
    includesTitle: 'What a plan can include',
    includes: [
      'Routine lawn mowing, edging, trimming and blowing',
      'Landscape bed maintenance and weed removal',
      'Hedge and shrub trimming, timed for each plant',
      'Mulch installation',
      'Core aeration and overseeding for tall fescue lawns',
      'Leaf removal through the fall',
      'Seasonal cleanups as the seasons change',
    ],
    includesNote: 'The exact scope for your property is confirmed after the walkthrough and written into your agreement.',
    sections: [
      { h: 'Built around a Middle Tennessee year', p: 'Most lawns in Franklin and Brentwood are tall fescue, which grows hardest in spring and fall and struggles in summer heat. Your plan follows that rhythm: cleanup, mulch and the first mowings in spring; heat-conscious mowing and weed-free beds in summer; aeration, overseeding and leaf removal in fall; and debris cleanup and dormant pruning in winter.' },
      { h: 'You always know what was done', p: 'After every visit we post a report to your online dashboard showing what was done, anything we skipped and why, and a photo of the finished work. You have one point of contact, Paul, whom you can text directly.' },
    ],
    faqs: [
      { q: 'How is the monthly price set?', a: 'After walking your property, we price the year’s maintenance and divide it into equal monthly payments. Your price is set in your annual agreement before work begins.' },
      { q: 'Do I have to include every service?', a: 'No. The plan is built around what your property actually needs. We confirm the scope with you after the walkthrough.' },
      { q: 'Do you offer plans for businesses?', a: 'Yes. Commercial properties in Franklin, Brentwood and the greater Nashville area can have the same kind of year-round agreement. See commercial lawn care.' },
    ],
    related: ['lawn-mowing', 'bed-maintenance', 'aeration'],
  },
  {
    id: 'lawn-mowing', slug: 'lawn-mowing', icon: 'mower',
    name: 'Lawn Mowing', short: 'Lawn Mowing',
    line: 'Routine mowing, edging, trimming, and blowing.',
    title: 'Lawn Mowing in Franklin & Brentwood, TN | Curb Appeal Franklin',
    description: 'Routine lawn mowing in Franklin and Brentwood, TN: mowing, edging, string trimming and blowing off hard surfaces, timed to your grass type and the season.',
    eyebrow: 'Routine maintenance · Franklin & Brentwood, TN',
    h1: 'Lawn Mowing in Franklin & Brentwood',
    lead: 'Clean stripes, crisp edges and clear walks after every visit, with mowing timed to how your grass is actually growing.',
    intro: [
      'A good mowing visit is more than cutting grass. Each visit covers mowing, edging along walks and driveways, string trimming around beds and obstacles, and blowing clippings off every hard surface, so the property looks finished when we leave.',
      'Timing matters here. Tall fescue, the most common lawn grass in Franklin and Brentwood, usually needs its first mowing in March and regular mowing by April. Warm-season Bermuda and zoysia lawns green up later and typically need regular mowing from mid to late April.',
    ],
    includesTitle: 'Every mowing visit includes',
    includes: [
      'Mowing the lawn',
      'Edging walks, the driveway and bed lines',
      'String trimming around beds, fences and obstacles',
      'Blowing clippings and debris off all hard surfaces',
    ],
    sections: [
      { h: 'Mowing through a Tennessee summer', p: 'Middle Tennessee heat is hard on cool-season lawns. Mowing practices change with the season: the cutting height and frequency are adjusted for heat and grass type through June, July and August, and frequency drops again as growth slows in the fall.' },
      { h: 'Part of a bigger picture', p: 'Mowing is the visit you see most often, so it is a natural time to keep an eye on the rest of the property. Mowing can be booked on its own or as part of a year-round maintenance plan that also covers beds, shrubs, mulch and leaves.' },
    ],
    faqs: [
      { q: 'When does mowing season start in Franklin?', a: 'For tall fescue, usually the first mowing is in March with regular mowing by April. Bermuda and zoysia start later, typically mid to late April, once fully greened up. The exact start depends on the weather each spring.' },
      { q: 'Do you mow in the winter?', a: 'Tall fescue may need an occasional mowing during mild winter stretches. Dormant Bermuda and zoysia rarely do.' },
      { q: 'Will I know when you came?', a: 'Yes. After every visit you get a report on your online dashboard with what was done and a photo of the finished work.' },
    ],
    related: ['comprehensive', 'bed-maintenance', 'hedge-trimming'],
  },
  {
    id: 'hedge-trimming', slug: 'hedge-shrub-trimming', icon: 'hedge',
    name: 'Hedge & Shrub Trimming', short: 'Hedge & Shrub Trimming',
    line: 'Neatly maintained shrubs and hedges.',
    title: 'Hedge & Shrub Trimming in Franklin, TN | Curb Appeal Franklin',
    description: 'Hedge and shrub trimming in Franklin and Brentwood, TN, timed for each plant so boxwoods stay sharp and azaleas and hydrangeas keep their blooms.',
    eyebrow: 'Landscape care · Franklin & Brentwood, TN',
    h1: 'Hedge & Shrub Trimming in Franklin & Brentwood',
    lead: 'Routine trimming and shaping that keeps hedges tidy and shrubs healthy, done at the right time for each plant.',
    intro: [
      'The most common mistake with shrubs is trimming everything on the same day. Formal evergreen hedges such as boxwood, holly and privet usually need shaping two to three times during the growing season. Spring-flowering shrubs such as azaleas and forsythia should be trimmed soon after they bloom, so next year’s flower buds are not removed.',
      'Hydrangeas are their own case: some bloom on old wood and others on new wood, so their timing differs too. We time each plant on your property rather than trimming everything at once.',
    ],
    includesTitle: 'What trimming covers',
    includes: [
      'Shaping formal hedges along walks, foundations and property lines',
      'Trimming flowering shrubs after they bloom',
      'Appropriate dormant pruning in winter',
      'Cleanup of all clippings from beds, lawn and hard surfaces',
    ],
    sections: [
      { h: 'Through the seasons', p: 'In Middle Tennessee, hedge maintenance runs through late spring and summer, and winter is the right time to prune many shrubs while they are dormant. Planning the year this way keeps shrubs full and avoids the hard cutbacks that overgrown hedges eventually need.' },
    ],
    faqs: [
      { q: 'How often should hedges be trimmed?', a: 'It depends on the plant. Formal evergreen hedges usually need shaping two to three times during the growing season; flowering shrubs are trimmed soon after they bloom.' },
      { q: 'Can trimming be part of a year-round plan?', a: 'Yes. Hedge and shrub trimming is included in our comprehensive maintenance plans, scheduled at the right times for your plants.' },
    ],
    related: ['bed-maintenance', 'mulch', 'comprehensive'],
  },
  {
    id: 'bed-maintenance', slug: 'landscape-bed-maintenance', icon: 'bed',
    name: 'Landscape Bed Maintenance', short: 'Landscape Bed Maintenance',
    line: 'Weed removal and tidy landscape beds.',
    title: 'Landscape Bed Maintenance in Franklin, TN | Curb Appeal Franklin',
    description: 'Landscape bed maintenance in Franklin and Brentwood, TN: regular weed removal, debris cleanup and crisp bed edges so beds stay clean all season.',
    eyebrow: 'Routine maintenance · Franklin & Brentwood, TN',
    h1: 'Landscape Bed Maintenance in Franklin & Brentwood',
    lead: 'Weed-free beds with crisp edges, kept that way with regular attention instead of a big cleanup every few months.',
    intro: [
      'Landscape beds are where a property shows neglect first. In a Middle Tennessee summer, weeds can take over a bed in a matter of weeks. Regular bed maintenance keeps that from happening: weeds are pulled while they are small, debris is cleared, and edges stay sharp.',
      'Because it is done on a schedule, beds never reach the point of needing a costly one-time rescue.',
    ],
    includesTitle: 'Bed maintenance includes',
    includes: [
      'Hand weed removal in landscape beds',
      'Clearing leaves, sticks and debris from beds',
      'Keeping bed edges defined',
      'Checking mulch condition and noting thin spots',
    ],
    sections: [
      { h: 'Paired with mulch and trimming', p: 'Bed maintenance works best alongside an annual mulch refresh and well-timed shrub trimming. Together they keep beds looking finished through every season, which is why all three are part of our comprehensive plans.' },
    ],
    faqs: [
      { q: 'How often are beds weeded?', a: 'It depends on your property and the season. In a year-round plan, bed maintenance is scheduled through the growing season and continues lightly through winter.' },
      { q: 'Do you install new plants or design landscapes?', a: 'Our focus is maintaining existing lawns and landscapes: weeding, edging, mulch, trimming and cleanups.' },
    ],
    related: ['mulch', 'hedge-trimming', 'seasonal-cleanups'],
  },
  {
    id: 'mulch', slug: 'mulch-installation', icon: 'mulch',
    name: 'Mulch Installation', short: 'Mulch Installation',
    line: 'Fresh mulch and professionally maintained beds.',
    title: 'Mulch Installation in Franklin & Brentwood | Curb Appeal Franklin',
    description: 'Mulch installation in Franklin and Brentwood, TN. Fresh, even mulch at the right depth that holds moisture, suppresses weeds and finishes your beds.',
    eyebrow: 'Seasonal service · Franklin & Brentwood, TN',
    h1: 'Mulch Installation in Franklin & Brentwood',
    lead: 'Fresh, evenly spread mulch that finishes your beds, holds moisture through the summer and helps keep weeds down.',
    intro: [
      'Most landscape beds look best with a full mulch refresh once a year, usually in spring, with a lighter top-up in fall where it has thinned. A total depth of about two to three inches is plenty.',
      'More is not better: mulch should never be piled against tree trunks or plant stems. Before new mulch goes down, beds are weeded and cleaned up, so the finished result lasts.',
    ],
    includesTitle: 'Mulch installation includes',
    includes: [
      'Weeding and cleaning beds before mulching',
      'Spreading mulch evenly at an appropriate depth',
      'Keeping mulch away from trunks and stems',
      'Cleanup of walks and hard surfaces afterwards',
    ],
    sections: [
      { h: 'Timing in Middle Tennessee', p: 'Spring is the main mulch season in Franklin and Brentwood, as beds are refreshed and edges are defined before the growing season. A fall top-up where needed keeps beds looking finished through winter.' },
    ],
    faqs: [
      { q: 'How often should mulch be refreshed?', a: 'A full refresh once a year, usually in spring, with a lighter top-up in fall where it has thinned.' },
      { q: 'Is mulch included in a maintenance plan?', a: 'It can be. Mulch installation is one of the services our comprehensive plans can include, scheduled for the right time of year.' },
    ],
    related: ['bed-maintenance', 'seasonal-cleanups', 'comprehensive'],
  },
  {
    id: 'aeration', slug: 'aeration-overseeding', icon: 'aerate',
    name: 'Aeration & Overseeding', short: 'Aeration & Overseeding',
    line: 'Healthier, thicker lawns.',
    title: 'Aeration & Overseeding in Franklin, TN | Curb Appeal Franklin',
    description: 'Core aeration and overseeding for tall fescue lawns in Franklin and Brentwood, TN, timed for early fall to thicken thin turf before winter.',
    eyebrow: 'Lawn health · Franklin & Brentwood, TN',
    h1: 'Aeration & Overseeding in Franklin & Brentwood',
    lead: 'Core aeration and overseeding, timed for fall, to relieve compacted soil and thicken tall fescue lawns.',
    intro: [
      'Tall fescue, the most common lawn grass in Franklin and Brentwood, thins out over a Middle Tennessee summer. Core aeration pulls small plugs of soil to relieve compaction and let air, water and seed reach the roots. Overseeding right after fills in thin areas with new grass.',
      'For tall fescue lawns, early fall is the best time, generally September into October. Warm soil and cooler air help new seed establish before winter, with less competition from weeds and summer heat.',
    ],
    includesTitle: 'The service includes',
    includes: [
      'Core aeration across the lawn',
      'Overseeding tall fescue lawns after aeration',
      'Scheduling for early fall, when conditions permit',
    ],
    sections: [
      { h: 'Bermuda and zoysia lawns', p: 'Warm-season lawns such as Bermuda and zoysia are not overseeded with fescue. They are best aerated in late spring or early summer, while they are actively growing. We confirm your grass type at the walkthrough.' },
    ],
    faqs: [
      { q: 'When is the best time to aerate and overseed in Franklin, Tennessee?', a: 'For tall fescue lawns, early fall, generally September into October.' },
      { q: 'Is aeration part of a year-round plan?', a: 'Yes. Aeration and overseeding can be included in a comprehensive plan and scheduled automatically each fall.' },
    ],
    related: ['lawn-mowing', 'leaf-removal', 'comprehensive'],
  },
  {
    id: 'leaf-removal', slug: 'leaf-removal', icon: 'leaf',
    name: 'Leaf Removal', short: 'Leaf Removal',
    line: 'Seasonal leaf and debris removal.',
    title: 'Leaf Removal in Franklin & Brentwood, TN | Curb Appeal Franklin',
    description: 'Fall leaf removal in Franklin and Brentwood, TN: lawns, landscape beds and hard surfaces cleared through the season so leaves never smother your grass.',
    eyebrow: 'Seasonal service · Franklin & Brentwood, TN',
    h1: 'Leaf Removal in Franklin & Brentwood',
    lead: 'Lawns, beds and hard surfaces cleared of leaves through the fall, so leaves never sit long enough to smother the grass.',
    intro: [
      'Leaves left on a lawn block light and hold moisture against the grass, which is especially hard on newly overseeded tall fescue in the fall. Regular leaf removal through October, November and December protects the lawn and keeps the property looking cared for.',
      'Leaf removal covers the lawn, landscape beds and hard surfaces, and continues with a final seasonal cleanup once the trees are bare.',
    ],
    includesTitle: 'Leaf removal covers',
    includes: [
      'Clearing leaves from the lawn',
      'Clearing leaves and debris from landscape beds',
      'Blowing off walks, driveways and patios',
      'A final seasonal leaf removal in December',
    ],
    sections: [
      { h: 'Why routine beats one big cleanup', p: 'In Franklin and Brentwood, leaves fall over several weeks. Waiting for one cleanup at the end means the lawn spends weeks covered. Routine visits through the season keep it clear, and remaining leaves are removed through winter.' },
    ],
    faqs: [
      { q: 'When does leaf season run in Middle Tennessee?', a: 'Leaf removal usually runs from October through December, with remaining leaves and debris cleared in winter.' },
      { q: 'Is leaf removal included in a maintenance plan?', a: 'Yes, it can be. Because plan pricing is spread evenly, a busy November costs the same as a quiet January.' },
    ],
    related: ['seasonal-cleanups', 'aeration', 'comprehensive'],
  },
  {
    id: 'seasonal-cleanups', slug: 'seasonal-cleanups', icon: 'rake',
    name: 'Seasonal Cleanups', short: 'Seasonal Cleanups',
    line: 'Property refreshes throughout the year.',
    title: 'Seasonal Yard Cleanups in Franklin, TN | Curb Appeal Franklin',
    description: 'Spring and fall yard cleanups in Franklin and Brentwood, TN: beds, lawn debris and organic buildup cleared to prepare your property for the next season.',
    eyebrow: 'Year-round care · Franklin & Brentwood, TN',
    h1: 'Seasonal Cleanups in Franklin & Brentwood',
    lead: 'A thorough property refresh as the seasons change, clearing beds, lawn debris and accumulated organic material.',
    intro: [
      'Each season leaves something behind. A spring cleanup clears winter debris from beds and the lawn so mowing, mulch and bed edging can start on a clean slate. A fall cleanup prepares the property for winter, and winter visits keep debris from building up before spring.',
      'Cleanups can be booked on their own, and they are built into our year-round plans at the right times.',
    ],
    includesTitle: 'A cleanup can include',
    includes: [
      'Clearing sticks, leaves and debris from the lawn',
      'Cleaning out landscape beds',
      'Removing accumulated organic material',
      'Blowing off walks, driveways and patios',
    ],
    sections: [
      { h: 'The year in Franklin and Brentwood', p: 'Spring cleanups usually happen in March as growth resumes. Fall cleanups follow in November, and December through February is for winter debris removal and preparing beds for spring.' },
    ],
    faqs: [
      { q: 'Does my property need maintenance in winter?', a: 'Yes. Growth slows, but leaves and debris keep falling and beds still need tending. Staying on top of winter tasks makes the spring start much easier.' },
    ],
    related: ['leaf-removal', 'mulch', 'bed-maintenance'],
  },
];

export const COMMERCIAL = { id: 'commercial', icon: 'building', name: 'Commercial Lawn Maintenance', line: 'Professional grounds maintenance for businesses.', href: '/commercial.html' };

// Location pages: what is genuinely specific to each city, plus links into
// every service page. Not duplicated templates.
export const LOCATIONS = [
  {
    slug: 'lawn-care-franklin-tn', city: 'Franklin',
    title: 'Lawn Care in Franklin, TN | Curb Appeal Franklin',
    description: 'Lawn care and landscape maintenance in Franklin, TN from a Franklin-raised owner: mowing, beds, shrubs, mulch, aeration and leaves on one year-round plan.',
    eyebrow: 'Franklin, Tennessee',
    h1: 'Lawn Care & Landscape Maintenance in Franklin, TN',
    lead: 'Year-round lawn and landscape care for Franklin homes and businesses, run by someone who grew up here.',
    body: [
      { h: 'Local, and personally accountable', p: 'Curb Appeal Franklin is owned by Paul Hayslip, who grew up in Franklin and still calls it home. Before starting Curb Appeal Franklin, Paul spent ten years in lawn care and built and sold his first company, Hayslip Lawn Care. Every Franklin customer has Paul as their one point of contact, and can text him directly at (615) 945-1614.' },
      { h: 'What Franklin lawns need', p: 'Most lawns in Franklin are tall fescue, a cool-season grass that grows best in spring and fall and struggles in the summer heat. That shapes the whole year: regular mowing begins around April, mowing is adjusted for the heat through summer, and early fall, generally September into October, is the window for core aeration and overseeding. Leaves then need regular removal through November and December.' },
      { h: 'Homes and businesses', p: 'We maintain residential properties across Franklin, as well as offices, retail and other commercial properties that need to look their best for customers every month.' },
    ],
    related: ['lawn-care-brentwood-tn'],
  },
  {
    slug: 'lawn-care-brentwood-tn', city: 'Brentwood',
    title: 'Lawn Care in Brentwood, TN | Curb Appeal Franklin',
    description: 'Lawn care and landscape maintenance in Brentwood, TN: mowing, beds, shrub trimming, mulch, fall aeration and leaf removal on one predictable monthly plan.',
    eyebrow: 'Brentwood, Tennessee',
    h1: 'Lawn Care & Landscape Maintenance in Brentwood, TN',
    lead: 'Year-round lawn and landscape maintenance for Brentwood properties, with one point of contact and a report after every visit.',
    body: [
      { h: 'One partner for the whole property', p: 'Brentwood properties often combine large lawns, established shrubs and plenty of mature trees, which means mowing, trimming, mulch and a long leaf season. Instead of coordinating several contractors, a year-round plan from Curb Appeal Franklin covers it all on one schedule, for one predictable monthly payment.' },
      { h: 'Timed for Brentwood’s seasons', p: 'Like Franklin, most Brentwood lawns are tall fescue. Spring brings cleanups, fresh mulch and the first mowings; summer calls for heat-conscious mowing and weed-free beds; early fall is the time for core aeration and overseeding; and leaves need routine removal from October into December.' },
      { h: 'You always know what was done', p: 'After every visit we post a report to your online dashboard with what was done, anything we skipped and why, and a photo of the finished work. Questions go straight to Paul by text at (615) 945-1614.' },
    ],
    related: ['lawn-care-franklin-tn'],
  },
];
