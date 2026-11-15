// Roles autoasignables mediante botones.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { embed, Colors, fail } = require('../lib/utils');

function panelPayload(title, description, roles) {
	const rows = [];
	for (let i = 0; i < roles.length; i += 5) {
		rows.push(new ActionRowBuilder().addComponents(roles.slice(i, i + 5).map((role) =>
			new ButtonBuilder().setCustomId(`selfrole:${role.id}`).setLabel(role.name.slice(0, 80)).setStyle(ButtonStyle.Secondary),
		)));
	}
	return {
		embeds: [embed(Colors.primary)
			.setTitle(title || '🎭 Elige tus roles')
			.setDescription(`${description || 'Pulsa un botón para añadirte o quitarte el rol.'}\n\n${roles.map((r) => `• ${r}`).join('\n')}`)],
		components: rows,
	};
}

async function handleButton(interaction) {
	const roleId = interaction.customId.split(':')[1];
	const role = interaction.guild.roles.cache.get(roleId);
	if (!role) return fail(interaction, 'Ese rol ya no existe.');
	if (role.position >= interaction.guild.members.me.roles.highest.position) {
		return fail(interaction, 'No puedo gestionar ese rol (está por encima del mío).');
	}
	const has = interaction.member.roles.cache.has(roleId);
	if (has) await interaction.member.roles.remove(roleId, 'Rol autoasignable');
	else await interaction.member.roles.add(roleId, 'Rol autoasignable');
	return interaction.reply({ content: has ? `➖ Te he quitado el rol ${role}.` : `➕ Te he dado el rol ${role}.`, flags: MessageFlags.Ephemeral });
}

module.exports = { panelPayload, handleButton };
