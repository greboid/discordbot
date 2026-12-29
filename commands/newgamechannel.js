import {InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder} from 'discord.js'
import {ActionError} from '../lib/actionError.js'
import {createGame} from '../lib/games.js'
import {logger} from '../lib/logger.js'

export default class NewGameChannel {
  data = new SlashCommandBuilder().setName('newgamechannel').
      setDescription('Creates a new game channel and associated permissions').
      addStringOption(option => option.
          setName('name').
          setDescription('The name of the game').
          setRequired(true)).
      setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels).
      setContexts(InteractionContextType.Guild)

  /**
   * @param client {import('../lib/client.js').BotClient}
   * @param interaction {import('discord.js').ChatInputCommandInteraction}
   * @return {Promise<void>}
   */
  execute = async (client, interaction) => {
    await interaction.deferReply({flags: MessageFlags.Ephemeral})
    try {
      await interaction.editReply({content: 'Creating game channel, bear with me'})
      await createGame(interaction.guild, interaction.options.getString('name'))
      await interaction.editReply({content: 'Channel created'})
    } catch (error) {
      if (error instanceof ActionError) {
        await interaction.editReply({content: error.message})
        return
      }
      logger.error(`Error creating game channel : ${error}`)
      await interaction.editReply({content: 'There was an error creating the game role and channel'})
    }
  }
}
