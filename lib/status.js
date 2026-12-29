import {ApplicationCommandOptionType, ChannelType} from 'discord.js'
import {existsSync} from 'node:fs'
import {Duration} from 'luxon'

const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement]

const CONFIG = [
  {name: 'GAMECHAN_CATEGORY', use: 'Game channels', types: [ChannelType.GuildCategory]},
  {name: 'PUZZLES_CHANNEL', use: 'Puzzle hunts', types: [ChannelType.GuildText]},
  {name: 'PUZZLES_BOT', use: 'Puzzle hunts'},
  {name: 'DRIVE_PARENT_FOLDER', use: 'Puzzle hunts'},
  {name: 'DRIVE_TEMPLATE_DOC', use: 'Puzzle hunts'},
  {name: 'LOG_CHANNEL', use: 'Role change log', types: TEXT},
]

const checkConfig = (client, {name, use, types}) => {
  const value = process.env[name]
  if (!value) {
    return {name, use, ok: false, detail: 'Not set'}
  }
  if (!types) {
    return {name, use, ok: true, detail: 'Set'}
  }
  const channel = client.channels.cache.get(value)
  if (!channel) {
    return {name, use, ok: false, detail: 'Channel not found'}
  }
  if (!types.includes(channel.type)) {
    return {name, use, ok: false, detail: `${channel.name} is the wrong type of channel`}
  }
  return {name, use, ok: true, detail: `${channel.name} (${channel.guild.name})`}
}

/**
 * @param client {import('./client.js').BotClient}
 */
export const getConfigStatus = (client) => {
  const hasKey = existsSync('google.json')
  return [
    ...CONFIG.map(option => checkConfig(client, option)),
    {name: 'google.json', use: 'Puzzle hunts', ok: hasKey, detail: hasKey ? 'Present' : 'File not found'},
  ]
}

const formatUptime = (milliseconds) => {
  const {days, hours, minutes} = Duration.fromMillis(milliseconds).shiftTo('days', 'hours', 'minutes')
  return [
    days ? `${days}d` : '',
    days || hours ? `${hours}h` : '',
    `${Math.floor(minutes)}m`,
  ].filter(Boolean).join(' ')
}

/**
 * @param client {import('./client.js').BotClient}
 */
export const getBotStatus = (client) => {
  const connected = client.isReady()
  return {
    connected,
    name: client.user?.username ?? 'Sumo',
    uptime: connected ? formatUptime(client.uptime) : '–',
    // The ping is -1 until the first heartbeat is acknowledged.
    ping: client.ws.ping >= 0 ? `${Math.round(client.ws.ping)} ms` : '–',
  }
}

/**
 * @param client {import('./client.js').BotClient}
 */
export const getCommandList = (client) => {
  return [...new Set(client.commands.commands.values())].flatMap(command => {
    const {name, description, options = []} = command.data.toJSON()
    const subcommands = options.filter(option => option.type === ApplicationCommandOptionType.Subcommand)
    const usage = (prefix, args) => [prefix, ...args.map(arg => arg.required ? `<${arg.name}>` : `[${arg.name}]`)].join(' ')
    if (subcommands.length === 0) {
      return [{usage: usage(`/${name}`, options), description}]
    }
    return subcommands.map(sub => ({usage: usage(`/${name} ${sub.name}`, sub.options ?? []), description: sub.description}))
  })
}
