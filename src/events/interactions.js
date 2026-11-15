const { Events, MessageFlags } = require('discord.js');
const verification = require('../modules/verification');
const tickets = require('../modules/tickets');
const selfroles = require('../modules/selfroles');
const music = require('../modules/music');

// customId "prefijo:..." -> manejador
const buttonHandlers = {
	'verify:start': verification.handleButton,
	'ticket:open': tickets.open,
	'ticket:close': tickets.close,
	selfrole: selfroles.handleButton,
	music: music.handleButton,
};

const modalHandlers = {
	'verify:modal': verification.handleModal,
};

function findHandler(handlers, customId) {
	return handlers[customId] ?? handlers[customId.split(':')[0]];
}

async function handleError(interaction, err) {
	console.error(`[interacción] Error en ${interaction.commandName ?? interaction.customId}:`, err);
	const payload = { content: '❌ Ha ocurrido un error al procesar la acción. Revisa que tenga los permisos necesarios.', flags: MessageFlags.Ephemeral };
	try {
		if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
		else await interaction.reply(payload);
	}
	catch {
		// La interacción ya ha caducado
	}
}

module.exports = {
	name: Events.InteractionCreate,
	async execute(interaction) {
		if (!interaction.inGuild()) {
			if (interaction.isRepliable()) await interaction.reply({ content: 'Este bot solo funciona dentro de servidores.', flags: MessageFlags.Ephemeral }).catch(() => null);
			return;
		}
		try {
			if (interaction.isChatInputCommand()) {
				const command = interaction.client.commands.get(interaction.commandName);
				if (command) await command.execute(interaction);
			}
			else if (interaction.isButton()) {
				const handler = findHandler(buttonHandlers, interaction.customId);
				if (handler) await handler(interaction);
			}
			else if (interaction.isModalSubmit()) {
				const handler = findHandler(modalHandlers, interaction.customId);
				if (handler) await handler(interaction);
			}
		}
		catch (err) {
			await handleError(interaction, err);
		}
	},
};
