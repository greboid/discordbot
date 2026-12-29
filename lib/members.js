import {Events} from 'discord.js'
import {logger} from './logger.js'

const FETCH_TIMEOUT = 10_000
const REFETCH_INTERVAL = 5 * 60_000

/** @type {Map<string, {time: number, result: Promise<boolean>}>} */
const fetches = new Map()

/**
 * Ensures all members of a guild are cached. Discord rate limits full member
 * fetches, so attempts are shared and spaced out; gateway events keep the
 * cache current in between.
 *
 * @param guild {import('discord.js').Guild}
 * @return {Promise<boolean>} whether the member list is complete
 */
export const loadMembers = async (guild) => {
  if (guild.members.cache.size >= guild.memberCount) {
    return true
  }
  const last = fetches.get(guild.id)
  if (last && Date.now() - last.time < REFETCH_INTERVAL) {
    return last.result
  }
  const result = guild.members.fetch({time: FETCH_TIMEOUT}).then(() => true).catch(error => {
    logger.error(`Unable to fetch members of ${guild.name}: ${error}`)
    return false
  })
  fetches.set(guild.id, {time: Date.now(), result})
  return result
}

/**
 * Adds or removes a role, then waits briefly for the gateway to report the
 * change, as the member cache is only updated by that event.
 *
 * @param member {import('discord.js').GuildMember}
 * @param role {import('discord.js').Role}
 * @param add {boolean}
 * @param reason {string}
 * @return {Promise<void>}
 */
export const setMemberRole = async (member, role, add, reason) => {
  if (member.roles.cache.has(role.id) === add) {
    return
  }
  const {client} = member
  let onUpdate
  let timer
  const updated = new Promise(resolve => {
    onUpdate = (_, newMember) => {
      if (newMember.id === member.id && newMember.guild.id === member.guild.id &&
          newMember.roles.cache.has(role.id) === add) {
        resolve()
      }
    }
    client.on(Events.GuildMemberUpdate, onUpdate)
  })
  try {
    await (add ? member.roles.add(role, reason) : member.roles.remove(role, reason))
    await Promise.race([updated, new Promise(resolve => {
      timer = setTimeout(resolve, 2000)
    })])
  } finally {
    clearTimeout(timer)
    client.off(Events.GuildMemberUpdate, onUpdate)
  }
}
