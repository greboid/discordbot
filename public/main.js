// Prevents double submission, as creating channels and hunts takes a few seconds.
document.addEventListener('submit', (event) => {
  if (event.target.method !== 'post') {
    return
  }
  if (event.target.dataset.submitted) {
    event.preventDefault()
    return
  }
  event.target.dataset.submitted = 'true'
  const button = event.submitter
  if (button?.dataset.busy) {
    button.textContent = button.dataset.busy
  }
})

// Forms restored by the back button must be usable again.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    location.reload()
  }
})
