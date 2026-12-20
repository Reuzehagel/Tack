// Email out: Cloudflare Email Service through the EMAIL binding, or SMTP when self-hosted (server/platform.ts rebuilds
// the binding). With no sender address (EMAIL_FROM) there's no provider, and the app shows no email UI.

export const canEmail = (env: Env) => Boolean(env.EMAIL_FROM && env.EMAIL)

// Plain text only: every client shows it, and nothing a user typed can turn into markup. Throws when the provider refuses.
export async function sendEmail(env: Env, message: { to: string; subject: string; text: string }) {
  await env.EMAIL.send({ from: { email: env.EMAIL_FROM, name: 'Tack' }, ...message })
}
