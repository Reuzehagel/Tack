import { api } from './api'
import { shrinkImage } from './shrink-image'

// Stores an image, shrunk first when it's large, and resolves to the URL it's served at. The Worker tells the type
// from the file's bytes, so the JSON content type api() sends doesn't matter.
export const uploadImage = async (file: File) => (await api<{ url: string }>('/api/uploads', { method: 'POST', body: await shrinkImage(file) })).url
