const { Client, Collection, GatewayIntentBits, Partials } = require('discord.js');
const { token } = require('./config');
const { loadCommands, loadEvents } = require('./loader');
const db = require('./lib/db');
const music = require('./modules/music');

if (!token) {
	console.error('❌ Falta el token. Copia .env.example a .env y rellena DISCORD_TOKEN.');
	process.exit(1);
}

const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		// Privilegiados: actívalos en el Developer Portal (Bot → Privileged Gateway Intents)
		GatewayIntentBits.GuildMembers,
		GatewayIntentBits.MessageContent,
		GatewayIntentBits.GuildMessages,
		GatewayIntentBits.GuildModeration,
		GatewayIntentBits.GuildVoiceStates,
	],
	partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
	allowedMentions: { parse: ['users', 'roles'], repliedUser: false },
});

client.commands = new Collection();
for (const command of loadCommands()) client.commands.set(command.data.name, command);

for (const event of loadEvents()) {
	const handler = async (...args) => {
		try {
			await event.execute(...args);
		}
		catch (err) {
			console.error(`[evento ${event.name}]`, err);
		}
	};
	if (event.once) client.once(event.name, handler);
	else client.on(event.name, handler);
}

client.on('error', (err) => console.error('[cliente]', err));
client.on('warn', (msg) => console.warn('[cliente]', msg));

// Un bot 24/7 no debe caerse por un error puntual
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));

function shutdown(signal) {
	console.log(`\n${signal} recibido, guardando datos y cerrando...`);
	db.flush();
	client.destroy().finally(() => process.exit(0));
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

(async () => {
	await music.init(client).catch((err) => console.error('[música] No se pudo iniciar el reproductor:', err));
	await client.login(token);
})();
