// Sistema de tickets de soporte: panel con botón, canal privado y transcripción al cerrar.
const {
	ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, AttachmentBuilder, MessageFlags,
} = require('discord.js');
const db = require('../lib/db');
const { sendLog } = require('../lib/modlog');
const { embed, Colors, fail, isStaff } = require('../lib/utils');

function panelPayload(title, description) {
	return {
		embeds: [embed(Colors.primary)
			.setTitle(title || '🎫 Soporte')
			.setDescription(description || '¿Necesitas ayuda del staff? Pulsa el botón para abrir un ticket privado.')],
		components: [new ActionRowBuilder().addComponents(
			new ButtonBuilder().setCustomId('ticket:open').setLabel('Abrir ticket').setEmoji('🎫').setStyle(ButtonStyle.Primary),
		)],
	};
}

async function getCategory(guild, config) {
	let category = config.categoryId ? guild.channels.cache.get(config.categoryId) : null;
	if (!category) {
		category = await guild.channels.create({
			name: 'Tickets',
			type: ChannelType.GuildCategory,
			permissionOverwrites: [{ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] }],
		});
		config.categoryId = category.id;
		db.save();
	}
	return category;
}

async function open(interaction) {
	const { guild, user } = interaction;
	const config = db.guild(guild.id).tickets;
	const openTickets = db.tickets(guild.id);

	const existingId = Object.keys(openTickets).find((id) => openTickets[id].userId === user.id);
	if (existingId && guild.channels.cache.has(existingId)) {
		return fail(interaction, `Ya tienes un ticket abierto: <#${existingId}>`);
	}
	if (existingId) delete openTickets[existingId];

	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	const category = await getCategory(guild, config);
	config.counter += 1;
	const number = String(config.counter).padStart(4, '0');

	const overwrites = [
		{ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
		{ id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
		{ id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory] },
	];
	if (config.supportRoleId) {
		overwrites.push({ id: config.supportRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
	}

	const channel = await guild.channels.create({
		name: `ticket-${number}`,
		type: ChannelType.GuildText,
		parent: category.id,
		topic: `Ticket de ${user.tag} (${user.id})`,
		permissionOverwrites: overwrites,
	});
	openTickets[channel.id] = { userId: user.id, number, openedAt: Date.now() };
	db.save();

	const mention = config.supportRoleId ? `<@&${config.supportRoleId}>` : '';
	await channel.send({
		content: `${user} ${mention}`,
		embeds: [embed(Colors.primary)
			.setTitle(`🎫 Ticket #${number}`)
			.setDescription('Explica tu consulta con el mayor detalle posible y el staff te atenderá en cuanto pueda.\n\nPulsa **Cerrar ticket** cuando esté resuelto.')],
		components: [new ActionRowBuilder().addComponents(
			new ButtonBuilder().setCustomId('ticket:close').setLabel('Cerrar ticket').setEmoji('🔒').setStyle(ButtonStyle.Danger),
		)],
	});
	await sendLog(guild, embed(Colors.info).setDescription(`🎫 ${user} ha abierto el ticket ${channel}.`));
	return interaction.editReply(`✅ Tu ticket se ha creado: ${channel}`);
}

async function buildTranscript(channel) {
	const all = [];
	let before;
	for (let i = 0; i < 10; i++) {
		const batch = await channel.messages.fetch({ limit: 100, before });
		if (!batch.size) break;
		all.push(...batch.values());
		before = batch.last().id;
	}
	const lines = all.reverse().map((m) => {
		const date = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
		const attachments = m.attachments.size ? ` [adjuntos: ${m.attachments.map((a) => a.url).join(', ')}]` : '';
		return `[${date}] ${m.author.tag}: ${m.content}${attachments}`;
	});
	return new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), { name: `${channel.name}.txt` });
}

async function close(interaction) {
	const { guild, channel, member } = interaction;
	const openTickets = db.tickets(guild.id);
	const info = openTickets[channel.id];
	if (!info) return fail(interaction, 'Este canal no es un ticket.');
	const config = db.guild(guild.id).tickets;
	const canClose = info.userId === member.id || isStaff(member) || (config.supportRoleId && member.roles.cache.has(config.supportRoleId));
	if (!canClose) return fail(interaction, 'No puedes cerrar este ticket.');

	await interaction.reply({ embeds: [embed(Colors.warning).setDescription('🔒 Cerrando el ticket en 5 segundos...')] });
	const transcript = await buildTranscript(channel).catch(() => null);
	delete openTickets[channel.id];
	db.save();

	await sendLog(guild, {
		embeds: [embed(Colors.info).setDescription(`🔒 Ticket **#${info.number}** de <@${info.userId}> cerrado por ${member}.`)],
		files: transcript ? [transcript] : [],
	});
	setTimeout(() => channel.delete('Ticket cerrado').catch(() => null), 5000);
}

async function addUser(interaction, user) {
	const openTickets = db.tickets(interaction.guild.id);
	if (!openTickets[interaction.channel.id]) return fail(interaction, 'Este canal no es un ticket.');
	await interaction.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
	return interaction.reply({ embeds: [embed(Colors.success).setDescription(`✅ ${user} añadido al ticket.`)] });
}

/** Limpia de la base de datos los tickets cuyo canal se ha borrado a mano. */
function onChannelDelete(channel) {
	if (!channel.guild) return;
	const openTickets = db.tickets(channel.guild.id);
	if (openTickets[channel.id]) {
		delete openTickets[channel.id];
		db.save();
	}
}

module.exports = { panelPayload, open, close, addUser, onChannelDelete };
