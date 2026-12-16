import { THE_BASH } from '@/config/theBashConfig'

// Written for The Bash 2027. Versions are set in bash-functions/bash-agreements.js and returned by the offer APIs.
// Have a lawyer review these before anyone signs, especially the investor agreement.
// Mirrors ARTIST_AGREEMENT_VERSION and INVESTOR_AGREEMENT_VERSION in bash-functions/bash-agreements.js.
export const AGREEMENT_VERSIONS = { artist: '2027-01', investor: '2027-01' }

const cad = (value) => `$${Number(value || 0).toFixed(2)} CAD`
const eventLine = `${THE_BASH.name} ${THE_BASH.year} on ${THE_BASH.dateISO} at ${THE_BASH.venue}, Saskatoon`

export function artistAgreement(offer) {
  const isCrew = offer.role === 'crew'
  const who = isCrew ? 'crew member' : 'artist'
  return [
    {
      heading: '1. Parties and event',
      text: [
        `This agreement is between Festivall, the producer of ${THE_BASH.name}, and ${offer.name}${offer.actName ? ` (${offer.actName})` : ''} ("you"). It covers your part in ${eventLine}.`,
      ],
    },
    {
      heading: '2. Your engagement',
      text: isCrew
        ? [`You are engaged as ${offer.crewRole || 'crew'}. Your duties and shift times are set by the production lead and confirmed in writing before the event.`]
        : ['You are booked to perform one set. Festivall will confirm your set time in writing before the event.'],
    },
    {
      heading: '3. Base fee',
      text: [
        `Your base fee is ${cad(offer.basePayoutCad)}. It is payable only if you ${isCrew ? 'work your shift' : 'perform your set'}. It is paid by e-transfer within 30 days after the event.`,
      ],
    },
    {
      heading: '4. Ticket commission',
      text: [
        `You earn ${cad(offer.commissionPerTicketCad)} for every paid ticket bought with your ID code. Refunded, charged-back, and fraudulent orders do not count. Commission is paid by e-transfer within 30 days after the event.`,
      ],
    },
    {
      heading: '5. Buyer discount',
      text: [
        `Buyers who enter your ID code get ${cad(offer.buyerDiscountCad)} off their ticket. Festivall sets ticket prices and may change or end promotions. Commission already earned on paid tickets is still paid.`,
      ],
    },
    {
      heading: '6. Promotion rules',
      text: [
        'Share only your official link. Do not buy tickets for yourself or others to earn commission, do not post misleading offers, and do not use Festivall or The Bash name or logos in ways they have not approved.',
      ],
    },
    {
      heading: '7. Complimentary pass',
      text: [`You receive a complimentary ${isCrew ? 'crew' : 'artist'} pass. It is for you only and cannot be transferred.`],
    },
    {
      heading: '8. Cancellations',
      text: [
        `If you cannot perform or work your shift, tell Festivall in writing as soon as you know. The base fee is not payable, and commission already earned is still paid. If Festivall cancels your ${who} engagement without cause, the base fee is still paid. If the event is cancelled before it takes place, you receive commission earned up to the cancellation date and no base fee.`,
      ],
    },
    {
      heading: '9. Conduct and venue rules',
      text: [
        'Follow venue rules, safety instructions, and the law, including age requirements. Festivall may end your engagement early for serious misconduct. In that case the base fee is not payable.',
      ],
    },
    {
      heading: '10. Recordings and promotion',
      text: [
        'Festivall may photograph, film, and record your set and use it to promote The Bash. Festivall will not release an audio recording of your set commercially without your written consent. You keep ownership of your music and your name.',
      ],
    },
    {
      heading: '11. Name and likeness',
      text: [
        'You allow Festivall to use your name, stage name, and promotional photos to advertise your part in the event.',
      ],
    },
    {
      heading: '12. Taxes and privacy',
      text: [
        'You are responsible for your own taxes. Festivall will issue any slip the law requires. Your ID code and ticket sales data are for Festivall use only. Festivall will not share buyer personal information with you.',
      ],
    },
    {
      heading: '13. Events beyond control',
      text: [
        'Neither party is liable for a delay or failure caused by events beyond its control, such as severe weather, a government order, or a venue closure. Section 8 applies if the event is cancelled.',
      ],
    },
    {
      heading: '14. General',
      text: [
        'This agreement is governed by the laws of Saskatchewan and the federal laws of Canada that apply there. It is the full agreement about this engagement. Changes must be made in writing by both parties.',
      ],
    },
    {
      heading: '15. Electronic signature',
      text: [
        'Typing your full name and agreeing online is your signature. Festivall records the time you signed and the version of this agreement.',
      ],
    },
  ]
}

