// Bash email goes through the Vercel relay's /thebash_email route (value1/2/3 like the other routes).
const EVENT = {
  title: 'The Bash 2027',
  location: 'Cosmo Senior Center, 614 11th St E, Saskatoon, SK S7N 0G3',
  start: new Date('2027-03-09T20:00:00-06:00'),
  end: new Date('2027-03-10T02:00:00-06:00'),
}

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

// Google Calendar template link, so no .ics hosting is needed.
export function calendarUrl() {
  const fmt = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: EVENT.title,
    dates: `${fmt(EVENT.start)}/${fmt(EVENT.end)}`,
    location: EVENT.location,
    details: 'Powered by Festivall',
  })
  return `https://calendar.google.com/calendar/render?${params}`
}

// One block per line, so the body arrives as readable HTML rather than one collapsed line.
const wrap = (blocks) =>
  [
    '<!DOCTYPE html>',
    '<html><body style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#111">',
    ...blocks,
    '<hr>',
    '<p style="text-align:center;color:#666;">⟢Powered by Festivall⟣</p>',
    '</body></html>',
  ].join('\n')

const button = (href, label) =>
  `<p><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 20px;background:#111;color:#fff;text-decoration:none;border-radius:6px">${escapeHtml(label)}</a></p>`

export function createBashEmailer({ postRelay }) {
  const send = (to, subject, body) => postRelay('/thebash_email', { value1: to, value2: subject, value3: body })

  return {
    offer({ name, email, roleLabel, offerUrl }) {
      const body = wrap([
        `<p>Hi ${escapeHtml(name)},</p>`,
        `<p>Festivall wants to book you for <strong>${escapeHtml(EVENT.title)}</strong> as ${escapeHtml(roleLabel)}.</p>`,
        '<p>Review your offer and sign to lock in your pass.</p>',
        button(offerUrl, 'View your offer'),
        '<p>The Bash Team</p>',
      ])
      return send(email, 'Festivall wants to book you', body)
    },

    investorOffer({ name, email, offerUrl }) {
      const body = wrap([
        `<p>Hi ${escapeHtml(name)},</p>`,
        `<p>You're invited to invest in <strong>${escapeHtml(EVENT.title)}</strong>. Your offer shows what you'd earn across ticket sales levels and how the split changes with more investors.</p>`,
        button(offerUrl, 'View your investor offer'),
        '<p>The Bash Team</p>',
      ])
      return send(email, 'Investor offer: The Bash 2027', body)
    },

    ticket({ name, email, tierLabel, ticketUrl }) {
      const body = wrap([
        `<p>Hi ${escapeHtml(name)},</p>`,
        `<p>You're going to <strong>${escapeHtml(EVENT.title)}</strong>. Your <strong>${escapeHtml(tierLabel)}</strong> is confirmed.</p>`,
        '<p>Show this ticket at the door:</p>',
        button(ticketUrl, 'View your ticket'),
        `<p>${escapeHtml(EVENT.location)}<br>Tuesday, March 9, 2027, 8:00 PM</p>`,
        button(calendarUrl(), 'Add to calendar'),
        '<p>See you there.</p>',
      ])
      return send(email, `Your ticket: ${EVENT.title}`, body)
    },
  }
}
