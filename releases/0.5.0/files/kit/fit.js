// Whole-number scaling. A canvas is only ever shown at 1, 2, 3 ... times its own size, so every game
// pixel is the same square. wholeWidth() is the sum; fitCanvas() applies it and keeps it applied.
export function wholeWidth (available, width) {
  const n = Math.floor(available / width)
  return n >= 1 ? n * width : null // smaller than the canvas itself: leave it to the stylesheet
}

export function fitCanvas (canvas, win) {
  function fit () {
    canvas.style.width = ''
    const w = wholeWidth(canvas.getBoundingClientRect().width, canvas.width)
    if (w) canvas.style.width = w + 'px'
  }
  win.addEventListener('resize', fit)
  fit()
  return fit
}
