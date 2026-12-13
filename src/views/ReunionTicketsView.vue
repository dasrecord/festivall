    <script setup>
import frog_image from '@/assets/images/frog.png'
import reunion_emblem from '../assets/images/reunion_emblem_white.png'
import ticket from '@/assets/images/icons/ticket.svg'
import meals from '@/assets/images/icons/meals.svg'
import footer from '@/assets/images/poster_footer_v1.png'
import bitcoin_icon from '../assets/images/bitcoin.svg?url'

import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import axios from 'axios'
import { reunion_db } from '@/firebase'
import { collection, getDoc, getDocs, doc, setDoc } from 'firebase/firestore'
import { v4 as uuidv4 } from 'uuid'
import { REUNION_FESTIVAL, withCardFee } from '@/config/festivalConfig'
import {
  DEFAULT_SEASONAL_PROMOS,
  seasonalPromoFromData
} from '@/config/seasonalPromos'
import { logEvent } from 'firebase/analytics'
import { reunion_analytics } from '@/firebase'
import { useHead } from '@vueuse/head'

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
const { year, month, day, endDay, pricing } = REUNION_FESTIVAL
const monthName = months[month - 1]
const dateRange = `${monthName} ${day}–${endDay}, ${year}`
const weekendValidity = `12:00PM Friday ${monthName} ${day}, ${year} - 12:00PM Monday ${monthName} ${endDay}, ${year}`

useHead({
  title: `Reunion Festival ${year} — Buy Tickets | Festivall`,
  meta: [
    { name: 'description', content: `Buy your Reunion Festival ${year} tickets. Weekend passes from $${pricing.weekendPass} CAD, day passes from $${pricing.dayPass} CAD. ${dateRange} near Saskatoon, SK. 25% bitcoin discount available.` },
    { property: 'og:title', content: `Buy Reunion Festival ${year} Tickets` },
    { property: 'og:description', content: `Weekend passes from $${pricing.weekendPass} CAD — ${dateRange} near Saskatoon, SK. Camping, music, meals. Bitcoin discount available.` },
    { property: 'og:image', content: 'https://festivall.ca/reuniontickets_preview.png' },
    { property: 'og:url', content: 'https://festivall.ca/reuniontickets' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: `Buy Reunion Festival ${year} Tickets` },
    { name: 'twitter:description', content: `Weekend passes from $${pricing.weekendPass} CAD — ${dateRange} near Saskatoon, SK.` },
    { name: 'twitter:image', content: 'https://festivall.ca/reunion_preview.png' },
  ]
})

const form = ref({
  id_code_long: '',
  id_code: '',
  referral_id_code: '',
  fullname: '',
  email: '',
  phone: '',
  ticket_type: '',
  ticket_quantity: 0,
  selected_day: '',
  meal_packages: 0,
  meal_tickets_remaining: 0,
  payment_type: '',
  total_price: 0,
  paid: false,
  checked_in: false,
  timestamp: new Date().toISOString(),
  honeypot: '' // Bot trap field
})

const ticket_image = ref(ticket)
const meals_image = ref(meals)

const btcRate = ref(0)
const paymentInstructions = ref('')
const isSubmitting = ref(false)
const recaptchaToken = ref('')
const formStartTime = ref(null)
const pageLoadTime = ref(Date.now())
const mouseMovements = ref(0)
const keyboardInteractions = ref(0)

// Track user interactions for bot detection
const trackUserInteraction = () => {
  mouseMovements.value++
}

const trackKeyboardInteraction = () => {
  keyboardInteractions.value++
}

// Add event listeners for interaction tracking
onMounted(() => {
  document.addEventListener('mousemove', trackUserInteraction)
  document.addEventListener('keydown', trackKeyboardInteraction)
})

onUnmounted(() => {
  document.removeEventListener('mousemove', trackUserInteraction)
  document.removeEventListener('keydown', trackKeyboardInteraction)
})

const route = useRoute()
const promoCodeInput = ref('')
const appliedSeasonalPromo = ref(null)
const promoMessage = ref('')
const isApplyingPromo = ref(false)
const reunionToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Regina' }).format(new Date())

const getCartTotals = () => {
  const { weekendPass, dayPass, mealPackage } = REUNION_FESTIVAL.pricing
  const ticketPrice =
    form.value.ticket_type === 'Weekend Pass'
      ? weekendPass
      : form.value.ticket_type === 'Day Pass'
        ? dayPass
        : 0
  const ticketsSubtotal = ticketPrice * Number(form.value.ticket_quantity || 0)
  const mealsSubtotal = mealPackage * Number(form.value.meal_packages || 0)
  return { ticketsSubtotal, mealsSubtotal, subtotal: ticketsSubtotal + mealsSubtotal }
}

const seasonalDiscountAmount = (promo = appliedSeasonalPromo.value) => {
  if (!promo || promo.promoType === 'giveaway') return 0
  const { ticketsSubtotal, subtotal } = getCartTotals()
  if (promo.minimumSpend && subtotal < promo.minimumSpend) return 0
  const discount =
    promo.discountType === 'percent'
      ? (ticketsSubtotal * promo.discountValue) / 100
      : promo.discountValue
  return Math.min(ticketsSubtotal, discount, promo.maxDiscountAmount ?? Number.POSITIVE_INFINITY)
}

const getDiscountSummary = () => {
  const { subtotal } = getCartTotals()
  const promoDiscount = seasonalDiscountAmount()
  const bitcoinDiscount = form.value.payment_type === 'bitcoin' ? subtotal * 0.25 : 0
  return {
    seasonalDiscount: promoDiscount > bitcoinDiscount ? promoDiscount : 0,
    discount: Math.max(promoDiscount, bitcoinDiscount),
    subtotal
  }
}

const getCheckoutFiatTotal = () => {
  const { subtotal, discount } = getDiscountSummary()
  let total = subtotal - discount
  if (form.value.payment_type === 'stripe') {
    return withCardFee(Number(total.toFixed(2)))
  }
  if (form.value.payment_type === 'cash') {
    const { cashSurchargeWeekend, cashSurchargeDayPass } = REUNION_FESTIVAL.pricing
    const surcharge =
      form.value.ticket_type === 'Weekend Pass'
        ? cashSurchargeWeekend
        : form.value.ticket_type === 'Day Pass'
          ? cashSurchargeDayPass
          : 0
    total += surcharge * Number(form.value.ticket_quantity || 0)
  }
  return Number(total.toFixed(2))
}

