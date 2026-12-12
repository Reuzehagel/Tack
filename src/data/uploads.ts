import { api } from './api'

// Stores an image and resolves to the URL it's served at. The Worker tells the type from the file's bytes, so the
// JSON content type api() sends doesn't matter.
export const uploadImage = async (file: File) => (await api<{ url: string }>('/api/uploads', { method: 'POST', body: file })).url
