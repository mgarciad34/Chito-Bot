const { Events, ActivityType } = require('discord.js');
const verification = require('../modules/verification');
const tickets = require('../modules/tickets');
const scheduler = require('../modules/scheduler');

module.exports = [
	{
		name: Events.ClientReady,
		once: true,
		async execute(client) {
			console.log(`✅ Conectado como ${client.user.tag} en ${client.guilds.cache.size} servidor(es).`);
			client.user.setActivity('/ayuda · vigilando el servidor', { type: ActivityType.Watching });
			// Precarga de miembros para que funcionen los roles y la limpieza de no verificados
			for (const guild of client.guilds.cache.values()) {
				await guild.members.fetch().catch((err) => console.warn(`[ready] No se pudieron cargar los miembros de ${guild.name}:`, err.message));
			}
			scheduler.start(client);
		},
	},
	{
		name: Events.ChannelCreate,
		execute: (channel) => verification.onChannelCreate(channel),
	},
	{
		name: Events.ChannelDelete,
		execute: (channel) => tickets.onChannelDelete(channel),
	},
	{
		name: Events.GuildCreate,
		execute: (guild) => console.log(`[guild] Añadido a ${guild.name} (${guild.id})`),
	},
];
