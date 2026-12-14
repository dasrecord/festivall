<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { onMounted } from 'vue'
import WelcomeItem from './WelcomeItem.vue'
import IconFestivall from './icons/IconFestivall.vue'
import reunion_emblem from '../assets/images/reunion_emblem_white.png'
import fuse_logo from '../assets/images/fuse_logo_white.png'
import bitcoin_block_party_emblem_white from '../assets/images/bitcoin_block_party_emblem_white.png'
import placeholder_logo from '../assets/images/placeholder_logo_white.png'
import blessed_coast_emblem from '../assets/images/blessed_coast_emblem_white.png'
import impact_logo from '../assets/images/impact_logo_white.png'
import synergistic_logo from '../assets/images/synergistic_logo_white.png'
import das_record_logo from '../assets/images/das_record_logo_white_edited.png'
import evolved_classic_logo from '../assets/images/evolved_classic_logo_white.png'
import starcrossed_emblem from '../assets/images/starcrossed/starcrossed_emblem_white.png'
import festivall_emblem_white from '../assets/images/festivall_emblem_white.png'
import the_bash_emblem_white from '../assets/images/the_bash_emblem_white.png'
import { logEvent } from 'firebase/analytics'
import { festivall_analytics } from '@/firebase'

// Track brand/service interactions
const trackBrandClick = (brandName: string, linkType: 'internal' | 'external' = 'internal') => {
  logEvent(festivall_analytics, 'select_content', {
    content_type: 'brand_navigation',
    item_id: brandName.toLowerCase().replace(/\s+/g, '_'),
    content_name: brandName,
    link_type: linkType
  })
}

onMounted(() => {
  // Track homepage component load
  logEvent(festivall_analytics, 'page_view', {
    page_title: 'Festivall Homepage',
    page_location: window.location.href,
    content_type: 'brand_showcase'
  })
})
</script>