const bitcoinAdditionalSavings = computed(() => {
  const { subtotal } = getCartTotals()
  const currentPromoDiscount = seasonalDiscountAmount()
  const bitcoinTotal = subtotal - Math.max(currentPromoDiscount, subtotal * 0.25)
  return Math.max(0, subtotal - currentPromoDiscount - bitcoinTotal)
})

const prefilledPromoCode = route.query.promo
if (typeof prefilledPromoCode === 'string') {
  promoCodeInput.value = prefilledPromoCode
}

const applyPromoCode = async (options) => {
  const keepWhenCartEmpty = options?.keepWhenCartEmpty === true
  promoMessage.value = ''
  appliedSeasonalPromo.value = null
  const code = promoCodeInput.value.trim()
  if (!code) {
    promoMessage.value = 'Enter a promotion code first.'
    calculateTotalPrice()
    return
  }

  isApplyingPromo.value = true
  try {
    const matches = await getDocs(collection(reunion_db, 'seasonal_promos'))
    const codeMatches = matches.docs.filter(
      (promoDoc) =>
        typeof promoDoc.data().promoCode === 'string' &&
        promoDoc.data().promoCode.trim().toLowerCase() === code.toLowerCase()
    )
    const fallback = DEFAULT_SEASONAL_PROMOS.find(
      (promo) => promo.promoCode.trim().toLowerCase() === code.toLowerCase() && promo.enabled
    )
    if (codeMatches.length > 1) {
      promoMessage.value = 'This code is assigned to multiple campaigns. Please contact Reunion support.'
      calculateTotalPrice()
      return
    }
    const match = codeMatches[0]
    if (!match && !fallback) {
      promoMessage.value = 'That code is invalid or no longer active.'
      calculateTotalPrice()
      return
    }

    const promo = match
      ? seasonalPromoFromData(match.id, match.data(), DEFAULT_SEASONAL_PROMOS.find((item) => item.id === match.id))
      : fallback
    if (!promo || !promo.enabled) {
      promoMessage.value = 'That code is invalid or no longer active.'
      calculateTotalPrice()
      return
    }

    const today = reunionToday()
    if ((promo.startsAt && today < promo.startsAt) || (promo.endsAt && today > promo.endsAt)) {
      promoMessage.value = 'That promotion is not active today.'
      calculateTotalPrice()
      return
    }

    appliedSeasonalPromo.value = promo
    const discount = seasonalDiscountAmount(promo)
    if (keepWhenCartEmpty && promo.promoType !== 'giveaway' && getCartTotals().subtotal === 0) {
      promoMessage.value = `${promo.name} code applied — your discount shows once you choose tickets.`
      calculateTotalPrice()
      return
    }
    if (promo.promoType !== 'giveaway' && discount <= 0) {
      appliedSeasonalPromo.value = null
      promoMessage.value = promo.minimumSpend
        ? `This code requires a minimum purchase of $${promo.minimumSpend.toFixed(2)} CAD.`
        : 'This code does not apply to the selected items.'
      calculateTotalPrice()
      return
    }

    promoMessage.value =
      promo.promoType === 'giveaway'
        ? `${promo.name} giveaway code applied.`
        : `${promo.name} code applied — $${discount.toFixed(2)} CAD off eligible tickets.`
    calculateTotalPrice()
  } catch (error) {
    console.error('Unable to validate seasonal promotion code:', error)
    promoMessage.value = 'We could not validate the code. Please try again.'
    calculateTotalPrice()
  } finally {
    isApplyingPromo.value = false
  }
}

const revalidateAppliedPromo = async () => {
  const promo = appliedSeasonalPromo.value
  if (!promo) return true

  const snapshot = await getDoc(doc(reunion_db, 'seasonal_promos', promo.id))
  if (!snapshot.exists()) {
    appliedSeasonalPromo.value = null
    promoMessage.value = 'This promotion is no longer available. Remove the code and try again.'
    return false
  }

  const current = seasonalPromoFromData(
    snapshot.id,
    snapshot.data(),
    DEFAULT_SEASONAL_PROMOS.find((item) => item.id === snapshot.id)
  )
  const today = reunionToday()
  if (
    !current.enabled ||
    current.promoCode.trim().toLowerCase() !== promoCodeInput.value.trim().toLowerCase() ||
    (current.startsAt && today < current.startsAt) ||
    (current.endsAt && today > current.endsAt)
  ) {
    appliedSeasonalPromo.value = null
    promoMessage.value = 'This promotion is no longer active. Remove the code and try again.'
    calculateTotalPrice()
    return false
  }

  appliedSeasonalPromo.value = current
  if (current.promoType !== 'giveaway' && seasonalDiscountAmount(current) <= 0) {
    promoMessage.value = current.minimumSpend
      ? `This code requires a minimum purchase of $${current.minimumSpend.toFixed(2)} CAD.`
      : 'This code does not apply to the selected items.'
    calculateTotalPrice()
    return false
  }
  return true
}

const validateReferralID = async (referral_id_code) => {
  try {
    // First validate the format - ID codes should be exactly 5 characters, alphanumeric
    if (
      !referral_id_code ||
      referral_id_code.length !== 5 ||
      !/^[a-zA-Z0-9]{5}$/.test(referral_id_code)
    ) {
      alert(
        'Invalid ID_CODE format. ID_CODEs are exactly 5 alphanumeric characters (letters and numbers only).'
      )
      return
    }

    // Track referral code usage attempt
    logEvent(reunion_analytics, 'select_content', {
      content_type: 'referral_code',
      item_id: 'referral_validation_attempt'
    })

    // Check 2025 Applications
    const docRef = doc(reunion_db, 'applications_2025', referral_id_code)
    const docSnap = await getDoc(docRef)
    if (docSnap.exists()) {
      // Track successful referral validation
      logEvent(reunion_analytics, 'select_content', {
        content_type: 'referral_code',
        item_id: 'valid_referral_artist',
        content_name: 'Artist referral validated'
      })

      alert(
        `This Festivall ID_CODE is valid!\n Thanks for supporting your friend ${docSnap.data().fullname} at Reunion ${REUNION_FESTIVAL.year}.`
      )
      return
    }

    // Check the previous Reunion ticket collection
    const previousYearRef = doc(reunion_db, REUNION_FESTIVAL.priorYearCollection, referral_id_code)
    const previousYearSnap = await getDoc(previousYearRef)
    if (previousYearSnap.exists()) {
      // Track successful referral validation
      logEvent(reunion_analytics, 'select_content', {
        content_type: 'referral_code',
        item_id: 'valid_referral_customer',
        content_name: 'Customer referral validated'
      })

      alert(
        `This Festivall ID_CODE is valid!\n Thanks for supporting your friend ${previousYearSnap.data().fullname} at Reunion ${REUNION_FESTIVAL.year}.`
      )
    } else {
      // Track invalid referral attempt
      logEvent(reunion_analytics, 'select_content', {
        content_type: 'referral_code',
        item_id: 'invalid_referral',
        content_name: 'Invalid referral code entered'
      })

      alert('Hmm, we could not find a matching Festivall ID_CODE. Please check your spelling.')
    }
  } catch (error) {
    console.error('Error validating referral ID_CODE:', error)
  }
}

