require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');

// Se admite tanto .env como el antiguo config.json (el .env tiene prioridad).
let fileConfig = {};
const configPath = path.join(__dirname, '..', 'config.json');
if (fs.existsSync(configPath)) {
	try {
		fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
	}
	catch (err) {
		console.error('[config] No se pudo leer config.json:', err.message);
	}
}

module.exports = {
	token: process.env.DISCORD_TOKEN || fileConfig.token,
	clientId: process.env.CLIENT_ID || fileConfig.clientId,
	// Opcional: si se indica, los comandos se registran al instante solo en ese servidor.
	guildId: process.env.GUILD_ID || fileConfig.guildId,
};
