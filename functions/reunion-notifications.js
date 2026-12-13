import { REUNION_YEAR } from './reunion-pricing.js'

// Delivery side effects for card payments. Email goes out before Slack, so a Slack
// failure makes the webhook retry; the email may then be sent twice, which is acceptable.
export function createReunionNotifier({ postRelay, ticketTemplate, year = REUNION_YEAR }) {
  const ticketSubject = `Reunion ${year}`

  async function deliverTicket({ participant, idCode }) {
    const email = participant.contact?.email
    const fullname = participant.contact?.fullname || ''

    if (!email) {
      await postRelay('/reunion_sales', {
        text: `:warning: Card payment received but no contact email on file\n:id: ${idCode}\n:bust_in_silhouette: ${fullname}`
      })
      return
    }

    const body = ticketTemplate.replace('{name}', fullname).replace('{id_code}', idCode)
    await postRelay('/reunion_email', { value1: email, value2: ticketSubject, value3: body })
    await postRelay('/reunion_sales', {
      text: `:credit_card: Card payment received — ticket auto-delivered to *${fullname}*.\n:ticket: \`${idCode}\``
    })
  }

  async function deliverMeal({ participant, entry, idCode }) {
    const email = participant.contact?.email
    const fullname = participant.contact?.fullname || ''
    const { meal_quantity: mealQuantity, fiat_total: fiatTotal } = entry

    if (email) {
      const body =
        `<p>Hi <strong>${fullname}</strong>,</p>` +
        `<p>Your payment of <strong>$${fiatTotal} CAD</strong> has been received and <strong>${mealQuantity} meal ticket(s)</strong> have been added to your account.</p>` +
        `<p>You can view your updated ticket at:<br><a href="https://festivall.ca/reunionticket">https://festivall.ca/reunionticket</a></p>` +
        `<p>Enter your ID code: <strong>${idCode}</strong></p>` +
        `<p>See you at Reunion ${year}!</p>` +
        `<p>The Reunion Team</p>` +
        `<hr><p style="text-align:center;color:#666;">⟢Powered by Festivall⟣</p>`
      await postRelay('/reunion_email', {
        value1: email,
        value2: `Reunion ${year} — Meal Tickets Added`,
        value3: body
      })
    }

    await postRelay('/reunion_food', {
      blocks: [{
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `:fork_and_knife: CARD MEAL AUTO-APPROVED\n:bust_in_silhouette: ${fullname}\n:id: ${idCode}\n:knife_fork_plate: +${mealQuantity} meal ticket(s)\n:moneybag: $${fiatTotal} CAD received\n:white_check_mark: Approved by: stripe`
        }
      }]
    })
  }

  return { deliverTicket, deliverMeal }
}