const formatPhoneNumber = (phone) => {
  const cleaned = ('' + phone).replace(/\D/g, '')
  const match = cleaned.match(/^(\d{3})(\d{3})(\d{4})$/)
  if (match) {
    return `(${match[1]})${match[2]}-${match[3]}`
  }
  return phone
}

const handlePhoneInput = (event) => {
  form.value.phone = formatPhoneNumber(event.target.value)
}

const handleReferralIDInput = (event) => {
  // Only allow alphanumeric characters and limit to 5 characters
  const value = event.target.value
    .replace(/[^a-zA-Z0-9]/g, '')
    .substring(0, 5)
    .toLowerCase()
  form.value.referral_id_code = value
}

const fetchBtcRate = async () => {
  try {
    const response = await axios.get(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=cad'
    )
    btcRate.value = response.data.bitcoin.cad
  } catch (error) {
    console.error('Error fetching BTC rate:', error)
  }
}

const calculateMealTickets = () => {
  form.value.meal_tickets_remaining = form.value.meal_packages * 2
}

const calculateTotalPrice = () => {
  const totalPrice = getCheckoutFiatTotal()
  const promo = appliedSeasonalPromo.value
  const { discount } = getDiscountSummary()
  if (promo && promo.promoType !== 'giveaway' && getCartTotals().subtotal === 0) {
    promoMessage.value = `${promo.name} code applied — your discount shows once you choose tickets.`
  } else if (promo && promo.promoType !== 'giveaway' && seasonalDiscountAmount(promo) <= 0) {
    promoMessage.value = promo.minimumSpend
      ? `This code requires a minimum purchase of $${promo.minimumSpend.toFixed(2)} CAD.`
      : 'This code does not apply to the selected items.'
  } else if (promo && form.value.payment_type === 'bitcoin' && discount > seasonalDiscountAmount(promo)) {
    promoMessage.value = `${promo.name} code is valid, but the Bitcoin discount is better. Discounts do not stack.`
  } else if (promo) {
    promoMessage.value =
      promo.promoType === 'giveaway'
        ? `${promo.name} giveaway code applied.`
        : `${promo.name} code applied — $${seasonalDiscountAmount(promo).toFixed(2)} CAD off eligible tickets.`
  }

  if (form.value.payment_type === 'bitcoin') {
    // The existing Bitcoin offer and seasonal codes do not stack; apply the better discount.
    form.value.total_price = (totalPrice / btcRate.value).toFixed(8) // Store Bitcoin price
  } else {
    form.value.total_price = totalPrice
  }
}

const generatePaymentInstructions = () => {
  const { seasonalDiscount } = getDiscountSummary()
  const promoInstructions =
    appliedSeasonalPromo.value && seasonalDiscount > 0
      ? `<p>Seasonal code <strong>${appliedSeasonalPromo.value.promoCode}</strong> applied: <strong>$${seasonalDiscount.toFixed(2)} CAD</strong> off eligible tickets.</p>`
      : ''
  if (form.value.payment_type === 'etransfer') {
    paymentInstructions.value =
      `<p>Thank you, <strong>${form.value.fullname}</strong>!</p>` +
      promoInstructions +
      `<p>Please e-transfer <strong>$${form.value.total_price} CAD</strong> to <strong>humanoidtwo@gmail.com</strong>.</p>` +
      `<p>Important: include this ID code in your e-transfer message: <strong>${form.value.id_code}</strong></p>` +
      `<p><strong>Order Details</strong><br />` +
      `Full Name: ${form.value.fullname}<br />` +
      `Ticket Type: ${form.value.ticket_type}<br />` +
      `Ticket Quantity: ${form.value.ticket_quantity}<br />` +
      `Meal Packages: ${form.value.meal_packages}</p>` +
      `<p>Our system automatically checks for e-transfer payments every hour.</p>` +
      `<p>Once payment is received and matched to your ID code, your ticket is delivered automatically by email.</p>` +
      `<p>Bitcoin pricing and seasonal offers do not stack; the checkout applies the better available discount. For help, <a href='mailto:reunion@festivall.ca'>email reunion@festivall.ca</a>.</p>` +
      `<hr><p style="text-align:center;color:#666;">⟢Powered by Festivall⟣</p>`
  } else if (form.value.payment_type === 'bitcoin') {
    const discountNote =
      seasonalDiscount > 0
        ? `Seasonal promo ${appliedSeasonalPromo.value?.promoCode} applied: $${seasonalDiscount.toFixed(2)} CAD off.`
        : 'The 25% Bitcoin discount has been applied. Discounts do not stack.'
    paymentInstructions.value = `Pay with BTC Pay Server:\n ${REUNION_FESTIVAL.btcPayServerUrl}&price=${form.value.total_price}&currency=BTC \n${discountNote}\nOrder Details:\nFull Name: ${form.value.fullname}\nTicket Type: ${form.value.ticket_type}\nTicket Quantity: ${form.value.ticket_quantity}\nMeal Packages: ${form.value.meal_packages}`
  } else if (form.value.payment_type === 'cash') {
    const { cashSurchargeWeekend, cashSurchargeDayPass } = REUNION_FESTIVAL.pricing
    const feeNote =
      form.value.ticket_type === 'Weekend Pass'
        ? `$${cashSurchargeWeekend} per Weekend Pass`
        : form.value.ticket_type === 'Day Pass'
          ? `$${cashSurchargeDayPass} per Day Pass`
          : '$0'
    paymentInstructions.value = `Please bring $${form.value.total_price} CAD in cash to the front gate.\n${seasonalDiscount > 0 ? `Seasonal promo ${appliedSeasonalPromo.value?.promoCode} applied: $${seasonalDiscount.toFixed(2)} CAD off eligible tickets.\n` : ''}An admin fee (${feeNote}) is included in your total.\nOrder Details:\nFull Name: ${form.value.fullname}\nTicket Type: ${form.value.ticket_type}\nTicket Quantity: ${form.value.ticket_quantity}\nMeal Packages: ${form.value.meal_packages}\nID Code: ${form.value.id_code}`
  }
}

