// Carga todos los comandos de src/commands (cada archivo exporta uno o varios).
const fs = require('node:fs');
const path = require('node:path');

function loadModules(dir) {
	const folder = path.join(__dirname, dir);
	return fs.readdirSync(folder)
		.filter((f) => f.endsWith('.js'))
		.flatMap((f) => {
			const exported = require(path.join(folder, f));
			return Array.isArray(exported) ? exported : [exported];
		});
}

const loadCommands = () => loadModules('commands');
const loadEvents = () => loadModules('events');

module.exports = { loadCommands, loadEvents };
