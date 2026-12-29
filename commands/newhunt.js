import {InteractionContextType, MessageFlags, PermissionsBitField, SlashCommandBuilder} from 'discord.js'
import {ActionError} from '../lib/actionError.js'
import {createHunt, getPuzzlesChannel} from '../lib/hunts.js'
import {logger} from '../lib/logger.js'

/**
 * @typedef {import('discord.js').ChatInputCommandInteraction} ChatInputCommandInteraction
 */

export default class NewHuntDocs {
  data = new SlashCommandBuilder().setName('newhunt').
      setDescription('Creates a new set puzzle hunt thread and documents in google drive').
      addStringOption(option => option.
          setName('name').
          setDescription('The name of the new hunt being started').
          setRequired(true)).
      setContexts(InteractionContextType.Guild)

  /**
   * @param client {import('../lib/client.js').BotClient}
   * @param interaction {ChatInputCommandInteraction}
   * @return {Promise<void>}
   */
  execute = async (client, interaction) => {
    const puzzlesChannel = getPuzzlesChannel(interaction.guild)
    if (!puzzlesChannel) {
      await interaction.reply({content: 'Unable to find the puzzles channel', flags: MessageFlags.Ephemeral})
      return
    }
    if (!puzzlesChannel.permissionsFor(interaction.member).has(PermissionsBitField.Flags.ViewChannel)) {
      await interaction.reply({content: 'You do not have access to the puzzles channel', flags: MessageFlags.Ephemeral})
      return
    }
    await interaction.deferReply({flags: MessageFlags.Ephemeral})
    try {
      await createHunt(interaction.guild, interaction.options.getString('name'))
      await interaction.editReply({content: 'Hunt created'})
    } catch (error) {
      if (error instanceof ActionError) {
        await interaction.editReply({content: error.message})
        return
      }
      logger.error(`Unable to create hunt ${error}`)
      await interaction.editReply({content: 'Unable to create hunt'})
    }
  }
}