const textPaymentInstructions = async () => {
  try {
    const smsInstructions = paymentInstructions.value
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<li>/gi, '- ')
      .replace(/<\/li>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    await axios.post(
      'https://relayproxy.vercel.app/sms',
      {
        value1: form.value.phone,
        value2: smsInstructions,
        value3: ''
      },
      {
        headers: {
          'Content-Type': 'application/json'
        }
      }
    )
  } catch (error) {
    console.error('Error texting payment instructions:', error)
  }
}

const emailPaymentInstructions = async () => {
  try {
    const hasHtmlTag = /<[a-z][\s\S]*>/i.test(paymentInstructions.value)
    const emailInstructions = hasHtmlTag
      ? paymentInstructions.value
      : paymentInstructions.value.replace(/\n/g, '<br />')
    await axios.post(
      'https://relayproxy.vercel.app/reunion_email',
      {
        value1: form.value.email,
        value2: `Payment Instructions - Reunion ${REUNION_FESTIVAL.year}`,
        value3: emailInstructions
      },
      {
        headers: {
          'Content-Type': 'application/json'
        }
      }
    )
  } catch (error) {
    console.error('Error emailing payment instructions:', error)
  }
}

const addOrder = async () => {
  try {
    const nowIso = new Date().toISOString()
    const { discount, seasonalDiscount } = getDiscountSummary()
    const fiatTotal = getCheckoutFiatTotal()

    const participantsDocRef = doc(reunion_db, REUNION_FESTIVAL.participantsCollection, form.value.id_code)

    // Build order object conditionally to avoid undefined values
    const orderData = {
      timestamp: form.value.timestamp || nowIso,
      payment_type: form.value.payment_type || '',
      currency: 'CAD',
      fiat_total_price_cad: Number(fiatTotal) || 0,
      paid: !!form.value.paid,
      payment_reference: null,
      ticket_type: form.value.ticket_type || '',
      selected_day: form.value.selected_day || '',
      original_ticket_quantity: Number(form.value.ticket_quantity || 0),
      ticket_quantity: Number(form.value.ticket_quantity || 0),
      meal_packages: Number(form.value.meal_packages || 0),
      meal_tickets_remaining: Number(form.value.meal_tickets_remaining || 0),
      checked_in: !!form.value.checked_in,
      promo_code: appliedSeasonalPromo.value?.promoCode ?? null,
      promo_campaign_id: appliedSeasonalPromo.value?.id ?? null,
      promo_type: appliedSeasonalPromo.value?.promoType ?? null,
      promo_discount_cad: Number(seasonalDiscount.toFixed(2)),
      discount_source:
        form.value.payment_type === 'bitcoin' && discount > seasonalDiscount
          ? 'bitcoin'
          : seasonalDiscount > 0
            ? 'seasonal_promo'
            : null,
      // Critical scanning history fields for scanners
      entrance_activity_history: [],
      last_entrance_activity: null,
      meal_redemption_history: [],
      last_meal_redemption: null
    }

    // Only add btc fields if payment type is bitcoin
    if (form.value.payment_type === 'bitcoin') {
      orderData.btc_amount = Number(form.value.total_price) || 0
      orderData.btc_rate_cad = Number(btcRate.value || 0)
    }

    await setDoc(
      participantsDocRef,
      {
        id_code: form.value.id_code,
        id_code_long: form.value.id_code_long,
        status: 'customer',
        createdAt: nowIso,
        updatedAt: nowIso,
        contact: {
          fullname: form.value.fullname || '',
          email: form.value.email || '',
          phone: form.value.phone || ''
        },
        referral: {
          referral_id_code: form.value.referral_id_code || null
        },
        order: orderData,
        security: {
          recaptcha_token: recaptchaToken.value || null,
          time_on_page: Date.now() - pageLoadTime.value,
          form_fill_time: formStartTime.value ? Date.now() - formStartTime.value : null,
          mouse_movements: mouseMovements.value,
          keyboard_interactions: keyboardInteractions.value,
          user_agent: navigator.userAgent,
          submission_timestamp: Date.now()
        }
      },
      { merge: true }
    )
    console.log(`Wrote order to ${REUNION_FESTIVAL.participantsCollection}`)
  } catch (error) {
    console.error('Error writing document:', error)
    throw error
  }
}

