import { createRouter, createWebHistory, type RouteLocationNormalized } from 'vue-router'
import ExternalRedirect from '../components/ExternalRedirect.vue'
import HomeView from '../views/HomeView.vue'
import FuseCollectiveView from '@/views/FuseCollectiveView.vue'
import ReunionView from '@/views/ReunionView.vue'
import BashView from '@/views/BashView.vue'
import BashTicketsView from '@/views/BashTicketsView.vue'
import BashSuccessView from '@/views/BashSuccessView.vue'
import BashArtistOfferView from '@/views/BashArtistOfferView.vue'
import BashAgreementsView from '@/views/BashAgreementsView.vue'
import BashArtistAdminView from '@/views/BashArtistAdminView.vue'
import BashDoorView from '@/views/BashDoorView.vue'
import BashBarView from '@/views/BashBarView.vue'
import BashBudgetView from '@/views/BashBudgetView.vue'
import BashHubView from '@/views/BashHubView.vue'
import BashInvestorAdminView from '@/views/BashInvestorAdminView.vue'
import BashInvestorOfferView from '@/views/BashInvestorOfferView.vue'
import BashTicketPassView from '@/views/BashTicketPassView.vue'
import ReunionAmenitiesView from '../views/ReunionAmenitiesView.vue'
import ReunionFamilyView from '@/views/ReunionFamilyView.vue'
import SeasonalPromoView from '@/views/SeasonalPromoView.vue'
import SeasonalPromoAdminView from '@/views/SeasonalPromoAdminView.vue'
import LabelSheetEditorView from '@/views/LabelSheetEditorView.vue'
import ReunionTrickOrTreatPosterView from '@/views/ReunionTrickOrTreatPosterView.vue'
import ReunionTeamView from '@/views/ReunionTeamView.vue'
import ReunionSoundsystemView from '@/views/ReunionSoundsystemView.vue'
import ReunionLineupView from '@/views/ReunionLineupView.vue'
import TicketScanner from '@/views/TicketScannerView.vue'
import MealScanner from '@/views/MealScannerView.vue'
import SelfCheckInView from '@/views/SelfCheckInView.vue'
import SelfMealServiceView from '@/views/SelfMealServiceView.vue'
import BlessedCoastView from '@/views/BlessedCoastView.vue'
import FestivallLogin from '@/views/LoginView.vue'
import Dashboard from '@/views/FestivallDashboard.vue'
import BlessedCoastLineupView from '@/views/BlessedCoastLineupView.vue'
import SynergisticView from '@/views/SynergisticView.vue'
import PlaceHolderView from '@/views/PlaceHolderView.vue'
import SoundTechView from '@/views/SoundTechView.vue'
import ArtPhotographyView from '@/views/ArtPhotographyView.vue'
import ServicesView from '@/views/ServicesView.vue'
import CodingWebDevView from '@/views/CodingWebDevView.vue'
import TestimonialsView from '@/views/TestimonialsView.vue'
import DasButtonsView from '@/views/DasButtonsView.vue'
import DasRecordView from '@/views/DasRecordView.vue'
import DasRecordTimelineView from '@/views/DasRecordTimelineView.vue'
import WorkshopSignupView from '@/views/WorkshopSignupView.vue'
import ReunionApplicationView from '@/views/ReunionApplicationView.vue'
import ReunionTicketsView from '@/views/ReunionTicketsView.vue'
import ReunionContactView from '@/views/ReunionContactView.vue'
import ContractPage from '@/views/ContractPageView.vue'
import IDCodeInput from '@/views/IDCodeInput.vue'
import StageRider from '@/views/StageRider.vue'
import StarcrossedDemos from '@/views/StarcrossedDemos.vue'
import HotspotView from '@/views/HotspotView.vue'
import ReunionArtistResponsibilities from '@/views/ReunionArtistResponsibilitiesView.vue'
import ReunionVolunteerResponsibilities from '@/views/ReunionVolunteerResponsibilitiesView.vue'
import ReunionWorkshopResponsibilities from '@/views/ReunionWorkshopResponsibilitiesView.vue'
import ReunionVendorResponsibilities from '@/views/ReunionVendorResponsibilitiesView.vue'
import ReunionSlack from '@/views/ReunionSlack.vue'
import TicketPageView from '@/views/TicketPageView.vue'
import ReunionStripeSuccessView from '@/views/ReunionStripeSuccessView.vue'
import ReunionStripeFailureView from '@/views/ReunionStripeFailureView.vue'
import ReunionVolunteerWelcome from '@/views/ReunionVolunteerWelcomeView.vue'
import ReunionVolunteerSignupView from '@/views/ReunionVolunteerSignupView.vue'
import ReunionArtInstallationResponsibilitiesView from '@/views/ReunionArtInstallationResponsibilitiesView.vue'
import ReunionMapView from '@/views/ReunionMapView.vue'
import OnyxView from '@/views/OnyxView.vue'
import ScavengerHuntView from '@/views/ScavengerHuntView.vue'
import ReunionFAQView from '@/views/ReunionFAQView.vue'
import ApplicantDetailView from '@/views/ApplicantDetailView.vue'
import ReunionSetupCrewManual from '@/views/ReunionSetupCrewManual.vue'
import ReunionFoodTeamManual from '@/views/ReunionFoodTeamManual.vue'
import ReunionFrontGateManual from '@/views/ReunionFrontGateManual.vue'
import ReunionStageCrewManual from '@/views/ReunionStageCrewManual.vue'
import ReunionCleanupCrewManual from '@/views/ReunionCleanupCrewManual.vue'
import ReunionArcadeAttendantManual from '@/views/ReunionArcadeAttendantManual.vue'
import AdminTaskManager from '@/views/AdminTaskManager.vue'
import AdminVolunteerSlotsView from '@/views/AdminVolunteerSlotsView.vue'
import BudgetView from '@/views/BudgetView.vue'
import AdminInventoryView from '@/views/AdminInventoryView.vue'
import AdminPromoPassView from '@/views/AdminPromoPassView.vue'
import BitcoinWalletView from '@/views/BitcoinWalletView.vue'
import ReceiptTrackerView from '@/views/ReceiptTrackerView.vue'
import MedPrepView from '@/views/MedPrepView.vue'
import MedPrepApplicationView from '@/views/MedPrepApplicationView.vue'
import MedPrepAdminView from '@/views/MedPrepAdminView.vue'
import MedPrepContractView from '@/views/MedPrepContractView.vue'
import MedPrepCVView from '@/views/MedPrepCVView.vue'
import ReunionGenreMapView from '@/views/ReunionGenreMapView.vue'
import BitcoinBlockPartyView from '@/views/BitcoinBlockPartyView.vue'
import BitcoinBlockPartyArchiveView from '@/views/BitcoinBlockPartyArchiveView.vue'
import BitcoinBlockPartyMapView from '@/views/BitcoinBlockPartyMapView.vue'
import BitcoinBlockPartyPosterView from '@/views/BitcoinBlockPartyPosterView.vue'
import BitcoinQuizView from '@/views/BitcoinQuizView.vue'
import BitcoinBlockPartyApplicationView from '@/views/BitcoinBlockPartyApplicationView.vue'
import AdminBitcoinBlockPartyView from '@/views/AdminBitcoinBlockPartyView.vue'
import AdminShortLinksView from '@/views/AdminShortLinksView.vue'
import SongRequestView from '@/views/SongRequestView.vue'
import { REUNION_FESTIVAL } from '@/config/festivalConfig.js'
import { setLivestreamIntakePrivacy } from '@/firebase.js'