<template>
  <div class="container">
    <div class="wrapper">
      <RouterLink to="/reunion" @click="trackBrandClick('The Reunion')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/reunion">The Reunion</RouterLink></template>
          <template #description>
            A three day family friendly music festival that takes place in the heart of the Canadian
            prairies featuring some of the best electronic music DJs and local acts.
          </template>
          <template #logo>
            <img :src="reunion_emblem" alt="reunion" class="reunion-emblem" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <RouterLink to="/bash/tickets" @click="trackBrandClick('The Bash')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/bash/tickets">The Bash</RouterLink></template>
          <template #description>
            A one-off birthday party at Cosmo Senior Center in Saskatoon on March 9, 2027.
          </template>
          <template #logo>
            <img :src="the_bash_emblem_white" alt="The Bash" class="the-bash-emblem" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <RouterLink to="/dasrecord" @click="trackBrandClick('Das Record')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/dasrecord">Das Record</RouterLink></template>
          <template #description>
            A medical doctor by day and a DJ/musician/coder by night, Das Record is a live piano and
            electronic music act and runs music festivals accross Canada.
          </template>
          <template #logo>
            <img :src="das_record_logo" alt="das_record_logo" class="das-record-logo" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <RouterLink to="/bitcoinblockparty" @click="trackBrandClick('Bitcoin Block Party')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/bitcoinblockparty">Bitcoin Block Party</RouterLink></template>
          <template #description>
            A free, family-friendly event celebrating Bitcoin and the future of decentralized finance. 
            Join us for a day of education, networking, and fun activities for all ages.
          </template>
          <template #logo>
            <img :src="bitcoin_block_party_emblem_white" alt="bitcoin block party" class="bitcoin-block-party-emblem" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>
    <div class="wrapper">
      <RouterLink to="/placeholder" @click="trackBrandClick('Placeholder')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/placeholder">Placeholder</RouterLink></template>
          <template #description>
            A quarterly event series that brings together music enthusiasts and artists for
            unforgettable performances and experiences.
          </template>
          <template #logo>
            <img :src="placeholder_logo" alt="festivall" class="placeholder-logo" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <RouterLink to="/blessedcoast" @click="trackBrandClick('Blessed Coast')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/blessedcoast">Blessed Coast</RouterLink></template>
          <template #description>
            A celebration of coastal arts and culture taking place in Squamish, BC. A
            Multi-cultural, family friendly event featuring music, yoga, inspired artists, teachers
            and workshops.
          </template>
          <template #logo>
            <img
              :src="blessed_coast_emblem"
              alt="blessed_coast_emblem"
              class="blessed-coast-emblem"
            />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <RouterLink to="/synergistic" @click="trackBrandClick('Synergistic Entertainment')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading
            ><RouterLink to="/synergistic">Synergystic Entertainment</RouterLink></template
          >
          <template #description>
            A production company that specializes in electronic music events and curated festivals.
          </template>
          <template #logo>
            <img :src="synergistic_logo" alt="synergistic_logo" class="synergistic-logo" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <RouterLink to="/starcrossed" @click="trackBrandClick('Starcrossed')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/starcrossed">Starcrossed</RouterLink></template>
          <template #description>
            A low volume, high quality, boutique record label interested in the best electronic
            dance music from across the universe.<br />
            We have one rule... keep it danceable.
          </template>
          <template #logo>
            <img :src="starcrossed_emblem" alt="starcrossed" class="starcrossed-emblem" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <a
        href="https://evolvedmusicgroup.com"
        @click="trackBrandClick('Evolved Music Group', 'external')"
      >
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading
            ><RouterLink to="/evolvedmusicgroup">Evolved Music Group</RouterLink></template
          >
          <template #description>
            An international artist management agency and music firm with A&R and publishing
            consultants and personnel in Canada, the US, and Europe.
          </template>
          <template #logo>
            <img
              :src="evolved_classic_logo"
              alt="evolved_classic_logo"
              class="evolved-classic-logo"
            />
          </template>
        </WelcomeItem>
      </a>
    </div>

    <div class="wrapper">
      <a
        href="https://www.instagram.com/impactfestival_bc/"
        @click="trackBrandClick('Impact Festival', 'external')"
      >
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading
            ><a href="https://www.instagram.com/impactfestival_bc/">Impact Festival</a></template
          >
          <template #description>
            A showcase of the best western Canadian talent, Impact Music Festival based out of
            Vancouver, is a must-see event for any electronic music fan.
          </template>
          <template #logo>
            <img :src="impact_logo" alt="impact_logo" class="impact-logo" />
          </template>
        </WelcomeItem>
      </a>
    </div>

    <div class="wrapper">
      <RouterLink to="/fusecollective" @click="trackBrandClick('Fuse Collective')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading
            ><RouterLink to="/fusecollective">Fuse Collective</RouterLink></template
          >
          <template #description>
            A group of artists, musicians, producers, DJ's, production specialists, and promoters
            all coming together to create and support new growth in the scene.
          </template>
          <template #logo>
            <img :src="fuse_logo" alt="fuse_logo" class="fuse-logo" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

    <div class="wrapper">
      <RouterLink to="/dashboard" @click="trackBrandClick('Admin Dashboard')">
        <WelcomeItem class="welcome-item">
          <template #icon>
            <IconFestivall />
          </template>
          <template #heading><RouterLink to="/dashboard">Admin Dashboard</RouterLink></template>
          <template #description>
            A members only area where you can scout new talent, book artists, and manage your event
            roster.
          </template>
          <template #logo>
            <img :src="festivall_emblem_white" alt="festivall" class="festivall-emblem" />
          </template>
        </WelcomeItem>
      </RouterLink>
    </div>

  </div>
</template>

<style scoped>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  /* border: 1px solid lime; */
}

.container {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 0.5rem;
  padding: 1rem;
  margin: 0 auto;
  max-width: 1200px;
  justify-content: center;
  align-items: center;
  text-align: center;
}

.welcome-item {
  height: 300px;
  padding: 1rem;
  display: grid;
  grid-template-rows: 1fr 1fr 1fr 8fr;
  box-shadow: 0 0 50px #ffffff23;
}

.reunion-emblem {
  width: 90%;
}
.fuse-logo {
  width: 50%;
}
.the-bash-emblem {
  width: 100%;
}
.blessed-coast-emblem {
  width: 100%;
}
.impact-logo {
  width: 70%;
}
.synergistic-logo {
  width: 90%;
}
.das-record-logo {
  width: 200px;
}
.evolved-classic-logo {
  width: 250px;
}
.festivall-emblem {
  width: 50%;
}
.haven_emblem {
  width: 80%;
}
.placeholder-logo {
  width: 85%;
}
.starcrossed-emblem {
  width: 100%;
}

.bitcoin-block-party-emblem {
  width: 100%;
}
</style>
