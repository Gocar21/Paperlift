// Lets the PDF code ask the user for a password. The app registers how to ask.
let ask = null

export function setPasswordPrompt(fn) {
  ask = fn
}

/** Resolves to the password, or null if the user cancels. */
export function askPassword(info) {
  return ask ? ask(info) : Promise.resolve(null)
}
