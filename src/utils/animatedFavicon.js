const FRAME_COUNT = 8
const FRAME_DURATION_MS = 240
const STATIC_ICON = '/festivall_logo.png'

export function startAnimatedFavicon() {
  const icon = document.querySelector('#festivall-favicon')
  if (!icon) {
    console.error('Cannot animate favicon: #festivall-favicon is missing.')
    return
  }

  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
  let intervalId
  let frame = 0

  function updateMotion() {
    window.clearInterval(intervalId)
    intervalId = undefined

    if (motionPreference.matches) {
      icon.setAttribute('href', STATIC_ICON)
      return
    }

    frame = 0
    icon.setAttribute('href', `/favicon-frames/${frame}.png`)
    intervalId = window.setInterval(() => {
      frame = (frame + 1) % FRAME_COUNT
      icon.setAttribute('href', `/favicon-frames/${frame}.png`)
    }, FRAME_DURATION_MS)
  }

  motionPreference.addEventListener('change', updateMotion)
  updateMotion()

  return () => {
    window.clearInterval(intervalId)
    motionPreference.removeEventListener('change', updateMotion)
    icon.setAttribute('href', STATIC_ICON)
  }
}
