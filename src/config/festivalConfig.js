import { REUNION_ADMIN_UIDS } from '../../functions/admin-uids.js'
import { CALENDAR_LIVESTREAMS } from '../data/livestreams.generated.js'

// Central festival date config — update here to reflect everywhere
export const REUNION_FESTIVAL = {
  year: 2027,
  dashboardYear: 2026,
  month: 9,       // 1-indexed (for CountdownTimer props)
  day: 3,         // Friday start
  endDay: 6,      // Monday end

  admins: ['Prasenjit', 'Brandon', 'Chris'],
  adminUids: REUNION_ADMIN_UIDS,

  // Pre-built Date objects for programmatic use
  startDate: new Date('2027-09-03T12:00:00'),           // scanners & check-in (local time)
  fridayDate: new Date('2027-09-03T12:00:00-06:00'),    // lineup view (Mountain Time)
  saturdayDate: new Date('2027-09-04T12:00:00-06:00'),
  sundayDate: new Date('2027-09-05T12:00:00-06:00'),
  mondayDate: new Date('2027-09-06T12:00:00-06:00'),
  lineupRevealDate: new Date(2027, 7, 1),               // Aug 1: lineup link becomes visible
  festivalOpenDate: new Date(2027, 8, 3, 12, 0, 0),    // Sept 3 12pm: scavenger hunt opens
  gateCloseTime: '2:00 AM',                            // Nightly Front Gate closing time
  timeZone: 'America/Regina',
  location: 'Reunion Festival grounds, near Saskatoon, SK', // public; exact site is on /reunionlocation

  // Lineup clock, 24h. Hours of 24+ mean the next morning (29 = 5 AM).
  schedule: {
    gridStartHour: 8,         // lineup timeline top / first hour of each festival day
    gridEndHour: 29,          // lineup timeline bottom / end of each festival day
    genreDayBoundaryHour: 3,  // genre graph splits days at this hour
  },

  posterSplash: {
    landingPageEnabled: false,
    ticketPageEnabled: false,
    applicationPageEnabled: false,
  },

  promotions: {
    seasonal: {
      startsAt: new Date('2026-11-03T00:00:00-06:00'),
      endsAt: new Date('2026-12-25T23:59:59-06:00'),
    },
    promoCodes: {
      FAMILYFRIENDLY27: { discountPercent: 25 },
      MERRY27: { discountPercent: 25 },
    },
  },

  // Off-season: prior-year participants see a lighter ticket page between festivals.
  // override: true/false forces the mode; null follows the dates below.
  offSeason: {
    override: null,
    startsAt: new Date('2026-09-08T00:00:00-06:00'),
    endsAt: new Date('2027-01-01T00:00:00-06:00'),
    twitchChannel: 'dasrecord',
  },
  get isOffSeason() {
    const { override, startsAt, endsAt } = this.offSeason
    if (typeof override === 'boolean') return override
    const now = Date.now()
    return now >= startsAt.getTime() && now < endsAt.getTime()
  },

  // Ticket pricing info — update here each year
  pricing: {
    weekendPass: 200,
    dayPass: 100,
    mealPackage: 30,
    cashSurchargeWeekend: 30,   // admin fee per Weekend Pass for cash payment
    cashSurchargeDayPass: 15,   // admin fee per Day Pass for cash payment
    mealAdHocPrice: 15,         // à la carte meal price for ad hoc purchases
    cardFeePercent: 0.029,      // Stripe card rate; mirrored in functions/reunion-pricing.js
    cardFeeFixed: 0.3,
  },

  // Ages info
  ages: {
    'children 12 and under': 'free',
    'youth 18 and under': 'require parent or guardian',
    'door charge': 'in effect',
  },

  // Poster splash overlay colors — edit these two hexes to restyle the overlay
  poster: {
    usePlaceholders: true,   // show mock artists/workshops when none are signed yet
    colorPrimary: '#000a59',   // artist names, pricing values, year (2027 art: deep navy)
    colorAccent:  '#ffffff',   // workshops, labels, dividers (2027 art: deep violet)
    
    // Inner padding of each poster text box, in % of poster width ({ x: left/right, y: top/bottom }).
    // Text is auto-fitted to the space left inside the padding.
    padding: {
      title:     { x: 2, y: 0 },
      date:      { x: 2, y: 0 },
      year:      { x: 2, y: 0 },
      artists:   { x: 4, y: 1 },
      workshops: { x: 4, y: 1 },
    },

    // Mobile font sizes (screens < 768px)
    fontSizesMobile: {
      date:      '0.8rem',
      year:      '0.8rem',
      artists:   '0.8rem',
      workshops: '0.6rem',
      pricing:   '0.8rem',
      ages:      '0.8rem',
    },
    
    // Desktop font sizes (screens >= 768px)
    fontSizesDesktop: {
      date:      '1.0rem',
      year:      '1.0rem',
      artists:   '1.6rem',
      workshops: '1.0rem',
      pricing:   '1.0rem',
      ages:      '1.0rem',
    },
  },

  btcPayServerUrl: 'https://mainnet.demo.btcpayserver.org/api/v1/invoices?storeId=gZFHfJNEriUEU13jVjfnedP8RnQWsDg88897cNjPAp7',

  // Day Pass selectable days — derived from fridayDate/saturdayDate/sundayDate
  get dayPassOptions() {
    const fmt = (date) => date.toLocaleDateString('en-CA', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Regina'
    }).replace(/(\w+), (\w+) (\d+), (\d+)/, (_, wd, mo, d, yr) => {
      const suffix = d === '1' || d === '21' || d === '31' ? 'st' : d === '2' || d === '22' ? 'nd' : d === '3' || d === '23' ? 'rd' : 'th'
      return `${wd}, ${mo} ${d}${suffix}, ${yr}`
    })
    return [this.fridayDate, this.saturdayDate, this.sundayDate].map(d => ({ value: fmt(d), label: fmt(d) }))
  },
  get dateRangeLabel() {
    const monthName = this.fridayDate.toLocaleDateString('en-CA', {
      month: 'short',
      timeZone: 'America/Regina',
    })
    return `${monthName} ${this.day}–${this.endDay}`
  },

  // Firestore collection names
  get collections() {
    const year = this.year
    return {
      participants: `participants_${year}`,
      volunteerSlots: `volunteer_slots_${year}`,
      volunteerSignups: `volunteer_signups_${year}`,
      openDecks: `open_decks_${year}`,
      taskStatus: `task_status_${year}`,
      alerts: `alerts_${year}`,
      budget: `budget_${year}`,
      receipts: `receipts_${year}`,
      otherRevenue: `other_revenue_${year}`,
    }
  },
  get dashboardCollections() {
    const year = this.dashboardYear
    return {
      participants: `participants_${year}`,
      volunteerSlots: `volunteer_slots_${year}`,
      volunteerSignups: `volunteer_signups_${year}`,
      openDecks: `open_decks_${year}`,
      taskStatus: `task_status_${year}`,
      alerts: `alerts_${year}`,
      budget: `budget_${year}`,
      receipts: `receipts_${year}`,
      otherRevenue: `other_revenue_${year}`,
    }
  },
  get participantsCollection() { return this.collections.participants },
  get priorYearCollection() { return `participants_${this.year - 1}` },

  // Edit these menu items when each meal is finalized.
  mealMenus: {
    fridayLunch: ['Cheddar Smokies & Garlic Bread'],
    fridaySupper: ['Turkey Dinner'],
    saturdayLunch: ['Soup & Biscuits'],
    saturdaySupper: ['Bao Bun with Asian Slaw & Soy Garlic Cucumbers'],
    sundayLunch: ['Pulled Pork Sandwich with Mac & Cheese'],
    sundaySupper: ['Lemon Potato with Hummus & Dip'],
  },

  // Meals Config — programmatically generated for Lunch and Supper on main festival days
  get meals() {
    const days = [
      { label: 'Friday', key: 'friday', date: this.fridayDate },
      { label: 'Saturday', key: 'saturday', date: this.saturdayDate },
      { label: 'Sunday', key: 'sunday', date: this.sundayDate },
    ]
    const toDateStr = (d) => d.toISOString().slice(0, 10) // 'YYYY-MM-DD'
    const meals = []
    days.forEach(({ label, key, date }) => {
      const ds = toDateStr(date)
      meals.push({ label: `${label} Lunch`, time: `${ds}T12:00:00-06:00`, menu: this.mealMenus[`${key}Lunch`] })
      meals.push({ label: `${label} Supper`, time: `${ds}T18:00:00-06:00`, menu: this.mealMenus[`${key}Supper`] })
    })
    return meals
  },

  applicationPhases: {
    artistApplicationsOpen: new Date('2027-01-01T00:00:00-06:00'),
    artistApplicationsClose: new Date('2027-05-31T23:59:59-06:00'),
    vendorApplicationsClose: new Date('2027-06-30T23:59:59-06:00'),
  },

  // Volunteer team reveal phases — controls which teams appear in the application form
  volunteerPhases: {
    phase1Start: new Date('2027-08-24T12:00:00-06:00'), // Setup Crew begins
    phase1End: new Date('2027-03-15T23:59:59-06:00'),  // Phase 1: Setup Crew only (Jan 1 open)
    phase2End: new Date('2027-04-30T23:59:59-06:00'),  // Phase 2: Setup + Front Gate + Food Team + Arcade Attendant
    // Phase 3: All teams visible after phase2End
  },

  // Master ordered list of all volunteer teams (display names)
  orderedVolunteerTeams: ['Setup Crew', 'Front Gate', 'Food Team', 'Arcade Attendant', 'Stage Crew', 'Cleanup Crew', 'Artist Transportation'],

  // Teams visible per phase
  volunteerTeamsByPhase: {
    phase1: ['Setup Crew'],
    phase2: ['Setup Crew', 'Front Gate', 'Food Team', 'Arcade Attendant'],
    phase3: ['Setup Crew', 'Front Gate', 'Food Team', 'Arcade Attendant', 'Stage Crew', 'Cleanup Crew', 'Artist Transportation'],
  },

  // Volunteer shift parameters for each team (minimalist structure)
  volunteerShiftParams: {
    setupcrew: {
      label: 'Setup Crew',
      minimumLabel: 'Minimum One 8-Hour Shift PreShow',
      shift: ['10:00', '18:00'],
      days: [[8, 24, 9, 3]], // [startMonth, startDay, endMonth, endDay]
      duration: 8
    },
    frontgate: {
      label: 'Front Gate',
      minimumLabel: 'Minimum Three 2-Hour Shifts Per Weekend',
      shift: ['10:00', '24:00'],
      days: [[9, 3, 9, 5]],
      duration: 2,
      repeat: true
    },
    foodteam: {
      label: 'Food Team',
      minimumLabel: 'Minimum Two 4-Hour Shifts Per Weekend',
      shifts: [
        ['11:00', '15:00'],
        ['17:00', '21:00']
      ],
      days: [[9, 3, 9, 5]],
      duration: 4
    },
    stagecrew: {
      label: 'Stage Crew',
      minimumLabel: 'Minimum Two 4-Hour Shifts Per Weekend',
      shift: ['08:00', '24:00'],
      overnight: ['00:00', '04:00'],
      days: [[9, 3, 9, 5]],
      duration: 4
    },
    cleanupcrew: {
      label: 'Cleanup Crew',
      minimumLabel: 'Minimum One 8-Hour Shift PostShow',
      shift: ['10:00', '18:00'],
      day: [9, 7],
      duration: 8
    },
    arcadeattendant: {
      label: 'Arcade Attendant',
      minimumLabel: 'Minimum Two 4-Hour Shifts Per Weekend',
      shift: ['12:00', '24:00'],
      days: [[9, 3, 9, 5]],
      duration: 4,
      repeat: true
    },
    artisttransportation: {
      label: 'Artist Transportation',
      minimumLabel: 'Airport Pickup/Dropoff Shifts (as needed)',
      // No fixed shifts - created dynamically when artists submit travel info
      duration: 1,
      description: 'Drive artists to/from YXE airport and/or provide festival shuttle service'
    }
  },

  // Artist self-service editing (TicketPageView "Edit Artist Info" modal)
  artistEditing: {
    // Fields under application.data.* that artists may self-edit
    editableFields: [
      'mix_track_url',
      'act_description',
      'genre',
      'social_url',
      'act_website',
      'press_kit_url',
      'logo_url',
    ],
    // Logo upload constraints
    maxLogoMB: 5,
    allowedLogoMimes: ['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp'],
    // Hard cutoff: end of festival (mondayDate) plus 1 day. After this date, edits & visuals
    // selection are blocked (chips hide, save fails fast with a friendly message).
    editCutoff: new Date('2027-09-07T00:00:00-06:00'),
  },

  // Visuals picker (TicketPageView "Choose Your Visuals" modal)
  visuals: {
    // Nighttime window: a settime starting between these local hours qualifies the artist
    // for the Visuals picker. Wrap-around aware (start > end means it crosses midnight).
    // Local Mountain Time (America/Regina).
    nighttimeWindow: { start: '20:50', end: '04:00' },
    // Min/max picks per library
    selectionLimits: {
      video: { min: 1, max: 6 },
      mask: { min: 1, max: 3 },
    },
  },
  insiderTag: 'Backstage Pass',
  // Next upcoming #livestream event from Google Calendar (npm run calendar:sync); fallbackStream otherwise.
  get livestreams() {
    return CALENDAR_LIVESTREAMS.map((s) => ({ ...s, startsAt: new Date(s.startsAt) }))
  },
  get nextStream() {
    const now = Date.now()
    return this.livestreams.find((s) => s.startsAt.getTime() + s.durationMinutes * 60_000 > now)
      || this.fallbackStream
  },
  fallbackStream: {
    title: 'Next Up: joiboi',
    startsAt: new Date('2026-11-20T19:00:00-06:00'),
    durationMinutes: 180,
    timeZone: 'America/Regina',
  }
}

