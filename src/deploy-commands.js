// Registra los comandos slash en Discord. Ejecutar con: npm run deploy
const { REST, Routes } = require('discord.js');
const { token, clientId, guildId } = require('./config');
const { loadCommands } = require('./loader');

if (!token || !clientId) {
	console.error('❌ Faltan DISCORD_TOKEN o CLIENT_ID en el archivo .env');
	process.exit(1);
}

const commands = loadCommands().map((c) => c.data.toJSON());
const rest = new REST().setToken(token);

(async () => {
	try {
		const route = guildId ? Routes.applicationGuildCommands(clientId, guildId) : Routes.applicationCommands(clientId);
		const data = await rest.put(route, { body: commands });
		console.log(`✅ ${data.length} comandos registrados ${guildId ? `en el servidor ${guildId} (instantáneo)` : 'globalmente (puede tardar hasta 1 hora)'}.`);
	}
	catch (err) {
		console.error('❌ Error al registrar comandos:', err);
		process.exit(1);
	}
})();
