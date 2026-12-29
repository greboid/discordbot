import {ChannelType, EmbedBuilder, userMention} from 'discord.js'
import {ActionError} from './actionError.js'
import {createHuntFilesAndGetLink} from './googledocs.js'
import {logger} from './logger.js'

/**
 * @typedef {import('discord.js').Guild} Guild
 * @typedef {import('discord.js').TextChannel} TextChannel
 * @typedef {import('discord.js').ThreadChannel} ThreadChannel
 */

/**
 * @param guild {Guild}
 * @return {TextChannel|null}
 */
export const getPuzzlesChannel = (guild) => {
  const channel = guild.channels.cache.get(process.env.PUZZLES_CHANNEL)
  return channel?.type === ChannelType.GuildText ? channel : null
}

/**
 * Lists the threads created by the bot in the puzzles channel, newest first.
 *
 * @param guild {Guild}
 * @return {Promise<ThreadChannel[]>}
 */
export const getHunts = async (guild) => {
  const channel = getPuzzlesChannel(guild)
  if (!channel) {
    return []
  }
  const [active, archivedPublic, archivedPrivate] = await Promise.all([
    channel.threads.fetchActive(),
    channel.threads.fetchArchived({type: 'public'}),
    // Hunts created by older versions are private threads.
    channel.threads.fetchArchived({type: 'private'}),
  ])
  return [...active.threads.concat(archivedPublic.threads, archivedPrivate.threads).values()].
      filter(thread => thread.parentId === channel.id && thread.ownerId === guild.client.user.id).
      sort((a, b) => (b.createdTimestamp ?? 0) - (a.createdTimestamp ?? 0))
}

/**
 * @param guild {Guild}
 * @param name {string}
 * @return {Promise<ThreadChannel>}
 */
export const createHunt = async (guild, name) => {
  const huntName = name.trim()
  if (!huntName || huntName.length > 100) {
    throw new ActionError('The hunt name must be between 1 and 100 characters')
  }
  const channel = getPuzzlesChannel(guild)
  if (!channel) {
    throw new ActionError('Unable to find the puzzles channel')
  }
  const thread = await channel.threads.create({
    name: huntName,
    type: ChannelType.PublicThread,
  })
  await thread.join()
  const message = await thread.send({content: 'Creating hunt Docs'})
  let sheet
  try {
    sheet = await createHuntFilesAndGetLink(process.env.DRIVE_PARENT_FOLDER, process.env.DRIVE_TEMPLATE_DOC, huntName)
  } catch (error) {
    logger.error(`Unable to create hunt docs ${error}`)
    throw new ActionError('The hunt thread was created, but its docs could not be created')
  }
  const embed = new EmbedBuilder().
      setTitle('Hunt docs').
      setDescription(` - [Sheet](${sheet})`).
      setColor('#a51d2d').
      setFooter({text: 'Good luck!'})
  await message.edit({content: '', embeds: [embed]})
  try {
    await message.pin()
  } catch (error) {
    logger.error(`Unable to pin hunt message: ${error}`)
  }
  await thread.send({content: `${userMention(process.env.PUZZLES_BOT)} - You're needed in here please!`})
  const announcement = new EmbedBuilder().
      setTitle(`New hunt: ${huntName}`).
      setDescription(`- [Thread](${thread.url})\n- [Sheet](${sheet})`).
      setColor('#a51d2d')
  try {
    await channel.send({embeds: [announcement]})
  } catch (error) {
    logger.error(`Unable to announce hunt: ${error}`)
  }
  return thread
}