// Grosses up a base price so the card fee is covered, rounded up to the cent.
// Mirrors withCardFee in functions/reunion-pricing.js; keep the two in sync.
export const withCardFee = (baseCad) => {
  const { cardFeePercent, cardFeeFixed } = REUNION_FESTIVAL.pricing
  const gross = (baseCad + cardFeeFixed) / (1 - cardFeePercent)
  return Math.ceil(Math.round(gross * 1e6) / 1e4) / 100
}

// Budget categories and amounts (CAD) per year. Keys are the receipt/budget-item categories in Firestore;
// low/high are planning allowances, not quotes or approved spend. Cards flag spend above `high`.
export const BUDGET_PLANS = {
  2026: [
    { key: 'infrastructure', label: 'Infrastructure', high: 500 },
    { key: 'marketing', label: 'Marketing' },
    { key: 'food', label: 'Food' },
    { key: 'miscellaneous', label: 'Miscellaneous' },
  ],
  2027: [
    { key: 'artists', label: 'Artist fees & booking travel', low: 3000, high: 4000 },
    { key: 'sound', label: 'Sound / production', low: 1200, high: 1800 },
    { key: 'site', label: 'Site infrastructure / utilities', low: 1500, high: 2000 },
    { key: 'food', label: 'Food / kitchen', low: 2000, high: 2500 },
    { key: 'daytime', label: 'Daytime / family programming', low: 500, high: 800 },
    { key: 'art', label: 'Art / decor / lighting / video', low: 800, high: 1200 },
    { key: 'marketing', label: 'Marketing / ticketing / admin', low: 400, high: 700 },
    { key: 'sanitation', label: 'Sanitation / security / safety', low: 700, high: 1000 },
    { key: 'contingency', label: 'Contingency / reserve', low: 800, high: 1000 },
  ],
}

// Money founders have fronted and are owed back; only editorUid can change the ledger.
export const FOUNDER_PAYBACKS = {
  collection: 'founder_paybacks',
  editorUid: 'dAqoRFRNBGS8gXJ9gGAOMmIMIuO2',
  founders: [
    { key: 'brandon', label: 'Brandon', receiptName: 'Brandon Brown' },
    { key: 'prasenjit', label: 'Prasenjit', receiptName: 'Prasenjit Das' },
  ],
}