const submitForm = async () => {
  if (isSubmitting.value) return // Prevent duplicate submissions

  try {
    isSubmitting.value = true

    // Bot prevention checks
    console.log('Running bot prevention checks...')

    // 1. Honeypot field check
    if (form.value.honeypot) {
      // Silent fail - don't alert bots
      console.log('Bot detected: honeypot filled')
      isSubmitting.value = false
      return
    }

    // 2. Timing checks
    const timeOnPage = Date.now() - pageLoadTime.value
    if (timeOnPage < 10000) {
      // Less than 10 seconds
      alert('Please take your time filling out the form.')
      isSubmitting.value = false
      return
    }

    const formFillTime = formStartTime.value ? Date.now() - formStartTime.value : 0
    if (formFillTime > 0 && formFillTime < 5000) {
      // Filled form in less than 5 seconds
      alert('Please review your information carefully.')
      isSubmitting.value = false
      return
    }

    // 3. Content validation for suspicious patterns (name only - emails legitimately contain .com/.net/etc.)
    const suspiciousPatterns = [
      'http',
      'https',
      'www.',
      'bitcoin',
      'crypto',
      'btc',
      'eth',
      'spam',
      'admin',
      'root',
      'null',
      'undefined'
    ]

    const textToCheck = form.value.fullname.toLowerCase()
    if (suspiciousPatterns.some((pattern) => textToCheck.includes(pattern))) {
      alert('Please enter valid information.')
      isSubmitting.value = false
      return
    }

    // 4. Basic validation improvements
    if (
      form.value.fullname.length < 2 ||
      form.value.fullname.length > 100 ||
      form.value.email.includes(' ') ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.value.email)
    ) {
      alert('Please enter valid information.')
      isSubmitting.value = false
      return
    }

    // 5. Phone number validation
    const phoneDigits = form.value.phone.replace(/\D/g, '')
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      alert('Please enter a valid phone number.')
      isSubmitting.value = false
      return
    }

    // 6. reCAPTCHA v3 verification
    console.log('Executing reCAPTCHA...')
    try {
      if (typeof window.grecaptcha !== 'undefined') {
        const recaptchaResponse = await window.grecaptcha.execute(
          '6LcGR5AqAAAAACvhGOLFKTqpM8PQoBmfQE7PiKhU',
          {
            action: 'ticket_purchase'
          }
        )
        recaptchaToken.value = recaptchaResponse
        console.log('reCAPTCHA completed successfully')
      } else {
        console.warn('reCAPTCHA not loaded, proceeding without it')
      }
    } catch (recaptchaError) {
      console.warn('reCAPTCHA failed:', recaptchaError)
      // Don't block submission for reCAPTCHA errors, just log them
    }

    // 7. Check for user interactions (mouse/keyboard)
    const isLocalDev = ['localhost', '127.0.0.1'].includes(window.location.hostname)
    if (!isLocalDev && (mouseMovements.value < 5 || keyboardInteractions.value < 10)) {
      console.log('Suspicious: Low user interaction detected')
      alert('Please interact with the form naturally before submitting.')
      isSubmitting.value = false
      return
    }

    // 8. Rate limiting check (simple client-side)
    const lastSubmission = localStorage.getItem('lastTicketSubmission')
    if (lastSubmission) {
      const timeSinceLastSubmission = Date.now() - parseInt(lastSubmission)
      if (timeSinceLastSubmission < 60000) {
        // 1 minute
        alert('Please wait before submitting another ticket request.')
        isSubmitting.value = false
        return
      }
    }

    // Validate that they're purchasing something
    if (form.value.ticket_quantity === 0 && form.value.meal_packages === 0) {
      alert('Please select at least one ticket or meal package.')
      isSubmitting.value = false
      return
    }

    if (!(await revalidateAppliedPromo())) {
      alert(promoMessage.value || 'The promotion code is no longer valid.')
      isSubmitting.value = false
      return
    }
    if (promoCodeInput.value.trim() && !appliedSeasonalPromo.value) {
      alert('Apply the entered promotion code before submitting your ticket order.')
      isSubmitting.value = false
      return
    }

    if (form.value.payment_type === 'bitcoin' && (!Number.isFinite(btcRate.value) || btcRate.value <= 0)) {
      alert('The Bitcoin exchange rate is unavailable. Please try again or choose another payment method.')
      isSubmitting.value = false
      return
    }

    if (!form.value.id_code) {
      form.value.id_code_long = uuidv4()
      form.value.id_code = form.value.id_code_long.slice(0, 5)
    }
    calculateTotalPrice()
    calculateMealTickets()
    generatePaymentInstructions()

    if (form.value.payment_type === 'stripe') {
      // The server recomputes the card total from the saved order before creating the session.
      await addOrder()
      const checkout = await axios.post(
        '/api/stripe/checkout',
        { kind: 'ticket', id_code: form.value.id_code },
        { headers: { 'Content-Type': 'application/json' } }
      )
      if (!checkout.data?.url) {
        throw new Error('Stripe checkout did not return a URL.')
      }
      localStorage.setItem('lastTicketSubmission', Date.now().toString())
      window.location.href = checkout.data.url
      return
    }

    // Write to database FIRST
    await addOrder()
    await textPaymentInstructions()
    await emailPaymentInstructions()

    // Only send Slack notification AFTER successful database write
    // Calculate display prices for Slack notification
    let displayPrice = ''
    if (form.value.payment_type === 'bitcoin') {
      displayPrice = `:bitcoin: ${form.value.total_price} BTC`
    } else {
      displayPrice = `:moneybag: $${getCheckoutFiatTotal()} CAD`
    }

    const response = await axios.post(
      'https://relayproxy.vercel.app/reunion_sales',
      {
        text: `:bust_in_silhouette: ${form.value.fullname}\n:email: ${form.value.email}\n:phone: ${form.value.phone}\n:ticket: ${form.value.ticket_type}\n:hash: ${form.value.ticket_quantity}\n:knife_fork_plate: ${form.value.meal_packages}\n:id: ${form.value.id_code}\n:label: ${form.value.referral_id_code || 'None'}\n${displayPrice}`
      },
      {
        headers: {
          'Content-Type': 'application/json'
        }
      }
    )
    if (response.status === 200) {
      const fiatOrderTotal = getCheckoutFiatTotal()
      // Track successful ticket purchase
      logEvent(reunion_analytics, 'purchase', {
        transaction_id: form.value.id_code,
        value: fiatOrderTotal,
        currency: 'CAD',
        items: [
          {
            item_id: form.value.ticket_type.toLowerCase().replace(' ', '_'),
            item_name: form.value.ticket_type,
            item_category: 'ticket',
            quantity: form.value.ticket_quantity,
            price: fiatOrderTotal
          }
        ],
        payment_type: form.value.payment_type
      })
      // Track successful ticket purchase with Facebook Pixel
      if (typeof fbq !== 'undefined') {
        fbq('track', 'Purchase', {
          value: fiatOrderTotal,
          currency: 'CAD',
          content_name: form.value.ticket_type,
          content_category: 'Ticket',
          content_ids: [form.value.id_code],
          num_items: form.value.ticket_quantity
        })
      }

      alert(
        'Your ticket request has been submitted successfully!\nCheck your email and phone for payment instructions.\nOur system checks for e-transfer payments every hour and auto-delivers your ticket after payment is matched.'
      )

      // Store timestamp for rate limiting
      localStorage.setItem('lastTicketSubmission', Date.now().toString())
      appliedSeasonalPromo.value = null
      promoCodeInput.value = ''
      promoMessage.value = ''

      form.value = {
        id_code_long: '',
        id_code: '',
        referral_id_code: '',
        fullname: '',
        email: '',
        phone: '',
        ticket_type: '',
        ticket_quantity: 1,
        selected_day: '',
        meal_packages: 1,
        payment_type: '',
        total_price: 0
      }
    } else {
      alert('Failed to submit the form.')
    }
  } catch (error) {
    console.error('Error submitting form:', error)
    alert('An error occurred while submitting the form. Please try again.')
  } finally {
    isSubmitting.value = false
  }
}

