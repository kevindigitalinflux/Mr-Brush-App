import { useEffect, useState } from 'react'
import { downloadStaffPhoto, loadClientTeam, type ClientTeamMember } from '../lib/staffPhotos'

type Team = {
  members: ClientTeamMember[]
  photos: Record<string, string>
  status: 'loading' | 'ready' | 'error'
}
const LOADING: Team = { members: [], photos: {}, status: 'loading' }

/** Shares one roster and one set of local photo URLs across the Overview layouts. */
export function useClientTeam(userId: string | undefined): Team {
  const [state, setState] = useState<{ userId: string; team: Team }>()

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const { signal } = controller
    const urls: string[] = []

    async function load() {
      if (!userId) return
      let members: ClientTeamMember[]
      try {
        members = await loadClientTeam()
      } catch (error) {
        if (!signal.aborted) {
          console.error('Could not load the assigned staff', error)
          setState({ userId, team: { ...LOADING, status: 'error' } })
        }
        return
      }
      if (signal.aborted) return
      setState({ userId, team: { members, photos: {}, status: 'ready' } })

      const photos: Record<string, string> = {}
      await Promise.all(members.map(async (member) => {
        if (!member.photo_path) return
        try {
          const blob = await downloadStaffPhoto(member.photo_path, signal)
          if (signal.aborted) return
          const url = URL.createObjectURL(blob)
          urls.push(url)
          photos[member.profile_id] = url
        } catch (error) {
          if (!signal.aborted) console.error('Could not load a staff photo', error)
        }
      }))
      if (!signal.aborted) setState({ userId, team: { members, photos, status: 'ready' } })
    }

    void load()
    return () => {
      controller.abort()
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [userId])

  return state?.userId === userId ? state?.team ?? LOADING : LOADING
}
