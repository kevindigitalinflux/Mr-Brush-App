import { createContext, useContext } from 'react'

export const ProfilePhotoContext = createContext<{
  url: string | null
  update: (profileId: string, photo: Blob) => void
}>({ url: null, update: () => {} })

/** Shares the current account's avatar across portal routes. */
export function useProfilePhoto() {
  return useContext(ProfilePhotoContext)
}
