// The Bash 2027, powered by Festivall. One-off birthday event (not named as such publicly).
// Same shape as REUNION_FESTIVAL so the shared Festivall views can read either one.

export const THE_BASH = {
  name: 'The Bash',
  tagline: '⟢Powered by Festivall⟣',
  year: 2027,
  date: 'Tuesday, March 9, 2027',
  dateISO: '2027-03-09',
  startTime: '8:00 PM',
  endTime: '2:00 AM',
  venue: 'Cosmo Senior Center',
  // Street address for one-click directions. Fill these in before the ticket page goes live.
  address: {
    street: '614 11th St E',
    city: 'Saskatoon',
    province: 'SK',
    postalCode: 'S7N 0G3',
  },
  get directionsQuery() {
    const { street, city, province, postalCode } = this.address
    return [this.venue, street, city, province, postalCode].filter(Boolean).join(', ')
  },
  get googleMapsUrl() {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(this.directionsQuery)}`
  },
  get appleMapsUrl() {
    return `https://maps.apple.com/?q=${encodeURIComponent(this.directionsQuery)}`
  },
  capacity: 300,
  minimumAge: 19,
  salesClose: 'capacity',

  // Local start and end of the event. Mountain offset, matching REUNION_FESTIVAL.
  startDate: new Date('2027-03-09T20:00:00-06:00'),
  endDate: new Date('2027-03-10T02:00:00-06:00'),

  // Lineup clock, 24h. Hours of 24+ mean the next morning (26 = 2 AM).
  schedule: {
    gridStartHour: 20,
    gridEndHour: 26,
    genreDayBoundaryHour: 3,
  },

  pricing: {
    door: 30,              // at the door, cash or card
    reunionDiscountPercent: 50, // ticket only, one ticket per valid Reunion 2026 ID code
    drinkPrice: 5,         // per drink, paid online with the ticket
    maxDrinksPerOrder: 5,  // mirrors MAX_DRINKS_PER_ORDER in bash-functions/bash-pricing.js
    cardFeePercent: 0.029,      // Stripe card rate, passed on to buyer
    cardFeeFixed: 0.3,
  },

  // Online price moves up as the ladder steps. Mirrored in bash-functions/bash-pricing.js.
  // Early bird ends at the close of Jan 31 2027 (Saskatoon) or at 100 tickets, whichever is first.
  priceLadder: [
    { id: 'early_bird', label: 'Early bird', price: 20, endsAt: '2027-02-01T06:00:00Z', maxTickets: 100 },
    { id: 'regular', label: 'Regular', price: 25 },
  ],

  // DJ booking terms, shown on the "Festivall wants to book you" offer. Mirrors ARTIST_TERMS in bash-functions.
  artistTerms: {
    basePayoutCad: 50,         // paid by e-transfer once the DJ has performed
    commissionPerTicketCad: 3, // per ticket bought with the DJ's ID code
    buyerDiscountCad: 5,       // flat amount off the ticket for buyers using a DJ ID code
  },

  // Tickets: refunds until this many days before the event; transferable.
  tickets: {
    refundCutoffDays: 7,
    transferable: true,
  },

  lineup: {
    maxArtists: 6,         // room to add a last-minute act
    // Names are the initial lineup; they are not yet linked to Firestore participants.
    artists: ['JustAmber', 'DJ Kade', 'Kris Jones', 'Snakeman', 'Das Record'],
  },

  // Livestream is undecided; off until resources and time allow.
  livestream: false,

  // Reunion 2026 participants can use their Festivall ID code for a discount.
  // Codes are checked against this Reunion collection before checkout.
  reunionDiscountSource: {
    collection: 'participants_2026',
    project: 'reunionfestivall',
  },

  // Roles are granted per Auth UID. The owner and Kayla's succession access are both 'owner'.
  // Editor and scanner grants are stored in Firestore once the role system is built.
  roles: {
    'dAqoRFRNBGS8gXJ9gGAOMmIMIuO2': 'owner',   // blessedcoastfestival@protonmail.com
    'OseGteI8YXguwd71w31xGY1kzQc2': 'owner',   // cardiff.kayla@gmail.com (succession)
    'x5meq4OygGdl5Mbty91nXVFCZHI2': 'editor',  // kris@fusecollective.ca
  },
  get adminUids() {
    return Object.keys(this.roles)
  },

  // Each event gets its own Firebase data project. Auth stays in festivall-6969.
  dataProject: 'thebashfestivall',
  // Succession: Kayla takes over if needed. Laurel is a later backup. Keep it simple for now.
  succession: { primary: 'Kayla', backup: 'Laurel' },
}
