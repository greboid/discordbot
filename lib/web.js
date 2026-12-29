import express from 'express'
import {engine} from 'express-handlebars'
import expresssession from 'express-session'
import passport from 'passport'
import {Strategy} from 'passport-discord'
import createError from 'http-errors'
import {PermissionFlagsBits} from 'discord.js'
import {ActionError} from './actionError.js'
import {createGame, getGameCategory, getGames} from './games.js'
import {createHunt, getHunts, getPuzzlesChannel} from './hunts.js'
import {logger} from './logger.js'
import {loadMembers, setMemberRole} from './members.js'
import {getBotStatus, getCommandList, getConfigStatus} from './status.js'

const MAX_SEARCH_RESULTS = 25

const ensureAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next()
  }
  res.redirect('/login')
}

const initial = (name) => [...name][0]?.toUpperCase() ?? '?'

const toMemberView = (member) => ({
  id: member.id,
  name: member.displayName,
  username: member.user.username,
  avatar: member.displayAvatarURL({size: 64}),
})

const byName = (a, b) => a.name.localeCompare(b.name)

const flash = (req, type, message) => {
  req.session.flash = {type, message}
}

/**
 * Runs an action and records its outcome to show on the next page.
 *
 * @param req {import('express').Request}
 * @param action {function(): Promise<string>} returns the success message
 */
const runAction = async (req, action) => {
  try {
    const message = await action()
    logger.info(`${req.user.username} via web: ${message}`)
    flash(req, 'success', message)
  } catch (error) {
    if (!(error instanceof ActionError)) {
      logger.error(error)
    }
    flash(req, 'error', error instanceof ActionError ? error.message : `Something went wrong: ${error.message}`)
  }
}

