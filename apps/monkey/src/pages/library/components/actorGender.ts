import type { useMediaLibraryStore } from '@/store/mediaLibrary'
import type { ActorFacetStat } from '@/utils/mediaIndex'
import { useStorage } from '@vueuse/core'

const genderOverrides = useStorage<Record<string, 0 | 1>>('115Master_library_actor_gender_overrides', {})

export function useActorGenderOverrides() {
  function isMaleActor(actor: ActorFacetStat, store: ReturnType<typeof useMediaLibraryStore>): boolean {
    const override = genderOverrides.value[actor.key]
    if (override !== undefined)
      return override === 0
    return (
      actor.sex === 0
      && !store.actorAvatars[actor.name]
      && !store.actorAvatars[actor.key]
      && !store.customAvatarUrls[actor.key]
    )
  }

  function setActorGender(actor: ActorFacetStat, sex: 0 | 1) {
    genderOverrides.value = {
      ...genderOverrides.value,
      [actor.key]: sex,
    }
  }

  function resetActorGender(actor: ActorFacetStat) {
    if (genderOverrides.value[actor.key] === undefined)
      return
    const next = { ...genderOverrides.value }
    delete next[actor.key]
    genderOverrides.value = next
  }

  return {
    genderOverrides,
    isMaleActor,
    setActorGender,
    resetActorGender,
  }
}