// Analytics tracking functions
const trackTicketSelection = (ticketType) => {
  logEvent(reunion_analytics, 'add_to_cart', {
    currency: 'CAD',
    value: ticketType === 'Weekend Pass' ? REUNION_FESTIVAL.pricing.weekendPass : REUNION_FESTIVAL.pricing.dayPass,
    items: [
      {
        item_id: ticketType.toLowerCase().replace(' ', '_'),
        item_name: ticketType,
        item_category: 'ticket',
        quantity: 1
      }
    ]
  })
}

const trackPaymentMethodSelection = (paymentType) => {
  logEvent(reunion_analytics, 'select_content', {
    content_type: 'payment_method',
    item_id: paymentType,
    content_name: paymentType === 'etransfer' ? 'E-Transfer' : 'Bitcoin'
  })
}

// Track when someone starts filling out the form
const trackFormStart = () => {
  if (!formStartTime.value) {
    formStartTime.value = Date.now()
  }
  logEvent(reunion_analytics, 'begin_checkout', {
    currency: 'CAD'
  })
}

// Track when someone adds meal packages
const trackMealSelection = (mealPackages) => {
  if (mealPackages > 0) {
    logEvent(reunion_analytics, 'add_to_cart', {
      currency: 'CAD',
      value: mealPackages * REUNION_FESTIVAL.pricing.mealPackage,
      items: [
        {
          item_id: 'meal_package',
          item_name: 'Meal Package',
          item_category: 'food',
          quantity: mealPackages,
          price: REUNION_FESTIVAL.pricing.mealPackage
        }
      ]
    })
  }
}

// Combined handlers to avoid template formatting issues
const handleTicketTypeChange = () => {
  calculateTotalPrice()
  trackTicketSelection(form.value.ticket_type)
}

const handlePaymentTypeChange = () => {
  calculateTotalPrice()
  trackPaymentMethodSelection(form.value.payment_type)
}

const handleMealPackagesInput = () => {
  calculateMealTickets()
  calculateTotalPrice()
  trackMealSelection(form.value.meal_packages)
}

onMounted(() => {
  // Track page view for ticket page
  logEvent(reunion_analytics, 'page_view', {
    page_title: 'Reunion Tickets',
    page_location: window.location.href
  })

  fetchBtcRate()
  // if (import.meta.env.MODE === 'development') {
  //   form.value = {
  //     id_code_long: 'a2c4e' + uuidv4().slice(5),
  //     id_code: 'a2c4e',
  //     referral_id_code: '1b3d5',
  //     fullname: 'Second Ticket',
  //     email: 'dasrecord@protonmail.com',
  //     phone: '(306)491-6040',
  //     ticket_type: 'Weekend Pass',
  //     ticket_quantity: 1,
  //     selected_day: 'Saturday, August 30th, 2025',
  //     meal_packages: 0,
  //     meal_tickets_remaining: 0,
  //     payment_type: 'bitcoin',
  //     total_price: calculateTotalPrice(),
  //     paid: false,
  //     checked_in: false
  //   }
  // }

  const id_code = route.params.id_code
  if (id_code) {
    form.value.referral_id_code = id_code
    console.log('Prefilled referral_id_code:', id_code)
  } else {
    console.log('No referral ID_CODE provided in the URL.')
  }
  if (typeof route.query.promo === 'string') {
    promoCodeInput.value = route.query.promo
    applyPromoCode({ keepWhenCartEmpty: true })
  }

  // Contact details handed over from the off-season ticket page
  try {
    const stored = sessionStorage.getItem('reunion_ticket_prefill')
    if (stored) {
      const { fullname, email, phone } = JSON.parse(stored)
      if (fullname) form.value.fullname = fullname
      if (email) form.value.email = email
      if (phone) form.value.phone = phone
      sessionStorage.removeItem('reunion_ticket_prefill')
    }
  } catch {
    sessionStorage.removeItem('reunion_ticket_prefill')
  }
})
</script>

