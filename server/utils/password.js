// Provides password validation and an interactive password prompt.
// Used by the admin setup and password-reset scripts.
import readline from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'

export const passwordRulesMessage = 'New password must be at least 12 characters and no more than 72 UTF-8 bytes.'
export const passwordRules = (password) => typeof password === 'string'
  && Array.from(password).length >= 12
  && Buffer.byteLength(password, 'utf8') <= 72

export async function promptPassword(label = 'Password: ') {
  const terminal = readline.createInterface({ input, output })
  const password = await terminal.question(label)
  terminal.close()
  if (!passwordRules(password)) throw new Error(passwordRulesMessage)
  return password
}
