import { api } from './api'
import { reloadIssues } from './issues'
import { shrinkImage } from './shrink-image'
import { type SignedInUser, setMe } from './session'

// Saves your own name or picture. getMe() has it at once; the people list (assignees, avatars) reloads with the issues.
export async function updateAccount(patch: Partial<Pick<SignedInUser, 'name' | 'avatarUrl'>>) {
  setMe(await api<SignedInUser>('/api/account', { method: 'PATCH', body: JSON.stringify(patch) }))
  await reloadIssues()
}

// Rejects with the server's message, such as a wrong current password. Signs out your other devices, as below.
export const changePassword = (currentPassword: string, newPassword: string) =>
  api<null>('/api/account/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) })

// Signs out every other browser you're signed in on. This one gets a new cookie, so it stays signed in.
export const signOutOtherDevices = () => api<null>('/api/account/sign-out-others', { method: 'POST' })

// Makes an image your picture, shrunk first when it's large, as uploadImage does. Saved at once, like updateAccount.
export async function uploadAvatar(file: File) {
  setMe(await api<SignedInUser>('/api/account/avatar', { method: 'POST', body: await shrinkImage(file) }))
  await reloadIssues()
}