export const setupWeb = (client) => {
  if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET must be set to start the web server')
  }
  if (!process.env.DISCORD_CLIENT || !process.env.DISCORD_CLIENT_SECRET || !process.env.WEB_URL) {
    throw new Error('DISCORD_CLIENT, DISCORD_CLIENT_SECRET and WEB_URL must be set for Discord login')
  }

  passport.use('Discord', new Strategy(
      {
        clientID: process.env.DISCORD_CLIENT,
        clientSecret: process.env.DISCORD_CLIENT_SECRET,
        callbackURL: new URL('/callback', process.env.WEB_URL).toString(),
        scope: ['identify'],
      },
      (accessToken, refreshToken, profile, done) => done(null, profile)),
  )
  passport.serializeUser((user, done) => done(null, user))
  passport.deserializeUser((user, done) => done(null, user))

  const render = (req, res, view, data) => {
    const message = req.session?.flash
    if (message) {
      delete req.session.flash
    }
    res.render(view, {...data, bot: getBotStatus(client), user: req.user, flash: message})
  }

  const findServer = (req) => {
    const guild = client.guilds.cache.get(req.params.serverID)
    if (!guild) {
      throw createError(404, 'Server not found')
    }
    return guild
  }

  const findGame = (req) => {
    const guild = findServer(req)
    const game = getGames(guild).find(({channel}) => channel.id === req.params.channelID)
    if (!game) {
      throw createError(404, 'Game channel not found')
    }
    return {guild, ...game}
  }

  const app = express()
  app.engine('handlebars', engine())
  app.set('view engine', 'handlebars')
  app.set('views', './views')
  app.use(express.static('public/'))
  app.use(expresssession({
    secret: process.env.SESSION_SECRET,
    cookie: {sameSite: 'lax'},
    resave: false,
    saveUninitialized: false,
  }))
  app.use(passport.initialize({}))
  app.use(passport.session({}))
  app.use(express.urlencoded({extended: false}))

  app.get('/login', passport.authenticate('Discord'))
  app.get('/callback',
      passport.authenticate('Discord', {failureRedirect: '/'}),
      (req, res) => res.redirect('/'),
  )
  app.get('/logout', (req, res) => {
    req.logout(() => res.redirect('/'))
  })

  app.use(ensureAuthenticated)

  app.get('/', (req, res) => {
    render(req, res, 'home', {
      servers: [...client.guilds.cache.values()].map(guild => ({
        id: guild.id,
        name: guild.name,
        initial: initial(guild.name),
        icon: guild.iconURL({size: 128}),
        members: guild.memberCount,
        games: getGames(guild).length,
      })).sort(byName),
      config: getConfigStatus(client),
      commands: getCommandList(client),
    })
  })

  app.get('/server/:serverID', async (req, res) => {
    const guild = findServer(req)
    const puzzlesChannel = getPuzzlesChannel(guild)
    const [membersLoaded, hunts] = await Promise.all([
      loadMembers(guild),
      getHunts(guild).catch(error => {
        logger.error(`Unable to list hunts: ${error}`)
        return null
      }),
    ])
    const permissions = guild.members.me?.permissions
    render(req, res, 'server', {
      title: guild.name,
      server: {
        id: guild.id,
        name: guild.name,
        initial: initial(guild.name),
        icon: guild.iconURL({size: 128}),
        members: guild.memberCount,
        channels: guild.channels.channelCountWithoutThreads,
        roles: guild.roles.cache.size - 1,
      },
      missingPermissions: [
        ['Manage Channels', PermissionFlagsBits.ManageChannels],
        ['Manage Roles', PermissionFlagsBits.ManageRoles],
      ].filter(([, flag]) => !permissions?.has(flag)).map(([name]) => name).join(' and '),
      membersLoaded,
      gameCategory: getGameCategory(guild)?.name,
      games: getGames(guild).map(({channel, role}) => ({
        id: channel.id,
        name: channel.name,
        role: role?.name,
        members: role?.members.size,
      })),
      puzzlesChannel: puzzlesChannel?.name,
      huntsFailed: hunts === null,
      hunts: hunts?.map(thread => ({
        name: thread.name,
        url: thread.url,
        archived: thread.archived,
        created: thread.createdAt?.toISOString().slice(0, 10),
      })),
    })
  })

  app.post('/server/:serverID/games', async (req, res) => {
    const guild = findServer(req)
    await runAction(req, async () => {
      const channel = await createGame(guild, String(req.body?.name ?? ''))
      return `Created game channel #${channel.name}`
    })
    res.redirect(`/server/${guild.id}`)
  })

  app.post('/server/:serverID/hunts', async (req, res) => {
    const guild = findServer(req)
    await runAction(req, async () => {
      const thread = await createHunt(guild, String(req.body?.name ?? ''))
      return `Created hunt ${thread.name}`
    })
    res.redirect(`/server/${guild.id}`)
  })

  app.get('/server/:serverID/games/:channelID', async (req, res) => {
    const {guild, channel, role} = findGame(req)
    const membersLoaded = await loadMembers(guild)
    const query = String(req.query.q ?? '').trim()
    const search = query.toLowerCase()
    const matches = role && query ? [...guild.members.cache.values()].
        filter(member => !member.user.bot && !member.roles.cache.has(role.id)).
        filter(member => [member.displayName, member.user.username, member.user.globalName ?? ''].
            some(name => name.toLowerCase().includes(search))).
        map(toMemberView).
        sort(byName) : []
    render(req, res, 'game', {
      title: `#${channel.name}`,
      server: {id: guild.id, name: guild.name},
      game: {id: channel.id, name: channel.name, url: channel.url},
      role: role && {name: role.name, editable: role.editable},
      membersLoaded,
      members: role ? [...role.members.values()].map(toMemberView).sort(byName) : [],
      query,
      matches: matches.slice(0, MAX_SEARCH_RESULTS),
      moreMatches: Math.max(0, matches.length - MAX_SEARCH_RESULTS),
    })
  })

  app.post('/server/:serverID/games/:channelID/members', async (req, res) => {
    const {guild, channel, role} = findGame(req)
    const {member: memberID, action, q} = req.body ?? {}
    if (!['add', 'remove'].includes(action)) {
      throw createError(400, 'Unknown action')
    }
    await runAction(req, async () => {
      if (!role) {
        throw new ActionError('No game role could be identified for this channel')
      }
      const member = /^\d+$/.test(memberID) ? await guild.members.fetch(memberID).catch(() => null) : null
      if (!member) {
        throw new ActionError('Member not found')
      }
      const add = action === 'add'
      await setMemberRole(member, role, add, `Requested by ${req.user.username} via web UI`)
      return add ? `Added ${member.displayName} to ${role.name}` : `Removed ${member.displayName} from ${role.name}`
    })
    const search = q ? `?${new URLSearchParams({q: String(q)})}` : ''
    res.redirect(`/server/${guild.id}/games/${channel.id}${search}`)
  })

  app.use((req, res, next) => next(createError(404, 'Page not found')))
  app.use((error, req, res, next) => {
    const status = error.status ?? 500
    if (status >= 500) {
      logger.error(error)
    }
    if (res.headersSent) {
      return next(error)
    }
    res.status(status)
    render(req, res, 'error', {title: 'Error', status, message: error.message})
  })

  app.listen(process.env.WEB_PORT, () => logger.info(`Web server listening at http://localhost:${process.env.WEB_PORT}`))
}
