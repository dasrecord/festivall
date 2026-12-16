// Positions the spotlight behind a .bash-surface element. Pointer coordinates are element-relative.
export function moveSpotlight(e) {
  const box = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - box.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - box.top}px`)
}