<template>
  <div class="basic">
    <a href="/">
      <img
        src="@/assets/images/festivall_emblem_white.png"
        alt="Festivall Logo"
        class="logo"
        style="display: flex; align-items: center; height: auto; width: 100px; margin: auto"
      />
    </a>
    <h3 class="application-form">
      <div class="splash">
        <img
          :src="reunion_emblem"
          alt="reunion"
          class="reunion-emblem"
          style="cursor: pointer"
          @click="$router.push('/reunion')"
        />
        <img :src="frog_image" alt="frog" class="frog-image" />
      </div>
      <h1>Want to buy tickets for Reunion {{ REUNION_FESTIVAL.year }}?</h1>
      <h2>
        If you know an Artist's or Volunteer's
        <span class="highlight">Festivall ID_CODE</span><br />
        please enter it so they can earn a referral bonus.<br /><br />
      </h2>
      <h4 class="disclaimer">
        <div>
          <h1>Ticket Prices:<br /></h1>
          *Children 12 and under free!*<br />
          *Youth 18 and under must be accompanied by an adult.*<br /><br />
          <div class="bitcoin">
            <!-- <h2>
              <img :src="bitcoin_icon" alt="bitcoin" style="height: 16px; width: 16px" /> Earlybird
              pricing available until Dec 21st, 2025!
              <br />
            </h2> -->
          </div>

          <div class="ticket">
            <img :src="ticket_image" alt="meal ticket" class="icon" />
            <h2>
              <span class="highlight"> WEEKEND PASS</span><br />
              ${{ REUNION_FESTIVAL.pricing.weekendPass }} CAD/PERSON/WEEKEND<br />
              <span style="font-size: 14px">(${{ REUNION_FESTIVAL.pricing.weekendPass + REUNION_FESTIVAL.pricing.cashSurchargeWeekend }} at the gate)</span><br />
            </h2>
            <h3>
              (Valid from {{ weekendValidity }})
            </h3>
          </div>
          <div class="ticket">
            <img :src="ticket_image" alt="meal ticket" class="icon" />
            <h2>
              <span class="highlight"> DAY PASS</span><br />
              ${{ REUNION_FESTIVAL.pricing.dayPass }} CAD/PERSON/DAY<br />
              <span style="font-size: 14px">(${{ REUNION_FESTIVAL.pricing.dayPass + REUNION_FESTIVAL.pricing.cashSurchargeDayPass }} at the gate)</span><br />
            </h2>
            <h3>(Valid from 12:00PM - 12:00PM the following day)</h3>
          </div>
          <div class="ticket">
            <img :src="meals_image" alt="meals" class="icon" />
            <h2>
              <span class="highlight"> MEAL PACKAGE</span><br />
              $30 CAD/PERSON/DAY<br />
            </h2>
            <h3>
              (Includes 1 lunch and 1 supper<br />
              during scheduled service hours)
            </h3>
            <br />
            <h4>
              Our food is obtained from local Saskatchewan farmers via the Wandering Market.<br />
              Our seasonal menu will be prepared by a Red Seal chef and her team.
            </h4>
          </div>

          <div class="bitcoin">
            <h2>
              25% off if you pay in Bitcoin
              <img :src="bitcoin_icon" alt="bitcoin" style="height: 16px; width: 16px" /><br />
            </h2>
            <h3>
              <span id="btc-rate">Current Exchange Rate: ${{ btcRate }} CAD/BTC</span>
            </h3>
          </div>
        </div>
      </h4>
      <br />

      <!-- ADVANCE PURCHASE NOTICE -->
      <div
        class="advance-purchase-notice"
        style="
          background: var(--reunion-frog-green);
          color: white;
          padding: 15px;
          border-radius: 10px;
          margin: 20px 0;
          text-align: center;
          box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
        "
      >
        <h3 style="margin: 0 0 8px 0; font-size: 18px">💰 Save Money - Buy Online Now!</h3>
        <p style="margin: 0; font-size: 14px">
          Day Pass: <strong>${{ REUNION_FESTIVAL.pricing.dayPass }} online</strong> vs <strong>${{ REUNION_FESTIVAL.pricing.dayPass + REUNION_FESTIVAL.pricing.cashSurchargeDayPass }} at the gate</strong> • Weekend
          Pass: <strong>${{ REUNION_FESTIVAL.pricing.weekendPass }} online</strong> vs <strong>${{ REUNION_FESTIVAL.pricing.weekendPass + REUNION_FESTIVAL.pricing.cashSurchargeWeekend }} at the gate</strong> • Plus
          <strong>25% off with Bitcoin!</strong>
        </p>
      </div>

      <!-- FORM -->
      <form @submit.prevent="submitForm">
        <!-- Honeypot field - hidden from users but bots may fill it -->
        <div class="honeypot" style="position: absolute; left: -9999px; opacity: 0">
          <label for="website">Website (leave blank):</label>
          <input
            type="text"
            id="website"
            v-model="form.honeypot"
            tabindex="-1"
            autocomplete="off"
          />
        </div>

        <div class="form-section">
          <label for="referral_id_code">Referral ID_CODE:</label>
          <input
            type="text"
            id="referral_id_code"
            v-model="form.referral_id_code"
            placeholder="Enter a Festivall ID_CODE if you know one! (e.g., x7y8z9)"
            maxlength="5"
            @input="handleReferralIDInput"
            @blur="validateReferralID(form.referral_id_code)"
          />
        </div>
        <div class="form-section promo-code-section">
          <label for="seasonal_promo_code">Seasonal promo code:</label>
          <div class="promo-code-controls">
            <input
              id="seasonal_promo_code"
              v-model="promoCodeInput"
              type="text"
              maxlength="40"
              autocomplete="off"
              placeholder="Enter your promo code"
              @input="appliedSeasonalPromo = null; promoMessage = ''; calculateTotalPrice()"
            />
            <button type="button" :disabled="isApplyingPromo" @click="applyPromoCode">
              {{ isApplyingPromo ? 'Checking…' : appliedSeasonalPromo ? 'Update code' : 'Apply code' }}
            </button>
          </div>
        </div>
        <p v-if="promoMessage" class="promo-message" role="status">{{ promoMessage }}</p>
        <div class="form-section">
          <label for="name">Full Name:</label>
          <input
            type="text"
            id="name"
            v-model="form.fullname"
            placeholder="Please use your legal name."
            @focus="trackFormStart()"
            required
          />
        </div>
        <div class="form-section">
          <label for="email">Email:</label>
          <input
            type="email"
            id="email"
            v-model="form.email"
            placeholder="What is the best email to reach you at?"
            required
          />
        </div>
        <div class="form-section">
          <label for="phone">Phone:</label>
          <input
            type="tel"
            id="phone"
            v-model="form.phone"
            @input="handlePhoneInput"
            placeholder="123-456-7890"
            required
          />
        </div>
        <div class="form-section">
          <label for="ticket_type">Ticket Type:</label>
          <select
            id="ticket_type"
            v-model="form.ticket_type"
            @change="handleTicketTypeChange"
            required
          >
            <option value="" disabled>What kind of tickets would you like?</option>
            <option value="Weekend Pass">Weekend Pass - ${{ REUNION_FESTIVAL.pricing.weekendPass }} CAD</option>
            <option value="Day Pass">Day Pass - ${{ REUNION_FESTIVAL.pricing.dayPass }} CAD</option>
          </select>
        </div>
        <div class="form-section">
          <label for="ticket_quantity">Ticket Quantity:</label>
          <input
            type="number"
            id="ticket_quantity"
            v-model="form.ticket_quantity"
            min="0"
            @input="calculateTotalPrice"
            required
          />
        </div>
        <div class="form-section" v-if="form.ticket_type === 'Day Pass'">
          <label for="day_selection">Select Day:</label>
          <select id="day_selection" v-model="form.selected_day" required>
            <option value="" disabled>Select a day</option>
            <option
              v-for="opt in REUNION_FESTIVAL.dayPassOptions"
              :key="opt.value"
              :value="opt.value"
            >{{ opt.label }}</option>
          </select>
        </div>
        <div class="form-section">
          <label for="meal_packages">Meal Packages:</label>
          <input
            type="number"
            id="meal_packages"
            v-model="form.meal_packages"
            min="0"
            @input="handleMealPackagesInput"
          />
        </div>
        <div class="form-section">
          <label for="payment_type">Payment Type:</label>
          <select
            id="payment_type"
            v-model="form.payment_type"
            @change="handlePaymentTypeChange"
            required
          >
            <option value="" disabled>Choose a payment method.</option>
            <option value="etransfer">E-transfer</option>
            <option value="stripe">Credit / debit card (includes card processing fee)</option>
            <option value="bitcoin">Bitcoin (25% off)</option>
            <option value="cash">Cash at the door (+admin fee)</option>
          </select>
        </div>
        <div class="total">
          <div v-if="form.payment_type === 'etransfer'">
            Total Fiat Price: ${{ form.total_price }} CAD<br />
            <span v-if="bitcoinAdditionalSavings > 0" class="bitcoin">
              (You could save an additional ${{ bitcoinAdditionalSavings.toFixed(2) }} CAD by paying
              with Bitcoin)
              <br />
              <a class="highlight" href="https://festivall.ca/bitcoinmeetup">Click here</a> to book
              a free workshop with us.
            </span>
          </div>
          <div v-else-if="form.payment_type === 'stripe'">
            Total Card Price: ${{ form.total_price }} CAD (includes card processing fee)
          </div>
          <div v-else-if="form.payment_type === 'bitcoin'">
            Total Price: {{ form.total_price }} BTC
            ({{ appliedSeasonalPromo && getDiscountSummary().seasonalDiscount > 0
              ? 'best available discount applied; discounts do not stack'
              : '25% Bitcoin discount applied' }})
          </div>
          <div v-else-if="form.payment_type === 'cash'">
            Total Cash Price: ${{ form.total_price }} CAD
          </div>
          <p v-if="appliedSeasonalPromo && getDiscountSummary().seasonalDiscount > 0">
            Seasonal code discount: ${{ getDiscountSummary().seasonalDiscount.toFixed(2) }} CAD
          </p>
          <p v-else-if="appliedSeasonalPromo && form.payment_type === 'bitcoin'">
            Bitcoin pricing already gives a greater discount; seasonal offers cannot be combined.
          </p>
        </div>
        <button type="submit" :disabled="isSubmitting">
          {{ isSubmitting ? 'PROCESSING...' : 'CONFIRM' }}
        </button>
      </form>
      <div class="footer">
        <img :src="footer" alt="footer" style="max-width: 700px" />
      </div>
    </h3>
  </div>