export function investorAgreement(offer) {
  const totalCapital = Number(offer.totalCapitalCad || 0)
  const inKindItems = offer.inKindItems ?? []
  const inKindTotal = inKindItems.reduce((sum, item) => sum + Number(item.valueCad || 0), 0)
  const stakes = [2, 3, 4].map((ways) => `${ways} investors: ${cad(totalCapital / ways)} each`)
  const schedule = inKindItems.length
    ? inKindItems.map((item) => {
        const label = { speaker_rig: 'Speaker rig', lights: 'Lights', other: 'Other' }[item.type] ?? 'Other'
        return `${label}${item.description ? ` (${item.description})` : ''}: ${cad(item.valueCad)}`
      })
    : ['No in-kind contribution has been recorded for this offer.']

  return [
    {
      heading: '1. Parties',
      text: [
        `This agreement is between Festivall, the producer of ${THE_BASH.name}, and the investor named in the offer ("you"). It covers your participation in ${eventLine}.`,
      ],
    },
    {
      heading: '2. Your stake',
      text: [
        `Your stake is set by the offer. The offer amount is ${cad(offer.amountCad)} for a two-way split. Total capital is ${cad(totalCapital)}, and it is divided equally among the investors in your split.`,
      ],
      bullets: stakes,
    },
    {
      heading: '3. Gross profit and profit share',
      text: [
        `Gross profit is ticket revenue plus other revenue, minus the committed costs in the event budget, measured at settlement. Investors together receive ${offer.profitSharePct ?? 50}% of gross profit if it is above zero. Each investor receives an equal share of that pool, divided by the number of investors in their split.`,
        'If gross profit is zero or negative, no profit share is paid. The offer shows projections at 25%, 50%, and 100% of ticket capacity. They are estimates, not guarantees.',
      ],
    },
    {
      heading: '4. Return of stake',
      text: [
        'Festivall will return your stake in full, whether or not the event makes a profit. Stake is returned within 30 days after the settlement statement, and no later than 90 days after the event.',
      ],
    },
    {
      heading: '5. Settlement statement',
      text: [
        'Within 30 days after the event, Festivall will send each investor a settlement statement showing ticket sales, other revenue, committed costs, gross profit, the profit pool, and each investor payout.',
      ],
    },
    {
      heading: '6. In-kind contributions',
      text: [
        `You may contribute gear or services in place of cash. Each item is recorded at the CAD value you entered and accepted. Recorded in-kind total: ${cad(inKindTotal)}. The in-kind value is credited against your stake, and you pay the remainder in cash.`,
        'You keep ownership of your gear. You must make any in-kind item available for the event on the date agreed with Festivall. If an item is not available, you pay its recorded value in cash by a date Festivall sets in writing.',
      ],
      bullets: schedule,
    },
    {
      heading: '7. Cash payment',
      text: [
        'You agree to pay the cash part of your stake by the payment deadline Festivall confirms in writing before the event.',
      ],
    },
    {
      heading: '8. Event cancellation',
      text: [
        `If ${THE_BASH.name} is cancelled before it takes place, Festivall will return any cash you paid within 30 days. In-kind items you contributed are returned to you.`,
      ],
    },
    {
      heading: '9. Nature of this arrangement',
      text: [
        'This is a private profit-participation arrangement for one event. It is not a share, loan, or ownership interest in Festivall or any company, and it is not a public offering. You have no vote, no control over event decisions, and no right to future events.',
      ],
    },
    {
      heading: '10. Confidentiality',
      text: [
        'Budget figures, deal terms, and settlement statements in this agreement and in your offer are confidential between you and Festivall.',
      ],
    },
    {
      heading: '11. Your confirmations',
      text: [
        'You confirm that you are of the age of majority where you live, that the money you put in comes from a lawful source, and that you have had the chance to get independent legal and tax advice.',
      ],
    },
    {
      heading: '12. General',
      text: [
        'This agreement is governed by the laws of Saskatchewan and the federal laws of Canada that apply there. It is the full agreement about your stake. Changes must be made in writing by both parties.',
      ],
    },
    {
      heading: '13. Electronic signature',
      text: [
        'Accepting the offer online and confirming that you have read this agreement is your signature. Festivall records the time and the version of this agreement.',
      ],
    },
  ]
}
