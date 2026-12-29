import {ChannelType, OverwriteType, PermissionFlagsBits} from 'discord.js'
import {ActionError} from './actionError.js'
import {getOrCreateRole} from './roles.js'

/**
 * @typedef {import('discord.js').Guild} Guild
 * @typedef {import('discord.js').GuildChannel} GuildChannel
 * @typedef {import('discord.js').Role} Role
 */

// Discord lowercases text channel names and replaces whitespace with hyphens.
const toChannelName = (name) => name.trim().toLowerCase().replace(/\s+/g, '-')

/**
 * @param guild {Guild}
 * @return {GuildChannel|null}
 */
export const getGameCategory = (guild) => {
  const category = guild.channels.cache.get(process.env.GAMECHAN_CATEGORY)
  return category?.type === ChannelType.GuildCategory ? category : null
}

/**
 * Finds the role granting access to a game channel. Roles that don't match the
 * channel name are only accepted if they are unambiguous and carry no
 * permissions, so staff roles are never treated as game roles.
 *
 * @param channel {GuildChannel}
 * @return {Role|null}
 */
export const getGameRole = (channel) => {
  const roles = [...channel.permissionOverwrites.cache.values()].
      filter(overwrite => overwrite.type === OverwriteType.Role &&
          overwrite.id !== channel.guild.id &&
          overwrite.allow.has(PermissionFlagsBits.ViewChannel)).
      map(overwrite => channel.guild.roles.cache.get(overwrite.id)).
      filter(role => role && !role.managed)
  const named = roles.find(role => toChannelName(role.name) === channel.name)
  if (named) {
    return named
  }
  const unprivileged = roles.filter(role => role.permissions.bitfield === 0n)
  return unprivileged.length === 1 ? unprivileged[0] : null
}

/**
 * @param guild {Guild}
 * @return {{channel: GuildChannel, role: Role|null}[]}
 */
export const getGames = (guild) => {
  const category = getGameCategory(guild)
  if (!category) {
    return []
  }
  return [...guild.channels.cache.values()].
      filter(channel => channel.parentId === category.id && channel.type === ChannelType.GuildText).
      sort((a, b) => a.name.localeCompare(b.name)).
      map(channel => ({channel, role: getGameRole(channel)}))
}

/**
 * @param guild {Guild}
 * @param name {string}
 * @return {Promise<GuildChannel>}
 */
export const createGame = async (guild, name) => {
  const gameName = name.trim()
  if (!gameName || gameName.length > 100) {
    throw new ActionError('The game name must be between 1 and 100 characters')
  }
  const category = getGameCategory(guild)
  if (!category) {
    throw new ActionError("Can't find the games category in this server, stopping")
  }
  if (getGames(guild).some(({channel}) => channel.name === toChannelName(gameName))) {
    throw new ActionError('Channel already exists, stopping')
  }
  const role = await getOrCreateRole(guild, gameName)
  if (!role) {
    throw new ActionError("Can't find or create role, stopping")
  }
  return guild.channels.create({
    name: gameName,
    parent: category.id,
    type: ChannelType.GuildText,
    permissionOverwrites: [
      {
        id: guild.id,
        deny: [PermissionFlagsBits.ViewChannel],
      }, {
        id: role.id,
        allow: [PermissionFlagsBits.ViewChannel],
      }, {
        id: guild.client.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.ManageRoles,
          PermissionFlagsBits.SendMessages,
        ],
      },
    ],
  })
}