</template>

<style scoped>
.reunion-emblem {
  border-radius: 0%;
  width: 75%;
}
.basic {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  justify-items: flex-start;
  align-items: center;
  text-align: center;
  padding: 1rem;
}
.splash {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  padding: 1rem;
}
.frog-image {
  width: 100%;
  max-width: 150px;
}

.ticket {
  display: flex;
  flex-direction: column;
  align-items: center;
  border: 1px solid var(--reunion-frog-green);
  border-radius: 15px;
  padding: 0.5rem;
  margin: 0.5rem;
}
.icon {
  float: left;
  width: 50px;
  height: auto;
}

.application-form {
  width: 80vw;
  padding: 1rem;
  border: 1px solid #ccc;
  border-radius: 15px;
}
.form-section {
  display: flex;
  flex-direction: row;
  align-items: center;
  height: auto;
  font-family: Helvetica;
  width: 100%;
}

label {
  display: flex;
  flex-direction: column;
  width: 33%;
  height: 40px;
  text-align: left;
  padding: 10px;
  background-color: var(--reunion-frog-green);
  color: white;
  border-radius: 15px 0 0 15px;
}
input,
textarea,
select {
  width: 67%;
  height: 42px;
  font-family: Helvetica;
  gap: 0.5rem;
  border-radius: 0 15px 15px 0;
  padding: 5px;
  margin: 5px;
}

.promo-code-section label {
  height: auto;
}

.promo-code-controls {
  display: flex;
  width: 67%;
  align-items: center;
  gap: 8px;
}

.promo-code-controls input {
  width: auto;
  min-width: 0;
  flex: 1;
  margin-left: 0;
  border-radius: 0 15px 15px 0;
}

.promo-code-controls button {
  width: auto;
  min-width: 105px;
  margin: 0;
  padding: 10px 12px;
  background: var(--reunion-frog-green);
  color: white;
  -webkit-text-fill-color: white;
}

.promo-code-controls button:disabled {
  background: #ccc;
}

.promo-message {
  margin: 4px 0 12px;
  color: var(--reunion-frog-green);
  font-weight: 700;
}

button {
  background-color: white;
  color: black; /* Explicit text color for iOS Safari */
  width: 100%;
  padding: 10px;
  border: none;
  border-radius: 15px;
  cursor: pointer;
  font-weight: bold;
  margin-top: 5px;
  /* iOS Safari specific fixes */
  -webkit-appearance: none;
  appearance: none;
  -webkit-text-fill-color: black;
  text-decoration: none;
  outline: none;
}
button:hover {
  background-color: var(--reunion-frog-green);
  color: white;
  -webkit-text-fill-color: white;
}
button:disabled {
  background-color: #ccc;
  color: #666;
  -webkit-text-fill-color: #666;
  cursor: not-allowed;
}
button:disabled:hover {
  background-color: #ccc;
  color: #666;
  -webkit-text-fill-color: #666;
}
.highlight {
  color: var(--reunion-frog-green);
  text-shadow: 0px 0px 5px rgba(255, 255, 255, 0.5);
}
.bitcoin {
  color: var(--bitcoin-orange);
  font-weight: bold;
}

@media (max-width: 600px) {
  .application-form {
    width: 100%;
    padding: 0.5rem;
  }

  .form-section {
    flex-direction: column;
    align-items: flex-start;
  }

  .promo-code-controls {
    width: 100%;
  }

  label {
    width: 100%;
    height: auto;
    padding: 5px;
    border-radius: 15px 15px 0 0;
  }

  input,
  textarea,
  select {
    width: 100%;
    height: auto;
    padding: 5px;
    margin: 5px 0;
    border-radius: 0 0 15px 15px;
  }

  button {
    padding: 5px;
  }

  .basic {
    padding: 0.5rem;
  }

  .form-section,
  label,
  input,
  textarea,
  select,
  button {
    font-size: 0.8rem;
  }
}
.footer {
  background-color: white;
  padding: 1rem;
  border-radius: 15px;
  margin-top: 1rem;
}
.footer img {
  width: 100%;
  max-width: 700px;
}
</style>