const routes = [
  {
    path: '/',
    name: 'home',
    component: HomeView,
    meta: { showHeader: true }
  },
  {
    path: '/about',
    name: 'about',
    component: () => import('../views/AboutView.vue'),
    meta: { showHeader: true }
  },
  {
    path: '/art-and-photography',
    name: 'art-and-photography',
    component: ArtPhotographyView,
    meta: { showHeader: true }
  },
  { path: '/art&photography', redirect: '/art-and-photography' },
  {
    path: '/workshopsignup',
    name: 'workshopsignup',
    component: WorkshopSignupView
  },
  {
    path: '/bitcoinmeetup',
    name: 'bitcoinmeetup',
    component: ExternalRedirect,
    props: { url: 'https://calendar.app.google/18VPBcwYU6HLcpL98' }
  },
  {
    path: '/blessedcoast',
    name: 'blessedcoast',
    component: BlessedCoastView
  },
  {
    path: '/blessedcoastlineup',
    name: 'blessedcoastlineup',
    component: BlessedCoastLineupView
  },
  {
    path: '/boilerroom',
    name: 'boilerroom',
    component: ExternalRedirect,
    props: { url: 'https://www.eventbrite.ca/e/nightmarket-yxe-presents-boiler-room-tickets-1549944940039' }
  },
  {
    path: '/cakeaway',
    name: 'cakeaway',
    component: ExternalRedirect,    
  },
  {
    path: '/coding-and-webdev',
    name: 'coding-and-webdev',
    component: CodingWebDevView,
    meta: { showHeader: true }
  },
  { path: '/coding&webdev', redirect: '/coding-and-webdev' },
  {
    path: '/fusecollective', 
    name: 'fusecollective',
    component: FuseCollectiveView,
    meta: { showHeader: true }
  },
  {
    path: '/dasrecord',
    name :'dasrecord',
    component: DasRecordView,
    meta: { showHeader: false }
  },
  {
    path: '/dasrecord/timeline',
    name: 'dasrecord-timeline',
    component: DasRecordTimelineView,
    meta: { showHeader: false }
  },
  { path: '/das-record', redirect: '/dasrecord' },
  {
    path: '/onyx',
    name: 'onyx',
    component: OnyxView
  },
  {
    path: '/hotspot',
    name: 'hotspot',
    component: HotspotView
  },
  {
    path: '/howitallworks',
    name : 'howitallworks',
    component: ExternalRedirect,
    props: { url: 'https://docs.google.com/drawings/d/1HT9VhiBSHEqSnQuH8m_NmaijO5sl8W91U-P3bqyY_HM/edit?usp=sharing' }

  },
  {
    path: '/login',
    name: 'login',
    component: FestivallLogin
  },
  {
    path: '/collaborate',
    name: 'collaborate',
    component: ReunionSlack
  },
  {
    path: '/dashboard',
    name: 'dashboard',
    component: Dashboard,
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/bash',
    name: 'dashboard-bash',
    component: BashHubView,
    meta: { showHeader: false, requiresAuth: true }
  },
  {
    path: '/dashboard/applicant/:id',
    name: 'applicant-detail',
    component: ApplicantDetailView,
    meta: { requiresAuth: true }
  },
  {
    path: '/dashboard/budget',
    name: 'dashboard-budget',
    component: BudgetView,
    meta: { requiresAuth: true }
  },
  {
    path: '/dashboard/promo-passes',
    name: 'dashboard-promo-passes',
    component: AdminPromoPassView,
    meta: { requiresAuth: true }
  },
  {
    path: '/dashboard/seasonal-promos',
    name: 'dashboard-seasonal-promos',
    component: SeasonalPromoAdminView,
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/inventory',
    name: 'admin-inventory',
    component: AdminInventoryView,
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/tasks',
    name: 'admin-task-manager',
    component: AdminTaskManager,
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/volunteer-slots',
    name: 'admin-volunteer-slots',
    component: AdminVolunteerSlotsView,
    meta: { requiresAuth: true }
  },
  // Alias for admin volunteer tasks (human-friendly path)
  { path: '/admin/volunteer-tasks', redirect: { name: 'admin-volunteer-slots' } },
  {
    path: '/reunioncontract',
    name: 'EnterIDCode',
    component: IDCodeInput
  },
  { path: '/reunioncontract/:id_code', 
    name: 'ContractPage',
    component: ContractPage
  },
  {
    path: '/reunionticket',
    name: 'reunionticket',
    component: IDCodeInput
  },
  {
    path: '/reunionticket/:id_code',
    name: 'TicketPage',
    component: TicketPageView
  },
  {
    path: '/reunion-stripe-success',
    name: 'reunion-stripe-success',
    component: ReunionStripeSuccessView
  },
  {
    path: '/reunion-stripe-failure',
    name: 'reunion-stripe-failure',
    component: ReunionStripeFailureView
  },
  {
    // Checkout sessions created before the split still use the old URL.
    path: '/reunion-stripe-return',
    redirect: (to: RouteLocationNormalized) => ({
      path: to.query.status === 'success' ? '/reunion-stripe-success' : '/reunion-stripe-failure',
      query: { kind: to.query.kind, id_code: to.query.id_code }
    })
  },
  { path : '/dasbuttons',
    name : 'dasbuttons',
    component: DasButtonsView,
    meta: { requiresAuth: true, showHeader: false }
  },
  {
    path : '/livestream',
    name: 'livestream',
    component: ExternalRedirect,
    props: { url: 'https://twitch.tv/dasrecord' }
  },
  {
    path: '/placeholder',
    name: 'placeholder',
    component: PlaceHolderView,
    meta: { showHeader: true }
  },
  {
    path: '/reunion',
    name: 'reunion',
    component: ReunionView,
    meta: { showHeader: false }
  },
  {
    path: '/bash',
    name: 'bash',
    component: BashView,
    meta: { showHeader: false }
  },
  {
    path: '/bash/tickets',
    name: 'bash-tickets',
    component: BashTicketsView,
    meta: { showHeader: false }
  },
  {
    path: '/bash/success',
    name: 'bash-success',
    component: BashSuccessView,
    meta: { showHeader: false }
  },
  {
    path: '/bash/artist/:code',
    name: 'bash-artist-offer',
    component: BashArtistOfferView,
    meta: { showHeader: false }
  },
  {
    path: '/bash/investor/:token',
    name: 'bash-investor-offer',
    component: BashInvestorOfferView,
    meta: { showHeader: false }
  },
  {
    path: '/bash/scavengerhunt',
    name: 'bash-scavengerhunt',
    component: ScavengerHuntView,
    props: { bash: true },
    meta: { showHeader: false }
  },
  {
    path: '/bash/agreements/:kind(artist|investor)',
    name: 'bash-agreements',
    component: BashAgreementsView,
    meta: { showHeader: false }
  },
  {
    path: '/bash/ticket/:id',
    name: 'bash-ticket',
    component: BashTicketPassView,
    meta: { showHeader: false }
  },
  {
    path: '/admin/bash/artists',
    name: 'bash-artist-admin',
    component: BashArtistAdminView,
    meta: { showHeader: false, requiresAuth: true }
  },
  {
    path: '/admin/bash/door',
    name: 'bash-door',
    component: BashDoorView,
    meta: { showHeader: false, requiresAuth: true }
  },
  {
    path: '/admin/bash/bar',
    name: 'bash-bar',
    component: BashBarView,
    meta: { showHeader: false, requiresAuth: true }
  },
  {
    path: '/admin/bash/budget',
    name: 'bash-budget',
    component: BashBudgetView,
    meta: { showHeader: false, requiresAuth: true }
  },
  {
    path: '/admin/bash/investors',
    name: 'bash-investors',
    component: BashInvestorAdminView,
    meta: { showHeader: false, requiresAuth: true }
  },
  {
    path: '/reunionamenities',
    name: 'reunionamenities',
    component: ReunionAmenitiesView,
    meta: { showHeader: false }
  },
  {
    path: '/reunionfamily',
    name: 'reunionfamily',
    component: ReunionFamilyView,
    meta: { showHeader: false }
  },
  {
    path: '/tools/label-editor',
    name: 'label-sheet-editor',
    component: LabelSheetEditorView,
    meta: { showHeader: false }
  },
  {
    path: '/reunion-trick-or-treat/poster',
    name: 'reunion-trick-or-treat-poster',
    component: ReunionTrickOrTreatPosterView,
    meta: { showHeader: false }
  },
  {
    path: '/reunion-trick-or-treat',
    name: 'reunion-trick-or-treat',
    component: SeasonalPromoView,
    meta: { showHeader: false }
  },
  {
    path: '/reunion-merry-christmas',
    name: 'reunion-christmas-promo',
    component: SeasonalPromoView,
    meta: { showHeader: false }
  },
  {
    path: '/reunion-christmas-promo',
    redirect: '/reunion-merry-christmas'
  },
  {
    path: '/reunion-:slug',
    name: 'reunion-seasonal-promo',
    component: SeasonalPromoView,
    meta: { showHeader: false }
  },
  {
    path: '/reunion-promo/:slug',
    name: 'reunion-seasonal-promo-legacy',
    component: SeasonalPromoView,
    meta: { showHeader: false }
  },
  {
    path: '/reunionteam',
    name: 'reunionteam',
    component: ReunionTeamView,
    meta: { showHeader: false }
  },
  {
    path: '/reunionsoundsystem',
    name: 'reunionsoundsystem',
    component: ReunionSoundsystemView,
    meta: { showHeader: false }
  },
  {
    path: '/reunionapplication',
    name: 'reunionapplication',
    component: ReunionApplicationView,
  },
  {
    path: '/reunion-artist-responsibilities',
    name: 'reunion-artist-responsibilities',
    component: ReunionArtistResponsibilities,
  },
  {
    path: '/reunion-volunteer-responsibilities',
    name: 'reunion-volunteer-responsibilities',
    component: ReunionVolunteerResponsibilities
  },
  {
    path: '/reunionsetupcrew',
    name: 'reunionsetupcrew',
    component: ReunionSetupCrewManual,
  },
  {
    path: '/reunionfoodteam',
    name: 'reunionfoodteam',
    component: ReunionFoodTeamManual,
  },
  {
    path: '/reunionfrontgate',
    name: 'reunionfrontgate',
    component: ReunionFrontGateManual,
  },
  {
    path: '/reunionstagecrew',
    name: 'reunionstagecrew',
    component: ReunionStageCrewManual,
  },
  {
    path: '/reunioncleanupcrew',
    name: 'reunioncleanupcrew',
    component: ReunionCleanupCrewManual,
  },
  {
    path: '/reunionarcadeattendant',
    name: 'reunionarcadeattendant',
    component: ReunionArcadeAttendantManual,
  },
  {
    path: '/reunion-workshop-responsibilities',
    name: 'reunion-workshop-responsibilities',
    component: ReunionWorkshopResponsibilities
  },
  {
    path: '/reunion-vendor-responsibilities',
    name: 'reunion-vendor-responsibilities',
    component: ReunionVendorResponsibilities
  },
  {
    path: '/reunion-artinstallation-responsibilities',
    name: 'reunion-artinstallation-responsibilities',
    component: ReunionArtInstallationResponsibilitiesView
  },
  { 
    path: '/reunionlineup',
    name: 'reunionlineup',
    component: ReunionLineupView
  },
  {
    path: '/reuniongenremap',
    name: 'reuniongenremap',
    component: ReunionGenreMapView
  },
  {
    path: '/reunioncontact',
    name: 'reunioncontact',
    component: ReunionContactView
  },
  {
    path: '/chooseyourvisuals',
    name: 'chooseyourvisuals',
    component: ExternalRedirect,
    props: { url: 'https://dasrecord.typeform.com/to/IkweNol1' }
  },
  {
    path: '/reunionmassage',
    name: 'reunionmassage',
    component: ExternalRedirect,
    props: { url: 'https://dasrecord.typeform.com/to/XxsV389I' }
  },
  {
    path: '/reuniontickets',
    name: 'reuniontickets',
    component: ReunionTicketsView
  },
  {
    path: '/reuniontickets/:id_code',
    name: 'reuniontickets-id',
    component: ReunionTicketsView
  },
  {
    path: '/reunionticketscanner',
    name: 'reunionticketscanner',
    component: TicketScanner,
    meta: { requiresAuth: true, showHeader: false }
  },
  {
    path: '/reunionmealscanner',
    name: 'reunionmealscanner',
    component: MealScanner,
    meta: { requiresAuth: true, showHeader: false }
  },
  {
    path: '/self-checkin',
    name: 'self-checkin',
    component: SelfCheckInView,
    meta: { showHeader: false }
  },
  {
    path: '/self-meal-service',
    name: 'self-meal-service',
    component: SelfMealServiceView,
    meta: { showHeader: false }
  },
  {
    path: '/reunion-volunteer-welcome',
    name: 'reunion-volunteer-welcome',
    component: ReunionVolunteerWelcome
  },
  {
    path: '/reunion-volunteer-signup',
    name: 'reunion-volunteer-signup',
    component: ReunionVolunteerSignupView,
    props: { teamKey: 'multi' }
  },
  {
    path: '/stayconnected',
    name: 'stayconnected',
    component: ExternalRedirect,
    props: { url: 'https://dasrecord.typeform.com/to/oNXOMH' }
  },
  {
    path: '/munnismeals',
    name: 'munnismeals',
    component: ExternalRedirect,
    props: { url: 'https://dasrecord.typeform.com/to/fx9c8lFb' }
  },
  {
    path: '/reunionlocation',
    name: 'reunionlocation',
    component: ExternalRedirect,
    props: { url: 'https://goo.gl/maps/rTyyip88oiJygiTU9' }
  },
  {
    path: '/reunionmap',
    name: 'reunionmap',
    component: ReunionMapView
  },
  {
    path: '/reunionfaq',
    name: 'reunionfaq',
    component: ReunionFAQView
  },
  {
    path: '/reunionslack',
    name: 'reunionslack',
    component: ReunionSlack
  },
  {
    path: '/reunionreceipttracker',
    name: 'reunionreceipttracker',
    component: ReceiptTrackerView
  },
  {
    path: '/reuniontrailer',
    name: 'reuniontrailer',
    component: ExternalRedirect,
    props: { url: 'https://youtu.be/xibNU7F_RKQ?si=OSSjz5IVD1O_5Eoz' }
  },
  {
    path: '/scavengerhunt/:id_code',
    name: 'ScavengerHunt',
    component: ScavengerHuntView,
    props: (route: import('vue-router').RouteLocationNormalized) => ({
      id_code: route.params.id_code,
      fullName: route.query.fullName || 'Guest' // Default to 'Guest' if fullName is not provided
    })
  },
  {
    path: '/services',
    name: 'services',
    component: ServicesView,
    meta: { showHeader: true }
  },
  {
    path: '/soundtech',
    name: 'soundtech',
    component: SoundTechView,
    meta: { showHeader: true }
  },
  {
    path: '/stagerider',
    name: 'stagerider',
    component: StageRider,
  },
  {
    path: '/starcrossed',
    name: 'starcrossed',
    component: StarcrossedDemos,
  },
  {
    path: '/partyinthepark',
    name: 'partyinthepark',
    component: ExternalRedirect,
    props: {
      url: 'https://calendar.google.com/calendar/event?action=TEMPLATE&tmeid=MTJpbWVmNWY5YzhwbmtuaGg5Z2M0MWNiYjAgOWRiMTJlZGFlOTI0MWZmMDlmZTFlM2RiYWU4MTJkYmJjNjVhZWFkZWU5M2NkY2FjNTc1MjFmNmY4OGMyN2M5NkBn&tmsrc=9db12edae9241ff09fe1e3dbae812dbbc65aeadee93cdcac57521f6f88c27c96%40group.calendar.google.com'
    }
  },
  {
    path: '/physicianreceipttracker',
    name: 'physicianreceipttracker',
    component: ExternalRedirect,
    props: { url: 'https://dasrecord.typeform.com/to/s4jrTrXA' }
  },
  {
    path: '/synergistic',
    name: 'synergistic',
    component: SynergisticView
  },
  {
    path: '/testimonials',
    name: 'testimonials',
    component: TestimonialsView,
    meta: { showHeader: true }
  },
  {
    path: '/videolibrary',
    name: 'videolibrary',
    component: ExternalRedirect,
    props: { url: 'https://drive.google.com/drive/folders/1l-xagltGwdnR1z7Jh5sw8PSu4h4oUjGl?usp=sharing' }
  },
  {
    path: '/pay/:amount',
    name: 'pay',
    component: ExternalRedirect,
    props: { url: '' },
    beforeEnter(to: import('vue-router').RouteLocationNormalized) {
      const amount = parseFloat(to.params.amount as string)
      if (isNaN(amount) || amount <= 0) return '/'
      window.location.href = `${REUNION_FESTIVAL.btcPayServerUrl}&price=${amount}&currency=CAD`
      return false // prevent ExternalRedirect from mounting and overwriting the href
    }
  },
  {
    path: '/bitcoin-wallet',
    name: 'bitcoin-wallet',
    component: BitcoinWalletView,
    meta: { showHeader: false }
  },
  {
    path: '/medprep',
    name: 'medprep',
    component: MedPrepView,
    meta: { showHeader: false }
  },
  {
    path: '/medprep/apply',
    name: 'medprep-apply',
    component: MedPrepApplicationView,
    meta: { showHeader: false }
  },
  {
    path: '/medprep/cv',
    name: 'medprep-cv',
    component: MedPrepCVView,
    meta: { showHeader: false }
  },
  {
    path: '/medprep/contract/:id',
    name: 'medprep-contract',
    component: MedPrepContractView,
    meta: { showHeader: false }
  },
  {
    path: '/admin/medprep',
    name: 'medprep-admin',
    component: MedPrepAdminView,
    meta: { requiresAuth: true, showHeader: false }
  },
  // ── Bitcoin Block Party ──────────────────────────────────────────────────
  {
    path: '/bitcoinblockparty',
    name: 'bitcoin-block-party',
    component: BitcoinBlockPartyView,
    meta: { showHeader: false }
  },
  {
    path: '/bitcoinblockparty/archive',
    name: 'bitcoin-block-party-archive',
    component: BitcoinBlockPartyArchiveView,
    meta: { showHeader: false }
  },
  {
    path: '/bitcoinblockparty/poster',
    name: 'bitcoin-block-party-poster',
    component: BitcoinBlockPartyPosterView,
    meta: { showHeader: false }
  },
  {
    path: '/bitcoinblockpartymap',
    name: 'bitcoin-block-party-map',
    component: BitcoinBlockPartyMapView,
    meta: { showHeader: false }
  },
  {
    path: '/bitcoinquiz',
    name: 'bitcoin-quiz',
    component: BitcoinQuizView,
    meta: { showHeader: false }
  },
  {
    path: '/bitcoinblockparty/sponsor',
    name: 'bitcoin-block-party-sponsor',
    component: BitcoinBlockPartyApplicationView,
    meta: { showHeader: false }
  },
  {
    path: '/bitcoinblockparty/vendor',
    name: 'bitcoin-block-party-vendor',
    component: BitcoinBlockPartyApplicationView,
    meta: { showHeader: false }
  },
  {
    path: '/bitcoinblockparty/volunteer',
    name: 'bitcoin-block-party-volunteer',
    component: BitcoinBlockPartyApplicationView,
    meta: { showHeader: false }
  },
  {
    path: '/admin/bitcoinblockparty',
    name: 'bitcoin-block-party-admin',
    component: AdminBitcoinBlockPartyView,
    meta: { requiresAuth: true, showHeader: false }
  },
  {
    path: '/admin/short-links',
    name: 'short-links-admin',
    component: AdminShortLinksView,
    meta: { requiresAuth: true, showHeader: false }
  },
  {
    path: '/livestream/intake/:id',
    name: 'livestream-intake',
    component: () => import('@/views/LivestreamIntakeView.vue'),
    meta: { showHeader: false }
  },
  {
    path: '/admin/livestreams',
    name: 'livestream-admin',
    component: () => import('@/views/AdminLivestreamView.vue'),
    meta: { requiresAuth: true, showHeader: false }
  },
  {
    path: '/songrequest',
    name: 'songrequest',
    component: SongRequestView,
    meta: { showHeader: false }
  }
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes
})

// Navigation guard to check for authentication
router.beforeEach((to, from, next) => {
  setLivestreamIntakePrivacy(to.path)
  const requiresAuth = to.matched.some((record) => record.meta.requiresAuth)
  const isAuthenticated = !!localStorage.getItem('user')

  if (requiresAuth && !isAuthenticated) {
    next({ path: '/login', query: { redirect: to.fullPath } })
  } else {
    next()
  }
})

router.afterEach(() => {
  window.loadFestivallPublicScripts()
})

export default router
