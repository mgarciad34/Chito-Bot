const { Events } = require('discord.js');
const automod = require('../modules/automod');
const { sendLog } = require('../lib/modlog');
const { embed, Colors, truncate } = require('../lib/utils');

module.exports = [
	{
		name: Events.MessageCreate,
		async execute(message) {
			await automod.handle(message);
		},
	},
	{
		name: Events.MessageUpdate,
		async execute(oldMessage, newMessage) {
			if (!newMessage.guild || newMessage.author?.bot) return;
			if (newMessage.partial) newMessage = await newMessage.fetch().catch(() => null);
			if (!newMessage || oldMessage.content === newMessage.content) return;

			// Evita que se esquive el AutoMod editando el mensaje
			const removed = await automod.handle(newMessage, { isEdit: true });
			if (removed) return;

			await sendLog(newMessage.guild, embed(Colors.info)
				.setAuthor({ name: newMessage.author.tag, iconURL: newMessage.author.displayAvatarURL() })
				.setDescription(`✏️ Mensaje editado en ${newMessage.channel} · [Ir al mensaje](${newMessage.url})`)
				.addFields(
					{ name: 'Antes', value: truncate(oldMessage.content || '_desconocido_') },
					{ name: 'Después', value: truncate(newMessage.content || '_vacío_') },
				)
				.setFooter({ text: `ID usuario: ${newMessage.author.id}` }));
		},
	},
	{
		name: Events.MessageDelete,
		async execute(message) {
			if (!message.guild || message.author?.bot) return;
			const attachments = message.attachments?.size ? `\n📎 ${message.attachments.size} adjunto(s)` : '';
			await sendLog(message.guild, embed(Colors.danger)
				.setAuthor(message.author ? { name: message.author.tag, iconURL: message.author.displayAvatarURL() } : { name: 'Autor desconocido' })
				.setDescription(`🗑️ Mensaje borrado en ${message.channel}${attachments}\n\n${truncate(message.content || '_Sin contenido o no estaba en caché_', 3500)}`)
				.setFooter({ text: message.author ? `ID usuario: ${message.author.id}` : `ID mensaje: ${message.id}` }));
		},
	},
];
